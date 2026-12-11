import WebSocket from "ws";
import type { MarketTicker } from "../market/market-store.js";

const URL = "wss://ws.okx.com:8443/ws/v5/public";
const SYMBOL = "BTC-USDT";

let socket: WebSocket | undefined;
let stopped = false;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let reconnectAttempt = 0;

function connect(onTicker: (ticker: MarketTicker) => void) {
  if (stopped) return;

  console.log("[OKX] Connecting...");

  socket = new WebSocket(URL);

  socket.on("open", () => {
    reconnectAttempt = 0;

    console.log("[OKX] Connected");

    socket?.send(
      JSON.stringify({
        op: "subscribe",
        args: [{ channel: "tickers", instId: SYMBOL }],
      }),
    );
  });

  socket.on("message", (raw) => {
    try {
      const message = JSON.parse(raw.toString());

      if (message.event === "subscribe") {
        console.log("[OKX] Subscribed: BTC-USDT");
        return;
      }

      if (message.event === "error") {
        console.error("[OKX] Subscription error:", message.msg);
        return;
      }

      if (!Array.isArray(message.data)) return;

      for (const data of message.data) {
        const bidPrice = Number(data.bidPx);
        const askPrice = Number(data.askPx);
        const bidQty = Number(data.bidSz);
        const askQty = Number(data.askSz);

        if (
          data.instId !== SYMBOL ||
          !Number.isFinite(bidPrice) ||
          !Number.isFinite(askPrice) ||
          !Number.isFinite(bidQty) ||
          !Number.isFinite(askQty) ||
          bidPrice <= 0 ||
          askPrice < bidPrice ||
          bidQty <= 0 ||
          askQty <= 0
        )
          continue;

        onTicker({
          exchange: "okx",
          symbol: "BTC/USDT",
          bidPrice,
          bidQty,
          askPrice,
          askQty,
          receivedAt: Date.now(),
          exchangeTimestamp: Number(data.ts),
        });
      }
    } catch {
      console.error("[OKX] Invalid message");
    }
  });

  socket.on("error", (error) => {
    console.error("[OKX] Error:", error.message);
  });

  socket.on("close", () => {
    if (stopped) return;

    reconnectAttempt++;
    const delay = Math.min(1000 * 2 ** (reconnectAttempt - 1), 30000);

    console.warn(`[OKX] Reconnecting in ${delay}ms`);
    reconnectTimer = setTimeout(() => connect(onTicker), delay);
  });
}

export function startOkxFeed(onTicker: (ticker: MarketTicker) => void) {
  stopped = false;
  connect(onTicker);
}

export function stopOkxFeed() {
  stopped = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  socket?.close();
  console.log("[OKX] Stopped");
}
