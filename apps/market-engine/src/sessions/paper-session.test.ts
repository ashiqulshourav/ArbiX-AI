import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildApiApp } from "../api/app.js";
import { assertTerminalProductEnvironment } from "../api/server-config.js";
import { PaperSession } from "./paper-session.js";

function product() {
  let open = 0, latched = false, ready = false;
  let mode: "stopped" | "running" | "recovering" = "stopped";
  return {
    get status() {
      return { mode, readOnly: false, automation: true, latched, issue: null, openPositions: open,
        canStart: mode === "stopped" && !latched && !open, canRecover: mode === "stopped" && latched && open > 0,
        canReset: mode === "stopped" && latched && !open };
    },
    start: vi.fn((recover = false) => { mode = recover ? "recovering" : "running"; }),
    stop: vi.fn(async (emergency = false) => { mode = "stopped"; latched ||= emergency || open > 0; }),
    reset: () => { latched = false; },
    sessionDrain: vi.fn(),
    sessionReady: () => mode === "running" && ready,
    open: (count: number) => { open = count; },
    ready: () => { ready = true; },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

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
