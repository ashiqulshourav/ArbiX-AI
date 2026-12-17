import WebSocket from "ws";
import { orderBookManager } from "../../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook } from "../../orderbook/order-book.js";
import { closeWebSockets, openWebSocket, type OpenWebSocket } from "../websocket-shutdown.js";

export interface BybitOrderBookConfig {
  symbol: string;
  exchangeSymbol: string;
}

interface BybitBookData {
  s: string;
  b: string[][];
  a: string[][];
  u: number;
  seq: number;
  ts: number;
}

interface BybitBookEvent {
  topic: string;
  type: "snapshot" | "delta";
  data: BybitBookData;
}

interface SymbolState {
  config: BybitOrderBookConfig;
  book: OrderBook;
}

type ConnectionState =
  | "connecting"
  | "synchronizing"
  | "connected"
  | "disconnected";

const SUBSCRIPTION_BATCH_SIZE = 10;
const HEARTBEAT_INTERVAL_MS = 20_000;
const HEARTBEAT_TIMEOUT_MS = 40_000;
const RECONNECT_DELAY_MS = 2_000;

export class BybitOrderBookClient {
  private readonly wsUrl = "wss://stream.bybit.com/v5/public/spot";

  private readonly states = new Map<string, SymbolState>();
  private readonly topicStates = new Map<string, SymbolState>();

  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  private lastMessageAt = 0;
  private connectionGeneration = 0;
  private stopped = true;
  private registered = true;

  private reconnectBlocked = false;
  private stopTask: Promise<void> | null = null;
  private shutdownComplete = false;
  private shutdownFailed = false;

  constructor(configs: BybitOrderBookConfig[], private readonly connectSocket: OpenWebSocket = openWebSocket) {
    if (configs.length === 0) {
      throw new Error("At least one Bybit symbol is required");
    }

    for (const config of configs) {
      if (this.states.has(config.symbol)) {
        throw new Error(`Duplicate symbol: ${config.symbol}`);
      }

      const topic = `orderbook.50.${config.exchangeSymbol}`;

      if (this.topicStates.has(topic)) {
        throw new Error(`Duplicate Bybit order book topic: ${topic}`);
      }

      const state: SymbolState = {
        config,
        book: new OrderBook(),
      };

      this.states.set(config.symbol, state);
      this.topicStates.set(topic, state);

      orderBookManager.register("bybit", config.symbol, state.book);
    }
  }

  private updateConnectionState(
    state: SymbolState,
    connectionState: ConnectionState,
  ): void {
    orderBookManager.setConnectionState(
      "bybit",
      state.config.symbol,
      connectionState,
    );
  }

  private updateAllConnectionStates(connectionState: ConnectionState): void {
    for (const state of this.states.values()) {
      this.updateConnectionState(state, connectionState);
    }
  }

  start(): void {
    if (!this.stopped) return;
    if (this.shutdownFailed) {
      throw new Error("Cannot restart Bybit adapter after shutdown failure.");
    }
    if (this.stopTask && !this.shutdownComplete) {
      throw new Error("Cannot start Bybit adapter while shutdown is pending.");
    }

    this.stopTask = null;
    this.shutdownComplete = false;

    if (!this.registered) {
      for (const state of this.states.values()) {
        orderBookManager.register("bybit", state.config.symbol, state.book);
      }

      this.registered = true;
    }

    this.reconnectBlocked = false;

    this.stopped = false;
    this.connect();
  }

  stop(): Promise<void> {
    if (this.stopTask) return this.stopTask;

    this.stopped = true;
    this.connectionGeneration++;

    this.updateAllConnectionStates("disconnected");

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.stopHeartbeat();

    for (const state of this.states.values()) {
      state.book.invalidate();
    }

    const socket = this.socket;

    if (this.registered) {
      for (const state of this.states.values()) {
        orderBookManager.remove("bybit", state.config.symbol);
      }

      this.registered = false;
    }

    this.stopTask = closeWebSockets(
      socket
        ? [{ socket, label: "Bybit shared order book socket" }]
        : [],
    ).then(() => {
      if (this.socket === socket) this.socket = null;
      this.shutdownComplete = true;
    }).catch((error: unknown) => {
      this.shutdownFailed = true;
      throw error;
    });

    return this.stopTask;
  }

