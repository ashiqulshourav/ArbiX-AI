import { describe, expect, it } from "vitest";
import { OrderBook } from "../../orderbook/order-book.js";
import {
  replayBinanceDepthEvents,
  type BinanceDepthEvent,
} from "./binance-sequence.js";

function createBook(): OrderBook {
  const book = new OrderBook();

  book.loadSnapshot({
    updateId: 100,
    bids: [{ price: "50000", quantity: "1" }],
    asks: [{ price: "50001", quantity: "1" }],
  });

  return book;
}

function createEvent(U: number, u: number): BinanceDepthEvent {
  return {
    e: "depthUpdate",
    E: Date.now(),
    s: "BTCUSDT",
    U,
    u,
    b: [["50000", "2"]],
    a: [],
  };
}

describe("Binance sequence replay", () => {
  it("should apply a valid event after snapshot", () => {
    const book = createBook();

    const result = replayBinanceDepthEvents(book, [createEvent(99, 101)]);

    expect(result).toBe(true);
    expect(book.getUpdateId()).toBe(101);
  });

  it("should ignore events already included in snapshot", () => {
    const book = createBook();

    const result = replayBinanceDepthEvents(book, [createEvent(90, 100)]);

    expect(result).toBe(true);
    expect(book.getUpdateId()).toBe(100);
  });

  it("should reject a sequence gap", () => {
    const book = createBook();

    const result = replayBinanceDepthEvents(book, [createEvent(103, 104)]);

    expect(result).toBe(false);
    expect(book.getUpdateId()).toBe(100);
  });

  it("should process events in sequence order", () => {
    const book = createBook();

    const result = replayBinanceDepthEvents(book, [
      createEvent(102, 103),
      createEvent(99, 101),
    ]);

    expect(result).toBe(true);
    expect(book.getUpdateId()).toBe(103);
  });
});
