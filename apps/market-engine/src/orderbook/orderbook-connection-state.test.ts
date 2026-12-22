import { assert, describe, it } from "vitest";
import { MultiCoinOrderBookManager } from "./multi-coin-orderbook-manager.js";
import { OrderBook } from "./order-book.js";

describe("OrderBook connection state", () => {
  it("should default to disconnected after registration", () => {
    const manager = new MultiCoinOrderBookManager();
    const book = new OrderBook();

    manager.register("binance", "BTC/USDT", book);

    assert.equal(
      manager.getConnectionState("binance", "BTC/USDT"),
      "disconnected",
    );
  });

  it("should update connection state", () => {
    const manager = new MultiCoinOrderBookManager();

    manager.register("binance", "BTC/USDT", new OrderBook());

    manager.setConnectionState("binance", "BTC/USDT", "connecting");
    assert.equal(manager.getConnectionState("binance", "BTC/USDT"), "connecting");

    manager.setConnectionState("binance", "BTC/USDT", "synchronizing");
    assert.equal(
      manager.getConnectionState("binance", "BTC/USDT"),
      "synchronizing",
    );

    manager.setConnectionState("binance", "BTC/USDT", "connected");
    assert.equal(manager.getConnectionState("binance", "BTC/USDT"), "connected");
  });

  it("should remove connection state when book is removed", () => {
    const manager = new MultiCoinOrderBookManager();

    manager.register("binance", "ETH/USDT", new OrderBook());
    manager.setConnectionState("binance", "ETH/USDT", "connected");

    manager.remove("binance", "ETH/USDT");

    assert.equal(manager.getConnectionState("binance", "ETH/USDT"), undefined);
  });

  it("should clear all connection states", () => {
    const manager = new MultiCoinOrderBookManager();

    manager.register("binance", "BTC/USDT", new OrderBook());
    manager.register("binance", "ETH/USDT", new OrderBook());

    manager.setConnectionState("binance", "BTC/USDT", "connected");
    manager.setConnectionState("binance", "ETH/USDT", "synchronizing");

    manager.clear();

    assert.equal(manager.getCount(), 0);
    assert.equal(manager.getConnectionState("binance", "BTC/USDT"), undefined);
    assert.equal(manager.getConnectionState("binance", "ETH/USDT"), undefined);
  });

  it("should reject state updates for unregistered books", () => {
    const manager = new MultiCoinOrderBookManager();

    assert.throws(
      () => manager.setConnectionState("binance", "BTC/USDT", "connected"),
      /Order book not registered/,
    );
  });
});
