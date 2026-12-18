import type { MarketExchangeId, MarketSummary, OrderBookSummary } from "../api";
import { EXCHANGE_IDS } from "./market-utils";

export const ORDER_BOOK_STALE_AFTER_MS = 3_000;

export type OrderBookStatus = "unavailable" | "invalid" | "stale" | "valid";

export interface OrderBookRow {
  market: MarketSummary;
  exchange: MarketExchangeId;
  book: OrderBookSummary | null;
  status: OrderBookStatus;
}

export interface OrderBookFilters {
  search: string;
  exchange: MarketExchangeId | "all";
}

function getStatus(book: OrderBookSummary | null): OrderBookStatus {
  if (!book) return "unavailable";
  if (!book.valid) return "invalid";
  if (book.ageMs !== null && book.ageMs > ORDER_BOOK_STALE_AFTER_MS) return "stale";
  return "valid";
}

export function buildOrderBookRows(
  markets: MarketSummary[],
  orderBooks: OrderBookSummary[],
): OrderBookRow[] {
  return markets.flatMap((market) =>
    EXCHANGE_IDS.flatMap((exchange) => {
      if (!market.exchanges[exchange]) return [];
      const book =
        orderBooks.find(
          (entry) => entry.symbol === market.symbol && entry.exchange === exchange,
        ) ?? null;
      return [{ market, exchange, book, status: getStatus(book) }];
    }),
  );
}

export function filterOrderBookRows(
  rows: OrderBookRow[],
  filters: OrderBookFilters,
): OrderBookRow[] {
  const search = filters.search.trim().toLocaleLowerCase();
  return rows.filter(({ market, exchange }) => {
    if (filters.exchange !== "all" && exchange !== filters.exchange) return false;
    if (!search) return true;
    const metadata = market.exchanges[exchange];
    return [
      market.symbol,
      market.baseAsset,
      metadata?.exchangeSymbol ?? "",
    ].some((value) => value.toLocaleLowerCase().includes(search));
  });
}
