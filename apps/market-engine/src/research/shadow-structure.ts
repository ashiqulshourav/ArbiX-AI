import { Decimal } from "decimal.js";
import type { MarketCandles } from "@arbix/shared-types";
import { inspectCandleWindow, marketCandleStart } from "../market/candle-window.js";
import { summarizeCandles } from "../market/market-features.js";
import { researchBars, threeMinutes, type Bar } from "./pattern-window.js";

/** Only the shadow study can reuse a verified close until the next UTC boundary. */
export function alignedShadowSeries(input: MarketCandles, at: number) {
  const { candles, interval, observedAt, source } = input;
  if (observedAt === null || observedAt > at || source === "demo" || source === "unavailable") return null;
  const { window, latest, missingIntervals } = inspectCandleWindow(candles, interval, at, observedAt);
  if (!window.valid || missingIntervals || !latest || latest.closeTime + 1 !== marketCandleStart(at, interval)) return null;
  const original = input.freshness === "fresh" ? input : summarizeCandles(candles, interval, observedAt, observedAt, source);
  if (original.indicators?.closedThrough !== latest.closeTime || original.freshness !== "fresh") return null;
  return { ...original, observedAt, indicators: { ...original.indicators, expiresAt: marketCandleStart(at, interval, 1) } };
}

export type ShadowTrigger = {
  interval: "1m" | "3m"; kind: "pullback" | "retest"; confirmedAt: number; invalidation: number; level: number;
};

/** A rejection must close back across a known level with a directional body. */
export function shadowTrigger(bars: readonly Bar[], interval: ShadowTrigger["interval"], sign: 1 | -1): ShadowTrigger | null {
  if (bars.length < 7) return null;
  const last = bars.at(-1)!, prior = bars.at(-2)!;
  if ((last.c - last.o) * sign <= 0) return null;
  const beforeBreak = bars.slice(-7, -2);
  const level = sign === 1 ? Math.max(...beforeBreak.map(b => b.h)) : Math.min(...beforeBreak.map(b => b.l));
  const wick = sign === 1 ? last.l : last.h;
  if ((prior.c - level) * sign > 0 && (wick - level) * sign <= 0 && (last.c - level) * sign > 0) {
    return { interval, kind: "retest", confirmedAt: last.closed, invalidation: wick, level };
  }
  // A countertrend bar retraces the prior impulse. The reclaim must still offer a better location than the impulse close.
  const impulse = beforeBreak.at(-1)!;
  const midpoint = (prior.o + prior.c) / 2;
  if ((impulse.c - impulse.o) * sign <= 0 || (prior.c - prior.o) * sign >= 0 ||
      (last.c - midpoint) * sign <= 0 || (last.c - impulse.c) * sign >= 0) return null;
  return { interval, kind: "pullback", confirmedAt: last.closed, level: impulse.c,
    invalidation: sign === 1 ? Math.min(prior.l, last.l) : Math.max(prior.h, last.h) };
}

export function shadowTriggers(input: MarketCandles | undefined, at: number) {
  const one = input ? researchBars(input, at) : [];
  const three = threeMinutes(one, at);
  const directional = (sign: 1 | -1) => [shadowTrigger(three, "3m", sign), shadowTrigger(one, "1m", sign)]
    .filter((event): event is ShadowTrigger => event !== null)
    .sort((a, b) => b.confirmedAt - a.confirmedAt);
  return { up: directional(1), down: directional(-1) };
}

export function triggerAtQuote(events: readonly ShadowTrigger[], sign: 1 | -1, parentAt: number, quote: Decimal) {
  return events.find(event => event.confirmedAt > parentAt &&
    quote.minus(event.invalidation).mul(sign).gt(0) &&
    (event.kind === "retest" ? quote.minus(event.level).mul(sign).gt(0) : quote.minus(event.level).mul(sign).lt(0)));
}
