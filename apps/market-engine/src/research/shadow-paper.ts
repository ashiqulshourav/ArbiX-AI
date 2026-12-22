import { createBinanceCatalogue } from "../market/binance-catalogue.js";
import { binanceInstrumentId, type BinanceCatalogueInstrument } from "@arbix/shared-types";
import { marketCandleStart } from "../market/candle-window.js";
import { MARKET_METADATA_MAX_AGE_MS } from "../market/market-rule-metadata.js";
import { sharedQuantityGrid } from "../market/quantity-grid.js";
import { parseReplayDatasets } from "./replay-input.js";
import { integer, limited, object } from "./research-input.js";
import { researchBookAge } from "./strategy-evidence.js";

export const historyLimit = 480;
export const shadowLimit = 60;
export const feeAssumptions = {
  buy: "0.001", sell: "0.001", status: "published-standard-estimate",
  source: "https://www.binance.com/en/fee/trading",
  accounting: "Quote-valued fee approximation on both legs. Account rates and fee token rounding are unverified.",
} as const;
export const defaultResearchSymbol = "ETHUSDT";
const interval = "1m";
export const shadowSlippageBps = "3";
const minute = 60_000;
const timestamp = (value: unknown) => integer(value, 1, 8.64e15);

function readReceipt(value: unknown, path: string, symbol: string) {
  const row = object(value);
  if (typeof row.url !== "string") throw new Error("Missing Binance public receipt URL.");
  const url = new URL(row.url);
  if (url.origin !== "https://data-api.binance.vision" || url.pathname !== `/api/v3/${path}` ||
      url.searchParams.get("symbol") !== symbol || row.status !== 200) throw new Error("Unexpected Binance research receipt scope.");
  const requestedAt = timestamp(row.requestedAt);
  const receivedAt = timestamp(row.receivedAt);
  if (receivedAt < requestedAt || receivedAt - requestedAt >= researchBookAge) throw new Error("Invalid research receipt timing.");
  return { body: row.body, requestedAt, receivedAt, params: url.searchParams };
}

function readCandles(value: unknown, count: number, symbol: string, historicalCutoff?: number) {
  const receipt = readReceipt(value, "klines", symbol);
  const actualCutoff = marketCandleStart(receipt.requestedAt, interval) - 1;
  const cutoff = historicalCutoff ?? actualCutoff;
  if (cutoff > actualCutoff || marketCandleStart(cutoff + 1, interval) !== cutoff + 1) throw new Error("Invalid historical cutoff.");
  if (receipt.params.get("interval") !== interval || receipt.params.get("endTime") !== String(cutoff) ||
      receipt.params.get("limit") !== String(count)) throw new Error("Unexpected Binance closed-candle request bounds.");
  const bars = limited(receipt.body, count, (row) => {
    if (!Array.isArray(row) || row.length !== 12) throw new Error("Unexpected Binance kline shape.");
    const [time, open, high, low, close, volume, closeTime] = row;
    return { time: timestamp(time), closeTime: timestamp(closeTime), open, high, low, close, volume };
  });
  if (bars.length !== count || bars.some((bar, index) => bar.closeTime !== cutoff - (count - index - 1) * minute ||
    bar.time !== bar.closeTime - minute + 1)) throw new Error("Missing, forming or misaligned research candles.");
  return { bars, receivedAt: receipt.receivedAt };
}

function readRules(value: unknown, symbol: string) {
  const instrumentId = binanceInstrumentId("spot", symbol);
  const receipt = readReceipt(value, "exchangeInfo", symbol);
  const catalogue = createBinanceCatalogue({ source: "cached", snapshot: {
    spot: { observedAt: receipt.receivedAt, exchangeInfo: receipt.body },
    evidence: { [instrumentId]: { fee: { source: feeAssumptions.status, buyTaker: feeAssumptions.buy, sellTaker: feeAssumptions.sell } } },
  } });
  const row = catalogue.find(instrumentId);
  return { ...researchRules(row, symbol), observedAt: receipt.receivedAt };
}

