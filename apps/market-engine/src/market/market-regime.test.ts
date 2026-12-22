import { expect, it } from "vitest";
import { DEFAULT_INDICATOR_PERIODS, DEFAULT_REGIME_THRESHOLDS, TERMINAL_INTERVALS, compareRegimeFrames, regimeFrameAt,
  type TechnicalIndicators } from "@arbix/shared-types";
import { marketCandleStart } from "./candle-window.js";
import { classifyMarketRegime, readRegimeThresholds } from "./market-regime.js";
import { summarizeIndicators } from "./technical-indicators.js";

const id = "binance:spot:SOLUSDT";
const now = Date.UTC(2026, 11, 22, 12, 0, 1);
const indicators: TechnicalIndicators = {
  periods: DEFAULT_INDICATOR_PERIODS, source: "cached", freshness: "fresh", observedAt: now,
  closedThrough: now - 1001, expiresAt: now + 1000, closedCandles: 25, status: "ready", closedPrice: "100", previousEma: "100",
  values: { sma: "100", ema: "101", atr: "1", rsi: "70", volumeAverage: "10", relativeVolume: "1" },
};
const withValues = (values: Partial<TechnicalIndicators["values"]>): TechnicalIndicators =>
  ({ ...indicators, values: { ...indicators.values, ...values } });

it("classifies every regime and returns auditable closed-candle evidence", () => {
  const cases = [
    [indicators, "BULLISH_TREND", "ema-trend-confirmed"],
    [withValues({ ema: "99" }), "BEARISH_TREND", "ema-trend-confirmed"],
    [withValues({ ema: "100" }), "SIDEWAYS", "ema-trend-unconfirmed"],
    [withValues({ atr: "3" }), "HIGH_VOLATILITY", "atr-high"],
    [withValues({ ema: "100", atr: "0.5" }), "LOW_VOLATILITY", "atr-low"],
    [undefined, "UNKNOWN", "missing-candles"],
  ] as const;
  for (const [input, regime, reason] of cases) {
    expect(classifyMarketRegime(id, "1h", input, now).primary).toMatchObject({ id, interval: "1h", regime, reason });
  }
  const result = classifyMarketRegime(id, "1h", indicators, now);
  expect(result.primary.evidence).toMatchObject({
    closedPrice: "100", sma: "100", ema: "101", previousEma: "100", emaGapBps: "100", emaSlopeBps: "100",
    atrBps: "100", relativeVolume: "1", emaDirection: "up",
  });
  expect(classifyMarketRegime(id, "1h", indicators, now)).toEqual(result);
});

it("uses inclusive signed and volatility thresholds and requires relative volume to confirm trend", () => {
  const thresholds = { ...DEFAULT_REGIME_THRESHOLDS, trendGapBps: "100", trendSlopeBps: "100" };
  const assess = (values: Partial<TechnicalIndicators["values"]>) => classifyMarketRegime(id, "1h", withValues(values), now, thresholds).primary;
  expect(assess({ relativeVolume: "0.8" }).regime).toBe("BULLISH_TREND");
  expect(assess({ ema: "99", relativeVolume: "0.8" }).regime).toBe("BEARISH_TREND");
  expect(assess({ ema: "100.99" }).regime).toBe("SIDEWAYS");
  expect(assess({ relativeVolume: "0.7999" }).reason).toBe("volume-below-threshold");
  expect(assess({ atr: "2.5" })).toMatchObject({ regime: "HIGH_VOLATILITY", direction: "bullish" });
  expect(assess({ atr: "2.4999" }).regime).toBe("BULLISH_TREND");
  expect(assess({ ema: "100", atr: "0.6" }).regime).toBe("LOW_VOLATILITY");
  expect(assess({ ema: "100", atr: "0.6001" }).regime).toBe("SIDEWAYS");
  expect(assess({ atr: "0.6" }).regime).toBe("BULLISH_TREND");
  expect(readRegimeThresholds(new URLSearchParams("trendGapBps=0.000001&lowAtrBps=0"))).toMatchObject({ trendGapBps: "0.000001", lowAtrBps: "0" });
  for (const query of ["trendGapBps=0", "highAtrBps=60", "minRelativeVolume=101", "lowAtrBps=-1", "trendSlopeBps=1e2", "trendGapBps=2&trendGapBps=3"]) {
    expect(readRegimeThresholds(new URLSearchParams(query))).toBeNull();
  }
});

it("exposes timeframe conflict without replacing the selected regime and refuses unrelated contexts", () => {
  const classify = (higher?: TechnicalIndicators) => classifyMarketRegime(id, "1h", indicators, now,
    DEFAULT_REGIME_THRESHOLDS, { interval: "4h", indicators: higher });
  const result = classify(withValues({ ema: "99" }));
  expect(result).toMatchObject({ alignment: "conflicting", primary: { regime: "BULLISH_TREND" },
    context: { id, interval: "4h", regime: "BEARISH_TREND" } });
  expect(classify(indicators).alignment).toBe("aligned");
  expect(classify(withValues({ ema: "100" })).alignment).toBe("mixed");
  expect(classify().alignment).toBe("unavailable");
  expect(compareRegimeFrames(result.primary, { ...result.context!, id: "binance:usdm:SOLUSDT" })).toBe("unavailable");
  expect(compareRegimeFrames(result.primary, { ...result.context!, interval: "5m" })).toBe("unavailable");
  expect(regimeFrameAt(result.primary, now + 1000)).toMatchObject({ regime: "UNKNOWN", reason: "stale-candles", evidence: null });
});

it("uses contiguous closed candles in all eight timeframes and returns unknown for invalid or inadequate evidence", () => {
  for (const interval of TERMINAL_INTERVALS) {
    const closed = Array.from({ length: 24 }, (_, index) => {
      const close = 100 + index;
      return { time: marketCandleStart(now, interval, index - 24), closeTime: marketCandleStart(now, interval, index - 23) - 1,
        open: String(close), high: String(close + 1), low: String(close - 1), close: String(close), volume: "10" };
    });
    const forming = { time: marketCandleStart(now, interval), closeTime: marketCandleStart(now, interval, 1) - 1,
      open: "123", high: "999", low: "122", close: "999", volume: "9999" };
    const assess = (bars: typeof closed, observedAt = now) => classifyMarketRegime(id, interval,
      summarizeIndicators(bars, interval, now, observedAt, "cached"), now).primary;
    const baseline = assess(closed);
    expect(baseline).toMatchObject({ interval, evidence: { closedPrice: "123", previousEma: "112.5", relativeVolume: "1" } });
    expect(assess([...closed, forming])).toEqual(baseline);
    expect(assess(closed.filter((_, i) => i !== 12))).toMatchObject({ regime: "UNKNOWN", reason: "missing-candles" });
    expect(assess(closed, now - 30_000)).toMatchObject({ regime: "UNKNOWN", reason: "stale-candles" });
    expect(assess(closed.slice(-20))).toMatchObject({ regime: "UNKNOWN", reason: "insufficient-history" });
  }
  expect(classifyMarketRegime(id, "1h", withValues({ relativeVolume: null }), now).primary)
    .toMatchObject({ regime: "UNKNOWN", reason: "relative-volume-unavailable", evidence: null });
  expect(classifyMarketRegime(id, "1h", withValues({ ema: "NaN" }), now).primary)
    .toMatchObject({ regime: "UNKNOWN", reason: "invalid-candles", evidence: null });
});
