import { Decimal } from "decimal.js";

export type ExchangeId = "binance" | "bybit" | "okx";
export type MarketExchangeId = ExchangeId | "gate";
export const CORE_MARKET_VENUES = ["binance", "bybit", "okx"] as const;
export type MarketExchangeCounts = Record<ExchangeId, number> & Partial<Record<"gate", number>>;

export interface SpotMarket {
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

interface BinanceFilter {
  filterType: string;
  minPrice?: string;
  maxPrice?: string;
  tickSize?: string;
  stepSize?: string;
  minQty?: string;
  maxQty?: string;
  minNotional?: string;
  maxNotional?: string;
  applyMinToMarket?: boolean | string;
  applyMaxToMarket?: boolean | string;
  applyToMarket?: boolean | string;
}

interface BinanceExchangeInfo {
  symbols: Array<{
    symbol: string;
    status: string;
    baseAsset: string;
    quoteAsset: string;
    isSpotTradingAllowed?: boolean;
    filters?: BinanceFilter[];
  }>;
}

interface BybitInstrumentResponse {
  retCode: number;
  retMsg: string;
  result: {
    list: Array<{
      symbol: string;
      status: string;
      baseCoin: string;
      quoteCoin: string;
      lotSizeFilter?: {
        basePrecision?: string;
        qtyStep?: string;
        minOrderQty?: string;
        maxOrderQty?: string;
        maxMarketOrderQty?: string;
        minOrderAmt?: string;
        maxOrderAmt?: string;
      };
      priceFilter?: {
        minPrice?: string;
        maxPrice?: string;
        tickSize?: string;
      };
    }>;
  };
}

interface OkxInstrumentResponse {
  code: string;
  msg: string;
  data: Array<{
    instId: string;
    baseCcy: string;
    quoteCcy: string;
    state: string;
    tickSz?: string;
    lotSz?: string;
    minSz?: string;
    maxMktSz?: string;
  }>;
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(15_000);
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
  }

  return (await response.json()) as T;
}

function getFilter(filters: BinanceFilter[] | undefined, filterType: string): BinanceFilter | undefined {
  return filters?.find((filter) => filter.filterType === filterType);
}

function appliesToMarket(flag: boolean | string | undefined): boolean {
  return flag === true || flag === "true";
}

function activeFilterValue(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  try {
    if (new Decimal(value).isZero()) return undefined;
  } catch {
    return value;
  }
  return value;
}

// ========================================
// BINANCE SPOT MARKET DISCOVERY
// ========================================

export async function fetchBinanceMarkets(signal?: AbortSignal): Promise<SpotMarket[]> {
  // Request the same trading rows without the account permission arrays this reader never consumes.
  const data = await fetchJson<BinanceExchangeInfo>(
    "https://api.binance.com/api/v3/exchangeInfo?symbolStatus=TRADING&showPermissionSets=false",
    signal,
  );

  if (!Array.isArray(data.symbols)) {
    throw new Error("Invalid Binance exchange information");
  }

  return data.symbols
    .filter(
      (item) => item.status === "TRADING" && item.isSpotTradingAllowed === true,
    )
    .map((item) => {
      const priceFilter = getFilter(item.filters, "PRICE_FILTER");
      const lotFilter = getFilter(item.filters, "LOT_SIZE");
      const marketLotFilter = getFilter(item.filters, "MARKET_LOT_SIZE");
      const notionalFilter = getFilter(item.filters, "NOTIONAL");
      const minNotionalFilter = getFilter(item.filters, "MIN_NOTIONAL");

      return {
        exchange: "binance" as const,
        symbol: `${item.baseAsset}/${item.quoteAsset}`,
        exchangeSymbol: item.symbol,
        baseAsset: item.baseAsset,
        quoteAsset: item.quoteAsset,
        minPrice: priceFilter?.minPrice,
        maxPrice: priceFilter?.maxPrice,
        priceTickSize: priceFilter?.tickSize,
        quantityStepSize: lotFilter?.stepSize ?? activeFilterValue(marketLotFilter?.stepSize),
        marketQuantityStepSize: activeFilterValue(marketLotFilter?.stepSize),
        minQuantity: lotFilter?.minQty ?? activeFilterValue(marketLotFilter?.minQty),
        marketMinQuantity: activeFilterValue(marketLotFilter?.minQty),
        maxQuantity: lotFilter?.maxQty ?? activeFilterValue(marketLotFilter?.maxQty),
        marketMaxQuantity: activeFilterValue(marketLotFilter?.maxQty),
        minNotional: appliesToMarket(notionalFilter?.applyMinToMarket)
          ? notionalFilter?.minNotional
          : appliesToMarket(minNotionalFilter?.applyToMarket) ? minNotionalFilter?.minNotional : undefined,
        maxNotional: appliesToMarket(notionalFilter?.applyMaxToMarket)
          ? notionalFilter?.maxNotional
          : undefined,
      };
    });
}

