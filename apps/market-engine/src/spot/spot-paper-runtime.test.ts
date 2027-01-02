import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { Decimal } from "decimal.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { binanceCatalogueFixture } from "../market/binance-catalogue-fixture.js";
import { summarizeCandles } from "../market/market-features.js";
import { ResearchWorkspace } from "../research/research-workspace.js";
import { replayDetail } from "../research/strategy-evidence.js";
import type { PaperDecisionCapture } from "../portfolio/paper-decision-timeline.js";
import { buildApiApp } from "../api/app.js";
import { assertTerminalProductEnvironment, binanceAccountReadAllowed } from "../api/server-config.js";
import { loadSpotFeeConfig } from "../config/spot-fee-config.js";
import { OrderBook } from "../orderbook/order-book.js";
import { MultiCoinOrderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { openFuturesPaperDatabase } from "../futures/futures-paper-ledger.js";
import type { EngineDatabase } from "../persistence/database.js";
import type { SpotMarket } from "../market/market-discovery.js";
import { openSpotPaperDatabase, SpotPaperLedger } from "./spot-paper-ledger.js";
import { fitSpotPartialExit, planSpotEntry, priceSpotFill, spotProfitProtection } from "./spot-paper-pricing.js";
import { paperAdmissionJournal } from "../portfolio/paper-admission-journal.js";
import { SpotPaperRuntime } from "./spot-paper-runtime.js";
import { BinanceChartData } from "../market/binance-chart-data.js";
import { SpotStrategyRegistry, createSpotStrategies, spotRegime, type SpotStrategy } from "./strategies.js";
import { PaperSession } from "../sessions/paper-session.js";
import { PaperTerminalPortfolio } from "../portfolio/paper-terminal-portfolio.js";
import { BinanceReadOnlyAccount } from "../sessions/binance-read-only-account.js";
import { guardedSpotProfile } from "../research/guarded-spot-profile.js";

const market: SpotMarket = { exchange: "binance", symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT", baseAsset: "BTC",
  quoteAsset: "USDT", priceTickSize: "0.01", quantityStepSize: "0.001", minQuantity: "0.001", minNotional: "5" };
const nativeFee = loadSpotFeeConfig({ ARBIX_SPOT_FEES: "standard-estimate" })("binance", market.symbol)!;
const fees = loadSpotFeeConfig({ ARBIX_SPOT_FEES: JSON.stringify([{
  ...nativeFee.record, buy: { ...nativeFee.record.buy, asset: "quote" },
}]) });

it("admits a legal fast Spot lot with cost reserved at the cap and rejects a moving stressed VWAP", () => {
  const input = { market, fee: nativeFee, asks: [{ price: "100", quantity: "5" }], bids: [{ price: "99.95", quantity: "5" }],
    available: new Decimal("10.10"), stopBps: 160, targetBps: 320,
    structuralStop: "99", structuralTarget: "105", fastEntryLimit: "100.03", adaptive: true };
  const { plan } = planSpotEntry(input);
  expect(plan?.fill.average.toFixed()).toBe("100");
  expect(plan?.fill.quantity.toFixed()).toBe("0.1");
  expect(plan?.stress?.gt(0)).toBe(true);
  expect(planSpotEntry({ ...input, structuralTarget: "104", adaptive: false, available: new Decimal("10.01") }).reason)
    .toMatch(/reward-to-risk/);
  expect(planSpotEntry({ ...input, asks: [{ price: "100.02", quantity: "5" }] }).reason).toMatch(/Stressed executable VWAP/);
});
it("isolates experimental paper Spot sizing after fees, stress and sellable lot rounding", () => {
  const input = { market, fee: nativeFee, asks: [{ price: "100", quantity: "5" }], bids: [{ price: "99.95", quantity: "5" }],
    available: new Decimal("10.01"), stopBps: 160, targetBps: 320, structuralStop: "99", structuralTarget: "104",
    fastEntryLimit: "100.03", adaptive: false };
  expect(planSpotEntry(input).reason).toMatch(/reward-to-risk/);
  expect(planSpotEntry({ ...input, experimentalRR: "0.75" }).plan?.stress?.lte("0.30")).toBe(true);
  expect(planSpotEntry({ ...input, experimentalRR: "0.75", bids: [] }).plan).toBeNull();
});
let directory: string;
let database: EngineDatabase;
let runtime: SpotPaperRuntime | undefined;
let ledger: SpotPaperLedger;
let sequence = 0;
const discover = vi.fn(async () => [market, { ...market, symbol: "ADA/USDT", exchangeSymbol: "ADAUSDT", baseAsset: "ADA" }]);
const manager = new MultiCoinOrderBookManager();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
  directory = mkdtempSync(join(tmpdir(), "arbix-spot-paper-"));
  database = openSpotPaperDatabase(join(directory, "spot.sqlite"));
  ledger = new SpotPaperLedger(database, "50");
  sequence = 0;
  discover.mockClear();
});

afterEach(async () => {
  try { await runtime?.stopForProcessExit(); } finally {
    runtime = undefined;
    database.close();
    manager.clear();
    vi.useRealTimers();
    rmSync(directory, { recursive: true, force: true });
  }
});

function openRuntime({ readOnly = false, automation = true, capacity = true, feeLookup = fees, chartData }: {
  readOnly?: boolean; automation?: boolean; capacity?: boolean; feeLookup?: typeof fees; chartData?: BinanceChartData;
} = {}, overrides: Partial<ConstructorParameters<typeof SpotPaperRuntime>[1]> = {}) {
  runtime = new SpotPaperRuntime(ledger, { readOnly, automation, symbols: ["BTC"], fees: feeLookup, strategies: createSpotStrategies(),
    discover, manager, chartData, resourceAvailable: () => capacity,
    feed: (markets) => {
      expect(markets.map(({ exchange, symbol }) => [exchange, symbol])).toEqual([["binance", "BTC/USDT"]]);
      const book = new OrderBook();
      manager.register("binance", market.symbol, book);
      return { start: () => manager.setConnectionState("binance", market.symbol, "connected"),
        stop: async () => { manager.remove("binance", market.symbol); } };
    },
    ...overrides,
  });
  return runtime;
}

function depth(bid: string, ask: string, size = "1", askSize = size, observedAt = Date.now()) {
  manager.get("binance", market.symbol)!.loadSnapshot({ updateId: ++sequence,
    bids: [{ price: bid, quantity: size }], asks: [{ price: ask, quantity: askSize },
      { price: new Decimal(ask).plus(1).toFixed(2), quantity: "1" }] }, observedAt);
}

async function rising(lastAskSize = "1") {
  for (let i = 0; i < 8; i++) {
    await vi.advanceTimersByTimeAsync(1_000);
    const price = new Decimal(100).plus(new Decimal(i).mul("0.05"));
    depth(price.toFixed(2), price.plus("0.05").toFixed(2), "1", i === 7 ? lastAskSize : "1");
  }
}

function current() { return runtime!.projection(Date.now(), 0); }
function fills() { return database.connection.prepare("SELECT side, reason, quantity FROM spot_fills ORDER BY id").all(); }

it("rotates a flat Spot subscription on the same runtime and rejects rotation with retained inventory", async () => {
  let next = ["BTC"];
  const opened: string[] = [], closed: string[] = [];
  const lookup = loadSpotFeeConfig({ ARBIX_SPOT_FEES: JSON.stringify([nativeFee.record, { ...nativeFee.record, symbol: "ADA/USDT" }]) });
  const engine = openRuntime({ feeLookup: lookup }, {
    selectSymbols: () => next,
    researchEntries: (id, at) => [{ id, price: "101", strategy: "trend-following", interval: "15m", confirmedAt: at - 1,
      expiresAt: at + 15_000, evidence: "Closed-candle fixture" }],
    feed: ([rule]) => {
      const symbol = rule!.symbol;
      manager.register("binance", symbol, new OrderBook());
      return { start: () => { opened.push(symbol); manager.setConnectionState("binance", symbol, "connected"); },
        stop: async () => { closed.push(symbol); manager.remove("binance", symbol); } };
    },
  });
  await engine.start();
  next = ["ADA"];
  await engine.rotateFlat(next);
  expect(opened).toEqual(["BTC/USDT", "ADA/USDT"]);
  expect(closed).toEqual(["BTC/USDT"]);
  expect(ledger.account().control).toBe("armed");
  next = ["BTC"];
  await engine.rotateFlat(next);
  await rising();
  expect(ledger.openCount).toBe(1);
  next = ["ADA"];
  await engine.rotateFlat(next);
  expect(engine.sessionInstruments()).toEqual(["binance:spot:BTCUSDT"]);
  expect(opened).toHaveLength(3);
});

it("requires original catalogue freshness and restores rules without reconnecting a fresh Spot book", async () => {
  let observedAt = Date.now() - 299_000;
  let markets = [market];
  const engine = openRuntime({}, { continuousRules: () => ({ observedAt, markets }) });
  await engine.start();
  depth("100", "100.01");
  expect(engine.sessionReady(Date.now())).toBe(true);
  await vi.advanceTimersByTimeAsync(1_000);
  engine.refreshSessionRules();
  expect(engine.sessionReady(Date.now())).toBe(false);
  expect(engine.marketIssue(Date.now())).toMatch(/exchangeInfo catalogue unavailable or expired/);
  observedAt = Date.now();
  markets = [];
  engine.refreshSessionRules();
  expect(engine.sessionReady(Date.now())).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  observedAt = Date.now();
  markets = [market];
  engine.refreshSessionRules();
  expect(engine.sessionReady(Date.now())).toBe(true);
  expect(discover).not.toHaveBeenCalled();
  expect(fills()).toEqual([]);
});

