import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import type { ResearchSignal } from "@arbix/shared-types";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildApiApp } from "../api/app.js";
import { terminalLaunchEnvironment } from "../api/server-config.js";
import { PaperTerminalPortfolio } from "../portfolio/paper-terminal-portfolio.js";
import { openSpotPaperDatabase, SpotPaperLedger } from "../spot/spot-paper-ledger.js";
import { SpotPaperRuntime } from "../spot/spot-paper-runtime.js";
import { createSpotStrategies } from "../spot/strategies.js";
import { binanceFuturesPaperData } from "./futures-paper-data.js";
import { FuturesPaperLedger, openFuturesPaperDatabase } from "./futures-paper-ledger.js";
import { liquidationPrice, type FundingReceipt, type FuturesMarket, type FuturesPlan, type FuturesTerms } from "./futures-paper-model.js";
import { FuturesPaperRuntime, type PaperPeerRisk } from "./futures-paper-runtime.js";
import { createFuturesPaperSession, paperRiskPolicy } from "./create-futures-paper-session.js";
import { PaperSession } from "../sessions/paper-session.js";
import { loadFuturesFees } from "../config/futures-fees.js";
import { FuturesPublicError, readFuturesPublic } from "../market/futures-public-data.js";
import { structuralEntry } from "../research/structure-entry.js";
import { evaluateStrategy } from "../research/strategies.js";
import type { StrategyFrame } from "../research/strategy-evidence.js";
import type { GuardedEntryQuote } from "../research/research-workspace.js";

const start = Date.UTC(2026, 11, 22, 12);
const interval = 3_600_000;
const fundingAt = start + 20_000;
let directory: string;
let path: string;
let database: ReturnType<typeof openFuturesPaperDatabase>;
let ledger: FuturesPaperLedger;
let now: number;
let revision: number;
let mark: string;
let bid: string;
let ask: string;
let bidSize: string;
let askSize: string;
let history: FundingReceipt[];
let peer: PaperPeerRisk & { drawdown: string | null };
let runtime: FuturesPaperRuntime | undefined;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "arbix-futures-paper-"));
  path = join(directory, "futures.sqlite");
  database = openFuturesPaperDatabase(path);
  ledger = new FuturesPaperLedger(database, "20");
  now = start;
  revision = 0;
  mark = "100";
  bid = "99.9";
  ask = "100";
  bidSize = "1";
  askSize = "1";
  history = [];
  peer = { gross: "0", loss: "0", equity: "0", realized: "0", drawdown: "0", blocked: false };
});

afterEach(async () => {
  await runtime?.stop().catch(() => undefined);
  runtime = undefined;
  database.close();
  rmSync(directory, { recursive: true, force: true });
});

const plan = (side: "LONG" | "SHORT" = "LONG"): FuturesPlan => ({ id: `intent-${side}`, symbol: "SOLUSDT", side, strategy: "validated-fixture",
  entry: side === "LONG" ? "100" : "99.9", stop: side === "LONG" ? "98" : "102", takeProfit: side === "LONG" ? "105" : "95",
  notional: "12", stressBps: "10", maxFundingRate: "0.001", maxHoldingMs: 120_000,
  evidence: { version: "fixture-v1", observedAt: start, takerFee: "0.001",
    backtest: { samples: 250, netAfterCosts: "12" }, outOfSample: { samples: 100, netAfterCosts: "9" }, paper: { samples: 50, netAfterCosts: "3" } } });
const terms: Omit<FuturesTerms, "fee"> = { observedAt: start, revision: "rules-fixture", step: "0.001", minQuantity: "0.001", maxQuantity: "12",
  minNotional: "5", maxNotional: "50", tick: "0.01", maintenance: "0.005", maxLeverage: 6, fundingIntervalMs: interval };
const fee = loadFuturesFees(JSON.stringify({ version: 1, standardEstimate: false, overrides: [{
  symbol: "SOLUSDT", kind: "operator-estimate", source: "Test estimate", version: "fixture-v1", maker: "0.0002", taker: "0.001",
}] }));

function engine(settings: Partial<ConstructorParameters<typeof FuturesPaperRuntime>[1]> = {}) {
  const market = vi.fn(async (symbol: string) => ({
    market: { symbol, revision: String(revision), observedAt: now, mark, markAt: now, indicativeFundingRate: "0.0001",
      nextFundingAt: now < fundingAt ? fundingAt : fundingAt + interval,
      bids: [{ price: bid, quantity: bidSize }], asks: [{ price: ask, quantity: askSize }] } satisfies FuturesMarket, terms,
  }));
  const funding = vi.fn(async () => history);
  runtime = new FuturesPaperRuntime(ledger, { plans: [plan()], data: { market, funding }, automation: true, fee,
    capacity: () => true, policy: paperRiskPolicy("50", "2"), now: () => now, intervalMs: null, portfolio: () => peer, ...settings });
  return { runtime, market, funding };
}

async function sample(fresh = true) {
  now += 1_000;
  if (fresh) revision++;
  await runtime!.refresh();
}

async function warm() { await sample(); await sample(); await sample(); }
const position = () => [...ledger.openPositions()][0]!;

it("keeps marked Futures loss and the remaining stress reserve additive without charging incurred fees or mark loss twice", async () => {
  const { runtime } = engine();
  runtime.start();
  await warm();
  expect(ledger.account().fees).toBe("0.012");
  expect(position().forwardRisk).toEqual({ stressBps: "10", fundingRate: "0.001" });
  expect(runtime.risk(now)).toMatchObject({ equity: "19.976", loss: "0.26436" });
  mark = "99";
  bid = "98.99";
  ask = "99.01";
  await sample();
  expect(runtime.risk(now)).toMatchObject({ equity: "19.85612", loss: "0.14448" });
  bidSize = "0.001";
  await sample();
  expect(runtime.risk(now)).toMatchObject({ equity: "19.85612", loss: null, blocked: true });
  expect(ledger.openCount).toBe(1);
});

it("denies Futures admission when effective cohort headroom cannot cover an otherwise valid trade", async () => {
  const { runtime } = engine({ portfolio: () => ({ ...peer, remaining: "0.1" }) });
  runtime.start();
  await warm();
  expect(ledger.openCount).toBe(0);
  expect(runtime.watchlist()[0]?.reason).toContain("cohort headroom");
});

it("requires executable Futures exit depth before the cohort reserves and commits an entry", async () => {
  const entryGuard = vi.fn(() => null);
  const { runtime } = engine({ entryGuard });
  bidSize = "0.001";
  runtime.start();
  await warm();
  expect(ledger.openCount).toBe(0);
  expect(runtime.watchlist()[0]?.reason).toContain("exit depth");
  expect(entryGuard).not.toHaveBeenCalled();
  bidSize = "1";
  await sample();
  expect(entryGuard).toHaveBeenCalledWith("12", "0.30036", now);
  expect(ledger.openCount).toBe(1);
});

