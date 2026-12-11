import WebSocket from "ws";
import { OrderBook } from "../orderbook/order-book.js";

const SYMBOL = "BTCUSDT";
const WS_URL = `wss://stream.binance.com:9443/ws/${SYMBOL.toLowerCase()}@depth@100ms`;
const SNAPSHOT_URL = `https://api.binance.com/api/v3/depth?symbol=${SYMBOL}&limit=1000`;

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

const book = new OrderBook();

let socket: WebSocket | null = null;
let stopped = false;
let syncing = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let buffer: BinanceDepthEvent[] = [];
let lastPrintAt = 0;

function parseLevels(levels: [string, string][]) {
  return levels.map(([price, quantity]) => ({
    price,
    quantity,
  }));
}

function applyEvent(event: BinanceDepthEvent): boolean {
  const currentId = book.getUpdateId();

  // Ignore already processed events.
  if (event.u <= currentId) {
    return true;
  }

  // A sequence gap means our local book is no longer reliable.
  if (event.U > currentId + 1) {
    console.error(
      `[BINANCE BOOK] Sequence gap. Expected ${currentId + 1}, received ${event.U}`,
    );

    return false;
  }

  book.applyUpdate(parseLevels(event.b), parseLevels(event.a), event.u);

  return true;
}

async function synchronizeSnapshot(): Promise<void> {
  if (syncing || stopped) return;

  syncing = true;
  buffer = [];

  try {
    console.log("[BINANCE BOOK] Fetching REST snapshot...");

    const response = await fetch(SNAPSHOT_URL);

    if (!response.ok) {
      throw new Error(`Snapshot HTTP error: ${response.status}`);
    }

    const snapshot = (await response.json()) as BinanceSnapshot;

    if (stopped) return;

    // Keep only events newer than the snapshot.
    const pending = buffer
      .filter((event) => event.u > snapshot.lastUpdateId)
      .sort((a, b) => a.U - b.U);

    // The first applicable event must bridge snapshot + 1.
    const firstEvent = pending[0];

    if (
      firstEvent &&
      !(
        firstEvent.U <= snapshot.lastUpdateId + 1 &&
        firstEvent.u >= snapshot.lastUpdateId + 1
      )
    ) {
      console.warn("[BINANCE BOOK] Snapshot/event mismatch. Retrying...");
      syncing = false;
      setTimeout(() => void synchronizeSnapshot(), 500);
      return;
    }

    book.loadSnapshot({
      bids: parseLevels(snapshot.bids),
      asks: parseLevels(snapshot.asks),
      updateId: snapshot.lastUpdateId,
    });

    let synchronized = true;

    for (const event of pending) {
      if (!applyEvent(event)) {
        synchronized = false;
        break;
      }
    }

    if (!synchronized) {
      book.invalidate();
      syncing = false;
      setTimeout(() => void synchronizeSnapshot(), 500);
      return;
    }

    syncing = false;

    console.log("[BINANCE BOOK] Synchronization complete.");
    printBook();
  } catch (error) {
    syncing = false;

    console.error("[BINANCE BOOK] Snapshot error:", error);

    if (!stopped) {
      setTimeout(() => void synchronizeSnapshot(), 2000);
    }
  }
}

function printBook(): void {
  if (!book.isValid()) return;

  const now = Date.now();

  if (now - lastPrintAt < 1000) return;
  lastPrintAt = now;

  const bid = book.getBestBid();
  const ask = book.getBestAsk();

  console.log("\n========== BINANCE ORDER BOOK ==========");
  console.log("Symbol:", SYMBOL);
  console.log("Update ID:", book.getUpdateId());
  console.log("Best Bid:", bid);
  console.log("Best Ask:", ask);
  console.log("Top 5 Bids:", book.getBids(5));
  console.log("Top 5 Asks:", book.getAsks(5));
  console.log("Book Age:", Date.now() - book.getLastUpdatedAt(), "ms");
}

function scheduleReconnect(): void {
  if (stopped || reconnectTimer) return;

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, 2000);
}

function connect(): void {
  if (stopped) return;

  console.log("[BINANCE BOOK] Connecting...");

  socket = new WebSocket(WS_URL);

  socket.on("open", () => {
    console.log("[BINANCE BOOK] WebSocket connected.");

    // Start buffering events before fetching the snapshot.
    void synchronizeSnapshot();
  });

  socket.on("message", (rawData) => {
    try {
      const event = JSON.parse(rawData.toString()) as BinanceDepthEvent;

      if (event.e !== "depthUpdate") return;

      if (syncing || !book.isValid()) {
        buffer.push(event);

        // Prevent unlimited memory growth during a slow snapshot.
        if (buffer.length > 10000) {
          buffer = buffer.slice(-5000);
          book.invalidate();
        }

        return;
      }

      if (!applyEvent(event)) {
        book.invalidate();
        void synchronizeSnapshot();
        return;
      }

      printBook();
    } catch (error) {
      console.error("[BINANCE BOOK] Message error:", error);
    }
  });

  socket.on("error", (error) => {
    console.error("[BINANCE BOOK] WebSocket error:", error.message);
  });

  socket.on("close", () => {
    console.warn("[BINANCE BOOK] WebSocket disconnected.");

    book.invalidate();
    syncing = false;
    buffer = [];

    scheduleReconnect();
  });
}

export function startBinanceOrderBook(): void {
  stopped = false;
  connect();
}

export function stopBinanceOrderBook(): void {
  stopped = true;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  book.invalidate();
  socket?.close();
  socket = null;

  console.log("[BINANCE BOOK] Stopped.");
}

export function getBinanceOrderBook() {
  const snapshot = book.getSnapshot(100);

  if (!snapshot) return null;

  return {
    ...snapshot,
    lastUpdatedAt: book.getLastUpdatedAt(),
  };
}
