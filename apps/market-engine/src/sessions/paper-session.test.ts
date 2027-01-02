import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildApiApp } from "../api/app.js";
import { assertTerminalProductEnvironment, binanceAccountReadAllowed, continuousPaperEnabled } from "../api/server-config.js";
import { PaperSession } from "./paper-session.js";
import { minimumPaperMemoryBytes, paperHostGate } from "./host-resource-gate.js";
import { guardedIntegratedProfile } from "../research/guarded-integrated-profile.js";
import { continuousResearchProfile, standaloneResearchSessionDefaults } from "../research/continuous-research-profile.js";
import { join, resolve } from "node:path";

function product() {
  let open = 0, latched = false, ready = false;
  let mode: "stopped" | "running" | "recovering" | "monitoring" = "stopped";
  return {
    get status() {
      return { mode, readOnly: false, automation: true, latched, issue: null, openPositions: open,
        canStart: mode === "stopped" && !latched && !open, canRecover: mode === "stopped" && latched && open > 0,
        canReset: mode === "stopped" && latched && !open };
    },
    start: vi.fn((recover = false) => { mode = recover ? "recovering" : "running"; }),
    resumeMonitoring: vi.fn(() => { mode = "monitoring"; }),
    stop: vi.fn(async (emergency = false) => { mode = "stopped"; latched ||= emergency || open > 0; }),
    reset: () => { latched = false; },
    sessionDrain: vi.fn(),
    sessionReady: () => (mode === "running" || mode === "monitoring") && ready,
    open: (count: number) => { open = count; },
    ready: (value = true) => { ready = value; },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

it("continues research after an explicit residual audit without admitting entries or clearing recovery", async () => {
  const spot = product();
  const futures = product();
  const screen = vi.fn(async () => {});
  const refresh = vi.fn(async (_signal: AbortSignal) => {});
  let reviewable = false;
  const audit = vi.fn(() => { if (!reviewable) throw new Error("No verified below-minimum lot."); });
  let resource: string | null = null;
  const session = new PaperSession(spot, futures, () => null, screen, Date.now, undefined, undefined, () => resource,
    { experimental: true, refresh, select: () => ({ spot: true, futures: true }), auditResidualAnalysis: audit });
  try {
    spot.open(1);
    spot.ready();
    await session.halt(true);
    expect(() => session.startResidualAnalysis()).toThrow(/monitoring/);
    session.resumeMonitoring();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(session.snapshot()).toMatchObject({ canStartResidualAnalysis: true, residualAnalysis: false, canReset: false });
    expect(() => session.startResidualAnalysis()).toThrow(/below-minimum/);
    expect(screen).not.toHaveBeenCalled();
    reviewable = true;
    futures.open(1);
    expect(() => session.startResidualAnalysis()).toThrow(/Spot-only/);
    futures.open(0);
    session.startResidualAnalysis();
    const signal = session.publicSignal!;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(refresh).toHaveBeenCalledWith(signal);
    expect(screen).toHaveBeenCalledOnce();
    expect(session.snapshot()).toMatchObject({ state: "MONITORING", marketReady: true, residualAnalysis: true, entries: 0, openPositions: 1,
      canReset: false, canStartResidualAnalysis: false });
    expect(session.admitEntry(Date.now())).toMatch(/closed/);
    expect(() => session.start({})).toThrow(/Start requires/);
    expect(spot.start).not.toHaveBeenCalled();
    expect(futures.start).not.toHaveBeenCalled();
    resource = "RAM guard reached.";
    await vi.advanceTimersByTimeAsync(5_000);
    expect(signal.aborted).toBe(true);
    expect(session.snapshot()).toMatchObject({ state: "MONITORING", residualAnalysis: false, openPositions: 1, issue: resource });
    expect(spot.status.latched).toBe(true);
    expect(screen).toHaveBeenCalledOnce();
  } finally { await session.halt(false); }
});

it("authorizes Spot-only quarantine through a new paper session and counts retained inventory against the position cap", async () => {
  const spot = product(), futures = product();
  const authorize = vi.fn((_at: number, startAudit: () => { decisionSessionId?: string | null }) => {
    expect(startAudit().decisionSessionId).toMatch(/^[a-f0-9-]{36}$/);
    spot.reset();
    spot.start();
  });
  const session = new PaperSession(spot, futures, () => null, async () => {}, Date.now, undefined, {
    limits: () => ({ maxMinutes: 30, maxEntries: 3 }), risk: () => null, entryPacing: () => ({ maxOpen: 2, cooldownMs: 5_000 }),
  }, undefined, { experimental: true, persistentRecovery: true, refresh: async () => {}, select: () => ({ spot: true, futures: true }),
    authorizeResidualQuarantine: authorize, futuresActivationBlocker: () => null });
  try {
    spot.open(1);
    await session.halt(false);
    expect(() => session.startResidualQuarantine()).toThrow(/guarded Spot monitoring/);
    session.resumeMonitoring();
    spot.ready();
    await vi.advanceTimersByTimeAsync(1_000);
    futures.open(1);
    expect(() => session.startResidualQuarantine()).toThrow(/healthy flat Futures/);
    futures.open(0);
    const recoveryId = session.auditId;
    session.startResidualQuarantine();
    expect(session.auditId).not.toBe(recoveryId);
    expect(futures.start).not.toHaveBeenCalled();
    expect(session.snapshot()).toMatchObject({ state: "RUNNING", canReset: false, openPositions: 1, maxTrades: 3 });
    expect(session.admitEntry(Date.now())).toBeNull();
    spot.open(2);
    expect(session.admitEntry(Date.now())).toMatch(/open position limit/);
    spot.open(0);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(futures.start).not.toHaveBeenCalled();
  } finally { await session.halt(false); }
});

it("blocks a new paper session if its audit ID cannot persist but keeps recovery available", async () => {
  const spot = product();
  const record = vi.fn(() => { throw new Error("Audit unavailable."); });
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  const session = new PaperSession(spot, undefined, () => null, async () => {}, Date.now, undefined, undefined, undefined, undefined, record);
  try {
    expect(() => session.start({})).toThrow(/Audit unavailable/);
    expect(spot.start).not.toHaveBeenCalled();
    spot.open(1);
    await session.halt(true);
    session.resumeMonitoring();
    expect(session.auditId).toMatch(/^[a-f0-9-]{36}$/);
    expect(spot.resumeMonitoring).toHaveBeenCalledOnce();
    expect(record.mock.calls).toHaveLength(2);
    expect(warning).toHaveBeenCalledOnce();
  } finally { await session.halt(false); warning.mockRestore(); }
});

it("cuts off new entries, refreshes only open positions, and latches a bounded management drain without safe depth", async () => {
  const spot = Object.assign(product(), { managePositions: vi.fn(), resyncMarket: vi.fn(), protectingOpenPositions: () => spot.status.openPositions > 0 });
  const screen = vi.fn(async () => {});
  const protect = vi.fn(async (_signal: AbortSignal) => {});
  const lifecycle = vi.fn();
  const session = new PaperSession(spot, undefined, () => null, screen, Date.now, undefined, undefined, undefined,
    { experimental: true, refresh: async () => {}, select: () => ({ spot: true, futures: false }), protect, lifecycle });
  spot.ready();
  expect(() => session.start({ durationMinutes: 30, managementMinutes: 16 })).toThrow(/1 to 15/);
  session.start({ durationMinutes: 30, managementMinutes: 1 });
  await vi.advanceTimersByTimeAsync(2_000);
  const { endsAt } = session.snapshot();
  const entrySignal = session.publicSignal!;
  spot.open(1);
  spot.ready(false);
  vi.setSystemTime(endsAt!);
  expect(session.admitEntry(Date.now())).toMatch(/duration/);
  expect(session.snapshot()).toMatchObject({ state: "MANAGING_POSITIONS", entryCutoffAt: endsAt, managementEndsAt: endsAt! + 60_000,
    openPositions: 1, marketReady: false });
  expect(entrySignal.aborted).toBe(true);
  expect(spot.managePositions).toHaveBeenCalledOnce();
  expect(spot.sessionDrain).not.toHaveBeenCalled();
  const screens = screen.mock.calls.length;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(spot.resyncMarket).toHaveBeenCalled();
  expect(protect).toHaveBeenCalled();
  expect(screen).toHaveBeenCalledTimes(screens);
  spot.ready();
  expect(session.snapshot().marketReady).toBe(true);
  expect(session.admitEntry(Date.now())).toMatch(/closed/);
  await vi.advanceTimersByTimeAsync(55_000);
  expect(spot.sessionDrain).toHaveBeenCalledExactlyOnceWith("management deadline");
  expect(protect.mock.calls[0]?.[0].aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(session.snapshot()).toMatchObject({ state: "RECOVERY_REQUIRED", openPositions: 1, canReset: false });
  expect(lifecycle.mock.calls.map(([, summary]) => summary)).toEqual([
    "Session duration reached.", "Entry admission closed. Managing existing positions.",
    "Position management deadline reached. Waiting for a safe executable exit.", "Unresolved exposure retained for reconciliation.",
  ]);
});

it("enforces a combined default ten-position limit and sequential cooldown from durable entry timestamps", async () => {
  const last = Date.now();
  const spot = Object.assign(product(), { lastEntryAt: () => last });
  const futures = product();
  const session = new PaperSession(spot, futures, () => null, async () => {});
  spot.ready(); futures.ready();
  expect(() => session.start({ durationMinutes: 30, managementMinutes: 1 })).toThrow(/continuous guarded/);
  session.start({});
  try {
    await vi.advanceTimersByTimeAsync(1_000);
    expect(session.admitEntry(Date.now())).toMatch(/cooldown/);
    await vi.advanceTimersByTimeAsync(4_000);
    spot.open(6); futures.open(4);
    expect(session.admitEntry(Date.now())).toMatch(/limit/);
    futures.open(3);
    expect(session.admitEntry(Date.now())).toBeNull();
    session.entryCommitted();
    expect(session.admitEntry(Date.now())).toMatch(/cooldown/);
  } finally { await session.halt(false); }
});

it("pauses entry admission through the same-origin API while screening and position recovery continue", async () => {
  const spot = Object.assign(product(), { resyncMarket: vi.fn(), protectingOpenPositions: () => spot.status.openPositions > 0 });
  const futures = Object.assign(product(), { protectingOpenPositions: () => futures.status.openPositions > 0 });
  const screen = vi.fn(async () => {});
  const session = new PaperSession(spot, futures, () => null, screen);
  const app = buildApiApp(undefined, undefined, undefined, undefined, undefined, undefined, session);
  const headers = { host: "127.0.0.1:5173", origin: "http://127.0.0.1:5173", "content-type": "application/json" };
  const post = (action: string, origin = headers.origin) => app.inject({ method: "POST", url: `/terminal/session/${action}`,
    headers: { ...headers, origin }, payload: {} });
  try {
    expect((await post("pause-entries")).statusCode).toBe(409);
    spot.ready(); futures.ready();
    session.start({ durationMinutes: 1 });
    await vi.advanceTimersByTimeAsync(1_000);
    const { endsAt } = session.snapshot();
    spot.open(1); futures.open(1);
    expect((await post("pause-entries", "http://localhost:5174")).statusCode).toBe(403);
    expect((await post("pause-entries")).json()).toMatchObject({ state: "RUNNING", openPositions: 2, entriesPaused: true, endsAt });
    expect((await post("pause-entries")).statusCode).toBe(200);
    expect(session.admitEntry(Date.now())).toMatch(/paused/);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(screen).toHaveBeenCalled();
    expect(spot.resyncMarket).toHaveBeenCalled();
    expect(spot.stop).not.toHaveBeenCalled();
    expect(futures.stop).not.toHaveBeenCalled();
    expect(spot.sessionDrain).not.toHaveBeenCalled();
    expect(futures.sessionDrain).not.toHaveBeenCalled();
    futures.ready(false);
    expect((await post("resume-entries")).statusCode).toBe(409);
    expect(session.snapshot().entriesPaused).toBe(true);
    futures.ready();
    expect(session.admitEntry(Date.now())).toMatch(/paused/);
    expect((await post("resume-entries")).json()).toMatchObject({ entriesPaused: false, openPositions: 2, endsAt });
    expect(session.admitEntry(Date.now())).toBeNull();
    session.setEntriesPaused(true);
    vi.setSystemTime(endsAt!);
    expect(session.admitEntry(Date.now())).toMatch(/duration/);
    expect(session.snapshot()).toMatchObject({ state: "DRAINING", entriesPaused: false });
  } finally { await session.halt(false); await app.close(); }
});

it("keeps reopened monitoring entry-blocked and requires explicit confirmation before either operator drain", async () => {
  const spot = Object.assign(product(), { resyncMarket: vi.fn(), protectingOpenPositions: () => spot.status.openPositions > 0 });
  const screen = vi.fn(async () => {});
  const session = new PaperSession(spot, undefined, () => null, screen);
  const app = buildApiApp(undefined, undefined, undefined, undefined, undefined, undefined, session);
  const headers = { host: "127.0.0.1:5173", origin: "http://127.0.0.1:5173", "content-type": "application/json" };
  const post = (action: string, payload = {}) => app.inject({ method: "POST", url: `/terminal/session/${action}`, headers, payload });
  try {
    spot.ready();
    session.start({});
    await vi.advanceTimersByTimeAsync(1_000);
    spot.open(1);
    expect((await post("stop")).statusCode).toBe(409);
    expect(spot.sessionDrain).not.toHaveBeenCalled();
    await session.halt(true);
    spot.ready(false);
    expect((await post("recover")).statusCode).toBe(409);
    expect((await post("reset")).statusCode).toBe(409);
    expect((await post("monitor")).json()).toMatchObject({ state: "MONITORING", marketReady: false, openPositions: 1 });
    expect((await post("monitor")).statusCode).toBe(409);
    await vi.advanceTimersByTimeAsync(65_000);
    expect(spot.resyncMarket).toHaveBeenCalled();
    expect(spot.sessionDrain).not.toHaveBeenCalled();
    expect(spot.status.latched).toBe(true);
    spot.ready();
    expect(session.snapshot()).toMatchObject({ state: "MONITORING", marketReady: true, canRecover: true, canReset: false });
    expect(session.blockEntry(Date.now())).toMatch(/closed/);
    expect((await post("start")).statusCode).toBe(409);
    expect((await post("recover", { confirmExit: false })).statusCode).toBe(409);
    expect((await post("recover", { confirmExit: true })).json()).toMatchObject({ state: "DRAINING", openPositions: 1 });
    expect(spot.resumeMonitoring).toHaveBeenCalledOnce();
    expect(spot.start).toHaveBeenCalledOnce();
    expect(spot.sessionDrain).toHaveBeenCalledWith("operator recovery");
    expect(screen).not.toHaveBeenCalled();
  } finally { await session.halt(false); await app.close(); }
});

it("keeps a flat continuous preflight handshake retry bounded without creating a financial latch", async () => {
  const spot = product();
  const session = new PaperSession(spot, undefined, () => null, async () => {}, Date.now, undefined, undefined, undefined, {
    refresh: async () => {}, select: () => ({ spot: true, futures: false }),
  });
  session.start({ durationMinutes: 60, maxTrades: 5 });
  await vi.advanceTimersByTimeAsync(59_000);
  expect(session.snapshot().state).toBe("PREFLIGHT");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(spot.stop).toHaveBeenCalledWith(false);
  expect(spot.status.latched).toBe(false);
  expect(session.snapshot()).toMatchObject({ state: "SAFE_TO_EXIT", entries: 0, openPositions: 0 });
});

it("keeps persistent preflight alive beyond 60 seconds, recovers repeatedly and waits again after a later outage", async () => {
  const spot = Object.assign(product(), { marketIssue: () => "Idle candidate has no synchronized depth.", resyncMarket: vi.fn(),
    protectingOpenPositions: () => spot.status.openPositions > 0 });
  let catalogue = false;
  const refresh = vi.fn(async () => {});
  const rotate = vi.fn(() => true);
  const protect = vi.fn(async () => {});
  const screen = vi.fn(async () => {});
  const preflight = vi.fn(() => null);
  const session = new PaperSession(spot, undefined, preflight, screen, Date.now, undefined,
    { limits: () => ({ maxMinutes: null, maxEntries: null }), risk: () => null }, undefined, {
      persistentRecovery: true, experimental: true, refresh, select: () => ({ spot: catalogue, futures: false }), failoverSpot: rotate, protect });
  try {
    session.start({});
    await vi.advanceTimersByTimeAsync(65_000);
    expect(session.snapshot()).toMatchObject({ state: "PREFLIGHT", marketState: "WAITING_FOR_MARKET_DATA", endsAt: null, maxTrades: null });
    expect(spot.start).not.toHaveBeenCalled();
    expect(refresh.mock.calls.length).toBeLessThan(8);
    catalogue = true;
    await vi.advanceTimersByTimeAsync(95_000);
    expect(rotate.mock.calls.length).toBeGreaterThan(1);
    expect(spot.resyncMarket).toHaveBeenCalled();
    expect(session.admitEntry(Date.now())).toMatch(/closed/);
    spot.ready();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(session.snapshot()).toMatchObject({ state: "RUNNING", marketState: "RUNNING", entries: 0, endsAt: null });
    expect(preflight.mock.calls.length).toBeGreaterThanOrEqual(3);
    spot.open(1); spot.ready(false);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(session.snapshot()).toMatchObject({ state: "RUNNING", marketState: "RECONNECTING", openPositions: 1 });
    expect(session.admitEntry(Date.now())).toMatch(/no synchronized depth/);
    expect(spot.sessionDrain).not.toHaveBeenCalled();
    expect(spot.stop).not.toHaveBeenCalled();
    expect(protect).toHaveBeenCalled();
    spot.ready();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(session.snapshot()).toMatchObject({ state: "RUNNING", marketState: "RUNNING" });
    expect(screen).toHaveBeenCalled();
    expect(session.admitEntry(Date.now())).toBeNull();
  } finally { await session.halt(false); }
});

it("accepts a ten-entry session and keeps a distinct ten-position gate in unlimited Manual Stop", async () => {
  for (const maxTrades of [10, undefined]) {
    const spot = product(), futures = product();
    const session = new PaperSession(spot, futures, () => null, async () => {}, Date.now, undefined,
      { limits: () => ({ maxMinutes: null, maxEntries: null }), risk: () => null }, undefined, {
        persistentRecovery: true, experimental: true, refresh: async () => {}, select: () => ({ spot: true, futures: true }) });
    spot.ready(); futures.ready();
    try {
      session.start({ maxTrades });
      await vi.advanceTimersByTimeAsync(1_000);
      spot.open(5); futures.open(5);
      expect(session.admitEntry(Date.now())).toMatch(/Combined open position limit/);
      spot.open(0); futures.open(0);
      for (let i = 0; i < (maxTrades ?? 11); i++) {
        expect(session.admitEntry(Date.now())).toBeNull();
        session.entryCommitted();
        await vi.advanceTimersByTimeAsync(5_000);
      }
      expect(session.snapshot()).toMatchObject(maxTrades ? { entries: 10, state: "SAFE_TO_EXIT", maxTrades: 10 } :
        { entries: 11, state: "RUNNING", maxTrades: null, endsAt: null });
    } finally { await session.halt(false); }
  }
});

function recoveringSpot(exposed = false, replacement = false) {
  const spot = Object.assign(product(), { marketIssue: () => "ETH/USDT Spot depth stale.", resyncMarket: vi.fn() });
  const rotate = vi.fn(() => replacement);
  const refresh = vi.fn(async () => {});
  const screen = vi.fn(async () => {});
  const session = new PaperSession(spot, undefined, () => null, screen, Date.now, undefined, undefined, undefined, {
    refresh, failoverSpot: rotate, select: () => ({ spot: true, futures: false }),
  });
  spot.ready();
  session.start({ durationMinutes: 30, maxTrades: 2 });
  return { spot, session, rotate, refresh, screen, interrupt: async () => {
    await vi.advanceTimersByTimeAsync(2_000);
    spot.open(Number(exposed));
    spot.ready(false);
    expect(session.blockEntry(Date.now())).toMatch(/new entries paused/i);
  } };
}

it("pauses continuous entries immediately and resumes after synchronized Spot evidence", async () => {
  const { session, spot, refresh, screen, interrupt } = recoveringSpot();
  await interrupt();
  expect(session.snapshot()).toMatchObject({ state: "RUNNING", marketReady: false, entries: 0 });
  const calls = screen.mock.calls.length;
  await vi.advanceTimersByTimeAsync(6_000);
  expect(spot.resyncMarket).toHaveBeenCalled();
  expect(refresh.mock.calls.length).toBeGreaterThan(1);
  expect(screen).toHaveBeenCalledTimes(calls);
  spot.ready();
  expect(session.snapshot().marketReady).toBe(false);
  expect(session.blockEntry(Date.now())).toBeNull();
  expect(spot.status.latched).toBe(false);
  expect(session.snapshot().marketReady).toBe(true);
  await session.halt(false);
});

it("tries one eligible flat Spot replacement after recovery and stops cleanly if it fails", async () => {
  const { session, spot, rotate, interrupt } = recoveringSpot(false, true);
  await interrupt();
  await vi.advanceTimersByTimeAsync(40_000);
  expect(rotate).toHaveBeenCalledOnce();
  expect(session.snapshot()).toMatchObject({ state: "RUNNING", marketReady: false });
  await vi.advanceTimersByTimeAsync(31_000);
  expect(rotate).toHaveBeenCalledOnce();
  expect(spot.stop).toHaveBeenCalledWith(false);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
});

it("retains and latches open exposure when bounded market recovery fails without rotating", async () => {
  const { session, spot, rotate, interrupt } = recoveringSpot(true, true);
  await interrupt();
  await vi.advanceTimersByTimeAsync(40_000);
  expect(rotate).not.toHaveBeenCalled();
  expect(spot.stop).toHaveBeenCalledWith(true);
  expect(session.snapshot()).toMatchObject({ state: "RECOVERY_REQUIRED", openPositions: 1, canRecover: true });
});

it("keeps automatic open-position recovery and normal drain active past their former deadlines", async () => {
  const { session, spot, rotate, screen, interrupt } = recoveringSpot(true, true);
  Object.assign(spot, { protectingOpenPositions: () => spot.status.openPositions > 0 && spot.status.mode === "running" });
  await interrupt();
  const scans = screen.mock.calls.length;
  await vi.advanceTimersByTimeAsync(75_000);
  expect(session.snapshot()).toMatchObject({ state: "RUNNING", marketReady: false, canRecover: false });
  expect(screen).toHaveBeenCalledTimes(scans);
  expect(rotate).not.toHaveBeenCalled();
  expect(spot.stop).not.toHaveBeenCalled();
  spot.ready();
  expect(session.blockEntry(Date.now())).toBeNull();
  session.drain();
  spot.ready(false);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(session.snapshot()).toMatchObject({ state: "DRAINING", openPositions: 1, canRecover: false });
  expect(spot.stop).not.toHaveBeenCalled();
  expect(spot.resyncMarket).toHaveBeenCalled();
  spot.open(0);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
});

it("honors the session deadline even during Spot synchronization loss", async () => {
  const { session, spot, rotate, interrupt } = recoveringSpot();
  await interrupt();
  expect(session.blockEntry(session.snapshot().endsAt!)).toMatch(/duration/);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(rotate).not.toHaveBeenCalled();
  expect(spot.stop).toHaveBeenCalledWith(false);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
});

it("opens continuous experimental admission only after manual Start and counts durable settlement separately", async () => {
  const root = resolve("experimental-fixture");
  const env = { ARBIX_CONTINUOUS_RESEARCH_DIR: root };
  const profile = continuousResearchProfile(env, false)!;
  expect(profile.environment.ARBIX_SPOT_PAPER_DB).toMatch(/continuous-research-spot\.sqlite$/);
  expect(profile.environment.ARBIX_FUTURES_PAPER_DB).toMatch(/continuous-research-futures\.sqlite$/);
  expect(() => continuousResearchProfile({ ...env, ARBIX_CONTINUOUS_PAPER: "1" }, false)).toThrow(/exclusive/);
  expect(() => continuousResearchProfile(env, true)).toThrow(/Development/);
  const a = product(); a.ready();
  const settled: string[] = [];
  const cycle = vi.fn(async () => {});
  const session = new PaperSession(a, undefined, () => null, cycle, Date.now, undefined, undefined, undefined, {
    experimental: true, settled: () => settled, refresh: async () => {}, select: () => ({ spot: true, futures: false }),
  });
  expect(a.start).not.toHaveBeenCalled();
  session.start({ durationMinutes: 60 });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(session.snapshot()).toMatchObject({ state: "RUNNING", experimental: true, entries: 0, settled: { completed: 0 } });
  a.open(1); session.entryCommitted();
  expect(session.snapshot().settled?.completed).toBe(0);
  settled.push("0.25"); a.open(0);
  expect(session.snapshot().settled).toEqual({ completed: 1, wins: 1, losses: 0, net: "0.25" });
  a.open(1); session.entryCommitted();
  settled.push("-0.1"); a.open(0);
  expect(session.snapshot()).toMatchObject({ state: "RUNNING", entries: 2, settled: { completed: 2, wins: 1, losses: 1, net: "0.15" } });
  await session.halt(false);
});

it("accepts only the selected isolated standalone guarded profile without unlocking approved or private profiles", () => {
  const state = resolve("standalone-fixture", "state");
  const directory = join(state, "continuous-guarded-research");
  const env = { ARBIX_PRODUCTION_STATE: state, ARBIX_CONTINUOUS_RESEARCH_DIR: directory, ARBIX_SPOT_FEES: "standard-estimate" };
  const profile = continuousResearchProfile(env, true, state)!;
  expect(profile.environment).toMatchObject({
    ARBIX_PRODUCTION_STATE: state,
    ARBIX_SPOT_PAPER_DB: join(directory, "continuous-research-spot.sqlite"),
    ARBIX_FUTURES_PAPER_DB: join(directory, "continuous-research-futures.sqlite"),
    ARBIX_FUTURES_PAPER_MANIFEST: join(directory, "futures-research.json"),
    ARBIX_SPOT_PAPER_BUDGET: "20",
    ARBIX_FUTURES_PAPER_BUDGET: "20",
  });
  expect(continuousResearchProfile({ ARBIX_PRODUCTION_STATE: state }, true)).toBeUndefined();
  expect(() => continuousResearchProfile(env, true)).toThrow(/exclusive/);
  expect(() => continuousResearchProfile(env, true, resolve("foreign-state"))).toThrow(/exclusive/);
  for (const extras of [
    { ARBIX_CONTINUOUS_RESEARCH_DIR: join(state, "database") },
    { ARBIX_SPOT_PAPER_DB: join(state, "database", "spot.sqlite") },
    { ARBIX_FUTURES_PAPER_MANIFEST: join(state, "config", "futures.json") },
    { ARBIX_READ_ONLY_PREVIEW: "1" },
    { ARBIX_BINANCE_ACCOUNT_READ_ONLY: "1" },
    { ARBIX_CONTINUOUS_PAPER: "1" },
  ]) expect(() => continuousResearchProfile({ ...env, ...extras }, true, state)).toThrow(/exclusive/);
  expect(binanceAccountReadAllowed({ ...env, ARBIX_BINANCE_ACCOUNT_READ_ONLY: "1" }, true)).toBe(false);
  expect(() => continuousPaperEnabled({ ARBIX_CONTINUOUS_PAPER: "1", ARBIX_SPOT_PAPER: "1", ARBIX_SPOT_PAPER_AUTOMATION: "1" },
    true)).toThrow(/Development-only/);
  expect(() => assertTerminalProductEnvironment({ ...env, ARBIX_LIVE_TRADING: "1" })).toThrow(/Live trading is locked/);
});

it("keeps standalone research at the saved 60-minute and five-entry caps while Futures stays parked", async () => {
  const spot = product(), futures = product();
  spot.ready();
  const refresh = vi.fn(async () => {});
  const screen = vi.fn(async () => {});
  const session = new PaperSession(spot, futures, () => null, screen, Date.now, undefined,
    { limits: () => ({ maxMinutes: 60, maxEntries: 5 }), risk: () => null }, undefined,
    { experimental: true, refresh, select: () => ({ spot: true, futures: false, issue: "Futures parked." }) });
  expect(session.snapshot()).toMatchObject({ state: "STOPPED", experimental: true, liveEnabled: false, limits: { maxMinutes: 60, maxEntries: 5 } });
  expect(() => session.start({ durationMinutes: 120, maxTrades: 5 })).toThrow(/60/);
  expect(() => session.start({ durationMinutes: 60, maxTrades: 6 })).toThrow(/5/);
  expect(refresh).not.toHaveBeenCalled();
  expect(spot.start).not.toHaveBeenCalled();
  session.start({ durationMinutes: 60, maxTrades: 5 });
  await vi.advanceTimersByTimeAsync(8000);
  const running = session.snapshot();
  expect(running).toMatchObject({ state: "RUNNING", issue: "Futures parked.", maxTrades: 5 });
  expect(running.endsAt! - running.startedAt!).toBe(60 * 60_000);
  expect(refresh).toHaveBeenCalled();
  expect(screen).toHaveBeenCalled();
  expect(futures.start).not.toHaveBeenCalled();
  for (let i = 0; i < 5; i++) session.entryCommitted();
  expect(session.snapshot()).toMatchObject({ state: "DRAINING", entries: 5 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
});

it.each([30, 60, 120, null])("allows standalone guarded duration %s with the default five-entry cap", async (minutes) => {
  const spot = product();
  spot.ready();
  const session = new PaperSession(spot, undefined, () => null, async () => {}, Date.now, undefined,
    { limits: () => standaloneResearchSessionDefaults, risk: () => null }, undefined,
    { experimental: true, refresh: async () => {}, select: () => ({ spot: true, futures: false }) });
  try {
    session.start({ durationMinutes: minutes });
    await vi.advanceTimersByTimeAsync(1_000);
    const status = session.snapshot();
    expect(status).toMatchObject({ state: "RUNNING", maxTrades: 5, liveEnabled: false });
    expect(status.endsAt).toBe(minutes === null ? null : status.startedAt! + minutes * 60_000);
    if (minutes === null) {
      vi.setSystemTime(Date.now() + 121 * 60_000);
      expect(session.admitEntry(Date.now())).toBeNull();
    }
  } finally { await session.halt(false); }
});

it("isolates the integrated profile and refuses mixed modes before opening any ledger", () => {
  const env = { ARBIX_GUARDED_INTEGRATED_RESEARCH_DIR: resolve("fixture-guarded"), ARBIX_GUARDED_RESEARCH_SPOT: "BTC",
    ARBIX_GUARDED_RESEARCH_FUTURES: "XAUT" };
  const profile = guardedIntegratedProfile(env, false)!;
  expect(profile).toMatchObject({ spot: "BTCUSDT", futures: "XAUTUSDT", maxMinutes: 3, maxEntries: 1,
    environment: { ARBIX_SPOT_PAPER_BUDGET: "20", ARBIX_FUTURES_PAPER_BUDGET: "20" } });
  expect(profile.environment.ARBIX_SPOT_PAPER_DB).not.toBe(profile.environment.ARBIX_FUTURES_PAPER_DB);
  expect(() => guardedIntegratedProfile(env, true)).toThrow(/exclusive Development/);
  for (const extras of [{ ARBIX_SPOT_PAPER_DB: "approved.sqlite" }, { ARBIX_READ_ONLY_PREVIEW: "1" }, { ARBIX_BINANCE_ACCOUNT_READ_ONLY: "1" }]) {
    expect(() => guardedIntegratedProfile({ ...env, ...extras }, false)).toThrow(/exclusive Development/);
  }
});

it("samples resource pressure at most once per second and requires sustained high CPU", () => {
  let at = 0, available = minimumPaperMemoryBytes, idle = 0;
  const cpu = vi.fn(() => ({ total: at, idle }));
  const gate = paperHostGate(() => at, () => available, cpu);
  expect(gate.snapshot()).toMatchObject({ availableBytes: available, cpuPercent: null, observedAt: 0 });
  gate.check();
  expect(cpu).toHaveBeenCalledOnce();
  for (at = 1000; at <= 10000; at += 1000) expect(gate.check()).toBeNull();
  expect(gate.check()).toMatch(/85%/);
  at += 1000;
  idle = 500;
  expect(gate.check()).toBeNull();
  available--;
  at += 1000;
  expect(gate.check()).toMatch(/1.5 GiB/);
});

it("blocks integrated Start under low RAM, rechecks preflight before either product starts, and drains on resource pressure", async () => {
  const a = product(), b = product();
  let capacity: string | null = "Low RAM.";
  let terms: string | null = null;
  const prepare = vi.fn(async () => { terms = "Fresh bracket expired during Spot preflight."; });
  const session = new PaperSession(a, b, () => terms, async () => {}, Date.now,
    { prepare, maxMinutes: 3, maxEntries: 1, integrated: true, evidenceTotals: () => ({ closed: 0, net: "0", dustBtc: "0" }) },
    { limits: () => ({ maxMinutes: 2, maxEntries: 4 }), risk: () => null }, () => capacity);
  expect(() => session.start({})).toThrow(/explicit duration and entry limit/);
  expect(() => session.start({ durationMinutes: 2, maxTrades: 4 })).toThrow(/entry count/);
  expect(() => session.start({ durationMinutes: 3, maxTrades: 1 })).toThrow(/duration/);
  expect(() => session.start({ durationMinutes: 2, maxTrades: 1 })).toThrow(/Low RAM/);
  expect(prepare).not.toHaveBeenCalled();
  capacity = null;
  session.start({ durationMinutes: 2, maxTrades: 1 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot()).toMatchObject({ state: "STOPPED", issue: terms, research: { integrated: true } });
  expect(a.start).not.toHaveBeenCalled();
  expect(b.start).not.toHaveBeenCalled();
  terms = null;
  prepare.mockImplementation(async () => {});
  a.ready(); b.ready();
  session.start({ durationMinutes: 2, maxTrades: 1 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot().state).toBe("RUNNING");
  b.open(1);
  capacity = "Low RAM.";
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot()).toMatchObject({ state: "DRAINING", openPositions: 1, issue: capacity });
  b.open(0);
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot()).toMatchObject({ state: "SAFE_TO_EXIT", entries: 0 });
});
it("requires manual preflight then counts committed entries across products and drains immediately at the limit", async () => {
  const a = product(), b = product(), screen = vi.fn(async () => {});
  const session = new PaperSession(a, b, () => null, screen);
  expect(session.snapshot().state).toBe("STOPPED");
  expect(a.start).not.toHaveBeenCalled();
  expect(session.start({ maxTrades: 1 }).state).toBe("PREFLIGHT");
  expect(() => session.start({})).toThrow(/Start/);
  a.ready();
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.blockEntry(Date.now())).toMatch(/closed/);
  b.ready();
  await vi.advanceTimersByTimeAsync(2000);
  expect(screen).toHaveBeenCalledTimes(1);
  expect(session.blockEntry(Date.now())).toBeNull();
  a.open(1);
  session.entryCommitted();
  expect(session.snapshot()).toMatchObject({ state: "DRAINING", entries: 1, openPositions: 1 });
  expect(session.blockEntry(Date.now())).toMatch(/closed/);
  expect(a.sessionDrain).toHaveBeenCalledOnce();
  expect(b.sessionDrain).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1000);
  expect(a.stop).not.toHaveBeenCalled();
  a.open(0);
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
});

it("keeps continuous Spot on its existing limits when flat Futures has no mandatory evidence", async () => {
  const spot = product(), futures = product();
  spot.ready();
  const refresh = vi.fn(async (_signal: AbortSignal) => {}), screen = vi.fn(async () => {});
  const session = new PaperSession(spot, futures, () => null, screen, Date.now, undefined, undefined, undefined, {
    refresh, select: () => ({ spot: true, futures: false, issue: "Futures parked." }),
  });
  expect(refresh).not.toHaveBeenCalled();
  expect(() => session.start({ durationMinutes: 15 })).toThrow(/30, 60, 120/);
  session.start({ durationMinutes: 30 });
  await vi.advanceTimersByTimeAsync(3000);
  const state = session.snapshot();
  expect(state).toMatchObject({ state: "RUNNING", continuous: true, maxTrades: null, issue: "Futures parked." });
  expect(state.endsAt! - state.startedAt!).toBe(1_800_000);
  expect(futures.start).not.toHaveBeenCalled();
  session.entryCommitted();
  session.entryCommitted();
  await vi.advanceTimersByTimeAsync(6000);
  expect(session.blockEntry(Date.now())).toBeNull();
  expect(screen.mock.calls.length).toBeGreaterThan(1);
  const signal = session.publicSignal!;
  expect(session.blockEntry(state.endsAt!)).toMatch(/duration/);
  await vi.advanceTimersByTimeAsync(1000);
  expect(signal.aborted).toBe(true);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
});

it("parks only flat Futures and retains the existing shared caps and recovery for exposure", async () => {
  const spot = product(), futures = product();
  spot.ready(); futures.ready();
  const session = new PaperSession(spot, futures, () => null, async () => {}, Date.now, undefined,
    { limits: () => ({ maxMinutes: null, maxEntries: 1 }), risk: () => null }, undefined,
    { refresh: async () => {}, select: () => ({ spot: true, futures: true }) });
  expect(() => session.start({ maxTrades: 2 })).toThrow(/entry count/);
  session.start({});
  await vi.advanceTimersByTimeAsync(2000);
  futures.open(1);
  expect(session.futuresUnavailable("Missing reviewed bracket.")).toBe(false);
  futures.open(0);
  expect(session.futuresUnavailable("Missing reviewed bracket.")).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(futures.stop).toHaveBeenCalledWith(false);
  expect(session.blockEntry(Date.now())).toBeNull();
  session.entryCommitted();
  expect(session.snapshot().state).toBe("DRAINING");
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
});

it("joins Futures to an already started guarded session only after recovered evidence and synchronization", async () => {
  const spot = product(), futures = product();
  spot.ready();
  let blocker: string | null = "Reviewed Futures catalogue unavailable.";
  const session = new PaperSession(spot, futures, () => null, async () => {}, Date.now, undefined, undefined, undefined, {
    experimental: true, persistentRecovery: true, refresh: async () => {},
    select: () => ({ spot: true, futures: false, issue: blocker ?? undefined }),
    futuresActivationBlocker: () => blocker,
  });
  try {
    await vi.advanceTimersByTimeAsync(5_000);
    expect(futures.start).not.toHaveBeenCalled();
    session.start({});
    await vi.advanceTimersByTimeAsync(8_000);
    expect(futures.start).not.toHaveBeenCalled();
    expect(session.snapshot()).toMatchObject({ state: "RUNNING", issue: blocker });
    expect(session.admitEntry(Date.now(), "spot")).toBeNull();
    expect(session.admitEntry(Date.now(), "usdm")).toMatch(/parked/);
    blocker = null;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(futures.start).toHaveBeenCalledOnce();
    expect(session.admitEntry(Date.now(), "spot")).toBeNull();
    expect(session.admitEntry(Date.now(), "usdm")).toMatch(/synchronization/);
    futures.ready();
    blocker = "Futures risk unavailable.";
    await vi.advanceTimersByTimeAsync(6_000);
    expect(session.admitEntry(Date.now(), "usdm")).toMatch(/synchronization/);
    blocker = null;
    await vi.advanceTimersByTimeAsync(6_000);
    expect(session.admitEntry(Date.now(), "usdm")).toBeNull();
    expect(session.snapshot()).toMatchObject({ state: "RUNNING", issue: null, entries: 0 });
  } finally { await session.halt(false); }
});

it("backs off unsuccessful Futures warmup and leaves Spot ready until explicit Stop", async () => {
  const spot = product(), futures = product();
  spot.ready();
  const session = new PaperSession(spot, futures, () => null, async () => {}, Date.now, undefined, undefined, undefined, {
    experimental: true, persistentRecovery: true, refresh: async () => {},
    select: () => ({ spot: true, futures: false }), futuresActivationBlocker: () => null,
  });
  try {
    session.start({});
    await vi.advanceTimersByTimeAsync(4_000);
    expect(futures.start).toHaveBeenCalledOnce();
    expect(session.admitEntry(Date.now(), "usdm")).toMatch(/synchronization/);
    await vi.advanceTimersByTimeAsync(64_000);
    expect(futures.stop).toHaveBeenCalledOnce();
    expect(futures.start).toHaveBeenCalledOnce();
    expect(session.snapshot()).toMatchObject({ state: "RUNNING", marketReady: true });
    expect(session.admitEntry(Date.now(), "spot")).toBeNull();
    await session.halt(false);
    await vi.advanceTimersByTimeAsync(35_000);
    expect(futures.start).toHaveBeenCalledOnce();
    expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
  } finally { await session.halt(false); }
});

it("enforces duration at admission, rejects bad preflight, and handles a Stop during preflight", async () => {
  const a = product();
  let issue: string | null = "Risk proof unavailable.";
  const session = new PaperSession(a, undefined, () => issue, async () => {});
  expect(() => session.start({ durationMinutes: 0 })).toThrow(/duration/);
  expect(() => session.start({ durationMinutes: 1 })).toThrow(/Risk/);
  expect(a.start).not.toHaveBeenCalled();
  issue = null;
  session.start({ durationMinutes: 1 });
  session.drain();
  await vi.advanceTimersByTimeAsync(0);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
  a.ready();
  session.start({ durationMinutes: 1 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.blockEntry(session.snapshot().endsAt!)).toMatch(/duration/);
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
});

it("locks both products on disconnect and requires explicit reduce-only recovery and reset", async () => {
  const a = product(), b = product();
  const session = new PaperSession(a, b, () => null, async () => {});
  a.ready(); b.ready();
  session.start({});
  await vi.advanceTimersByTimeAsync(1000);
  b.open(1);
  session.disconnected("Synchronized market data lost.");
  expect(session.blockEntry(Date.now())).toMatch(/closed/);
  await vi.advanceTimersByTimeAsync(0);
  expect(session.snapshot()).toMatchObject({ state: "RECOVERY_REQUIRED", canRecover: true, openPositions: 1 });
  expect(() => session.start({})).toThrow();
  expect(() => session.reset()).toThrow();
  session.recover();
  expect(b.start).toHaveBeenLastCalledWith(true);
  expect(a.start).toHaveBeenCalledTimes(1);
  b.open(0);
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot()).toMatchObject({ state: "RECOVERY_REQUIRED", canReset: true });
  session.reset();
  expect(session.snapshot().state).toBe("STOPPED");
});

it("applies saved session caps and drains without emergency when the operator monthly guard trips", async () => {
  const a = product();
  let risk: string | null = null;
  const session = new PaperSession(a, undefined, () => null, async () => {}, Date.now, undefined,
    { limits: () => ({ maxMinutes: 2, maxEntries: 3 }), risk: () => risk });
  expect(session.canEditPolicy()).toBe(true);
  expect(() => session.start({ durationMinutes: 3 })).toThrow(/duration/);
  a.ready();
  expect(session.start({}).maxTrades).toBe(3);
  expect(session.canEditPolicy()).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot().endsAt! - session.snapshot().startedAt!).toBe(120_000);
  a.open(1);
  risk = "UTC monthly boundary reached.";
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot()).toMatchObject({ state: "DRAINING", openPositions: 1, issue: risk });
  expect(a.sessionDrain).toHaveBeenCalledOnce();
  expect(a.stop).not.toHaveBeenCalled();
  a.open(0);
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
  expect(a.stop).toHaveBeenCalledWith(false);
});

it("keeps emergency and hung drain fail-closed", async () => {
  const a = product(), b = product();
  const session = new PaperSession(a, b, () => null, async () => {});
  a.ready(); b.ready();
  session.start({});
  await vi.advanceTimersByTimeAsync(1000);
  a.open(1);
  session.drain();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(session.snapshot()).toMatchObject({ state: "RECOVERY_REQUIRED", canRecover: true, openPositions: 1 });
  await session.halt(true, "Emergency Stop.");
  expect(b.stop).toHaveBeenLastCalledWith(true);
  expect(session.snapshot().issue).toBe("Emergency Stop.");
});

it("guards the canonical loopback control and leaves live credentials and preview Start locked", async () => {
  const a = product();
  const session = new PaperSession(a, undefined, () => null, async () => {});
  const live = buildApiApp(undefined, undefined, undefined, undefined, undefined, undefined, session);
  const preview = buildApiApp();
  const post = { method: "POST" as const, url: "/terminal/session/start", payload: { maxTrades: 2 } };
  try {
    expect(() => assertTerminalProductEnvironment({ ARBIX_LIVE_TRADING: "1" })).toThrow(/locked/);
    expect((await preview.inject(post)).statusCode).toBe(409);
    expect((await live.inject({ ...post, headers: { host: "localhost", origin: "https://outside.example" } })).statusCode).toBe(403);
    expect((await live.inject({ ...post, headers: { host: "localhost" } })).json()).toMatchObject({ state: "PREFLIGHT", maxTrades: 2 });
    expect(a.start).toHaveBeenCalledOnce();
  } finally {
    await session.halt(false);
    await live.close();
    await preview.close();
  }
});

it("requires bounded manual research Start and blocks feeds until cancellable catalogue preparation succeeds", async () => {
  const spot = product();
  const prepare = vi.fn<(signal: AbortSignal) => Promise<void>>().mockRejectedValueOnce(new Error("Stale catalogue"))
    .mockImplementationOnce((signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))))
    .mockResolvedValueOnce(undefined);
  const session = new PaperSession(spot, undefined, () => null, async () => {}, Date.now,
    { maxMinutes: 4, maxEntries: 3, prepare, evidenceTotals: () => ({ closed: 0, net: "0", dustBtc: "0" }) });
  expect(() => session.start({})).toThrow(/requires/);
  expect(() => session.start({ durationMinutes: 5, maxTrades: 1 })).toThrow(/duration/);
  expect(prepare).not.toHaveBeenCalled();
  session.start({ durationMinutes: 1, maxTrades: 1 });
  await vi.advanceTimersByTimeAsync(0);
  expect(session.snapshot()).toMatchObject({ state: "STOPPED", issue: "Stale catalogue" });
  expect(spot.start).not.toHaveBeenCalled();
  session.start({ durationMinutes: 1, maxTrades: 1 });
  session.drain();
  await vi.advanceTimersByTimeAsync(0);
  expect(session.snapshot().state).toBe("SAFE_TO_EXIT");
  expect(spot.start).not.toHaveBeenCalled();
  session.start({ durationMinutes: 1, maxTrades: 1 });
  await vi.advanceTimersByTimeAsync(0);
  expect(spot.start).toHaveBeenCalledOnce();
  await session.halt(false);
});
