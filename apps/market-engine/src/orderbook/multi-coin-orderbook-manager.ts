import type { ExchangeId } from "../market/market-discovery.js";
import { OrderBook } from "./order-book.js";

export type OrderBookConnectionState =
  | "connecting"
  | "synchronizing"
  | "connected"
  | "disconnected";

export interface ManagedOrderBook {
  exchange: ExchangeId;
  symbol: string;
  book: OrderBook;
}

export interface OrderBookStatus {
  exchange: ExchangeId;
  symbol: string;
  valid: boolean;
  lastUpdatedAt: number;
  ageMs: number | null;
}

export class MultiCoinOrderBookManager {
  private books = new Map<string, ManagedOrderBook>();

  private connectionStates = new Map<string, OrderBookConnectionState>();

  private getKey(exchange: ExchangeId, symbol: string): string {
    return `${exchange}:${symbol}`;
  }

  register(exchange: ExchangeId, symbol: string, book: OrderBook): void {
    const key = this.getKey(exchange, symbol);

    if (this.books.has(key)) {
      throw new Error(`Order book already registered: ${key}`);
    }

    this.books.set(key, {
      exchange,
      symbol,
      book,
    });

    this.connectionStates.set(key, "disconnected");
  }

  get(exchange: ExchangeId, symbol: string): OrderBook | undefined {
    return this.books.get(this.getKey(exchange, symbol))?.book;
  }

  setConnectionState(
    exchange: ExchangeId,
    symbol: string,
    state: OrderBookConnectionState,
  ): void {
    const key = this.getKey(exchange, symbol);

    if (!this.books.has(key)) {
      throw new Error(`Order book not registered: ${key}`);
    }

    this.connectionStates.set(key, state);
  }

  getConnectionState(
    exchange: ExchangeId,
    symbol: string,
  ): OrderBookConnectionState | undefined {
    return this.connectionStates.get(this.getKey(exchange, symbol));
  }

  remove(exchange: ExchangeId, symbol: string): boolean {
    const key = this.getKey(exchange, symbol);
    this.connectionStates.delete(key);
    return this.books.delete(key);
  }

  getAll(): ManagedOrderBook[] {
    return [...this.books.values()];
  }

  getBySymbol(symbol: string): ManagedOrderBook[] {
    return this.getAll().filter((item) => item.symbol === symbol);
  }

  getValidBooks(symbol: string): ManagedOrderBook[] {
    return this.getBySymbol(symbol).filter((item) => item.book.isValid());
  }

  getStatus(): OrderBookStatus[] {
    const now = Date.now();

    return this.getAll().map((item) => {
      const lastUpdatedAt = item.book.getLastUpdatedAt();

      return {
        exchange: item.exchange,
        symbol: item.symbol,
        valid: item.book.isValid(),
        lastUpdatedAt,
        ageMs: lastUpdatedAt > 0 ? now - lastUpdatedAt : null,
      };
    });
  }

  getCount(): number {
    return this.books.size;
  }

  clear(): void {
    this.books.clear();
    this.connectionStates.clear();
  }
}

export const orderBookManager = new MultiCoinOrderBookManager();
