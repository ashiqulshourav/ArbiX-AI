import type { BinanceInstrumentId, MarketBook, MarketCandles, MarketStructure } from "@arbix/shared-types";
import { classifyMarketRegime } from "../market/market-regime.js";
import { summarizeMarketStructure } from "../market/market-structure.js";
import { summarizeCandles } from "../market/market-features.js";
import { chartPatterns } from "./chart-patterns.js";
import { candlestickPatterns } from "./candlestick-patterns.js";
import { confirmedPivots, researchBars, threeMinutes, volumeRatio, type Bar, type Direction, type ResearchInterval } from "./pattern-window.js";
import { smcSetups } from "./smc-setups.js";

const intervals = ["1d", "4h", "1h", "15m", "5m", "3m", "1m"] as const;

function describe(bars: readonly Bar[], interval: ResearchInterval, structure?: MarketStructure, parent?: MarketStructure) {
  const last = bars.at(-1);
  if (!last) return null;
  const pivots = confirmedPivots(bars);
  const highs = pivots.filter(({ side }) => side === "high").slice(-2);
  const lows = pivots.filter(({ side }) => side === "low").slice(-2);
  const labels = (samples: typeof pivots, high: boolean) => samples.length < 2 ? null : samples[1]!.value === samples[0]!.value
    ? high ? "equal-highs" : "equal-lows" : samples[1]!.value > samples[0]!.value ? high ? "HH" : "HL" : high ? "LH" : "LL";
  const line = (samples: typeof pivots) => samples.length < 2 ? null : { anchors: samples,
    price: samples[1]!.value + (samples[1]!.value - samples[0]!.value) / (samples[1]!.i - samples[0]!.i) * (bars.length - 1 - samples[1]!.i) };
  const levels = structure?.zones?.zones.filter((zone) => zone.status === "active" && zone.confirmedAt <= last.closed) ?? [];
  const liquidity = levels.filter((z) => z.kind === "liquidity");
  const buySide = liquidity.filter((z) => z.side === "upper" && Number(z.lower) > last.c).sort((a, b) => Number(a.lower) - Number(b.lower))[0];
  const sellSide = liquidity.filter((z) => z.side === "lower" && Number(z.upper) < last.c).sort((a, b) => Number(b.upper) - Number(a.upper))[0];
  return { interval, confirmedAt: last.closed, ohlc: { open: last.o, high: last.h, low: last.l, close: last.c },
    direction: structure?.direction ?? null, highs: labels(highs, true), lows: labels(lows, false), swings: [...highs, ...lows],
    trendlines: { resistance: line(highs), support: line(lows) },
    structureEvent: structure?.events.filter((event) => "direction" in event && event.confirmedAt <= last.closed).at(-1) ?? null,
    supplyDemand: levels.filter((zone) => zone.kind === "order-block" || zone.kind === "fair-value-gap").slice(-4),
    liquidity: { buySide: buySide ?? null, sellSide: sellSide ?? null }, dealingRange: structure?.zones?.range ?? null,
    relativeVolume: volumeRatio(bars, bars.length - 1), rangeBps: (last.h - last.l) / last.c * 10_000,
    changeBps: (last.c / last.o - 1) * 10_000,
    patterns: chartPatterns(bars, pivots), candles: candlestickPatterns(bars), setups: structure ? smcSetups(bars, structure, parent) : [] };
}

