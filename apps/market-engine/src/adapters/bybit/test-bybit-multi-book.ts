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

function stopTest(): void {
  if (printTimer) {
    clearInterval(printTimer);
    printTimer = null;
  }

  client.stop();

  console.log("\n[BYBIT TEST] Stopped.");
}

process.on("SIGINT", stopTest);
process.on("SIGTERM", stopTest);

client.start();

printTimer = setInterval(printStatus, 2000);
