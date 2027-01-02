import { Decimal } from "decimal.js";
import { binancePublicCooldown, observeBinancePublicLimit } from "./binance-public-cooldown.js";

export interface SpotMarket {
  exchange: "binance";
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

export interface BinanceFilter {
  filterType: string;
  minPrice?: string;
  maxPrice?: string;
  tickSize?: string;
  stepSize?: string;
  minQty?: string;
  maxQty?: string;
  minNotional?: string;
  maxNotional?: string;
  notional?: string;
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

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const cooldown = binancePublicCooldown(fetch, "spot");
  if (cooldown) throw new Error("Binance Spot public requests are cooling down.");
  const timeout = AbortSignal.timeout(15_000);
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    observeBinancePublicLimit(fetch, "spot", response);
    await response.body?.cancel().catch(() => {});
    throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
  }

  return (await response.json()) as T;
}

export function getBinanceFilter(filters: readonly BinanceFilter[] | undefined, filterType: string): BinanceFilter | undefined {
  return filters?.find((filter) => filter.filterType === filterType);
}

export function appliesToMarket(flag: boolean | string | undefined): boolean {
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

export async function fetchBinanceMarkets(signal?: AbortSignal, symbol?: string): Promise<SpotMarket[]> {
  if (symbol && !/^[A-Z0-9]{2,20}$/.test(symbol)) throw new Error("Invalid Binance Spot discovery symbol.");
  // Request the same trading rows without the account permission arrays this reader never consumes.
  const data = await fetchJson<BinanceExchangeInfo>(
    `https://api.binance.com/api/v3/exchangeInfo?${symbol ? `symbol=${symbol}` : "symbolStatus=TRADING"}&showPermissionSets=false`,
    signal,
  );
  return normalizeBinanceSpotMarkets(data);
}

export function normalizeBinanceSpotMarkets(data: unknown): SpotMarket[] {
  if (!data || typeof data !== "object" || !("symbols" in data) || !Array.isArray(data.symbols)) {
    throw new Error("Invalid Binance exchange information");
  }

  return (data as BinanceExchangeInfo).symbols
    .filter(
      (item) => item.status === "TRADING" && item.isSpotTradingAllowed === true,
    )
    .map((item) => {
      const priceFilter = getBinanceFilter(item.filters, "PRICE_FILTER");
      const lotFilter = getBinanceFilter(item.filters, "LOT_SIZE");
      const marketLotFilter = getBinanceFilter(item.filters, "MARKET_LOT_SIZE");
      const notionalFilter = getBinanceFilter(item.filters, "NOTIONAL");
      const minNotionalFilter = getBinanceFilter(item.filters, "MIN_NOTIONAL");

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
