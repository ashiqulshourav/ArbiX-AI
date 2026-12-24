import { expect, it } from "vitest";
import { binanceCatalogueFixture } from "./binance-catalogue-fixture.js";
import { applyCapitalPolicy, futuresCapitalScreen } from "./futures-capital-screen.js";

const now = Date.UTC(2026, 11, 24);
const instrument = binanceCatalogueFixture.find("binance:usdm:SOLUSDT", now)!;
const contract = { ...instrument, symbol: "BTCUSDT", reasons: [], rules: { ...instrument.rules, priceTick: "0.1", quantityStep: "0.001",
  minQuantity: "0.001", maxQuantity: "1000", marketQuantityStep: "0.001", marketMinQuantity: "0.001",
  marketMaxQuantity: "120", marketMinNotional: "50" } };
const evidence = { observedAt: now, bookAt: now, markAt: now, tickerAt: now, nextFundingAt: now + 30_000,
  bid: "46836.4", ask: "46836.5", bidQty: "1", askQty: "1", mark: "46837.855", funding: "0.0001",
  quoteVolume: "30000000", high: "47000", low: "46500" };

it("rejects BTC minimum legal size under both the gross and fixed 1× cash limits", () => {
  const screen = futuresCapitalScreen(contract, evidence, now, now);
  expect(screen).toMatchObject({ state: "rejected", quantity: "0.002", notional: "93.67571", initialMargin: "93.67571",
    reasonCodes: expect.arrayContaining(["gross-cap-exceeded", "margin-budget-exceeded"]) });
});

it("requires executable liquidity, funding and Settings permission for a capital-compatible screen", () => {
  const instrument = { ...contract, rules: { ...contract.rules, marketMinNotional: "5" } };
  const facts = { ...evidence, bid: "99.9", ask: "100.1", low: "95", high: "103", mark: "100" };
  const screen = futuresCapitalScreen(instrument, facts, now, now);
  expect(screen).toMatchObject({ state: "compatible", quantity: "0.051", notional: "5.1051", initialMargin: "5.1051" });
  expect(Number(screen.requiredCash)).toBeGreaterThan(Number(screen.initialMargin));
  expect(applyCapitalPolicy(screen, false)).toMatchObject({ state: "rejected", reasonCodes: ["operator-policy-blocked"] });
  expect(futuresCapitalScreen(instrument, { ...facts, askQty: "0.01", nextFundingAt: now - 1 }, now, now).reasonCodes)
    .toEqual(expect.arrayContaining(["depth-insufficient", "funding-unavailable"]));
  expect(futuresCapitalScreen(instrument, facts, now, now + 300_000)).toMatchObject({ state: "unavailable", reasonCodes: ["stale-screen"] });
});
