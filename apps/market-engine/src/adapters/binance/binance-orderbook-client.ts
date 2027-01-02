import WebSocket from "ws";
import { orderBookManager } from "../../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook, type OrderBookSnapshot } from "../../orderbook/order-book.js";
import { replayBinanceDepthEvents } from "./binance-sequence.js";
import { closeWebSockets, openWebSocket, type OpenWebSocket } from "../websocket-shutdown.js";
import { binancePublicCooldown, observeBinancePublicLimit } from "../../market/binance-public-cooldown.js";

const HANDSHAKE_TIMEOUT_MS = 20_000;
const depthBufferLimit = 512;
const depthChangeLimit = 16_384;
const protectionDepthLimit = 20;


export interface BinanceProtectionDepth extends OrderBookSnapshot {
  observedAt: number;
}

export interface BinanceOrderBookConfig {
  symbol: string;
  exchangeSymbol: string;
  snapshotLimit?: number;
}

interface BinanceDepthEvent {
  e: "depthUpdate";
  E: number;
  s: string;
  U: number;
  u: number;
  b: [string, string][];
  a: [string, string][];
}

interface BinanceSnapshot {
  lastUpdateId: number;
  bids: [string, string][];
  asks: [string, string][];
}

interface SymbolState {
  config: BinanceOrderBookConfig;
  book: OrderBook;
  socket: WebSocket | null;
  buffer: BinanceDepthEvent[];
  bufferedChanges: number;
  syncing: boolean;
  handshakeTimer: ReturnType<typeof setTimeout> | null;
  snapshotTimer: ReturnType<typeof setTimeout> | null;
  nextSnapshotAt: number | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  snapshotRequestId: number;
  snapshotController: AbortController | null;
  connectionGeneration: number;
  connectionTimer: ReturnType<typeof setTimeout> | null;
  reconnectAttempts: number;
  connectedSince: number;
  lastNudgeAt: number;
  nextReconnectAt: number | null;
  awaitingBridge: boolean;
  diagnostic?: string;
}

export class BinanceOrderBookClient {
  private readonly wsUrl = "wss://stream.binance.com:9443/ws/";
  private readonly restUrl = "https://api.binance.com/api/v3/depth";

  private states = new Map<string, SymbolState>();
  private readonly snapshotTasks = new Set<Promise<void>>();
  private stopped = true;
  private registered = true;
  private stopTask: Promise<void> | null = null;
  private shutdownComplete = false;
  private shutdownFailed = false;

  constructor(configs: BinanceOrderBookConfig[], private readonly connectSocket: OpenWebSocket = openWebSocket) {
    if (configs.length === 0) {
      throw new Error("At least one Binance symbol is required");
    }

    for (const config of configs) {
      if (this.states.has(config.symbol)) {
        throw new Error(`Duplicate symbol: ${config.symbol}`);
      }

      const state: SymbolState = {
        config,
        // Re-synchronize at the retention ceiling. Trimming a live incremental book can hide the next best price.
        book: new OrderBook(undefined, Math.max(2_048, config.snapshotLimit ?? 1_000) * 2),
        socket: null,
        buffer: [],
        bufferedChanges: 0,
        syncing: false,
        handshakeTimer: null,
        snapshotTimer: null,
        nextSnapshotAt: null,
        reconnectTimer: null,
        snapshotRequestId: 0,
        snapshotController: null,
        connectionGeneration: 0,
        connectionTimer: null,
        reconnectAttempts: 0,
        connectedSince: 0,
        lastNudgeAt: -Infinity,
        nextReconnectAt: null,
        awaitingBridge: false,
      };

      this.states.set(config.symbol, state);
      orderBookManager.register("binance", config.symbol, state.book);
    }
  }

  private get depthNotBefore() { return binancePublicCooldown(fetch, "spot")?.until ?? 0; }

  diagnostic(symbol: string): string | undefined {
    return this.states.get(symbol)?.diagnostic;
  }

  retryStatus(symbol: string) {
    const state = this.states.get(symbol);
    return { retries: state?.reconnectAttempts ?? 0, nextRetryAt: state?.nextReconnectAt ?? state?.nextSnapshotAt ?? null };
  }

