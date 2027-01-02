import type { FuturesCapitalScreen, FuturesDataDiagnostic } from "./futures-observation.js";
import type { TechnicalIndicators } from "./technical-indicators.js";
import type { ResearchHomeSummary, ShadowPosition } from "./strategy-research.js";

export type TerminalProduct = "spot" | "usdm";
export type TerminalInstrumentId = `binance:${TerminalProduct}:${string}`;

export const TERMINAL_PAGE_PATHS = {
  home: "/", markets: "/markets", spot: "/spot", futures: "/futures", positions: "/positions", strategies: "/strategies",
  news: "/news", backtesting: "/backtesting", performance: "/performance", risk: "/risk", settings: "/settings",
} as const;
export type TerminalSection = keyof typeof TERMINAL_PAGE_PATHS;

export function terminalInstrumentId(product: TerminalProduct, symbol: string): TerminalInstrumentId {
  if (!/^[A-Z0-9]{1,24}USDT$/.test(symbol)) throw new Error("Invalid Binance USDT instrument symbol.");
  return `binance:${product}:${symbol}`;
}

export type TerminalFreshness = "fresh" | "stale" | "unavailable";
export const TERMINAL_PAGE_SIZE = 30;
export const TERMINAL_INTERVALS = ["1m", "3m", "5m", "15m", "1h", "4h", "1d", "1w", "1M"] as const;
export type TerminalInterval = typeof TERMINAL_INTERVALS[number];
export const TERMINAL_CANDLE_LIMIT = 90;
export const TERMINAL_FILL_MARKER_LIMIT = 12;
export const TERMINAL_CHART_MAX_AGE = 30_000;
export const TERMINAL_FUTURES_CHART_SYMBOLS = ["BTCUSDT", "ETHUSDT"] as const;

export interface TerminalPosition {
  researchGuidance?: { decision: string; stop: string | null; target: string | null; expiresAt: number };
  id: string;
  instrumentId: TerminalInstrumentId;
  product: TerminalProduct;
  symbol: string;
  side: "LONG" | "SHORT";
  entry: string;
  mark: string | null;
  quantity: string;
  exposure: string | null;
  unrealizedPnl: string | null;
  stopLoss: string;
  takeProfit: string;
  liquidationPrice: string | null;
  freshness: TerminalFreshness;
  details?: { strategy: string; enteredAt: number; leverage?: string; leverageTier?: "NORMAL" | "MEDIUM" | "HIGH";
    margin?: string; executablePrice?: string | null };
  paper?: {
    costBasis: string; realizedPnl: string; fees: string; strategy: string;
    state: "open" | "exit pending" | "closed"; enteredAt: number; exitedAt: number | null; detail: string | null;
  };
}

export interface TerminalAccountProjection {
  balance: string;
  equity: string | null;
  realizedPnl: string;
  unrealizedPnl: string | null;
  tradingFees: string;
  fundingPnl: string;
  availableMargin: string | null;
  freshness: TerminalFreshness;
  reservedCapital?: string;
}

export interface TerminalCandle {
  time: number;
  closeTime: number;
  volume: string;
  open: string;
  high: string;
  low: string;
  close: string;
}

export interface TerminalChart {
  positionId: string;
  instrumentId: TerminalInstrumentId;
  interval: TerminalInterval;
  source: "fixture" | "binance" | "unavailable";
  observedAt: number | null;
  marketMark?: { price: string; time: number } | null;
  candles: readonly TerminalCandle[];
  overlays: readonly { kind: "entry" | "exit" | "sl" | "tp"; price: string; time: number }[];
  indicators?: TechnicalIndicators;
}

export const PAPER_EXIT_CATEGORIES = ["strategy", "stop-loss", "take-profit", "operator-recovery", "session-drain", "emergency", "other"] as const;
export type PaperExitCategory = typeof PAPER_EXIT_CATEGORIES[number];
export interface PaperExitBreakdown { category: PaperExitCategory; closed: number; net: string }

export type TerminalDailyActivity = ({
  utcDate: string;
  calendarDate?: never;
  timeZone?: never;
} | {
  utcDate?: never;
  calendarDate: string;
  timeZone: string;
}) & {
  total: number;
  profitable: number;
  losing: number;
  realizedNetPnl: string;
  winRate: string | null;
  exits?: readonly PaperExitBreakdown[];
};

export interface TerminalProductWorkspace {
  product: TerminalProduct;
  monthlyRealized: string;
  days: readonly TerminalDailyActivity[];
  equity: TerminalPaperOverview["equity"];
}

