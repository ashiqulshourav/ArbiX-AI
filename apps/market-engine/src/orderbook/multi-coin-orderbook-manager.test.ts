import { assert, describe, it } from "vitest";

import { MultiCoinOrderBookManager } from "./multi-coin-orderbook-manager.js";
import { OrderBook } from "./order-book.js";

function createValidBook(): OrderBook {
  const book = new OrderBook();

  book.loadSnapshot({
    updateId: 1,
    bids: [{ price: "100", quantity: "2" }],
    asks: [{ price: "101", quantity: "2" }],
  });

  return book;
}

describe("MultiCoinOrderBookManager", () => {
  it("registers and retrieves an order book", () => {
    const manager = new MultiCoinOrderBookManager();
    const book = createValidBook();

    manager.register("binance", "BTC/USDT", book);

    assert.equal(manager.get("binance", "BTC/USDT"), book);
    assert.equal(manager.getCount(), 1);
  });

  it("rejects duplicate registration on the same exchange", () => {
    const manager = new MultiCoinOrderBookManager();

    manager.register("binance", "BTC/USDT", createValidBook());

    assert.throws(
      () => manager.register("binance", "BTC/USDT", createValidBook()),
      /Order book already registered/,
    );
  });

  it("returns all registered books", () => {
    const manager = new MultiCoinOrderBookManager();

    manager.register("binance", "BTC/USDT", createValidBook());
    manager.register("binance", "ETH/USDT", createValidBook());

    assert.equal(manager.getAll().length, 2);
  });

  it("returns only valid books", () => {
    const manager = new MultiCoinOrderBookManager();

    const validBook = createValidBook();
    const invalidBook = createValidBook();

    invalidBook.invalidate();

    manager.register("binance", "BTC/USDT", validBook);
    manager.register("binance", "ETH/USDT", invalidBook);

    const validBooks = manager.getValidBooks("BTC/USDT");

    assert.equal(validBooks.length, 1);
    assert.equal(validBooks[0].exchange, "binance");
    assert.equal(manager.getValidBooks("ETH/USDT").length, 0);
  });

  it("removes an order book", () => {
    const manager = new MultiCoinOrderBookManager();

    manager.register("binance", "BTC/USDT", createValidBook());

    assert.equal(manager.remove("binance", "BTC/USDT"), true);
    assert.equal(manager.getCount(), 0);
    assert.equal(manager.remove("binance", "BTC/USDT"), false);
  });

  it("clears all registered books", () => {
    const manager = new MultiCoinOrderBookManager();

    manager.register("binance", "BTC/USDT", createValidBook());
    manager.register("binance", "ETH/USDT", createValidBook());

    manager.clear();

    assert.equal(manager.getCount(), 0);
    assert.equal(manager.getAll().length, 0);
  });

  it("returns order book status", () => {
    const manager = new MultiCoinOrderBookManager();

    const book = createValidBook();

    manager.register("binance", "BTC/USDT", book);

    const status = manager.getStatus();

    assert.equal(status.length, 1);
    assert.equal(status[0].exchange, "binance");
    assert.equal(status[0].symbol, "BTC/USDT");
    assert.equal(status[0].valid, true);
    assert.equal(typeof status[0].lastUpdatedAt, "number");
    assert.equal(typeof status[0].ageMs, "number");
  });

  it("returns null age for a book without an update timestamp", () => {
    const manager = new MultiCoinOrderBookManager();

    const book = new OrderBook();

    manager.register("binance", "BTC/USDT", book);

    const status = manager.getStatus();

    assert.equal(status[0].valid, false);
    assert.equal(status[0].lastUpdatedAt, 0);
    assert.equal(status[0].ageMs, null);
  });
});
