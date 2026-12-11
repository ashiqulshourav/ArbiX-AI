import WebSocket from "ws";
import type { MarketTicker } from "../market/market-store.js";

const URL = "wss://stream.binance.com:9443/ws/btcusdt@bookTicker";

let socket: WebSocket | undefined;
let stopped = false;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let reconnectAttempt = 0;

function connect(onTicker: (ticker: MarketTicker) => void) {
  if (stopped) return;

  console.log("[BINANCE] Connecting...");

  socket = new WebSocket(URL);

  socket.on("open", () => {
    reconnectAttempt = 0;
    console.log("[BINANCE] Connected: BTCUSDT");
  });

  socket.on("message", (raw) => {
    try {
      const data = JSON.parse(raw.toString());

      const bidPrice = Number(data.b);
      const askPrice = Number(data.a);
      const bidQty = Number(data.B);
      const askQty = Number(data.A);

      if (
        data.s !== "BTCUSDT" ||
        !Number.isFinite(bidPrice) ||
        !Number.isFinite(askPrice) ||
        !Number.isFinite(bidQty) ||
        !Number.isFinite(askQty) ||
        bidPrice <= 0 ||
        askPrice < bidPrice ||
        bidQty <= 0 ||
        askQty <= 0
      )
        return;

      onTicker({
        exchange: "binance",
        symbol: "BTC/USDT",
        bidPrice,
        bidQty,
        askPrice,
        askQty,
        receivedAt: Date.now(),
      });
    } catch {
      console.error("[BINANCE] Invalid message");
    }
  });

  socket.on("error", (error) => {
    console.error("[BINANCE] Error:", error.message);
  });

  socket.on("close", () => {
    if (stopped) return;

    reconnectAttempt++;
    const delay = Math.min(1000 * 2 ** (reconnectAttempt - 1), 30000);

    console.warn(`[BINANCE] Reconnecting in ${delay}ms`);
    reconnectTimer = setTimeout(() => connect(onTicker), delay);
  });
}

export function startBinanceFeed(onTicker: (ticker: MarketTicker) => void) {
  stopped = false;
  connect(onTicker);
}

export function stopBinanceFeed() {
  stopped = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  socket?.close();
  console.log("[BINANCE] Stopped");
}