it("reopens Futures in monitoring only, keeps durable protection, and attributes an isolated liquidation separately", async () => {
  const first = engine({ plans: [plan("SHORT")] }).runtime;
  first.start();
  await warm();
  const held = position();
  await first.stop(true);
  database.close();
  database = openFuturesPaperDatabase(path);
  ledger = new FuturesPaperLedger(database, "20");
  const restored = engine().runtime;
  restored.resumeMonitoring();
  await sample();
  expect(restored.status).toMatchObject({ mode: "monitoring", latched: true, canStart: false, openPositions: 1 });
  expect(restored.sessionReady(now)).toBe(true);
  expect(position()).toEqual(held);
  mark = "400";
  bid = "399";
  ask = "401";
  await sample();
  expect(ledger.openCount).toBe(0);
  expect(ledger.position(1)).toMatchObject({ exitReason: "isolated liquidation" });
  expect(ledger.dailyActivity(now).exits).toEqual([{ category: "emergency", closed: 1, net: ledger.position(1)!.realized }]);
  expect(restored.status.latched).toBe(true);
});

it("keeps Futures protection in public REST recovery and reduces using current depth without entry-only terms", async () => {
  const input = async (symbol: string) => ({ market: { symbol, revision: String(revision), observedAt: now, mark, markAt: now,
    indicativeFundingRate: "0.0001", nextFundingAt: fundingAt,
    bids: [{ price: bid, quantity: bidSize }], asks: [{ price: ask, quantity: askSize }] } satisfies FuturesMarket, terms });
  const read = vi.fn(input);
  const protect = vi.fn(async (symbol: string) => {
    const { market } = await input(symbol);
    return { market, rules: terms };
  });
  const { runtime } = engine({ data: { market: read, protect, funding: async () => [] } });
  runtime.start();
  await warm();
  expect(position()).toMatchObject({ stop: "98", takeProfit: "105" });
  read.mockRejectedValue(new Error("Reviewed entry-only terms expired."));
  protect.mockRejectedValueOnce(new FuturesPublicError("depth", "timeout"));
  await sample();
  expect(runtime.status).toMatchObject({ latched: false, openPositions: 1, protectionConnectivity: [{
    symbol: "SOLUSDT", retries: 1, nextRetryAt: expect.any(Number), degraded: true, fallback: "unavailable",
  }] });
  expect(runtime.sessionReady(now)).toBe(false);
  expect(runtime.protectingOpenPositions()).toBe(true);
  await runtime.refresh();
  expect(protect).toHaveBeenCalledTimes(1);
  now = runtime.status.protectionConnectivity![0]!.nextRetryAt!;
  mark = "97.9";
  bid = "97.85";
  ask = "97.95";
  await sample();
  expect(ledger.openCount).toBe(0);
  expect(ledger.position(1)).toMatchObject({ exitReason: "hard stop-loss" });
  expect(read).toHaveBeenCalledTimes(3);
});

it.each([["LONG", false], ["SHORT", false], ["LONG", true], ["SHORT", true]] as const)(
  "settles isolated guarded %s at NORMAL 1x and reconciles on reopen (continuous %s)", async (side, continuous) => {
  database.close();
  path = join(directory, "guarded.sqlite");
  database = openFuturesPaperDatabase(path, true);
  ledger = new FuturesPaperLedger(database, "20");
  const long = side === "LONG";
  const signal = (symbol: string, at: number): ResearchSignal => ({ instrumentId: `binance:usdm:${symbol}`, version: "1", at,
    interval: continuous ? "15m" : "1m", strategyId: "trend-following", confirmedAt: start, side, entry: long ? "100" : "99.9",
    stop: long ? "99" : "100.89", target: long ? "102" : "97.9", decision: "conditional", expiresAt: start + 40_000,
    reason: "Confirmed fixture", context: [], expectedNet: null, rank: null,
    analysis: { source: "recorded", support: null, resistance: null, higherTimeframe: "5m", structure: [], scenarios: [],
      economics: { quantity: "0.1", targetNet: "0.1", stopRisk: "0.25", rewardToRisk: "1", feeSource: "Test estimate",
        adverseFunding: "0.01", futuresFee: fee(symbol, at)! } } });
  const { runtime } = engine({ plans: [], guardedResearch: { ...(continuous ? { symbols: () => ["SOLUSDT"] } : { symbol: "SOLUSDT" }),
    maxFundingRate: "0.001", signal }, ...(continuous && { trailingStop: () => long ? "100.5" : "99.4" }) });
  expect(runtime.sessionInstruments(now)).toEqual(["binance:usdm:SOLUSDT"]);
  await sample();
  expect(ledger.count).toBe(0);
  runtime.start();
  await warm();
  expect(position()).toMatchObject({ side, quantity: "0.1", decision: { leverage: 1, tier: "NORMAL" },
    research: { kind: "guarded-paper-research", confirmedAt: start } });
  expect(runtime.risk(now).reserved).not.toBe("0");
  let trailedAt: number | undefined;
  if (continuous) {
    bid = long ? "101" : "98.8"; ask = long ? "101.1" : "98.9"; mark = long ? bid : ask;
    await sample();
    trailedAt = now;
    expect(position()).toMatchObject({ stop: long ? "100.5" : "99.4", trailing: { at: now } });
    expect(position().decision.audit.stopPrice).toBe(long ? "99" : "100.89");
  }
  now = fundingAt - 1000;
  history = [{ time: fundingAt, mark: "100", rate: "0.0001" }];
  bid = long ? "102" : "97.8";
  ask = long ? "102.1" : "97.9";
  mark = long ? bid : ask;
  if (long) bidSize = "0.04";
  else askSize = "0.04";
  await sample();
  expect(position().quantity).toBe("0.06");
  expect(ledger.account().funding).toBe(long ? "-0.001" : "0.001");
  bidSize = askSize = "1";
  await sample();
  expect(ledger.openCount).toBe(0);
  expect(ledger.position(1)).toMatchObject({ quantity: "0", exitReason: "take-profit" });
  await sample();
  expect(ledger.count).toBe(1);
  const settled = ledger.account();
  expect([...ledger.sessionCloses(start)]).toEqual([settled.realized]);
  expect(new Decimal(settled.fees).gt(0)).toBe(true);
  await runtime.stop();
  database.close();
  expect(() => openFuturesPaperDatabase(path)).toThrow(/schema|application/i);
  database = openFuturesPaperDatabase(path, true);
  ledger = new FuturesPaperLedger(database, "20");
  expect(ledger.account()).toEqual({ ...settled, control: "stopped" });
  expect(ledger.openCount).toBe(0);
  if (continuous) expect(ledger.position(1)?.trailing?.at).toBe(trailedAt);
});

