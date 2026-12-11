import { BinanceOrderBookClient } from "./binance-orderbook-client.js";

const client = new BinanceOrderBookClient([
  {
    symbol: "BTC/USDT",
    exchangeSymbol: "BTCUSDT",
  },
]);

let statusTimer: ReturnType<typeof setInterval> | null = null;
let stopped = false;
let shutdownTask: Promise<void> | null = null;

function shutdown(): Promise<void> {
  if (shutdownTask) return shutdownTask;
  if (stopped) return Promise.resolve();
  stopped = true;

  if (statusTimer) {
    clearInterval(statusTimer);
    statusTimer = null;
  }

  shutdownTask = client.stop().then(() => {
    console.log("\n[BTC ONLY TEST] Client stopped.");
  });
  return shutdownTask;
}

const exitAfterShutdown = async (): Promise<void> => {
  try {
    await shutdown();
    process.exit(0);
  } catch (error) {
    console.error("[BTC ONLY TEST] Shutdown failed:", error);
    process.exit(1);
  }
};

process.once("SIGINT", () => { void exitAfterShutdown(); });

process.once("SIGTERM", () => { void exitAfterShutdown(); });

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
  void exitAfterShutdown();
}, 60000);