it("keeps the protected Spot feed alive while rotating candidates and settles independent positions separately", async () => {
  const ada = { ...market, symbol: "ADA/USDT", baseAsset: "ADA", exchangeSymbol: "ADAUSDT" };
  const eth = { ...market, symbol: "ETH/USDT", baseAsset: "ETH", exchangeSymbol: "ETHUSDT" };
  const opened: string[] = [], closed: string[] = [];
  const quoteFee = fees("binance", market.symbol)!.record;
  const lookup = loadSpotFeeConfig({ ARBIX_SPOT_FEES: JSON.stringify([market, ada, eth].map(({ symbol }) => ({ ...quoteFee, symbol }))) });
  const engine = openRuntime({ feeLookup: lookup }, {
    continuousResearch: true,
    continuousRules: () => ({ observedAt: Date.now(), markets: [market, ada, eth] }),
    researchEntries: (id, at) => [{ id, price: "101", strategy: "trend-following", interval: "15m", confirmedAt: at - 1,
      expiresAt: at + 15_000, evidence: "Closed-candle fixture" }],
    feed: ([rule]) => {
      const symbol = rule!.symbol;
      manager.register("binance", symbol, new OrderBook());
      return { start: () => { opened.push(symbol); manager.setConnectionState("binance", symbol, "connected"); },
        stop: async () => { closed.push(symbol); manager.remove("binance", symbol); } };
    },
  });
  await engine.start();
  await rising();
  const first = ledger.get(market.symbol)!;
  const heldBook = manager.get("binance", market.symbol);
  await engine.rotateCandidates(["ADA", "ETH"]);
  await engine.rotateCandidates(["ETH"]);
  expect(opened).toEqual([market.symbol, ada.symbol, eth.symbol]);
  expect(closed).toEqual([ada.symbol]);
  expect(manager.get("binance", market.symbol)).toBe(heldBook);
  expect(ledger.get(market.symbol)).toEqual(first);
  for (let i = 0; i < 8; i++) {
    await vi.advanceTimersByTimeAsync(1_000);
    depth("100.35", "100.40");
    manager.get("binance", eth.symbol)!.loadSnapshot({ updateId: ++sequence,
      bids: [{ price: "100", quantity: "1" }], asks: [{ price: "100.05", quantity: "1" }] }, Date.now());
  }
  const second = ledger.get(eth.symbol)!;
  expect(ledger.openCount).toBe(2);
  expect(second).toBeTruthy();
  expect(new Decimal(first.costBasis).plus(second.costBasis).lte(ledger.account().budget)).toBe(true);
  const stop = new Decimal(first.stopLoss).toDecimalPlaces(2, Decimal.ROUND_DOWN);
  depth(stop.toFixed(), stop.plus("0.01").toFixed());
  expect(ledger.get(market.symbol)).toBeUndefined();
  expect(ledger.get(eth.symbol)).toEqual(second);
  expect(fills().at(-1)).toMatchObject({ reason: "hard stop-loss" });
});

it("keeps a flat rotation with missing replacement rules closed to entry without latching financial recovery", async () => {
  const engine = openRuntime({}, { continuousRules: () => ({ observedAt: Date.now(), markets: [market] }) });
  await engine.start();
  await engine.rotateFlat(["ADA"]);
  expect(engine.sessionReady(Date.now())).toBe(false);
  expect(engine.marketIssue(Date.now())).toMatch(/rules and fees/);
  expect(engine.status.latched).toBe(false);
  expect(manager.getCount()).toBe(0);
  await engine.stop();
  expect(ledger.account().control).toBe("stopped");
});

it("requires a revalidated structural Spot target and preserves the exact selected tick in the paper ledger", async () => {
  const confirmedAt = Date.now();
  let reviewed = false;
  let limit = "99.99";
  const invalidate = vi.fn();
  const validation = vi.fn(() => reviewed ? null : "Fixture changed before submission.");
  const engine = openRuntime({}, { sessionEntry: () => null, validateGuardedEntry: validation, invalidateGuardedEntry: invalidate,
    researchEntries: (id) => [{ id, price: limit, strategy: "trend-following", interval: "15m", confirmedAt,
      structuralTarget: "104", structuralStop: "99.5", expiresAt: confirmedAt + 60_000, evidence: "Structural fixture" }] });
  await engine.start();
  await rising();
  expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ strategy: "trend-following", confirmedAt }));
  expect(validation).not.toHaveBeenCalled();
  expect(fills()).toHaveLength(0);
  limit = "101";
  await vi.advanceTimersByTimeAsync(1_000);
  depth("100.35", "100.40");
  expect(validation).toHaveBeenCalledWith(expect.objectContaining({ side: "BUY", target: "104", price: expect.any(Decimal) }));
  expect(fills()).toHaveLength(0);
  reviewed = true;
  await vi.advanceTimersByTimeAsync(1_000);
  depth("100.35", "100.40");
  expect(fills()).toHaveLength(1);
  expect(ledger.get(market.symbol)).toMatchObject({ takeProfit: "104" });
});

it("commits one reviewed Spot entry through the session and drains it with the existing fee-aware executor", async () => {
  const confirmedAt = Date.now();
  let session: PaperSession;
  const engine = openRuntime({}, {
    sessionEntry: (at) => session.blockEntry(at), onEntry: () => session.entryCommitted(),
    sessionFault: (reason) => session.disconnected(reason),
    decisionSession: () => session.auditSession, decisionSessionId: () => session.auditId,
    researchEntries: (id) => [{ id, price: "101", strategy: "trend-following", interval: "1m", confirmedAt,
      expiresAt: confirmedAt + 60_000, evidence: "Reviewed paper fixture", reason: "Fixture confirmed directional EMA." }],
  });
  session = new PaperSession(engine, undefined, () => null, async () => {});
  try {
    session.start({ maxTrades: 1 });
    await vi.advanceTimersByTimeAsync(0);
    await rising();
    expect(session.snapshot()).toMatchObject({ state: "DRAINING", entries: 1, openPositions: 1 });
    expect(fills()).toMatchObject([{ side: "buy" }]);
    const receipt = database.connection.prepare("SELECT payload FROM spot_research_fill_receipts").pluck().get() as string;
    expect(JSON.parse(receipt)).toMatchObject({ decisionSessionId: session.auditId, reason: "Fixture confirmed directional EMA.",
      entryAudit: { confirmation: confirmedAt, timeframe: "1m", signal: null, book: { bids: expect.any(Array) },
        risk: { loss: expect.any(String) } } });
    depth("100.35", "100.40");
    await vi.advanceTimersByTimeAsync(1000);
    expect(fills()).toMatchObject([{ side: "buy" }, { side: "sell", reason: "session drain" }]);
    expect(session.snapshot()).toMatchObject({ state: "SAFE_TO_EXIT", entries: 1, openPositions: 0 });
  } finally { await session.halt(false); }
});

it("settles a protected Spot take-profit while new entries are paused", async () => {
  const confirmedAt = Date.now();
  let session: PaperSession;
  const engine = openRuntime({}, { sessionEntry: (at) => session.admitEntry(at), onEntry: () => session.entryCommitted(),
    researchEntries: (id) => [{ id, price: "101", strategy: "trend-following", interval: "1m", confirmedAt,
      expiresAt: confirmedAt + 60_000, evidence: "Reviewed paper fixture" }] });
  session = new PaperSession(engine, undefined, () => null, async () => {});
  try {
    session.start({});
    await rising();
    expect(ledger.openCount).toBe(1);
    session.setEntriesPaused(true);
    expect(session.admitEntry(Date.now())).toMatch(/paused/);
    depth("104", "104.05");
    expect(fills()).toMatchObject([{ side: "buy" }, { side: "sell", reason: "take-profit" }]);
    expect(session.snapshot()).toMatchObject({ state: "RUNNING", entriesPaused: true, entries: 1, openPositions: 0 });
  } finally { await session.halt(false); }
});

it("admits a smaller fee-adjusted ETH lot and persists a deduplicated execution diagnosis", async () => {
  const eth = { ...market, symbol: "ETH/USDT", exchangeSymbol: "ETHUSDT", baseAsset: "ETH", quantityStepSize: "0.0001", minQuantity: "0.0001" };
  const fee = loadSpotFeeConfig({ ARBIX_SPOT_FEES: "standard-estimate" });
  const asks = [{ price: "1568.11", quantity: "1" }], bids = [{ price: "1568.10", quantity: "1" }];
  const input = { market: eth, fee: fee("binance", eth.symbol)!, asks, bids, available: new Decimal(12),
    stopBps: 100, targetBps: 200 };
  const fixed = planSpotEntry({ ...input, adaptive: false });
  expect(fixed).toMatchObject({ plan: null, reason: "Stressed exit loss exceeds the Spot ceiling." });
  const smaller = planSpotEntry({ ...input, adaptive: true });
  expect(smaller.attempts.length).toBeLessThanOrEqual(8);
  expect(smaller.plan!.fill.quantity.lt("0.0076")).toBe(true);
  expect(smaller.plan!.stress!.lte("0.30")).toBe(true);
  expect(smaller.plan!.net!.gte("0.01")).toBe(true);
  const unfunded = planSpotEntry({ ...input, available: new Decimal(4), adaptive: true });
  expect(unfunded.plan).toBeNull();
  expect(unfunded.reason).toMatch(/notional/i);
  const shallow = planSpotEntry({ ...input, bids: [{ price: "1568.10", quantity: "0.0001" }], adaptive: true });
  expect(shallow.plan).toBeNull();
  expect(shallow.reason).toMatch(/Current exit: .*notional|Current exit: .*partial/i);

  database.close();
  const path = join(directory, "adaptive-guarded.sqlite");
  database = openSpotPaperDatabase(path, "integrated");
  ledger = new SpotPaperLedger(database, "20");
  const journal = paperAdmissionJournal(database);
  const confirmedAt = Date.now() - 1;
  const engine = openRuntime({ feeLookup: fee }, {
    symbols: ["ETH"], continuousRules: () => ({ observedAt: Date.now(), markets: [eth] }),
    sessionEntry: () => null,
    guardedResearch: () => ({ receipt: "spot-catalogue-2026-12-25T00-00-00-000Z.receipts.json", sha256: "a".repeat(64) }),
    admissionEvidence: journal.record,
    researchEntries: (id) => [{ id, price: "1568.11", strategy: "trend-following", interval: "15m", confirmedAt,
      expiresAt: confirmedAt + 60_000, evidence: "Confirmed ETH fixture" }],
    feed: () => {
      manager.register("binance", eth.symbol, new OrderBook());
      return { start: () => manager.setConnectionState("binance", eth.symbol, "connected"),
        stop: async () => { manager.remove("binance", eth.symbol); } };
    },
  });
  await engine.start();
  for (let index = 1; index <= 8; index++) {
    await vi.advanceTimersByTimeAsync(1000);
    manager.get("binance", eth.symbol)!.loadSnapshot({ updateId: index, bids, asks });
  }
  expect(fills()).toEqual([expect.objectContaining({ quantity: smaller.plan!.fill.quantity.toFixed(), side: "buy" })]);
  expect(paperAdmissionJournal(database).recent()).toEqual([expect.objectContaining({ confirmation: confirmedAt,
    reason: "Paper entry settled.", detail: expect.objectContaining({ interval: "15m" }) })]);
  const diagnostic = vi.fn(() => ({}));
  journal.record({ product: "spot", instrument: "binance:spot:ETHUSDT", strategy: "research:trend-following@1",
    confirmation: confirmedAt, at: Date.now(), reason: "Paper entry settled.", detail: diagnostic });
  expect(diagnostic).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  manager.get("binance", eth.symbol)!.loadSnapshot({ updateId: 9,
    bids: [{ price: "1600", quantity: "1" }], asks: [{ price: "1600.01", quantity: "1" }] });
  expect(fills()).toMatchObject([{ side: "buy" }, { side: "sell" }]);
  expect(ledger.openCount).toBe(0);
  expect(ledger.guardedEvidence(1).position.dust?.quantity).toBeDefined();
  expect(ledger.researchDust).toBe("0");
  const cash = ledger.account().cash;
  await engine.stop();
  runtime = undefined;
  database.close();
  database = openSpotPaperDatabase(path, "integrated");
  ledger = new SpotPaperLedger(database, "20");
  expect(ledger.account()).toMatchObject({ cash, control: "stopped" });
  expect(ledger.researchDust).toBe("0");
  expect(paperAdmissionJournal(database).recent()).toHaveLength(1);
});

