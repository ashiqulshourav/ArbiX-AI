import type { BinanceInstrumentId } from "./binance-catalogue.js";
import type { BinanceFuturesFee, TerminalInterval } from "./terminal.js";

export const GUARDED_RESEARCH_STRATEGIES = ["trend-following", "mean-reversion", "breakout", "momentum", "volatility", "smc"] as const;
export const MOMENTUM_SURGE_STRATEGY = "momentum-surge";
export const RESEARCH_STRATEGIES = [...GUARDED_RESEARCH_STRATEGIES, MOMENTUM_SURGE_STRATEGY] as const;
export type ResearchStrategyId = typeof RESEARCH_STRATEGIES[number];
export type ResearchSide = "BUY" | "SELL" | "LONG" | "SHORT";
export const TRADING_DECISION_KINDS = ["screen", "shortlist", "strategy", "news", "pre-admission", "admission", "continuation", "entry", "exit", "funding", "connectivity", "session"] as const;
export interface TradingDecisionEvent {
  key: string;
  kind: typeof TRADING_DECISION_KINDS[number];
  at: number;
  session: number | null;
  sessionId?: string | null;
  instrument: string | null;
  strategy: string | null;
  timeframe: TerminalInterval | null;
  summary: string;
  detail: unknown;
  exitCategory?: import("./terminal.js").PaperExitCategory;
}
export interface DecisionSessionIdentity { id: string; startedAt: number; mode: "paper" | "guarded-research" | "recovery" }
export interface StrategySettlement {
  product: "spot" | "usdm";
  strategy: string | null;
  sampleSize: number;
  variant?: string; wins?: number; losses?: number;
  net: string;
  expectancy: string;
  drawdown: string;
}
export interface TradingDecisionPage {
  available: boolean;
  rows: TradingDecisionEvent[];
  next: string | null;
  sessions: number[];
  sessionIdentities?: DecisionSessionIdentity[];
  settlements?: { rows: StrategySettlement[]; limited: boolean };
  dropped: number;
}
export interface ResearchStrategy {
  id: ResearchStrategyId;
  version: string;
  label: string;
  entryRule: string;
  continuationRule: string;
  stopBps: number;
  targetBps: number;
  maxBars: number;
  researchOnly?: boolean;
}

export interface ResearchSignal {
  signalId?: string;
  instrumentId: BinanceInstrumentId;
  interval: TerminalInterval;
  strategyId: ResearchStrategyId;
  version: string;
  at: number;
  expiresAt?: number;
  confirmedAt: number | null;
  side: ResearchSide | null;
  entry: string | null;
  stop: string | null;
  target: string | null;
  decision: "conditional" | "abstain";
  reason: string;
  context: string[];
  expectedNet: string | null;
  rank: string | null;
  entryPolicy?: { version: "structure-activity-v1" | "structure-activity-v2" | "fast-volume-v1"; reference: string; driftBps: string;
    targetSource: string; quote?: string };
  analysis?: ResearchDecisionAnalysis;
}

export interface ResearchDecisionAnalysis {
  source: "demo" | "recorded" | "unavailable";
  support: string | null;
  resistance: string | null;
  higherTimeframe: string;
  structure: readonly string[];
  scenarios: { side: ResearchSide; state: "conditional" | "wait" | "inventory-only"; reason: string }[];
  economics: { quantity: string; targetNet: string; stopRisk: string;
    estimatedFees?: string; slippageBps?: { entry: string; exit: string }; rewardToRisk: string | null; feeSource: string; adverseFunding: string; futuresFee?: BinanceFuturesFee } | null;
}

export const GLOBAL_NEWS_CATEGORIES = ["technology", "exchange", "protocol", "ai-cloud", "institution-payment",
  "regulatory-macro", "public-statement", "security", "journalism"] as const;
export type GlobalNewsCategory = typeof GLOBAL_NEWS_CATEGORIES[number];

export interface ResearchNewsReaction {
  instrumentId: BinanceInstrumentId;
  beforeAt: number;
  throughAt: number;
  sampledAt: number;
  returnBps: string;
  minutes?: 1 | 5 | 15 | 60;
  volumeChangePercent?: string | null;
  realizedVolatilityBps?: string;
}

export interface ResearchNewsEvent {
  id: string;
  title: string;
  url: string;
  source: string;
  kind: "announcement" | "news" | "statement";
  speaker: string | null;
  publishedAt: number;
  availableAt: number;
  instruments: BinanceInstrumentId[];
  relevance: "direct" | "market-wide";
  sentiment: "positive" | "negative" | "neutral" | "mixed" | null;
  uncertainty: "low" | "medium" | "high" | "unknown";
  provenance?: {
    category: GlobalNewsCategory;
    authenticity: "first-party" | "publisher-report" | "reviewed-receipt";
    confidence: "source-attributed" | "manually-reviewed";
    reference: string;
    likelyImpact: string | null;
  };
  reactions?: ResearchNewsReaction[];
}

export interface ResearchMetrics {
  trades: number;
  wins: number;
  losses: number;
  netPnl: string;
  fees: string;
  funding: string;
  winRate: string | null;
  expectancy: string | null;
  profitFactor: string | null;
  drawdown: string;
  returnOverDrawdown: string | null;
  unresolved: boolean;
}

export interface DirectionalResearchMetrics {
  trades: number;
  expectancy: string | null;
  drawdown: string;
  unresolved: boolean;
}

