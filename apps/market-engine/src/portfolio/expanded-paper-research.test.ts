import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import { expect, it } from "vitest";
import { FuturesPaperLedger, openFuturesPaperDatabase } from "../futures/futures-paper-ledger.js";
import { paperPortfolioLimits, paperRiskPolicy } from "../futures/create-futures-paper-session.js";
import { FuturesRiskAndLeverageManager, type FuturesRiskInput, type GuardedFuturesRiskEvidence } from "../risk/futures-risk-and-leverage-manager.js";
import { continuousResearchProfile } from "../research/continuous-research-profile.js";
import { openSpotPaperDatabase, SpotPaperLedger } from "../spot/spot-paper-ledger.js";

const now = Date.UTC(2026, 11, 31, 13);
const migrationId = "6be50020-7ab0-4166-8d7d-ea0c5d020001";

it("keeps expanded capital in its scoped profile and audits exactly one contribution on each stopped wallet", () => {
  const dir = mkdtempSync(join(tmpdir(), "arbix-expanded-paper-"));
  const scoped = { ARBIX_EXPANDED_GUARDED_PAPER: "1", ARBIX_CONTINUOUS_RESEARCH_DIR: join(dir, "expanded-guarded-research") };
  const profile = continuousResearchProfile(scoped, false)!;
  expect(profile.environment).toMatchObject({ ARBIX_SPOT_PAPER_BUDGET: "100", ARBIX_FUTURES_PAPER_BUDGET: "100" });
  expect(paperPortfolioLimits({}, true)).toEqual({ ceiling: "200", correlated: "200", maxLoss: "2" });
  expect(paperPortfolioLimits({ ARBIX_PAPER_CORRELATED_LIMIT: "50" }, true).correlated).toBe("50");
  expect(() => paperPortfolioLimits({ MAX_SAFETY_CAPITAL_LIMIT: "200" })).toThrow(/USD 50/);
  expect(() => continuousResearchProfile({ ...scoped, ARBIX_CONTINUOUS_RESEARCH_DIR: dir }, false)).toThrow(/exclusive/);
  const spot = openSpotPaperDatabase(join(dir, "spot.sqlite"), "integrated");
  const futures = openFuturesPaperDatabase(join(dir, "futures.sqlite"), true);
  try {
    const cash = new SpotPaperLedger(spot, "20");
    const margin = new FuturesPaperLedger(futures, "20");
    cash.saveControl("latched");
    margin.saveControl("armed");
    expect(() => cash.expandReconciledResearchWallet(now, migrationId)).toThrow(/stopped/);
    expect(() => margin.expandReconciledResearchWallet(now, migrationId)).toThrow(/stopped/);
    cash.saveControl("stopped");
    margin.saveControl("stopped");
    cash.expandReconciledResearchWallet(now, migrationId);
    margin.expandReconciledResearchWallet(now, migrationId);
    expect(() => cash.expandReconciledResearchWallet(now, migrationId)).toThrow();
    expect(() => margin.expandReconciledResearchWallet(now, migrationId)).toThrow();
    const newSpot = new SpotPaperLedger(spot, "100", false, true);
    const newFutures = new FuturesPaperLedger(futures, "100", true);
    expect(newSpot.account()).toMatchObject({ budget: "100", cash: "100", realized: "0", fees: "0", control: "stopped" });
    expect(newFutures.account()).toMatchObject({ budget: "100", wallet: "100", realized: "0", fees: "0", funding: "0", control: "stopped" });
    expect(newSpot.capitalContribution()).toEqual({ at: now, contribution: "80", migrationId });
    expect(newFutures.capitalContribution()).toEqual(newSpot.capitalContribution());
    expect(() => new FuturesPaperLedger(futures, "20")).toThrow(/balance|budget/);
  } finally { futures.close(); spot.close(); rmSync(dir, { recursive: true, force: true }); }
});