it("requires reviewed Spot research evidence and consumes a confirmed candle only once", async () => {
  let reviewed = false;
  let invalidate = false;
  const confirmedAt = Date.now();
  const engine = openRuntime({}, {
    researchManaged: () => true,
    researchEntries: (id) => reviewed ? [{ id, price: "101", strategy: "trend-following", interval: "1m", confirmedAt,
      expiresAt: confirmedAt + 60_000, evidence: "Reviewed paper fixture" }] : [],
    researchDecision: () => invalidate ? "exit" : "hold",
  });
  await engine.start();
  await rising();
  expect(fills()).toEqual([]);
  reviewed = true;
  await vi.advanceTimersByTimeAsync(1000);
  depth("100.35", "100.40");
  expect(ledger.get(market.symbol)).toMatchObject({ strategyId: "research:trend-following@1", researchAt: confirmedAt });
  invalidate = true;
  await vi.advanceTimersByTimeAsync(1000);
  depth("100.35", "100.40");
  expect(fills()).toMatchObject([{ side: "buy" }, { side: "sell", reason: "research strategy invalidated" }]);
  invalidate = false;
  await vi.advanceTimersByTimeAsync(1000);
  depth("100.35", "100.40");
  expect(fills()).toHaveLength(2);
});

it("clears Spot watchlist levels when the supporting evidence expires or the session stops", async () => {
  const confirmedAt = Date.now();
  const expiry = confirmedAt + 9_000;
  const engine = openRuntime({}, { entryGuard: () => "Risk denied.", researchManaged: () => true,
    researchEntries: (id) => [{ id, price: "101", strategy: "breakout", interval: "1m", confirmedAt,
      expiresAt: expiry, evidence: "Fixture breakout" }] });
  await engine.start();
  await rising();
  expect(engine.journal(Date.now()).watchlist[0]).toMatchObject({ entryLevel: "101", expiresAt: expiry });
  expect(engine.journal(expiry).watchlist[0]).toMatchObject({ entryLevel: null, stopLoss: null, takeProfit: null,
    reason: "Spot market evidence expired." });
  await engine.stop();
  expect(engine.journal(Date.now()).watchlist[0]).toMatchObject({ entryLevel: null, stopLoss: null, takeProfit: null,
    reason: "Spot engine stopped." });
});

it.each(["standalone", "integrated"] as const)("settles %s guarded Spot through recovery with base fees and sub-grid dust", async (scope) => {
  const profile = guardedSpotProfile({ ARBIX_GUARDED_SPOT_RESEARCH_DIR: directory }, false)!;
  expect(() => guardedSpotProfile({ ...profile.environment }, false)).toThrow(/exclusive/);
  expect(() => guardedSpotProfile({ ARBIX_GUARDED_SPOT_RESEARCH_DIR: directory }, true)).toThrow(/Development/);
  const normalPath = database.path;
  database.close();
  expect(() => openSpotPaperDatabase(normalPath, true)).toThrow(/another application/);
  const path = profile.environment.ARBIX_SPOT_PAPER_DB;
  const application = scope === "integrated" ? "integrated" : true;
  const strategy = scope === "integrated" ? "smc" : "breakout";
  database = openSpotPaperDatabase(path, application);
  ledger = new SpotPaperLedger(database, "20");
  const confirmedAt = Date.now();
  const proof = { receipt: "spot-catalogue-2026-12-22T12-00-00-000Z.receipts.json", sha256: "1".repeat(64) };
  let session: PaperSession;
  let gateAllowed = false;
  const engine = openRuntime({ feeLookup: () => nativeFee }, {
    sessionEntry: (at) => session.blockEntry(at), onEntry: () => session.entryCommitted(),
    entryGuard: () => gateAllowed ? null : "Portfolio risk denied.",
    guardedResearch: () => proof,
    researchEntries: (id) => [{ id, price: "101", strategy, interval: "1m", confirmedAt,
      expiresAt: confirmedAt + 60_000, evidence: "Deterministic confirmation-time strategy fixture" }],
  });
  session = new PaperSession(engine, undefined, () => null, async () => {}, Date.now,
    { maxMinutes: 4, maxEntries: 3, prepare: async () => {}, evidenceTotals: () => engine.researchEvidenceTotals() });
  try {
    session.start({ durationMinutes: 1, maxTrades: 1 });
    await vi.advanceTimersByTimeAsync(0);
    await rising();
    expect(fills()).toEqual([]);
    gateAllowed = true;
    await vi.advanceTimersByTimeAsync(1000);
    depth("100.35", "100.40", "1", "0.115");
    expect(ledger.guardedEvidence(1).position).toMatchObject({ strategyId: `research:${strategy}@1`, guardedResearch: proof });
    expect(session.snapshot()).toMatchObject({ state: "DRAINING", entries: 1, openPositions: 1 });
    depth("100.35", "100.40", "0.06");
    expect(ledger.openCount).toBe(1);
    expect(ledger.closedResults().closed).toBe(0);
    await session.halt(true);
    expect(session.snapshot().state).toBe("RECOVERY_REQUIRED");
  } finally { await session.halt(false); }
  database.close();
  expect(() => openSpotPaperDatabase(path)).toThrow(/another application/);
  expect(() => openSpotPaperDatabase(path, scope === "integrated" ? true : "integrated")).toThrow(/another application/);
  database = openSpotPaperDatabase(path, application);
  ledger = new SpotPaperLedger(database, "20");
  expect(ledger.openCount).toBe(1);
  const recovery = openRuntime({ feeLookup: () => nativeFee }, { guardedResearch: () => undefined });
  await recovery.start(true);
  depth("100.35", "100.40");
  expect(ledger.openCount).toBe(0);
  const { position, fills: evidence } = ledger.guardedEvidence(1);
  expect(position.dust).toMatchObject({ quantity: "0.000885", step: "0.001" });
  expect(evidence).toMatchObject([{ side: "buy", fee_asset: "BTC", depthReceipt: { partial: true } },
    { side: "sell", fee_asset: "USDT", depthReceipt: { partial: true } },
    { side: "sell", fee_asset: "USDT", depthReceipt: { partial: false } }]);
  expect(ledger.dailyActivity(Date.now()).realizedNetPnl).toBe(position.realized);
  await recovery.stop(true);
  database.close();
  database = openSpotPaperDatabase(path, application);
  ledger = new SpotPaperLedger(database, "20");
  expect(ledger.guardedEvidence(1).position).toEqual(position);
  expect(ledger.closedResults()).toEqual({ closed: 1, net: position.realized });
});

it("keeps independent guarded Spot research runnable without private Futures account evidence", () => {
  const profile = guardedSpotProfile({ ARBIX_GUARDED_SPOT_RESEARCH_DIR: directory }, false)!;
  const guardedEnvironment: NodeJS.ProcessEnv = profile.environment;
  expect(guardedEnvironment).toMatchObject({ ARBIX_SPOT_PAPER: "1", ARBIX_SPOT_PAPER_AUTOMATION: "1",
    ARBIX_SPOT_PAPER_DB: join(directory, "spot-research.sqlite"), ARBIX_MARKET_SYMBOLS: "BTC",
    ARBIX_SPOT_PAPER_BUDGET: "20", ARBIX_SPOT_FEES: "standard-estimate" });
  expect(guardedEnvironment.ARBIX_FUTURES_PAPER).toBeUndefined();
  expect(guardedEnvironment.ARBIX_BINANCE_ACCOUNT_READ_ONLY).toBeUndefined();
  expect(binanceAccountReadAllowed(guardedEnvironment, false)).toBe(false);
  const spot = openRuntime();
  const portfolio = new PaperTerminalPortfolio(spot, undefined, database, "50", "2", database, "50", true);
  expect(portfolio.paperBalances(Date.now())).toEqual({ spot: "50", usdm: null });
  expect(portfolio.sessionPreflight(Date.now())).toBeNull();
  expect(portfolio.guardSpot("1", "0.1", Date.now())).toBeNull();
});

