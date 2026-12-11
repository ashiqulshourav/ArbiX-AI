export type ExchangeId = "binance" | "bybit" | "okx";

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
  unresolvedExecutionCount: number | null;
  startupError: string | null;
  shutdownReason: string | null;
  configuredAdapters: number | null;
}

export interface MarketSummary {
  symbol: string;
  exchanges: ExchangeId[];
}

export interface MarketsPayload {
  total: number;
  markets: MarketSummary[];
}

export interface OrderBookSummary {
  exchange: ExchangeId;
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

export interface ArbitrageOpportunitySummary {
  symbol: string;
  buyExchange: ExchangeId;
  sellExchange: ExchangeId;
  netProfit: string;
}

export interface ArbitragePayload {
  opportunities: ArbitrageOpportunitySummary[];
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

function requireFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return value;
}

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return value;
}

function requireExchange(value: unknown): ExchangeId {
  if (value === "binance" || value === "bybit" || value === "okx") return value;
  throw new Error("Unexpected exchange identifier in API response.");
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
    shutdownReason: typeof body.shutdownReason === "string" ? body.shutdownReason : null,
    configuredAdapters: typeof adapters?.configured === "number"
      ? adapters.configured
      : null,
  };
}

function decodeMarkets(value: unknown): MarketsPayload {
  const body = requireRecord(value, "markets");
  if (!Array.isArray(body.markets)) throw new Error("Unexpected markets response shape.");
  const markets = body.markets.map((entry) => {
    const market = requireRecord(entry, "market");
    const exchanges = requireRecord(market.exchanges, "market exchanges");
    return {
      symbol: requireString(market.symbol, "market symbol"),
      exchanges: Object.keys(exchanges).map(requireExchange),
    };
  });
  return {
    total: requireFiniteNumber(body.total, "market count"),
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
        exchange: requireExchange(book.exchange),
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

function decodeArbitrage(value: unknown): ArbitragePayload {
  const body = requireRecord(value, "arbitrage");
  if (!Array.isArray(body.opportunities)) {
    throw new Error("Unexpected arbitrage response shape.");
  }
  return {
    opportunities: body.opportunities.map((entry) => {
      const opportunity = requireRecord(entry, "arbitrage opportunity");
      const result = requireRecord(opportunity.result, "opportunity result");
      return {
        symbol: requireString(opportunity.symbol, "opportunity symbol"),
        buyExchange: requireExchange(opportunity.buyExchange),
        sellExchange: requireExchange(opportunity.sellExchange),
        netProfit: requireString(result.netProfit, "opportunity P&L"),
      };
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

export async function loadOverview(signal?: AbortSignal): Promise<OverviewSnapshot> {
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
    loadResource("/health", decodeHealth, signal),
    loadResource("/status", decodeStatus, signal),
    loadResource("/markets", decodeMarkets, signal),
    loadResource("/orderbooks", decodeOrderBooks, signal),
    loadResource("/risk", decodeRisk, signal),
    loadResource("/portfolio", decodePortfolio, signal),
    loadResource("/capital", decodeCapital, signal),
    loadResource("/arbitrage", decodeArbitrage, signal),
  ]);
  return { health, status, markets, orderbooks, risk, portfolio, capital, arbitrage };
}
