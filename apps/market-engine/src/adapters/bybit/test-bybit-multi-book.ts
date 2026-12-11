import { BybitOrderBookClient } from "./bybit-orderbook-client.js";

const client = new BybitOrderBookClient([
  {
    symbol: "BTC/USDT",
    exchangeSymbol: "BTCUSDT",
  },
  {
    symbol: "ETH/USDT",
    exchangeSymbol: "ETHUSDT",
  },
]);

let printTimer: ReturnType<typeof setInterval> | null = null;
let stopTask: Promise<void> | null = null;

function printStatus(): void {
  console.log("\n========== BYBIT MULTI-BOOK STATUS ==========");

  let synchronized = 0;

  for (const symbol of ["BTC/USDT", "ETH/USDT"]) {
    const book = client.getBook(symbol);

    console.log(`\n${symbol}`);

    if (!book) {
      console.log("Status: Waiting for snapshot...");
      continue;
    }

    synchronized++;

    const now = Date.now();

    console.log("Best Bid:", book.bids[0]);
    console.log("Best Ask:", book.asks[0]);
    console.log("Update ID:", book.updateId);
    console.log("Data Age:", now - book.lastUpdatedAt, "ms");
  }

  console.log("\n=============================================");
  console.log(`[BYBIT TEST] Synchronized: ${synchronized}/2`);
}

function stopTest(): Promise<void> {
  if (stopTask) return stopTask;
  if (printTimer) {
    clearInterval(printTimer);
    printTimer = null;
  }

  stopTask = client.stop().then(() => {
    console.log("\n[BYBIT TEST] Stopped.");
  });
  return stopTask;
}

const handleStop = (): void => {
  void stopTest().catch((error: unknown) => {
    console.error("[BYBIT TEST] Shutdown failed:", error);
    process.exitCode = 1;
  });
};

process.on("SIGINT", handleStop);
process.on("SIGTERM", handleStop);

client.start();

printTimer = setInterval(printStatus, 2000);
