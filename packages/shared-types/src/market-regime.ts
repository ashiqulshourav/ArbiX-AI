import type { BinanceInstrumentId } from "./binance-catalogue.js";
import type { MarketObservation } from "./market-intelligence.js";
import { TERMINAL_INTERVALS, type TerminalInterval } from "./terminal.js";

export const MARKET_REGIME_VERSION = 1;
export const DEFAULT_REGIME_THRESHOLDS = {
  trendGapBps: "15", trendSlopeBps: "4", highAtrBps: "250", lowAtrBps: "60", minRelativeVolume: "0.8",
};
export type RegimeThresholds = typeof DEFAULT_REGIME_THRESHOLDS;
export interface RegimeOptions { thresholds?: RegimeThresholds; context?: TerminalInterval }
export const MARKET_REGIMES = ["BULLISH_TREND", "BEARISH_TREND", "SIDEWAYS", "HIGH_VOLATILITY", "LOW_VOLATILITY", "UNKNOWN"] as const;
export const REGIME_REASONS = [
  "ema-trend-confirmed", "atr-high", "atr-low", "ema-trend-unconfirmed", "volume-below-threshold",
  "missing-candles", "stale-candles", "invalid-candles", "insufficient-history", "relative-volume-unavailable",
] as const;
export const REGIME_ALIGNMENTS = ["aligned", "conflicting", "mixed", "unavailable", "not-requested"] as const;

export interface RegimeEvidence {
  closedPrice: string;
  sma: string;
  ema: string;
  previousEma: string;
  emaGapBps: string;
  emaSlopeBps: string;
  atrBps: string;
  relativeVolume: string;
  emaDirection: "up" | "down" | "flat";
}

export interface RegimeFrame extends MarketObservation {
  id: BinanceInstrumentId;
  interval: TerminalInterval;
  closedThrough: number | null;
  expiresAt: number | null;
  regime: typeof MARKET_REGIMES[number];
  direction: "bullish" | "bearish" | "neutral" | null;
  reason: typeof REGIME_REASONS[number];
  evidence: RegimeEvidence | null;
}

export interface MarketRegime {
  version: typeof MARKET_REGIME_VERSION;
  thresholds: RegimeThresholds;
  primary: RegimeFrame;
  context: RegimeFrame | null;
  alignment: typeof REGIME_ALIGNMENTS[number];
}

export function regimeFrameAt(frame: RegimeFrame, now: number): RegimeFrame {
  if (frame.expiresAt === null || now < frame.expiresAt) return frame;
  return { ...frame, regime: "UNKNOWN", direction: null, reason: "stale-candles", freshness: "stale", evidence: null };
}

export function compareRegimeFrames(primary: RegimeFrame, context: RegimeFrame | null): MarketRegime["alignment"] {
  if (!context) return "not-requested";
  if (primary.id !== context.id || TERMINAL_INTERVALS.indexOf(context.interval) <= TERMINAL_INTERVALS.indexOf(primary.interval) ||
      primary.direction === null || context.direction === null) return "unavailable";
  if (primary.direction === "neutral" || context.direction === "neutral") return "mixed";
  return primary.direction === context.direction ? "aligned" : "conflicting";
}
