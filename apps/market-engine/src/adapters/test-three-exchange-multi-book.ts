import { BinanceOrderBookClient } from "./binance/binance-orderbook-client.js";
import { BybitOrderBookClient } from "./bybit/bybit-orderbook-client.js";
import { OkxOrderBookClient } from "./okx/okx-orderbook-client.js";

const symbols = ["BTC/USDT", "ETH/USDT"];

const binance = new BinanceOrderBookClient(
  symbols.map((symbol) => ({
    symbol,
    exchangeSymbol: symbol.replace("/", ""),
  })),
);

const okx = new OkxOrderBookClient(
  symbols.map((symbol) => ({
    symbol,
    exchangeSymbol: symbol.replace("/", "-"),
  })),
);

const bybit = new BybitOrderBookClient(
  symbols.map((symbol) => ({
    symbol,
    exchangeSymbol: symbol.replace("/", ""),
  })),
);

let printTimer: ReturnType<typeof setInterval> | null = null;
let stopTimer: ReturnType<typeof setTimeout> | null = null;
let stopped = false;

function printStatus(): void {
  const clients = [
    { name: "BINANCE", client: binance },
    { name: "OKX", client: okx },
    { name: "BYBIT", client: bybit },
  ];

  let synchronized = 0;

  console.log("\n========== THREE EXCHANGE STATUS ==========");

  for (const exchange of clients) {
    console.log(`\n========== ${exchange.name} ==========`);

    for (const symbol of symbols) {
      const book = exchange.client.getBook(symbol);

      console.log(`\n${symbol}`);

      if (!book) {
        console.log("Status: Waiting for snapshot...");
        continue;
      }

      synchronized++;

      console.log("Best Bid:", book.bids[0]);
      console.log("Best Ask:", book.asks[0]);
      console.log("Update ID:", book.updateId);
      console.log("Data Age:", Date.now() - book.lastUpdatedAt, "ms");
    }
  }

  console.log("\n===========================================");
  console.log(`[INTEGRATION TEST] Synchronized: ${synchronized}/6`);
}

function stopTest(): void {
  if (stopped) return;
  stopped = true;

  if (printTimer) clearInterval(printTimer);
  if (stopTimer) clearTimeout(stopTimer);

  binance.stop();
  okx.stop();
  bybit.stop();

  console.log("\n[INTEGRATION TEST] All clients stopped.");
}

process.once("SIGINT", () => {
  stopTest();
  process.exit(0);
});

process.once("SIGTERM", () => {
  stopTest();
  process.exit(0);
});

binance.start();
okx.start();
bybit.start();

printTimer = setInterval(printStatus, 2000);

// Automatically stop after 30 seconds.
stopTimer = setTimeout(() => {
  printStatus();
  stopTest();
  process.exit(0);
}, 30000);