it.each([["LONG", false], ["SHORT", false], ["LONG", true], ["SHORT", true]] as const)(
  "revalidates structural Futures %s against executable depth before reserving capital (experimental %s)", async (side, experimental) => {
  database.close();
  database = openFuturesPaperDatabase(join(directory, "structure.sqlite"), true);
  ledger = new FuturesPaperLedger(database, "20");
  const long = side === "LONG";
  const entry = long ? "100" : "99.9";
  let target = experimental ? long ? "102.2" : "97.7" : long ? "103.4" : "96.45";
  const signal = (symbol: string, at: number): ResearchSignal => ({ instrumentId: `binance:usdm:${symbol}`, version: "1", at,
    interval: "15m", strategyId: "momentum", confirmedAt: start, side, entry,
    stop: long ? "99.5" : "100.4", target, decision: "conditional", expiresAt: start + 40_000,
    reason: "Structural reference fixture", context: [], expectedNet: null, rank: null,
    entryPolicy: { version: "structure-activity-v1", reference: entry, driftBps: "30", targetSource: "1h liquidity" },
    analysis: { source: "recorded", support: null, resistance: null, higherTimeframe: "1h", structure: [], scenarios: [],
      economics: { quantity: "0.1", targetNet: "0.3", stopRisk: "0.15", rewardToRisk: "2", feeSource: "Test estimate",
        adverseFunding: "0.01", futuresFee: fee(symbol, at)! } } });
  let reviewed = false;
  const invalidate = vi.fn();
  const verify = vi.fn(() => reviewed ? null : "Fixture changed before submission.");
  const { runtime } = engine({ plans: [], experimentalRR: experimental ? "0.75" : undefined, validateGuardedEntry: verify, invalidateGuardedEntry: invalidate,
    guardedResearch: { symbols: () => ["SOLUSDT"], maxFundingRate: "0.001", signal } });
  runtime.start();
  if (long) ask = "100.1";
  else bid = "99.8";
  await warm();
  expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ strategy: "momentum", confirmedAt: start }));
  expect(ledger.count).toBe(0);
  expect(runtime.risk(now).reserved).toBe("0");
  expect(verify).not.toHaveBeenCalled();
  bid = "99.9";
  ask = "100";
  await sample();
  if (experimental) {
    expect(runtime.watchlist()[0]?.reason).toMatch(/reward-to-risk/);
    expect(ledger.count).toBe(0);
    target = long ? "102.4" : "97.5";
    await sample();
  }
  expect(verify).toHaveBeenCalledWith(expect.objectContaining({ side, target, bids: expect.any(Array), asks: expect.any(Array) }));
  expect(ledger.count).toBe(0);
  expect(runtime.risk(now).reserved).toBe("0");
  reviewed = true;
  await sample();
  expect(position()).toMatchObject({ side, takeProfit: target, decision: { leverage: 1, tier: "NORMAL" } });
  expect(runtime.risk(now).reserved).not.toBe("0");
});

it.each(["LONG", "SHORT"] as const)("persists one guarded Futures %s profit slice and protects the remainder after restart", async (side) => {
  database.close();
  path = join(directory, "profit.sqlite");
  database = openFuturesPaperDatabase(path, true);
  ledger = new FuturesPaperLedger(database, "20");
  const long = side === "LONG";
  const signal = (symbol: string, at: number): ResearchSignal => ({ instrumentId: `binance:usdm:${symbol}`, version: "1", at,
    interval: "15m", strategyId: "trend-following", confirmedAt: start, side, entry: long ? "100" : "99.9",
    stop: long ? "99.5" : "100.4", target: long ? "104" : "96", decision: "conditional", expiresAt: start + 40_000,
    reason: "Confirmed fixture", context: [], expectedNet: null, rank: null,
    analysis: { source: "recorded", support: null, resistance: null, higherTimeframe: "1h", structure: [], scenarios: [],
      economics: { quantity: "0.12", targetNet: "0.2", stopRisk: "0.20", rewardToRisk: "2", feeSource: "Test estimate",
        adverseFunding: "0.01", futuresFee: fee(symbol, at)! } } });
  const settings = { plans: [], guardedResearch: { symbols: () => ["SOLUSDT"], maxFundingRate: "0.001", signal },
    positionStructure: () => ({ key: "fixture", reason: "Continuation supported", exit: false, trail: null, evidence: {} }) };
  const first = engine(settings);
  first.runtime.start();
  await warm();
  expect(position()).toMatchObject({ quantity: "0.12", side, profit: { initialQuantity: "0.12" } });
  [bid, ask, mark] = long ? ["101", "101.1", "101"] : ["98.9", "99", "99"];
  if (long) bidSize = "0.055"; else askSize = "0.055";
  await sample();
  expect(position()).toMatchObject({ quantity: "0.065", exitReason: null, profit: { partialAt: now } });
  bidSize = askSize = "1";
  await sample();
  const held = position();
  expect(new Decimal(held.stop).minus(held.entry).mul(long ? 1 : -1).gt("0.39")).toBe(true);
  expect(database.connection.prepare("SELECT kind FROM paper_profit_decisions ORDER BY id").pluck().all())
    .toEqual(["structure", "partial", "breakeven"]);
  expect(database.connection.prepare("SELECT COUNT(*) FROM futures_receipts WHERE kind='exit'").pluck().get()).toBe(1);
  await first.runtime.stop();
  database.close();
  database = openFuturesPaperDatabase(path, true);
  ledger = new FuturesPaperLedger(database, "20");
  expect(position()).toEqual(held);
  const reopened = engine(settings);
  reopened.runtime.resumeMonitoring();
  await sample();
  expect(position()).toEqual(held);
  [bid, ask, mark] = long ? ["100.10", "100.20", "100.10"] : ["99.7", "99.8", "99.8"];
  await sample();
  expect(ledger.position(held.id)).toMatchObject({ quantity: "0", exitReason: "hard stop-loss" });
});