  async protectionDepth(symbol: string, signal: AbortSignal): Promise<BinanceProtectionDepth | undefined> {
    const state = this.states.get(symbol);
    const observedAt = Date.now();
    if (this.stopped || !state || observedAt < this.depthNotBefore) return undefined;
    // This snapshot is used only for reduce-only protection. It never updates the shared book.
    const snapshot = await this.readDepth(state, protectionDepthLimit, AbortSignal.any([signal, AbortSignal.timeout(2_000)]));
    const book = new OrderBook();
    book.loadSnapshot(snapshot, observedAt);
    const depth = book.getSnapshot(12);
    if (!depth || !depth.asks.length || !depth.bids.length) throw new Error("REST protection depth is empty.");
    return { ...depth, observedAt };
  }

  reconnectStale(symbol: string): boolean {
    const state = this.states.get(symbol);
    const now = Date.now();
    if (this.stopped || !state || state.socket?.readyState !== WebSocket.OPEN ||
        state.syncing || state.snapshotTimer || now - state.connectedSince < 5_000 || now - state.lastNudgeAt < 10_000) return false;
    state.lastNudgeAt = now;
    this.fault(state, "WebSocket open without fresh synchronized depth; reconnect requested.");
    state.book.invalidate();
    this.updateConnectionState(state, "disconnected");
    state.socket.terminate();
    return true;
  }

  private fault(state: SymbolState, reason: string): void {
    state.diagnostic = reason;
    console.warn(`[BINANCE SPOT ${state.config.symbol}] ${new Date().toISOString()} ${reason}`);
  }

  private updateConnectionState(
    state: SymbolState,
    connectionState:
      | "connecting"
      | "synchronizing"
      | "connected"
      | "disconnected",
  ): void {
    if (!this.registered) return;

    orderBookManager.setConnectionState(
      "binance",
      state.config.symbol,
      connectionState,
    );
  }

  start(): void {
    if (!this.stopped) return;
    if (this.shutdownFailed) {
      throw new Error("Cannot restart Binance adapter after shutdown failure.");
    }
    if (this.stopTask && !this.shutdownComplete) {
      throw new Error("Cannot start Binance adapter while shutdown is pending.");
    }

    this.stopTask = null;
    this.shutdownComplete = false;

    if (!this.registered) {
      for (const state of this.states.values()) {
        orderBookManager.register("binance", state.config.symbol, state.book);
      }

      this.registered = true;
    }

    this.stopped = false;

    let index = 0;

    for (const state of this.states.values()) {
      const delay = index * 1500;
      index++;

      if (delay === 0) {
        this.connect(state);
        continue;
      }

      state.connectionTimer = setTimeout(() => {
        state.connectionTimer = null;

        if (!this.stopped) {
          this.connect(state);
        }
      }, delay);
    }
  }

  stop(): Promise<void> {
    if (this.stopTask) return this.stopTask;

    this.stopped = true;
    const sockets: Array<{
      state: SymbolState;
      socket: WebSocket;
    }> = [];

    for (const state of this.states.values()) {
      this.updateConnectionState(state, "disconnected");

      state.connectionGeneration++;
      state.snapshotRequestId++;
      state.snapshotController?.abort();
      this.clearHandshakeTimer(state);

      if (state.reconnectTimer) {
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = null;
      }
      state.nextReconnectAt = null;

      if (state.snapshotTimer) {
        clearTimeout(state.snapshotTimer);
        state.snapshotTimer = null;
      }
      state.nextSnapshotAt = null;

      state.book.invalidate();
      state.buffer = [];
      state.syncing = false;

      if (state.connectionTimer) {
        clearTimeout(state.connectionTimer);
        state.connectionTimer = null;
      }

      if (state.socket) {
        sockets.push({ state, socket: state.socket });
      }
    }

    if (this.registered) {
      for (const state of this.states.values()) {
        orderBookManager.remove("binance", state.config.symbol);
      }

      this.registered = false;
    }

    const socketClose = closeWebSockets(
      sockets.map(({ state, socket }) => ({
        socket,
        label: `Binance ${state.config.symbol}`,
      })),
    );
    this.stopTask = Promise.allSettled([socketClose, ...this.snapshotTasks]).then((results) => {
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;

      for (const { state, socket } of sockets) {
        if (state.socket === socket) state.socket = null;
      }
      this.shutdownComplete = true;
    }).catch((error: unknown) => {
      this.shutdownFailed = true;
      throw error;
    });

    return this.stopTask;
  }

