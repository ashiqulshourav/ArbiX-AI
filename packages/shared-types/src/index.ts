export type ExchangeId = "binance" | "okx" | "bybit";
export * from "./terminal.js";
export * from "./binance-catalogue.js";
export * from "./market-intelligence.js";
export * from "./market-regime.js";
export * from "./market-structure.js";
export * from "./smc-zones.js";
export * from "./strategy-research.js";
export * from "./technical-indicators.js";

export interface Market {
  exchange: ExchangeId;
  exchangeSymbol: string;
  baseAsset: string;
  quoteAsset: string;
  marketType: "spot";
  active: boolean;
}

export interface OrderBookLevel {
  price: string;
  quantity: string;
}

export interface OrderBookSnapshot {
  exchange: ExchangeId;
  symbol: string;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  receivedAt: number;
  exchangeTimestamp?: number;
  sequence?: number;
  valid: boolean;
}

export interface AdapterStatus {
  exchange: ExchangeId;
  state: "disconnected" | "connecting" | "connected" | "reconnecting" | "error";
  updatedAt: number;
  message?: string;
}