it("starts a single public observation without a plan and stops flat on the session timer", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { runtime, market, funding } = engine({ plans: [], automation: false, observation: { symbol: "BTCUSDT",
    read: async (symbol) => ({
      market: { symbol, revision: "20", observedAt: now, markAt: now, mark: "47000", indicativeFundingRate: "0.0001",
        nextFundingAt: fundingAt, bids: [{ price: "46999", quantity: "1" }], asks: [{ price: "47000", quantity: "1" }] },
      rules: { observedAt: start },
    }) } });
  const session = new PaperSession(undefined, runtime, () => null, async () => {}, () => now);
  try {
    expect(runtime.status).toMatchObject({ mode: "stopped", automation: false, canStart: true });
    expect(runtime.sessionInstruments(now)).toEqual(["binance:usdm:BTCUSDT"]);
    expect(runtime.acceptsContract("ETHUSDT")).toBe(false);
    await runtime.refresh();
    expect(runtime.chartMark("BTCUSDT")).toBeNull();
    session.start({ durationMinutes: 3, maxTrades: 1 });
    await sample();
    await vi.advanceTimersByTimeAsync(1000);
    const running = session.snapshot();
    expect(running).toMatchObject({ state: "RUNNING", marketReady: true, entries: 0 });
    expect(running.endsAt! - running.startedAt!).toBe(180_000);
    expect(runtime.chartMark("BTCUSDT")?.price).toBe("47000");
    now = running.endsAt!;
    await runtime.refresh();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(session.snapshot()).toMatchObject({ state: "SAFE_TO_EXIT", entries: 0, openPositions: 0 });
    expect(ledger.account()).toMatchObject({ wallet: "20", fees: "0", funding: "0", realized: "0", control: "stopped" });
    expect(market).not.toHaveBeenCalled();
    expect(funding).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it("rejects observation with automation or entry configuration before opening a ledger", () => {
  const input = join(directory, "observation.json");
  const ledgerPath = join(directory, "untouched.sqlite");
  const environment = { ARBIX_FUTURES_PAPER: "1", ARBIX_FUTURES_PAPER_AUTOMATION: "1", ARBIX_FUTURES_PAPER_DB: ledgerPath,
    ARBIX_FUTURES_PAPER_MANIFEST: input, ARBIX_FUTURES_PAPER_BUDGET: "20" };
  const hooks = { portfolio: () => peer, onSample: () => {}, fee };
  writeFileSync(input, JSON.stringify({ version: 1, observationSymbol: "BTCUSDT", plans: [], terms: [] }));
  expect(() => createFuturesPaperSession(environment, "0", hooks)).toThrow(/automation off/);
  writeFileSync(input, JSON.stringify({ version: 1, observationSymbol: "BTCUSDT", plans: [plan()], terms: [] }));
  expect(() => createFuturesPaperSession({ ...environment, ARBIX_FUTURES_PAPER_AUTOMATION: "0" }, "0", hooks)).toThrow(/empty terms and plans/);
  expect(existsSync(ledgerPath)).toBe(false);
});

it.each([true, false])("keeps an observation closed to entry during bounded resampling (timer finishes: %s)", async (timed) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let session: PaperSession;
  let fault = false;
  const read = vi.fn(async (symbol: string) => {
    if (fault) throw new FuturesPublicError("premiumIndex", "timeout");
    return { market: { symbol, revision: "1", observedAt: now, markAt: now, mark: "100",
      bids: [{ price: "99.9", quantity: "1" }], asks: [{ price: "100", quantity: "1" }],
      nextFundingAt: now + interval, indicativeFundingRate: "0.0001" }, rules: { observedAt: now } };
  });
  const { runtime } = engine({ plans: [], automation: false, observation: { symbol: "BTCUSDT", read },
    sessionFault: (reason) => session.disconnected(reason) });
  session = new PaperSession(undefined, runtime, () => null, async () => {}, () => now);
  try {
    session.start({ durationMinutes: 3 });
    await sample();
    await vi.advanceTimersByTimeAsync(1000);
    const endsAt = session.snapshot().endsAt!;
    fault = true;
    await sample();
    expect(runtime.status).toMatchObject({ marketDataRecovering: true, marketDataIssue: { endpoint: "premiumIndex", failure: "timeout" } });
    expect(session.blockEntry(now)).toMatch(/recovering/);
    expect(session.snapshot()).toMatchObject({ state: "RUNNING", marketReady: false, entries: 0 });
    if (timed) {
      fault = false;
      await sample();
      expect(session.snapshot().marketReady).toBe(true);
      now = endsAt - 2_000;
      await runtime.refresh();
      fault = true;
      await sample();
      now = endsAt;
      await vi.advanceTimersByTimeAsync(2_000);
      expect(session.snapshot()).toMatchObject({ state: "SAFE_TO_EXIT", entries: 0 });
      expect(ledger.account().control).toBe("stopped");
    } else {
      await sample();
      await sample();
      await session.halt(false);
      await sample();
      expect(read).toHaveBeenCalledTimes(4);
      expect(session.snapshot()).toMatchObject({ state: "RECOVERY_REQUIRED", entries: 0, openPositions: 0 });
      expect(ledger.account().control).toBe("latched");
    }
  } finally { vi.useRealTimers(); }
});

it("classifies sanitized Futures transport failures without returning URL or response contents", async () => {
  const signal = new AbortController().signal;
  const transport = vi.fn<typeof fetch>();
  transport.mockRejectedValueOnce(new Error("private response text"));
  await expect(readFuturesPublic(transport, "exchangeInfo", {}, signal)).rejects.toMatchObject({
    endpoint: "exchangeInfo", failure: "network", message: "Binance Futures exchangeInfo: network.",
  });
  transport.mockResolvedValueOnce(new Response("private response text", { status: 503 }));
  await expect(readFuturesPublic(transport, "premiumIndex", {}, signal)).rejects.toMatchObject({
    endpoint: "premiumIndex", failure: "upstream", status: 503,
  });
  transport.mockResolvedValueOnce(new Response("invalid JSON"));
  await expect(readFuturesPublic(transport, "fundingRate", {}, signal)).rejects.toMatchObject({ endpoint: "fundingRate", failure: "invalid" });
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
  try {
    transport.mockImplementationOnce(async (_url, request) => { request?.signal?.throwIfAborted(); throw new Error("Expected abort"); });
    await expect(readFuturesPublic(transport, "depth", {}, signal)).rejects.toMatchObject({ endpoint: "depth", failure: "timeout" });
  } finally { timeout.mockRestore(); }
});

it("blocks missing Futures fee evidence and pins the published taker estimate on both legs", async () => {
  let selected = loadFuturesFees(undefined);
  const reviewed = plan();
  engine({ fee: (symbol, now) => selected(symbol, now),
    plans: [{ ...reviewed, evidence: { ...reviewed.evidence!, takerFee: "0.0005" } }] }).runtime.start();
  await warm();
  expect(ledger.openCount).toBe(0);
  expect(runtime!.watchlist()[0]?.reason).toMatch(/fee estimate are required/);
  selected = fee;
  await sample();
  expect(ledger.openCount).toBe(0);
  expect(runtime!.watchlist()[0]?.reason).toMatch(/selected taker fee/);
  selected = loadFuturesFees("standard-estimate");
  await sample();
  const admitted = position();
  expect(admitted.terms).toMatchObject({ fee: "0.0005", feeEvidence: { kind: "standard-estimate", maker: "0.0002" } });
  const quantity = new Decimal(admitted.quantity);
  expect(admitted.fees).toBe(quantity.mul(admitted.entry).mul("0.0005").toFixed());
  selected = fee;
  bid = "97"; ask = "97.1"; mark = "97";
  await sample();
  expect(ledger.openCount).toBe(0);
  expect(ledger.account().fees).toBe(quantity.mul(new Decimal(admitted.entry).plus("97")).mul("0.0005").toFixed());
});

it("uses the Futures research, risk and durable reduce-only paths inside a bounded session", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let session: PaperSession;
  const reviewed = { ...plan(), strategy: "research:trend-following@1", stop: "99", takeProfit: "102", maxHoldingMs: 120_000 };
  const { runtime } = engine({ plans: [reviewed], sessionEntry: (at) => session.blockEntry(at), onEntry: () => session.entryCommitted(),
    decisionSession: () => session.auditSession, decisionSessionId: () => session.auditId,
    researchDecision: (_key, instrumentId, side, at, entered) => entered ? "hold" : {
      instrumentId, at, interval: "1m", strategyId: "trend-following", version: "1", confirmedAt: at - 1, side,
      decision: "conditional", entry: "100", stop: "99", target: "102", reason: "Reviewed fixture", context: [], expectedNet: null, rank: null,
    },
  });
  session = new PaperSession(undefined, runtime, () => null, async () => {}, () => now);
  try {
    session.start({ maxTrades: 1 });
    await warm();
    expect(ledger.openCount).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    await sample();
    expect(session.snapshot()).toMatchObject({ state: "DRAINING", entries: 1, openPositions: 1 });
    expect(position().decision.leverage).toBe(1);
    expect(position()).toMatchObject({ researchInterval: "1m", entryAudit: { signal: { reason: "Reviewed fixture" },
      marketContext: null, risk: { decision: { allowed: true }, stressedPrice: expect.any(String) } } });
    await sample();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ledger.position(1)).toMatchObject({ exitReason: "session drain" });
    expect(session.snapshot()).toMatchObject({ state: "SAFE_TO_EXIT", entries: 1, openPositions: 0 });
  } finally {
    await session.halt(false);
    vi.useRealTimers();
  }
});