  private connect(state: SymbolState): void {
    if (this.stopped) return;

    const generation = ++state.connectionGeneration;
    state.awaitingBridge = false;

    this.updateConnectionState(state, "connecting");

    const nativeSymbol = state.config.exchangeSymbol.toLowerCase();

    console.log(`[BINANCE MULTI BOOK] Connecting ${state.config.symbol}...`);

    let socket: WebSocket;
    try {
      socket = this.connectSocket(`${this.wsUrl}${nativeSymbol}@depth@100ms`, {
        perMessageDeflate: false,
        maxPayload: 512 * 1024,
      });
    } catch {
      this.fault(state, "WebSocket connection could not be opened.");
      this.updateConnectionState(state, "disconnected");
      this.scheduleReconnect(state, generation);
      return;
    }

    state.socket = socket;
    // The ws request timeout can leave an in-progress TLS handshake waiting.
    state.handshakeTimer = setTimeout(() => {
      state.handshakeTimer = null;
      if (this.stopped || generation !== state.connectionGeneration || socket.readyState !== WebSocket.CONNECTING) {
        return;
      }

      this.fault(state, `WebSocket handshake timeout after ${HANDSHAKE_TIMEOUT_MS} ms.`);
      socket.terminate();
    }, HANDSHAKE_TIMEOUT_MS);

    socket.on("open", () => {
      if (generation !== state.connectionGeneration || this.stopped) {
        return;
      }

      this.clearHandshakeTimer(state);
      state.connectedSince = Date.now();

      console.log(`[BINANCE MULTI BOOK] ${state.config.symbol} connected.`);

      this.updateConnectionState(state, "synchronizing");

      this.synchronizeSnapshot(state, generation);
    });

    socket.on("message", (rawData) => {
      if (generation !== state.connectionGeneration || this.stopped) {
        return;
      }

      try {
        const event = JSON.parse(rawData.toString()) as BinanceDepthEvent;

        if (event.e !== "depthUpdate") return;

        if (
          event.s.toUpperCase() !== state.config.exchangeSymbol.toUpperCase()
        ) {
          return;
        }

        if (!Number.isSafeInteger(event.U) || !Number.isSafeInteger(event.u) || event.U < 1 ||
            event.u < event.U || !Array.isArray(event.b) || !Array.isArray(event.a) ||
            event.b.length + event.a.length > depthChangeLimit) throw new Error();
        this.handleEvent(state, event, generation);
      } catch {
        this.fault(state, "Invalid WebSocket depth message.");
        state.book.invalidate();
        state.buffer = [];
        state.syncing = false;
        this.updateConnectionState(state, "synchronizing");
        this.synchronizeSnapshot(state, generation);
      }
    });

    socket.on("error", () => {
      if (generation !== state.connectionGeneration) return;

      this.fault(state, "WebSocket transport error.");

      state.book.invalidate();
      state.buffer = [];
      state.syncing = false;
      this.updateConnectionState(state, "disconnected");
      if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) socket.terminate();
    });

