import { Decimal } from "decimal.js";
import { assert, describe, expect, it, vi } from "vitest";

import { OrderBook, type OrderBookSnapshot } from "./order-book.js";

describe("OrderBook", () => {
  it("reuses ordered depth, updates the best lot and invalidates over-limit incremental depth", () => {
    const book = new OrderBook(undefined, 2);
    book.loadSnapshot({ updateId: 1, bids: [{ price: "99", quantity: "1" }, { price: "100", quantity: "1" }],
      asks: [{ price: "101", quantity: "1" }] });
    expect(book.getBids(2).map((row) => row.price)).toEqual(["100", "99"]);
    book.applyUpdate([{ price: "100", quantity: "0" }, { price: "98", quantity: "2" }], [], 2);
    expect(book.getBestBid()).toEqual({ price: "99", quantity: "1" });
    expect(book.getBids(2).map((row) => row.price)).toEqual(["99", "98"]);
    const update = vi.fn();
    book.onUpdate(update);
    expect(() => book.applyUpdate([{ price: "100", quantity: "1" }], [], 3)).toThrow(/retained depth/);
    expect(book.getSnapshot()).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it("loads an initial snapshot", () => {
    const book = new OrderBook();

    const snapshot: OrderBookSnapshot = {
      updateId: 100,
      bids: [
        { price: "100", quantity: "2" },
        { price: "99", quantity: "3" },
      ],
      asks: [
        { price: "101", quantity: "4" },
        { price: "102", quantity: "5" },
      ],
    };

    book.loadSnapshot(snapshot);

    assert.equal(book.isValid(), true);
    assert.equal(book.getUpdateId(), 100);
    assert.equal(book.getBestBid()?.price, "100");
    assert.equal(book.getBestAsk()?.price, "101");
  });

  it("sorts bids in descending price order", () => {
    const book = new OrderBook();

    book.loadSnapshot({
      updateId: 1,
      bids: [
        { price: "99", quantity: "1" },
        { price: "101", quantity: "1" },
        { price: "100", quantity: "1" },
      ],
      asks: [],
    });

    assert.deepEqual(
      book.getBids(3).map((level) => level.price),
      ["101", "100", "99"],
    );
  });

  it("sorts asks in ascending price order", () => {
    const book = new OrderBook();

    book.loadSnapshot({
      updateId: 1,
      bids: [],
      asks: [
        { price: "102", quantity: "1" },
        { price: "100", quantity: "1" },
        { price: "101", quantity: "1" },
      ],
    });

    assert.deepEqual(
      book.getAsks(3).map((level) => level.price),
      ["100", "101", "102"],
    );
  });

  it("updates existing price levels", () => {
    const book = new OrderBook();

    book.loadSnapshot({
      updateId: 1,
      bids: [{ price: "100", quantity: "2" }],
      asks: [],
    });

    book.applyUpdate([{ price: "100", quantity: "5" }], [], 2);

    assert.equal(book.getBestBid()?.quantity, "5");
    assert.equal(book.getUpdateId(), 2);
  });

  it("deletes price levels when quantity becomes zero", () => {
    const book = new OrderBook();

    book.loadSnapshot({
      updateId: 1,
      bids: [{ price: "100", quantity: "2" }],
      asks: [],
    });

    book.applyUpdate([{ price: "100", quantity: "0" }], [], 2);

    assert.equal(book.getBestBid(), undefined);
  });

  it("invalidates the order book", () => {
    const book = new OrderBook();

    book.loadSnapshot({
      updateId: 1,
      bids: [],
      asks: [],
    });

    book.invalidate();

    assert.equal(book.isValid(), false);
    assert.equal(book.getSnapshot(), null);
  });

  it("rejects updates when the book is invalid", () => {
    const book = new OrderBook();

    assert.throws(
      () => book.applyUpdate([{ price: "100", quantity: "1" }], [], 1),
      /Cannot update an invalid order book/,
    );
  });
});

it("rejects zero or negative prices", () => {
  const book = new OrderBook();

  assert.throws(
    () =>
      book.loadSnapshot({
        updateId: 1,
        bids: [{ price: "0", quantity: "1" }],
        asks: [],
      }),
    /Invalid order book price or quantity/,
  );

  assert.throws(
    () =>
      book.loadSnapshot({
        updateId: 1,
        bids: [{ price: "-100", quantity: "1" }],
        asks: [],
      }),
    /Invalid order book price or quantity/,
  );
});

it("rejects negative quantities", () => {
  const book = new OrderBook();

  assert.throws(
    () =>
      book.loadSnapshot({
        updateId: 1,
        bids: [{ price: "100", quantity: "-1" }],
        asks: [],
      }),
    /Invalid order book price or quantity/,
  );
});

it("ignores zero quantity levels in snapshots", () => {
  const book = new OrderBook();

  book.loadSnapshot({
    updateId: 1,
    bids: [{ price: "100", quantity: "0" }],
    asks: [],
  });

  assert.equal(book.getBestBid(), undefined);
});

it("preserves the existing book after an invalid update", () => {
  const book = new OrderBook();

  book.loadSnapshot({
    updateId: 1,
    bids: [{ price: "100", quantity: "2" }],
    asks: [{ price: "101", quantity: "3" }],
  }, 1000);

  assert.throws(() =>
    book.applyUpdate(
      [{ price: "100", quantity: "0" }, { price: "99", quantity: "6" }],
      [{ price: "101", quantity: "4" }, { price: "102", quantity: "-5" }],
      2,
      2000,
    ),
  );

  assert.deepEqual(book.getSnapshot(), {
    updateId: 1,
    bids: [{ price: "100", quantity: "2" }],
    asks: [{ price: "101", quantity: "3" }],
  });
  assert.equal(book.getLastUpdatedAt(), 1000);
  assert.equal(book.isValid(), true);
});

it("keeps exact price ordering, depth limits and detached reads after updates", () => {
  const book = new OrderBook(2);
  const lower = "100.000000000000000001";
  const middle = "100.000000000000000002";
  const higher = "100.000000000000000003";
  book.loadSnapshot({
    updateId: 1,
    bids: [{ price: lower, quantity: "1" }, { price: middle, quantity: "2" }],
    asks: [],
  });

  book.applyUpdate([
    { price: middle, quantity: "0" },
    { price: higher, quantity: "1" },
    { price: middle, quantity: "3" },
  ], [], 2);
  const bids = book.getBids();
  assert.deepEqual(bids, [{ price: higher, quantity: "1" }, { price: middle, quantity: "3" }]);
  bids[0]!.quantity = "999";
  assert.equal(book.getBestBid()?.quantity, "1");
});

it("matches Decimal ordering without cloning sort operands", () => {
  const prices = [
    "1.23000000000000000001", "1e44", "0.00001", "0x1a.2", "1.23",
    "1.230e0", "1e-44", "0.12300000000000000001", "0.123", "9999999.0000001",
    "10000000", "0.99999999999999999999", "1", "9e44", "12345678901234567890.12345678901234567",
  ];
  const levels = prices.map((price, index) => ({ price, quantity: String(index + 1) }));
  const ascending = [...levels].sort((a, b) => new Decimal(a.price).comparedTo(b.price));
  const descending = [...levels].sort((a, b) => new Decimal(b.price).comparedTo(a.price));
  const book = new OrderBook();
  book.loadSnapshot({ updateId: 1, asks: levels, bids: levels });

  const compare = vi.spyOn(Decimal.prototype, "comparedTo");
  try {
    assert.deepEqual(book.getAsks(100), ascending);
    assert.deepEqual(book.getBids(100), descending);
    expect(compare).not.toHaveBeenCalled();
  } finally {
    compare.mockRestore();
  }
});

it("rejects invalid update IDs", () => {
  const book = new OrderBook();

  assert.throws(
    () =>
      book.loadSnapshot({
        updateId: -1,
        bids: [],
        asks: [],
      }),
    /Invalid order book update ID/,
  );
});