  private connect(): void {
    if (this.stopped) return;

    const generation = ++this.connectionGeneration;

    this.updateAllConnectionStates("connecting");

    console.log(
      `[BYBIT MULTI BOOK] Connecting shared socket for ${this.states.size} symbols...`,
    );

    const socket = this.connectSocket(this.wsUrl, {
      handshakeTimeout: 10000,
      perMessageDeflate: false,
    });

    this.socket = socket;

    socket.on("open", () => {
      if (this.stopped || generation !== this.connectionGeneration) {
        return;
      }

      this.updateAllConnectionStates("synchronizing");

      this.lastMessageAt = Date.now();
      this.startHeartbeat(generation);

      console.log(
        `[BYBIT MULTI BOOK] Shared socket connected. Subscribing ${this.states.size} symbols...`,
      );

      this.subscribeAll(socket);
    });

    socket.on("message", (rawData) => {
      if (this.stopped || generation !== this.connectionGeneration) {
        return;
      }

      this.lastMessageAt = Date.now();

      try {
        const parsed = JSON.parse(rawData.toString());

        if (parsed.op === "ping" || parsed.op === "pong") {
          return;
        }

        if (parsed.success === false) {
          console.error("[BYBIT MULTI BOOK] WebSocket request failed:", parsed);
          this.invalidateConnection(generation);
          return;
        }

        if (parsed.op === "subscribe") {
          console.log("[BYBIT MULTI BOOK] Subscription acknowledged.");
          return;
        }

        if (!parsed.topic || !parsed.type || !parsed.data) {
          return;
        }

        const state = this.topicStates.get(parsed.topic);

        if (!state) {
          return;
        }

        const event = parsed as BybitBookEvent;
        this.handleBookEvent(state, event, generation);
      } catch (error) {
        console.error("[BYBIT MULTI BOOK] Message processing error:", error);
        this.invalidateConnection(generation);
      }
    });

    socket.on("unexpected-response", (_request, response) => {
      if (generation !== this.connectionGeneration) return;

      const statusCode = response.statusCode;
      let responseBody = "";

      response.on("data", (chunk: Buffer) => {
        if (responseBody.length < 2000) {
          responseBody += chunk.toString();
        }
      });

      response.on("end", () => {
        if (this.stopped || generation !== this.connectionGeneration) return;
        console.error(
          `[BYBIT MULTI BOOK] Handshake rejected: HTTP ${statusCode}`,
          {
            statusMessage: response.statusMessage,
            headers: response.headers,
            body: responseBody,
          },
        );

        socket.terminate();
      });

      if (statusCode === 403) {
        this.reconnectBlocked = true;
        this.updateAllConnectionStates("disconnected");
        this.stopHeartbeat();

        console.error(
          "[BYBIT MULTI BOOK] Reconnect disabled after HTTP 403. Manual restart required.",
        );
      }

      response.resume();
    });

    socket.on("error", (error) => {
      if (generation !== this.connectionGeneration) return;

      console.error("[BYBIT MULTI BOOK] WebSocket error:", error.message);
      this.invalidateConnection(generation);
    });

    socket.on("close", () => {
      if (generation !== this.connectionGeneration) return;

      console.warn("[BYBIT MULTI BOOK] Shared socket disconnected.");

      this.socket = null;

      this.updateAllConnectionStates("disconnected");

      for (const state of this.states.values()) {
        state.book.invalidate();
      }

      this.stopHeartbeat();
      this.scheduleReconnect(generation);
    });
  }