export function researchRules(row: BinanceCatalogueInstrument | undefined, symbol: string) {
  if (!row || row.quoteAsset !== "USDT" || `${row.baseAsset}USDT` !== symbol ||
      row.product !== "spot" || row.reasons.some((reason) =>
        reason !== "liquidity-unavailable" && reason !== "resource-budget-unavailable" && reason !== "fee-unavailable")) {
    throw new Error("Required Binance Spot trading rules are unavailable.");
  }
  const { rules } = row;
  const grid = sharedQuantityGrid([{ quantityStepSize: rules.quantityStep ?? undefined, minQuantity: rules.minQuantity ?? undefined,
    maxQuantity: rules.maxQuantity ?? undefined, marketQuantityStepSize: rules.marketQuantityStep ?? undefined,
    marketMinQuantity: rules.marketMinQuantity ?? undefined, marketMaxQuantity: rules.marketMaxQuantity ?? undefined }]);
  if (!grid?.maximum || !rules.marketMinNotional) throw new Error("Missing Binance research size bounds.");
  return { rules, step: grid.step.toFixed(), minimum: grid.minimum.toFixed(), maximum: grid.maximum.toFixed(),
    minNotional: rules.marketMinNotional };
}

export function readHistory(value: unknown, symbol = defaultResearchSymbol) {
  const capture = object(value);
  if (capture.version !== 1) throw new Error("Invalid history receipt version.");
  const rules = readRules(capture.rules, symbol);
  const { bars, receivedAt } = readCandles(capture.candles, historyLimit, symbol);
  return { rules, receivedAt, bars: bars.map((bar) => ({ ...bar, availableAt: bar.closeTime + 1, book: null })) };
}

export function readShadow(value: unknown, symbol = defaultResearchSymbol) {
  const capture = object(value);
  if (capture.version !== 1) throw new Error("Invalid forward receipt version.");
  const rules = readRules(capture.rules, symbol);
  const { bars: [candle], receivedAt } = readCandles(capture.candles, 1, symbol);
  const depth = readReceipt(capture.depth, "depth", symbol);
  if (!candle || depth.params.get("limit") !== "20" || receivedAt > depth.requestedAt ||
      rules.observedAt > depth.requestedAt || depth.receivedAt - rules.observedAt >= MARKET_METADATA_MAX_AGE_MS ||
      depth.receivedAt >= candle.closeTime + 1 + minute) throw new Error("Forward receipts are out of order or missed the candle window.");
  const { lastUpdateId, bids, asks } = object(depth.body);
  return { rules, bar: { ...candle, availableAt: depth.receivedAt,
    book: { updateId: lastUpdateId, bids, asks, observedAt: depth.requestedAt, availableAt: depth.receivedAt } } };
}

export function makeSpotResearchDataset(historyInput: unknown, forwardInputs: readonly unknown[], symbol = defaultResearchSymbol) {
  const history = readHistory(historyInput, symbol);
  if (forwardInputs.length > shadowLimit) throw new Error("Forward observation limit exceeded.");
  const forward = forwardInputs.map((receipt) => readShadow(receipt, symbol));
  const lastHistory = history.bars.at(-1)!;
  for (const [index, receipt] of forward.entries()) {
    const previous = forward[index - 1]?.bar ?? lastHistory;
    if (receipt.bar.time <= previous.time || receipt.bar.book.observedAt <= history.receivedAt ||
        JSON.stringify(receipt.rules.rules) !== JSON.stringify(history.rules.rules)) {
      throw new Error("Forward observations overlap, arrive out of order or have changed trading rules.");
    }
  }
  const dataset = parseReplayDatasets({ version: 1, datasets: [{ id: "ethusdt-1m-isolated-research",
    source: "recorded", instrumentId: binanceInstrumentId("spot", symbol), interval, trainPercent: 70,
    bars: [...history.bars, ...forward.map(({ bar }) => bar)], step: history.rules.step, minimum: history.rules.minimum,
    minNotional: history.rules.minNotional, fees: feeAssumptions, slippageBps: shadowSlippageBps }] })[0]!;
  return { dataset, history, forward };
}

export function makeHistoricalDepthDataset(candleInput: unknown, ruleInput: unknown, symbol: string, end: number,
  books: ReadonlyMap<number, { observedAt: number; availableAt: number; updateId: number; bids: string[][]; asks: string[][] }>) {
  const count = 180;
  const { bars } = readCandles(candleInput, count, symbol, end - 1);
  const rules = readRules(ruleInput, symbol);
  const items = bars.map((bar) => {
    const book = books.get(bar.closeTime + 1) ?? null;
    return { ...bar, availableAt: book?.availableAt ?? bar.closeTime + 2_001, book };
  });
  return { rules, dataset: parseReplayDatasets({ version: 1, datasets: [{ id: "spot-1m-depth-history",
    source: "recorded", instrumentId: binanceInstrumentId("spot", symbol), interval, trainPercent: 70,
    bars: items, step: rules.step, minimum: rules.minimum, minNotional: rules.minNotional,
    fees: feeAssumptions, slippageBps: shadowSlippageBps }] })[0]! };
}
