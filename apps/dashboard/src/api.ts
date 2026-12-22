import {
  terminalInstrumentId, TERMINAL_PAGE_SIZE,
  type TerminalAccountProjection, type TerminalChart, type TerminalPosition, type TerminalProjection,
} from "../../../packages/shared-types/src/terminal";

export type ExchangeId = "binance" | "bybit" | "okx";
export type MarketExchangeId = ExchangeId | "gate";

export interface ApiResource<T> {
  data: T | null;
  error: string | null;
}

export interface HealthPayload {
  status: string;
  service: string;
  timestamp: string;
  uptimeSeconds: number;
  mode: string;
  executionReady: false;
}

export interface EngineStatusPayload {
  status: string;
  masterState: string | null;
  mode: string;
  executionReady: false;
  activeExecutionCount: number | null;
  paperAutomation?: {
    state: "disabled" | "idle" | "watching" | "rechecking" | "paused";
    submissions: number;
    lastEstimatedNetProfit: string | null;
    lastOutcome: string | null;
  };
  unresolvedExecutionCount: number | null;
  startupError: string | null;
  startupHydrationError?: string | null;
  shutdownReason: string | null;
  shutdownInProgress?: boolean;
  emergencyStop?: { trigger: "operator" | "drain-timeout" | "interrupted"; activatedAt: number; persisted: boolean } | null;
  controlWriteError?: string | null;
  readOnlyPreview?: boolean;
  canStart?: boolean;
  canEmergencyStop?: boolean;
  canResetEmergencyStop?: boolean;
  emergencyResetBlockReason?: string | null;
  configuredAdapters: number | null;
  markets: RuntimeMarketStatus | null;
  paperMonitor?: PaperMonitorPayload;
}

export interface RuntimeMarketStatus {
  discovered: number;
  mapped: number;
  selected: number;
  symbols: string[];
  exchangeCounts: Record<ExchangeId, number> & Partial<Record<"gate", number>>;
  failedExchanges: MarketExchangeId[];
  metadata?: {
    venues: Partial<Record<MarketExchangeId, MarketMetadataVenue>>;
  };
}

interface MarketMetadataVenue {
  state: "fresh" | "retained" | "stale" | "unavailable";
  lastSuccessfulAt: string | null;
  unavailableSelectedMarkets: number;
}

export interface SpotMarketMetadata {
  exchange: MarketExchangeId;
  symbol: string;
  exchangeSymbol: string;
  baseAsset: string;
  quoteAsset: string;
  minPrice?: string;
  maxPrice?: string;
  priceTickSize?: string;
  quantityStepSize?: string;
  marketQuantityStepSize?: string;
  minQuantity?: string;
  marketMinQuantity?: string;
  maxQuantity?: string;
  marketMaxQuantity?: string;
  minNotional?: string;
  maxNotional?: string;
}

export interface MarketSummary {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  exchanges: Partial<Record<MarketExchangeId, SpotMarketMetadata>>;
}

export interface MarketsPayload {
  total: number;
  markets: MarketSummary[];
}

export interface OrderBookSummary {
  exchange: MarketExchangeId;
  symbol: string;
  valid: boolean;
  lastUpdatedAt: number;
  ageMs: number | null;
}

export interface OrderBooksPayload {
  orderBooks: OrderBookSummary[];
}

export interface RiskPayload {
  dailyNetProfit: string;
  date: string;
  paused: boolean;
  coolingDown: boolean;
  remainingCooldownMs: number;
  dailyTradeCount: number;
}

export interface PaperTradeSummary {
  id: string;
  symbol: string;
  buyExchange: ExchangeId;
  sellExchange: ExchangeId;
  quantity: string;
  netProfit: string;
  quoteAsset: string;
  executedAt: number;
}

export interface PortfolioPayload {
  totalBalances: Record<string, string>;
}

export interface TradesPayload {
  trades: PaperTradeSummary[];
  portfolio: PortfolioPayload | null;
}

export interface CapitalPayload {
  activeGlobalCapitalLimit: string;
  activeGlobalExposure: string;
}

export interface DepthProfitResult {
  quantity: string;
  buyAveragePrice: string;
  sellAveragePrice: string;
  buyCost: string;
  sellRevenue: string;
  buyFee: string;
  sellFee: string;
  buyFeeAmount: string;
  buyFeeAsset: string;
  sellFeeAmount: string;
  sellFeeAsset: string;
  totalFees: string;
  grossProfit: string;
  netProfit: string;
  netRoi: string;
  profitable: boolean;
  fullyFilled: boolean;
}

export interface ExecutionBookSnapshot {
  exchange: MarketExchangeId;
  symbol: string;
  observedAt: number;
  valid: boolean;
  connected: boolean;
  asks: Array<{ price: string; quantity: string }>;
  bids: Array<{ price: string; quantity: string }>;
}

export interface ArbitrageOpportunitySummary {
  symbol: string;
  buyExchange: MarketExchangeId;
  sellExchange: MarketExchangeId;
  quantity: string;
  buyBookAgeMs: number;
  sellBookAgeMs: number;
  feeVerification: "estimated" | "verified";
  result: DepthProfitResult;
  detectedAt: number;
  executionReady: false;
  tradingRulesComplete: boolean;
  orderBooks: {
    buy: ExecutionBookSnapshot;
    sell: ExecutionBookSnapshot;
    maxAgeMs: number;
  };
}

export interface ScannerDiagnostics {
  missingQuantity: number;
  insufficientExchangeCoverage: number;
  missingOrderBook: number;
  disconnected: number;
  invalidOrderBook: number;
  invalidTimestamp: number;
  staleOrderBook: number;
  staleMarketMetadata?: number;
  unavailableMarketMetadata?: number;
  unavailableTradingFees?: number;
  depthCalculationFailed: number;
  tradingRulesIncomplete: number;
  tradingRulesRejected: number;
  nonProfitable: number;
}

export interface TradingRuleCheck {
  rule: string;
  status: "passed" | "failed" | "unavailable";
  message: string;
}

export interface TradingRuleFailure {
  symbol: string;
  buyExchange: MarketExchangeId;
  sellExchange: MarketExchangeId;
  quantity: string;
  buyNotional: string;
  sellNotional: string;
  buyMinNotional?: string;
  sellMinNotional?: string;
  buyFailures: TradingRuleCheck[];
  sellFailures: TradingRuleCheck[];
}

export interface ArbitragePayload {
  opportunities: ArbitrageOpportunitySummary[];
  evaluatedDirections: number;
  rejectedDirections: number;
  skippedMarkets: number;
  diagnostics: ScannerDiagnostics;
  ruleFailures: TradingRuleFailure[];
  opportunitySummary?: OpportunitySummary | null;
}

export interface OpportunitySummary {
  recording: boolean;
  retentionHours: number;
  persistenceError: string | null;
  sessions: OpportunitySession[];
  hours: Array<{
    hourStart: number;
    scans: number;
    distinctOpportunities: number;
    estimatedNetProfit: string;
    peakEstimatedNetProfit: string;
    observedDurationMs: number;
    diagnostics: Partial<ScannerDiagnostics>;
  }>;
}

export interface OpportunitySession {
  id: string;
  startedAt: number;
  endedAt: number | null;
  runningMs: number;
  observedMs: number;
  scans: number;
  freshScans: number;
  distinctOpportunities: number;
  estimatedNetProfit: string;
  stopConfirmed: boolean | null;
  settledPaper: { cycles: number; netProfit: string } | null;
  settlementError: string | null;
}

export interface OverviewSnapshot {
  health: ApiResource<HealthPayload>;
  status: ApiResource<EngineStatusPayload>;
  markets: ApiResource<MarketsPayload>;
  orderbooks: ApiResource<OrderBooksPayload>;
  risk: ApiResource<RiskPayload | null>;
  portfolio: ApiResource<TradesPayload>;
  capital: ApiResource<CapitalPayload | null>;
  arbitrage: ApiResource<ArbitragePayload>;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "/api").replace(/\/+$/, "");

