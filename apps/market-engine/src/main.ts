import {
  getBinanceOrderBook,
  startBinanceOrderBook,
  stopBinanceOrderBook,
} from "./adapters/binance-orderbook.js";

import {
  getOkxOrderBook,
  startOkxOrderBook,
  stopOkxOrderBook,
} from "./adapters/okx-orderbook.js";

import { Decimal } from "decimal.js";
import { calculateDepthProfit } from "./arbitrage/depth-profit-calculator.js";
import { getTakerFee, getTakerFeeInfo } from "./config/trading-fees.js";
import { createLogger } from "./monitoring/logger.js";
import { acquireLocalSession } from "./api/local-session-lock.js";

const session = acquireLocalSession();
process.once("exit", () => session.close());
const logger = createLogger();

const SYMBOL = "BTC/USDT";

const MIN_QUANTITY = "0.001";
const MAX_QUANTITY = "0.020";
const QUANTITY_STEP = "0.001";

const MAX_BOOK_AGE_MS = 2000;

logger.info("ArbiX AI Market Engine starting");
logger.info("Smart Quantity Scanner initialized");
logger.info("Live order execution: disabled");

startBinanceOrderBook();
startOkxOrderBook();

function format(value: string): string {
  return Number(value).toFixed(6);
}

function scanDirection(
  buyExchange: "binance" | "okx",
  sellExchange: "binance" | "okx",
  buyAsks: { price: string; quantity: string }[],
  sellBids: { price: string; quantity: string }[],
): void {
  const results: {
    quantity: string;
    netProfit: string;
    result: NonNullable<ReturnType<typeof calculateDepthProfit>>;
  }[] = [];

  let quantity = new Decimal(MIN_QUANTITY);
  const maxQuantity = new Decimal(MAX_QUANTITY);
  const step = new Decimal(QUANTITY_STEP);

  while (quantity.lte(maxQuantity)) {
    const quantityString = quantity.toFixed(3);

    const result = calculateDepthProfit({
      buyAsks,
      sellBids,
      quantity: quantityString,
      buyFeeRate: String(getTakerFee(buyExchange)),
      sellFeeRate: String(getTakerFee(sellExchange)),
    });

    if (result) {
      results.push({
        quantity: quantityString,
        netProfit: result.netProfit,
        result,
      });
    }

    quantity = quantity.plus(step);
  }

  console.log(
    `\n${buyExchange.toUpperCase()} -> ${sellExchange.toUpperCase()}`,
  );
  console.log("----------------------------------------");

  if (results.length === 0) {
    console.log("No valid quantity: insufficient order book depth.");
    return;
  }

  let best = results[0];

  for (const candidate of results) {
    if (new Decimal(candidate.netProfit).gt(best.netProfit)) {
      best = candidate;
    }
  }

  const profitableCount = results.filter((item) =>
    new Decimal(item.netProfit).gt(0),
  ).length;

  const result = best.result;

  console.log("Quantities evaluated:", results.length);
  console.log("Profitable quantities:", profitableCount);

  console.log("\nBEST RESULT");
  console.log("Quantity:", result.quantity, "BTC");
  console.log("Buy VWAP:", format(result.buyAveragePrice), "USDT");
  console.log("Sell VWAP:", format(result.sellAveragePrice), "USDT");
  console.log("Buy Cost:", format(result.buyCost), "USDT");
  console.log("Sell Revenue:", format(result.sellRevenue), "USDT");
  console.log("Gross Profit:", format(result.grossProfit), "USDT");
  console.log("Buy Fee:", format(result.buyFee), "USDT");
  console.log("Sell Fee:", format(result.sellFee), "USDT");
  console.log("Total Fees:", format(result.totalFees), "USDT");
  console.log("Net Profit:", format(result.netProfit), "USDT");
  console.log("Net ROI:", Number(result.netRoi).toFixed(6), "%");

  console.log(
    "Status:",
    result.profitable ? "ESTIMATED POSITIVE AFTER FEES" : "NOT PROFITABLE",
  );
}

function scan(): void {
  const binance = getBinanceOrderBook();
  const okx = getOkxOrderBook();

  console.log("\n========================================");
  console.log("       ARBIX AI SMART QUANTITY SCANNER");
  console.log("========================================");

  const binanceFee = getTakerFeeInfo("binance");
  const okxFee = getTakerFeeInfo("okx");

  console.log(
    "Fee Status:",
    `Binance ${binanceFee.status} (${(Number(binanceFee.taker) * 100).toFixed(3)}%)`,
    "|",
    `OKX ${okxFee.status} (${(Number(okxFee.taker) * 100).toFixed(3)}%)`,
  );

  console.log("Profit figures are estimates, not execution-ready.");

  if (!binance || !okx) {
    console.log("Waiting for synchronized order books...");
    console.log("Binance:", binance ? "READY" : "WAITING");
    console.log("OKX:", okx ? "READY" : "WAITING");
    return;
  }

  const now = Date.now();

  const binanceAge = now - binance.lastUpdatedAt;
  const okxAge = now - okx.lastUpdatedAt;

  console.log("Symbol:", SYMBOL);
  console.log("Binance Book Age:", binanceAge, "ms");
  console.log("OKX Book Age:", okxAge, "ms");

  if (
    binanceAge < 0 ||
    okxAge < 0 ||
    binanceAge > MAX_BOOK_AGE_MS ||
    okxAge > MAX_BOOK_AGE_MS
  ) {
    console.log("WARNING: Stale or invalid order book data.");
    return;
  }

  console.log("\nORDER BOOK STATUS");
  console.log("Binance Update ID:", binance.updateId);
  console.log("OKX Sequence ID:", okx.updateId);

  console.log("\nQUANTITY RANGE");
  console.log(`${MIN_QUANTITY} - ${MAX_QUANTITY} BTC`);
  console.log("Increment:", QUANTITY_STEP, "BTC");

  scanDirection("binance", "okx", binance.asks, okx.bids);
  scanDirection("okx", "binance", okx.asks, binance.bids);

  console.log("\nResearch only | No live orders");
}

const scannerTimer = setInterval(scan, 1000);

scan();

let shuttingDown = false;

function shutdown(): void {
  if (shuttingDown) return;

  shuttingDown = true;

  logger.info("Stopping ArbiX AI...");

  clearInterval(scannerTimer);

  stopBinanceOrderBook();
  stopOkxOrderBook();

  logger.info("ArbiX AI stopped");
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
