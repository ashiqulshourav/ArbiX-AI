import { describe, expect, it } from "vitest";
import type { ArbitrageOpportunitySummary } from "../api";
import { scannerOpportunityFixture } from "../test/arbitrage-fixtures";
import {
  filterArbitrageOpportunities,
  INITIAL_ARBITRAGE_FILTERS,
  type ArbitrageFilters,
} from "./arbitrage-utils";

function makeOpportunity(
  symbol: string,
  buyExchange: ArbitrageOpportunitySummary["buyExchange"],
  sellExchange: ArbitrageOpportunitySummary["sellExchange"],
  netProfit: string,
  profitable: boolean,
  tradingRulesComplete: boolean,
): ArbitrageOpportunitySummary {
  return {
    ...scannerOpportunityFixture,
    symbol,
    buyExchange,
    sellExchange,
    result: { ...scannerOpportunityFixture.result, netProfit, profitable },
    tradingRulesComplete,
    orderBooks: {
      ...scannerOpportunityFixture.orderBooks,
      buy: {
        ...scannerOpportunityFixture.orderBooks.buy,
        exchange: buyExchange,
        symbol,
      },
      sell: {
        ...scannerOpportunityFixture.orderBooks.sell,
        exchange: sellExchange,
        symbol,
      },
    },
  };
}

const opportunities = [
  makeOpportunity("BTC/USDT", "binance", "bybit", "0.0018", true, true),
  makeOpportunity("SOL/USDT", "binance", "okx", "0.001", true, true),
  makeOpportunity("ETH/USDT", "bybit", "okx", "-0.01", false, false),
];

function filter(overrides: Partial<ArbitrageFilters>) {
  return filterArbitrageOpportunities(opportunities, {
    ...INITIAL_ARBITRAGE_FILTERS,
    ...overrides,
  });
}

describe("arbitrage opportunity filters", () => {
  it("searches symbols without case sensitivity", () => {
    expect(filter({ search: "bTc" }).map(({ symbol }) => symbol)).toEqual(["BTC/USDT"]);
  });

  it("filters buy and sell exchanges together", () => {
    expect(filter({ buyExchange: "binance", sellExchange: "bybit" }).map(({ symbol }) => symbol))
      .toEqual(["BTC/USDT"]);
  });

  it("combines search, exchange, profit and trading-rule filters", () => {
    expect(filter({
      search: "usdt",
      buyExchange: "binance",
      sellExchange: "okx",
      positiveNetProfit: true,
      completeTradingRules: true,
    }).map(({ symbol }) => symbol)).toEqual(["SOL/USDT"]);
  });

  it("filters positive net profit and complete trading rules", () => {
    expect(filter({ positiveNetProfit: true }).map(({ symbol }) => symbol))
      .toEqual(["BTC/USDT", "SOL/USDT"]);
    expect(filter({ completeTradingRules: true }).map(({ symbol }) => symbol))
      .toEqual(["BTC/USDT", "SOL/USDT"]);
  });

  it("keeps backend descending order by default and reverses for ascending", () => {
    expect(filter({}).map(({ symbol }) => symbol))
      .toEqual(["BTC/USDT", "SOL/USDT", "ETH/USDT"]);
    expect(filter({ sortDirection: "ascending" }).map(({ symbol }) => symbol))
      .toEqual(["ETH/USDT", "SOL/USDT", "BTC/USDT"]);
  });

  it("returns no rows when the source has no opportunities", () => {
    expect(filterArbitrageOpportunities([], INITIAL_ARBITRAGE_FILTERS)).toEqual([]);
  });
});