    socket.on("close", (code) => {
      if (generation !== state.connectionGeneration) return;

      this.clearHandshakeTimer(state);
      this.fault(state, `WebSocket closed (code ${code}).`);

      state.socket = null;
      state.book.invalidate();
      state.buffer = [];
      state.syncing = false;
      state.snapshotRequestId++;
      state.snapshotController?.abort();

      this.updateConnectionState(state, "disconnected");

      if (state.snapshotTimer) {
        clearTimeout(state.snapshotTimer);
        state.snapshotTimer = null;
      }
      state.nextSnapshotAt = null;

      this.scheduleReconnect(state, generation);
    });
  }

  private clearHandshakeTimer(state: SymbolState): void {
    if (state.handshakeTimer) {
      clearTimeout(state.handshakeTimer);
      state.handshakeTimer = null;
    }
  }

  private handleEvent(
    state: SymbolState,
    event: BinanceDepthEvent,
    generation: number,
  ): void {
    if (state.syncing || !state.book.isValid()) {
      state.bufferedChanges += event.b.length + event.a.length;
      state.buffer.push(event);

      if (state.buffer.length >= depthBufferLimit || state.bufferedChanges >= depthChangeLimit) {
        this.fault(state, "Depth synchronization buffer limit reached.");
        state.book.invalidate();
        this.updateConnectionState(state, "disconnected");
        state.socket?.terminate();
      }

      return;
    }

    const prior = state.book.getUpdateId();
    if (!this.applyEvent(state, event)) {
      this.fault(state, `Depth sequence gap: expected ${prior + 1}, received ${event.U}–${event.u}.`);

      state.book.invalidate();
      this.updateConnectionState(state, "synchronizing");

      this.synchronizeSnapshot(state, generation);
    } else if (state.awaitingBridge && event.u > prior) {
      this.synchronized(state);
    }
  }

  private synchronized(state: SymbolState): void {
    state.awaitingBridge = false;
    state.diagnostic = undefined;
    state.reconnectAttempts = 0;
    this.updateConnectionState(state, "connected");
    console.log(`[BINANCE MULTI BOOK] ${state.config.symbol} synchronized.`);
  }

  private applyEvent(state: SymbolState, event: BinanceDepthEvent): boolean {
    const currentId = state.book.getUpdateId();

    if (event.u <= currentId) return true;

    if (event.U > currentId + 1) {
      return false;
    }

    state.book.applyUpdate(
      event.b.map(([price, quantity]) => ({
        price,
        quantity,
      })),
      event.a.map(([price, quantity]) => ({
        price,
        quantity,
      })),
      event.u,
    );

    return true;
  }

  private synchronizeSnapshot(
    state: SymbolState,
    generation: number,
  ): void {
    if (
      this.stopped ||
      generation !== state.connectionGeneration ||
      state.socket?.readyState !== WebSocket.OPEN ||
      state.syncing
    ) {
      return;
    }
    if (Date.now() < this.depthNotBefore) {
      this.scheduleSnapshotRetry(state, generation);
      return;
    }

    state.syncing = true;
    state.awaitingBridge = false;
    state.buffer = [];
    state.bufferedChanges = 0;

    this.updateConnectionState(state, "synchronizing");

    const requestId = ++state.snapshotRequestId;
    state.snapshotController?.abort();
    const controller = new AbortController();
    state.snapshotController = controller;

    const task = this.loadSnapshot(state, generation, requestId, controller.signal);
    this.snapshotTasks.add(task);
    const forgetTask = () => {
      this.snapshotTasks.delete(task);
      if (state.snapshotController === controller) state.snapshotController = null;
    };
    void task.then(forgetTask, forgetTask);
  }

  private async readDepth(state: SymbolState, limit: number, signal: AbortSignal): Promise<OrderBookSnapshot> {
    if (this.depthNotBefore) throw new Error("Binance Spot REST is cooling down.");
    const params = new URLSearchParams({ symbol: state.config.exchangeSymbol, limit: String(limit) });
    const response = await fetch(`${this.restUrl}?${params}`, { signal, redirect: "error", cache: "no-store" });
    signal.throwIfAborted();
    if (!response.ok) {
      observeBinancePublicLimit(fetch, "spot", response);
      await response.body?.cancel().catch(() => {});
      throw new Error(`REST /api/v3/depth HTTP ${response.status}.`);
    }
    const snapshot = await response.json() as BinanceSnapshot;
    signal.throwIfAborted();
    if (!Number.isSafeInteger(snapshot?.lastUpdateId) || snapshot.lastUpdateId < (limit === protectionDepthLimit ? 1 : 0) ||
        !Array.isArray(snapshot.bids) || !Array.isArray(snapshot.asks) || snapshot.bids.length > limit || snapshot.asks.length > limit) {
      throw new Error("REST /api/v3/depth invalid response.");
    }
    const parse = ([price, quantity]: [string, string]) => ({ price, quantity });
    return { updateId: snapshot.lastUpdateId, bids: snapshot.bids.map(parse), asks: snapshot.asks.map(parse) };
  }

  private async loadSnapshot(
    state: SymbolState,
    generation: number,
    requestId: number,
    cancellation: AbortSignal,
  ): Promise<void> {
    const timeout = AbortSignal.timeout(15_000);
    let failure = "REST /api/v3/depth network failure.";
    try {
      const signal = AbortSignal.any([cancellation, timeout]);
      const snapshot = await this.readDepth(state, state.config.snapshotLimit ?? 1000, signal).catch((error: unknown) => {
        if (error instanceof Error && error.message.startsWith("REST /api/v3/depth ")) failure = error.message;
        throw error;
      });
      signal.throwIfAborted();
      failure = "REST /api/v3/depth invalid response.";

      if (
        this.stopped ||
        generation !== state.connectionGeneration ||
        requestId !== state.snapshotRequestId
      ) {
        return;
      }

      if (state.socket?.readyState !== WebSocket.OPEN) {
        state.syncing = false;
        return;
      }

      state.book.loadSnapshot(snapshot);

      const pending = state.buffer.splice(0);

      const replaySuccessful = replayBinanceDepthEvents(state.book, pending);

      if (!replaySuccessful) {
        failure = `REST depth snapshot could not bridge buffered sequence (snapshot ${snapshot.updateId}).`;
        throw new Error();
      }

      state.syncing = false;
      if (state.book.getUpdateId() > snapshot.updateId) this.synchronized(state);
      else state.awaitingBridge = true;
    } catch {
      if (
        cancellation.aborted ||
        this.stopped ||
        generation !== state.connectionGeneration ||
        requestId !== state.snapshotRequestId
      ) {
        return;
      }

      state.book.invalidate();
      state.syncing = false;

      this.updateConnectionState(state, "synchronizing");

      this.fault(state, timeout.aborted ? "REST /api/v3/depth request timed out." : failure);

      this.scheduleSnapshotRetry(state, generation);
    }
  }

  private scheduleSnapshotRetry(state: SymbolState, generation: number): void {
    if (
      this.stopped ||
      generation !== state.connectionGeneration ||
      state.snapshotTimer
    ) {
      return;
    }

    const delay = Math.min(2_147_483_647, Math.max(2_000, this.depthNotBefore - Date.now()));
    state.nextSnapshotAt = Date.now() + delay;
    state.snapshotTimer = setTimeout(() => {
      state.snapshotTimer = null;
      state.nextSnapshotAt = null;

      if (this.stopped || generation !== state.connectionGeneration) {
        return;
      }

      this.synchronizeSnapshot(state, generation);
    }, delay);
  }

  private scheduleReconnect(state: SymbolState, generation: number): void {
    if (
      this.stopped ||
      generation !== state.connectionGeneration ||
      state.reconnectTimer
    ) {
      return;
    }

    const ceiling = Math.min(2_000 * 2 ** Math.min(state.reconnectAttempts, 4), 30_000);
    const delay = Math.round(ceiling * (0.5 + Math.random() * 0.5));

    state.reconnectAttempts = Math.min(state.reconnectAttempts + 1, Number.MAX_SAFE_INTEGER);
    state.nextReconnectAt = Date.now() + delay;

    console.log(
      `[BINANCE MULTI BOOK] ${state.config.symbol} reconnecting in ${delay / 1000}s...`,
    );

    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      state.nextReconnectAt = null;

      if (this.stopped || generation !== state.connectionGeneration) {
        return;
      }

      this.connect(state);
    }, delay);
  }

  getBook(symbol: string) {
    const state = this.states.get(symbol);

    if (!state) return null;

    const snapshot = state.book.getSnapshot(100);

    if (!snapshot) return null;

    return {
      ...snapshot,
      lastUpdatedAt: state.book.getLastUpdatedAt(),
    };
  }
}