  private subscribeAll(socket: WebSocket): void {
    const topics = Array.from(this.topicStates.keys());

    for (
      let index = 0;
      index < topics.length;
      index += SUBSCRIPTION_BATCH_SIZE
    ) {
      const batch = topics.slice(index, index + SUBSCRIPTION_BATCH_SIZE);

      socket.send(
        JSON.stringify({
          op: "subscribe",
          args: batch,
        }),
      );

      console.log(
        `[BYBIT MULTI BOOK] Subscription batch ${Math.floor(index / SUBSCRIPTION_BATCH_SIZE) + 1}: ${batch.length} topics`,
      );
    }
  }

  private handleBookEvent(
    state: SymbolState,
    event: BybitBookEvent,
    generation: number,
  ): void {
    if (generation !== this.connectionGeneration) return;

    try {
      const data = event.data;
      if (!data || !Array.isArray(data.b) || !Array.isArray(data.a)) {
        throw new Error("Invalid Bybit order-book event.");
      }
      if (data.s !== state.config.exchangeSymbol || !Number.isSafeInteger(data.u)) {
        throw new Error("Invalid Bybit symbol or update ID.");
      }

      if (event.type === "snapshot") {
        if (state.book.isValid() && data.u !== 1 && data.u < state.book.getUpdateId()) {
          throw new Error("Stale Bybit order-book snapshot.");
        }
        state.book.loadSnapshot({
          bids: this.parseLevels(data.b),
          asks: this.parseLevels(data.a),
          updateId: data.u,
        });

        this.updateConnectionState(state, "connected");

        console.log(`[BYBIT MULTI BOOK] ${state.config.symbol} synchronized.`);

        return;
      }

      if (event.type !== "delta") throw new Error("Unknown Bybit order-book event type.");
      if (!state.book.isValid()) return;

      // Bybit uses update ID 1 to indicate a book reset; its stream does not
      // promise contiguous update IDs, so other gaps cannot be inferred safely.
      if (data.u === 1) {
        console.warn(
          `[BYBIT MULTI BOOK] ${state.config.symbol} reset detected. Reconnecting shared socket.`,
        );

        state.book.invalidate();
        this.updateConnectionState(state, "synchronizing");

        this.socket?.close();
        return;
      }

      const currentUpdateId = state.book.getUpdateId();
      if (data.u <= currentUpdateId) return;

      state.book.applyUpdate(
        this.parseLevels(data.b),
        this.parseLevels(data.a),
        data.u,
      );
    } catch (error) {
      console.error(`[BYBIT MULTI BOOK] ${state.config.symbol} book invalid:`, error);
      this.invalidateConnection(generation);
    }
  }

  private parseLevels(levels: string[][]) {
    if (!Array.isArray(levels)) throw new Error("Invalid Bybit order-book levels.");
    return levels.map((level) => {
      if (!Array.isArray(level) || level.length < 2 ||
          typeof level[0] !== "string" || typeof level[1] !== "string") {
        throw new Error("Malformed Bybit order-book level.");
      }
      return { price: level[0], quantity: level[1] };
    });
  }

  private invalidateConnection(generation: number): void {
    if (this.stopped || generation !== this.connectionGeneration) return;
    for (const state of this.states.values()) {
      state.book.invalidate();
      this.updateConnectionState(state, "synchronizing");
    }
    this.socket?.close();
  }

  private startHeartbeat(generation: number): void {
    this.stopHeartbeat();

    this.heartbeatTimer = setInterval(() => {
      if (this.stopped || generation !== this.connectionGeneration) {
        return;
      }

      const socket = this.socket;

      if (socket?.readyState !== WebSocket.OPEN) return;

      if (Date.now() - this.lastMessageAt > HEARTBEAT_TIMEOUT_MS) {
        console.warn("[BYBIT MULTI BOOK] Shared socket heartbeat timeout.");
        socket.close();
        return;
      }

      socket.send(JSON.stringify({ op: "ping" }));
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(generation: number): void {
    if (
      this.stopped ||
      this.reconnectBlocked ||
      generation !== this.connectionGeneration ||
      this.reconnectTimer
    ) {
      return;
    }

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;

      if (this.stopped || generation !== this.connectionGeneration) {
        return;
      }

      this.connect();
    }, RECONNECT_DELAY_MS);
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
