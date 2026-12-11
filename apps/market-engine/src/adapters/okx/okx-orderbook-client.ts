import WebSocket from "ws";
import { orderBookManager } from "../../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook } from "../../orderbook/order-book.js";
import { closeWebSockets } from "../websocket-shutdown.js";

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

  constructor(configs: OkxOrderBookConfig[]) {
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

    const socket = new WebSocket(this.wsUrl, {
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

          socket.close();
          return;
        }

        if (!parsed.action || !parsed.data) return;

        this.handleBookEvent(state, parsed as OkxBookEvent, generation);
      } catch (error) {
        console.error(
          `[OKX MULTI BOOK] ${state.config.symbol} message error:`,
          error,
        );
      }
    });

    socket.on("error", (error) => {
      if (generation !== state.connectionGeneration) return;

      console.error(
        `[OKX MULTI BOOK] ${state.config.symbol} WebSocket error:`,
        error.message,
      );

      this.updateConnectionState(state, "disconnected");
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
    const data = event.data?.[0];

    if (!data) return;

    if (event.action === "snapshot") {
      state.book.loadSnapshot({
        bids: this.parseLevels(data.bids),
        asks: this.parseLevels(data.asks),
        updateId: data.seqId,
      });

      this.updateConnectionState(state, "connected");

      console.log(`[OKX MULTI BOOK] ${state.config.symbol} synchronized.`);

      return;
    }

    if (!state.book.isValid()) return;

    const currentSequence = state.book.getUpdateId();

    if (data.prevSeqId !== currentSequence) {
      console.error(
        `[OKX MULTI BOOK] ${state.config.symbol} sequence gap. ` +
          `Expected ${currentSequence}, received ${data.prevSeqId}.`,
      );

      state.book.invalidate();

      this.updateConnectionState(state, "synchronizing");

      if (generation === state.connectionGeneration) {
        state.socket?.close();
      }

      return;
    }

    state.book.applyUpdate(
      this.parseLevels(data.bids),
      this.parseLevels(data.asks),
      data.seqId,
    );
  }

  private parseLevels(levels: string[][]) {
    return levels.map(([price, quantity]) => ({
      price,
      quantity,
    }));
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
