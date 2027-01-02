import type { MarketCandles } from "@arbix/shared-types";
import { inspectCandleWindow } from "../market/candle-window.js";

export type Direction = "bullish" | "bearish";
export type ResearchInterval = "1m" | "3m" | "5m" | "15m" | "1h" | "4h" | "1d";
export type Bar = { at: number; closed: number; o: number; h: number; l: number; c: number; v: number };
export type Pivot = { i: number; side: "high" | "low"; value: number; confirmedAt: number };
export type PatternState = "observed" | "awaiting-pullback" | "retest" | "confirmed" | "invalidated" | "expired";

export function researchBars(series: MarketCandles, at: number): Bar[] {
  if (series.source === "demo" || series.source === "unavailable" || series.observedAt === null || series.observedAt > at) return [];
  const { window, missingIntervals } = inspectCandleWindow(series.candles, series.interval, at, series.observedAt);
  // A recorded closed bar stays usable through its UTC interval. This never renews executable-depth freshness.
  if (!window.valid || missingIntervals || !window.closed.length) return [];
  const bars = window.closed.map(({ time, closeTime, open, high, low, close, volume }) =>
    ({ at: time, closed: closeTime + 1, o: open.toNumber(), h: high.toNumber(), l: low.toNumber(), c: close.toNumber(), v: volume.toNumber() }));
  return bars.every(({ o, h, l, c, v }) => [o, h, l, c, v].every(Number.isFinite) && l > 0) ? bars : [];
}

export function threeMinutes(bars: readonly Bar[], at: number): Bar[] {
  const width = 180_000;
  const end = Math.floor(at / width) * width;
  const usable = bars.filter(({ closed }) => closed <= end);
  const groups: Bar[] = [];
  for (let i = usable.length - 1, through = end; i >= 2; i -= 3, through -= width) {
    const group = usable.slice(i - 2, i + 1);
    if (group.some((bar, offset) => bar.at !== through - width + offset * 60_000 || bar.closed !== bar.at + 60_000)) break;
    groups.unshift({ at: group[0]!.at, closed: through, o: group[0]!.o, c: group[2]!.c,
      h: Math.max(...group.map(({ h }) => h)), l: Math.min(...group.map(({ l }) => l)), v: group.reduce((sum, { v }) => sum + v, 0) });
  }
  return groups;
}

export function confirmedPivots(bars: readonly Bar[]): Pivot[] {
  const pivots: Pivot[] = [];
  for (let i = 2; i < bars.length - 2; i++) {
    const bar = bars[i]!;
    const neighbors = [bars[i - 2]!, bars[i - 1]!, bars[i + 1]!, bars[i + 2]!];
    const high = neighbors.every(({ h }) => h < bar.h);
    const low = neighbors.every(({ l }) => l > bar.l);
    if (high !== low) pivots.push({ i, side: high ? "high" : "low", value: high ? bar.h : bar.l, confirmedAt: bars[i + 2]!.closed });
  }
  return pivots;
}

export function scaleAt(bars: readonly Bar[], before: number, period = 14): number | null {
  if (before < period + 1) return null;
  let total = 0;
  for (let i = before - period; i < before; i++) {
    const { h, l } = bars[i]!;
    const previous = bars[i - 1]!.c;
    total += Math.max(h - l, Math.abs(h - previous), Math.abs(l - previous));
  }
  return total > 0 ? total / period : null;
}

export function volumeRatio(bars: readonly Bar[], i: number): number | null {
  if (i < 10) return null;
  const mean = bars.slice(i - 10, i).reduce((sum, { v }) => sum + v, 0) / 10;
  return mean > 0 ? bars[i]!.v / mean : null;
}

export const directionOf = (sign: number): Direction => sign > 0 ? "bullish" : "bearish";
