import { orderBookManager } from "../../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook, type PriceLevel } from "../../orderbook/order-book.js";
import { closeWebSockets, openWebSocket, type OpenWebSocket } from "../websocket-shutdown.js";
import type WebSocket from "ws";

const GATE_SPOT_URL = "wss://api.gateio.ws/ws/v4/";
const CHANNEL = "spot.obu";
const DEPTH = 50;
const SYNC_TIMEOUT_MS = 20_000;
const HEARTBEAT_MS = 15_000;
const CLOCK_TOLERANCE_MS = 1_000;

interface GateMarket {
  symbol: string;
  exchangeSymbol: string;
}

interface GateStream {
  symbol: string;
  book: OrderBook;
}

interface GateMessage {
  channel?: string;
  event?: string;
  error?: unknown;
  result?: {
    status?: string;
    s?: string;
    full?: boolean;
    U?: number;
    u?: number;
    t?: number;
    b?: unknown;
    a?: unknown;
  };
}

function levels(value: unknown): PriceLevel[] {
  if (!Array.isArray(value)) throw new Error("Expected Gate.io depth levels.");
  return value.map((pair: unknown) => {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" || typeof pair[1] !== "string") {
      throw new Error("Invalid Gate.io depth level.");
    }
    return { price: pair[0], quantity: pair[1] };
  });
}

export class GateOrderBookClient {
  private readonly streams = new Map<string, GateStream>();
  private socket: WebSocket | null = null;
  private stopped = true;
  private stopTask: Promise<void> | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private syncDeadline: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private attempts = 0;
  private awaitingPong = false;

  constructor(markets: readonly GateMarket[], private readonly connectSocket: OpenWebSocket = openWebSocket) {
    if (markets.length === 0) throw new Error("Gate.io requires at least one market.");
    const symbols = new Set<string>();
    for (const { symbol, exchangeSymbol } of markets) {
      const stream = `ob.${exchangeSymbol}.${DEPTH}`;
      if (this.streams.has(stream) || symbols.has(symbol)) throw new Error("Duplicate Gate.io market.");
      this.streams.set(stream, { symbol, book: new OrderBook(DEPTH) });
      symbols.add(symbol);
    }
  }

  start(): void {
    if (!this.stopped) return;
    if (this.socket) throw new Error("Gate.io socket shutdown is unconfirmed.");
    this.stopped = false;
    this.attempts = 0;
    this.stopTask = null;
    for (const { symbol, book } of this.streams.values()) orderBookManager.register("gate", symbol, book);
    this.connect();
  }

  stop(): Promise<void> {
    if (this.stopTask) return this.stopTask;
    this.stopped = true;
    clearTimeout(this.retry);
    this.clearSocketTimers();
    for (const { symbol, book } of this.streams.values()) {
      book.invalidate();
      if (orderBookManager.get("gate", symbol) === book) orderBookManager.remove("gate", symbol);
    }
    const socket = this.socket;
    this.stopTask = closeWebSockets(socket ? [{ socket, label: "Gate.io spot" }] : []);
    return this.stopTask;
  }

