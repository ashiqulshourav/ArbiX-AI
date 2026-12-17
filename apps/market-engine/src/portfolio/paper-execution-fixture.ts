import { Decimal } from "decimal.js";
import { scanArbitrage, type ArbitrageOpportunity } from "../arbitrage/arbitrage-scanner.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { MultiCoinOrderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook } from "../orderbook/order-book.js";

export const SYMBOL = "BTC/USDT";

export function createMarket(): MappedMarket {
  return {
    symbol: SYMBOL,
    baseAsset: "BTC",
    quoteAsset: "USDT",
    exchanges: {
      binance: {
        exchange: "binance",
        symbol: SYMBOL,
        exchangeSymbol: "BTCUSDT",
        baseAsset: "BTC",
        quoteAsset: "USDT",
        priceTickSize: "0.01",
        quantityStepSize: "0.001",
        minQuantity: "0.001",
        minNotional: "5",
      },
      bybit: {
        exchange: "bybit",
        symbol: SYMBOL,
        exchangeSymbol: "BTCUSDT",
        baseAsset: "BTC",
        quoteAsset: "USDT",
        priceTickSize: "0.01",
        quantityStepSize: "0.001",
        minQuantity: "0.001",
        minNotional: "5",
      },
    },
  };
}

function createBook(bid: string, ask: string): OrderBook {
  const book = new OrderBook();

  book.loadSnapshot({
    updateId: 1,
    bids: [{ price: bid, quantity: "2" }],
    asks: [{ price: ask, quantity: "2" }],
  });

  return book;
}

export function createOpportunity(market: MappedMarket, quantity = "1", sellBid = "102"): ArbitrageOpportunity {
  const manager = new MultiCoinOrderBookManager();

  manager.register("binance", SYMBOL, createBook("98", "99"));

  manager.register("bybit", SYMBOL, createBook(sellBid, new Decimal(sellBid).plus(1).toString()));

  manager.setConnectionState("binance", SYMBOL, "connected");
  manager.setConnectionState("bybit", SYMBOL, "connected");

  const result = scanArbitrage({
    markets: [market],
    quantities: {
      [SYMBOL]: quantity,
    },
    manager,
    now: Date.now() + 1000,
  });

  const opportunity = result.opportunities.find(
    (item) => item.buyExchange === "binance" && item.sellExchange === "bybit",
  );

  if (!opportunity) {
    throw new Error("Test opportunity could not be created.");
  }

  return opportunity;
}

export function refreshOpportunity(opportunity: ArbitrageOpportunity): ArbitrageOpportunity {
  const now = Date.now();
  return {
    ...opportunity,
    detectedAt: now,
    orderBooks: {
      maxAgeMs: opportunity.orderBooks.maxAgeMs,
      buy: { ...opportunity.orderBooks.buy, observedAt: now },
      sell: { ...opportunity.orderBooks.sell, observedAt: now },
    },
  };
}

export function createRecoveryRequest(
  opportunity: ArbitrageOpportunity,
  recoveryId: string,
  quantity: string,
  exchange: "binance" | "bybit",
) {
  const book = exchange === opportunity.buyExchange
    ? opportunity.orderBooks.buy
    : opportunity.orderBooks.sell;
  return {
    recoveryId,
    exchange,
    symbol: opportunity.symbol,
    quantity,
    book: { ...book, observedAt: Date.now() },
  };
}
