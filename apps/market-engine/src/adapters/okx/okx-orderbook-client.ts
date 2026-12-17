import WebSocket from "ws";
import { orderBookManager } from "../../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook } from "../../orderbook/order-book.js";
import { closeWebSockets, openWebSocket, type OpenWebSocket } from "../websocket-shutdown.js";

export interface OkxOrderBookConfig {
  symbol: string;
  exchangeSymbol: string;
}

interface OkxBookData {
  bids: string[][];
  asks: string[][];
  seqId: number;
  prevSeqId: number;
  ts: string;
}

interface OkxBookEvent {
  action: "snapshot" | "update";
  arg: { instId: string };
  data: OkxBookData[];
}

interface SymbolState {
  config: OkxOrderBookConfig;
  book: OrderBook;
  socket: WebSocket | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  heartbeatTimer: ReturnType<typeof setInterval> | null;
  lastMessageAt: number;
  connectionGeneration: number;
}

export class OkxOrderBookClient {
  private readonly wsUrl = "wss://ws.okx.com/ws/v5/public";

  private states = new Map<string, SymbolState>();
  private stopped = true;
  private registered = true;
  private stopTask: Promise<void> | null = null;
  private shutdownComplete = false;
  private shutdownFailed = false;

  constructor(configs: OkxOrderBookConfig[], private readonly connectSocket: OpenWebSocket = openWebSocket) {
    if (configs.length === 0) {
      throw new Error("At least one OKX symbol is required");
    }

    for (const config of configs) {
      if (this.states.has(config.symbol)) {
        throw new Error(`Duplicate symbol: ${config.symbol}`);
      }

      const state: SymbolState = {
        config,
        book: new OrderBook(),
        socket: null,
        reconnectTimer: null,
        heartbeatTimer: null,
        lastMessageAt: 0,
        connectionGeneration: 0,
      };

      this.states.set(config.symbol, state);

      orderBookManager.register("okx", config.symbol, state.book);
    }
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
      "okx",
      state.config.symbol,
      connectionState,
    );
  }

  start(): void {
    if (!this.stopped) return;
    if (this.shutdownFailed) {
      throw new Error("Cannot restart OKX adapter after shutdown failure.");
    }
    if (this.stopTask && !this.shutdownComplete) {
      throw new Error("Cannot start OKX adapter while shutdown is pending.");
    }

    this.stopTask = null;
    this.shutdownComplete = false;

    if (!this.registered) {
      for (const state of this.states.values()) {
        orderBookManager.register("okx", state.config.symbol, state.book);
      }

      this.registered = true;
    }

    this.stopped = false;

    for (const state of this.states.values()) {
      this.connect(state);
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

      if (state.reconnectTimer) {
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = null;
      }

      this.stopHeartbeat(state);

      state.book.invalidate();

      if (state.socket) {
        sockets.push({ state, socket: state.socket });
      }
    }

    if (this.registered) {
      for (const state of this.states.values()) {
        orderBookManager.remove("okx", state.config.symbol);
      }

      this.registered = false;
    }

    this.stopTask = closeWebSockets(
      sockets.map(({ state, socket }) => ({
        socket,
        label: `OKX ${state.config.symbol}`,
      })),
    ).then(() => {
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

    this.updateConnectionState(state, "connecting");

    console.log(`[OKX MULTI BOOK] Connecting ${state.config.symbol}...`);

    const socket = this.connectSocket(this.wsUrl, {
      handshakeTimeout: 10000,
      perMessageDeflate: false,
    });

    state.socket = socket;

    socket.on("open", () => {
      if (this.stopped || generation !== state.connectionGeneration) {
        return;
      }

      console.log(`[OKX MULTI BOOK] ${state.config.symbol} connected.`);

      state.lastMessageAt = Date.now();

      this.updateConnectionState(state, "synchronizing");

      this.startHeartbeat(state, generation);

      socket.send(
        JSON.stringify({
          op: "subscribe",
          args: [
            {
              channel: "books",
              instId: state.config.exchangeSymbol,
            },
          ],
        }),
      );
    });

    socket.on("message", (rawData) => {
      if (this.stopped || generation !== state.connectionGeneration) {
        return;
      }

      state.lastMessageAt = Date.now();

      const message = rawData.toString();

      if (message === "ping") {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send("pong");
        }
        return;
      }

      if (message === "pong") return;

      try {
        const parsed = JSON.parse(message);

        if (parsed.event === "error") {
          console.error(
            `[OKX MULTI BOOK] ${state.config.symbol} subscription error:`,
            parsed,
          );

          this.invalidateBook(state, generation, new Error("OKX subscription was rejected."));
          return;
        }

        if (!parsed.action || !parsed.data) return;
        if (parsed.arg?.instId !== state.config.exchangeSymbol) {
          throw new Error("OKX order-book symbol does not match the subscription.");
        }

        this.handleBookEvent(state, parsed as OkxBookEvent, generation);
      } catch (error) {
        console.error(
          `[OKX MULTI BOOK] ${state.config.symbol} message error:`,
          error,
        );
        this.invalidateBook(state, generation, error);
      }
    });

    socket.on("error", (error) => {
      if (generation !== state.connectionGeneration) return;

      console.error(
        `[OKX MULTI BOOK] ${state.config.symbol} WebSocket error:`,
        error.message,
      );

      this.invalidateBook(state, generation, error);
    });

    socket.on("close", () => {
      if (generation !== state.connectionGeneration) return;

      console.warn(`[OKX MULTI BOOK] ${state.config.symbol} disconnected.`);

      state.socket = null;

      this.stopHeartbeat(state);

      state.book.invalidate();

      this.updateConnectionState(state, "disconnected");

      this.scheduleReconnect(state, generation);
    });
  }

  private handleBookEvent(
    state: SymbolState,
    event: OkxBookEvent,
    generation: number,
  ): void {
    if (this.stopped || generation !== state.connectionGeneration) return;
    try {
      const data = event.data?.[0];
      if (!data) throw new Error("Missing OKX order-book data.");
      if (!Number.isSafeInteger(data.seqId) || !Number.isSafeInteger(data.prevSeqId)) {
        throw new Error("Invalid OKX sequence ID.");
      }

      if (event.action === "snapshot") {
        if (state.book.isValid() && data.seqId < state.book.getUpdateId()) {
          throw new Error("Stale OKX order-book snapshot.");
        }
        state.book.loadSnapshot({
          bids: this.parseLevels(data.bids),
          asks: this.parseLevels(data.asks),
          updateId: data.seqId,
        });

        this.updateConnectionState(state, "connected");

        console.log(`[OKX MULTI BOOK] ${state.config.symbol} synchronized.`);

        return;
      }

      if (event.action !== "update") throw new Error("Unknown OKX order-book action.");
      if (!state.book.isValid()) return;

      const currentSequence = state.book.getUpdateId();
      if (data.seqId === currentSequence) return;

      if (data.prevSeqId !== currentSequence) {
        if (data.seqId < currentSequence && data.seqId > data.prevSeqId) return;
        throw new Error(
          `OKX order-book sequence gap: expected ${currentSequence}, received ${data.prevSeqId}.`,
        );
      }

      // A linked update can reset the sequence after venue maintenance.
      state.book.applyUpdate(
        this.parseLevels(data.bids),
        this.parseLevels(data.asks),
        data.seqId,
      );
    } catch (error) {
      this.invalidateBook(state, generation, error);
    }
  }

  private parseLevels(levels: string[][]) {
    if (!Array.isArray(levels)) throw new Error("Invalid OKX order-book levels.");
    return levels.map((level) => {
      if (!Array.isArray(level) || level.length < 2 ||
          typeof level[0] !== "string" || typeof level[1] !== "string") {
        throw new Error("Malformed OKX order-book level.");
      }
      return { price: level[0], quantity: level[1] };
    });
  }

  private invalidateBook(state: SymbolState, generation: number, error: unknown): void {
    if (this.stopped || generation !== state.connectionGeneration) return;
    console.error(`[OKX MULTI BOOK] ${state.config.symbol} book invalid:`, error);
    state.book.invalidate();
    this.updateConnectionState(state, "synchronizing");
    state.socket?.close();
  }

  private startHeartbeat(state: SymbolState, generation: number): void {
    this.stopHeartbeat(state);

    state.heartbeatTimer = setInterval(() => {
      if (this.stopped || generation !== state.connectionGeneration) {
        return;
      }

      if (state.socket?.readyState !== WebSocket.OPEN) return;

      if (Date.now() - state.lastMessageAt > 25000) {
        console.warn(
          `[OKX MULTI BOOK] ${state.config.symbol} heartbeat timeout.`,
        );

        state.socket.close();
      }
    }, 5000);
  }

  private stopHeartbeat(state: SymbolState): void {
    if (state.heartbeatTimer) {
      clearInterval(state.heartbeatTimer);
      state.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(state: SymbolState, generation: number): void {
    if (
      this.stopped ||
      generation !== state.connectionGeneration ||
      state.reconnectTimer
    ) {
      return;
    }

    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;

      if (this.stopped || generation !== state.connectionGeneration) {
        return;
      }

      this.connect(state);
    }, 2000);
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
