import WebSocket from "ws";
import { OrderBook } from "../orderbook/order-book.js";

const WS_URL = "wss://ws.okx.com/ws/v5/public";
const SYMBOL = "BTC-USDT";

interface OkxBookEvent {
  action: "snapshot" | "update";
  data: {
    bids: string[][];
    asks: string[][];
    seqId: number;
    prevSeqId: number;
    ts: string;
  }[];
}

const book = new OrderBook();

let socket: WebSocket | null = null;
let stopped = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let lastMessageAt = Date.now();
let lastPrintAt = 0;

function parseLevels(levels: string[][]) {
  return levels.map(([price, quantity]) => ({
    price,
    quantity,
  }));
}

function printBook(): void {
  if (!book.isValid()) return;

  const now = Date.now();

  // Avoid flooding the terminal.
  if (now - lastPrintAt < 1000) return;
  lastPrintAt = now;

  console.log("\n========== OKX ORDER BOOK ==========");
  console.log("Symbol:", SYMBOL);
  console.log("Sequence ID:", book.getUpdateId());
  console.log("Best Bid:", book.getBestBid());
  console.log("Best Ask:", book.getBestAsk());
  console.log("Top 5 Bids:", book.getBids(5));
  console.log("Top 5 Asks:", book.getAsks(5));
  console.log("Book Age:", now - book.getLastUpdatedAt(), "ms");
  console.log("====================================");
}

function handleBookEvent(event: OkxBookEvent): void {
  const data = event.data?.[0];

  if (!data) return;

  if (event.action === "snapshot") {
    book.loadSnapshot({
      bids: parseLevels(data.bids),
      asks: parseLevels(data.asks),
      updateId: data.seqId,
    });

    console.log("[OKX BOOK] Snapshot synchronized.");
    printBook();
    return;
  }

  if (!book.isValid()) return;

  const currentSequence = book.getUpdateId();

  if (data.prevSeqId !== currentSequence) {
    console.error(
      `[OKX BOOK] Sequence gap. Expected prevSeqId ${currentSequence}, received ${data.prevSeqId}`,
    );

    book.invalidate();
    socket?.close();
    return;
  }

  book.applyUpdate(parseLevels(data.bids), parseLevels(data.asks), data.seqId);

  printBook();
}

function startHeartbeat(): void {
  if (heartbeatTimer) clearInterval(heartbeatTimer);

  heartbeatTimer = setInterval(() => {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;

    if (Date.now() - lastMessageAt > 25000) {
      console.warn("[OKX BOOK] Heartbeat timeout. Reconnecting...");
      socket.close();
    }
  }, 5000);
}

function scheduleReconnect(): void {
  if (stopped || reconnectTimer) return;

  book.invalidate();

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, 2000);
}

function connect(): void {
  if (stopped) return;

  console.log("[OKX BOOK] Connecting...");

  socket = new WebSocket(WS_URL);

  socket.on("open", () => {
    console.log("[OKX BOOK] WebSocket connected.");

    lastMessageAt = Date.now();
    startHeartbeat();

    socket?.send(
      JSON.stringify({
        op: "subscribe",
        args: [
          {
            channel: "books",
            instId: SYMBOL,
          },
        ],
      }),
    );
  });

  socket.on("message", (rawData) => {
    lastMessageAt = Date.now();

    const message = rawData.toString();

    if (message === "ping") {
      socket?.send("pong");
      return;
    }

    if (message === "pong") return;

    try {
      const parsed = JSON.parse(message);

      if (parsed.event === "error") {
        console.error("[OKX BOOK] Subscription error:", parsed);
        socket?.close();
        return;
      }

      if (!parsed.action || !parsed.data) return;

      handleBookEvent(parsed as OkxBookEvent);
    } catch (error) {
      console.error("[OKX BOOK] Message error:", error);
    }
  });

  socket.on("error", (error) => {
    console.error("[OKX BOOK] WebSocket error:", error.message);
  });

  socket.on("close", () => {
    console.warn("[OKX BOOK] WebSocket disconnected.");

    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }

    book.invalidate();
    scheduleReconnect();
  });
}

export function startOkxOrderBook(): void {
  stopped = false;
  connect();
}

export function stopOkxOrderBook(): void {
  stopped = true;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  book.invalidate();
  socket?.close();
  socket = null;

  console.log("[OKX BOOK] Stopped.");
}

export function getOkxOrderBook() {
  const snapshot = book.getSnapshot(100);

  if (!snapshot) return null;

  return {
    ...snapshot,
    lastUpdatedAt: book.getLastUpdatedAt(),
  };
}