it("sizes fee-inclusive IOC fills on the legal grid and leaves any buy base fee out of inventory", () => {
  const partial = priceSpotFill("buy", market, nativeFee, [{ price: "100", quantity: "0.0739" }], new Decimal("12"))!;
  expect(partial.partial).toBe(true);
  expect(partial.quantity.toFixed()).toBe("0.073");
  expect(partial.fee).toMatchObject({ asset: "BTC", amount: "0.000073" });
  expect(partial.input.toFixed()).toBe("7.3");
  const quote = priceSpotFill("buy", market, fees("binance", market.symbol)!,
    [{ price: "100", quantity: "1" }], new Decimal("10"))!;
  expect(quote.quantity.toFixed()).toBe("0.099");
  expect(quote.input.toFixed()).toBe("9.9099");
  expect(priceSpotFill("buy", market, nativeFee, [{ price: "100", quantity: "1" }], new Decimal("4"))).toBeNull();
});

it("registers independent strategies, rejects duplicate versions and isolates a failing evaluation", () => {
  const registry = new SpotStrategyRegistry();
  const base = createSpotStrategies().get("spot-trend", "1")!;
  const fail: SpotStrategy = { ...base, id: "faulty", enter: () => { throw new Error("fixture strategy failure"); } };
  registry.register(fail);
  registry.register(base);
  expect(() => registry.register(base)).toThrow(/duplicate/);
  const features = spotRegime(["100", "100.40"].map((value) => new Decimal(value)), new Decimal(5), new Decimal(40));
  expect(features).toMatchObject({ trend: "bullish", volatility: "low", liquidity: "adequate", volume: "unavailable" });
  expect(registry.entries("BTC/USDT", 1_000, features)).toEqual([expect.objectContaining({ id: base.id })]);
  expect(registry.entries("BTC/USDT", 60_000, features)).toEqual([]);
  expect(registry.entries("BTC/USDT", 1_000, { ...features, liquidity: "thin" })).toEqual([]);
});

it("only starts on explicit control and reports estimates, fills, fees and settled take-profit independently", async () => {
  const spot = openRuntime();
  expect(spot.status).toMatchObject({ mode: "stopped", canStart: true });
  expect(discover).not.toHaveBeenCalled();
  await spot.start();
  await rising("0.08");
  const bought = current();
  expect(bought.futures).toBeNull();
  expect(bought.total.realizedPnl).toBe("0");
  expect(bought.total.unrealizedPnl).not.toBeNull();
  expect(bought.positions?.rows[0]).toMatchObject({ quantity: "0.08", paper: { strategy: "Spot trend following",
    state: "open", costBasis: "8.040032", realizedPnl: "0", fees: "0.008032", exitedAt: null } });
  expect(fills()).toEqual([{ side: "buy", reason: "partial entry IOC", quantity: "0.08" }]);
  await vi.advanceTimersByTimeAsync(1_000);
  depth("103", "103.05");
  const sold = current();
  expect(sold.positions?.rows[0]).toMatchObject({ quantity: "0", paper: {
    state: "closed", costBasis: "0", realizedPnl: "0.191728", detail: "take-profit", exitedAt: Date.now(),
  } });
  expect(sold.spot).toMatchObject({ balance: "50.191728", equity: "50.191728", tradingFees: "0.016272", reservedCapital: "0" });
  expect(sold.total).toMatchObject({ realizedPnl: "0.191728", unrealizedPnl: "0" });
  expect(sold.daily).toEqual({ utcDate: "2026-12-22", total: 1, profitable: 1, losing: 0, realizedNetPnl: "0.191728", winRate: "100.00",
    exits: [{ category: "take-profit", closed: 1, net: "0.191728" }] });
  expect(sold.openSummary).toEqual({ count: 0, exitPending: 0, exposure: "0" });
});

it("uses durable UTC sell receipts for daily net while counting each position once on close", async () => {
  await openRuntime().start();
  await rising();
  await vi.advanceTimersByTimeAsync(1_000);
  depth("98.95", "99", "0.06");
  const reduced = current();
  expect(reduced.daily).toMatchObject({ utcDate: "2026-12-22", total: 0, winRate: null, realizedNetPnl: reduced.total.realizedPnl });
  expect(new Decimal(reduced.daily!.realizedNetPnl).isNegative()).toBe(true);
  expect(reduced.openSummary).toMatchObject({ count: 1, exitPending: 1 });
  await runtime!.stop(true);
  const path = database.path;
  // Simulate an existing v1 ledger with real fixture fills before reopening it.
  database.connection.exec("DROP INDEX spot_sell_time; DELETE FROM schema_migrations WHERE version = 2");
  database.close();
  database = openSpotPaperDatabase(path);
  ledger = new SpotPaperLedger(database, "50");
  expect(ledger.dailyActivity(Date.now())).toEqual(reduced.daily);
  vi.setSystemTime(new Date("2026-12-23T00:00:00Z"));
  const reopened = openRuntime();
  expect(reopened.projection(Date.now()).daily).toMatchObject({ utcDate: "2026-12-23", total: 0, realizedNetPnl: "0" });
  expect(reopened.projection(Date.now(), undefined, "America/New_York").daily).toMatchObject({
    calendarDate: "2026-12-22", total: 0, realizedNetPnl: reduced.daily!.realizedNetPnl,
  });
  await reopened.start(true);
  depth("98", "99");
  const after = current();
  const todayOnly = new Decimal(after.total.realizedPnl).minus(reduced.total.realizedPnl).toFixed();
  expect(after.daily).toEqual({ utcDate: "2026-12-23", total: 1, profitable: 0, losing: 1, realizedNetPnl: todayOnly, winRate: "0.00",
    exits: [{ category: "stop-loss", closed: 1, net: after.total.realizedPnl }] });
  expect(ledger.dailyActivity(Date.UTC(2026, 11, 22, 23))).toEqual(reduced.daily);
  expect(ledger.dailyActivity(Date.now(), "America/New_York")).toMatchObject({
    calendarDate: "2026-12-22", total: 1, realizedNetPnl: after.total.realizedPnl,
  });
  expect(ledger.performance(Date.now()).monthlyRealized).toBe(after.total.realizedPnl);
  expect(ledger.fills(0).rows.map(({ kind }) => kind)).toEqual(["sell", "sell", "buy"]);
});

it("saves paper operator caps while flat and uses current Spot net marks for the durable monthly guard", async () => {
  const spot = openRuntime();
  const portfolio = new PaperTerminalPortfolio(spot, undefined, database, "50", "2", database, "50", true);
  const session = new PaperSession(spot, undefined, () => null, async () => {});
  const app = buildApiApp(undefined, spot, undefined, undefined, portfolio, undefined, session);
  try {
    const view = (await app.inject("/terminal/settings")).json();
    expect(view).toMatchObject({ editable: true, balances: { spot: "50", usdm: null }, revision: 0 });
    const headers = { host: "127.0.0.1:5173", origin: "http://127.0.0.1:5173", "content-type": "application/json" };
    const write = { method: "PUT" as const, url: "/terminal/settings", headers, payload: { revision: 0, policy: { ...view.policy, monthlyLoss: "0.001" } } };
    expect((await app.inject(write)).json()).toMatchObject({ revision: 1, policy: { monthlyLoss: "0.001" } });
    await spot.start();
    await rising();
    const unrealized = current().spot.unrealizedPnl;
    expect(new Decimal(unrealized!).lt(0)).toBe(true);
    expect(portfolio.monthly(Date.now())).toMatchObject({ netLoss: new Decimal(unrealized!).neg().toFixed(), tripped: false });
    expect(portfolio.monthlyBlock(Date.now())).toMatch(/loss limit was reached/);
    expect(portfolio.monthly(Date.now())?.tripped).toBe(true);
    expect((await app.inject({ ...write, payload: { ...write.payload, revision: 1 } })).statusCode).toBe(409);
  } finally { await app.close(); }
});

it("uses server-owned Binance snapshots for allocation saves and rejects an expired increase without touching paper balances", async () => {
  const spot = openRuntime({ automation: false });
  const portfolio = new PaperTerminalPortfolio(spot, undefined, database, "50", "2", database, "50", true);
  const session = new PaperSession(spot, undefined, () => null, async () => {});
  const read = vi.fn(async (_product, path) => path === "/sapi/v1/account/apiRestrictions" ? {
    enableReading: true, enableFutures: false, enableMargin: false, enableSpotAndMarginTrading: false,
    enableWithdrawals: false, enableInternalTransfer: false, permitsUniversalTransfer: false, enableVanillaOptions: false,
  } : { accountType: "SPOT", balances: [{ asset: "USDT", free: "12", locked: "8" }] });
  const account = new BinanceReadOnlyAccount(read);
  const app = buildApiApp(undefined, spot, undefined, undefined, portfolio, undefined, session, account);
  const headers = { host: "127.0.0.1:5173", origin: "http://127.0.0.1:5173", "content-type": "application/json" };
  try {
    const { policy } = (await app.inject({ url: "/terminal/settings", headers })).json();
    const update = (amount: string, revision = 0) => app.inject({ method: "PUT", url: "/terminal/settings", headers,
      payload: { revision, policy: { ...policy, binanceSpotAllocation: amount } } });
    expect((await update("10")).json().error).toMatch(/Refresh/);
    expect(read).not.toHaveBeenCalled();
    await account.refresh("spot");
    expect((await update("12.01")).json().error).toMatch(/exceeds fresh/);
    expect((await update("10")).json()).toMatchObject({ revision: 1, balances: { spot: "50" },
      policy: { binanceSpotAllocation: "10", spotBudget: null } });
    vi.setSystemTime(Date.now() + 60_000);
    expect((await update("11", 1)).json().error).toMatch(/Refresh/);
    expect(ledger.account()).toMatchObject({ cash: "50", control: "stopped" });
    expect(read).toHaveBeenCalledTimes(2);
  } finally { await app.close(); }
});

