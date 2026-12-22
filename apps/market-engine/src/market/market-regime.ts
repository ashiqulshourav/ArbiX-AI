import { Decimal } from "decimal.js";
import { DEFAULT_REGIME_THRESHOLDS, MARKET_REGIME_VERSION, TERMINAL_INTERVALS, compareRegimeFrames,
  type BinanceInstrumentId, type MarketRegime, type RegimeFrame, type RegimeThresholds, type TechnicalIndicators,
  type TerminalInterval } from "@arbix/shared-types";

const thresholdKeys = ["trendGapBps", "trendSlopeBps", "highAtrBps", "lowAtrBps", "minRelativeVolume"] as const;
const limit = new Decimal(10_000);

export function readRegimeThresholds(params: URLSearchParams): RegimeThresholds | null {
  const thresholds = { ...DEFAULT_REGIME_THRESHOLDS };
  for (const key of thresholdKeys) {
    const values = params.getAll(key);
    if (!values.length) continue;
    const text = values[0]!;
    if (values.length !== 1 || !/^\d{1,5}(?:\.\d{1,6})?$/.test(text)) return null;
    const value = new Decimal(text);
    if (value.gt(key === "minRelativeVolume" ? 100 : limit) || value.isZero() && key !== "lowAtrBps") return null;
    thresholds[key] = value.toFixed();
  }
  return new Decimal(thresholds.lowAtrBps).lt(thresholds.highAtrBps) ? thresholds : null;
}

export function readRegimeContext(params: URLSearchParams, interval: TerminalInterval): TerminalInterval | null | undefined {
  const requested = params.getAll("context");
  if (!requested.length) return undefined;
  const context = TERMINAL_INTERVALS.find((candidate) => candidate === requested[0]);
  return requested.length === 1 && context && TERMINAL_INTERVALS.indexOf(context) > TERMINAL_INTERVALS.indexOf(interval) ? context : null;
}

function frame(id: BinanceInstrumentId, interval: TerminalInterval, indicators: TechnicalIndicators | undefined,
  now: number, thresholds: RegimeThresholds): RegimeFrame {
  const base: RegimeFrame = { id, interval, source: indicators?.source ?? "unavailable", freshness: indicators?.freshness ?? "missing",
    observedAt: indicators?.observedAt ?? null, closedThrough: indicators?.closedThrough ?? null,
    expiresAt: indicators?.expiresAt ?? null, regime: "UNKNOWN", direction: null, reason: "missing-candles", evidence: null };
  if (!indicators || indicators.freshness === "missing") return base;
  if (indicators.freshness === "invalid") return { ...base, reason: "invalid-candles" };
  if (indicators.freshness === "stale" || indicators.observedAt !== null && indicators.observedAt > now ||
      indicators.expiresAt !== null && indicators.expiresAt <= now) return { ...base, freshness: "stale", reason: "stale-candles" };

  const { sma, ema, atr, relativeVolume } = indicators.values;
  const { closedPrice, previousEma } = indicators;
  if (indicators.observedAt === null || indicators.closedThrough === null || indicators.expiresAt === null ||
      !closedPrice || !previousEma || sma === null || ema === null || atr === null ||
      indicators.closedThrough >= indicators.observedAt) return { ...base, reason: "insufficient-history" };
  if (relativeVolume === null) return { ...base, reason: "relative-volume-unavailable" };

  if (![closedPrice, sma, ema, previousEma, atr, relativeVolume].every((value) => /^\d+(?:\.\d+)?$/.test(value))) {
    return { ...base, freshness: "invalid", reason: "invalid-candles" };
  }
  const price = new Decimal(closedPrice);
  const simple = new Decimal(sma);
  const exponential = new Decimal(ema);
  const prior = new Decimal(previousEma);
  const range = new Decimal(atr);
  const volume = new Decimal(relativeVolume);
  if (![price, simple, exponential, prior, range, volume].every((value) => value.isFinite() && value.gte(0)) ||
      !price.gt(0) || !simple.gt(0) || !exponential.gt(0) || !prior.gt(0)) {
    return { ...base, freshness: "invalid", reason: "invalid-candles" };
  }

  const gap = exponential.minus(simple).div(price).mul(limit);
  const slope = exponential.minus(prior).div(prior).mul(limit);
  const normalizedAtr = range.div(price).mul(limit);
  const gapThreshold = new Decimal(thresholds.trendGapBps);
  const slopeThreshold = new Decimal(thresholds.trendSlopeBps);
  const volumePass = volume.gte(thresholds.minRelativeVolume);
  const bullish = gap.gte(gapThreshold) && slope.gte(slopeThreshold);
  const bearish = gap.lte(gapThreshold.negated()) && slope.lte(slopeThreshold.negated());
  const direction = volumePass && bullish ? "bullish" : volumePass && bearish ? "bearish" : "neutral";
  const assessed: RegimeFrame = { ...base, direction, evidence: { closedPrice, sma, ema, previousEma, relativeVolume,
    emaGapBps: gap.toSignificantDigits(12).toFixed(), emaSlopeBps: slope.toSignificantDigits(12).toFixed(),
    atrBps: normalizedAtr.toSignificantDigits(12).toFixed(), emaDirection: slope.gt(0) ? "up" : slope.lt(0) ? "down" : "flat" } };
  if (normalizedAtr.gte(thresholds.highAtrBps)) return { ...assessed, regime: "HIGH_VOLATILITY", reason: "atr-high" };
  if (direction !== "neutral") {
    return { ...assessed, regime: direction === "bullish" ? "BULLISH_TREND" : "BEARISH_TREND", reason: "ema-trend-confirmed" };
  }
  if (normalizedAtr.lte(thresholds.lowAtrBps)) return { ...assessed, regime: "LOW_VOLATILITY", reason: "atr-low" };
  return { ...assessed, regime: "SIDEWAYS", reason: bullish || bearish ? "volume-below-threshold" : "ema-trend-unconfirmed" };
}

export function classifyMarketRegime(id: BinanceInstrumentId, interval: TerminalInterval, indicators: TechnicalIndicators | undefined,
  now: number, thresholds: RegimeThresholds = DEFAULT_REGIME_THRESHOLDS,
  higher?: { interval: TerminalInterval; indicators?: TechnicalIndicators }): MarketRegime {
  const primary = frame(id, interval, indicators, now, thresholds);
  const context = higher ? frame(id, higher.interval, higher.indicators, now, thresholds) : null;
  return { version: MARKET_REGIME_VERSION, thresholds, primary, context, alignment: compareRegimeFrames(primary, context) };
}
