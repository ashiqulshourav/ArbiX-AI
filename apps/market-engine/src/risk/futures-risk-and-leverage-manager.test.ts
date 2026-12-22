import { expect, it } from "vitest";
import { FuturesRiskAndLeverageManager, type FuturesRiskInput, type FuturesRiskPolicy } from "./futures-risk-and-leverage-manager.js";

const baseTier = { maxLeverage: 1, minBacktestSamples: 20, minOutOfSampleSamples: 10, minPaperSamples: 5,
  maxVolatilityBps: "120", maxSpreadBps: "15", maxFundingCost: "0.07", minSignalScore: "0.65" };
const policy: FuturesRiskPolicy = {
  version: "fixture-v1", grossExposureLimit: "50", correlatedExposureLimit: "30", positionLossLimit: "1",
  drawdownLimit: "2", minimumLiquidationBufferBps: "50", maxMarketAgeMs: 1_000, maxRulesAgeMs: 5_000, maxEvidenceAgeMs: 10_000,
  tiers: { NORMAL: baseTier, MEDIUM: { ...baseTier, maxLeverage: 2, minBacktestSamples: 40, minOutOfSampleSamples: 20, minPaperSamples: 10 },
    HIGH: { ...baseTier, maxLeverage: 4, minBacktestSamples: 80, minOutOfSampleSamples: 40, minPaperSamples: 20 } },
};
const manager = new FuturesRiskAndLeverageManager(policy);
const evidence = { samples: 100, netAfterCosts: "0.3" };
const input: FuturesRiskInput = {
  instrumentId: "binance:usdm:BTCUSDT", strategyId: "fixture-breakout", side: "LONG", quantity: "0.2",
  entryPrice: "100", stopPrice: "98", stressedExitPrice: "97", stopProtectionId: "fixture-protection", roundTripFees: "0.05",
  adverseFundingCost: "0.02", now: 20_000, evidence: { version: "fixture-run", observedAt: 18_000,
    backtest: evidence, outOfSample: evidence, paper: evidence },
  market: { revision: "mark-1", observedAt: 19_990, synchronized: true, regime: "normal",
    volatilityBps: "20", spreadBps: "2", signalScore: "0.9", executableDepth: "60" },
  instrument: { rulesVersion: "rules-1", observedAt: 19_000, maxLeverage: 4, minNotional: "5", maxNotional: "500",
    minQuantity: "0.01", maxQuantity: "10", quantityStep: "0.01",
    scenarios: [
      { leverage: 4, initialMargin: "5", maintenanceMargin: "0.5", liquidationPrice: "80" },
      { leverage: 2, initialMargin: "10", maintenanceMargin: "0.5", liquidationPrice: "60" },
      { leverage: 1, initialMargin: "20", maintenanceMargin: "0.5", liquidationPrice: "10" },
    ],
  },
  portfolio: { revision: "paper-1", observedAt: 19_990, availableMargin: "25", grossExposure: "12", correlatedExposure: "4",
    remainingLossBudget: "2", drawdown: "0.25", hasProcessingCapacity: true },
};

it("defaults to NORMAL and selects the lowest admissible leverage even with HIGH approval", () => {
  expect(manager.evaluate(input)).toMatchObject({ allowed: true, leverage: 1, tier: "NORMAL",
    audit: { requestedTier: "NORMAL", notional: "20", stressedLoss: "0.67", stopProtectionId: "fixture-protection" } });
  const highApproval = { id: "operator-fixture", policyVersion: policy.version, strategyId: input.strategyId,
    instrumentId: input.instrumentId, expiresAt: 20_001 };
  expect(manager.evaluate({ ...input, requestedTier: "HIGH", highApproval })).toMatchObject({ allowed: true, leverage: 1 });
  const marginConstrained = { ...input, requestedTier: "HIGH" as const, portfolio: { ...input.portfolio, availableMargin: "7" } };
  expect(manager.evaluate(marginConstrained).allowed).toBe(false);
  expect(manager.evaluate({ ...marginConstrained, highApproval })).toMatchObject({
    allowed: true, leverage: 4, tier: "HIGH", audit: { highApprovalId: "operator-fixture" },
  });
  expect(manager.evaluate({ ...marginConstrained, highApproval: { ...highApproval, expiresAt: 20_000 } }).allowed).toBe(false);
});

it("permits MEDIUM only with validation and keeps elevated regimes in NORMAL", () => {
  const medium = { ...input, requestedTier: "MEDIUM" as const, portfolio: { ...input.portfolio, availableMargin: "11" } };
  expect(manager.evaluate(medium)).toMatchObject({ allowed: true, tier: "MEDIUM", leverage: 2 });
  expect(manager.evaluate({ ...medium, evidence: { ...input.evidence, paper: { samples: 3, netAfterCosts: "999" } } }).allowed).toBe(false);
  expect(manager.evaluate({ ...medium, market: { ...input.market, regime: "elevated" } }).allowed).toBe(false);
  expect(manager.evaluate({ ...input, market: { ...input.market, observedAt: 1 } })).toMatchObject({ allowed: false, reason: expect.stringContaining("stale") });
  expect(manager.evaluate({ ...input, instrument: { ...input.instrument, observedAt: 1 } }).allowed).toBe(false);
  expect(manager.evaluate({ ...input, portfolio: { ...input.portfolio, observedAt: 1 } }).allowed).toBe(false);
  expect(manager.evaluate({ ...input, evidence: { ...input.evidence, observedAt: 1 } }).allowed).toBe(false);
});

it("rejects absent protection, insufficient liquidation distance, excess exposure, or unavailable processing capacity", () => {
  expect(manager.evaluate({ ...input, stopProtectionId: undefined }).allowed).toBe(false);
  expect(manager.evaluate({ ...input, instrument: { ...input.instrument, scenarios: [
    { leverage: 1, initialMargin: "20", maintenanceMargin: "0.5", liquidationPrice: "97.5" },
  ] } }).allowed).toBe(false);
  expect(manager.evaluate({ ...input, portfolio: { ...input.portfolio, correlatedExposure: "11" } }).allowed).toBe(false);
  expect(manager.evaluate({ ...input, portfolio: { ...input.portfolio, grossExposure: "31" } }).allowed).toBe(false);
  expect(manager.evaluate({ ...input, quantity: "0.201" })).toMatchObject({ allowed: false, reason: expect.stringContaining("Instrument") });
  expect(manager.evaluate({ ...input, portfolio: { ...input.portfolio, hasProcessingCapacity: false } }).allowed).toBe(false);
  expect(() => new FuturesRiskAndLeverageManager({ ...policy, grossExposureLimit: "50.01" })).toThrow(/USD 50/);
});

it("checks short-side protection and charges funding in the stressed loss", () => {
  const short = { ...input, side: "SHORT" as const, stopPrice: "102", stressedExitPrice: "104",
    instrument: { ...input.instrument, scenarios: [{ leverage: 1, initialMargin: "20", maintenanceMargin: "0.5", liquidationPrice: "130" }] } };
  expect(manager.evaluate(short)).toMatchObject({ allowed: true, audit: { stressedLoss: "0.87" } });
  expect(manager.evaluate({ ...short, adverseFundingCost: "0.3" }).allowed).toBe(false);
  expect(manager.evaluate({ ...short, stopPrice: "98" }).allowed).toBe(false);
});
