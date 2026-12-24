import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { Decimal } from "decimal.js";
import type { FuturesCapitalScreen } from "@arbix/shared-types";
import { loadFuturesFees } from "../config/futures-fees.js";
import { createBinanceCatalogue } from "../market/binance-catalogue.js";
import { readFuturesPublic } from "../market/futures-public-data.js";
import { marketCandleStart } from "../market/candle-window.js";
import { observationCapital, type FuturesScreenEvidence } from "../market/futures-capital-screen.js";
import { paperAmount } from "./futures-paper-model.js";

type Row = Record<string, unknown>;
function object(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected Binance public metadata object.");
  return value as Row;
}
function symbolRows(value: unknown): Map<string, Row> {
  if (!Array.isArray(value) || value.length === 0 || value.length > 2_500) throw new Error("Invalid Binance public batch size.");
  const rows = new Map<string, Row>();
  for (const item of value) {
    const row = object(item);
    if (typeof row.symbol !== "string" || rows.has(row.symbol)) throw new Error("Invalid or duplicate Binance public symbol.");
    rows.set(row.symbol, row);
  }
  return rows;
}

const destination = process.argv[2];
if (!destination || process.argv.length !== 3) throw new Error("Provide one fresh Development evidence directory.");
await mkdir(destination);
const signal = AbortSignal.timeout(45_000);
const sources: { endpoint: string; observedAt: number }[] = [];
const rulesAt = Date.now();
const exchange = symbolRows(object(await readFuturesPublic(fetch, "exchangeInfo", {}, signal)).symbols);
sources.push({ endpoint: "exchangeInfo", observedAt: Date.now() });
const ticker = symbolRows(await readFuturesPublic(fetch, "ticker/24hr", {}, signal, 2_000_000));
sources.push({ endpoint: "ticker/24hr", observedAt: Date.now() });
const book = symbolRows(await readFuturesPublic(fetch, "ticker/bookTicker", {}, signal, 2_000_000));
sources.push({ endpoint: "ticker/bookTicker", observedAt: Date.now() });
const marks = symbolRows(await readFuturesPublic(fetch, "premiumIndex", {}, signal, 2_000_000));
const at = Date.now();
sources.push({ endpoint: "premiumIndex", observedAt: at });
const entries = [...exchange.values()].filter((row) => row.quoteAsset === "USDT" && row.marginAsset === "USDT");
const capital: Record<string, Partial<FuturesScreenEvidence>> = Object.create(null);
const evidence = Object.create(null);
for (const instrument of entries) {
  const symbol = instrument.symbol as string;
  const level = book.get(symbol), mark = marks.get(symbol), activity = ticker.get(symbol);
  capital[symbol] = { observedAt: at, bookAt: level?.time as number, markAt: mark?.time as number, tickerAt: activity?.closeTime as number,
    nextFundingAt: mark?.nextFundingTime as number, bid: level?.bidPrice as string, ask: level?.askPrice as string,
    bidQty: level?.bidQty as string, askQty: level?.askQty as string, mark: mark?.markPrice as string, funding: mark?.lastFundingRate as string,
    quoteVolume: activity?.quoteVolume as string, high: activity?.highPrice as string, low: activity?.lowPrice as string };
  evidence[`binance:usdm:${symbol}`] = { resourceAllowed: false };
}
// Await the timestamp boundary for small observed exchange clock lead. The screen rejects future timestamps.
await pause(1_500, undefined, { signal });
const snapshot = { usdm: { observedAt: rulesAt, exchangeInfo: { symbols: entries } }, evidence, futuresCapital: capital };
const catalogue = createBinanceCatalogue({ source: "cached", snapshot }, loadFuturesFees("standard-estimate"));
const assessments: Array<FuturesCapitalScreen & { symbol: string }> = [];
for (const symbol of entries.map((entry) => String(entry.symbol))) {
  const instrument = catalogue.find(`binance:usdm:${symbol}`);
  if (instrument?.capital) assessments.push({ symbol, ...instrument.capital });
}
const compatible = assessments.filter((row) => row.state === "compatible" && row.range24hBps !== null).sort((a, b) =>
  new Decimal(a.range24hBps!).cmp(b.range24hBps!) || new Decimal(a.spreadBps!).cmp(b.spreadBps!) ||
  new Decimal(capital[b.symbol]!.quoteVolume!).cmp(capital[a.symbol]!.quoteVolume!) || a.symbol.localeCompare(b.symbol));
const review: { symbol: string; maximumClosedRangeBps?: string; result: string }[] = [];
for (const row of compatible.slice(0, 3)) {
  try {
    const requestedAt = Date.now();
    const bars = await readFuturesPublic(fetch, "klines", { symbol: row.symbol, interval: "1m", limit: "22" }, signal);
    sources.push({ endpoint: "klines", observedAt: Date.now() });
    const close = marketCandleStart(requestedAt, "1m") - 1;
    if (!Array.isArray(bars) || bars.length > 22) throw new Error("Invalid bounded candle response.");
    const closed = bars.filter((bar) => Array.isArray(bar) && typeof bar[6] === "number" && bar[6] <= close).slice(-20);
    if (closed.length !== 20 || closed.some((bar, index) => bar[6] !== close - (19 - index) * 60_000 || bar[0] !== bar[6] - 59_999)) {
      throw new Error("Incomplete contiguous closed candles.");
    }
    const maximum = Decimal.max(...closed.map((bar) => {
      const high = paperAmount(bar[2]), low = paperAmount(bar[3]), last = paperAmount(bar[4]);
      if (!low.gt(0) || last.lt(low) || last.gt(high)) throw new Error("Invalid closed candle range.");
      return high.minus(low).div(low).mul(10_000);
    }));
    review.push({ symbol: row.symbol, maximumClosedRangeBps: maximum.toDecimalPlaces(4).toFixed(),
      result: maximum.lte(100) ? "observation-shortlist" : "closed-candle-volatility-limit" });
  } catch (error) {
    review.push({ symbol: row.symbol, result: error instanceof Error ? error.message : "Candles unavailable." });
  }
}
const candidate = review.find((row) => row.result === "observation-shortlist")?.symbol ?? null;
const summary = { sources, recordedAt: new Date().toISOString(), exchangeRows: exchange.size, usdtContracts: entries.length,
  evaluated: assessments.length, compatible: assessments.filter((row) => row.state === "compatible").length,
  counts: Object.fromEntries(["compatible", "rejected", "unavailable"].map((state) => [state, assessments.filter((row) => row.state === state).length])),
  caps: observationCapital, leverage: 1, review, candidate, bracket: "Account review required", strategy: "Observation only. No entry plans." };
const save = (name: string, value: unknown) => writeFile(join(destination, name), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
await save("catalogue.json", snapshot);
await save("capital-report.json", { ...summary, assessments });
if (candidate) await save("observation.json", { version: 1, observationSymbol: candidate, terms: [], plans: [] });
console.log(JSON.stringify({ ...summary, selectedScreen: assessments.find((row) => row.symbol === candidate) }, null, 2));