it("keeps terminal-only routes separate and exposes persisted chart overlays while stopped", async () => {
  const spot = openRuntime();
  await spot.start();
  await rising();
  await spot.stop();
  const app = buildApiApp(undefined, spot);
  try {
    const result = await app.inject("/terminal?offset=0&chart=spot-1&interval=1M");
    expect(result.statusCode).toBe(200);
    expect(result.json().chart).toMatchObject({ source: "unavailable", interval: "1M", candles: [],
      overlays: [{ kind: "entry" }, { kind: "sl" }, { kind: "tp" }] });
    expect((await app.inject("/terminal?chart=spot-1&interval=2m")).statusCode).toBe(400);
    expect((await app.inject("/orderbooks")).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/control/start" })).statusCode).toBe(404);
  } finally { await app.close(); }
});

it("shares one bounded Binance history request and fails closed on invalid OHLCV", async () => {
  const time = Date.now();
  const valid = [[time, "100", "102", "99", "101", "44", time + 59_999]];
  const request = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => Response.json(valid))
    .mockImplementationOnce(async () => Response.json([[time, "100", "90", "99", "101", "44", time + 59_999]]));
  const chart = new BinanceChartData(request);
  const signal = new AbortController().signal;
  expect(await chart.get("BTCUSDT", "1m", time)).toBeUndefined();
  const first = chart.get("BTCUSDT", "1m", time, signal);
  expect(chart.get("BTCUSDT", "1m", time, signal)).toBe(first);
  expect(await chart.get("ETHUSDT", "1m", time, signal)).toBeUndefined();
  expect((await first)?.candles[0]).toEqual({ time, open: "100", high: "102", low: "99", close: "101", volume: "44", closeTime: time + 59_999 });
  expect(String(request.mock.calls[0]?.[0])).toContain("data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=90");
  expect(await chart.get("BTCUSDT", "5m", time, signal)).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(2);
});

it("loads Futures trade candles and mark separately, and cancels a pending request on Spot Stop", async () => {
  const time = Date.now();
  const request = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => Response.json([[time, "103", "108", "101", "107", "5", time + 59_999]]))
    .mockImplementationOnce(async () => Response.json({ symbol: "ETHUSDT", markPrice: "106.75", time }))
    .mockImplementationOnce(async (_url, options) => new Promise<Response>((_resolve, reject) => {
      options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason), { once: true });
    }));
  const spot = openRuntime({ chartData: new BinanceChartData(request), automation: false });
  expect(await spot.chart("usdm-ETHUSDT", "1h")).toMatchObject({ source: "unavailable", marketMark: null });
  expect(request).not.toHaveBeenCalled();
  await spot.start();
  const app = buildApiApp(undefined, spot);
  try {
    const chart = (await app.inject("/terminal?chart=usdm-ETHUSDT&interval=1h")).json().chart;
    expect(chart).toMatchObject({ instrumentId: "binance:usdm:ETHUSDT", marketMark: { price: "106.75", time }, candles: [{ close: "107" }] });
    expect(request.mock.calls.map(([url]) => String(url))).toEqual([
      "https://fapi.binance.com/fapi/v1/klines?symbol=ETHUSDT&interval=1h&limit=90",
      "https://fapi.binance.com/fapi/v1/premiumIndex?symbol=ETHUSDT",
    ]);
    expect((await app.inject("/terminal?chart=usdm-BNBUSDT")).statusCode).toBe(400);
    const waiting = spot.chart("usdm-BTCUSDT", "1d");
    await spot.stop();
    expect(request.mock.calls[2]?.[1]?.signal?.aborted).toBe(true);
    expect(await waiting).toMatchObject({ source: "unavailable" });
    expect(fills()).toEqual([]);
  } finally { await app.close(); }
});

it("fails closed on archived product launch settings", () => {
  expect(() => assertTerminalProductEnvironment({ ARBIX_PAPER_03_FUNDING: "bidirectional" })).toThrow(/archived/);
  expect(() => assertTerminalProductEnvironment({ ARBIX_DATABASE_PATH: "old.sqlite" })).toThrow(/archived/);
  expect(() => assertTerminalProductEnvironment({ ARBIX_ENABLE_PAPER_AUTOMATION: "0", ARBIX_SPOT_PAPER: "1" })).not.toThrow();
});

it("holds a continuing trend and exits on regime invalidation inside the stop and target", async () => {
  await openRuntime().start();
  await rising();
  await vi.advanceTimersByTimeAsync(1_000);
  depth("100.60", "100.65");
  expect(current().positions?.rows[0]?.paper?.state).toBe("open");
  await vi.advanceTimersByTimeAsync(1_000);
  depth("101.20", "101.25");
  expect(current().positions?.rows[0]?.paper).toMatchObject({ state: "closed", detail: "strategy exit" });
});

it("retains buy-base fee dust and prevents resetting or trading through an unsellable exit", async () => {
  const spot = openRuntime({ feeLookup: loadSpotFeeConfig({ ARBIX_SPOT_FEES: "standard-estimate" }) });
  await spot.start();
  await rising();
  expect(current().positions?.rows[0]?.quantity).toBe("0.118881");
  await vi.advanceTimersByTimeAsync(1_000);
  depth("103", "103.05");
  expect(current().positions?.rows[0]).toMatchObject({ quantity: "0.000881", paper: { state: "exit pending" } });
  await vi.advanceTimersByTimeAsync(1_000);
  depth("104", "104.05");
  expect(current().positions?.rows[0]?.paper?.detail).toMatch(/Funded order quantity is below the market minimum/);
  expect(fills()).toHaveLength(2);
  await spot.stop();
  expect(spot.status).toMatchObject({ latched: true, canReset: false, openPositions: 1 });
});

it("resizes a partial hard-stop exit, keeps retained basis through restart and recovers exposure before reset", async () => {
  await openRuntime().start();
  await rising();
  expect(current().positions?.rows[0]?.quantity).toBe("0.119");
  await vi.advanceTimersByTimeAsync(1_000);
  depth("98.95", "99", "0.08");
  const reduced = current().positions!.rows[0]!;
  expect(reduced.quantity).toBe("0.051");
  expect(reduced.paper).toMatchObject({ state: "exit pending", detail: "hard stop-loss", costBasis: "5.1255204" });
  expect(fills().at(-1)).toMatchObject({ reason: "hard stop-loss", quantity: "0.068" });
  expect(fills()).toHaveLength(2);
  const path = database.path;
  await runtime!.stop(true);
  expect(manager.getCount()).toBe(0);
  database.close();
  database = openSpotPaperDatabase(path);
  ledger = new SpotPaperLedger(database, "50");
  const reopened = openRuntime();
  expect(current().positions?.rows[0]).toMatchObject({ mark: null, freshness: "unavailable", paper: reduced.paper });
  await expect(reopened.start()).rejects.toThrow(/blocked/);
  expect(() => reopened.reset()).toThrow(/without open inventory/);
  await reopened.start(true);
  await vi.advanceTimersByTimeAsync(1_000);
  depth("99.50", "99.55");
  expect(current().positions?.rows[0]?.paper).toMatchObject({ state: "closed", detail: "hard stop-loss" });
  await reopened.stop();
  expect(reopened.status).toMatchObject({ canStart: false, canReset: true });
  reopened.reset();
  expect(reopened.status.canStart).toBe(true);
  database.connection.prepare("UPDATE spot_fills SET notional = '0.01' WHERE side = 'sell'").run();
  expect(() => new SpotPaperLedger(database, "50")).toThrow(/fill|accounting/);
});

it("persists one Spot profit slice, tightens protection and retains it across disconnect and restart", async () => {
  let trail: string | null = null;
  const review = () => ({ key: "fixture", reason: "Continuation supported", exit: false, trail, evidence: {} });
  const spot = openRuntime({}, { positionStructure: review });
  await spot.start();
  const time = Date.now();
  const fee = fees("binance", market.symbol)!;
  ledger.enter({ symbol: market.symbol, strategyId: "research:trend-following", strategyName: "Trend Following", strategyVersion: "1",
    fee: fee.record, entryPrice: "100", quantity: "0.12", costBasis: "12.012", entryCost: "12.012", proceeds: "0", realized: "0",
    fees: "0.012", stopLoss: "99.5", takeProfit: "103", enteredAt: time, expiresAt: time + 60_000, exitedAt: null,
    exitReason: null, researchInterval: "15m", profit: { initialStop: "99.5", initialQuantity: "0.12", entryFee: "0.012" } },
  { side: "buy", quantity: "0.12", notional: "12", fee: { asset: "USDT", amount: "0.012", quoteValue: "0.012" },
    time, update: ++sequence, session: "fixture", reason: "strategy entry" }, new Decimal("12"));
  await vi.advanceTimersByTimeAsync(1_000);
  depth("101", "101.05", "0.04");
  expect(fills()).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1_000);
  depth("101", "101.05", "0.05");
  expect(ledger.get(market.symbol)).toMatchObject({ quantity: "0.07", exitReason: null, profit: { partialAt: Date.now() } });
  expect(fills().at(-1)).toMatchObject({ reason: "partial take-profit", quantity: "0.05" });
  await vi.advanceTimersByTimeAsync(1_000);
  depth("101", "101.05");
  const breakeven = ledger.get(market.symbol)!.stopLoss;
  expect(new Decimal(breakeven).gt("100.40")).toBe(true);
  trail = "100.75";
  manager.setConnectionState("binance", market.symbol, "disconnected");
  await vi.advanceTimersByTimeAsync(1_000);
  depth("101.50", "101.55");
  expect(ledger.get(market.symbol)?.stopLoss).toBe(breakeven);
  manager.setConnectionState("binance", market.symbol, "connected");
  depth("101.50", "101.55");
  const held = ledger.get(market.symbol)!;
  expect(held).toMatchObject({ stopLoss: "100.75", takeProfit: "103", quantity: "0.07", exitReason: null });
  const path = database.path;
  await spot.stopForProcessExit();
  database.close();
  database = openSpotPaperDatabase(path);
  ledger = new SpotPaperLedger(database, "50");
  expect(ledger.get(market.symbol)).toEqual(held);
  const reopened = openRuntime({}, { positionStructure: review });
  await reopened.resumeMonitoring();
  depth("101.50", "101.55");
  expect(fills()).toHaveLength(2);
  expect(database.connection.prepare("SELECT kind FROM paper_profit_decisions ORDER BY id").pluck().all())
    .toEqual(["structure", "partial", "breakeven", "trailing"]);
  depth("100.74", "100.79");
  expect(fills().at(-1)).toMatchObject({ reason: "hard stop-loss", quantity: "0.07" });
});

