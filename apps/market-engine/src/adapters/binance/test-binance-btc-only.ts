import { BinanceOrderBookClient } from "./binance-orderbook-client.js";

const client = new BinanceOrderBookClient([
  {
    symbol: "BTC/USDT",
    exchangeSymbol: "BTCUSDT",
  },
]);

let statusTimer: ReturnType<typeof setInterval> | null = null;
let stopped = false;

function shutdown(): void {
  if (stopped) return;
  stopped = true;

  if (statusTimer) {
    clearInterval(statusTimer);
    statusTimer = null;
  }

  client.stop();

  console.log("\n[BTC ONLY TEST] Client stopped.");
}

process.once("SIGINT", () => {
  shutdown();
  process.exit(0);
});

process.once("SIGTERM", () => {
  shutdown();
  process.exit(0);
});

client.start();

statusTimer = setInterval(() => {
  const book = client.getBook("BTC/USDT");

  console.log("\n========== BTC ONLY STATUS ==========");

  if (!book) {
    console.log("Status: Waiting for synchronization...");
  } else {
    console.log("Status: SYNCHRONIZED");
    console.log("Update ID:", book.updateId);
    console.log("Best Bid:", book.bids[0]);
    console.log("Best Ask:", book.asks[0]);
    console.log("Data Age:", Date.now() - book.lastUpdatedAt, "ms");
  }
}, 2000);

setTimeout(() => {
  shutdown();
  process.exit(0);
}, 60000);
