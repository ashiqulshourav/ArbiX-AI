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

  it("allows the same symbol on different exchanges", () => {
    const manager = new MultiCoinOrderBookManager();

    const binanceBook = createValidBook();
    const bybitBook = createValidBook();
    const okxBook = createValidBook();

    manager.register("binance", "BTC/USDT", binanceBook);
    manager.register("bybit", "BTC/USDT", bybitBook);
    manager.register("okx", "BTC/USDT", okxBook);

    assert.equal(manager.getCount(), 3);
    assert.equal(manager.get("binance", "BTC/USDT"), binanceBook);
    assert.equal(manager.get("bybit", "BTC/USDT"), bybitBook);
    assert.equal(manager.get("okx", "BTC/USDT"), okxBook);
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
    manager.register("okx", "ETH/USDT", createValidBook());

    assert.equal(manager.getAll().length, 2);
  });

  it("returns books filtered by symbol", () => {
    const manager = new MultiCoinOrderBookManager();

    manager.register("binance", "BTC/USDT", createValidBook());
    manager.register("okx", "BTC/USDT", createValidBook());
    manager.register("bybit", "ETH/USDT", createValidBook());

    const books = manager.getBySymbol("BTC/USDT");

    assert.equal(books.length, 2);
    assert.equal(
      books.every((item) => item.symbol === "BTC/USDT"),
      true,
    );
  });

  it("returns only valid books", () => {
    const manager = new MultiCoinOrderBookManager();

    const validBook = createValidBook();
    const invalidBook = createValidBook();

    invalidBook.invalidate();

    manager.register("binance", "BTC/USDT", validBook);
    manager.register("okx", "BTC/USDT", invalidBook);

    const validBooks = manager.getValidBooks("BTC/USDT");

    assert.equal(validBooks.length, 1);
    assert.equal(validBooks[0].exchange, "binance");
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
    manager.register("okx", "ETH/USDT", createValidBook());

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
