import { mkdtempSync, mkdirSync, rmSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { loadFuturesFees } from "../config/futures-fees.js";
import { FuturesPaperLedger, openFuturesPaperDatabase } from "../futures/futures-paper-ledger.js";
import { FuturesPaperRuntime } from "../futures/futures-paper-runtime.js";
import { paperRiskPolicy } from "../futures/create-futures-paper-session.js";
import { cohortResearchDirectory, continuousResearchPaths, continuousResearchProfile } from "../research/continuous-research-profile.js";
import { openSpotPaperDatabase, SpotPaperLedger } from "../spot/spot-paper-ledger.js";
import { SpotPaperRuntime } from "../spot/spot-paper-runtime.js";
import { createSpotStrategies } from "../spot/strategies.js";
import { preparePaperCohort } from "./paper-cohort-risk.js";
import { PaperTerminalPortfolio } from "./paper-terminal-portfolio.js";

const at = Date.UTC(2026, 11, 31, 16);
const percents = { ARBIX_COHORT_SPOT_LOSS_PERCENT: "5", ARBIX_COHORT_FUTURES_LOSS_PERCENT: "5", ARBIX_COHORT_COMBINED_LOSS_PERCENT: "5" };
const side = (equity: string | null, loss = "0") => equity === null
  ? { gross: null, loss: null, equity: null, realized: "0", blocked: true }
  : { gross: "0", loss, equity, realized: "0", blocked: false };

it("keeps product and combined cohort peaks and locks through restart, without funding one product from the other", () => {
  const root = mkdtempSync(join(tmpdir(), "arbix-cohort-"));
  const directory = join(root, cohortResearchDirectory);
  mkdirSync(directory);
  const paths = continuousResearchPaths(directory);
  let spot = side("100");
  let futures = side("100");
  const open = (now: number) => {
    const definition = preparePaperCohort(directory, percents, now);
    const spotDb = openSpotPaperDatabase(paths.spot, "integrated");
    const futuresDb = openFuturesPaperDatabase(paths.futures, true);
    const spotRuntime = new SpotPaperRuntime(new SpotPaperLedger(spotDb, "100", false, true), {
      readOnly: false, automation: true, symbols: ["SOL"], fees: () => undefined, strategies: createSpotStrategies(),
    });
    const futuresRuntime = new FuturesPaperRuntime(new FuturesPaperLedger(futuresDb, "100", true), {
      automation: true, plans: [], capacity: () => true, fee: loadFuturesFees("standard-estimate"), policy: paperRiskPolicy("200", "10", "200", true),
      guardedResearch: { symbols: () => [], maxFundingRate: "0", signal: () => undefined },
      data: { market: async () => { throw new Error("Market is forbidden in cohort accounting tests."); }, funding: async () => [] },
      portfolio: () => ({ ...spot, drawdown: "0" }),
    });
    vi.spyOn(spotRuntime, "availableRisk").mockImplementation(() => spot);
    vi.spyOn(futuresRuntime, "risk").mockImplementation(() => ({ ...futures, reserved: "0", available: "100" }));
    const portfolio = new PaperTerminalPortfolio(spotRuntime, futuresRuntime, futuresDb, "200", "10", spotDb, "200", false, undefined, definition);
    return { portfolio, id: definition.id, close: () => { futuresDb.close(); spotDb.close(); } };
  };
  let fixture = open(at);
  const firstId = fixture.id;
  try {
    expect(fixture.portfolio.guardSpot("9", "0.30", at)).toBeNull();
    expect(fixture.portfolio.forFutures(at)).toMatchObject({ remaining: "5", entryIssue: null, exitForLoss: false });
    spot = side("95.33");
    expect(fixture.portfolio.guardSpot("9", "0.25", at, "0.05")).toMatch(/Proposed risk charge is 0.35/);
    expect(fixture.portfolio.guardSpot("9", "0.25", at, "0.02")).toBeNull();
    spot = side("101");
    fixture.portfolio.observe(at + 1);
    spot = side("96");
    futures = side("100", "0.4");
    fixture.portfolio.observe(at + 2);
    expect(fixture.portfolio.guardSpot("9", "0.30", at + 2)).toMatch(/Spot cohort loss limit/);
    expect(fixture.portfolio.guardProduct("usdm", "9", "0.50", at + 2)).toBeNull();
    expect(fixture.portfolio.forFutures(at + 2)).toMatchObject({ remaining: "4.6", exitForLoss: false });
    expect(fixture.portfolio.lossLimitReached(at + 2)).toBe(true);
    expect(fixture.portfolio.guardProduct("usdm", "201", "0.50", at + 2)).toMatch(/exposure cap/);
    spot = side(null);
    expect(fixture.portfolio.guardProduct("usdm", "9", "0.5", at + 2)).toMatch(/stale risk evidence/);
    spot = side("100");
    futures = side("100");
    fixture.close();
    fixture = open(at + 3);
    expect(fixture.id).toBe(firstId);
    expect(fixture.portfolio.projection(at + 3).paperOverview?.cohort?.scopes).toMatchObject({
      spot: { limit: "5", remaining: "0", lockedAt: at + 2 },
      usdm: { limit: "5", remaining: "5", lockedAt: null },
      combined: { limit: "10", remaining: "9", drawdown: "1" },
    });
    spot = side("95");
    futures = side("96");
    expect(fixture.portfolio.combinedCohortStop(at + 4)).toMatch(/Combined cohort loss limit/);
    expect(fixture.portfolio.guardProduct("usdm", "9", "0.5", at + 4)).toMatch(/Combined cohort loss limit/);
    fixture.close();
    spot = side("101");
    futures = side("103");
    fixture = open(at + 5);
    expect(fixture.portfolio.forFutures(at + 5)).toMatchObject({ remaining: "0", exitForLoss: true });
    expect(() => preparePaperCohort(directory, { ...percents, ARBIX_COHORT_COMBINED_LOSS_PERCENT: "4" }, at + 6)).toThrow(/durable receipt/);
  } finally { fixture.close(); }
  try {
    renameSync(paths.futures, join(directory, "held.sqlite"));
    expect(() => preparePaperCohort(directory, percents, at + 6)).toThrow(/both ledgers/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it("accepts configurable percentages only in the dedicated cohort and caps them at the approved ceiling", () => {
  const root = mkdtempSync(join(tmpdir(), "arbix-cohort-config-"));
  try {
    const directory = join(root, cohortResearchDirectory);
    const profile = { ...percents, ARBIX_CONTINUOUS_RESEARCH_DIR: directory, ARBIX_EXPANDED_GUARDED_PAPER: "1" };
    expect(continuousResearchProfile(profile, false)).toMatchObject({ cohort: true, expanded: true });
    expect(() => continuousResearchProfile({ ...profile, ARBIX_CONTINUOUS_RESEARCH_DIR: join(root, "expanded-guarded-research") }, false)).toThrow(/percentages/);
    expect(() => continuousResearchProfile({ ...profile, ARBIX_PAPER_MAX_LOSS: "2" }, false)).toThrow(/percentages/);
    expect(() => preparePaperCohort(directory, { ...percents, ARBIX_COHORT_SPOT_LOSS_PERCENT: "5.0001" }, at)).toThrow(/at most 5/);
    expect(preparePaperCohort(directory, { ...percents, ARBIX_COHORT_SPOT_LOSS_PERCENT: "3.5" }, at).percentages.spot).toBe("3.5");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