type Decoder<T> = (value: unknown) => T;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Unexpected ${label} response shape.`);
  return value;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string") throw new Error(`Unexpected ${label} response shape.`);
  return value;
}

function requireNonEmptyString(value: unknown, label: string): string {
  const result = requireString(value, label);
  if (!result.trim()) throw new Error(`Unexpected ${label} response shape.`);
  return result;
}

function requireFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return value;
}

function requireCount(value: unknown, label: string): number {
  const result = requireFiniteNumber(value, label);
  if (!Number.isInteger(result) || result < 0) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return result;
}

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return value;
}

const DECIMAL_STRING = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE][+-]?\d+)?$/;

function requireNumericString(value: unknown, label: string): string {
  if (typeof value !== "string" || !DECIMAL_STRING.test(value)) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return value;
}

function numericStringSign(value: string): -1 | 0 | 1 {
  const match = DECIMAL_STRING.exec(value);
  if (!match) throw new Error("Cannot determine the sign of an invalid numeric string.");
  const digits = `${match[2] ?? "0"}${match[3] ?? match[4] ?? ""}`.replace(/^0+|0+$/g, "");
  if (!digits) return 0;
  return match[1] === "-" ? -1 : 1;
}

function requirePositiveNumericString(value: unknown, label: string): string {
  const result = requireNumericString(value, label);
  if (numericStringSign(result) !== 1) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return result;
}

function requireNonNegativeNumericString(value: unknown, label: string): string {
  const result = requireNumericString(value, label);
  if (numericStringSign(result) < 0) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return result;
}

function requireTimestamp(value: unknown, label: string): number {
  const timestamp = requireFiniteNumber(value, label);
  if (timestamp <= 0 || timestamp > 8.64e15) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return timestamp;
}

function requireAge(value: unknown, label: string): number {
  const age = requireFiniteNumber(value, label);
  if (age < 0) throw new Error(`Unexpected ${label} response shape.`);
  return age;
}

function requireExchange(value: unknown): ExchangeId {
  if (value === "binance" || value === "bybit" || value === "okx") return value;
  throw new Error("Unexpected exchange identifier in API response.");
}

function requireMarketExchange(value: unknown): MarketExchangeId {
  return value === "gate" ? value : requireExchange(value);
}

const MARKET_RULE_FIELDS = [
  "minPrice",
  "maxPrice",
  "priceTickSize",
  "quantityStepSize",
  "marketQuantityStepSize",
  "minQuantity",
  "marketMinQuantity",
  "maxQuantity",
  "marketMaxQuantity",
  "minNotional",
  "maxNotional",
] as const;

const NON_NEGATIVE_NUMERIC_STRING = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function decodeSpotMarketMetadata(
  value: unknown,
  exchangeId: MarketExchangeId,
  mappedMarket: Pick<MarketSummary, "symbol" | "baseAsset" | "quoteAsset">,
): SpotMarketMetadata {
  const market = requireRecord(value, `${exchangeId} market metadata`);
  const exchange = requireMarketExchange(market.exchange);
  const symbol = requireNonEmptyString(market.symbol, `${exchangeId} market symbol`);
  const exchangeSymbol = requireNonEmptyString(
    market.exchangeSymbol,
    `${exchangeId} exchange symbol`,
  );
  const baseAsset = requireNonEmptyString(market.baseAsset, `${exchangeId} base asset`);
  const quoteAsset = requireNonEmptyString(market.quoteAsset, `${exchangeId} quote asset`);
  if (
    exchange !== exchangeId ||
    symbol !== mappedMarket.symbol ||
    baseAsset !== mappedMarket.baseAsset ||
    quoteAsset !== mappedMarket.quoteAsset
  ) {
    throw new Error(`Inconsistent ${exchangeId} market metadata.`);
  }

  const metadata: SpotMarketMetadata = {
    exchange,
    symbol,
    exchangeSymbol,
    baseAsset,
    quoteAsset,
  };
  for (const field of MARKET_RULE_FIELDS) {
    const raw = market[field];
    if (raw === undefined) continue;
    if (
      typeof raw !== "string" ||
      !NON_NEGATIVE_NUMERIC_STRING.test(raw) ||
      !Number.isFinite(Number(raw))
    ) {
      throw new Error(`Invalid ${field} in ${exchangeId} market metadata.`);
    }
    metadata[field] = raw;
  }
  return metadata;
}

function decodeRuntimeMarketStatus(value: unknown): RuntimeMarketStatus {
  const markets = requireRecord(value, "runtime market status");
  if (!Array.isArray(markets.symbols) || !Array.isArray(markets.failedExchanges)) {
    throw new Error("Unexpected runtime market status response shape.");
  }
  const exchangeCountsInput = requireRecord(
    markets.exchangeCounts,
    "runtime exchange market counts",
  );
  const exchangeCounts: RuntimeMarketStatus["exchangeCounts"] = {
    binance: requireCount(exchangeCountsInput.binance, "Binance market count"),
    bybit: requireCount(exchangeCountsInput.bybit, "Bybit market count"),
    okx: requireCount(exchangeCountsInput.okx, "OKX market count"),
    ...(exchangeCountsInput.gate === undefined ? {} : { gate: requireCount(exchangeCountsInput.gate, "Gate.io market count") }),
  };
  const selected = requireCount(markets.selected, "selected market count");
  const symbols = markets.symbols.map((symbol) =>
    requireNonEmptyString(symbol, "selected market symbol")
  );
  if (symbols.length !== selected || new Set(symbols).size !== symbols.length) {
    throw new Error("Runtime selected market symbols do not match the selected count.");
  }
  let metadata: RuntimeMarketStatus["metadata"];
  if (markets.metadata !== undefined) {
    const metadataInput = requireRecord(markets.metadata, "runtime market metadata");
    const venues = requireRecord(metadataInput.venues, "metadata venues");
    let configuredVenues: MarketExchangeId[] = ["binance", "bybit", "okx"];
    if (metadataInput.configuredVenues === undefined) {
      if (venues.gate !== undefined) configuredVenues.push("gate");
    } else {
      if (!Array.isArray(metadataInput.configuredVenues)) {
        throw new Error("Unexpected configured market metadata venues response shape.");
      }
      configuredVenues = metadataInput.configuredVenues.map(requireMarketExchange);
      const scope = new Set<string>(configuredVenues);
      if (scope.size !== configuredVenues.length || configuredVenues.filter((venue) => venue !== "gate").length < 2 ||
          Object.keys(venues).some((venue) => !scope.has(venue))) {
        throw new Error("Invalid configured market metadata venue scope.");
      }
    }
    const decodeVenue = (exchange: MarketExchangeId): MarketMetadataVenue => {
      const venue = requireRecord(venues[exchange], `${exchange} market metadata status`);
      const { state, lastSuccessfulAt } = venue;
      if (state !== "fresh" && state !== "retained" && state !== "stale" && state !== "unavailable") {
        throw new Error(`Invalid ${exchange} market metadata state.`);
      }
      if (lastSuccessfulAt !== null && (typeof lastSuccessfulAt !== "string" || !Number.isFinite(Date.parse(lastSuccessfulAt)))) {
        throw new Error(`Invalid ${exchange} market metadata timestamp.`);
      }
      return { state, lastSuccessfulAt, unavailableSelectedMarkets: requireCount(
        venue.unavailableSelectedMarkets, `${exchange} unavailable market metadata count`,
      ) };
    };
    metadata = { venues: Object.fromEntries(configuredVenues.map((exchange) => [exchange, decodeVenue(exchange)])) };
  }
  return {
    discovered: requireCount(markets.discovered, "discovered market count"),
    mapped: requireCount(markets.mapped, "mapped market count"),
    selected,
    symbols,
    exchangeCounts,
    failedExchanges: markets.failedExchanges.map(requireMarketExchange),
    ...(metadata && { metadata }),
  };
}

export function decodeHealth(value: unknown): HealthPayload {
  const body = requireRecord(value, "health");
  if (body.executionReady !== false || body.mode !== "paper-only") {
    throw new Error("API health response did not confirm paper-only mode with execution disabled.");
  }
  return {
    status: requireString(body.status, "health status"),
    service: requireString(body.service, "health service"),
    timestamp: requireString(body.timestamp, "health timestamp"),
    uptimeSeconds: requireFiniteNumber(body.uptimeSeconds, "health uptime"),
    mode: requireString(body.mode, "health mode"),
    executionReady: false,
  };
}

function decodeStatus(value: unknown): EngineStatusPayload {
  const body = requireRecord(value, "status");
  if (body.executionReady !== false || body.mode !== "paper-only") {
    throw new Error("API status response did not confirm paper-only mode with execution disabled.");
  }
  const adapters = isRecord(body.adapters) ? body.adapters : null;
  let paperAutomation: EngineStatusPayload["paperAutomation"];
  if (body.paperAutomation !== undefined) {
    const automation = requireRecord(body.paperAutomation, "paper automation");
    const { state } = automation;
    if (state !== "disabled" && state !== "idle" && state !== "watching" && state !== "rechecking" && state !== "paused") {
      throw new Error("Invalid paper automation state.");
    }
    paperAutomation = {
      state,
      submissions: requireCount(automation.submissions, "paper submissions"),
      lastEstimatedNetProfit: automation.lastEstimatedNetProfit === null ? null
        : requirePositiveNumericString(automation.lastEstimatedNetProfit, "last estimated paper net"),
      lastOutcome: automation.lastOutcome === null ? null : requireString(automation.lastOutcome, "paper outcome"),
    };
  }
  const emergency = body.emergencyStop;
  let emergencyStop: EngineStatusPayload["emergencyStop"];
  if (emergency === null) emergencyStop = null;
  else if (emergency !== undefined) {
    const latch = requireRecord(emergency, "paper emergency stop");
    if ((latch.trigger !== "operator" && latch.trigger !== "drain-timeout" && latch.trigger !== "interrupted") ||
        typeof latch.activatedAt !== "number" || !Number.isSafeInteger(latch.activatedAt) || latch.activatedAt <= 0 ||
        typeof latch.persisted !== "boolean") {
      throw new Error("Invalid paper emergency stop status.");
    }
    emergencyStop = { trigger: latch.trigger, activatedAt: latch.activatedAt, persisted: latch.persisted };
  }
  return {
    status: requireString(body.status, "engine status"),
    masterState: typeof body.masterState === "string" ? body.masterState : null,
    mode: requireString(body.mode, "engine mode"),
    executionReady: false,
    activeExecutionCount: typeof body.activeExecutionCount === "number"
      ? body.activeExecutionCount
      : null,
    unresolvedExecutionCount: typeof body.unresolvedExecutionCount === "number"
      ? body.unresolvedExecutionCount
      : null,
    startupError: typeof body.startupError === "string" ? body.startupError : null,
    startupHydrationError: typeof body.startupHydrationError === "string" ? body.startupHydrationError : null,
    shutdownReason: typeof body.shutdownReason === "string" ? body.shutdownReason : null,
    shutdownInProgress: typeof body.shutdownInProgress === "boolean" ? body.shutdownInProgress : undefined,
    emergencyStop,
    ...(paperAutomation && { paperAutomation }),
    ...(body.paperMonitor !== undefined && { paperMonitor: decodePaperMonitor(body.paperMonitor) }),
    controlWriteError: typeof body.controlWriteError === "string" ? body.controlWriteError : null,
    ...(body.readOnlyPreview === true && { readOnlyPreview: true }),
    canStart: typeof body.canStart === "boolean" ? body.canStart : undefined,
    canEmergencyStop: typeof body.canEmergencyStop === "boolean" ? body.canEmergencyStop : undefined,
    canResetEmergencyStop: typeof body.canResetEmergencyStop === "boolean" ? body.canResetEmergencyStop : undefined,
    emergencyResetBlockReason: typeof body.emergencyResetBlockReason === "string" ? body.emergencyResetBlockReason : null,
    configuredAdapters: typeof adapters?.configured === "number"
      ? adapters.configured
      : null,
    markets: body.markets === undefined || body.markets === null
      ? null
      : decodeRuntimeMarketStatus(body.markets),
  };
}

function allowNull<T>(value: unknown, decode: (value: unknown, label: string) => T, label: string): T | null {
  return value === null ? null : decode(value, label);
}

function requireOneOf<T extends string>(value: unknown, options: readonly T[], label: string): T {
  const match = options.find((option) => option === value);
  if (match === undefined) throw new Error(`Unexpected ${label}.`);
  return match;
}

function decodeMonitorObservation(value: unknown) {
  const row = requireRecord(value, "scanner observation");
  return {
    observedAt: requireTimestamp(row.observedAt, "scan time"),
    symbol: allowNull(row.symbol, requireString, "scan symbol"),
    diagnostics: decodeScannerDiagnostics(row.diagnostics),
    evaluatedDirections: requireCount(row.evaluatedDirections, "evaluated directions"),
    rejectedDirections: requireCount(row.rejectedDirections, "rejected directions"),
    skippedMarkets: requireCount(row.skippedMarkets, "skipped markets"),
    positiveCandidates: requireCount(row.positiveCandidates, "positive candidates"),
  };
}

function decodeMonitorCandidate(value: unknown) {
  const row = requireRecord(value, "paper candidate");
  return {
    symbol: requireString(row.symbol, "candidate symbol"),
    buyExchange: requireExchange(row.buyExchange),
    sellExchange: requireExchange(row.sellExchange),
    quantity: requirePositiveNumericString(row.quantity, "candidate quantity"),
    detectedAt: requireTimestamp(row.detectedAt, "candidate detection time"),
    estimatedNetProfit: requirePositiveNumericString(row.estimatedNetProfit, "candidate estimated net"),
    estimatedFees: requireNonNegativeNumericString(row.estimatedFees, "candidate estimated fees"),
    recheckedAt: allowNull(row.recheckedAt, requireTimestamp, "recheck time"),
    recheckedNetProfit: allowNull(row.recheckedNetProfit, requirePositiveNumericString, "rechecked net"),
    recheckedFees: allowNull(row.recheckedFees, requireNonNegativeNumericString, "rechecked fees"),
    delayedSlippage: allowNull(row.delayedSlippage, requireNumericString, "estimated delayed slippage"),
  };
}

function decodeMonitorLeg(value: unknown) {
  const row = requireRecord(value, "paper leg");
  return {
    exchange: requireExchange(row.exchange),
    status: requireOneOf(row.status, ["pending", "partial", "zero", "filled", "failed", "unknown"] as const, "leg status"),
    filledAmount: requireNonNegativeNumericString(row.filledAmount, "leg filled amount"),
    filledQuoteAmount: requireNonNegativeNumericString(row.filledQuoteAmount, "leg quote filled"),
    residualBaseExposure: requireNonNegativeNumericString(row.residualBaseExposure, "leg residual exposure"),
    feeAsset: allowNull(row.feeAsset, requireString, "leg fee asset"),
    feeAmount: requireNonNegativeNumericString(row.feeAmount, "leg fee amount"),
    feeQuoteValue: requireNonNegativeNumericString(row.feeQuoteValue, "leg fee quote value"),
    reason: allowNull(row.reason, requireString, "leg reason"),
  };
}

const paperMonitorVenues: readonly ExchangeId[] = ["binance", "bybit"];

function decodeEconomicsRoute(row: Record<string, unknown>, symbol: string, venues: readonly ExchangeId[]) {
  if (row.symbol !== undefined && row.symbol !== symbol) throw new Error("Unexpected Market Economics route symbol.");
  const buyExchange = requireOneOf(row.buyExchange, venues, "economics buy venue");
  const sellExchange = requireOneOf(row.sellExchange, venues, "economics sell venue");
  if (buyExchange === sellExchange) throw new Error("Market Economics requires two different venues per route.");
  return { symbol, buyExchange, sellExchange };
}

function decodeEconomicsQuote(value: unknown, symbol: string, venues: readonly ExchangeId[]) {
  const quote = requireRecord(value, "observed market quote");
  return {
    ...decodeEconomicsRoute(quote, symbol, venues),
    evaluatedAt: requireTimestamp(quote.evaluatedAt, "quote evaluation time"),
    bestBid: requirePositiveNumericString(quote.bestBid, "best bid"),
    bestAsk: requirePositiveNumericString(quote.bestAsk, "best ask"),
    quantity: requirePositiveNumericString(quote.quantity, "priced quantity"),
    buyCost: requirePositiveNumericString(quote.buyCost, "depth-weighted buy cost"),
    sellRevenue: requirePositiveNumericString(quote.sellRevenue, "depth-weighted sell proceeds"),
    grossProfit: requireNumericString(quote.grossProfit, "gross estimated profit"),
    buyFee: requireNonNegativeNumericString(quote.buyFee, "estimated buy fee"),
    sellFee: requireNonNegativeNumericString(quote.sellFee, "estimated sell fee"),
    netProfit: requireNumericString(quote.netProfit, "net estimated profit"),
    topOfBookSpreadBps: requireNumericString(quote.topOfBookSpreadBps, "top-of-book spread"),
    feeBreakEvenSpreadBps: allowNull(quote.feeBreakEvenSpreadBps, requireNonNegativeNumericString, "fee-only break-even spread"),
    minimumNetShortfall: requireNumericString(quote.minimumNetShortfall, "minimum-net shortfall"),
    funding: requireOneOf(quote.funding, ["funded", "unfunded", "unknown"] as const, "observed funding"),
    netBuyBase: quote.netBuyBase === undefined ? undefined : requirePositiveNumericString(quote.netBuyBase, "net received base"),
    buyQuoteDebit: quote.buyQuoteDebit === undefined ? undefined : requirePositiveNumericString(quote.buyQuoteDebit, "buy quote debit"),
    sellBaseDebit: quote.sellBaseDebit === undefined ? undefined : requirePositiveNumericString(quote.sellBaseDebit, "sell base debit"),
    netSellQuote: quote.netSellQuote === undefined ? undefined : requirePositiveNumericString(quote.netSellQuote, "net sell quote"),
  };
}

function decodeMarketEconomics(value: unknown, symbol: string, venues: readonly ExchangeId[]) {
  const economics = requireRecord(value, "market economics");
  if (!Array.isArray(economics.directions) || economics.directions.length !== venues.length * (venues.length - 1)) {
    throw new Error("Unexpected market economics directions.");
  }
  const directions = economics.directions.map((item: unknown) => {
    const row = requireRecord(item, "market economics direction");
    const route = decodeEconomicsRoute(row, symbol, venues);
    const quote = row.quote === null ? null : decodeEconomicsQuote(row.quote, symbol, venues);
    if (quote && (quote.buyExchange !== route.buyExchange || quote.sellExchange !== route.sellExchange)) {
      throw new Error("Market Economics quote does not match its route.");
    }
    return { ...route, lastEvaluatedAt: allowNull(row.lastEvaluatedAt, requireTimestamp, "last direction evaluation time"),
      freshness: requireOneOf(row.freshness, ["fresh", "stale", "unavailable"] as const, "quote freshness"), quote };
  });
  if (new Set(directions.map(({ buyExchange, sellExchange }) => `${buyExchange}:${sellExchange}`)).size !== directions.length) {
    throw new Error("Duplicate Market Economics route.");
  }
  return { minimumNetProfit: requireNonNegativeNumericString(economics.minimumNetProfit, "minimum net profit"), directions,
    bestFundedQuote: economics.bestFundedQuote === null ? null : decodeEconomicsQuote(economics.bestFundedQuote, symbol, venues) };
}

function decodeSpotFees(value: unknown, symbol: string) {
  if (!Array.isArray(value) || value.length !== 2) throw new Error("Unexpected spot fee configuration response shape.");
  const rows = value.map((value: unknown) => {
    const row = requireRecord(value, "spot fee venue");
    const venue = requireOneOf(row.venue, ["binance", "bybit"] as const, "spot fee venue");
    const config = allowNull(row.configuration, requireRecord, "spot fee configuration");
    if (!config) return { venue, configuration: null };
    if (config.venue !== venue || config.symbol !== symbol) throw new Error("Unexpected spot fee configuration scope.");
    const side = (value: unknown) => {
      const entry = requireRecord(value, "spot fee side");
      const rate = (value: unknown) => {
        const result = requireString(value, "spot fee rate");
        if (!/^0(?:\.\d{1,12})?$/.test(result)) throw new Error("Unexpected spot fee rate response shape.");
        return result;
      };
      return { maker: rate(entry.maker), taker: rate(entry.taker),
        asset: requireOneOf(entry.asset, ["base", "quote"] as const, "spot fee denomination") };
    };
    return { venue, configuration: {
      status: requireOneOf(config.status, ["estimated", "account-verified"] as const, "spot fee evidence"),
      source: requireNonEmptyString(config.source, "spot fee source"),
      version: requireNonEmptyString(config.version, "spot fee version"),
      observedAt: allowNull(config.observedAt, requireString, "spot fee observation date"),
      buy: side(config.buy), sell: side(config.sell),
    } };
  });
  if (rows[0]?.venue === rows[1]?.venue) throw new Error("Duplicate spot fee venue.");
  return rows;
}

function decodePaperMonitor(value: unknown) {
  const view = requireRecord(value, "paper execution monitor");
  const trial = view.trial === undefined ? null : requireRecord(view.trial, "PAPER-03 trial");
  const symbol = trial ? requireOneOf(trial.symbol, ["BTC/USDT", "ETH/USDT"] as const, "trial pair") : "BTC/USDT";
  const scope = trial?.venues ?? paperMonitorVenues;
  if (!Array.isArray(scope) || (scope.length !== 2 && scope.length !== 3) ||
      new Set(scope).size !== scope.length || !paperMonitorVenues.every((venue) => scope.includes(venue))) {
    throw new Error("Unexpected PAPER-03 venue scope.");
  }
  const venues = scope.map(requireExchange);
  const fundedDirection = trial?.fundedDirection === null ? null : trial && requireRecord(trial.fundedDirection, "trial funded direction");
  const automation = allowNull(view.automation, requireRecord, "coordinator telemetry");
  const report = allowNull(view.lastReport, requireRecord, "last session report");
  const settlement = report && allowNull(report.settledPaper, requireRecord, "session settlement");
  const capital = allowNull(view.capital, requireRecord, "paper capital");
  const allocations = capital?.exchangeAllocations === undefined ? null
    : requireRecord(capital.exchangeAllocations, "paper venue allocations");
  const system = requireRecord(view.system, "system telemetry");
  const cpu = requireRecord(system.cpuMicros, "CPU time");
  const observation = automation && allowNull(automation.lastObservation, requireRecord, "last coordinator scan");
  if (!Array.isArray(view.books) || !Array.isArray(view.executions) || (capital && !Array.isArray(capital.reservations))) {
    throw new Error("Unexpected paper execution monitor collections.");
  }
  return {
    sampledAt: requireTimestamp(view.sampledAt, "monitor sampling time"),
    trial: trial && {
      symbol,
      venues,
      fundedDirection: fundedDirection && decodeEconomicsRoute(fundedDirection, symbol, venues),
      fundingProfile: trial.fundingProfile === undefined ? "single-direction"
        : requireOneOf(trial.fundingProfile, ["single-direction", "bidirectional"] as const, "trial funding profile"),
      quantities: trial.quantities === undefined ? [] : (() => {
        if (!Array.isArray(trial.quantities) || trial.quantities.length > 3) throw new Error("Unexpected trial sizes.");
        return trial.quantities.map((quantity) => requirePositiveNumericString(quantity, "trial size"));
      })(),
      referenceMark: requirePositiveNumericString(trial.referenceMark, "trial reference mark"),
      quantity: allowNull(trial.quantity, requirePositiveNumericString, "trial quantity"),
      windowSeconds: requireCount(trial.windowSeconds, "trial window"),
      submissionLimit: requireCount(trial.submissionLimit, "trial submission limit"),
      endsAt: allowNull(trial.endsAt, requireTimestamp, "trial deadline"),
      timedOut: requireBoolean(trial.timedOut, "trial elapsed"),
    },
    books: view.books.map((value: unknown) => {
      const book = requireRecord(value, "book telemetry");
      return {
        exchange: requireExchange(book.exchange),
        symbol: requireString(book.symbol, "book symbol"),
        updatedAt: allowNull(book.updatedAt, requireTimestamp, "book time"),
        ageMs: allowNull(book.ageMs, requireAge, "book age"),
        connection: book.connection === null ? null : requireOneOf(book.connection,
          ["connecting", "synchronizing", "connected", "disconnected"] as const, "book connection"),
        freshness: requireOneOf(book.freshness, ["fresh", "stale", "invalid", "unavailable"] as const, "book freshness"),
      };
    }),
    marketEconomics: view.marketEconomics == null ? null : decodeMarketEconomics(view.marketEconomics, symbol, venues),
    spotFees: view.spotFees === undefined ? null : decodeSpotFees(view.spotFees, symbol),
    candidate: automation && allowNull(automation.lastCandidate, decodeMonitorCandidate, "latest candidate"),
    automationObservation: observation && { ...decodeMonitorObservation(observation),
      stage: requireOneOf(observation.stage, ["discovery", "recheck"] as const, "scan stage") },
    diagnosticObservation: allowNull(view.diagnosticObservation, decodeMonitorObservation, "diagnostic observation"),
    diagnosticEstimate: allowNull(view.diagnosticEstimate, requireNonNegativeNumericString, "diagnostic estimate"),
    executions: view.executions.map((value: unknown) => {
      const row = requireRecord(value, "paper execution");
      return {
        cycleId: requireString(row.cycleId, "cycle ID"),
        symbol: requireString(row.symbol, "execution symbol"),
        baseAsset: requireString(row.baseAsset, "execution base asset"),
        quoteAsset: requireString(row.quoteAsset, "execution quote asset"),
        expectedQuantity: requirePositiveNumericString(row.expectedQuantity, "requested quantity"),
        status: requireOneOf(row.status, ["active", "resolved", "unresolved"] as const, "execution status"),
        resolution: row.resolution === null ? null : requireOneOf(row.resolution,
          ["paired-fill", "zero-fill", "recovered"] as const, "execution resolution"),
        reason: allowNull(row.reason, requireString, "execution reason"),
        buyLeg: decodeMonitorLeg(row.buyLeg),
        sellLeg: decodeMonitorLeg(row.sellLeg),
      };
    }),
    capital: capital && {
      limit: requireNonNegativeNumericString(capital.activeGlobalCapitalLimit, "active capital limit"),
      exposure: requireNonNegativeNumericString(capital.activeGlobalExposure, "active capital exposure"),
      exchangeAllocations: {
        binance: allocations?.binance === undefined ? null : requireNonNegativeNumericString(allocations.binance, "Binance allocation"),
        bybit: allocations?.bybit === undefined ? null : requireNonNegativeNumericString(allocations.bybit, "Bybit allocation"),
        okx: allocations?.okx === undefined ? null : requireNonNegativeNumericString(allocations.okx, "OKX allocation"),
      },
      reservations: (capital.reservations as unknown[]).map((value) => {
        const row = requireRecord(value, "active reservation");
        return {
          id: requireString(row.id, "reservation ID"),
          executionId: allowNull(row.executionId, requireString, "reservation cycle"),
          status: requireOneOf(row.status, ["ACTIVE"] as const, "reservation status"),
          amount: requirePositiveNumericString(row.amount, "reservation amount"),
          quoteAsset: requireString(row.quoteAsset, "reservation asset"),
          buyExchange: requireExchange(row.buyExchange),
          sellExchange: requireExchange(row.sellExchange),
        };
      }),
    },
    lastReport: report && {
      endedAt: allowNull(report.endedAt, requireTimestamp, "finalized session end"),
      stopConfirmed: allowNull(report.stopConfirmed, requireBoolean, "session stop confirmation"),
      settlementError: allowNull(report.settlementError, requireString, "session settlement error"),
      settledPaper: settlement && {
        cycles: requireCount(settlement.cycles, "settled cycles"),
        netProfit: requireNumericString(settlement.netProfit, "settled net"),
      },
    },
    reportError: allowNull(view.reportError, requireString, "report persistence error"),
    system: {
      cpuUserMicros: requireCount(cpu.user, "user CPU time"),
      cpuSystemMicros: requireCount(cpu.system, "system CPU time"),
      rssBytes: requireCount(system.rssBytes, "RSS"),
      uptimeSeconds: requireCount(system.uptimeSeconds, "uptime"),
      storage: requireOneOf(system.storage, ["blocked", "unavailable", "file-backed", "in-memory"] as const, "SQLite status"),
      storageError: allowNull(system.storageError, requireString, "SQLite error"),
    },
  };
}

export type PaperMonitorPayload = ReturnType<typeof decodePaperMonitor>;

export function decodeMarkets(value: unknown): MarketsPayload {
  const body = requireRecord(value, "markets");
  if (!Array.isArray(body.markets)) throw new Error("Unexpected markets response shape.");
  const symbols = new Set<string>();
  const markets = body.markets.map((entry) => {
    const market = requireRecord(entry, "market");
    const symbol = requireNonEmptyString(market.symbol, "market symbol");
    const baseAsset = requireNonEmptyString(market.baseAsset, "market base asset");
    const quoteAsset = requireNonEmptyString(market.quoteAsset, "market quote asset");
    if (quoteAsset !== "USDT" || symbol !== `${baseAsset}/${quoteAsset}`) {
      throw new Error("Unexpected selected market symbol or quote asset.");
    }
    if (symbols.has(symbol)) throw new Error(`Duplicate selected market ${symbol}.`);
    symbols.add(symbol);
    const exchangeMetadata = requireRecord(market.exchanges, "market exchanges");
    const exchanges: MarketSummary["exchanges"] = {};
    for (const [exchangeKey, metadata] of Object.entries(exchangeMetadata)) {
      const exchange = requireMarketExchange(exchangeKey);
      exchanges[exchange] = decodeSpotMarketMetadata(metadata, exchange, {
        symbol,
        baseAsset,
        quoteAsset,
      });
    }
    if (Object.keys(exchanges).length < 2) {
      throw new Error(`Selected market ${symbol} is not mapped to at least two exchanges.`);
    }
    return {
      symbol,
      baseAsset,
      quoteAsset,
      exchanges,
    };
  });
  const total = requireCount(body.total, "market count");
  if (total !== markets.length) {
    throw new Error("Market count does not match the returned selected markets.");
  }
  return {
    total,
    markets,
  };
}

function decodeOrderBooks(value: unknown): OrderBooksPayload {
  const body = requireRecord(value, "order books");
  if (!Array.isArray(body.orderBooks)) throw new Error("Unexpected order books response shape.");
  return {
    orderBooks: body.orderBooks.map((entry) => {
      const book = requireRecord(entry, "order book");
      const ageMs = book.ageMs;
      if (ageMs !== null && (typeof ageMs !== "number" || !Number.isFinite(ageMs))) {
        throw new Error("Unexpected order-book age response shape.");
      }
      return {
        exchange: requireMarketExchange(book.exchange),
        symbol: requireString(book.symbol, "order-book symbol"),
        valid: requireBoolean(book.valid, "order-book validity"),
        lastUpdatedAt: requireFiniteNumber(book.lastUpdatedAt, "order-book timestamp"),
        ageMs,
      };
    }),
  };
}

function decodeRisk(value: unknown): RiskPayload | null {
  const body = requireRecord(value, "risk");
  if (body.risk === null) return null;
  const risk = requireRecord(body.risk, "risk status");
  return {
    dailyNetProfit: requireString(risk.dailyNetProfit, "daily P&L"),
    date: requireString(risk.date, "risk date"),
    paused: requireBoolean(risk.paused, "risk pause"),
    coolingDown: requireBoolean(risk.coolingDown, "risk cooldown"),
    remainingCooldownMs: requireFiniteNumber(
      risk.remainingCooldownMs,
      "risk cooldown",
    ),
    dailyTradeCount: requireFiniteNumber(risk.dailyTradeCount, "daily trade count"),
  };
}

function decodePortfolio(value: unknown): TradesPayload {
  const body = requireRecord(value, "portfolio");
  if (!Array.isArray(body.trades)) throw new Error("Unexpected trades response shape.");
  let portfolio: PortfolioPayload | null = null;
  if (body.portfolio !== null) {
    const summary = requireRecord(body.portfolio, "portfolio summary");
    const totals = requireRecord(summary.totalBalances, "portfolio totals");
    const totalBalances: Record<string, string> = {};
    for (const [asset, amount] of Object.entries(totals)) {
      totalBalances[asset] = requireString(amount, "portfolio balance");
    }
    portfolio = { totalBalances };
  }
  return {
    portfolio,
    trades: body.trades.map((entry) => {
      const trade = requireRecord(entry, "paper trade");
      return {
        id: requireString(trade.id, "trade ID"),
        symbol: requireString(trade.symbol, "trade symbol"),
        buyExchange: requireExchange(trade.buyExchange),
        sellExchange: requireExchange(trade.sellExchange),
        quantity: requireString(trade.quantity, "trade quantity"),
        netProfit: requireString(trade.netProfit, "trade P&L"),
        quoteAsset: requireString(trade.quoteAsset, "trade quote asset"),
        executedAt: requireFiniteNumber(trade.executedAt, "trade timestamp"),
      };
    }),
  };
}

function decodeCapital(value: unknown): CapitalPayload | null {
  const body = requireRecord(value, "capital");
  if (body.capital === null) return null;
  const capital = requireRecord(body.capital, "capital status");
  return {
    activeGlobalCapitalLimit: requireString(
      capital.activeGlobalCapitalLimit,
      "active capital limit",
    ),
    activeGlobalExposure: requireString(capital.activeGlobalExposure, "active exposure"),
  };
}

function decodeDepthProfitResult(value: unknown): DepthProfitResult {
  const result = requireRecord(value, "opportunity result");
  const netProfit = requireNumericString(result.netProfit, "opportunity P&L");
  const profitable = requireBoolean(result.profitable, "opportunity profitability");
  if (profitable !== (numericStringSign(netProfit) > 0)) {
    throw new Error("Opportunity profitability does not match its net P&L.");
  }
  return {
    quantity: requirePositiveNumericString(result.quantity, "result quantity"),
    buyAveragePrice: requirePositiveNumericString(
      result.buyAveragePrice,
      "buy average price",
    ),
    sellAveragePrice: requirePositiveNumericString(
      result.sellAveragePrice,
      "sell average price",
    ),
    buyCost: requirePositiveNumericString(result.buyCost, "buy cost"),
    sellRevenue: requirePositiveNumericString(result.sellRevenue, "sell revenue"),
    buyFee: requireNonNegativeNumericString(result.buyFee, "buy fee value"),
    sellFee: requireNonNegativeNumericString(result.sellFee, "sell fee value"),
    buyFeeAmount: requireNonNegativeNumericString(
      result.buyFeeAmount,
      "buy fee amount",
    ),
    buyFeeAsset: requireNonEmptyString(result.buyFeeAsset, "buy fee asset"),
    sellFeeAmount: requireNonNegativeNumericString(
      result.sellFeeAmount,
      "sell fee amount",
    ),
    sellFeeAsset: requireNonEmptyString(result.sellFeeAsset, "sell fee asset"),
    totalFees: requireNonNegativeNumericString(result.totalFees, "total fees"),
    grossProfit: requireNumericString(result.grossProfit, "gross profit"),
    netProfit,
    netRoi: requireNumericString(result.netRoi, "net ROI"),
    profitable,
    fullyFilled: requireBoolean(result.fullyFilled, "full-fill status"),
  };
}

function decodePriceLevels(
  value: unknown,
  label: string,
): Array<{ price: string; quantity: string }> {
  if (!Array.isArray(value)) throw new Error(`Unexpected ${label} response shape.`);
  return value.map((entry) => {
    const level = requireRecord(entry, label);
    return {
      price: requirePositiveNumericString(level.price, `${label} price`),
      quantity: requirePositiveNumericString(level.quantity, `${label} quantity`),
    };
  });
}

function decodeExecutionBookSnapshot(
  value: unknown,
  label: string,
): ExecutionBookSnapshot {
  const snapshot = requireRecord(value, label);
  return {
    exchange: requireMarketExchange(snapshot.exchange),
    symbol: requireNonEmptyString(snapshot.symbol, `${label} symbol`),
    observedAt: requireTimestamp(snapshot.observedAt, `${label} timestamp`),
    valid: requireBoolean(snapshot.valid, `${label} validity`),
    connected: requireBoolean(snapshot.connected, `${label} connection status`),
    asks: decodePriceLevels(snapshot.asks, `${label} asks`),
    bids: decodePriceLevels(snapshot.bids, `${label} bids`),
  };
}

function decodeTradingRuleChecks(value: unknown, label: string): TradingRuleCheck[] {
  if (!Array.isArray(value)) throw new Error(`Unexpected ${label} response shape.`);
  return value.map((entry) => {
    const check = requireRecord(entry, label);
    const status = requireString(check.status, `${label} status`);
    if (status !== "failed") {
      throw new Error(`Unexpected ${label} status response shape.`);
    }
    return {
      rule: requireNonEmptyString(check.rule, `${label} rule`),
      status,
      message: requireNonEmptyString(check.message, `${label} message`),
    };
  });
}

function decodeTradingRuleFailure(value: unknown): TradingRuleFailure {
  const failure = requireRecord(value, "trading-rule failure");
  const buyMinNotional = failure.buyMinNotional === undefined
    ? undefined
    : requireNonNegativeNumericString(failure.buyMinNotional, "buy minimum notional");
  const sellMinNotional = failure.sellMinNotional === undefined
    ? undefined
    : requireNonNegativeNumericString(failure.sellMinNotional, "sell minimum notional");
  return {
    symbol: requireNonEmptyString(failure.symbol, "rule-failure symbol"),
    buyExchange: requireMarketExchange(failure.buyExchange),
    sellExchange: requireMarketExchange(failure.sellExchange),
    quantity: requirePositiveNumericString(failure.quantity, "rule-failure quantity"),
    buyNotional: requirePositiveNumericString(failure.buyNotional, "buy notional"),
    sellNotional: requirePositiveNumericString(failure.sellNotional, "sell notional"),
    ...(buyMinNotional === undefined ? {} : { buyMinNotional }),
    ...(sellMinNotional === undefined ? {} : { sellMinNotional }),
    buyFailures: decodeTradingRuleChecks(failure.buyFailures, "buy rule checks"),
    sellFailures: decodeTradingRuleChecks(failure.sellFailures, "sell rule checks"),
  };
}

function decodeScannerDiagnostics(value: unknown): ScannerDiagnostics {
  const diagnostics = requireRecord(value, "scanner diagnostics");
  return {
    missingQuantity: requireCount(diagnostics.missingQuantity, "missing quantity count"),
    insufficientExchangeCoverage: requireCount(
      diagnostics.insufficientExchangeCoverage,
      "insufficient exchange coverage count",
    ),
    missingOrderBook: requireCount(diagnostics.missingOrderBook, "missing order-book count"),
    disconnected: requireCount(diagnostics.disconnected, "disconnected direction count"),
    invalidOrderBook: requireCount(
      diagnostics.invalidOrderBook,
      "invalid order-book count",
    ),
    invalidTimestamp: requireCount(diagnostics.invalidTimestamp, "invalid timestamp count"),
    staleOrderBook: requireCount(diagnostics.staleOrderBook, "stale order-book count"),
    staleMarketMetadata: diagnostics.staleMarketMetadata === undefined ? undefined
      : requireCount(diagnostics.staleMarketMetadata, "stale market metadata count"),
    unavailableMarketMetadata: diagnostics.unavailableMarketMetadata === undefined ? undefined
      : requireCount(diagnostics.unavailableMarketMetadata, "unavailable market metadata count"),
    ...(diagnostics.unavailableTradingFees !== undefined && {
      unavailableTradingFees: requireCount(diagnostics.unavailableTradingFees, "unavailable trading fees count"),
    }),
    depthCalculationFailed: requireCount(
      diagnostics.depthCalculationFailed,
      "depth calculation failure count",
    ),
    tradingRulesIncomplete: requireCount(
      diagnostics.tradingRulesIncomplete,
      "incomplete trading-rule count",
    ),
    tradingRulesRejected: requireCount(
      diagnostics.tradingRulesRejected,
      "trading-rule rejection count",
    ),
    nonProfitable: requireCount(diagnostics.nonProfitable, "non-profitable direction count"),
  };
}

function decodeOpportunitySession(value: unknown): OpportunitySession {
  const session = requireRecord(value, "opportunity session");
  const settled = session.settledPaper === null ? null : requireRecord(session.settledPaper, "settled paper P&L");
  const scans = requireCount(session.scans, "session scans");
  const freshScans = requireCount(session.freshScans, "session fresh scans");
  if (freshScans > scans) throw new Error("Unexpected session fresh coverage.");
  return {
    id: requireNonEmptyString(session.id, "opportunity session ID"),
    startedAt: requireTimestamp(session.startedAt, "session start"),
    endedAt: session.endedAt === null ? null : requireTimestamp(session.endedAt, "session end"),
    runningMs: requireAge(session.runningMs, "running duration"),
    observedMs: requireAge(session.observedMs, "observed duration"),
    scans,
    freshScans,
    distinctOpportunities: requireCount(session.distinctOpportunities, "session distinct opportunities"),
    estimatedNetProfit: requireNonNegativeNumericString(session.estimatedNetProfit, "session estimated net"),
    stopConfirmed: session.stopConfirmed === null ? null : requireBoolean(session.stopConfirmed, "session stop confirmation"),
    settledPaper: settled === null ? null : {
      cycles: requireCount(settled.cycles, "settled paper cycles"),
      netProfit: requireNumericString(settled.netProfit, "settled paper net"),
    },
    settlementError: session.settlementError === null ? null : requireString(session.settlementError, "session settlement error"),
  };
}

function decodeOpportunitySummary(value: unknown): OpportunitySummary {
  const summary = requireRecord(value, "opportunity summary");
  const retentionHours = requireCount(summary.retentionHours, "opportunity retention hours");
  if (!Array.isArray(summary.hours) || summary.hours.length > retentionHours) {
    throw new Error("Unexpected opportunity history response shape.");
  }
  const sessions = summary.sessions ?? [];
  if (!Array.isArray(sessions)) throw new Error("Unexpected opportunity sessions response shape.");
  return {
    recording: requireBoolean(summary.recording, "opportunity recording status"),
    persistenceError: summary.persistenceError === null ? null
      : requireNonEmptyString(summary.persistenceError, "opportunity storage error"),
    retentionHours,
    sessions: sessions.map(decodeOpportunitySession),
    hours: summary.hours.map((entry: unknown) => {
      const hour = requireRecord(entry, "opportunity hour");
      const diagnostics = requireRecord(hour.diagnostics, "hourly scanner diagnostics");
      return {
        hourStart: requireTimestamp(hour.hourStart, "UTC hour start"),
        scans: requireCount(hour.scans, "hourly scan count"),
        distinctOpportunities: requireCount(hour.distinctOpportunities, "hourly opportunity count"),
        estimatedNetProfit: requireNonNegativeNumericString(hour.estimatedNetProfit, "hourly first estimates"),
        peakEstimatedNetProfit: requireNonNegativeNumericString(hour.peakEstimatedNetProfit, "hourly peak estimate"),
        observedDurationMs: requireCount(hour.observedDurationMs, "hourly observed duration"),
        diagnostics: Object.fromEntries(Object.entries(diagnostics)
          .map(([reason, count]) => [reason, requireCount(count, reason)])),
      };
    }),
  };
}

export function decodeArbitrage(value: unknown): ArbitragePayload {
  const body = requireRecord(value, "arbitrage");
  if (!Array.isArray(body.opportunities) || !Array.isArray(body.ruleFailures)) {
    throw new Error("Unexpected arbitrage response shape.");
  }
  return {
    opportunities: body.opportunities.map((entry) => {
      const opportunity = requireRecord(entry, "arbitrage opportunity");
      const buyExchange = requireMarketExchange(opportunity.buyExchange);
      const sellExchange = requireMarketExchange(opportunity.sellExchange);
      if (buyExchange === sellExchange) {
        throw new Error("An arbitrage opportunity must use two distinct exchanges.");
      }
      if (opportunity.executionReady !== false) {
        throw new Error("Scanner response did not confirm execution is disabled.");
      }
      const symbol = requireNonEmptyString(opportunity.symbol, "opportunity symbol");
      const quantity = requirePositiveNumericString(
        opportunity.quantity,
        "opportunity quantity",
      );
      const result = decodeDepthProfitResult(opportunity.result);
      if (result.quantity !== quantity) {
        throw new Error("Opportunity quantity does not match its depth result.");
      }
      const feeVerification = requireString(
        opportunity.feeVerification,
        "fee verification status",
      );
      if (feeVerification !== "estimated" && feeVerification !== "verified") {
        throw new Error("Unexpected fee verification status.");
      }
      const orderBooks = requireRecord(opportunity.orderBooks, "opportunity order books");
      const buyBook = decodeExecutionBookSnapshot(orderBooks.buy, "buy order-book snapshot");
      const sellBook = decodeExecutionBookSnapshot(orderBooks.sell, "sell order-book snapshot");
      if (
        buyBook.exchange !== buyExchange ||
        sellBook.exchange !== sellExchange ||
        buyBook.symbol !== symbol ||
        sellBook.symbol !== symbol
      ) {
        throw new Error("Opportunity order-book snapshots do not match the trade route.");
      }
      const maxAgeMs = requireFiniteNumber(orderBooks.maxAgeMs, "maximum order-book age");
      if (maxAgeMs <= 0) throw new Error("Unexpected maximum order-book age response shape.");
      return {
        symbol,
        buyExchange,
        sellExchange,
        quantity,
        buyBookAgeMs: requireAge(opportunity.buyBookAgeMs, "buy order-book age"),
        sellBookAgeMs: requireAge(opportunity.sellBookAgeMs, "sell order-book age"),
        feeVerification,
        result,
        detectedAt: requireTimestamp(opportunity.detectedAt, "opportunity timestamp"),
        executionReady: false,
        tradingRulesComplete: requireBoolean(
          opportunity.tradingRulesComplete,
          "trading-rule completeness",
        ),
        orderBooks: { buy: buyBook, sell: sellBook, maxAgeMs },
      };
    }),
    evaluatedDirections: requireCount(body.evaluatedDirections, "evaluated direction count"),
    rejectedDirections: requireCount(body.rejectedDirections, "rejected direction count"),
    skippedMarkets: requireCount(body.skippedMarkets, "skipped market count"),
    diagnostics: decodeScannerDiagnostics(body.diagnostics),
    ruleFailures: body.ruleFailures.map(decodeTradingRuleFailure),
    ...(body.opportunitySummary === undefined ? {} : {
      opportunitySummary: body.opportunitySummary === null ? null : decodeOpportunitySummary(body.opportunitySummary),
    }),
  };
}

export async function getApiJson<T>(
  path: string,
  decode: Decoder<T>,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<T> {
  const response = await fetcher(`${API_BASE}${path}`, {
    headers: { Accept: "application/json" },
    signal,
  });
  let value: unknown;
  try {
    value = await response.json() as unknown;
  } catch {
    throw new Error(`${path} returned invalid JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const body = isRecord(value) && typeof value.error === "string"
      ? value.error
      : `HTTP ${response.status}`;
    throw new Error(`${path}: ${body}`);
  }
  return decode(value);
}