  private connect(): void {
    const socket = this.connectSocket(GATE_SPOT_URL, { perMessageDeflate: false });
    this.socket = socket;
    let disconnected = false;
    const current = () => !disconnected && !this.stopped && this.socket === socket;
    for (const { symbol } of this.streams.values()) orderBookManager.setConnectionState("gate", symbol, "connecting");

    const disconnect = (reason: string) => {
      if (!current()) return;
      disconnected = true;
      console.warn(`[GATE SPOT] ${reason}`);
      this.invalidateBooks();
      this.clearSocketTimers();
      socket.terminate();
    };

    this.syncDeadline = setTimeout(() => disconnect("Handshake or depth snapshot timed out."), SYNC_TIMEOUT_MS).unref();
    socket.once("open", () => {
      if (!current()) return;
      for (const { symbol } of this.streams.values()) orderBookManager.setConnectionState("gate", symbol, "synchronizing");
      this.heartbeat = setInterval(() => {
        if (!current()) return;
        if (this.awaitingPong) return disconnect("Heartbeat timed out.");
        this.awaitingPong = true;
        socket.send(JSON.stringify({ time: Math.floor(Date.now() / 1000), channel: "spot.ping" }),
          (error) => { if (error) disconnect(error.message); });
      }, HEARTBEAT_MS).unref();
      socket.send(JSON.stringify({
        time: Math.floor(Date.now() / 1000), channel: CHANNEL, event: "subscribe", payload: [...this.streams.keys()],
      }), (error) => { if (error) disconnect(error.message); });
    });
    socket.on("message", (raw) => {
      if (!current()) return;
      try {
        this.onMessage(JSON.parse(raw.toString()) as GateMessage);
      } catch (error) {
        disconnect(error instanceof Error ? error.message : String(error));
      }
    });
    socket.on("error", (error) => {
      if (!current()) return;
      if (socket.readyState === socket.OPEN) disconnect(error.message);
      else console.warn(`[GATE SPOT] ${error.message}`);
    });
    socket.once("close", () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.clearSocketTimers();
      if (this.stopped) return;
      this.invalidateBooks();
      const delay = Math.min(2_000 * 2 ** this.attempts++, 30_000);
      this.retry = setTimeout(() => { if (!this.stopped) this.connect(); }, delay).unref();
    });
  }

  private onMessage(message: GateMessage): void {
    if (message.channel === "spot.pong" && !message.error) {
      this.awaitingPong = false;
      return;
    }
    if (message.channel !== CHANNEL) return;
    if (message.error || (message.event === "subscribe" && message.result?.status !== "success")) {
      throw new Error("Gate.io rejected the depth subscription.");
    }
    if (message.event !== "update") return;
    const update = message.result;
    if (!update?.s) throw new Error("Missing Gate.io depth stream identity.");
    const stream = this.streams.get(update.s);
    if (!stream) return;

    const { book, symbol } = stream;
    const { full, U, u, t } = update;
    const receivedAt = Date.now();
    if (typeof t !== "number" || !Number.isSafeInteger(t) || t <= 0 || t > receivedAt + CLOCK_TOLERANCE_MS ||
        typeof u !== "number" || !Number.isSafeInteger(u) || u < 0) {
      throw new Error("Invalid Gate.io depth sequence or timestamp.");
    }
    const observedAt = Math.min(t, receivedAt);
    if (full === true) {
      if (book.isValid() && observedAt < book.getLastUpdatedAt()) return;
      book.loadSnapshot({ bids: levels(update.b), asks: levels(update.a), updateId: u }, observedAt);
      orderBookManager.setConnectionState("gate", symbol, "connected");
      if ([...this.streams.values()].every(({ book }) => book.isValid())) {
        clearTimeout(this.syncDeadline);
        this.attempts = 0;
      }
      return;
    }
    if (!book.isValid()) return;
    if (typeof U !== "number" || !Number.isSafeInteger(U) || U < 0 || U > u) {
      throw new Error("Invalid Gate.io delta range.");
    }
    if (u <= book.getUpdateId()) return;
    if (U !== book.getUpdateId() + 1 || observedAt < book.getLastUpdatedAt()) {
      throw new Error(`Gate.io depth continuity lost for ${symbol}.`);
    }
    // An unchanged side is omitted, and an empty delta still advances the stream sequence.
    book.applyUpdate(levels(update.b === undefined ? [] : update.b), levels(update.a === undefined ? [] : update.a), u, observedAt);
  }

  private invalidateBooks(): void {
    for (const { symbol, book } of this.streams.values()) {
      book.invalidate();
      if (orderBookManager.get("gate", symbol) === book) orderBookManager.setConnectionState("gate", symbol, "disconnected");
    }
  }

  private clearSocketTimers(): void {
    clearTimeout(this.syncDeadline);
    clearInterval(this.heartbeat);
    this.awaitingPong = false;
  }
}
