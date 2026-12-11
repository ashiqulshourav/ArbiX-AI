import { assert, describe, it } from "vitest";

import { calculateDepthProfit } from "./depth-profit-calculator.js";

describe("Depth Profit Calculator", () => {
  const buyAsks = [{ price: "100", quantity: "2" }];

  const sellBids = [{ price: "102", quantity: "2" }];

  it("calculates positive net profit after fees", () => {
    const result = calculateDepthProfit({
      buyAsks,
      sellBids,
      quantity: "1",
      buyFeeRate: "0.001",
      sellFeeRate: "0.001",
    });

    assert.ok(result);
    assert.equal(result.buyCost, "100");
    assert.equal(result.sellRevenue, "102");
    assert.equal(result.grossProfit, "2");
    assert.equal(result.buyFee, "0.1");
    assert.equal(result.sellFee, "0.102");
    assert.equal(result.totalFees, "0.202");
    assert.equal(result.netProfit, "1.798");
    assert.equal(result.profitable, true);
  });

  it("detects negative net profit after fees", () => {
    const result = calculateDepthProfit({
      buyAsks: [{ price: "100", quantity: "1" }],
      sellBids: [{ price: "100.05", quantity: "1" }],
      quantity: "1",
      buyFeeRate: "0.001",
      sellFeeRate: "0.001",
    });

    assert.ok(result);
    assert.equal(result.grossProfit, "0.05");
    assert.equal(result.profitable, false);
    assert.ok(Number(result.netProfit) < 0);
  });

  it("returns null when buy-side depth is insufficient", () => {
    const result = calculateDepthProfit({
      buyAsks: [{ price: "100", quantity: "0.5" }],
      sellBids,
      quantity: "1",
      buyFeeRate: "0.001",
      sellFeeRate: "0.001",
    });

    assert.equal(result, null);
  });

  it("returns null when sell-side depth is insufficient", () => {
    const result = calculateDepthProfit({
      buyAsks,
      sellBids: [{ price: "102", quantity: "0.5" }],
      quantity: "1",
      buyFeeRate: "0.001",
      sellFeeRate: "0.001",
    });

    assert.equal(result, null);
  });

  it("rejects negative fee rates", () => {
    assert.throws(
      () =>
        calculateDepthProfit({
          buyAsks,
          sellBids,
          quantity: "1",
          buyFeeRate: "-0.001",
          sellFeeRate: "0.001",
        }),
      /Invalid trading fee rate/,
    );
  });
});
