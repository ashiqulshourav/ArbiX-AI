import type { ExchangeId, PaperTradeSummary } from "../api";

export type PaperTradeSort = "newest" | "oldest";

export interface PaperTradeFilters {
  search: string;
  exchange: ExchangeId | "all";
  sort: PaperTradeSort;
}

export function filterAndSortPaperTrades(
  trades: PaperTradeSummary[],
  filters: PaperTradeFilters,
): PaperTradeSummary[] {
  const search = filters.search.trim().toLocaleLowerCase();
  return trades
    .filter((trade) => {
      if (
        filters.exchange !== "all" &&
        trade.buyExchange !== filters.exchange &&
        trade.sellExchange !== filters.exchange
      ) {
        return false;
      }
      return (
        !search ||
        trade.symbol.toLocaleLowerCase().includes(search) ||
        trade.id.toLocaleLowerCase().includes(search)
      );
    })
    .map((trade, index) => ({ trade, index }))
    .sort((left, right) => {
      const byTime = left.trade.executedAt < right.trade.executedAt
        ? -1
        : left.trade.executedAt > right.trade.executedAt
          ? 1
          : 0;
      const ordered = filters.sort === "newest" ? -byTime : byTime;
      return ordered || left.index - right.index;
    })
    .map(({ trade }) => trade);
}
