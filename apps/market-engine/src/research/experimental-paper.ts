import { Decimal } from "decimal.js";
import { marketCandleStart, inspectCandleWindow } from "../market/candle-window.js";
import { summarizeCandles } from "../market/market-features.js";
import type { MarketCandles, TerminalCandle, MarketIntelligence } from "@arbix/shared-types";
import { researchBars, type Bar } from "./pattern-window.js";
import type { StrategyFrame } from "./strategy-evidence.js";
import { patternSupport, type TopDownResearch } from "./top-down-patterns.js";

export const shortIntervals = ["1m", "3m", "5m"] as const;

// Build only fully closed UTC buckets from the same product's validated minute cache.
export function threeMinuteSeries(series: MarketCandles, at: number) {
  if (series.interval !== "1m" || series.observedAt === null || series.source === "demo" || series.source === "unavailable") return;
  const { window, freshness } = inspectCandleWindow(series.candles, "1m", at, series.observedAt);
  if (freshness !== "fresh") return;
  const end = marketCandleStart(at, "3m");
  const bars: TerminalCandle[] = [];
  for (let i = 0; i + 2 < window.closed.length; i++) {
    const a = window.closed[i]!, b = window.closed[i + 1]!, c = window.closed[i + 2]!;
    if (a.time % 180000 || c.closeTime >= end || c.closeTime !== a.time + 179999) continue;
    bars.push({ time: a.time, closeTime: c.closeTime, open: a.open.toFixed(), close: c.close.toFixed(),
      high: Decimal.max(a.high, b.high, c.high).toFixed(), low: Decimal.min(a.low, b.low, c.low).toFixed(),
      volume: a.volume.plus(b.volume).plus(c.volume).toFixed() });
    i += 2;
  }
  if (bars.at(-1)?.closeTime !== end - 1) return;
  return summarizeCandles(bars, "3m", at, series.observedAt, series.source);
}

export const experimentNames = {
  breakout: "Breakout", "mean-reversion": "Range boundary", smc: "Liquidity sweep",
  momentum: "High-volume continuation", "trend-following": "Top-down SMC / pattern"
} as const;
export type Variant = keyof typeof experimentNames;
type Direction = 1 | -1;
export type ExperimentalSetup = { direction: Direction; invalidation?: number };

export function boundary(bars: Bar[]): ExperimentalSetup | undefined {
  if (bars.length < 22) return;
  const range = bars.slice(-22, -2), prev = bars.at(-2)!, last = bars.at(-1)!;
  const high = Math.max(...range.map(b => b.h)), low = Math.min(...range.map(b => b.l));
  const width = high - low, mid = low + width / 2;
  const top = high - width / 5, bottom = low + width / 5;
  const repeated = (test: (b: Bar) => boolean) => {
    const first = range.findIndex(test);
    return first >= 0 && range.slice(first + 3).some(test);
  };
  if (!(width > 0) || !repeated(b => b.h >= top) || !repeated(b => b.l <= bottom)) return;
  if (prev.l <= bottom && prev.c > low && prev.c <= mid && last.c > prev.h && last.c > last.o && last.c < mid)
    return { direction: 1, invalidation: Math.min(prev.l, last.l, low) };
  if (prev.h >= top && prev.c < high && prev.c >= mid && last.c < prev.l && last.c < last.o && last.c > mid)
    return { direction: -1, invalidation: Math.max(prev.h, last.h, high) };
}

// Store only confirmation evidence on the bounded frame. Re-evaluate book-sensitive rules on submission.
export function experimentalSetups(frame: StrategyFrame, detail: MarketIntelligence, patterns?: TopDownResearch) {
  const setups: Partial<Record<Variant, ExperimentalSetup>> = {};
  const bars = researchBars(detail.series, frame.at);
  const last = bars.at(-1);
  if (!last || last.closed !== frame.confirmedAt) return setups;
  // A breakout fails back through the broken range. Continuation fails through the confirming bar.
  if (frame.price.gt(frame.rangeHigh)) setups.breakout = { direction: 1, invalidation: frame.rangeHigh.toNumber() };
  if (frame.price.lt(frame.rangeLow)) setups.breakout = { direction: -1, invalidation: frame.rangeLow.toNumber() };
  if (last.c > last.o) setups.momentum = { direction: 1, invalidation: last.l };
  if (last.c < last.o) setups.momentum = { direction: -1, invalidation: last.h };
  const edge = boundary(bars);
  if (edge) setups["mean-reversion"] = edge;
  const structure = detail.structure;
  const sweeps = structure?.id === frame.id && structure.interval === frame.interval && structure.freshness === "fresh" &&
    structure.closedThrough === frame.confirmedAt - 1 && (structure.expiresAt ?? 0) > frame.at
    ? structure.sweeps?.confirmed.filter(s => s.confirmedAt === frame.confirmedAt) : undefined;
  if (sweeps?.length === 1) {
    const up = sweeps[0]!.side === "lower";
    if (up ? last.c > last.o && frame.rangeHigh.gt(last.c) : last.c < last.o && frame.rangeLow.lt(last.c))
      setups.smc = { direction: up ? 1 : -1, invalidation: up ? last.l : last.h };
  }
  if (patterns?.id === frame.id && patterns.at <= frame.at && Math.floor(patterns.at / 60000) === Math.floor(frame.at / 60000) && frame.higherObserved) {
    const supported = (side: "bullish" | "bearish") => patternSupport(patterns, side, "trend-following") &&
      (frame.higherDirection === side || frame.structure === side || frame.smcSide === side);
    const up = supported("bullish"), down = supported("bearish");
    if (up !== down && (up ? last.c > last.o : last.c < last.o))
      setups["trend-following"] = { direction: up ? 1 : -1, invalidation: up ? last.l : last.h };
  }
  return setups;
}
