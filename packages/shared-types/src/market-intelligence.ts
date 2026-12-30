import type { FuturesDataDiagnostic } from "./futures-observation.js";
import type { BinanceInstrumentId } from "./binance-catalogue.js";
import type { TerminalCandle, TerminalInterval } from "./terminal.js";
import type { TechnicalIndicators } from "./technical-indicators.js";
import type { MarketRegime } from "./market-regime.js";
import type { ResearchSignal } from "./strategy-research.js";
import type { MarketStructure } from "./market-structure.js";

export const MARKET_INTELLIGENCE_VERSION = 1;
export type MarketDataSource = "demo" | "cached" | "live" | "unavailable";
export type MarketDataFreshness = "fresh" | "stale" | "missing" | "invalid";

export interface MarketObservation {
  source: MarketDataSource;
  freshness: MarketDataFreshness;
  observedAt: number | null;
}

export interface MarketTicker extends MarketObservation {
  price: string;
  change24hPercent: string;
  volume24hQuote: string;
  spreadBps: string | null;
}

export interface MarketBook extends MarketObservation {
  bestBid: string | null;
  bestAsk: string | null;
  spread: string | null;
  spreadBps: string | null;
  bidDepth: string | null;
  askDepth: string | null;
  imbalance: string | null;
  sampleQuantity: string | null;
  buySlippageBps: string | null;
  sellSlippageBps: string | null;
  liquidity: "sufficient" | "insufficient" | "unavailable";
}

export interface MarketCandles extends MarketObservation {
  interval: TerminalInterval;
  candles: readonly TerminalCandle[];
  forming: boolean;
  missingIntervals: number | null;
  trend: "up" | "down" | "flat" | null;
  movementPercent: string | null;
  volatilityPercent: string | null;
  indicators?: TechnicalIndicators;
}

export interface MarketIntelligence {
  futuresDataIssues?: readonly FuturesDataDiagnostic[];
  version: typeof MARKET_INTELLIGENCE_VERSION;
  id: BinanceInstrumentId;
  ticker: MarketTicker | null;
  book: MarketBook;
  series: MarketCandles;
  openPosition: boolean;
  regime?: MarketRegime;
  structure?: MarketStructure;
  derivatives?: { markPrice: string; indexPrice?: string; basisBps?: string; fundingRate: string; nextFundingAt: number; openInterest: string; observedAt: number };
  strategySignals?: ResearchSignal[];
  priceLevels?: { name: string; price: string; confirmedAt: number }[];
}
