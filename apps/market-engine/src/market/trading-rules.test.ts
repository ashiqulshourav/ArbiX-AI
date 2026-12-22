import { describe, expect, it } from "vitest";
import type { SpotMarket } from "./market-discovery.js";
import { validateMarketOrderRules, validateTradingRules } from "./trading-rules.js";

const market: SpotMarket = {
  exchange: "binance",
  symbol: "BTC/USDT",
  exchangeSymbol: "BTCUSDT",
  baseAsset: "BTC",
  quoteAsset: "USDT",
  priceTickSize: "0.01",
  quantityStepSize: "0.00001",
  minQuantity: "0.0001",
  minNotional: "5",
};

describe("Trading Rules Validator", () => {
  it("passes when all trading rules are satisfied", () => {
    const result = validateTradingRules(market, "50000.00", "0.00100");

    expect(result.valid).toBe(true);
    expect(result.complete).toBe(true);
    expect(result.notional).toBe("50");
    expect(result.errors).toHaveLength(0);
    expect(result.checks.every((check) => check.status === "passed")).toBe(
      true,
    );
  });

  it("fails when price does not match tick size", () => {
    const result = validateTradingRules(market, "50000.005", "0.00100");

    expect(result.valid).toBe(false);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        rule: "priceTickSize",
        status: "failed",
      }),
    );
  });

  it("fails when quantity does not match step size", () => {
    const result = validateTradingRules(market, "50000.00", "0.001001");

    expect(result.valid).toBe(false);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        rule: "quantityStepSize",
        status: "failed",
      }),
    );
  });

  it("fails when quantity is below minimum quantity", () => {
    const result = validateTradingRules(market, "50000.00", "0.00005");

    expect(result.valid).toBe(false);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        rule: "minQuantity",
        status: "failed",
      }),
    );
  });

  it("fails when order value is below minimum notional", () => {
    const result = validateTradingRules(market, "1000.00", "0.00100");

    expect(result.valid).toBe(false);
    expect(result.notional).toBe("1");
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        rule: "minNotional",
        status: "failed",
      }),
    );
  });

  it("marks missing trading metadata as unavailable", () => {
    const marketWithoutRules: SpotMarket = {
      exchange: "binance",
      symbol: "BTC/USDT",
      exchangeSymbol: "BTCUSDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
    };

    const result = validateTradingRules(marketWithoutRules, "50000", "0.001");

    expect(result.valid).toBe(true);
    expect(result.complete).toBe(false);
    expect(result.checks.filter(({ status }) => status === "unavailable").map(({ rule }) => rule)).toEqual([
      "priceTickSize",
      "quantityStepSize",
      "minQuantity",
      "minNotional",
    ]);
  });

  it("rejects zero price", () => {
    const result = validateTradingRules(market, "0", "0.001");

    expect(result.valid).toBe(false);
    expect(result.complete).toBe(false);
    expect(result.notional).toBeNull();
  });

  it("rejects negative quantity", () => {
    const result = validateTradingRules(market, "50000", "-0.001");

    expect(result.valid).toBe(false);
    expect(result.notional).toBeNull();
  });

  it("rejects invalid numeric input", () => {
    const result = validateTradingRules(market, "invalid", "0.001");

    expect(result.valid).toBe(false);
    expect(result.notional).toBeNull();
  });

  it("requires complete price, quantity, and quote-notional rules for market orders", () => {
    const result = validateMarketOrderRules(market, "0.001", "50", ["50000.005"]);

    expect(result.valid).toBe(false);
    expect(result.complete).toBe(false);
    expect(result.checks).toContainEqual(expect.objectContaining({
      rule: "priceTickSize",
      status: "failed",
    }));
  });

  it("enforces configured maximum quantity and notional limits", () => {
    const boundedMarket = {
      ...market,
      maxQuantity: "0.001",
      maxNotional: "49",
    };

    const result = validateMarketOrderRules(boundedMarket, "0.002", "50", ["50000.00"]);

    expect(result.valid).toBe(false);
    expect(result.checks).toContainEqual(expect.objectContaining({
      rule: "maxQuantity",
      status: "failed",
    }));
    expect(result.checks).toContainEqual(expect.objectContaining({
      rule: "maxNotional",
      status: "failed",
    }));
  });
});
