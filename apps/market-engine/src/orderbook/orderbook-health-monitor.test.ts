import { afterEach, assert, describe, it, vi } from "vitest";
import { MultiCoinOrderBookManager } from "./multi-coin-orderbook-manager.js";
import { OrderBook } from "./order-book.js";
import { OrderBookHealthMonitor } from "./orderbook-health-monitor.js";

describe("OrderBookHealthMonitor", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("should report healthy order books", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));

    const manager = new MultiCoinOrderBookManager();
    const book = new OrderBook();

    book.loadSnapshot({
      updateId: 100,
      bids: [{ price: "100", quantity: "1" }],
      asks: [{ price: "101", quantity: "1" }],
    });

    manager.register("binance", "BTC/USDT", book);

    const monitor = new OrderBookHealthMonitor(manager);
    const status = monitor.getStatus();

    assert.equal(status.length, 1);
    assert.equal(status[0].status, "healthy");
  });

  it("should report stale order books", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));

    const manager = new MultiCoinOrderBookManager();
    const book = new OrderBook();

    book.loadSnapshot({
      updateId: 100,
      bids: [{ price: "100", quantity: "1" }],
      asks: [{ price: "101", quantity: "1" }],
    });

    manager.register("okx", "BTC/USDT", book);

    vi.advanceTimersByTime(4000);

    const monitor = new OrderBookHealthMonitor(manager, 3000);
    const status = monitor.getStatus();

    assert.equal(status[0].status, "stale");
  });

  it("should report invalid books as unavailable", () => {
    const manager = new MultiCoinOrderBookManager();
    const book = new OrderBook();

    manager.register("bybit", "ETH/USDT", book);

    const monitor = new OrderBookHealthMonitor(manager);
    const status = monitor.getStatus();

    assert.equal(status[0].status, "unavailable");
  });

  it("should return only unhealthy books", () => {
    const manager = new MultiCoinOrderBookManager();

    const healthyBook = new OrderBook();
    healthyBook.loadSnapshot({
      updateId: 100,
      bids: [{ price: "100", quantity: "1" }],
      asks: [{ price: "101", quantity: "1" }],
    });

    const unavailableBook = new OrderBook();

    manager.register("binance", "BTC/USDT", healthyBook);
    manager.register("okx", "ETH/USDT", unavailableBook);

    const monitor = new OrderBookHealthMonitor(manager);

    assert.equal(monitor.getUnhealthyBooks().length, 1);
    assert.equal(monitor.getUnhealthyBooks()[0].symbol, "ETH/USDT");
  });

  it("should check health for a specific exchange and symbol", () => {
    const manager = new MultiCoinOrderBookManager();
    const book = new OrderBook();

    book.loadSnapshot({
      updateId: 100,
      bids: [{ price: "100", quantity: "1" }],
      asks: [{ price: "101", quantity: "1" }],
    });

    manager.register("binance", "BTC/USDT", book);

    const monitor = new OrderBookHealthMonitor(manager);

    assert.equal(monitor.isHealthy("binance", "BTC/USDT"), true);
    assert.equal(monitor.isHealthy("okx", "BTC/USDT"), false);
  });

  it("should reject an invalid stale threshold", () => {
    assert.throws(
      () => new OrderBookHealthMonitor(new MultiCoinOrderBookManager(), 0),
      /staleAfterMs must be greater than zero/,
    );
  });
});
