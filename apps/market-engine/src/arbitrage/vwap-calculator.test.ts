import { assert, describe, it } from "vitest";

import { calculateBuyVwap, calculateSellVwap } from "./vwap-calculator.js";

describe("VWAP Calculator", () => {
  const levels = [
    { price: "100", quantity: "0.5" },
    { price: "101", quantity: "1" },
    { price: "102", quantity: "2" },
  ];

  it("calculates buy VWAP across multiple ask levels", () => {
    const result = calculateBuyVwap(levels, "1");

    assert.equal(result.filledQuantity, "1");
    assert.equal(result.totalCost, "100.5");
    assert.equal(result.averagePrice, "100.5");
    assert.equal(result.fullyFilled, true);
  });

  it("calculates sell VWAP across multiple bid levels", () => {
    const result = calculateSellVwap(levels, "1");

    assert.equal(result.filledQuantity, "1");
    assert.equal(result.totalCost, "100.5");
    assert.equal(result.averagePrice, "100.5");
    assert.equal(result.fullyFilled, true);
  });

  it("detects insufficient order book depth", () => {
    const result = calculateBuyVwap(levels, "5");

    assert.equal(result.filledQuantity, "3.5");
    assert.equal(result.remainingQuantity, "1.5");
    assert.equal(result.fullyFilled, false);
  });

  it("rejects zero quantity", () => {
    assert.throws(
      () => calculateBuyVwap(levels, "0"),
      /Quantity must be greater than zero/,
    );
  });

  it("rejects negative quantity", () => {
    assert.throws(
      () => calculateBuyVwap(levels, "-1"),
      /Quantity must be greater than zero/,
    );
  });
});
