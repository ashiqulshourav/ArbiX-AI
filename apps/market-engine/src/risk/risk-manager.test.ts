import { describe, expect, it } from "vitest";
import type { ArbitrageOpportunity } from "../arbitrage/arbitrage-scanner.js";
import type { RiskManagerConfig } from "./risk-manager.js";
import { RiskManager } from "./risk-manager.js";

const DAY = Date.UTC(2026, 11, 10);

const config = {
  maxTradeExposure: "500",
  maxDailyLoss: "100",
  minNetProfit: "1",
  maxConsecutiveFailedTrades: 3,
};

function createOpportunity(
  buyCost = "100",
  netProfit = "5",
): ArbitrageOpportunity {
  return {
    symbol: "BTC/USDT",
    buyExchange: "binance",
    sellExchange: "bybit",
    quantity: "1",
    buyBookAgeMs: 100,
    sellBookAgeMs: 100,
    feeVerification: "estimated",
    result: {
      quantity: "1",
      buyCost,
      sellRevenue: "105",
      buyFee: "0.1",
      sellFee: "0.105",
      totalFees: "0.205",
      grossProfit: "5",
      netProfit,
      netRoi: "5",
      buyAveragePrice: "100",
      sellAveragePrice: "105",
      fullyFilled: true,
      profitable: true,
    },
    detectedAt: DAY,
    executionReady: false,
  } as ArbitrageOpportunity;
}

function createRiskManager(
  overrides: Partial<RiskManagerConfig> = {},
): RiskManager {
  return new RiskManager({
    ...config,
    ...overrides,
  });
}