it("prices Spot breakeven with rounded quote fees or base debit and excludes unsellable inventory from proceeds", () => {
  const quote = fees("binance", market.symbol)!;
  const baseSell = loadSpotFeeConfig({ ARBIX_SPOT_FEES: JSON.stringify([{ ...quote.record, sell: { ...quote.record.sell, asset: "base" } }]) })(
    "binance", market.symbol)!;
  const allowDust = (remainder: Decimal, step: Decimal) => remainder.lt(step);
  const inventory = new Decimal("0.07"), basis = new Decimal("7.007");
  const quoteProtected = spotProfitProtection(market, quote, inventory, basis, "100.4", allowDust)!;
  const baseProtected = spotProfitProtection(market, baseSell, inventory, basis, "100.4", allowDust)!;
  expect(quoteProtected.breakeven.gt("100.20")).toBe(true);
  expect(baseProtected.breakeven.gt(quoteProtected.breakeven)).toBe(true);
  expect(spotProfitProtection(market, baseSell, inventory, basis, "100.4", () => false)).toBeNull();
  expect(spotProfitProtection(market, quote, new Decimal("0.04"), new Decimal("4"), "100.4", allowDust)).toBeNull();
});

it("caps a profitable split at the stressed remainder and skips a split when both legs cannot meet the minimum", () => {
  const fee = fees("binance", market.symbol)!;
  const bids = [{ price: "103", quantity: "1" }];
  const check = (quantity: string) => {
    const inventory = new Decimal(quantity);
    const proposed = priceSpotFill("sell", market, fee, bids, inventory.div(2))!;
    expect(proposed).toBeTruthy();
    return fitSpotPartialExit({ market, fee, bids, inventory, proposed, anchor: "99.5", capImpact: true, remainingIsDust: () => false });
  };
  expect(check("0.101")?.quantity.toFixed()).toBe("0.05");
  expect(check("0.100")?.quantity.toFixed()).toBe("0.049");
  expect(check("0.099")).toBeNull();
});

it("keeps the PUMP-sized residual below notional pending and identifies the first legal full exit tick", () => {
  const pump: SpotMarket = { ...market, symbol: "PUMP/USDT", exchangeSymbol: "PUMPUSDT", baseAsset: "PUMP",
    quantityStepSize: "1", minQuantity: "1", priceTickSize: "0.000001", marketMaxQuantity: "27987887.15" };
  const fee = loadSpotFeeConfig({ ARBIX_SPOT_FEES: JSON.stringify([{ ...nativeFee.record, symbol: pump.symbol }]) })("binance", pump.symbol)!;
  const inventory = new Decimal("1333.665");
  const reason = vi.fn();
  const sell = (price: string) => priceSpotFill("sell", pump, fee, [{ price, quantity: "107066" }], inventory, false, undefined, reason);
  expect(sell("0.003575")).toBeNull();
  expect(reason).toHaveBeenLastCalledWith(expect.stringMatching(/minNotional: .*5 USDT.*4\.765475 USDT/));
  expect(sell("0.003750")).toBeNull();
  const first = sell("0.003751")!;
  expect(first.quantity.toFixed()).toBe("1333");
  expect(first.notional.toFixed()).toBe("5.000083");
  expect(inventory.minus(first.input).toFixed()).toBe("0.665");
});

it("rejects a borderline partial IOC BUY using the delivered base lot and buffered exit notional", () => {
  const pump: SpotMarket = { ...market, symbol: "PUMP/USDT", exchangeSymbol: "PUMPUSDT", baseAsset: "PUMP",
    quantityStepSize: "1", minQuantity: "1", priceTickSize: "0.000001", marketMaxQuantity: "27987887.15" };
  const fee = loadSpotFeeConfig({ ARBIX_SPOT_FEES: JSON.stringify([{ ...nativeFee.record, symbol: pump.symbol }]) })("binance", pump.symbol)!;
  const size = (quantity: string, adaptive = false) => planSpotEntry({ market: pump, fee, asks: [{ price: "0.003824", quantity }],
    bids: [{ price: "0.003823", quantity: "3000" }], available: new Decimal("12"), stopBps: 160, targetBps: 320, adaptive,
    dustAllowed: (remainder, step) => remainder.lt(step) });
  const rejected = size("1335");
  expect(rejected.plan).toBeNull();
  expect(rejected.reason).toMatch(/Partial IOC rejected before fill.*minNotional.*4\.994751 USDT/);
  expect(rejected.attempts[0]?.stressExit?.notional.toFixed()).toBe("5.005415");
  expect(rejected.attempts[0]?.partialCheck).toMatchObject({ price: "0.003747", netInventory: "1333.665", quantity: "1333", gross: "4.994751" });
  const resized = size("1335", true);
  expect(resized.plan).toBeNull();
  expect(resized.attempts[1]).toMatchObject({ fill: { partial: false }, partialCheck: { price: "0.003747" },
    reason: expect.stringMatching(/Partial IOC rejected before fill/) });
  const accepted = size("1340").plan!;
  expect(accepted.fill.partial).toBe(true);
  expect(accepted.partialCheck).toMatchObject({ netInventory: "1338.66", quantity: "1338", gross: "5.013486" });
});

it("audits previously recorded below-minimum paper inventory and retains its latch and accounting until a legal sell", async () => {
  database.close();
  database = openSpotPaperDatabase(join(directory, "retained.sqlite"), "integrated");
  ledger = new SpotPaperLedger(database, "20");
  const time = Date.now();
  ledger.saveControl("armed");
  const receipt = { receipt: "spot-catalogue-2026-12-22T12-00-00-000Z.receipts.json", sha256: "1".repeat(64) };
  ledger.enter({ symbol: market.symbol, strategyId: "research:breakout@1", strategyName: "Breakout", strategyVersion: "1",
    fee: nativeFee.record, entryPrice: "100.4", quantity: "0.051948", costBasis: "5.2208", entryCost: "5.2208", proceeds: "0",
    realized: "0", fees: "0.0052208", stopLoss: "98", takeProfit: "104", enteredAt: time, expiresAt: time + 60_000, exitedAt: null,
    exitReason: null, researchAt: time, researchInterval: "1m", guardedResearch: { ...receipt, conditionalPrice: "100.4", evidence: "fixture" } },
  { side: "buy", quantity: "0.052", notional: "5.2208", fee: { amount: "0.000052", asset: "BTC", quoteValue: "0.0052208" },
    time, update: ++sequence, session: "fixture", reason: "partial entry IOC", proof: { market, bookObservedAt: time,
      levels: [{ price: "100.4", quantity: "0.052" }], partial: true } }, new Decimal("5.2208"));
  const spot = openRuntime({ feeLookup: () => nativeFee }, { continuousResearch: true, guardedResearch: () => receipt });
  await spot.resumeMonitoring();
  expect(() => spot.auditResidualAnalysis(Date.now())).toThrow(/pending exit, fresh synchronized depth/);
  await vi.advanceTimersByTimeAsync(1_000);
  depth("95", "95.05");
  const pending = ledger.get(market.symbol);
  const account = ledger.account();
  spot.auditResidualAnalysis(Date.now());
  const decision = database.connection.prepare("SELECT kind, detail FROM paper_profit_decisions").get() as { kind: string; detail: string };
  expect(decision.kind).toBe("residual-review");
  expect(JSON.parse(decision.detail)).toMatchObject({ blockReason: "below minimum notional", inventory: "0.051948", lot: "0.051",
    exposure: "4.93506", costBasis: "5.2208", realized: "0", maximumTicketAtBid: "4.845", newEntriesBlocked: true });
  expect(ledger.get(market.symbol)).toEqual(pending);
  expect(ledger.account()).toEqual(account);
  expect(spot.availableRisk(Date.now())).toMatchObject({ gross: "5.2208", blocked: true });
  expect(spot.status).toMatchObject({ latched: true, canReset: false, openPositions: 1 });
  expect(fills()).toHaveLength(1);
  const portfolio = new PaperTerminalPortfolio(spot, undefined, database, "50", "2", database);
  expect(() => spot.authorizeResidualQuarantine(Date.now(), (risk, basis) => portfolio.residualQuarantinePreflight(Date.now(), risk, basis),
    () => ({ decisionSessionId: "fixture" }))).toThrow(/Portfolio exposure or loss budget/);
  expect(spot.status).toMatchObject({ mode: "monitoring", latched: true, openPositions: 1 });
  expect(ledger.account()).toEqual(account);
  await vi.advanceTimersByTimeAsync(1_000);
  depth("100", "100.05");
  expect(fills()).toMatchObject([{ side: "buy" }, { side: "sell", reason: "hard stop-loss", quantity: "0.051" }]);
  expect(ledger.guardedEvidence(1).position).toMatchObject({ dust: { quantity: "0.000948" }, realized: "-0.1259" });
});

