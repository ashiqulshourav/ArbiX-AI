import { Decimal } from "decimal.js";

export type ExchangeId = "binance" | "bybit" | "okx";

export interface SpotMarket {
  exchange: ExchangeId;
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

interface BinanceExchangeInfo {
  symbols: Array<{
    symbol: string;
    status: string;
    baseAsset: string;
    quoteAsset: string;
    isSpotTradingAllowed?: boolean;
    filters?: Array<Record<string, string>>;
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

function getFilter(
  filters: Array<Record<string, string>> | undefined,
  filterType: string,
): Record<string, string> | undefined {
  return filters?.find((filter) => filter.filterType === filterType);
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
  const data = await fetchJson<BinanceExchangeInfo>(
    "https://api.binance.com/api/v3/exchangeInfo",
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
      const minNotionalFilter = notionalFilter?.applyMinToMarket === "true"
        ? notionalFilter
        : getFilter(item.filters, "MIN_NOTIONAL");
      const minNotionalAppliesToMarket = minNotionalFilter?.filterType === "NOTIONAL"
        ? minNotionalFilter.applyMinToMarket === "true"
        : minNotionalFilter?.applyToMarket === "true";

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
        minNotional: minNotionalAppliesToMarket ? minNotionalFilter?.minNotional : undefined,
        maxNotional: notionalFilter?.applyMaxToMarket === "true"
          ? notionalFilter.maxNotional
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
      quantityStepSize: item.lotSizeFilter?.qtyStep,
      minQuantity: item.lotSizeFilter?.minOrderQty,
      maxQuantity: item.lotSizeFilter?.maxOrderQty,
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
  exchangeCounts: Record<ExchangeId, number>;
  failedExchanges: ExchangeId[];
}

export async function discoverMarkets(
  signal?: AbortSignal,
  { logSummary = true }: { logSummary?: boolean } = {},
): Promise<MarketDiscoveryResult> {
  signal?.throwIfAborted();
  if (logSummary) {
    console.log("\n========================================");
    console.log("    ARBIX AI MULTI-EXCHANGE DISCOVERY");
    console.log("========================================");
  }

  const exchanges = [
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

  const results = await Promise.allSettled(
    exchanges.map(async (exchange) => ({
      exchange: exchange.name,
      markets: await exchange.fetch(signal),
    })),
  );
  signal?.throwIfAborted();

  const markets: SpotMarket[] = [];
  const failedExchanges: ExchangeId[] = [];

  const exchangeCounts: Record<ExchangeId, number> = {
    binance: 0,
    bybit: 0,
    okx: 0,
  };

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const exchange = exchanges[i];

    if (result.status === "fulfilled") {
      const usdtMarkets = result.value.markets.filter(
        (market) => market.quoteAsset === "USDT",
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

  if (markets.length === 0) {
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

  const allThreeMarkets = [...matchedMarkets.entries()].filter(
    ([, exchangeMarkets]) => exchangeMarkets.length === 3,
  );

  console.log("\n========== DISCOVERY SUMMARY ==========");
  console.log("Total active spot markets:", markets.length);
  console.log("Binance:", exchangeCounts.binance);
  console.log("Bybit:", exchangeCounts.bybit);
  console.log("OKX:", exchangeCounts.okx);

  console.log("\n========== CROSS-EXCHANGE MATCHING ==========");
  console.log("Markets on 2+ exchanges:", sharedMarkets.size);
  console.log("Markets on all 3 exchanges:", allThreeMarkets.length);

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
