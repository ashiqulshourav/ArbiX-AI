import { orderBookManager } from "../../orderbook/multi-coin-orderbook-manager.js";
import { OkxOrderBookClient } from "./okx-orderbook-client.js";

const SYMBOLS = ["BTC/USDT", "ETH/USDT"];

const client = new OkxOrderBookClient([
  { symbol: "BTC/USDT", exchangeSymbol: "BTC-USDT" },
  { symbol: "ETH/USDT", exchangeSymbol: "ETH-USDT" },
]);

let finished = false;
let finishTask: Promise<void> | null = null;

function printStatus(): void {
  console.log("\n========== OKX MULTI-BOOK STATUS ==========");

  for (const symbol of SYMBOLS) {
    const book = orderBookManager.get("okx", symbol);

    if (!book || !book.isValid()) {
      console.log(`${symbol}: Waiting for synchronization...`);
      continue;
    }

    const age = Date.now() - book.getLastUpdatedAt();

    console.log(`\n${symbol}`);
    console.log("Best Bid:", book.getBestBid());
    console.log("Best Ask:", book.getBestAsk());
    console.log("Update ID:", book.getUpdateId());
    console.log("Data Age:", `${age} ms`);
  }

  console.log("\n===========================================\n");
}

function finish(): Promise<void> {
  if (finishTask) return finishTask;
  if (finished) return Promise.resolve();
  finished = true;

  clearInterval(statusTimer);
  clearTimeout(testTimeout);

  const synchronizedCount = SYMBOLS.filter((symbol) => {
    return orderBookManager.get("okx", symbol)?.isValid() ?? false;
  }).length;

  finishTask = client.stop().then(() => {
    console.log(
      `\n[OKX TEST] Synchronized: ${synchronizedCount}/${SYMBOLS.length}`,
    );
    process.exitCode = synchronizedCount === SYMBOLS.length ? 0 : 1;
  }).catch((error: unknown) => {
    console.error("[OKX TEST] Shutdown failed:", error);
    process.exitCode = 1;
  });
  return finishTask;
}

client.start();

const statusTimer = setInterval(printStatus, 5000);

const testTimeout = setTimeout(finish, 45000);

process.once("SIGINT", finish);
process.once("SIGTERM", finish);