function riskInput(side: "LONG" | "SHORT") {
  const long = side === "LONG";
  const amount = (leverage: number) => new Decimal(20).div(leverage).toDecimalPlaces(12, Decimal.ROUND_UP).toFixed();
  const input: Omit<FuturesRiskInput, "evidence"> & { evidence: GuardedFuturesRiskEvidence } = {
    instrumentId: "binance:usdm:SOLUSDT", strategyId: "research:breakout@1", side, requestedTier: "HIGH", now,
    quantity: "0.2", entryPrice: "100", stopPrice: long ? "99" : "101", stressedExitPrice: long ? "98.8" : "101.2",
    roundTripFees: "0.01", adverseFundingCost: "0.01", stopProtectionId: "fixture-1",
    evidence: { kind: "guarded-paper-research", version: "guarded-paper-research-v1", confirmedAt: now - 10, observedAt: now, expiresAt: now + 1000 },
    market: { revision: "book-1", observedAt: now, synchronized: true, regime: "normal", volatilityBps: "15", spreadBps: "2",
      signalScore: "1", executableDepth: "20", derivatives: { observedAt: now, openInterestNotional: "2000000", basisBps: "2" } },
    instrument: { rulesVersion: "reviewed-rules", observedAt: now, maxLeverage: 5, minNotional: "5", maxNotional: "50", quantityStep: "0.01",
      minQuantity: "0.01", maxQuantity: "1", scenarios: [1, 2, 3, 4, 5].map((leverage) => ({ leverage, initialMargin: amount(leverage),
        maintenanceMargin: "0.1", liquidationPrice: long && leverage === 1 ? null : new Decimal(100).plus((long ? -100 : 100) / leverage).toFixed() })) },
    portfolio: { revision: "portfolio-1", observedAt: now, availableMargin: "25", grossExposure: "0", correlatedExposure: "0",
      remainingLossBudget: "1", drawdown: "0", hasProcessingCapacity: true },
    highApproval: { id: "approved-paper-fixture", policyVersion: "expanded-paper-risk-v1", instrumentId: "binance:usdm:SOLUSDT",
      strategyId: "research:breakout@1", expiresAt: now + 2000 },
  };
  const measured = { samples: 300, netAfterCosts: "1" };
  return { ...input, leverageReview: { id: "independent-review-fixture", expiresAt: now + 2000, maximumLeverage: 5 as const,
    minimumOpenInterestNotional: "1000000", takerFee: "0.0005", evidence: { version: "reviewed-fixture", observedAt: now,
      backtest: measured, outOfSample: measured, paper: measured } } };
}

it.each(["LONG", "SHORT"] as const)("chooses the lowest eligible expanded-paper %s leverage without relaxing stressed loss", (side) => {
  const manager = new FuturesRiskAndLeverageManager(paperRiskPolicy("200", "2", "50", true), true);
  const input = riskInput(side);
  const withMargin = (availableMargin: string) => ({ ...input, portfolio: { ...input.portfolio, availableMargin } });
  for (const [margin, leverage] of [["25", 1], ["12", 2], ["8", 3], ["5.5", 5]] as const) {
    expect(manager.evaluate(withMargin(margin))).toMatchObject({ allowed: true, leverage,
      audit: { notional: "20", stressedLoss: "0.26" } });
  }
  expect(manager.evaluate(withMargin("3"))).toMatchObject({ allowed: false });
  expect(manager.evaluate({ ...withMargin("5.5"), highApproval: undefined })).toMatchObject({ allowed: false });
  expect(manager.evaluate({ ...withMargin("12"), leverageReview: undefined })).toMatchObject({ allowed: false });
  expect(manager.evaluate({ ...withMargin("8"), market: { ...input.market, regime: "elevated" } })).toMatchObject({ allowed: false });
  expect(manager.evaluate({ ...input, market: { ...input.market, derivatives: { ...input.market.derivatives!, observedAt: now - 60_001 } } }))
    .toMatchObject({ allowed: false, reason: expect.stringContaining("open interest") });
  expect(manager.evaluate({ ...withMargin("5.5"), stressedExitPrice: side === "LONG" ? "97" : "103" })).toMatchObject({ allowed: false });
});
