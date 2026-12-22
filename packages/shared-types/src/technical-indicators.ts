import type { MarketObservation } from "./market-intelligence.js";
import { TERMINAL_CANDLE_LIMIT } from "./terminal.js";

export const INDICATOR_PERIOD_LIMIT = TERMINAL_CANDLE_LIMIT - 2;
export const DEFAULT_INDICATOR_PERIODS = { sma: 20, ema: 20, atr: 14, rsi: 14, volume: 20 } as const;
export type IndicatorPeriods = Record<keyof typeof DEFAULT_INDICATOR_PERIODS, number>;
export type IndicatorValues = Record<"sma" | "ema" | "atr" | "rsi" | "volumeAverage" | "relativeVolume", string | null>;

export interface TechnicalIndicators extends MarketObservation {
  periods: IndicatorPeriods;
  closedThrough: number | null;
  closedCandles: number;
  expiresAt: number | null;
  closedPrice?: string | null;
  previousEma?: string | null;
  status: "ready" | "insufficient-history" | "missing" | "stale" | "invalid";
  values: IndicatorValues;
}