it("quarantines only reconciled protected residuals, reserves their value and allows an unrelated guarded Spot fill", async () => {
  database.close();
  database = openSpotPaperDatabase(join(directory, "quarantine.sqlite"), "integrated");
  ledger = new SpotPaperLedger(database, "20");
  const time = Date.now();
  ledger.saveControl("armed");
  const receipt = { receipt: "spot-catalogue-2026-12-22T12-00-00-000Z.receipts.json", sha256: "1".repeat(64) };
  const initialFee = fees("binance", market.symbol)!;
  ledger.enter({ symbol: market.symbol, strategyId: "research:breakout@1", strategyName: "Breakout", strategyVersion: "1",
    fee: initialFee.record, entryPrice: "100.4", quantity: "0.06", costBasis: "6.030024", entryCost: "6.030024", proceeds: "0",
    realized: "0", fees: "0.006024", stopLoss: "99", takeProfit: "104", enteredAt: time, expiresAt: time + 60_000, exitedAt: null,
    exitReason: null, researchAt: time, researchInterval: "1m", guardedResearch: { ...receipt, conditionalPrice: "100.4", evidence: "fixture" } },
  { side: "buy", quantity: "0.06", notional: "6.024", fee: { amount: "0.006024", asset: "USDT", quoteValue: "0.006024" },
    time, update: ++sequence, session: "fixture", reason: "strategy entry", proof: { market, bookObservedAt: time,
      levels: [{ price: "100.4", quantity: "0.06" }], partial: false } }, new Decimal("6.030024"));
  const pending = ledger.requestExit(ledger.get(market.symbol)!, "hard stop-loss");
  ledger.exit(pending, { side: "sell", quantity: "0.05", notional: "5", fee: { amount: "0.005", asset: "USDT", quoteValue: "0.005" },
    time, update: ++sequence, session: "fixture", reason: "hard stop-loss", proof: { market, bookObservedAt: time,
      levels: [{ price: "100", quantity: "0.05" }], partial: true } });
  const ada = { ...market, symbol: "ADA/USDT", exchangeSymbol: "ADAUSDT", baseAsset: "ADA" };
  const lookup = loadSpotFeeConfig({ ARBIX_SPOT_FEES: JSON.stringify([initialFee.record, { ...initialFee.record, symbol: ada.symbol }]) });
  let portfolio: PaperTerminalPortfolio;
  const spot = openRuntime({ feeLookup: lookup }, { continuousResearch: true, guardedResearch: () => receipt,
    discoverProtectionRules: async () => [market], continuousRules: () => ({ observedAt: Date.now(), markets: [market, ada] }),
    feed: ([rule]) => {
      const symbol = rule!.symbol;
      manager.register("binance", symbol, new OrderBook());
      return { start: () => manager.setConnectionState("binance", symbol, "connected"), stop: async () => { manager.remove("binance", symbol); } };
    },
    sessionEntry: () => null, entryGuard: (gross, loss, now) => portfolio.guardSpot(gross, loss, now),
    researchEntries: (id, at) => [{ id, price: "101", strategy: "trend-following", interval: "15m", confirmedAt: at - 1,
      expiresAt: at + 30_000, evidence: "fixture" }],
  });
  portfolio = new PaperTerminalPortfolio(spot, undefined, database, "50", "2", database);
  await spot.resumeMonitoring();
  await vi.advanceTimersByTimeAsync(1_000);
  depth("95", "95.05");
  const held = ledger.get(market.symbol)!;
  const account = ledger.account();
  const authorize = () => spot.authorizeResidualQuarantine(Date.now(), (risk, basis) => portfolio.residualQuarantinePreflight(Date.now(), risk, basis),
    () => ({ decisionSession: Date.now(), decisionSessionId: "fixture-scope" }));
  const clearProof = database.connection.prepare("UPDATE spot_research_fill_receipts SET payload=json_set(payload,'$.levels',json('[]')) WHERE fill_id=2");
  const original = database.connection.prepare("SELECT payload FROM spot_research_fill_receipts WHERE fill_id=2").pluck().get() as string;
  clearProof.run();
  expect(authorize).toThrow(/ambiguous execution evidence/);
  expect(ledger.account()).toEqual(account);
  expect(spot.status.latched).toBe(true);
  database.connection.prepare("UPDATE spot_research_fill_receipts SET payload=? WHERE fill_id=2").run(original);
  authorize();
  expect(ledger.get(market.symbol)).toEqual(held);
  expect(ledger.account()).toEqual({ ...account, control: "armed" });
  expect(spot.status).toMatchObject({ openPositions: 1, quarantinedPositions: 1, mode: "running", canReset: false });
  expect(spot.availableRisk(Date.now())).toMatchObject({ gross: "1.005004", loss: "0.95", blocked: false });
  expect(portfolio.guardSpot("49", "0.1", Date.now())).toMatch(/exposure/);
  expect(fills()).toHaveLength(2);
  expect(database.connection.prepare("SELECT kind FROM paper_profit_decisions").pluck().all()).toEqual(["residual-quarantine"]);

  await spot.rotateCandidates(["ADA"]);
  for (let i = 0; i < 8; i++) {
    await vi.advanceTimersByTimeAsync(1_000);
    depth("95", "95.05");
    manager.get("binance", ada.symbol)!.loadSnapshot({ updateId: ++sequence,
      bids: [{ price: "100.39", quantity: "1" }], asks: [{ price: "100.40", quantity: "1" }] }, Date.now());
  }
  expect(ledger.get(ada.symbol)).toBeDefined();
  expect(ledger.get(market.symbol)).toEqual(held);
  expect(fills()).toHaveLength(3);
  await spot.stopForProcessExit();
  expect(spot.status).toMatchObject({ openPositions: 2, latched: true, canReset: false, canStart: false });
});

it.each([["98", "hard stop-loss"], ["104", "take-profit"]])(
  "protects a disconnected Spot position from actual bounded REST depth at %s (%s)", async (bid, reason) => {
    const observation = (value: string, quantity: string, updateId: number, observedAt = Date.now()) => ({ updateId, observedAt,
      bids: [{ price: value, quantity }], asks: [{ price: new Decimal(value).plus("0.05").toFixed(), quantity: "1" }] });
    const request = vi.fn(async () => observation(bid, "0.06", 20, Date.now() - 2_001));
    const spot = openRuntime({}, { feed: () => {
      manager.register("binance", market.symbol, new OrderBook());
      return { start: () => manager.setConnectionState("binance", market.symbol, "connected"),
        stop: async () => { manager.remove("binance", market.symbol); }, protectionDepth: request };
    } });
    await spot.start();
    await rising();
    expect(ledger.openCount).toBe(1);
    spot.managePositions();
    manager.setConnectionState("binance", market.symbol, "disconnected");
    manager.get("binance", market.symbol)!.invalidate();
    const protect = async () => { spot.resyncMarket(Date.now()); await vi.advanceTimersByTimeAsync(0); };
    await protect();
    expect(fills()).toHaveLength(1);
    expect(spot.status.protectionConnectivity?.[0]).toMatchObject({ connection: "disconnected", fallback: "unavailable", degraded: true });
    await vi.advanceTimersByTimeAsync(4_999);
    await protect();
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    request.mockImplementation(async () => observation(bid, "0.06", 20));
    await protect();
    expect(fills()).toMatchObject([{ side: "buy" }, { side: "sell", reason, quantity: "0.06" }]);
    expect(spot.status.protectionConnectivity?.[0]).toMatchObject({ fallback: "fresh", degraded: true, lastFreshAt: Date.now() });
    expect(spot.sessionReady(Date.now())).toBe(false);
    expect(spot.status.latched).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    await protect();
    expect(fills()).toHaveLength(2);
    manager.setConnectionState("binance", market.symbol, "connected");
    sequence = 19;
    depth(bid, new Decimal(bid).plus("0.05").toFixed());
    expect(fills()).toHaveLength(2);
    depth(bid, new Decimal(bid).plus("0.05").toFixed());
    expect(fills()).toMatchObject([{ side: "buy" }, { side: "sell", reason }, { side: "sell", reason, quantity: "0.059" }]);
    expect(ledger.openCount).toBe(0);
  });

it("requires full legal Spot depth at the management deadline and keeps the original protection after reopen", async () => {
  const path = database.path;
  const spot = openRuntime();
  await spot.start();
  await rising();
  const held = ledger.get(market.symbol)!;
  spot.managePositions();
  depth("100.35", "100.40", "0.06");
  expect(fills()).toHaveLength(1);
  spot.sessionDrain("management deadline");
  depth("100.35", "100.40", "0.06");
  expect(fills()).toHaveLength(1);
  expect(ledger.get(market.symbol)).toMatchObject({ quantity: held.quantity, stopLoss: held.stopLoss, takeProfit: held.takeProfit, exitReason: null });
  await spot.stop(true);
  database.close();
  database = openSpotPaperDatabase(path);
  ledger = new SpotPaperLedger(database, "50");
  expect(ledger.account().control).toBe("latched");
  expect(ledger.get(market.symbol)).toMatchObject({ quantity: held.quantity, stopLoss: held.stopLoss, takeProfit: held.takeProfit, exitReason: null });
  const reopened = openRuntime();
  await reopened.resumeMonitoring();
  depth("100.35", "100.40");
  expect(fills()).toHaveLength(1);
});

it("resumes a latched Spot partial exit on new REST depth without replaying the last durable revision", async () => {
  await openRuntime().start();
  await rising();
  await vi.advanceTimersByTimeAsync(1_000);
  depth("98.95", "99", "0.06");
  const used = sequence;
  const path = database.path;
  await runtime!.stop(true);
  database.close();
  database = openSpotPaperDatabase(path);
  ledger = new SpotPaperLedger(database, "50");
  expect(ledger.get(market.symbol)).toMatchObject({ quantity: "0.059", exitReason: "hard stop-loss" });
  let updateId = used;
  const restored = openRuntime({}, { feed: () => {
    manager.register("binance", market.symbol, new OrderBook());
    return { start: () => {}, stop: async () => { manager.remove("binance", market.symbol); },
      protectionDepth: async () => ({ observedAt: Date.now(), updateId,
        bids: [{ price: "98.95", quantity: "1" }], asks: [{ price: "99", quantity: "1" }] }) };
  } });
  await expect(restored.start()).rejects.toThrow(/blocked/);
  await restored.start(true);
  restored.resyncMarket(Date.now());
  await vi.advanceTimersByTimeAsync(5_000);
  expect(fills()).toHaveLength(2);
  expect(restored.status).toMatchObject({ latched: true, openPositions: 1, canStart: false });
  updateId++;
  restored.resyncMarket(Date.now());
  await vi.advanceTimersByTimeAsync(0);
  expect(fills()).toMatchObject([{ side: "buy" }, { side: "sell", reason: "hard stop-loss" },
    { side: "sell", reason: "hard stop-loss", quantity: "0.059" }]);
  await restored.stop();
  expect(restored.status).toMatchObject({ openPositions: 0, latched: true, canStart: false, canReset: true });
});

