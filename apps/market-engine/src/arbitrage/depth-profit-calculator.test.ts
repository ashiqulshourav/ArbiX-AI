import { assert, describe, expect, it } from "vitest";
import { calculatePaperTakerFee, findTakerFeeInfo, getTakerFeeInfo, RECEIVED_SPOT_FEE_MODEL } from "../config/trading-fees.js";

import { calculateDepthProfit } from "./depth-profit-calculator.js";

describe("Depth Profit Calculator", () => {
  it("uses Decimal received-asset fees and conservative precision without repricing depth", () => {
    const buyFeeInfo = getTakerFeeInfo("binance", RECEIVED_SPOT_FEE_MODEL);
    const sellFeeInfo = getTakerFeeInfo("bybit", RECEIVED_SPOT_FEE_MODEL);
    expect(findTakerFeeInfo("okx", RECEIVED_SPOT_FEE_MODEL)).toBeUndefined();
    const inputs = { exchange: "binance", feeInfo: buyFeeInfo, baseAsset: "BTC", quoteAsset: "USDT",
      quantity: "0.00012345", notional: "5.55525", averagePrice: "45000" };
    expect(() => calculatePaperTakerFee(inputs)).toThrow(/Side is required/);
    expect(calculatePaperTakerFee({ ...inputs, side: "buy" })).toEqual({ asset: "BTC", amount: "1.3e-7", quoteValue: "0.00585" });
    expect(calculatePaperTakerFee({ ...inputs, side: "sell" })).toEqual({ asset: "USDT", amount: "0.00555525", quoteValue: "0.00555525" });
    const result = calculateDepthProfit({
      buyAsks: [{ price: "45000", quantity: "0.0001" }, { price: "46000", quantity: "0.0001" }],
      sellBids: [{ price: "47000", quantity: "1" }], quantity: "0.00012345", buyFeeRate: "0.001", sellFeeRate: "0.001",
      buyFeeInfo, sellFeeInfo, buyExchange: "binance", sellExchange: "bybit", baseAsset: "BTC", quoteAsset: "USDT",
    });
    expect(result).toMatchObject({ buyCost: "5.5787", sellRevenue: "5.80215", buyFeeAmount: "1.3e-7", buyFeeAsset: "BTC",
      sellFee: "0.00580215", sellFeeAsset: "USDT", grossProfit: "0.22345" });
    expect(Number(result?.netProfit)).toBeCloseTo(0.21177315, 7);
  });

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