// ========================================
// BYBIT SPOT MARKET DISCOVERY
// ========================================

export async function fetchBybitMarkets(signal?: AbortSignal): Promise<SpotMarket[]> {
  const data = await fetchJson<BybitInstrumentResponse>(
    "https://api.bybit.com/v5/market/instruments-info?category=spot",
    signal,
  );

  if (data.retCode !== 0) {
    throw new Error(`Bybit API error: ${data.retMsg}`);
  }

  if (!Array.isArray(data.result?.list)) {
    throw new Error("Invalid Bybit instrument information");
  }

  return data.result.list
    .filter((item) => item.status === "Trading")
    .map((item) => ({
      exchange: "bybit" as const,
      symbol: `${item.baseCoin}/${item.quoteCoin}`,
      exchangeSymbol: item.symbol,
      baseAsset: item.baseCoin,
      quoteAsset: item.quoteCoin,
      minPrice: item.priceFilter?.minPrice,
      maxPrice: item.priceFilter?.maxPrice,
      priceTickSize: item.priceFilter?.tickSize,
      quantityStepSize: item.lotSizeFilter?.qtyStep ?? item.lotSizeFilter?.basePrecision,
      minQuantity: item.lotSizeFilter?.minOrderQty,
      maxQuantity: item.lotSizeFilter?.maxOrderQty,
      marketMaxQuantity: item.lotSizeFilter?.maxMarketOrderQty,
      minNotional: item.lotSizeFilter?.minOrderAmt,
      maxNotional: item.lotSizeFilter?.maxOrderAmt,
    }));
}

// ========================================
// OKX SPOT MARKET DISCOVERY
// ========================================

export async function fetchOkxMarkets(signal?: AbortSignal): Promise<SpotMarket[]> {
  const data = await fetchJson<OkxInstrumentResponse>(
    "https://openapi.okx.com/api/v5/public/instruments?instType=SPOT",
    signal,
  );

  if (data.code !== "0") {
    throw new Error(`OKX API error: ${data.msg}`);
  }

  if (!Array.isArray(data.data)) {
    throw new Error("Invalid OKX instrument information");
  }

  return data.data
    .filter((item) => item.state === "live")
    .map((item) => ({
      exchange: "okx" as const,
      symbol: `${item.baseCcy}/${item.quoteCcy}`,
      exchangeSymbol: item.instId,
      baseAsset: item.baseCcy,
      quoteAsset: item.quoteCcy,
      priceTickSize: item.tickSz,
      quantityStepSize: item.lotSz,
      minQuantity: item.minSz,
      maxQuantity: item.maxMktSz,
    }));
}

// ========================================
// MULTI-EXCHANGE MARKET DISCOVERY
// ========================================

export interface MarketDiscoveryResult {
  markets: SpotMarket[];
  matchedMarkets: Map<string, SpotMarket[]>;
  exchangeCounts: MarketExchangeCounts;
  failedExchanges: MarketExchangeId[];
}

interface GateCurrencyPair {
  id: string;
  base: string;
  quote: string;
  trade_status: string;
  type?: string;
  precision: number;
  amount_precision: number;
  min_base_amount?: string | null;
  max_base_amount?: string | null;
  min_quote_amount?: string | null;
  max_quote_amount?: string | null;
  market_order_max_stock?: string | null;
  market_order_max_money?: string | null;
  buy_start?: number;
  sell_start?: number;
  delisting_time?: number;
}

function gatePrecisionStep(precision: number): string {
  if (!Number.isInteger(precision) || precision < 0 || precision > 30) return "";
  return precision === 0 ? "1" : `0.${"0".repeat(precision - 1)}1`;
}

function gateMaximumNotional(general?: string | null, market?: string | null): string | undefined {
  const marketLimit = activeFilterValue(market ?? undefined);
  if (general == null || marketLimit === undefined) return general ?? marketLimit;
  try {
    const generalValue = new Decimal(general);
    const marketValue = new Decimal(marketLimit);
    if (!generalValue.isFinite() || !marketValue.isFinite() || generalValue.lte(0) || marketValue.lte(0)) return "";
    return generalValue.lte(marketValue) ? general : marketLimit;
  } catch {
    return "";
  }
}

export async function fetchGateMarkets(signal?: AbortSignal): Promise<SpotMarket[]> {
  const data = await fetchJson<GateCurrencyPair[]>("https://api.gateio.ws/api/v4/spot/currency_pairs", signal);
  if (!Array.isArray(data)) throw new Error("Invalid Gate.io spot currency pairs.");
  const now = Math.floor(Date.now() / 1000);
  return data.filter((pair) =>
    pair.quote === "USDT" && pair.trade_status === "tradable" && (pair.type === undefined || pair.type === "normal") &&
    /^[A-Z0-9]+$/.test(pair.base) && pair.id === `${pair.base}_USDT` &&
    (pair.buy_start ?? 0) <= now && (pair.sell_start ?? 0) <= now &&
    (!pair.delisting_time || pair.delisting_time > now),
  ).map((pair) => ({
    exchange: "gate",
    symbol: `${pair.base}/USDT`,
    exchangeSymbol: pair.id,
    baseAsset: pair.base,
    quoteAsset: pair.quote,
    priceTickSize: gatePrecisionStep(pair.precision),
    quantityStepSize: gatePrecisionStep(pair.amount_precision),
    minQuantity: pair.min_base_amount ?? undefined,
    maxQuantity: pair.max_base_amount ?? undefined,
    marketMaxQuantity: activeFilterValue(pair.market_order_max_stock ?? undefined),
    minNotional: pair.min_quote_amount ?? undefined,
    maxNotional: gateMaximumNotional(pair.max_quote_amount, pair.market_order_max_money),
  }));
}

