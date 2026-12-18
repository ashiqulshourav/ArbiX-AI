import type { ArbitrageOpportunitySummary, MarketExchangeId } from "../api";

export interface ArbitrageFilters {
  search: string;
  buyExchange: MarketExchangeId | "all";
  sellExchange: MarketExchangeId | "all";
  positiveNetProfit: boolean;
  completeTradingRules: boolean;
  sortDirection: "descending" | "ascending";
}

export const INITIAL_ARBITRAGE_FILTERS: ArbitrageFilters = {
  search: "",
  buyExchange: "all",
  sellExchange: "all",
  positiveNetProfit: false,
  completeTradingRules: false,
  sortDirection: "descending",
};

export function filterArbitrageOpportunities(
  opportunities: readonly ArbitrageOpportunitySummary[],
  filters: ArbitrageFilters,
): ArbitrageOpportunitySummary[] {
  const search = filters.search.trim().toUpperCase();
  const filtered = opportunities.filter((opportunity) => {
    if (search && !opportunity.symbol.toUpperCase().includes(search)) return false;
    if (filters.buyExchange !== "all" && opportunity.buyExchange !== filters.buyExchange) {
      return false;
    }
    if (filters.sellExchange !== "all" && opportunity.sellExchange !== filters.sellExchange) {
      return false;
    }
    if (filters.positiveNetProfit && !opportunity.result.profitable) return false;
    if (filters.completeTradingRules && !opportunity.tradingRulesComplete) return false;
    return true;
  });

  return filters.sortDirection === "ascending" ? filtered.reverse() : filtered;
}
