import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { buildApiApp } from "../api/app.js";
import { binanceCatalogueFixture } from "../market/binance-catalogue-fixture.js";
import { BinanceMarketIntelligence } from "../market/binance-market-intelligence.js";
import { bookedMetrics, buildValidation, loadValidation } from "./validation-progress.js";
import { readApprovalProjection, ResearchWorkspace } from "./research-workspace.js";
import { researchStrategies } from "./strategies.js";

const instrumentId = "binance:spot:ETHUSDT";
const metric = (trades: number, netPnl: string, unresolved = false) => ({ trades, netPnl, unresolved, drawdown: "0.10" });
const historical = (day: string, fingerprint: string, net: string) => ({
  version: 1, instrumentId, interval: "1m", evidenceClass: "historical-depth-replay",
  from: `${day}T00:00:00.000Z`, through: `${day}T02:59:59.999Z`, datasetFingerprint: fingerprint.repeat(64),
  results: researchStrategies.map(({ id, version }) => ({ strategy: id, version, heldOut: id === "smc" ? metric(5, net) : metric(0, "0") })),
});

it("preserves exact closed net after a fresh entry when rounded fill deltas differ", () => {
  const settled = metric(1, "0.406077034513");
  const unresolved = metric(1, "0.386077034513", true);
  const fills = [
    { action: "BUY", realizedDelta: "-0.02", remaining: "1" },
    { action: "SELL", realizedDelta: "0.426077034514", remaining: "0" },
    { action: "BUY", realizedDelta: "-0.02", remaining: "1" },
  ];
  expect(bookedMetrics(unresolved, fills).net.toFixed()).toBe("0.406077034514");
  const closedNet = bookedMetrics(settled, fills.slice(0, 2)).net.toFixed();
  expect(bookedMetrics(unresolved, fills, closedNet).net.toFixed()).toBe("0.406077034513");
  expect(() => bookedMetrics(unresolved, fills, "0.43")).toThrow(/does not reconcile/);
});

it("aggregates nonoverlapping v1 reports, excludes open costs from closed expectancy, and keeps review separate", async () => {
  const folder = await mkdtemp(join(tmpdir(), "arbix-validation-test-"));
  const save = (name: string, data: unknown) => writeFile(join(folder, name), JSON.stringify(data));
  const clock = () => Date.UTC(2026, 11, 23);
  try {
    await save("validation-plan.json", { version: 1, instruments: [instrumentId],
      historical: [{ instrumentId, day: "2026-11-01", path: "nov.json" }, { instrumentId, day: "2026-12-01", path: "dec.json" },
        { instrumentId, day: "2026-10-01", path: "missing.json" }],
      shadow: [{ instrumentId, path: "shadow-latest.json" }, { instrumentId, path: "operator.json", source: "operator-shadow" }] });
    await save("nov.json", historical("2026-11-01", "a", "-0.04"));
    await save("dec.json", historical("2026-12-01", "b", "0.14"));
    const datasetFingerprint = "c".repeat(64);
    await save("shadow-latest.json", { instrumentId, datasetFingerprint, report: "shadow-report-1797968460000.json" });
    await save("shadow-report-1797968460000.json", {
      version: 1, instrumentId, interval: "1m", evidenceClass: "isolated-forward-shadow-simulation",
      evaluationFrom: "2026-12-22T19:21:00Z", evaluationThrough: "2026-12-22T19:24:00Z", datasetFingerprint,
      results: researchStrategies.map(({ id, version }) => ({ strategy: id, version,
        shadow: id === "smc" ? { metrics: metric(1, "0.04", true), fills: [
          { action: "BUY", realizedDelta: "-0.01", remaining: "0.1" },
          { action: "SELL", realizedDelta: "0.06", remaining: "0" },
          { action: "BUY", realizedDelta: "-0.01", remaining: "0.1" },
        ] } : { metrics: metric(0, "0"), fills: [] } })),
    });
    await save("operator.json", { version: 1, instrumentId, interval: "1m", evidenceClass: "isolated-forward-shadow-simulation",
      evaluationFrom: "2026-12-22T20:00:00Z", evaluationThrough: "2026-12-22T20:05:00Z", datasetFingerprint: "d".repeat(64),
      tapeFingerprint: "e".repeat(64), results: researchStrategies.map(({ id, version }) => ({ strategy: id, version,
        shadow: { metrics: id === "smc" ? metric(1, "-0.02") : metric(0, "0"), fills: [] } })) });
    const signal = new AbortController().signal;
    const result = await buildValidation(folder, signal);
    expect(result.windows).toEqual({ complete: 2, planned: 3 });
    expect(result.rows[0]).toMatchObject({ strategyId: "smc", priorityScore: "0.100000000000",
      heldOut: { closed: 10, net: "0.1", expectancy: "0.010000000000" },
      shadow: { closed: 2, net: "0.03", unresolved: 1 } });
    expect(result.shadowWindows.filter((item) => item.strategyId === "smc").map((item) => item.net)).toEqual(["0.05", "-0.02"]);
    const validation = await loadValidation(join(folder, "validation-index.json"));
    expect(validation).toMatchObject({ windows: { complete: 2, planned: 3 }, shadowRanges: [{ instrumentId }, { instrumentId }] });
    await save("approvals.json", { version: 1, spotApprovals: [{ instrumentId, strategy: "smc", version: "1", interval: "1m",
      approved: true, expiresAt: clock() + 1000, evidence: "fixture", heldOutTrades: 10, heldOutNet: "0.1", paperTrades: 5, paperNet: "0.1" }] });
    const approvalProjection = await readApprovalProjection(join(folder, "approvals.json"));
    const catalogue = binanceCatalogueFixture;
    const market = new BinanceMarketIntelligence(catalogue);
    const workspace = new ResearchWorkspace({ interactive: false, catalogue, market, validation, approvalProjection, clock });
    const app = buildApiApp(undefined, undefined, catalogue, market, undefined, workspace);
    try {
      expect((await app.inject("/terminal/research")).json()).toMatchObject({ interactive: false,
        validation: { rows: expect.arrayContaining([expect.objectContaining({
          instrumentId, strategyId: "smc", approval: "reviewed", catalogueEligible: false,
        })]) } });
      expect(workspace.hasSpotApproval(instrumentId, clock())).toBe(false);
      expect((await app.inject({ method: "POST", url: "/terminal/research/replay", payload: {} })).statusCode).toBe(409);
    } finally { await app.close(); }
    await save("dec.json", historical("2026-12-01", "a", "0.14"));
    await expect(buildValidation(folder, signal)).rejects.toThrow(/reuse/);
  } finally { await rm(folder, { recursive: true }); }
});