it("continues approved Futures after settlement and admits each confirmed setup at most once", async () => {
  const reviewed = { ...plan(), strategy: "research:trend-following@1", stop: "99", takeProfit: "102" };
  let confirmation = start - 1, exit = false, eligible = true;
  const { runtime } = engine({ plans: [reviewed], continuousEligible: () => eligible, sessionEntry: () => null,
    researchDecision: (_strategy, instrumentId, side, at, entered) => entered ? exit ? "exit" : "hold" : {
      instrumentId, side, at, interval: "1m", strategyId: "trend-following", version: "1", confirmedAt: confirmation,
      decision: "conditional", entry: "100", stop: "99", target: "102", reason: "Reviewed fixture", context: [], expectedNet: null, rank: null,
    },
  });
  runtime.start();
  await warm();
  expect(ledger.openCount).toBe(1);
  exit = true;
  await sample();
  expect(ledger.openCount).toBe(0);
  expect(runtime.sessionInstruments(now)).toEqual(["binance:usdm:SOLUSDT"]);
  await sample();
  expect(ledger.count).toBe(1);
  confirmation = now;
  eligible = false;
  await sample();
  expect(ledger.count).toBe(1);
  eligible = true;
  await sample();
  expect(ledger.count).toBe(2);
  expect(ledger.openCount).toBe(1);
  await sample();
  expect(ledger.openCount).toBe(0);
  expect(new Decimal(ledger.account().fees).gt(0)).toBe(true);
});

it.each([false, true])("admits guarded Futures LONG and fast-volume SHORT independently with structural revalidation and isolated reserves (short frames %s)", async (lanes) => {
  database.close();
  path = join(directory, "guarded-concurrent.sqlite");
  database = openFuturesPaperDatabase(path, true);
  ledger = new FuturesPaperLedger(database, "20");
  const selectedFee = loadFuturesFees("standard-estimate");
  let symbols = ["SOLUSDT"];
  let spotSideFixture = true;
  const signal = (symbol: string, at: number): ResearchSignal => ({ instrumentId: `binance:usdm:${symbol}`, version: "1", at,
    confirmedAt: start,
    ...(symbol === "SOLUSDT" ? { interval: lanes ? "3m" : "15m", strategyId: "trend-following", side: spotSideFixture ? "BUY" : "LONG",
      entry: lanes ? "100.03" : "100", stop: lanes ? "99.1" : "99", target: "104" }
      : { interval: lanes ? "5m" : "1m", strategyId: lanes ? "momentum" : "momentum-surge", side: "SHORT", entry: "99.87", stop: "100.8", target: "96" }),
    decision: "conditional", expiresAt: start + 40_000, reason: "Confirmed fixture", context: [], expectedNet: null, rank: null,
    entryPolicy: { version: !lanes && symbol === "SOLUSDT" ? "structure-activity-v2" : "fast-volume-v1",
      reference: "100", driftBps: "25", targetSource: "Confirmed liquidity level", ...(symbol !== "SOLUSDT" ? { quote: "99.9" } : lanes && { quote: "100" }) },
    analysis: { source: "recorded", support: null, resistance: null, higherTimeframe: "1h", structure: [], scenarios: [],
      economics: { quantity: "0.075", targetNet: "0.1", stopRisk: "0.25", rewardToRisk: "1", feeSource: "Test estimate",
        adverseFunding: "0", futuresFee: selectedFee(symbol, at)! } } });
  let confirmFast = false;
  const verifyEntry = vi.fn((quote: GuardedEntryQuote) => quote.side === "SHORT" && !confirmFast ? "Executable depth no longer confirms the short." : null);
  const { runtime, market } = engine({ plans: [], fee: selectedFee, experimentalRR: lanes ? "1.0" : undefined, continuousEligible: () => true,
    guardedResearch: { symbols: () => symbols, maxFundingRate: "0.001", signal }, validateGuardedEntry: verifyEntry });
  runtime.start();
  await warm();
  expect(ledger.openCount).toBe(0);
  expect(verifyEntry).not.toHaveBeenCalled();
  spotSideFixture = false;
  await sample();
  const first = position();
  expect(first).toMatchObject({ symbol: "SOLUSDT", side: "LONG", researchInterval: lanes ? "3m" : "15m", stop: lanes ? "99.1" : "99", takeProfit: "104" });
  symbols = ["SOLUSDT", "XRPUSDT"];
  for (let i = 0; i < 6; i++) await sample();
  expect(ledger.openCount).toBe(1);
  expect(verifyEntry).toHaveBeenCalledWith(expect.objectContaining({ id: "binance:usdm:XRPUSDT", side: "SHORT", target: "96" }));
  confirmFast = true;
  for (let i = 0; i < 4 && ledger.openCount < 2; i++) await sample();
  const second = [...ledger.openPositions()].find(({ symbol }) => symbol === "XRPUSDT")!;
  expect(second).toMatchObject({ symbol: "XRPUSDT", side: "SHORT", stop: "100.8", takeProfit: "96", researchInterval: lanes ? "5m" : "1m" });
  expect(second.expiresAt - second.enteredAt).toBe(10 * 60_000 * (lanes ? 5 : 1));
  expect(verifyEntry).toHaveBeenCalledWith(expect.objectContaining({ id: "binance:usdm:SOLUSDT", side: "LONG", target: "104" }));
  expect(verifyEntry).toHaveBeenCalledWith(expect.objectContaining({ id: "binance:usdm:XRPUSDT", side: "SHORT", target: "96" }));
  expect(ledger.openCount).toBe(2);
  expect(ledger.position(first.id)).toEqual(first);
  expect(new Decimal(runtime.risk(now).reserved).gt(first.initialMargin)).toBe(true);
  expect(runtime.sessionReady(now)).toBe(true);
  expect(market.mock.calls.slice(3).map(([symbol]) => symbol)).toEqual(expect.arrayContaining(symbols));
});