const terminalFreshness = ["fresh", "stale", "unavailable"] as const;

function decodeTerminalProjection(value: unknown): TerminalProjection {
  const snapshot = requireRecord(value, "terminal projection");
  const summary = (value: unknown) => {
    const row = requireRecord(value, "terminal account");
    return { equity: allowNull(row.equity, requireNumericString, "equity"), realizedPnl: requireNumericString(row.realizedPnl, "realized P&L"),
      unrealizedPnl: allowNull(row.unrealizedPnl, requireNumericString, "unrealized P&L"),
      freshness: requireOneOf(row.freshness, terminalFreshness, "valuation freshness") };
  };
  const account = (value: unknown): TerminalAccountProjection => {
    const row = requireRecord(value, "terminal account");
    return { ...summary(row), balance: requireNumericString(row.balance, "account balance"),
      tradingFees: requireNonNegativeNumericString(row.tradingFees, "trading fees"),
      fundingPnl: requireNumericString(row.fundingPnl, "funding P&L"),
      availableMargin: allowNull(row.availableMargin, requireNumericString, "available margin"),
      ...(row.reservedCapital === undefined ? {} : { reservedCapital: requireNonNegativeNumericString(row.reservedCapital, "reserved capital") }) };
  };
  const page = allowNull(snapshot.positions, requireRecord, "terminal positions");
  const rows: TerminalPosition[] = [];
  if (page) {
    if (!Array.isArray(page.rows) || page.rows.length > TERMINAL_PAGE_SIZE) throw new Error("Invalid terminal page.");
    for (const value of page.rows) {
      const row = requireRecord(value, "position");
      const product = requireOneOf(row.product, ["spot", "usdm"] as const, "market type");
      const symbol = requireString(row.symbol, "position symbol");
      const instrumentId = terminalInstrumentId(product, symbol);
      const paper = row.paper === undefined ? null : requireRecord(row.paper, "paper position accounting");
      if (row.instrumentId !== instrumentId) throw new Error("Invalid position instrument.");
      rows.push({
        id: requireNonEmptyString(row.id, "position id"), instrumentId, product, symbol,
        side: requireOneOf(row.side, ["LONG", "SHORT"] as const, "position side"),
        entry: requirePositiveNumericString(row.entry, "entry price"), mark: allowNull(row.mark, requirePositiveNumericString, "mark"),
        quantity: requireNonNegativeNumericString(row.quantity, "position quantity"), exposure: allowNull(row.exposure, requireNumericString, "exposure"),
        unrealizedPnl: allowNull(row.unrealizedPnl, requireNumericString, "unrealized P&L"),
        stopLoss: requirePositiveNumericString(row.stopLoss, "stop-loss"), takeProfit: requirePositiveNumericString(row.takeProfit, "take-profit"),
        liquidationPrice: allowNull(row.liquidationPrice, requirePositiveNumericString, "liquidation price"),
        freshness: requireOneOf(row.freshness, terminalFreshness, "mark freshness"),
        ...(paper && { paper: {
          costBasis: requireNonNegativeNumericString(paper.costBasis, "cost basis"),
          realizedPnl: requireNumericString(paper.realizedPnl, "realized P&L"), fees: requireNonNegativeNumericString(paper.fees, "position fees"),
          strategy: requireNonEmptyString(paper.strategy, "position strategy"),
          state: requireOneOf(paper.state, ["open", "exit pending", "closed"] as const, "position state"),
          enteredAt: requireTimestamp(paper.enteredAt, "entry time"), exitedAt: allowNull(paper.exitedAt, requireTimestamp, "exit time"),
          detail: allowNull(paper.detail, requireString, "position detail"),
        } }),
      });
    }
  }
  const readChart = (value: unknown): TerminalChart => {
    const chart = requireRecord(value, "terminal chart");
    if (!Array.isArray(chart.candles) || chart.candles.length > 120 || !Array.isArray(chart.overlays) || chart.overlays.length > 4) {
      throw new Error("Invalid chart size.");
    }
    const instrumentId = requireString(chart.instrumentId, "chart instrument");
    const [, product, symbol] = instrumentId.split(":");
    const key = terminalInstrumentId(requireOneOf(product, ["spot", "usdm"] as const, "chart product"), symbol ?? "");
    if (instrumentId !== key) throw new Error("Invalid chart instrument.");
    return {
      positionId: requireString(chart.positionId, "chart position"), instrumentId: key,
      candles: chart.candles.map((value: unknown) => {
        const bar = requireRecord(value, "candle");
        return { time: requireTimestamp(bar.time, "candle time"), open: requirePositiveNumericString(bar.open, "open"),
          high: requirePositiveNumericString(bar.high, "high"), low: requirePositiveNumericString(bar.low, "low"),
          close: requirePositiveNumericString(bar.close, "close") };
      }),
      overlays: chart.overlays.map((value: unknown) => {
        const overlay = requireRecord(value, "chart overlay");
        return { kind: requireOneOf(overlay.kind, ["entry", "exit", "sl", "tp"] as const, "overlay kind"),
          price: requirePositiveNumericString(overlay.price, "overlay price"), time: requireTimestamp(overlay.time, "overlay time") };
      }),
    };
  };
  const control = snapshot.spotControl === undefined ? null : requireRecord(snapshot.spotControl, "Spot paper control");
  return {
    source: requireOneOf(snapshot.source, ["fixture", "spot-paper"] as const, "terminal source"), asOf: requireTimestamp(snapshot.asOf, "update time"),
    spot: account(snapshot.spot), futures: allowNull(snapshot.futures, account, "Futures"), total: summary(snapshot.total),
    ...(control && { spotControl: {
      mode: requireOneOf(control.mode, ["stopped", "starting", "running", "recovering"] as const, "Spot paper mode"),
      readOnly: requireBoolean(control.readOnly, "read-only preview"), automation: requireBoolean(control.automation, "Spot automation"),
      latched: requireBoolean(control.latched, "Spot latch"), canStart: requireBoolean(control.canStart, "Spot start"),
      canRecover: requireBoolean(control.canRecover, "Spot recovery"), canReset: requireBoolean(control.canReset, "Spot reset"),
      issue: allowNull(control.issue, requireString, "Spot issue"), openPositions: requireCount(control.openPositions, "open Spot positions"),
    } }),
    positions: page && { rows, offset: requireCount(page.offset, "page offset"), total: requireCount(page.total, "position count"),
      nextOffset: allowNull(page.nextOffset, requireCount, "next page") },
    ...(snapshot.chart === undefined ? {} : { chart: allowNull(snapshot.chart, readChart, "terminal chart") }),
  };
}