it("restores the held Spot route and original protection without selling a healthy position during monitoring", async () => {
  await openRuntime().start();
  await rising();
  const held = ledger.get(market.symbol)!;
  await runtime!.stop(true);
  const reconnectStale = vi.fn(() => true);
  const scopedRules = vi.fn(async () => [market]);
  let bid = "100.40";
  const spot = openRuntime({}, { symbols: ["ADA"], continuousRules: () => undefined, discoverProtectionRules: scopedRules,
    trailingStop: () => "100.39", feed: ([rule]) => {
      expect(rule?.symbol).toBe(market.symbol);
      manager.register("binance", market.symbol, new OrderBook());
      return { start: () => {}, stop: async () => { manager.remove("binance", market.symbol); }, reconnectStale,
        protectionDepth: async () => ({ updateId: ++sequence, observedAt: Date.now(),
          bids: [{ price: bid, quantity: "1" }], asks: [{ price: new Decimal(bid).plus("0.01").toFixed(), quantity: "1" }] }) };
    } });
  await spot.resumeMonitoring();
  const protect = async () => { spot.resyncMarket(Date.now()); await vi.advanceTimersByTimeAsync(0); };
  await protect();
  expect(scopedRules).toHaveBeenCalledWith(expect.any(AbortSignal), "BTCUSDT");
  expect(reconnectStale).toHaveBeenCalledWith(market.symbol);
  expect(spot.sessionInstruments()).toEqual(["binance:spot:BTCUSDT"]);
  expect(spot.status).toMatchObject({ mode: "monitoring", latched: true, canStart: false, openPositions: 1 });
  expect(spot.sessionReady(Date.now())).toBe(false);
  expect(ledger.get(market.symbol)).toEqual(held);
  expect(fills()).toHaveLength(1);
  manager.setConnectionState("binance", market.symbol, "connected");
  depth("100.40", "100.45");
  expect(spot.sessionReady(Date.now())).toBe(true);
  expect(ledger.get(market.symbol)).toEqual(held);
  manager.setConnectionState("binance", market.symbol, "disconnected");
  bid = "105";
  await vi.advanceTimersByTimeAsync(5_000);
  await protect();
  expect(fills()).toMatchObject([{ side: "buy" }, { side: "sell", reason: "take-profit" }]);
  expect(ledger.dailyActivity(Date.now()).exits).toMatchObject([{ category: "take-profit", closed: 1 }]);
  expect(spot.status.latched).toBe(true);
});

it.each([{ automation: false }, { capacity: false }])("does not admit a position when automation or processing capacity is off (%j)", async (options) => {
  await openRuntime(options).start();
  await rising();
  expect(fills()).toEqual([]);
});

it("rolls back a failed financial write and durably blocks another Start", async () => {
  const spot = openRuntime();
  await spot.start();
  database.connection.exec(`CREATE TRIGGER reject_fill BEFORE INSERT ON spot_fills
    BEGIN SELECT RAISE(ABORT, 'fixture disk failure'); END;`);
  await rising();
  await vi.advanceTimersByTimeAsync(1);
  expect(spot.status).toMatchObject({ mode: "stopped", latched: true, canStart: false, canReset: false });
  expect(current().spot.balance).toBe("50");
  expect(current().positions?.total).toBe(0);
  const path = database.path;
  database.close();
  database = openSpotPaperDatabase(path);
  ledger = new SpotPaperLedger(database, "50");
  expect(openRuntime().status).toMatchObject({ latched: true, canStart: false });
  expect(fills()).toEqual([]);
});

it("rejects preview and cross-origin Start and keeps legacy and Spot ledgers incompatible", async () => {
  const app = buildApiApp(undefined, openRuntime({ readOnly: true }));
  try {
    expect((await app.inject({ method: "GET", url: "/terminal?offset=0" })).json()).toMatchObject({
      source: "spot-paper", futures: null, spotControl: { readOnly: true, canStart: false },
    });
    const headers = { "content-type": "application/json" };
    expect((await app.inject({ method: "POST", url: "/terminal/control/start", headers, payload: {} })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: "/terminal/control/start", headers: { ...headers, origin: "http://example.org" },
      payload: {} })).statusCode).toBe(403);
    expect(discover).not.toHaveBeenCalled();
    expect(fills()).toEqual([]);
    const path = database.path;
    database.close();
    expect(() => openFuturesPaperDatabase(path)).toThrow(/another application/);
    const retiredPath = join(directory, "retired.sqlite");
    const retired = new Database(retiredPath);
    retired.pragma("application_id = 1095918168");
    retired.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY); INSERT INTO schema_migrations VALUES (4)");
    retired.close();
    expect(() => openSpotPaperDatabase(retiredPath)).toThrow(/another application/);
    expect(() => openFuturesPaperDatabase(retiredPath)).toThrow(/another application/);
    database = openSpotPaperDatabase(path);
    expect(() => new SpotPaperLedger(database, "50.01")).toThrow(/USD 50/);
  } finally {
    await app.close();
  }
});

it.each([["1m","aaaaa"],["3m","iiiii"],["5m","ttttt"],["1m","sssss"]])("routes independent experimental %s %s through scanner, revalidation and guarded Spot settlement without 15m", async (interval, experimentalExits) => {
  database.close();
  database = openSpotPaperDatabase(join(directory, "lanes.sqlite"), "integrated");
  ledger = new SpotPaperLedger(database, "100", false, true, true);
  const start = Date.now();
  const id = "binance:spot:BTCUSDT";
  const template = binanceCatalogueFixture({ product: "spot", eligibility: "all", search: "", page: 1 }).rows[0]!;
  const row = { ...template, id, product: "spot", symbol: "BTCUSDT", quoteAsset: "USDT",
    fee: { source: "Fixture fee", buyTaker: "0.001", sellTaker: "0.001" },
    rules: { ...template.rules, priceTick: "0.01", quantityStep: "0.001", marketQuantityStep: "0.001",
      minQuantity: "0.001", marketMinQuantity: "0.001", marketMinNotional: "5", maxQuantity: "100", marketMaxQuantity: "100" } } as const;
  const catalogue = Object.assign((...args: Parameters<typeof binanceCatalogueFixture>) => binanceCatalogueFixture(...args), { source: "cached" as const, find: () => row, isEligible: () => true });
  const events: PaperDecisionCapture[] = [];
  const series = (interval: "1m" | "5m") => {
    const width = interval === "1m" ? 60_000 : 300_000;
    return summarizeCandles(Array.from({ length: 90 }, (_, i) => {
      const time = start - (90 - i) * width;
      const close = i === 89 ? 100 : 98 + i * 0.01;
      return { time, closeTime: time + width - 1, open: String(close - 0.1), close: String(close),
        high: String(close + 0.65), low: String(close - 0.65), volume: i === 89 ? "400" : "100" };
    }), interval, Date.now(), Date.now(), "cached");
  };
  const workspace = new ResearchWorkspace({ interactive: true, catalogue, experimentalRR: "0.75", experimentalExits,
    strategyAllowed: key => key === "breakout@1",
    continuous: { experimental: true, structureEntries: true, open: () => [], timeline: items => events.push(...items) },
    market: { screen: async page => ({ ...page, rows: [row], total: 1 }),
      detail: async () => ({ ...replayDetail(id, "15m", [], { source: "live", freshness: "fresh", observedAt: Date.now(),
        bestBid: "99.99", bestAsk: "100", spread: "0.01", spreadBps: "1", imbalance: "0.4", bidDepth: "3", askDepth: "1",
        sampleQuantity: "0.1", buySlippageBps: "0", sellSlippageBps: "0", liquidity: "sufficient" }, Date.now()),
        version: 1, ticker: null, openPosition: false }),
      cachedPatternSeries: () => [series("5m")], cachedMinute: () => series("1m"),
      strategyContext: async () => ({ frames: [{ interval: "1h", confirmedAt: start, direction: "bullish", support: "97", resistance: "103.5",
        supportLine: null, resistanceLine: null, pattern: "no confirmed pattern", breakout: undefined, previousDay: null, zones: [] }],
        minute: series("1m") }) } });
  try {
    const engine = openRuntime({}, { continuousResearch: true, experimentalRR: "0.75", sessionEntry: () => null,
      guardedResearch: () => ({ receipt: "spot-catalogue-20261222T120000Z.receipts.json", sha256: "a".repeat(64) }),
      continuousRules: () => ({ observedAt: Date.now(), markets: [market] }),
      researchEntries: (symbol, now) => workspace.integratedSpotEntries(symbol, now),
      validateGuardedEntry: quote => workspace.validateGuardedEntry(quote) });
    await engine.start();
    await rising();
    await workspace.screen();
    const eligible = events.filter(e => e.kind === "pre-admission" && e.summary.includes("eligible for executor"));
    expect(eligible.map(e => e.timeframe).sort(), JSON.stringify(events.filter(e => e.strategy === "breakout@1").map(e => e.summary))).toEqual(["1m","3m","5m"]);
    let next = workspace.guardedSignal(id, Date.now())!;
    for (let i = 0; next.interval !== interval && i < 2; i++) {
      workspace.invalidateGuardedEntry({ id, strategy: "breakout", interval: next.interval, at: Date.now(), confirmedAt: start });
      next = workspace.guardedSignal(id, Date.now())!;
    }
    expect(next.interval).toBe(interval);
    expect(next.signalId).toContain("/" + interval + "/");
    expect(next.entryPolicy?.targetSource.includes("3x closed ATR")).toBe(experimentalExits !== "sssss");
    await vi.advanceTimersByTimeAsync(1000);
    depth("99.99","100","3","1");
    expect(ledger.get(market.symbol)).toMatchObject({ researchInterval: next.interval, strategyId: "research:breakout@1", stopLoss: next.stop, takeProfit: next.target });
    expect(fills()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    depth("105","105.01","3","1");
    expect(fills()).toHaveLength(2);
    expect([...ledger.openPositions()]).toHaveLength(0);
  } finally { await workspace.close(); }
});