export interface TerminalPaperFillPage {
  offset: number;
  nextOffset: number | null;
  rows: readonly { positionId: string; instrumentId: TerminalInstrumentId; at: number; kind: string; quantity: string;
    price: string; fee: string; feeAsset: string; net: string | null }[];
}

export interface PaperOperatorPolicy {
  spotBudget: string | null;
  futuresBudget: string | null;
  spotEntries: boolean;
  futuresEntries: boolean;
  allowOnly: boolean;
  allow: string[];
  block: string[];
  monthlyLoss: string | null;
  maxExposure: string | null;
  maxPositionLoss: string | null;
  maxMinutes: number | null;
  maxEntries: number | null;
  maxOpenPositions?: number | null;
  entryCooldownSeconds?: number | null;
  maxLeverage: number | null;
  maxTier: "NORMAL" | "MEDIUM" | "HIGH" | null;
  disabledStrategies: string[];
  mutedNewsSources: string[];
  maxBookAgeMs: number | null;
  binanceSpotAllocation?: string | null;
  binanceFuturesAllocation?: string | null;
}

export interface BinanceAccountCommission {
  symbol: string | null;
  standard: { maker: string; taker: string; buyer: string | null; seller: string | null };
  special: { maker: string; taker: string; buyer: string | null; seller: string | null } | null;
  tax: { maker: string; taker: string; buyer: string | null; seller: string | null } | null;
  discount: { enabledForAccount: boolean; enabledForSymbol: boolean; asset: string; rate: string } | null;
}

export interface BinanceFuturesFee {
  symbol: string;
  kind: "account-verified" | "standard-estimate" | "operator-estimate";
  source: string;
  version: string;
  maker: string;
  taker: string;
  expiresAt?: number;
}

export interface BinanceAccountBracket {
  symbol: string;
  notionalCoefficient: string | null;
  tiers: readonly { bracket: number; maxInitialLeverage: number; floor: string; cap: string; maintenanceRatio: string; cumulative: string }[];
}

export type BinanceAccountSnapshot = ({ product: "spot"; assets: readonly { asset: string; available: string; locked: string; total: string }[] }
  | { product: "usdm"; marginMode: "single-asset" | "multi-asset" | "unknown"; walletBalance: string; availableMargin: string;
    marginBalance: string; initialMargin: string; maintenanceMargin: string; openOrderInitialMargin: string; unrealizedPnl: string;
    assets?: readonly { asset: string; available: string; total: string; initialMargin: string }[] | null;
    positions: readonly { symbol: string; positionSide: "BOTH" | "LONG" | "SHORT"; positionAmount: string; notional: string;
      initialMargin: string; maintenanceMargin: string; isolatedWallet: string; unrealizedPnl: string }[];
    bracket: BinanceAccountBracket | null }) & { availableUsdt: string | null; commission: BinanceAccountCommission | null; notes: readonly string[] };

export interface BinanceConnectivityDiagnostic {
  trigger: "operator" | "binance-2015";
  egressIp: string | null;
  checkedAt: number;
  issue: string | null;
  warning: string;
}

export interface BinanceReadOnlyAccountView {
  product: TerminalProduct;
  refreshEnabled: boolean;
  state: "unavailable" | "fresh" | "stale";
  reason: string | null;
  observedAt: number | null;
  expiresAt: number | null;
  snapshot: BinanceAccountSnapshot | null;
  connectivity: BinanceConnectivityDiagnostic | null;
  executionEligible: false;
  futuresPaperFee?: BinanceFuturesFee | null;
  futuresFallbackFee?: BinanceFuturesFee | null;
}

export interface PaperOperatorSettingsView {
  editable: boolean;
  reason: string | null;
  revision: number;
  policy: PaperOperatorPolicy;
  ceiling: string | null;
  balances: { spot: string | null; usdm: string | null };
  sources: readonly { id: string; publisher: string }[];
  monthly: { utcMonth: string; netLoss: string | null; tripped: boolean } | null;
  audit: readonly { revision: number; at: number; changed: readonly string[] }[];
}

export interface PositionConnectivity {
  symbol: string;
  connection: "connecting" | "synchronizing" | "connected" | "disconnected" | "rest";
  lastFreshAt: number | null;
  retries: number;
  nextRetryAt: number | null;
  fallback: "inactive" | "waiting" | "requesting" | "fresh" | "unavailable";
  degraded: boolean;
}