describe("RiskManager", () => {
  it("allows an opportunity within all risk limits", () => {
    const manager = new RiskManager(config);

    const result = manager.evaluate(createOpportunity(), DAY);

    expect(result.allowed).toBe(true);
    expect(result.reasons).toHaveLength(0);
  });

  it("rejects trade exposure above the configured maximum", () => {
    const manager = new RiskManager(config);

    const result = manager.evaluate(createOpportunity("501"), DAY);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("Maximum trade exposure exceeded.");
  });

  it("includes buy fee when checking maximum trade exposure", () => {
    const manager = new RiskManager(config);

    // Buy cost = 500, buy fee = 0.1, total exposure = 500.1
    const result = manager.evaluate(createOpportunity("500"), DAY);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("Maximum trade exposure exceeded.");
  });

  it("rejects net profit below the minimum threshold", () => {
    const manager = new RiskManager(config);

    const result = manager.evaluate(createOpportunity("100", "0.5"), DAY);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("Minimum net profit requirement not met.");
  });

  it("Phase 1 risk checks leave daily counters and cooldown intact across future reads", () => {
    const manager = createRiskManager({ maxDailyTrades: 1, maxConsecutiveFailedTrades: 1, cooldownMs: 500 });
    const start = DAY + 86_400_000 - 1_000;
    manager.recordExecution(true, "5", start);
    manager.recordExecution(false, undefined, start);
    expect(manager.check(createOpportunity(), start + 1_000)).toMatchObject({ allowed: true });
    const earlier = manager.check(createOpportunity(), start + 1);
    expect(earlier).toMatchObject({ allowed: false, reasons: expect.arrayContaining([
      "Maximum daily trade limit reached.", expect.stringMatching(/cooldown active/),
    ]) });
  });

  it("rejects unprofitable opportunities", () => {
    const manager = new RiskManager(config);

    const opportunity = {
      ...createOpportunity(),
      result: {
        ...createOpportunity().result,
        netProfit: "-2",
        profitable: false,
      },
    } as ArbitrageOpportunity;

    const result = manager.evaluate(opportunity, DAY);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("Opportunity is not profitable.");
  });

  it("pauses after reaching the maximum consecutive failed trades", () => {
    const manager = new RiskManager(config);

    manager.recordExecution(false, undefined, DAY);
    manager.recordExecution(false, undefined, DAY);
    manager.recordExecution(false, undefined, DAY);

    const result = manager.evaluate(createOpportunity(), DAY);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toHaveLength(1);
    expect(result.reasons[0]).toContain("Trade cooldown active.");

    expect(manager.getStatus(DAY).paused).toBe(true);
  });

  it("resets consecutive failures after a successful execution", () => {
    const manager = new RiskManager(config);

    manager.recordExecution(false, undefined, DAY);
    manager.recordExecution(false, undefined, DAY);
    manager.recordExecution(true, "5", DAY);

    expect(manager.getStatus(DAY).consecutiveFailedTrades).toBe(0);
    expect(manager.getStatus(DAY).paused).toBe(false);
  });

  it("tracks daily net profit and loss", () => {
    const manager = new RiskManager(config);

    manager.recordExecution(true, "25", DAY);
    manager.recordExecution(true, "-10", DAY);

    expect(manager.getStatus(DAY).dailyNetProfit).toBe("15");
  });

  it("pauses when maximum daily loss is reached", () => {
    const manager = new RiskManager(config);

    manager.recordExecution(true, "-100", DAY);

    const result = manager.evaluate(createOpportunity(), DAY);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("Maximum daily loss limit reached.");

    expect(manager.getStatus(DAY).paused).toBe(true);
  });

  it("resets daily state on the next UTC day", () => {
    const manager = new RiskManager(config);

    manager.recordExecution(false, undefined, DAY);
    manager.recordExecution(true, "-100", DAY);

    const nextDay = DAY + 24 * 60 * 60 * 1000;

    const status = manager.getStatus(nextDay);

    expect(status.dailyNetProfit).toBe("0");
    expect(status.consecutiveFailedTrades).toBe(0);
    expect(status.paused).toBe(false);
  });

  it("rejects invalid configuration", () => {
    expect(
      () =>
        new RiskManager({
          ...config,
          maxTradeExposure: "-1",
        }),
    ).toThrow("maxTradeExposure must be greater than zero.");

    expect(
      () =>
        new RiskManager({
          ...config,
          maxConsecutiveFailedTrades: 0,
        }),
    ).toThrow("Invalid maxConsecutiveFailedTrades");
  });

  it("rejects invalid opportunity values", () => {
    const manager = new RiskManager(config);

    const opportunity = {
      ...createOpportunity(),
      result: {
        ...createOpportunity().result,
        buyCost: "NaN",
      },
    } as ArbitrageOpportunity;

    const result = manager.evaluate(opportunity, DAY);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("Invalid opportunity risk values.");
  });

  it("allows trading again after cooldown expires", () => {
    const manager = createRiskManager({
      maxConsecutiveFailedTrades: 2,
      cooldownMs: 1_000,
    });

    const start = Date.UTC(2026, 11, 10, 10, 0, 0);

    manager.recordExecution(false, undefined, start);
    manager.recordExecution(false, undefined, start + 100);

    expect(manager.getStatus(start + 200).paused).toBe(true);

    expect(manager.getStatus(start + 1_099).paused).toBe(true);

    expect(manager.getStatus(start + 1_100)).toMatchObject({
      paused: false,
      consecutiveFailedTrades: 0,
    });
  });

  it("keeps daily loss protection active after cooldown expires", () => {
    const manager = createRiskManager({
      maxConsecutiveFailedTrades: 1,
      cooldownMs: 1_000,
    });

    const start = Date.UTC(2026, 11, 10, 10, 0, 0);

    manager.recordExecution(true, "-100", start);
    manager.recordExecution(false, undefined, start + 100);

    const status = manager.getStatus(start + 2_000);

    expect(status.paused).toBe(true);
    expect(status.consecutiveFailedTrades).toBe(0);
    expect(status.dailyNetProfit).toBe("-100");
  });

  it("resets cooldown after a successful execution", () => {
    const manager = createRiskManager({
      maxConsecutiveFailedTrades: 2,
      cooldownMs: 60_000,
    });

    const start = Date.UTC(2026, 11, 10, 10, 0, 0);

    manager.recordExecution(false, undefined, start);
    manager.recordExecution(false, undefined, start + 100);

    expect(manager.getStatus(start + 200).paused).toBe(true);

    manager.recordExecution(true, "5", start + 300);

    expect(manager.getStatus(start + 400)).toMatchObject({
      paused: false,
      consecutiveFailedTrades: 0,
      dailyNetProfit: "5",
    });
  });
  it("keeps cooldown active across UTC midnight", () => {
    const manager = createRiskManager({
      maxConsecutiveFailedTrades: 1,
      cooldownMs: 2_000,
    });

    const start = Date.UTC(2026, 11, 10, 23, 59, 59_000);

    manager.recordExecution(false, undefined, start);

    const afterMidnight = start + 1_000;

    expect(manager.getStatus(afterMidnight)).toMatchObject({
      paused: true,
      consecutiveFailedTrades: 1,
    });

    expect(manager.getStatus(start + 2_000)).toMatchObject({
      paused: false,
      consecutiveFailedTrades: 0,
    });
  });
  it("exposes cooldown status and remaining time", () => {
    const manager = createRiskManager({
      maxConsecutiveFailedTrades: 1,
      cooldownMs: 2_000,
    });

    const start = Date.UTC(2026, 11, 10, 12, 0, 0);

    manager.recordExecution(false, undefined, start);

    const status = manager.getStatus(start + 500);

    expect(status).toMatchObject({
      paused: true,
      coolingDown: true,
      consecutiveFailedTrades: 1,
      cooldownUntil: start + 2_000,
      remainingCooldownMs: 1_500,
    });
  });
  it("uses a 60-second default cooldown", () => {
    const manager = createRiskManager({
      maxConsecutiveFailedTrades: 1,
    });

    const start = Date.UTC(2026, 11, 10, 12, 0, 0);

    manager.recordExecution(false, undefined, start);

    expect(manager.getStatus(start + 59_999)).toMatchObject({
      paused: true,
      coolingDown: true,
      remainingCooldownMs: 1,
    });

    expect(manager.getStatus(start + 60_000)).toMatchObject({
      paused: false,
      coolingDown: false,
      remainingCooldownMs: 0,
    });
  });
  it("increments daily trade count only after successful executions", () => {
    const manager = createRiskManager({
      maxDailyTrades: 3,
    });

    manager.recordExecution(true, "5", DAY);
    manager.recordExecution(false, undefined, DAY);
    manager.recordExecution(true, "3", DAY);

    expect(manager.getStatus(DAY)).toMatchObject({
      dailyTradeCount: 2,
      maxDailyTrades: 3,
    });
  });

  it("rejects new trades after reaching the daily trade limit", () => {
    const manager = createRiskManager({
      maxDailyTrades: 2,
    });

    manager.recordExecution(true, "5", DAY);
    manager.recordExecution(true, "5", DAY);

    const result = manager.evaluate(createOpportunity(), DAY);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("Maximum daily trade limit reached.");

    expect(manager.getStatus(DAY).dailyTradeCount).toBe(2);
  });

  it("does not increment daily trade count after failed execution", () => {
    const manager = createRiskManager({
      maxDailyTrades: 1,
    });

    manager.recordExecution(false, undefined, DAY);

    expect(manager.getStatus(DAY)).toMatchObject({
      dailyTradeCount: 0,
      maxDailyTrades: 1,
    });

    expect(manager.evaluate(createOpportunity(), DAY).allowed).toBe(true);
  });

  it("resets daily trade count at UTC midnight", () => {
    const manager = createRiskManager({
      maxDailyTrades: 2,
    });

    manager.recordExecution(true, "5", DAY);
    manager.recordExecution(true, "5", DAY);

    const nextDay = DAY + 24 * 60 * 60 * 1000;

    expect(manager.getStatus(nextDay)).toMatchObject({
      dailyTradeCount: 0,
      maxDailyTrades: 2,
      dailyNetProfit: "0",
    });

    expect(manager.evaluate(createOpportunity(), nextDay).allowed).toBe(true);
  });

  it("rejects invalid maxDailyTrades configuration", () => {
    const invalidValues = [0, -1, 1.5, NaN];

    for (const value of invalidValues) {
      expect(() =>
        createRiskManager({
          maxDailyTrades: value,
        }),
      ).toThrow("Invalid maxDailyTrades");
    }
  });

  it("allows unlimited daily trades when maxDailyTrades is not configured", () => {
    const manager = new RiskManager(config);

    for (let i = 0; i < 10; i += 1) {
      manager.recordExecution(true, "5", DAY);
    }

    expect(manager.getStatus(DAY)).toMatchObject({
      dailyTradeCount: 10,
      maxDailyTrades: null,
    });

    expect(manager.evaluate(createOpportunity(), DAY).allowed).toBe(true);
  });
});
