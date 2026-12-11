export type ExchangeId = "binance" | "okx";

export interface MarketTicker {
  exchange: ExchangeId;
  symbol: string;
  bidPrice: number;
  bidQty: number;
  askPrice: number;
  askQty: number;
  receivedAt: number;
  exchangeTimestamp?: number;
}

export class MarketStore {
  private readonly quotes = new Map<string, MarketTicker>();

  update(ticker: MarketTicker): void {
    const key = `${ticker.exchange}:${ticker.symbol}`;
    this.quotes.set(key, ticker);
  }

  get(exchange: ExchangeId, symbol: string): MarketTicker | undefined {
    return this.quotes.get(`${exchange}:${symbol}`);
  }

  getAll(): MarketTicker[] {
    return Array.from(this.quotes.values());
  }
}
