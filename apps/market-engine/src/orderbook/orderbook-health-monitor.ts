import type { MarketExchangeId } from "../market/market-discovery.js";
import {
  MultiCoinOrderBookManager,
  orderBookManager,
  type OrderBookConnectionState,
} from "./multi-coin-orderbook-manager.js";

export type OrderBookHealth = "healthy" | "stale" | "unavailable";

export interface OrderBookHealthStatus {
  exchange: MarketExchangeId;
  symbol: string;
  status: OrderBookHealth;
  connectionState: OrderBookConnectionState | undefined;
  valid: boolean;
  ageMs: number | null;
  lastUpdatedAt: number;
}

export class OrderBookHealthMonitor {
  constructor(
    private readonly manager: MultiCoinOrderBookManager = orderBookManager,
    private readonly staleAfterMs = 3000,
  ) {
    if (staleAfterMs <= 0) {
      throw new Error("staleAfterMs must be greater than zero");
    }
  }

  getStatus(): OrderBookHealthStatus[] {
    return this.manager.getStatus().map((item) => {
      let status: OrderBookHealth = "unavailable";

      if (item.valid && item.ageMs !== null) {
        status = item.ageMs > this.staleAfterMs ? "stale" : "healthy";
      }

      return {
        exchange: item.exchange,
        symbol: item.symbol,
        status,
        connectionState: this.manager.getConnectionState(
          item.exchange,
          item.symbol,
        ),
        valid: item.valid,
        ageMs: item.ageMs,
        lastUpdatedAt: item.lastUpdatedAt,
      };
    });
  }

  getUnhealthyBooks(): OrderBookHealthStatus[] {
    return this.getStatus().filter((item) => item.status !== "healthy");
  }

  isHealthy(exchange: MarketExchangeId, symbol: string): boolean {
    return this.getStatus().some(
      (item) =>
        item.exchange === exchange &&
        item.symbol === symbol &&
        item.status === "healthy",
    );
  }
}

export const orderBookHealthMonitor = new OrderBookHealthMonitor();