it.each(["LONG","SHORT"] as const)("settles guarded ATR Futures %s from a closed 3m breakout", async side => {
  database.close();
  database = openFuturesPaperDatabase(join(directory,"atr.sqlite"),true);
  ledger = new FuturesPaperLedger(database,"100",true);
  const fee = loadFuturesFees("standard-estimate");
  const id = "binance:usdm:SOLUSDT";
  const d = side === "LONG" ? 1 : -1;
  const n=(v:number|string)=>new Decimal(v);
  const frame: StrategyFrame = {id, interval:"3m",at:start,confirmedAt:start,price:n(100),sma:n(99),ema:n(99),
    rsi:n(50),slope:n(d),atrBps:n(130),volume:n(2),changeBps:n(d*100),rangeHigh:n(102-d*3),rangeLow:n(98-d*3),
    regime:"SIDEWAYS",higher:"unavailable",higherDirection:null,structure:null,smcSide:null,smcEvidence:null,dealingLocation:null,
    book:{bid:n(bid),ask:n(ask),spread:n(10),imbalance:n(0),bidDepth:n(1),askDepth:n(1)},news:[],validUntil:start+40000,
    experiment:{breakout:{direction:d}},fastVolume:true};
  const signal=structuralEntry(evaluateStrategy("breakout",id,"3m",start,frame),frame,[],undefined,"0.01",{exitModel:"ATR"});
  expect(signal.side).toBe(side);
  expect(signal.entryPolicy?.targetSource).toContain("3x closed ATR");
  signal.analysis={source:"recorded",support:null,resistance:null,higherTimeframe:"1h",structure:[],scenarios:[],
    economics:{quantity:"0.075",targetNet:"0.2",stopRisk:"0.19",rewardToRisk:"1.05",feeSource:"fixture",adverseFunding:"0",futuresFee:fee("SOLUSDT",start)!}};
  signal.expiresAt=frame.validUntil;
  const {runtime}=engine({plans:[],fee,experimentalRR:"1.0",continuousEligible:()=>true,
    guardedResearch:{symbols:()=>["SOLUSDT"],maxFundingRate:"0.001",signal:()=>signal},
    validateGuardedEntry:q=>q.side===side&&q.target===signal.target?null:"changed"});
  runtime.start(); await warm();
  expect(position(),JSON.stringify(runtime.watchlist())).toMatchObject({side,stop:signal.stop,takeProfit:signal.target});
  const held=position();
  mark=side==="LONG"?"105":"95"; bid=n(mark).minus("0.1").toFixed();ask=mark;
  await sample();
  expect(ledger.position(held.id)).toMatchObject({quantity:"0",exitReason:"take-profit"});
  expect(ledger.openCount).toBe(0);
});

it("retains Futures margin without full executable depth at the management deadline", async () => {
  const { runtime } = engine();
  runtime.start();
  await warm();
  const held = position();
  runtime.managePositions();
  await sample();
  expect(position()).toMatchObject({ id: held.id, exitReason: null });
  runtime.sessionDrain("management deadline");
  bidSize = "0.01";
  await sample();
  expect(position()).toMatchObject({ quantity: held.quantity, exitReason: null, initialMargin: held.initialMargin });
  bidSize = "1";
  await sample();
  expect(ledger.openCount).toBe(0);
  expect(ledger.position(held.id)).toMatchObject({ exitReason: "management deadline" });
});

it("blocks continuous Futures admission during a transient public depth failure and restores it after a fresh sample", async () => {
  const fault = vi.fn();
  const { runtime, market } = engine({ continuousEligible: () => true, automation: false, sessionFault: fault });
  runtime.start();
  await sample();
  expect(runtime.sessionReady(now)).toBe(true);
  market.mockRejectedValueOnce(new FuturesPublicError("depth", "timeout"));
  await sample();
  expect(runtime.sessionReady(now)).toBe(false);
  expect(runtime.status).toMatchObject({ marketDataRecovering: true, marketDataIssue: { endpoint: "depth", failure: "timeout" } });
  expect(fault).not.toHaveBeenCalled();
  await sample();
  expect(runtime.sessionReady(now)).toBe(true);
  expect(runtime.status.marketDataRecovering).toBe(false);
  expect(ledger.openCount).toBe(0);
});

it("retains flat Futures research through repeated market failures and honors a rate-limit cooldown", async () => {
  const fault = vi.fn();
  const { runtime, market } = engine({ continuousEligible: () => true, persistentMarketRecovery: true, automation: false, sessionFault: fault });
  runtime.start();
  await sample();
  for (let i = 0; i < 5; i++) {
    now += 31_000;
    market.mockRejectedValueOnce(new FuturesPublicError("depth", "timeout"));
    await sample();
    expect(runtime.status.latched).toBe(false);
    expect(runtime.sessionReady(now)).toBe(false);
  }
  now += 31_000;
  market.mockRejectedValueOnce(new FuturesPublicError("depth", "upstream", 429));
  await sample();
  const calls = market.mock.calls.length;
  await sample();
  expect(market.mock.calls).toHaveLength(calls);
  now += 300_000;
  const current = market.getMockImplementation()!;
  market.mockImplementationOnce(async (symbol) => {
    const input = await current(symbol);
    return { ...input, terms: { ...input.terms, observedAt: now } };
  });
  await sample();
  expect(runtime.sessionReady(now)).toBe(true);
  expect(fault).not.toHaveBeenCalled();
  expect(ledger.openCount).toBe(0);
});

it("waits for guarded Futures catalogue evidence to return without faulting or parking the product", async () => {
  let symbols = ["SOLUSDT"];
  const unavailable = vi.fn(() => true);
  const fault = vi.fn();
  const { runtime, market } = engine({ persistentMarketRecovery: true, continuousEligible: () => true, plans: [],
    guardedResearch: { symbols: () => symbols, maxFundingRate: "0.001", signal: () => undefined },
    onMarketUnavailable: unavailable, sessionFault: fault });
  runtime.start();
  symbols = [];
  await sample();
  expect(runtime.status.mode).toBe("running");
  expect(runtime.sessionReady(now)).toBe(false);
  expect(market).not.toHaveBeenCalled();
  symbols = ["SOLUSDT"];
  await sample();
  expect(runtime.sessionReady(now)).toBe(true);
  expect(unavailable).not.toHaveBeenCalled();
  expect(fault).not.toHaveBeenCalled();
  expect(ledger.openCount).toBe(0);
});

it("opens only a flat parked continuous Futures ledger when its reviewed manifest is absent", () => {
  const input = join(directory, "parked.sqlite");
  const environment = { ARBIX_FUTURES_PAPER: "1", ARBIX_FUTURES_PAPER_AUTOMATION: "1", ARBIX_FUTURES_PAPER_DB: input,
    ARBIX_FUTURES_PAPER_BUDGET: "20" };
  const hooks = { continuousEligible: () => false, portfolio: () => peer, onSample: () => {}, fee };
  expect(() => createFuturesPaperSession({ ...environment, ARBIX_FUTURES_PAPER_BUDGET: "40" }, "20", hooks)).toThrow(/exceed/);
  expect(existsSync(input)).toBe(false);
  const parked = createFuturesPaperSession(environment, "20", hooks)!;
  try {
    expect(parked.runtime.status).toMatchObject({ mode: "stopped", canStart: false, openPositions: 0, latched: false });
    expect(parked.fundingInterval("SOLUSDT", now)).toBeUndefined();
    expect(parked.runtime.ledger.account().budget).toBe("20");
    expect(parked.runtime.risk(now)).toMatchObject({ gross: "0", loss: "0", equity: "20" });
  } finally { parked.database.close(); }
});

it("requires current versioned research evidence for enrolled Futures plans and retains protection on invalidation", async () => {
  let allow = false;
  let invalidate = false;
  const reviewed = { ...plan(), strategy: "research:trend-following@1", stop: "99", takeProfit: "102" };
  const { runtime } = engine({ plans: [reviewed],
    researchDecision: (_key, instrumentId, side, at, entered) => entered ? invalidate ? "exit" : "hold" : !allow ? "unavailable" : {
      instrumentId, at, interval: "1m", strategyId: "trend-following", version: "1", confirmedAt: at - 1, side,
      decision: "conditional", entry: "100", stop: "99", target: "102", reason: "Reviewed fixture", context: [], expectedNet: null, rank: null,
    },
  });
  runtime.start();
  await warm();
  expect(ledger.openCount).toBe(0);
  expect(runtime.watchlist()[0]?.reason).toMatch(/research entry/);
  allow = true;
  await sample();
  expect(position()).toMatchObject({ stop: "99", takeProfit: "102", strategy: "research:trend-following@1" });
  invalidate = true;
  await sample();
  expect(ledger.position(1)).toMatchObject({ exitReason: "research strategy invalidated" });
  expect(ledger.openCount).toBe(0);
});

