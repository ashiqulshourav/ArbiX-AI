import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MappedMarket } from "../market/market-mapper.js";
import { MultiCoinOrderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook } from "../orderbook/order-book.js";
import { scanArbitrage, scanArbitrageBatch } from "./arbitrage-scanner.js";

const SYMBOL = "BTC/USDT";
const QUANTITY = "1";

function createMarket(): MappedMarket {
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

function createBook(
  bidPrice: string,
  askPrice: string,
  quantity = "2",
): OrderBook {
  const book = new OrderBook();

  book.loadSnapshot({
    updateId: 1,
    bids: [{ price: bidPrice, quantity }],
    asks: [{ price: askPrice, quantity }],
  });

  return book;
}

function createManager(
  options: {
    binanceBid?: string;
    binanceAsk?: string;
    bybitBid?: string;
    bybitAsk?: string;
    quantity?: string;
    connectionState?: "connected" | "disconnected";
  } = {},
): MultiCoinOrderBookManager {
  const manager = new MultiCoinOrderBookManager();

  const binanceBook = createBook(
    options.binanceBid ?? "98",
    options.binanceAsk ?? "99",
    options.quantity,
  );

  const bybitBook = createBook(
    options.bybitBid ?? "102",
    options.bybitAsk ?? "103",
    options.quantity,
  );

  manager.register("binance", SYMBOL, binanceBook);
  manager.register("bybit", SYMBOL, bybitBook);

  manager.setConnectionState(
    "binance",
    SYMBOL,
    options.connectionState ?? "connected",
  );

  manager.setConnectionState(
    "bybit",
    SYMBOL,
    options.connectionState ?? "connected",
  );

  return manager;
}

function createConfig(
  manager: MultiCoinOrderBookManager,
  now: number,
  maxBookAgeMs = 2000,
) {
  return {
    markets: [createMarket()],
    quantities: {
      [SYMBOL]: QUANTITY,
    },
    manager,
    now,
    maxBookAgeMs,
  };
}

describe("scanArbitrage", () => {
  let now: number;

  beforeEach(() => {
    // Keep the test clock slightly ahead of snapshot creation time.
    now = Date.now() + 1000;
  });

  it("detects a profitable cross-exchange opportunity", () => {
    const manager = createManager();

    const result = scanArbitrage(createConfig(manager, now));

    expect(result.opportunities).toHaveLength(1);

    const opportunity = result.opportunities[0];

    expect(opportunity.buyExchange).toBe("binance");
    expect(opportunity.sellExchange).toBe("bybit");
    expect(opportunity.symbol).toBe(SYMBOL);
    expect(opportunity.quantity).toBe(QUANTITY);
    expect(opportunity.result.profitable).toBe(true);
    expect(opportunity.result.netProfit).toBe("2.799");
    expect(opportunity.executionReady).toBe(false);
  });

  it("observes validated negative quotes for research without returning them as opportunities", () => {
    const manager = createManager({ bybitBid: "98", bybitAsk: "99" });
    const oldestBookAt = Math.min(manager.get("binance", SYMBOL)!.getLastUpdatedAt(), manager.get("bybit", SYMBOL)!.getLastUpdatedAt());
    const onQuote = vi.fn();
    const result = scanArbitrage({ ...createConfig(manager, now), onQuote });
    expect(result.opportunities).toHaveLength(0);
    expect(result.diagnostics.nonProfitable).toBe(2);
    expect(onQuote).toHaveBeenCalledTimes(2);
    expect(onQuote).toHaveBeenCalledWith(expect.objectContaining({
      buyExchange: "binance", sellExchange: "bybit", fees: "0.197", netProfit: "-1.197",
    }), oldestBookAt + 2_000, SYMBOL);
  });

  it("reuses the same book depth and decision time across all research quantities", () => {
    const manager = createManager();
    const asks = vi.spyOn(manager.get("binance", SYMBOL)!, "getAsks");
    const results = scanArbitrageBatch({ ...createConfig(manager, now), exchanges: ["binance", "bybit"] as const },
      ["0.1", "0.15", "0.2"].map((quantity) => ({ quantities: { [SYMBOL]: quantity } })));
    expect(results.map(({ opportunities }) => [opportunities[0]?.quantity, opportunities[0]?.detectedAt]))
      .toEqual([["0.1", now], ["0.15", now], ["0.2", now]]);
    expect(asks).toHaveBeenCalledTimes(1);
  });

  it("evaluates both arbitrage directions", () => {
    const manager = createManager();

    const result = scanArbitrage(createConfig(manager, now));

    expect(result.evaluatedDirections).toBe(2);
    expect(result.opportunities).toHaveLength(1);
  });

  it("reads each eligible book side once per scan and uses updated depth on the next scan", () => {
    const manager = createManager();
    manager.register("okx", SYMBOL, createBook("105", "106"));
    manager.setConnectionState("okx", SYMBOL, "connected");
    const config = createConfig(manager, now);
    const { exchanges } = config.markets[0]!;
    exchanges.okx = { ...exchanges.bybit!, exchange: "okx", exchangeSymbol: "BTC-USDT" };
    const reads = manager.getAll().flatMap(({ book }) => [vi.spyOn(book, "getAsks"), vi.spyOn(book, "getBids")]);

    const result = scanArbitrage(config);

    for (const read of reads) expect(read).toHaveBeenCalledTimes(1);
    expect(result.opportunities).toHaveLength(3);
    const best = result.opportunities[0]!;
    expect(best.orderBooks.buy.asks).toEqual([{ price: "99", quantity: "2" }]);
    expect(best.orderBooks.sell.bids).toEqual([{ price: "105", quantity: "2" }]);
    expect(Object.isFrozen(best.orderBooks.sell.bids[0])).toBe(true);

    manager.get("okx", SYMBOL)!.applyUpdate([{ price: "105", quantity: "3" }], [], 2, now);
    expect(scanArbitrage(config).opportunities[0]?.orderBooks.sell.bids).toEqual([{ price: "105", quantity: "3" }]);
    expect(best.orderBooks.sell.bids[0]?.quantity).toBe("2");
  });

  it("labels opportunities with estimated fees", () => {
    const manager = createManager();

    const result = scanArbitrage(createConfig(manager, now));

    expect(result.opportunities[0].feeVerification).toBe("estimated");
  });

  it("rejects stale order books", () => {
    const manager = createManager();

    const result = scanArbitrage(createConfig(manager, now + 3000, 2000));

    expect(result.opportunities).toHaveLength(0);
    expect(result.rejectedDirections).toBe(2);
  });

  it("rejects disconnected order books", () => {
    const manager = createManager({
      connectionState: "disconnected",
    });

    const result = scanArbitrage(createConfig(manager, now));

    expect(result.opportunities).toHaveLength(0);
    expect(result.rejectedDirections).toBe(2);
  });

  it("rejects opportunities when order book depth is insufficient", () => {
    const manager = createManager({
      quantity: "0.5",
    });

    const result = scanArbitrage(createConfig(manager, now));

    // Both directions are evaluated, but no profitable
    // opportunity can be calculated from insufficient depth.
    expect(result.evaluatedDirections).toBe(2);
    expect(result.opportunities).toHaveLength(0);
  });

  it("skips markets without a configured quantity", () => {
    const manager = createManager();

    const result = scanArbitrage({
      markets: [createMarket()],
      quantities: {},
      manager,
      now,
    });

    expect(result.skippedMarkets).toBe(1);
    expect(result.evaluatedDirections).toBe(0);
    expect(result.opportunities).toHaveLength(0);
  });

  it("rejects invalid configured quantities", () => {
    const manager = createManager();

    expect(() =>
      scanArbitrage({
        markets: [createMarket()],
        quantities: {
          [SYMBOL]: "0",
        },
        manager,
        now,
      }),
    ).toThrow("Invalid quantity for BTC/USDT");
  });

  it("rejects missing order books", () => {
    const manager = new MultiCoinOrderBookManager();

    const result = scanArbitrage(createConfig(manager, now));

    expect(result.opportunities).toHaveLength(0);
    expect(result.rejectedDirections).toBe(2);
  });

  it("does not report an opportunity when prices are unprofitable", () => {
    const manager = createManager({
      binanceBid: "98",
      binanceAsk: "105",
      bybitBid: "102",
      bybitAsk: "106",
    });

    const result = scanArbitrage(createConfig(manager, now));

    expect(result.evaluatedDirections).toBe(2);
    expect(result.opportunities).toHaveLength(0);
  });

  it("rejects opportunities when trading metadata is missing", () => {
    const manager = createManager();
    const market = createMarket();

    delete market.exchanges.binance!.quantityStepSize;

    const result = scanArbitrage({
      ...createConfig(manager, now),
      markets: [market],
    });

    expect(result.opportunities).toHaveLength(0);
    expect(result.rejectedDirections).toBe(2);
  });

  it("rejects quantities that do not match exchange quantity step", () => {
    const manager = createManager();
    const market = createMarket();

    market.exchanges.binance!.quantityStepSize = "2";

    const result = scanArbitrage({
      ...createConfig(manager, now),
      markets: [market],
      quantities: {
        [SYMBOL]: "1",
      },
    });

    expect(result.opportunities).toHaveLength(0);
    expect(result.rejectedDirections).toBe(2);
  });

  it("rejects opportunities below exchange minimum notional", () => {
    const manager = createManager();
    const market = createMarket();

    market.exchanges.binance!.minNotional = "1000";

    const result = scanArbitrage({
      ...createConfig(manager, now),
      markets: [market],
      quantities: {
        [SYMBOL]: "1",
      },
    });

    expect(result.opportunities).toHaveLength(0);
    expect(result.rejectedDirections).toBe(2);
  });

  it("rejects invalid maxBookAgeMs", () => {
    const manager = createManager();

    expect(() =>
      scanArbitrage({
        ...createConfig(manager, now),
        maxBookAgeMs: 0,
      }),
    ).toThrow("maxBookAgeMs must be greater than zero");
  });

  it("rejects invalid scan timestamp", () => {
    const manager = createManager();

    expect(() =>
      scanArbitrage({
        ...createConfig(manager, now),
        now: 0,
      }),
    ).toThrow("Invalid scan timestamp");
  });

  it("rejects order books with future timestamps", () => {
    const manager = createManager();

    const result = scanArbitrage(createConfig(manager, Date.now() - 1000));

    expect(result.opportunities).toHaveLength(0);
    expect(result.rejectedDirections).toBe(2);
  });
});