export interface TerminalPaperControl {
  observationSymbol?: string;
  marketDataIssue?: FuturesDataDiagnostic;
  marketDataRecovering?: boolean;
  protectionConnectivity?: PositionConnectivity[];
  mode: "stopped" | "starting" | "running" | "recovering" | "monitoring";
  readOnly: boolean; automation: boolean; latched: boolean; issue: string | null;
  canStart: boolean; canRecover: boolean; canReset: boolean; openPositions: number;
  quarantinedPositions?: number;
}

export const TRADING_SESSION_STATES = ["STOPPED", "PREFLIGHT", "RUNNING", "MANAGING_POSITIONS", "MONITORING", "DRAINING", "SAFE_TO_EXIT", "RECOVERY_REQUIRED"] as const;

export interface TradingSessionView {
  state: typeof TRADING_SESSION_STATES[number];
  marketState?: "WAITING_FOR_MARKET_DATA" | "RECONNECTING" | "RUNNING";
  startedAt: number | null;
  endsAt: number | null;
  entryCutoffAt?: number;
  managementEndsAt?: number;
  maxTrades: number | null;
  entries: number;
  entriesPaused?: boolean;
  openPositions: number;
  issue: string | null;
  liveEnabled: false;
  marketReady: boolean;
  canRecover: boolean;
  canReset: boolean;
  canResumeMonitoring?: boolean;
  canStartResidualAnalysis?: boolean;
  residualAnalysis?: boolean;
  canAuthorizeResidualQuarantine?: boolean;
  quarantinedPositions?: number;
  limits?: { maxMinutes: number | null; maxEntries: number | null };
  research?: { maxMinutes: number; maxEntries: number; closed: number; net: string; dustBtc: string; integrated?: boolean };
  continuous?: boolean;
  experimental?: boolean;
  settled?: { completed: number; wins: number; losses: number; net: string };
}

export interface TerminalOpportunity {
  instrumentId: TerminalInstrumentId;
  side: "BUY" | "SELL" | "LONG" | "SHORT";
  entryLevel: string | null;
  stopLoss?: string | null;
  takeProfit?: string | null;
  strategy: string;
  evidence: string | null;
  observedAt: number | null;
  expiresAt?: number;
  reason: string;
}

export interface TerminalPaperRiskScope {
  capital: string;
  limitPercent: string;
  limit: string;
  pnl: string | null;
  drawdown: string | null;
  reserve: string | null;
  remaining: string | null;
  lockedAt: number | null;
}

export interface TerminalPaperOverview {
  cohort?: { id: string; experimentalRR?: string; exitSummary?: string; createdAt: number; scopes: Record<TerminalProduct | "combined", TerminalPaperRiskScope>;
    blockers: Record<TerminalProduct, string | null>;
    latestAdmissions?: readonly { product: TerminalProduct; at: number; instrument: string; reason: string }[] };
  capitalContributions?: readonly { product: TerminalProduct; at: number; contribution: string; migrationId: string }[];
  equity: readonly { at: number; value: string }[];
  open: readonly TerminalPosition[];
  recent: readonly { positionId: string; instrumentId: TerminalInstrumentId; at: number; kind: string; quantity: string; net: string | null }[];
  watchlist: readonly TerminalOpportunity[];
  risk: {
    budget: string; gross: string | null; correlated: string | null; correlatedLimit?: string; reserved: string;
    available: string; drawdown: string | null; remainingLoss: string | null; issue: string | null;
  } | null;
}

export interface TerminalProjection {
  futuresCapital?: FuturesCapitalScreen;
  source: "fixture" | "spot-paper" | "portfolio-paper";
  asOf: number;
  spot: TerminalAccountProjection | null;
  futures: TerminalAccountProjection | null;
  daily?: TerminalDailyActivity | null;
  workspace?: TerminalProductWorkspace | null;
  openSummary?: { count: number; exitPending: number; exposure: string | null } | null;
  spotControl?: TerminalPaperControl;
  futuresControl?: TerminalPaperControl;
  paperOverview?: TerminalPaperOverview;
  demoOverview?: TerminalPaperOverview;
  research?: ResearchHomeSummary;
  shadowPositions?: readonly ShadowPosition[];
  session?: TradingSessionView;
  total: {
    equity: string | null;
    realizedPnl: string;
    unrealizedPnl: string | null;
    freshness: TerminalFreshness;
  };
  positions: {
    total: number; offset: number; nextOffset: number | null; rows: readonly TerminalPosition[]; product?: TerminalProduct;
  } | null;
  chart?: TerminalChart | null;
}