function projectFrames(id: BinanceInstrumentId, series: readonly MarketCandles[], at: number) {
  const inputs = new Map(series.map((frame) => [frame.interval, frame]));
  const parents = new Map<ResearchInterval, MarketStructure>();
  return intervals.flatMap((interval) => {
    const input = inputs.get(interval === "3m" ? "1m" : interval);
    if (!input) return [];
    const window = researchBars(input, at);
    if (!window.length) return [];
    const buckets = interval === "3m" ? threeMinutes(window, at) : window;
    // The aligned completed candle was already available at the original observation time. Do not age its structure as a live quote.
    const frameAt = input.observedAt!;
    const observed = interval === "3m" ? null : summarizeCandles(input.candles, input.interval, frameAt, frameAt, input.source);
    const structure = observed ? summarizeMarketStructure(id, observed, frameAt) : undefined;
    const parent = interval === "1m" || interval === "5m" ? parents.get("15m") : interval === "15m" ? parents.get("1h") : parents.get("4h");
    const frame = describe(buckets, interval, structure, parent);
    if (structure) parents.set(interval, structure);
    return frame ? [{ ...frame, observedAt: input.observedAt,
      regime: observed ? classifyMarketRegime(id, input.interval, observed.indicators, frameAt).primary.regime : null }] : [];
  });
}

/** Scoped to the two capture symbols. Cached candles are immutable and a new UTC minute invalidates every prior alignment. */
export type PatternFrameCache = Map<BinanceInstrumentId, {
  at: number; series: readonly MarketCandles[]; frames: ReturnType<typeof projectFrames>;
}>;

export function topDownPatterns(id: BinanceInstrumentId, series: readonly MarketCandles[], at: number, book?: MarketBook,
  cache?: PatternFrameCache) {
  const previous = cache?.get(id);
  const reusable = previous && previous.at <= at && Math.floor(previous.at / 60_000) === Math.floor(at / 60_000) &&
    previous.series.length === series.length && series.every((input, i) => {
      const prior = previous.series[i]!;
      return input.candles === prior.candles && input.interval === prior.interval && input.observedAt === prior.observedAt &&
        input.source === prior.source && (input.observedAt === null || input.observedAt <= previous.at);
    });
  const frames = reusable ? previous.frames : projectFrames(id, series, at);
  if (cache && !reusable) cache.set(id, { at, series, frames });
  const checkedBook = book?.freshness === "fresh" && book.observedAt !== null && book.observedAt <= at && at - book.observedAt < 15_000 &&
    book.source !== "demo" && book.source !== "unavailable" ? book : null;
  const close = frames.find(({ interval }) => interval === "1m")?.ohlc.close;
  const drift = (price: string | null) => close && price !== null && Number.isFinite(Number(price)) ? (Number(price) / close - 1) * 10_000 : null;
  return { id, at, mode: "research-only" as const, frames, missing: intervals.filter((interval) => !frames.some((frame) => frame.interval === interval)),
    book: checkedBook && { at: checkedBook.observedAt, bid: checkedBook.bestBid, ask: checkedBook.bestAsk, spreadBps: checkedBook.spreadBps,
      bidDepth: checkedBook.bidDepth, askDepth: checkedBook.askDepth, imbalance: checkedBook.imbalance, liquidity: checkedBook.liquidity,
      buySlippageBps: checkedBook.buySlippageBps, sellSlippageBps: checkedBook.sellSlippageBps,
      buyDriftBps: drift(checkedBook.bestAsk), sellDriftBps: drift(checkedBook.bestBid) } };
}

export type TopDownResearch = ReturnType<typeof topDownPatterns>;

/** Versioned comparison policy. Existing strategy selection ignores this result. */
export function patternSupport(snapshot: TopDownResearch, side: Direction, strategy: string): boolean {
  return snapshot.frames.some((frame) => {
    if (frame.interval === "1d" || frame.interval === "4h") return false;
    const fresh = (confirmedAt: number | null) => confirmedAt === frame.confirmedAt;
    const smc = frame.setups.some((event) => event.direction === side && event.state === "confirmed" && fresh(event.confirmedAt));
    const chart = frame.patterns.some((event) => event.direction === side && !event.experimental && event.state === "confirmed" && fresh(event.confirmedAt));
    const candle = frame.candles.some((event) => event.direction === side && fresh(event.confirmedAt));
    return strategy === "smc" ? smc : strategy === "mean-reversion" ? candle : chart || smc || candle;
  });
}
