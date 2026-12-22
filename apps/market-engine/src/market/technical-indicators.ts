import { Decimal } from "decimal.js";
import { DEFAULT_INDICATOR_PERIODS, INDICATOR_PERIOD_LIMIT, type IndicatorPeriods, type IndicatorValues, type MarketDataSource,
  type TechnicalIndicators, type TerminalCandle, type TerminalInterval } from "@arbix/shared-types";
import { inspectCandleWindow, type ClosedCandle } from "./candle-window.js";

const emptyValues: IndicatorValues = { sma: null, ema: null, atr: null, rsi: null, volumeAverage: null, relativeVolume: null };
const periodKeys = ["sma", "ema", "atr", "rsi", "volume"] as const;
const calculations = new WeakMap<readonly ClosedCandle[], { periods: IndicatorPeriods; values: IndicatorValues }>();

export function readIndicatorPeriods(params: URLSearchParams): IndicatorPeriods | null {
  const periods: IndicatorPeriods = { ...DEFAULT_INDICATOR_PERIODS };
  for (const key of periodKeys) {
    const values = params.getAll(key);
    if (!values.length) continue;
    const amount = Number(values[0]);
    if (values.length !== 1 || !/^\d{1,2}$/.test(values[0]!) || amount < 2 || amount > INDICATOR_PERIOD_LIMIT) return null;
    periods[key] = amount;
  }
  return periods;
}

function average(candles: readonly ClosedCandle[], field: "close" | "volume", from: number, to: number): Decimal {
  let total = new Decimal(0);
  for (let i = from; i < to; i++) total = total.plus(candles[i]![field]);
  return total.div(to - from);
}

function ema(candles: readonly ClosedCandle[], period: number): Decimal {
  const alpha = new Decimal(2).div(period + 1);
  let value = average(candles, "close", 0, period);
  for (let i = period; i < candles.length; i++) value = value.plus(candles[i]!.close.minus(value).mul(alpha));
  return value;
}

function atr(candles: readonly ClosedCandle[], period: number): Decimal {
  let range = new Decimal(0);
  for (let i = 1; i < candles.length; i++) {
    const { high, low } = candles[i]!;
    const prior = candles[i - 1]!.close;
    const sample = Decimal.max(high.minus(low), high.minus(prior).abs(), low.minus(prior).abs());
    range = i <= period ? range.plus(sample) : range.mul(period - 1).plus(sample).div(period);
    if (i === period) range = range.div(period);
  }
  return range;
}

function rsi(candles: readonly ClosedCandle[], period: number): Decimal {
  let gain = new Decimal(0);
  let loss = new Decimal(0);
  for (let i = 1; i < candles.length; i++) {
    const change = candles[i]!.close.minus(candles[i - 1]!.close);
    const upward = Decimal.max(0, change);
    const downward = Decimal.max(0, change.negated());
    if (i <= period) {
      gain = gain.plus(upward);
      loss = loss.plus(downward);
      if (i === period) {
        gain = gain.div(period);
        loss = loss.div(period);
      }
    } else {
      gain = gain.mul(period - 1).plus(upward).div(period);
      loss = loss.mul(period - 1).plus(downward).div(period);
    }
  }
  return gain.isZero() && loss.isZero() ? new Decimal(50) : gain.mul(100).div(gain.plus(loss));
}

function calculate(candles: readonly ClosedCandle[], periods: IndicatorPeriods): IndicatorValues {
  const cached = calculations.get(candles);
  if (cached && periodKeys.every((key) => cached.periods[key] === periods[key])) return cached.values;
  const size = candles.length;
  const volume = size > periods.volume ? average(candles, "volume", size - periods.volume - 1, size - 1) : null;
  const number = (value: Decimal | null) => value?.toSignificantDigits(12).toFixed() ?? null;
  const values = {
    sma: number(size >= periods.sma ? average(candles, "close", size - periods.sma, size) : null),
    ema: number(size >= periods.ema ? ema(candles, periods.ema) : null),
    atr: number(size > periods.atr ? atr(candles, periods.atr) : null),
    rsi: number(size > periods.rsi ? rsi(candles, periods.rsi) : null),
    volumeAverage: number(volume),
    relativeVolume: number(volume?.gt(0) ? candles[size - 1]!.volume.div(volume) : null),
  };
  calculations.set(candles, { periods: { ...periods }, values });
  return values;
}

export function summarizeIndicators(candles: readonly TerminalCandle[], interval: TerminalInterval, now: number,
  observedAt: number | null, source: MarketDataSource, periods: IndicatorPeriods = DEFAULT_INDICATOR_PERIODS): TechnicalIndicators {
  if (!candles.length || observedAt === null) return { source: "unavailable", observedAt: null, freshness: "missing",
    periods, closedThrough: null, closedCandles: 0, expiresAt: null, status: "missing", values: emptyValues };
  const { window, freshness, latest, expiresAt } = inspectCandleWindow(candles, interval, now, observedAt);
  const values = freshness === "fresh" ? calculate(window.closed, periods) : emptyValues;
  const status = freshness !== "fresh" ? freshness
    : values.sma === null || values.ema === null || values.atr === null || values.rsi === null || values.volumeAverage === null
      ? "insufficient-history" : "ready";
  return { source, observedAt, freshness, periods, closedThrough: latest?.closeTime ?? null,
    closedCandles: window.closed.length, expiresAt, status, values };
}