export function loadTerminalProjection(offset: number | undefined, chartId: string | undefined, signal: AbortSignal) {
  const query = new URLSearchParams();
  if (offset !== undefined) query.set("offset", String(offset));
  if (chartId !== undefined) query.set("chart", chartId);
  return getApiJson(`/terminal${query.size ? `?${query}` : ""}`, decodeTerminalProjection, signal);
}

export async function postSpotPaperControl(action: "start" | "stop" | "emergency-stop" | "recover" | "reset"): Promise<void> {
  const response = await fetch(`${API_BASE}/terminal/control/${action}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  });
  if (!response.ok) {
    const problem: unknown = await response.json();
    throw new Error(isRecord(problem) && typeof problem.error === "string" ? problem.error : "Spot paper control failed.");
  }
}

export type EngineControlAction = "start" | "stop" | "emergency-stop" | "reset-emergency-stop";

export class EngineControlRequestError extends Error {
  constructor(message: string, readonly status: EngineStatusPayload | null) {
    super(message);
  }
}

export async function postEngineControl(
  action: EngineControlAction,
  fetcher: typeof fetch = fetch,
): Promise<EngineStatusPayload> {
  const path = `/control/${action}`;
  const response = await fetcher(`${API_BASE}${path}`, {
    method: "POST",
    headers: { Accept: "application/json" },
  });
  let value: unknown;
  try {
    value = await response.json() as unknown;
  } catch {
    throw new Error(`POST ${path} returned invalid JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const body = isRecord(value) ? value : null;
    const status = body && isRecord(body.status) ? body.status : null;
    const details = [
      body && typeof body.error === "string" ? body.error : null,
      body && typeof body.failureReason === "string" ? body.failureReason : null,
      status && typeof status.shutdownReason === "string" ? status.shutdownReason : null,
    ].filter((detail): detail is string => detail !== null);
    let reported: EngineStatusPayload | null = null;
    if (status) {
      try { reported = decodeStatus(status); } catch { /* The HTTP error details can still be shown. */ }
    }
    throw new EngineControlRequestError(
      `POST ${path}: ${details.length > 0 ? [...new Set(details)].join("; ") : `HTTP ${response.status}`} (HTTP ${response.status}).`,
      reported,
    );
  }
  return decodeStatus(value);
}