it("requires explicit Start, honors default-off automation and rejects missing strategy evidence or combined headroom", async () => {
  const { runtime, market } = engine({ automation: false });
  await runtime.refresh();
  expect(market).not.toHaveBeenCalled();
  runtime.start();
  await warm();
  expect(ledger.openCount).toBe(0);
  expect(runtime.watchlist()[0]?.reason).toMatch(/off/);
  await runtime.stop();
  const second = engine({ plans: [{ ...plan(), evidence: undefined }] }).runtime;
  second.start();
  await warm();
  expect(second.watchlist()[0]?.reason).toMatch(/evidence/);
  await second.stop();
  const third = engine().runtime;
  peer.gross = "49";
  third.start();
  await warm();
  expect(ledger.openCount).toBe(0);
  expect(third.watchlist()[0]?.reason).toMatch(/minimum|budget/);
});

it("sizes a fee-inclusive LONG IOC and performs deduplicated partial reduce-only stop exits", async () => {
  const { runtime } = engine();
  askSize = "0.06";
  runtime.start();
  await warm();
  const entry = position();
  expect(entry).toMatchObject({ side: "LONG", quantity: "0.06", initialMargin: "6", fees: "0.006",
    stop: "98", takeProfit: "105", decision: { tier: "NORMAL", leverage: 1 } });
  expect(runtime.risk(now).reserved).toBe("6.0063");
  expect(runtime.watchlist()[0]?.reason).toMatch(/Partial IOC/);
  mark = "97";
  bid = "96.9";
  ask = "97.1";
  bidSize = "0.02";
  await sample();
  expect(position()).toMatchObject({ quantity: "0.04", exitReason: "hard stop-loss" });
  await sample(false);
  expect(position().quantity).toBe("0.04");
  bidSize = "1";
  await sample();
  expect(ledger.openCount).toBe(0);
  expect(ledger.position(entry.id)?.realized).toBe("-0.197814");
  await sample();
  expect(ledger.count).toBe(1);
  expect(ledger.dailyActivity(now)).toMatchObject({ total: 1, losing: 1 });
});

it("uses SHORT mark and ask, accounts for authoritative funding once, and reconciles after a restart", async () => {
  const { runtime: first } = engine({ plans: [plan("SHORT")] });
  first.start();
  await warm();
  const entry = position();
  expect(entry.side).toBe("SHORT");
  const preserved = first.risk(now).reserved;
  await first.stop();
  database.close();
  database = openFuturesPaperDatabase(path);
  ledger = new FuturesPaperLedger(database, "20");
  const { runtime: next } = engine({ plans: [plan("SHORT")] });
  expect(next.status).toMatchObject({ canStart: false, latched: true, canRecover: true });
  expect(next.risk(now).reserved).toBe(preserved);
  expect(() => next.reset()).toThrow(/flat/);
  next.start(true);
  now = fundingAt;
  mark = "95";
  ask = "95.1";
  bid = "94.9";
  await sample();
  expect(position()).toMatchObject({ nextFundingAt: fundingAt, exitReason: "operator recovery" });
  history = [{ time: fundingAt, rate: "0.001", mark: "100" }];
  await sample();
  expect(ledger.openCount).toBe(0);
  const charge = new Decimal(entry.quantity).mul("0.1").toFixed();
  expect(ledger.account().funding).toBe(charge);
  expect(ledger.dailyActivity(now)).toMatchObject({ total: 1, profitable: 1 });
  expect(ledger.recent().find(({ kind }) => kind === "funding")?.net).toBe(charge);
  await next.stop();
  next.reset();
  expect(ledger.account().control).toBe("stopped");
});

it("enforces adaptive requirements and a scoped HIGH approval using integer leverage scenarios", async () => {
  const policy = paperRiskPolicy("50", "2");
  const medium = { ...plan(), requestedTier: "MEDIUM" as const };
  const holder = new FuturesPaperLedger(database, "20");
  // Preserve the same wallet, and cap the policy's NORMAL band at 1 for this sizing case.
  policy.tiers.NORMAL.maxLeverage = 1;
  policy.tiers.MEDIUM.maxLeverage = 2;
  policy.tiers.HIGH.maxLeverage = 4;
  const combined = { ...medium, notional: "12", requestedTier: "HIGH" as const, highApproval: {
    id: "other-instrument", policyVersion: policy.version, instrumentId: "binance:usdm:ETHUSDT" as const,
    strategyId: medium.strategy, expiresAt: start + 100_000,
  } };
  // A larger wallet permits NORMAL, which takes priority over every higher tier.
  const { runtime } = engine({ policy, plans: [combined] });
  runtime.start();
  await warm();
  expect(position().decision).toMatchObject({ tier: "NORMAL", leverage: 1, audit: { highApprovalId: null, eligibleTiers: ["NORMAL", "MEDIUM"] } });
  expect(holder.account().wallet).toBe(ledger.account().wallet);
});

it("admits MEDIUM and explicitly approved HIGH only when the lower leverage cannot fund the protected position", async () => {
  bid = "99.95";
  for (const [budget, tier, expected] of [["8", "MEDIUM", 2], ["4", "HIGH", 4]] as const) {
    database.close();
    database = openFuturesPaperDatabase(join(directory, `${tier}.sqlite`));
    ledger = new FuturesPaperLedger(database, budget);
    const policy = paperRiskPolicy("50", "2");
    policy.tiers.NORMAL.maxLeverage = 1;
    policy.tiers.MEDIUM.maxLeverage = 2;
    policy.tiers.HIGH.maxLeverage = 4;
    const intent = { ...plan(), requestedTier: tier, highApproval: { id: "operator-approval", policyVersion: policy.version,
      instrumentId: "binance:usdm:SOLUSDT" as const, strategyId: plan().strategy, expiresAt: start + 100_000 } };
    const { runtime } = engine({ policy, plans: [intent] });
    runtime.start();
    await warm();
    expect(runtime.watchlist()[0]?.reason).toBe("Paper entry settled.");
    expect(position()?.decision).toMatchObject({ tier, leverage: expected,
      audit: { highApprovalId: tier === "HIGH" ? "operator-approval" : null } });
    await runtime.stop();
  }
});

it("uses take-profit and measured portfolio loss protection as independent exit triggers", async () => {
  const first = engine().runtime;
  first.start();
  await warm();
  mark = "105";
  bid = "104.9";
  ask = "105.1";
  await sample();
  expect(ledger.position(1)).toMatchObject({ exitReason: "take-profit", closedAt: now });
  await first.stop();
  mark = "100";
  bid = "99.9";
  ask = "100";
  const second = engine({ plans: [{ ...plan(), id: "intent-second" }] }).runtime;
  second.start();
  await warm();
  peer.drawdown = "2";
  await sample();
  expect(ledger.position(2)).toMatchObject({ exitReason: "portfolio maximum loss", closedAt: now });
});