export async function discoverMarkets(
  signal?: AbortSignal,
  { logSummary = true, includeGate = false, venues, symbol }: {
    logSummary?: boolean; includeGate?: boolean; venues?: readonly MarketExchangeId[]; symbol?: string;
  } = {},
): Promise<MarketDiscoveryResult> {
  signal?.throwIfAborted();
  if (logSummary) {
    console.log("\n========================================");
    console.log("    ARBIX AI MULTI-EXCHANGE DISCOVERY");
    console.log("========================================");
  }

  const available: { name: MarketExchangeId; fetch: typeof fetchBinanceMarkets }[] = [
    {
      name: "binance" as const,
      fetch: fetchBinanceMarkets,
    },
    {
      name: "bybit" as const,
      fetch: fetchBybitMarkets,
    },
    {
      name: "okx" as const,
      fetch: fetchOkxMarkets,
    },
  ];
  if (includeGate) available.push({ name: "gate", fetch: fetchGateMarkets });
  const exchanges = venues ? available.filter(({ name }) => venues.includes(name)) : available;

  const results = await Promise.allSettled(
    exchanges.map(async (exchange) => ({
      exchange: exchange.name,
      markets: await exchange.fetch(signal),
    })),
  );
  signal?.throwIfAborted();

  const markets: SpotMarket[] = [];
  const failedExchanges: MarketExchangeId[] = [];

  const exchangeCounts: MarketExchangeCounts = {
    binance: 0,
    bybit: 0,
    okx: 0,
    ...(includeGate && { gate: 0 }),
  };

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const exchange = exchanges[i];

    if (result.status === "fulfilled") {
      const usdtMarkets = result.value.markets.filter(
        (market) => market.quoteAsset === "USDT" && (symbol === undefined || market.symbol === symbol),
      );

      markets.push(...usdtMarkets);

      exchangeCounts[exchange.name] = usdtMarkets.length;

      if (logSummary) console.log(
        `[OK] ${exchange.name.toUpperCase()}:`,
        usdtMarkets.length,
        "active USDT spot markets",
      );
    } else {
      failedExchanges.push(exchange.name);
      if (logSummary) console.error(`[ERROR] ${exchange.name.toUpperCase()}:`, result.reason);
    }
  }

  if (markets.length === 0 && (symbol === undefined || results.every(({ status }) => status === "rejected"))) {
    throw new Error("All exchange market discovery requests failed.");
  }

  const matchedMarkets = new Map<string, SpotMarket[]>();

  for (const market of markets) {
    const existing = matchedMarkets.get(market.symbol) ?? [];

    existing.push(market);

    matchedMarkets.set(market.symbol, existing);
  }

  const sharedMarkets = new Map(
    [...matchedMarkets.entries()].filter(
      ([, exchangeMarkets]) => exchangeMarkets.length >= 2,
    ),
  );

  if (!logSummary) return { markets, matchedMarkets: sharedMarkets, exchangeCounts, failedExchanges };

  const allThreeMarkets = [...matchedMarkets.values()].filter((markets) =>
    CORE_MARKET_VENUES.every((venue) => markets.some(({ exchange }) => exchange === venue)));

  console.log("\n========== DISCOVERY SUMMARY ==========");
  console.log("Total active spot markets:", markets.length);
  console.log("Binance:", exchangeCounts.binance);
  console.log("Bybit:", exchangeCounts.bybit);
  console.log("OKX:", exchangeCounts.okx);
  if (includeGate) console.log("Gate.io:", exchangeCounts.gate);

  console.log("\n========== CROSS-EXCHANGE MATCHING ==========");
  console.log("Markets on 2+ exchanges:", sharedMarkets.size);
  console.log("Markets on Binance, Bybit and OKX:", allThreeMarkets.length);

  console.log("\n========== SHARED MARKET SAMPLES ==========");

  for (const [symbol, exchangeMarkets] of [...sharedMarkets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, 30)) {
    console.log(
      symbol,
      "->",
      exchangeMarkets.map((market) => market.exchange).join(", "),
    );
  }

  console.log("\nResearch only | No orders placed");

  return {
    markets,
    matchedMarkets: sharedMarkets,
    exchangeCounts,
    failedExchanges,
  };
}