export const decodeHealthResponse = decodeHealth;

async function loadResource<T>(
  path: string,
  decode: Decoder<T>,
  signal?: AbortSignal,
): Promise<ApiResource<T>> {
  try {
    return { data: await getApiJson(path, decode, signal), error: null };
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error.message : "The API request failed.",
    };
  }
}

const sharedResources = ["/status", "/orderbooks"];
const pageResources: Partial<Record<string, readonly string[]>> = {
  "/": ["/health", "/risk", "/portfolio", "/capital", "/arbitrage"],
  "/markets": ["/markets"],
  "/scanner": ["/markets", "/arbitrage"],
  "/order-books": ["/markets"],
  "/paper-trading": ["/portfolio", "/risk"],
  "/risk": ["/risk", "/capital"],
  "/system": ["/health", "/markets", "/arbitrage"],
};

export async function loadOverview(
  signal?: AbortSignal,
  route?: string,
  includeOpportunitySummary = route === "/scanner",
): Promise<OverviewSnapshot> {
  const isPaperMonitor = route === "/paper-execution";
  const resources = route === undefined ? undefined : pageResources[route];
  const read = <T>(path: string, decoder: Decoder<T>): Promise<ApiResource<T>> => {
    if (!isPaperMonitor && (!resources || sharedResources.includes(path) || resources.includes(path))) {
      return loadResource(path, decoder, signal);
    }
    return Promise.resolve({ data: null, error: null });
  };
  const [
    health,
    status,
    markets,
    orderbooks,
    risk,
    portfolio,
    capital,
    arbitrage,
  ] = await Promise.all([
    read("/health", decodeHealth),
    isPaperMonitor ? loadResource("/status?view=paper-execution", decodeStatus, signal) : read("/status", decodeStatus),
    read("/markets", decodeMarkets),
    read("/orderbooks", decodeOrderBooks),
    read("/risk", decodeRisk),
    read("/portfolio", decodePortfolio),
    read("/capital", decodeCapital),
    includeOpportunitySummary ? loadResource("/arbitrage?summary=1", decodeArbitrage, signal)
      : read("/arbitrage", decodeArbitrage),
  ]);
  return { health, status, markets, orderbooks, risk, portfolio, capital, arbitrage };
}
