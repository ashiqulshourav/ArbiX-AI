import { describe, expect, it } from "vitest";
import type {
  ExchangeId,
  MarketSummary,
  OrderBookSummary,
  SpotMarketMetadata,
} from "../api";
import {
  filterMarkets,
  getMarketCounts,
  getOrderBookCoverage,
  hasValidOrderBook,
  type MarketFilters,
} from "./market-utils";

function createMarket(symbol: string, exchanges: ExchangeId[]): MarketSummary {
  const [baseAsset, quoteAsset] = symbol.split("/");
  const metadata: Partial<Record<ExchangeId, SpotMarketMetadata>> = {};
  for (const exchange of exchanges) {
    metadata[exchange] = {
      exchange,
      symbol,
      exchangeSymbol: `${baseAsset}${quoteAsset}`,
      baseAsset,
      quoteAsset,
    };
  }
  return { symbol, baseAsset, quoteAsset, exchanges: metadata };
}

const markets = [
  createMarket("BTC/USDT", ["binance", "bybit", "okx"]),
  createMarket("ETH/USDT", ["binance", "bybit"]),
  createMarket("SOL/USDT", ["bybit", "okx"]),
];

const books: OrderBookSummary[] = [
  {
    exchange: "binance",
    symbol: "BTC/USDT",
    valid: true,
    lastUpdatedAt: 1,
    ageMs: 10,
  },
  {
    exchange: "bybit",
    symbol: "ETH/USDT",
    valid: false,
    lastUpdatedAt: 1,
    ageMs: 20,
  },
  {
    exchange: "okx",
    symbol: "SOL/USDT",
    valid: true,
    lastUpdatedAt: 1,
    ageMs: 30,
  },
];

const defaultFilters: MarketFilters = {
  search: "",
  exchange: "all",
  allThreeExchanges: false,
  validOrderBook: false,
  sortDirection: "ascending",
};

describe("selected market filtering and summaries", () => {
  it("searches by symbol or base asset without case sensitivity", () => {
    expect(
      filterMarkets(markets, books, { ...defaultFilters, search: "btc" })
        .map((market) => market.symbol),
    ).toEqual(["BTC/USDT"]);
    expect(
      filterMarkets(markets, books, { ...defaultFilters, search: "eth" })
        .map((market) => market.baseAsset),
    ).toEqual(["ETH"]);
  });

  it("filters by exchange availability and combines all selected filters", () => {
    expect(
      filterMarkets(markets, books, { ...defaultFilters, exchange: "okx" })
        .map((market) => market.symbol),
    ).toEqual(["BTC/USDT", "SOL/USDT"]);
    expect(
      filterMarkets(markets, books, {
        ...defaultFilters,
        search: "btc",
        exchange: "binance",
        allThreeExchanges: true,
        validOrderBook: true,
      }).map((market) => market.symbol),
    ).toEqual(["BTC/USDT"]);
  });

  it("requires metadata on all three supported exchanges when selected", () => {
    const result = filterMarkets(markets, books, {
      ...defaultFilters,
      allThreeExchanges: true,
    });

    expect(result.map((market) => market.symbol)).toEqual(["BTC/USDT"]);
    expect(getMarketCounts(markets, books).allThreeExchanges).toBe(1);
    expect(getMarketCounts(markets, books).exactlyTwoExchanges).toBe(2);
  });

  it("filters and summarizes markets with at least one valid reported book", () => {
    expect(
      filterMarkets(markets, books, {
        ...defaultFilters,
        validOrderBook: true,
      }).map((market) => market.symbol),
    ).toEqual(["BTC/USDT", "SOL/USDT"]);
    expect(getMarketCounts(markets, books).withValidOrderBook).toBe(2);
    expect(getMarketCounts(markets, null).withValidOrderBook).toBeNull();
    expect(hasValidOrderBook(markets[0], books)).toBe(true);
    expect(getOrderBookCoverage(markets[0], books)).toEqual({
      valid: 1,
      invalid: 0,
      unavailable: 2,
      reported: 1,
      total: 3,
    });
  });

  it("sorts by symbol in either direction and returns an empty result for unmatched filters", () => {
    expect(
      filterMarkets(markets, books, {
        ...defaultFilters,
        sortDirection: "descending",
      }).map((market) => market.symbol),
    ).toEqual(["SOL/USDT", "ETH/USDT", "BTC/USDT"]);
    expect(
      filterMarkets(markets, books, {
        ...defaultFilters,
        search: "does-not-exist",
      }),
    ).toEqual([]);
  });

  it("does not count a valid book for an exchange without mapped market metadata", () => {
    const singleExchangeMarket = createMarket("XRP/USDT", ["binance"]);
    const unrelatedBooks = [{
      exchange: "okx",
      symbol: "XRP/USDT",
      valid: true,
      lastUpdatedAt: 1,
      ageMs: 1,
    }] satisfies OrderBookSummary[];

    expect(hasValidOrderBook(singleExchangeMarket, unrelatedBooks)).toBe(false);
  });
});
