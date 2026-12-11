import type { AdapterStatus, ExchangeId, Market, OrderBookSnapshot } from "@arbix/shared-types";

export interface ExchangeAdapter {
  readonly id: ExchangeId;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getMarkets(): Promise<Market[]>;
  subscribeOrderBook(symbol: string): Promise<void>;
  onOrderBookUpdate(callback: (book: OrderBookSnapshot) => void): () => void;
  onStatusChange(callback: (status: AdapterStatus) => void): () => void;
}
