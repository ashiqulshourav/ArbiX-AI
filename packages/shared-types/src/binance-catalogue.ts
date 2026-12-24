import type { TerminalProduct } from "./terminal.js";
import type { MarketTicker } from "./market-intelligence.js";
import type { RegimeFrame } from "./market-regime.js";
import type { FuturesCapitalScreen } from "./futures-observation.js";

export type BinanceInstrumentId = `binance:${TerminalProduct}:${string}`;

export function binanceInstrumentId(product: TerminalProduct, symbol: string): BinanceInstrumentId {
  if (!/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,63}$/u.test(symbol)) throw new Error("Invalid Binance instrument symbol.");
  return `binance:${product}:${symbol}`;
}

export const BINANCE_CATALOGUE_PAGE_SIZE = 25;
export const BINANCE_CATALOGUE_SEARCH_LIMIT = 64;
export const BINANCE_CATALOGUE_REASONS = [
  "duplicate-instrument", "stale-rules", "trading-status-unavailable", "not-trading", "spot-permission-unavailable",
  "spot-disabled", "futures-contract-rules-unavailable", "market-order-unavailable", "price-filter-unavailable",
  "quantity-filter-unavailable", "market-lot-filter-unavailable", "minimum-notional-unavailable",
  "invalid-rule-bounds", "fee-unavailable", "liquidity-unavailable", "stale-liquidity", "insufficient-liquidity",
  "resource-budget-unavailable", "resource-budget-denied",
] as const;

export type BinanceCatalogueReason = typeof BINANCE_CATALOGUE_REASONS[number];

export interface BinanceCatalogueInstrument {
  id: BinanceInstrumentId;
  product: TerminalProduct;
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  tradingStatus: string | null;
  contractType: string | null;
  marginAsset: string | null;
  orderTypes: readonly string[];
  rules: {
    priceTick: string | null;
    minPrice: string | null;
    maxPrice: string | null;
    quantityStep: string | null;
    minQuantity: string | null;
    maxQuantity: string | null;
    marketQuantityStep: string | null;
    marketMinQuantity: string | null;
    marketMaxQuantity: string | null;
    marketMinNotional: string | null;
    marketMaxNotional: string | null;
  };
  fee: { source: string; buyTaker: string; sellTaker: string } | null;
  reasons: readonly BinanceCatalogueReason[];
  market?: MarketTicker;
  regime?: RegimeFrame;
  capital?: FuturesCapitalScreen;
}

export interface BinanceCataloguePage {
  source: "fixture" | "cached" | "unavailable";
  observedAt: Record<TerminalProduct, number | null>;
  ignoredRows: number;
  page: number;
  total: number;
  rows: readonly BinanceCatalogueInstrument[];
}

export interface BinanceCatalogueQuery {
  search: string;
  product: "all" | TerminalProduct;
  eligibility: "all" | "eligible" | "rejected";
  page: number;
}