it("enforces shared capital partition, conservative correlation limit and original ledger binding", () => {
  expect(() => createFuturesPaperSession({ ARBIX_FUTURES_PAPER: "1", ARBIX_FUTURES_PAPER_DB: path,
    ARBIX_FUTURES_PAPER_MANIFEST: "unused.json", ARBIX_FUTURES_PAPER_BUDGET: "21" }, "30",
  { portfolio: () => peer, onSample: () => undefined, fee })).toThrow(/combined/i);
  const { runtime: futures } = engine();
  const spotDb = openSpotPaperDatabase(join(directory, "spot.sqlite"));
  try {
    const spot = new SpotPaperRuntime(new SpotPaperLedger(spotDb, "30"), {
      readOnly: false, automation: false, symbols: ["SOL"], fees: () => undefined, strategies: createSpotStrategies(),
    });
    const portfolio = new PaperTerminalPortfolio(spot, futures, database, "50", "2", spotDb, "25");
    expect(portfolio.projection(now).paperOverview?.risk).toMatchObject({ budget: "50", correlatedLimit: "25", available: "50" });
    expect(portfolio.guardSpot("24", "0.1", now)).toBeNull();
    expect(portfolio.guardSpot("26", "0.1", now)).toMatch(/exposure/i);
    expect(() => new PaperTerminalPortfolio(undefined, futures, database, "50", "2", undefined)).toThrow(/original portfolio/);
  } finally { spotDb.close(); }
});

it("projects isolated liquidation and preserves a bounded debit in an adverse SHORT move", async () => {
  const { runtime } = engine({ plans: [plan("SHORT")] });
  runtime.start();
  await warm();
  expect(liquidationPrice("LONG", new Decimal(100), new Decimal("0.1"), new Decimal(10), "0.005", "0.001")).toBeNull();
  expect(runtime.value(position(), now).liquidationPrice).toBeTruthy();
  mark = "400";
  bid = "399";
  ask = "401";
  await sample();
  expect(ledger.openCount).toBe(0);
  expect(ledger.recent()[0]?.kind).toBe("liquidation");
  expect(new Decimal(ledger.account().wallet).gt(0)).toBe(true);
});

it("exposes real ledger data and protected lifecycle through the existing API, including flat equity and limits", async () => {
  const { runtime, market } = engine();
  const portfolio = new PaperTerminalPortfolio(undefined, runtime, database, "50", "2", undefined);
  const app = buildApiApp(undefined, undefined, undefined, undefined, portfolio);
  try {
    expect(terminalLaunchEnvironment({ ARBIX_FUTURES_PAPER: "1" }, true).ARBIX_FUTURES_PAPER).toBe("0");
    expect((await app.inject("/terminal")).json()).toMatchObject({ spot: null, futures: { balance: "20" },
      futuresControl: { mode: "stopped" }, paperOverview: { equity: [], risk: { budget: "20" } } });
    const start = { method: "POST" as const, url: "/terminal/control/start?product=usdm", payload: {} };
    expect((await app.inject({ ...start, headers: { host: "outside.test" } })).statusCode).toBe(403);
    expect(market).not.toHaveBeenCalled();
    expect((await app.inject({ ...start, headers: { host: "127.0.0.1:5173" } })).statusCode).toBe(200);
    await warm();
    portfolio.observe(now);
    const projection = portfolio.projection(now, 0);
    expect(projection.paperOverview?.equity).toHaveLength(1);
    expect(projection.positions?.rows[0]).toMatchObject({ product: "usdm", side: "LONG", quantity: "0.12" });
    expect(portfolio.projection(now, 0, "spot").positions?.total).toBe(0);
    const scoped = (await app.inject("/terminal?offset=0&product=usdm")).json();
    expect(scoped.workspace).toMatchObject({ product: "usdm", equity: [{ at: now }], monthlyRealized: scoped.futures.realizedPnl });
    const local = (await app.inject({ url: "/terminal?product=usdm", headers: { "x-arbix-reporting-timezone": "Asia/Dhaka" } })).json();
    expect(local.workspace.monthlyRealized).toBe(scoped.workspace.monthlyRealized);
    expect(local.workspace.days).toContainEqual(expect.objectContaining({
      calendarDate: "2026-12-22", timeZone: "Asia/Dhaka", realizedNetPnl: "-0.012",
    }));
    expect((await app.inject("/terminal/fills?product=usdm")).json().rows).toMatchObject([{ kind: "entry",
      instrumentId: scoped.positions.rows[0].instrumentId, feeAsset: "USDT" }]);
    const stop = await app.inject({ method: "POST", url: "/terminal/control/emergency-stop?product=usdm", payload: {},
      headers: { host: "127.0.0.1:5173" } });
    expect(stop.json()).toMatchObject({ latched: true, openPositions: 1 });
    expect(await portfolio.close()).toMatchObject({ state: "ERROR", unresolvedExecutionCount: 1 });
  } finally { await app.close(); }
});

it("normalizes public REST depth and mark without private requests and validates settled funding", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(start);
  try {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.host).toBe("fapi.binance.com");
      if (url.pathname.endsWith("/exchangeInfo")) return Response.json({ symbols: [{ symbol: "SOLUSDT", baseAsset: "SOL",
        quoteAsset: "USDT", marginAsset: "USDT", status: "TRADING", contractType: "PERPETUAL", orderTypes: ["MARKET"], filters: [
          { filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "5000", tickSize: "0.01" },
          ...["LOT_SIZE", "MARKET_LOT_SIZE"].map((filterType) => ({ filterType, minQty: "0.001", maxQty: "12", stepSize: "0.001" })),
          { filterType: "MIN_NOTIONAL", notional: "5" },
        ] }] });
      if (url.pathname.endsWith("/depth")) return Response.json({ T: start, lastUpdateId: 20, bids: [["99.90", "1"]], asks: [["100.00", "1"]] });
      if (url.pathname.endsWith("/premiumIndex")) return Response.json({ symbol: "SOLUSDT", time: start, markPrice: "100",
        lastFundingRate: "0.001", nextFundingTime: fundingAt });
      return Response.json([{ symbol: "SOLUSDT", fundingTime: start, fundingRate: "0.001", markPrice: "99" }]);
    });
    const data = binanceFuturesPaperData(new Map([["SOLUSDT", { symbol: "SOLUSDT", source: "reviewed fixture",
      observedAt: start, maxNotional: "50", maintenance: "0.005", maxLeverage: 6, fundingIntervalMs: interval }]]), fetcher);
    const { signal } = new AbortController();
    expect(await data.market("SOLUSDT", signal)).toMatchObject({ market: { mark: "100", revision: "20" }, terms: { step: "0.001" } });
    expect(await data.funding("SOLUSDT", start, signal)).toEqual([{ time: start, rate: "0.001", mark: "99" }]);
    expect(fetcher).toHaveBeenCalledTimes(4);
    const observation = binanceFuturesPaperData(new Map(), fetcher);
    await expect(observation.market("SOLUSDT", signal)).rejects.toThrow(/bracket/);
    expect(await observation.observe("SOLUSDT", signal)).toMatchObject({ market: { mark: "100" }, rules: { minNotional: "5" } });
    expect(fetcher).toHaveBeenCalledTimes(7);
  } finally { vi.useRealTimers(); }
});
