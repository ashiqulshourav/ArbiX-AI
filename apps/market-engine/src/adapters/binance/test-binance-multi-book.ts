import { BinanceOrderBookClient } from "./binance-orderbook-client.js";

const client = new BinanceOrderBookClient([
  {
    symbol: "BTC/USDT",
    exchangeSymbol: "BTCUSDT",
  },
  {
    symbol: "ETH/USDT",
    exchangeSymbol: "ETHUSDT",
  },
]);

console.log("====================================");
console.log("   ARBIX AI - BINANCE MULTI BOOK");
console.log("====================================");
console.log("Symbols: BTC/USDT, ETH/USDT");
console.log("Starting live market data...\n");

client.start();

const monitor = setInterval(() => {
  for (const symbol of ["BTC/USDT", "ETH/USDT"]) {
    const book = client.getBook(symbol);

    if (!book) {
      console.log(`${symbol}: Waiting for synchronization...`);
      continue;
    }

    const bestBid = book.bids[0];
    const bestAsk = book.asks[0];
    const ageMs = Date.now() - book.lastUpdatedAt;

    console.log(`\n${symbol}`);
    console.log(`Update ID: ${book.updateId}`);
    console.log(`Best Bid: ${bestBid?.price ?? "N/A"}`);
    console.log(`Best Ask: ${bestAsk?.price ?? "N/A"}`);
    console.log(`Data Age: ${ageMs} ms`);
  }

  console.log("\n------------------------------------");
}, 3000);

function shutdown(): void {
  clearInterval(monitor);
  client.stop();
  console.log("\nBinance multi-book test stopped.");
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