export interface ResearchRun {
  id: number;
  sessionId?: string;
  state: "running" | "completed" | "cancelled" | "failed";
  instrumentId: BinanceInstrumentId;
  interval: TerminalInterval;
  source: "recorded" | "fixture";
  strategyId: ResearchStrategyId;
  version: string;
  datasetId: string;
  fingerprint: string;
  newsFingerprint: string;
  surgeThresholdsPercent?: readonly number[];
  futuresFee?: BinanceFuturesFee;
  capital: string;
  trainPercent: number;
  processed: number;
  bars: number;
  error: string | null;
  inSample: ResearchMetrics | null;
  outOfSample: ResearchMetrics | null;
  directions: { long: DirectionalResearchMetrics; short: DirectionalResearchMetrics } | null;
  folds: { trainFrom: number; testFrom: number; through: number; training: ResearchMetrics; test: ResearchMetrics }[];
  curve: { at: number; equity: string | null }[];
}

export interface ValidationMetrics {
  windows: number;
  closed: number;
  net: string;
  expectancy: string | null;
  worstDrawdown: string | null;
  unresolved: number;
}

export interface StrategyValidationRow {
  instrumentId: BinanceInstrumentId;
  strategyId: ResearchStrategyId;
  version?: "1";
  interval?: "1m";
  heldOut: ValidationMetrics;
  shadow: ValidationMetrics;
  priorityScore: string | null;
}

export interface StrategyValidation {
  asOf: number;
  windows: { complete: number; planned: number };
  shadowSessions: { complete: number; planned: number };
  rows: StrategyValidationRow[];
}

export type SpotReviewStatus = "unapproved" | "expired" | "reviewed" | "unavailable";

export const SHADOW_SESSION_MAX_MINUTES = 30;

export interface ShadowPosition {
  id: string;
  instrumentId: BinanceInstrumentId;
  strategyId: ResearchStrategyId;
  entry: string;
  enteredAt: number;
  entryReason: string;
  quantity: string;
  mark: string | null;
  markAt: number | null;
  unrealized: string | null;
  closedNet: string;
  fees: string;
  drawdown: string;
  stop: string;
  target: string;
  stopDistance: string | null;
  targetDistance: string | null;
  decision: string;
}

export interface ShadowValidationProgress {
  historicClosed: number;
  historicNet: string | null;
  shadowClosed: number;
  shadowNet: string;
  reviewedClosed: number;
  reviewedNet: string | null;
  catalogueEligible: boolean;
  overlappingShadow: boolean;
}

export interface ShadowStrategyResult {
  instrumentId: BinanceInstrumentId;
  strategyId: ResearchStrategyId;
  samples: number;
  closed: number;
  net: string;
  drawdown: string;
  open: boolean;
  fees?: string;
  latest?: ResearchSignal;
  decision?: string;
  position?: ShadowPosition;
}

export interface ShadowResearchView {
  sessionId?: string;
  state: "idle" | "running" | "stopping" | "stopped" | "failed";
  startedAt: number | null;
  endsAt: number | null;
  attempts: number;
  saved: number;
  message: string | null;
  instruments: { symbol: string; reason: string | null }[];
  results: (ShadowStrategyResult & { approval: SpotReviewStatus; evidenceReady: boolean; progress?: ShadowValidationProgress })[];
}

export interface ResearchWorkspaceView {
  interactive: boolean;
  strategies: ResearchStrategy[];
  news: { sources: { id: string; status: "available" | "unavailable"; reason: string | null;
    category?: GlobalNewsCategory; publisher?: string; checkedAt?: number }[]; events: ResearchNewsEvent[] };
  screen: { eligible: number; checked: number; detailed: number; signals: ResearchSignal[]; asOf: number } | null;
  datasets: { id: string; instrumentId: BinanceInstrumentId; interval: TerminalInterval; bars: number;
    source: ResearchRun["source"]; trainPercent: number }[];
  run: ResearchRun | null;
  comparisons: ResearchRun[];
  validation?: { reason: string } | (Omit<StrategyValidation, "rows"> & {
    rows: (StrategyValidationRow & { approval: SpotReviewStatus; catalogueEligible: boolean;
      reviewedPaper?: { closed: number; net: string | null } })[];
  });
  shadow?: ShadowResearchView;
  patternShadow?: PatternShadowView;
}

export interface PatternShadowView {
  state: "stopped" | "running" | "failed";
  id: string | null;
  observations: number;
  issue: string | null;
  sides: readonly { side: "BUY" | "LONG" | "SHORT"; baseline: number; assisted: number; withSupport: number;
    baselineCloses: number; assistedCloses: number; baselineExpectancy: string | null; assistedExpectancy: string | null }[];
}

export const RESEARCH_SCANNER_REASON_LIMIT = 8;

export interface ResearchScannerProgress {
  pass: { screened: number; eligible: number } | null;
  cycleStartedAt: number | null;
  lastCycleAt: number | null;
  lastErrorAt: number | null;
  lastAnalysisAt: number | null;
  unavailableDetails: number;
  strategies: {
    id: ResearchStrategyId;
    evaluated: number;
    conditional: number;
    latest: Pick<ResearchSignal, "instrumentId" | "interval" | "decision" | "at" | "reason"> | null;
  }[];
  abstentions: { reason: string; count: number }[];
  otherAbstentions: number;
}

export interface ResearchHomeSummary {
  signals: ResearchSignal[];
  news: ResearchNewsEvent[];
  summaries: { strategyId: ResearchStrategyId; source: ResearchRun["source"]; trades: number; netPnl: string }[];
  scanner?: ResearchScannerProgress;
}
