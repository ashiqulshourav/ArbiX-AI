import type {
  MarketExchangeId,
  MarketSummary,
  OrderBookSummary,
} from "../api";

export const CORE_EXCHANGE_IDS = ["binance", "bybit", "okx"] as const;
export const EXCHANGE_IDS: readonly MarketExchangeId[] = [...CORE_EXCHANGE_IDS, "gate"];

export interface MarketFilters {
  search: string;
  exchange: MarketExchangeId | "all";
  allThreeExchanges: boolean;
  validOrderBook: boolean;
  sortDirection: "ascending" | "descending";
}

export interface MarketCounts {
  total: number;
  allThreeExchanges: number;
  exactlyTwoExchanges: number;
  withValidOrderBook: number | null;
}

export interface OrderBookCoverage {
  valid: number;
  invalid: number;
  unavailable: number;
  reported: number;
  total: number;
}

export function hasValidOrderBook(
  market: MarketSummary,
  orderBooks: readonly OrderBookSummary[],
): boolean {
  return orderBooks.some(
    (book) =>
      book.symbol === market.symbol &&
      market.exchanges[book.exchange] !== undefined &&
      book.valid,
  );
}

export function getOrderBookCoverage(
  market: MarketSummary,
  orderBooks: readonly OrderBookSummary[],
): OrderBookCoverage {
  const exchanges = EXCHANGE_IDS.filter(
    (exchange) => market.exchanges[exchange] !== undefined,
  );
  const statuses = exchanges.map((exchange) =>
    orderBooks.find(
      (book) => book.exchange === exchange && book.symbol === market.symbol,
    ),
  );
  const reported = statuses.filter((status) => status !== undefined);
  return {
    valid: reported.filter((status) => status.valid).length,
    invalid: reported.filter((status) => !status.valid).length,
    unavailable: exchanges.length - reported.length,
    reported: reported.length,
    total: exchanges.length,
  };
}

export function getMarketCounts(
  markets: readonly MarketSummary[],
  orderBooks: readonly OrderBookSummary[] | null,
): MarketCounts {
  return {
    total: markets.length,
    allThreeExchanges: markets.filter(
      (market) => CORE_EXCHANGE_IDS.every((exchange) => market.exchanges[exchange] !== undefined),
    ).length,
    exactlyTwoExchanges: markets.filter(
      (market) =>
        EXCHANGE_IDS.filter((exchange) => market.exchanges[exchange] !== undefined)
          .length === 2,
    ).length,
    withValidOrderBook: orderBooks === null
      ? null
      : markets.filter((market) => hasValidOrderBook(market, orderBooks)).length,
  };
}

export function filterMarkets(
  markets: readonly MarketSummary[],
  orderBooks: readonly OrderBookSummary[] | null,
  filters: MarketFilters,
): MarketSummary[] {
  const query = filters.search.trim().toLocaleLowerCase();
  return markets
    .filter((market) => {
      if (
        query &&
        !market.symbol.toLocaleLowerCase().includes(query) &&
        !market.baseAsset.toLocaleLowerCase().includes(query)
      ) {
        return false;
      }
      if (
        filters.exchange !== "all" &&
        market.exchanges[filters.exchange] === undefined
      ) {
        return false;
      }
      if (
        filters.allThreeExchanges &&
        !CORE_EXCHANGE_IDS.every((exchange) => market.exchanges[exchange] !== undefined)
      ) {
        return false;
      }
      if (
        filters.validOrderBook &&
        (orderBooks === null || !hasValidOrderBook(market, orderBooks))
      ) {
        return false;
      }
      return true;
    })
    .sort((left, right) => {
      const direction = filters.sortDirection === "ascending" ? 1 : -1;
      return direction * left.symbol.localeCompare(right.symbol);
    });
}
