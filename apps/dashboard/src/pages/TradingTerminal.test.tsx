// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { terminalFixture } from "../../../market-engine/src/api/terminal-fixture";
import { binanceCatalogueFixture } from "../../../market-engine/src/market/binance-catalogue-fixture";
import { readBinanceCatalogueQuery } from "../../../market-engine/src/market/binance-catalogue";
import { TERMINAL_INTERVALS, type PaperOperatorPolicy, type TerminalProjection, type TradingSessionView } from "../../../../packages/shared-types/src/terminal";
import { MOMENTUM_SURGE_STRATEGY, RESEARCH_STRATEGIES, type ResearchWorkspaceView } from "../../../../packages/shared-types/src/strategy-research";
import { DashboardRoutes } from "../App";
import { BinanceAccount } from "./BinanceAccount";
import { TradingSessionControl } from "./TradingSessionControl";
import { TradingDecisionTimeline } from "./TradingDecisionTimeline";

const accountUnavailable = (product: "spot" | "usdm" = "spot") => ({ product, state: "unavailable", refreshEnabled: false,
  executionEligible: false, snapshot: null, connectivity: null, observedAt: null, expiresAt: null, reason: "Binance account access is off." });

it("requires confirmation for residual analysis and never exposes entry or reset controls during it", async () => {
  const monitoring: TradingSessionView = { state: "MONITORING", startedAt: null, endsAt: null, entries: 0, maxTrades: null,
    openPositions: 1, issue: null, liveEnabled: false, marketReady: true, canRecover: true, canReset: false,
    canStartResidualAnalysis: true, experimental: true };
  const request = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(monitoring));
  vi.stubGlobal("fetch", request);
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const { rerender } = render(<TradingSessionControl session={monitoring} stale={false} />);
  const analyze = screen.getByRole("button", { name: "Review Residual & Continue Analysis" });
  fireEvent.click(analyze);
  expect(request).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(analyze); });
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[0]?.[0]).toBe("/api/terminal/session/analyze-residuals");
  expect(request.mock.calls[0]?.[1]?.body).toBe('{"confirmResidualAnalysis":true}');
  rerender(<TradingSessionControl session={{ ...monitoring, residualAnalysis: true, canStartResidualAnalysis: false }} stale={false} />);
  expect(screen.getByRole("status").textContent).toBe("RESIDUAL ANALYSIS · ENTRIES BLOCKED");
  expect(screen.queryByRole("button", { name: "Start Research Session" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Reset Recovery Latch" })).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Stop Residual Analysis" })); });
  expect(request.mock.calls[1]?.[0]).toBe("/api/terminal/session/stop-residual-analysis");
});

it("requires separate authorization to quarantine residuals and labels them as open exposure", async () => {
  const monitoring: TradingSessionView = { state: "MONITORING", startedAt: null, endsAt: null, entries: 0, maxTrades: null,
    openPositions: 1, issue: null, liveEnabled: false, marketReady: true, canRecover: true, canReset: false, experimental: true,
    canStartResidualAnalysis: true, canAuthorizeResidualQuarantine: true, quarantinedPositions: 0 };
  const request = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(monitoring));
  vi.stubGlobal("fetch", request);
  vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const { rerender } = render(<TradingSessionControl session={monitoring} stale={false} />);
  const authorize = screen.getByRole("button", { name: "Quarantine Residual & Start Spot Paper" });
  fireEvent.click(authorize);
  expect(request).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(authorize); });
  expect(request.mock.calls[0]?.[0]).toBe("/api/terminal/session/quarantine-residuals");
  expect(request.mock.calls[0]?.[1]?.body).toBe('{"confirmResidualQuarantine":true}');
  rerender(<TradingSessionControl session={{ ...monitoring, state: "RUNNING", quarantinedPositions: 1,
    canAuthorizeResidualQuarantine: false, canStartResidualAnalysis: false }} stale={false} />);
  expect(screen.getByText("1 quarantined · included in open exposure")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Reset Recovery Latch" })).toBeNull();
});

it("shows recorded timeline triggers, unavailable evidence and explicit historical filters", async () => {
  const at = Date.UTC(2026, 11, 30, 13);
  const id = "9db5b4b5-3e5f-4138-af55-ae1567590ee1";
  const response = { available: true, dropped: 0, next: null, sessions: [at], sessionIdentities: [{ id, startedAt: at, mode: "paper" }],
    settlements: { limited: false, rows: [{ product: "spot", strategy: "trend-following@1", sampleSize: 1, variant: "Top-down SMC / pattern BUY RR 1.0", wins: 0, losses: 1, net: "-0.08", expectancy: "-0.08", drawdown: "0.08" }] }, rows: [
    { key: "spot-1", kind: "exit", at, session: null, instrument: "binance:spot:PUMPUSDT", strategy: "trend-following@1",
      timeframe: "15m", exitCategory: "stop-loss", summary: "hard stop-loss", detail: { price: "0.0034", settledPositionNet: "-0.08" } },
    { key: "capture-2", kind: "continuation", at, session: at, instrument: "binance:spot:PUMPUSDT", strategy: "trend-following@1",
      timeframe: "15m", summary: "Continuation evidence unavailable.", detail: null },
  ] };
  const fetcher = vi.fn(async (_path: string) => Response.json(response));
  vi.stubGlobal("fetch", fetcher);
  render(<TradingDecisionTimeline />);
  expect(await screen.findByText("hard stop-loss")).toBeTruthy();
  expect(screen.getByText("Stop-loss")).toBeTruthy();
  expect(screen.getByText(/0 wins, 1 losses/)).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Strategy settlements" })).toBeTruthy();
  expect(screen.getByText("0.08", { exact: true })).toBeTruthy();
  expect(screen.getAllByTitle("2026-12-30T13:00:00.000Z").every((item) => item.textContent?.includes("07:00:00 PM"))).toBe(true);
  expect(screen.getByText("Recorded evidence unavailable.")).toBeTruthy();
  expect(screen.getByText("Unrecorded")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Instrument"), { target: { value: "PUMPUSDT" } });
  fireEvent.change(screen.getByLabelText("Strategy"), { target: { value: "trend-following" } });
  fireEvent.change(screen.getByLabelText("Timeframe"), { target: { value: "15m" } });
  fireEvent.change(screen.getByLabelText("Session"), { target: { value: id } });
  fireEvent.change(screen.getByLabelText("UTC date"), { target: { value: "2026-12-30" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Apply or refresh" })); });
  expect(fetcher.mock.calls[1]?.[0]).toBe(`/api/terminal/decision-timeline?instrument=PUMPUSDT&strategy=trend-following&timeframe=15m&session=${id}&date=2026-12-30`);
});

it("distinguishes paper drain, emergency stop and flat-only latch reset", async () => {
  const retained: TradingSessionView = { state: "RECOVERY_REQUIRED", startedAt: null, endsAt: null, entries: 0, maxTrades: null,
    openPositions: 1, issue: null, liveEnabled: false, marketReady: false, canRecover: true, canReset: false, canResumeMonitoring: true };
  const monitoring: TradingSessionView = { ...retained, state: "MONITORING", canResumeMonitoring: false };
  const flat: TradingSessionView = { ...retained, openPositions: 0, canRecover: false, canReset: true, canResumeMonitoring: false };
  const request = vi.fn(async (path: string, _input?: RequestInit) => Response.json(path.endsWith("/monitor") ? monitoring :
    path.endsWith("/recover") ? { ...monitoring, state: "DRAINING", canRecover: false }
    : { ...flat, state: "STOPPED", canReset: false }));
  vi.stubGlobal("fetch", request);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const { rerender } = render(<TradingSessionControl session={retained} stale={false} />);
  expect(screen.queryByRole("button", { name: "Reset Recovery Latch" })).toBeNull();
  expect(screen.getByText(/halts monitoring and retains open positions/)).toBeTruthy();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reconnect & Resume Monitoring" })); });
  expect(confirm).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
  rerender(<TradingSessionControl session={monitoring} stale={false} />);
  expect(screen.getByText("MONITORING ONLY")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Start Session" })).toBeNull();
  const drain = screen.getByRole("button", { name: "Reconcile and Drain" });
  fireEvent.click(drain);
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("A loss is possible"));
  expect(request).toHaveBeenCalledTimes(1);
  confirm.mockReturnValue(true);
  await act(async () => { fireEvent.click(drain); });
  rerender(<TradingSessionControl session={flat} stale={false} />);
  expect(screen.queryByRole("button", { name: "Reconcile and Drain" })).toBeNull();
  expect(screen.getByText(/clears the latch after settlement and leaves the session stopped/)).toBeTruthy();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reset Recovery Latch" })); });
  expect(request.mock.calls.map(([path, init]) => [path, init?.body])).toEqual([
    ["/api/terminal/session/monitor", "{}"], ["/api/terminal/session/recover", '{"confirmExit":true}'], ["/api/terminal/session/reset", "{}"],
  ]);
});

it("shows settled paper exit reasons separately on Performance", async () => {
  const daily = { utcDate: "2026-12-23", total: 5, profitable: 2, losing: 3, realizedNetPnl: "-0.11", winRate: "40.00",
    exits: [{ category: "strategy", closed: 1, net: "0.5" }, { category: "stop-loss", closed: 1, net: "-0.25" },
      { category: "take-profit", closed: 1, net: "0.25" }, { category: "operator-recovery", closed: 1, net: "-0.11" },
      { category: "emergency", closed: 1, net: "-0.5" }] };
  vi.stubGlobal("fetch", vi.fn(async (path: string) => path === "/api/terminal"
    ? Response.json({ ...terminalFixture(16_000), source: "portfolio-paper", daily }) : Response.json({})));
  open("/performance");
  const card = (await screen.findByText("Paper exits by reason")).closest("section")!;
  for (const label of ["Strategy exits", "Stop-loss", "Take-profit", "Operator recovery", "Emergency or risk exits"]) {
    expect(within(card).getByText(label)).toBeTruthy();
  }
  expect(within(card).getByText("-0.11")).toBeTruthy();
});

it("shows degraded position connectivity, retry time and REST fallback independently of a recovery latch", async () => {
  const session = { state: "DRAINING", startedAt: 15_000, endsAt: null, entries: 1, maxTrades: null, openPositions: 1,
    issue: "Operator stopped new entries.", liveEnabled: false, marketReady: false, canRecover: false, canReset: false };
  const spotControl = { mode: "running", readOnly: false, automation: true, latched: false, issue: null,
    canStart: false, canRecover: false, canReset: false, openPositions: 1,
    protectionConnectivity: [{ symbol: "BTC/USDT", connection: "disconnected", lastFreshAt: 17_000, nextRetryAt: 20_000,
      retries: 3, fallback: "fresh", degraded: true }] };
  const fetcher = vi.fn(async () => Response.json({ ...terminalFixture(18_000), source: "portfolio-paper", session, spotControl }));
  vi.stubGlobal("fetch", fetcher);
  open("/");
  expect(await screen.findByText("WebSocket disconnected · Degraded")).toBeTruthy();
  expect(screen.getByTitle("1970-01-01T00:00:17.000Z").textContent).toMatch(/06:00:17 AM/);
  expect(screen.getByTitle("1970-01-01T00:00:20.000Z").textContent).toMatch(/06:00:20 AM/);
  expect(screen.getByText("REST fallback")).toBeTruthy();
  expect(screen.getByText("fresh")).toBeTruthy();
  expect(screen.queryByText("Financial recovery latch active")).toBeNull();
});

it("uses one paper session control for optional limits and keeps Emergency Stop available", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const session = { state: "STOPPED" as const, startedAt: null, endsAt: null, entries: 0, maxTrades: null, openPositions: 0,
    issue: null, liveEnabled: false as const, marketReady: false, canRecover: false, canReset: false };
  const fetcher = vi.fn(async (path: string, input?: RequestInit) => {
    if (input?.method === "POST") return Response.json(session);
    if (path === "/api/terminal") return Response.json({ ...terminalFixture(16_000), source: "portfolio-paper", session });
    throw new Error("Unexpected route.");
  });
  vi.stubGlobal("fetch", fetcher);
  open("/");
  const control = within(await screen.findByRole("region", { name: "Paper trading session" }));
  fireEvent.change(control.getByRole("spinbutton", { name: "Session minutes" }), { target: { value: "15" } });
  fireEvent.change(control.getByRole("spinbutton", { name: "Max entries" }), { target: { value: "2" } });
  const initialReads = fetcher.mock.calls.filter(([path]) => path === "/api/terminal").length;
  await act(async () => { fireEvent.click(control.getByRole("button", { name: "Start Session" })); });
  expect(fetcher.mock.calls).toContainEqual(["/api/terminal/session/start", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: '{"durationMinutes":15,"maxTrades":2}',
  }]);
  expect(fetcher.mock.calls.filter(([path]) => path === "/api/terminal").length).toBe(initialReads + 1);
  await act(async () => { fireEvent.click(control.getByRole("button", { name: "Emergency Stop" })); });
  expect(fetcher.mock.calls.some(([path]) => path === "/api/terminal/session/emergency-stop")).toBe(true);
  expect(screen.queryByRole("button", { name: "Start Spot" })).toBeNull();
});

it("polls an idle terminal less often and preserves one-second active refresh", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.useFakeTimers();
  const session = { state: "STOPPED", startedAt: null, endsAt: null, entries: 0, maxTrades: null, openPositions: 0,
    issue: null, liveEnabled: false, marketReady: false, canRecover: false, canReset: false };
  const get = vi.fn(async () => Response.json({ ...terminalFixture(Date.now()), source: "portfolio-paper", session }));
  vi.stubGlobal("fetch", get);
  try {
    await act(async () => { open("/"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
    expect(get).toHaveBeenCalledTimes(1);
    session.state = "RUNNING";
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(get).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(get).toHaveBeenCalledTimes(3);
  } finally { vi.useRealTimers(); }
});

it("shows the continuous duration presets and submits manual Stop with no fixed count only on Start", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const session = { state: "STOPPED", startedAt: null, endsAt: null, entries: 0, maxTrades: null, openPositions: 0,
    issue: null, liveEnabled: false, marketReady: false, canRecover: false, canReset: false, continuous: true };
  const fetcher = vi.fn(async (path: string, input?: RequestInit) => input?.method === "POST" ? Response.json(session)
    : path === "/api/terminal" ? Response.json({ ...terminalFixture(16_000), source: "portfolio-paper", session }) : Response.json({}));
  vi.stubGlobal("fetch", fetcher);
  open("/");
  const control = within(await screen.findByRole("region", { name: "Paper trading session" }));
  expect(control.getByText("Continuous approved paper")).toBeTruthy();
  expect(control.getAllByRole("option").map((option) => option.textContent)).toEqual(["30 minutes", "60 minutes", "120 minutes", "Manual Stop"]);
  expect(fetcher.mock.calls.some(([, request]) => request?.method === "POST")).toBe(false);
  fireEvent.change(control.getByRole("combobox", { name: "Session duration" }), { target: { value: "" } });
  await act(async () => { fireEvent.click(control.getByRole("button", { name: "Start Session" })); });
  expect(fetcher.mock.calls).toContainEqual(["/api/terminal/session/start", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  }]);
});

it("labels continuous guarded research and renders recorded session settlements", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const session = { state: "RUNNING", startedAt: 15_000, endsAt: null, entries: 2, maxTrades: null, openPositions: 0,
    issue: null, liveEnabled: false, marketReady: true, canRecover: false, canReset: false, continuous: true, experimental: true,
    settled: { completed: 2, wins: 1, losses: 1, net: "0.15" } };
  const fetcher = vi.fn(async (path: string) => path === "/api/terminal"
    ? Response.json({ ...terminalFixture(16_000), source: "portfolio-paper", session }) : Response.json({}));
  vi.stubGlobal("fetch", fetcher);
  open("/");
  const control = within(await screen.findByRole("region", { name: "Paper trading session" }));
  expect(control.getByText("Continuous guarded research")).toBeTruthy();
  expect(control.getByText(/2 settled · 1 wins · 1 losses/)).toBeTruthy();
  expect(control.getByText("0.15")).toBeTruthy();
  expect(control.getByRole("button", { name: "Stop & Drain" })).toBeTruthy();
});

it("shows scanner progress and distinguishes strategy abstentions from conditional setups on Home", async () => {
  const at = Date.UTC(2026, 11, 31, 10, 22);
  const reason = "Technical entry conditions were not met.";
  const projection: TerminalProjection = { ...terminalFixture(at), source: "portfolio-paper", research: { signals: [], news: [], summaries: [],
    scanner: { pass: { screened: 75, eligible: 136 }, cycleStartedAt: at, lastCycleAt: at - 5_000,
      lastErrorAt: null, lastAnalysisAt: at - 5_000, unavailableDetails: 1, otherAbstentions: 0,
      abstentions: [{ reason, count: 7 }], strategies: RESEARCH_STRATEGIES.map((id) => ({ id, evaluated: 2, conditional: 0,
        latest: { decision: "abstain", at: at - 5_000, instrumentId: "binance:spot:TAOUSDT", interval: "15m", reason } })) } } };
  const fetcher = vi.fn(async (path: string) => Response.json(path === "/api/terminal" ? projection : {}));
  vi.stubGlobal("fetch", fetcher);
  open("/");
  const activity = within((await screen.findByRole("heading", { name: "Scanner activity" })).closest("section")!);
  expect(activity.getByText("75 of 136 eligible instruments screened")).toBeTruthy();
  expect(activity.getByText("Last strategy analysis")).toBeTruthy();
  expect(activity.getAllByText(/Abstain · Technical entry conditions/)).toHaveLength(7);
  expect(activity.getByText(`7 · ${reason}`)).toBeTruthy();
  expect(activity.getByText("Detailed observations unavailable before evaluation · 1")).toBeTruthy();
  expect(fetcher.mock.calls.filter(([path]) => path === "/api/terminal")).toHaveLength(1);
  expect(fetcher.mock.calls.some(([path]) => path.includes("/research") || path.includes("/decision-timeline"))).toBe(false);
});

it("shows waiting and reconnecting separately from a synchronized paper session", () => {
  const session: TradingSessionView = { state: "PREFLIGHT", marketState: "WAITING_FOR_MARKET_DATA", startedAt: null, endsAt: null,
    maxTrades: null, entries: 0, openPositions: 0, issue: null, liveEnabled: false, marketReady: false, canRecover: false,
    canReset: false, continuous: true, experimental: true };
  const control = render(<TradingSessionControl session={session} stale={false} />);
  expect(screen.getByText("WAITING FOR MARKET DATA")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Start Research Session" })).toBeNull();
  control.rerender(<TradingSessionControl session={{ ...session, state: "RUNNING", marketState: "RECONNECTING", openPositions: 1 }} stale={false} />);
  expect(screen.getByText("RECONNECTING")).toBeTruthy();
  expect(screen.getByText(/Position protection continues/)).toBeTruthy();
  control.rerender(<TradingSessionControl session={{ ...session, state: "RUNNING", marketState: "RUNNING", marketReady: true }} stale={false} />);
  expect(screen.getByText("ENTRY SESSION · RUNNING")).toBeTruthy();
});

it("pauses and resumes new entries without offering a liquidation confirmation", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const session: TradingSessionView = { state: "RUNNING", startedAt: 15_000, endsAt: null, entries: 1, maxTrades: null,
    openPositions: 1, issue: null, liveEnabled: false, marketReady: true, canRecover: false, canReset: false };
  const fetcher = vi.fn(async (path: string, input?: RequestInit) => {
    if (path.endsWith("/pause-entries") && input?.method === "POST") session.entriesPaused = true;
    if (path.endsWith("/resume-entries") && input?.method === "POST") session.entriesPaused = false;
    return Response.json(path === "/api/terminal" ? { ...terminalFixture(16_000), source: "portfolio-paper", session } : session);
  });
  vi.stubGlobal("fetch", fetcher);
  open("/");
  const control = within(await screen.findByRole("region", { name: "Paper trading session" }));
  fireEvent.click(control.getByRole("button", { name: "Pause New Entries" }));
  expect(await control.findByText("Entries paused. Position protection and the session timer continue.")).toBeTruthy();
  expect(control.getByText("1 open")).toBeTruthy();
  fireEvent.click(control.getByRole("button", { name: "Resume New Entries" }));
  expect(await control.findByRole("button", { name: "Pause New Entries" })).toBeTruthy();
  expect(fetcher.mock.calls.filter(([, input]) => input?.method === "POST").map(([path]) => path))
    .toEqual(["/api/terminal/session/pause-entries", "/api/terminal/session/resume-entries"]);
  expect(confirm).not.toHaveBeenCalled();
});

it("opts into a position management window and decodes the distinct managing phase", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const session: TradingSessionView = { state: "STOPPED", startedAt: null, endsAt: null, entries: 0, maxTrades: null,
    openPositions: 0, issue: null, liveEnabled: false, marketReady: false, canRecover: false, canReset: false, continuous: true, experimental: true };
  const fetcher = vi.fn(async (path: string, input?: RequestInit) => input?.method === "POST" ? Response.json(session)
    : path === "/api/terminal" ? Response.json({ ...terminalFixture(16_000), source: "portfolio-paper", session }) : Response.json({}));
  vi.stubGlobal("fetch", fetcher);
  const first = open("/");
  const control = within(await screen.findByRole("region", { name: "Paper trading session" }));
  const option = control.getByRole<HTMLInputElement>("spinbutton", { name: "Position management minutes" });
  expect(option.value).toBe("");
  fireEvent.change(option, { target: { value: "15" } });
  await act(async () => { fireEvent.click(control.getByRole("button", { name: "Start Research Session" })); });
  expect(fetcher.mock.calls).toContainEqual(["/api/terminal/session/start", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: '{"durationMinutes":30,"managementMinutes":15}',
  }]);
  first.unmount();
  Object.assign(session, { state: "MANAGING_POSITIONS", entries: 1, openPositions: 1, entryCutoffAt: 30_000, managementEndsAt: 930_000 });
  open("/");
  expect(await screen.findByText("POSITION MANAGEMENT")).toBeTruthy();
  expect(screen.getByTitle("1970-01-01T00:00:30.000Z").textContent).toMatch(/06:00:30 AM/);
  expect(screen.getByTitle("1970-01-01T00:15:30.000Z").textContent).toMatch(/06:15:30 AM/);
});

it("labels the isolated research portfolio and routes only the explicit bounded Start", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const session = { state: "STOPPED", startedAt: null, endsAt: null, entries: 0, maxTrades: null, openPositions: 0,
    issue: null, liveEnabled: false, marketReady: false, canRecover: false, canReset: false,
    research: { maxMinutes: 4, maxEntries: 3, dustBtc: "0", closed: 0, net: "0" } };
  const fetcher = vi.fn(async (path: string, input?: RequestInit) => {
    if (input?.method === "POST") return Response.json(session);
    if (path === "/api/terminal") return Response.json({ ...terminalFixture(16_000), source: "spot-paper", futures: null, session });
    throw new Error("Unexpected route.");
  });
  vi.stubGlobal("fetch", fetcher);
  open("/");
  const control = within(await screen.findByRole("region", { name: "Paper trading session" }));
  expect(screen.getByText(/Guarded research ledger/)).toBeTruthy();
  expect(screen.getByText(/0 guarded research closes/)).toBeTruthy();
  expect(fetcher.mock.calls.some(([, request]) => request?.method === "POST")).toBe(false);
  await act(async () => { fireEvent.click(control.getByRole("button", { name: "Start Research Session" })); });
  expect(fetcher.mock.calls).toContainEqual(["/api/terminal/session/start", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: '{"durationMinutes":3,"maxTrades":1}',
  }]);
});

it("renders integrated research with a manual resource sample and no health polling", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const session = { state: "STOPPED", startedAt: null, endsAt: null, entries: 0, maxTrades: null, openPositions: 0,
    issue: null, liveEnabled: false, marketReady: false, canRecover: false, canReset: false,
    research: { maxMinutes: 3, maxEntries: 1, dustBtc: "0", closed: 0, net: "0", integrated: true } };
  const fetcher = vi.fn(async (path: string) => {
    if (path === "/api/health") return Response.json({ resources: { availableBytes: 2 * 1024 ** 3, hostTotalBytes: 12 * 1024 ** 3,
      engineRssBytes: 64 * 1024 ** 2, cpuPercent: null, observedAt: 16_000 } });
    if (path === "/api/terminal") return Response.json({ ...terminalFixture(16_000), source: "portfolio-paper", session });
    throw new Error("Unexpected route.");
  });
  vi.stubGlobal("fetch", fetcher);
  open("/");
  const control = within(await screen.findByRole("region", { name: "Paper trading session" }));
  expect(control.getByText("Guarded research · Spot and Futures")).toBeTruthy();
  expect(fetcher.mock.calls.filter(([path]) => path === "/api/health")).toHaveLength(0);
  fireEvent.click(control.getByRole("button", { name: "Read resource usage" }));
  expect(await control.findByText(/2.00 GiB available.*64.0 MiB.*unavailable/)).toBeTruthy();
  expect(fetcher.mock.calls.filter(([path]) => path === "/api/health")).toHaveLength(1);
  expect(control.getByText("STOPPED")).toBeTruthy();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

it("shows read-only Spot paper positions, settled amounts and the selected terminal theme", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const baseline = terminalFixture(16_000, 0);
  const projection: TerminalProjection = {
    ...baseline, source: "spot-paper", futures: null,
    spotControl: { mode: "stopped", readOnly: true, automation: false, latched: true, issue: null,
      canStart: false, canRecover: false, canReset: false, openPositions: 1 },
    positions: { total: 1, offset: 0, nextOffset: null, rows: [{
      ...baseline.positions!.rows[0]!, id: "spot-1", mark: null, exposure: null, unrealizedPnl: null, freshness: "unavailable",
      paper: { costBasis: "10", realizedPnl: "-0.12", fees: "0.02", strategy: "Spot trend following",
        state: "exit pending", enteredAt: Date.UTC(2026, 11, 22, 12), exitedAt: null, detail: "hard stop-loss" },
    }] },
  };
  const fetcher = vi.fn(async (_path: string) => Response.json(projection));
  vi.stubGlobal("fetch", fetcher);
  open("/positions");
  const row = within(await screen.findByRole("table")).getAllByRole("row")[1]!;
  expect(within(row).getByRole("button", { name: /BTCUSDT.*Spot/ })).toBeTruthy();
  expect(within(row).getByText("LONG")).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Exposure" })).toBeTruthy();
  expect(within(row).getByText("Spot trend following")).toBeTruthy();
  expect(within(row).getByText("-0.12")).toBeTruthy();
  expect(within(row).getByText("0.02")).toBeTruthy();
  expect(within(row).getByTitle("2026-12-22T12:00:00.000Z").textContent).toMatch(/06:00:00 PM/);
  expect(within(row).getByText("exit pending").getAttribute("title")).toBe("hard stop-loss");
  expect(screen.getByText("Read-only preview")).toBeTruthy();
  expect(screen.getByText(/Futures inactive/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Start Spot" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
  expect(screen.getByRole("button", { name: "Switch to dark mode" })).toBeTruthy();
  expect(localStorage.getItem("arbix-terminal-theme")).toBe("light");
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/terminal?offset=0"]);
});

it("keeps the Spot emergency control in the global header without sending legacy controls", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const response: TerminalProjection = {
    ...terminalFixture(16_000), source: "spot-paper", futures: null,
    spotControl: { mode: "running", readOnly: false, automation: true, latched: false, issue: null,
      canStart: false, canRecover: false, canReset: false, openPositions: 1 },
  };
  const fetcher = vi.fn(async (path: string, input?: RequestInit) => {
    if (path === "/api/terminal") return Response.json(response);
    if (path === "/api/terminal/research") return Response.json({
      interactive: false, strategies: [], datasets: [], news: { sources: [], events: [] }, screen: null, run: null, comparisons: [],
    });
    if (path === "/api/terminal/control/emergency-stop" && input?.method === "POST") return Response.json({});
    throw new Error("Unexpected route.");
  });
  vi.stubGlobal("fetch", fetcher);
  open("/news");
  const control = within(await screen.findByRole("region", { name: "Spot paper control" }));
  expect(control.getByText("RUNNING")).toBeTruthy();
  await act(async () => { fireEvent.click(control.getByRole("button", { name: "Emergency stop" })); });
  expect(fetcher.mock.calls.filter(([, input]) => input?.method === "POST").map(([path]) => path))
    .toEqual(["/api/terminal/control/emergency-stop"]);
});

it("shows recorded portfolio evidence and uses the existing loopback control path for Futures Start", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const at = Date.UTC(2026, 11, 22, 12);
  const baseline = terminalFixture(at, 0);
  const row = { ...baseline.positions!.rows.find((item) => item.product === "usdm")!, id: "future-4",
    paper: { costBasis: "5", realizedPnl: "-0.01", fees: "0.01", strategy: "Reviewed conditional entry", state: "open" as const,
      enteredAt: at, exitedAt: null, detail: null } };
  const projection: TerminalProjection = {
    ...baseline, source: "portfolio-paper", positions: { ...baseline.positions!, total: 1, rows: [row] },
    total: { equity: "29", realizedPnl: "-1", unrealizedPnl: "0.1", freshness: "fresh" },
    futuresControl: { mode: "stopped", readOnly: false, automation: false, latched: false, issue: null,
      canStart: true, canRecover: false, canReset: false, openPositions: 0 },
    paperOverview: {
      equity: [{ at: at - 30000, value: "30" }, { at, value: "29" }], open: [row],
      recent: [{ positionId: row.id, instrumentId: row.instrumentId, at, kind: "funding", quantity: "0.1", net: "-0.01" }],
      watchlist: [{ instrumentId: row.instrumentId, side: "SHORT", entryLevel: "100", strategy: "Reviewed conditional entry",
        evidence: "Fixture review v1", observedAt: at, reason: "Paper automation is off." }],
      risk: { budget: "30", gross: "10", correlated: "10", reserved: "5", available: "25", drawdown: "1", remainingLoss: "1", issue: null },
    },
  };
  const fetcher = vi.fn(async (path: string) => path.startsWith("/api/terminal/control") ? Response.json({}) : Response.json(projection));
  vi.stubGlobal("fetch", fetcher);
  open("/");
  expect(await screen.findByRole("img", { name: "Recorded portfolio equity over time" })).toBeTruthy();
  expect(screen.getAllByText("-1.00").some((part) => part.classList.contains("paper-pnl--loss"))).toBe(true);
  expect(screen.getAllByText("0.10").some((part) => part.classList.contains("paper-pnl--gain"))).toBe(true);
  expect(screen.getByText("Paper automation is off.")).toBeTruthy();
  expect(screen.queryByText("DEMO DATA")).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Start Futures" })); });
  expect(fetcher.mock.calls.map(([path]) => path)).toContain("/api/terminal/control/start?product=usdm");
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Risk Management" }));
  expect(await screen.findByText("Correlated exposure")).toBeTruthy();
});

function fixtureBackend() {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const day = Date.UTC(2026, 0, 12);
  let time = day + 16_000;
  const fetcher = vi.fn(async (path: string) => {
    const url = new URL(path, "http://localhost");
    if (url.pathname.startsWith("/api/terminal/binance-account/")) return Response.json(accountUnavailable(url.pathname.endsWith("/usdm") ? "usdm" : "spot"));
    if (url.pathname === "/api/terminal/research") return Response.json({ interactive: false, strategies: [],
      news: { sources: [], events: [] }, screen: null, datasets: [], run: null, comparisons: [] });
    if (url.pathname === "/api/terminal/catalogue") return Response.json(binanceCatalogueFixture(readBinanceCatalogueQuery(url.searchParams)!));
    if (url.pathname === "/api/terminal/settings" || url.pathname === "/api/terminal/fills") return Response.json(null);
    if (url.pathname === "/api/status") return Response.json({
      status: "stopped", masterState: "STOPPED", mode: "paper-only", executionReady: false, readOnlyPreview: true,
      canStart: false, canEmergencyStop: false,
      paperAutomation: { state: "disabled", submissions: 0, lastEstimatedNetProfit: null, lastOutcome: null },
    });
    if (url.pathname !== "/api/terminal") throw new Error("Unexpected read.");
    const offset = url.searchParams.get("offset");
    const interval = TERMINAL_INTERVALS.find((frame) => frame === url.searchParams.get("interval"));
    const scope = url.searchParams.get("product");
    return Response.json(terminalFixture(time, offset === null ? undefined : Number(offset), url.searchParams.get("chart") ?? undefined,
      interval, undefined, scope === "spot" || scope === "usdm" ? scope : undefined));
  });
  vi.stubGlobal("fetch", fetcher);
  return { fetcher, hidden, setTime: (value: number) => { time = day + value; } };
}

function open(path: string) {
  return render(<MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <DashboardRoutes />
  </MemoryRouter>);
}

it("shows isolated cohort performance, product limits and the latest recorded admission on Home", async () => {
  const at = Date.UTC(2026, 11, 31, 16);
  const fixture = terminalFixture(at);
  const row = { capital: "100", limitPercent: "5", limit: "5", pnl: "-5", drawdown: "5", reserve: "0", remaining: "0", lockedAt: at };
  const cohort = {
    id: "cohort-fixture", createdAt: at, experimentalRR: "1.0", exitSummary: "ATR-Signal",
    scopes: { spot: row, usdm: { ...row, pnl: "0", drawdown: "0", remaining: "5", lockedAt: null },
      combined: { ...row, capital: "200", limit: "10", remaining: "5", lockedAt: null } },
    blockers: { spot: "Spot cohort loss limit reached.", usdm: null },
    latestAdmissions: [{ product: "usdm", at, instrument: "binance:usdm:SOLUSDT", reason: "Fresh contract terms required." }],
  } satisfies NonNullable<NonNullable<TerminalProjection["paperOverview"]>["cohort"]>;
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal("fetch", vi.fn(async (path: string) => Response.json(path.split("?")[0] === "/api/terminal" ? { ...fixture, source: "portfolio-paper",
    paperOverview: { risk: null, equity: [], open: [], recent: [], watchlist: [], cohort } } : null)));
  open("/");
  await screen.findByRole("heading", { name: "Paper cohort performance and risk" });
  expect(screen.getByText(/Experimental Paper Trading .*1\.0/)).toBeTruthy();
  expect(screen.getByText(/Exit model .*ATR-Signal/)).toBeTruthy();
  expect(within(screen.getByRole("row", { name: /^Combined/ })).getByText("10.00 (5%)")).toBeTruthy();
  expect(screen.getByRole("row", { name: /Spot.*Locked/ })).toBeTruthy();
  expect(screen.getByText(/Spot cohort loss limit reached/)).toBeTruthy();
  expect(screen.getByText(/Fresh contract terms required/)).toBeTruthy();
});

it("uses the shared sidebar for all Binance sections without exposing legacy controls or routes", async () => {
  const { fetcher } = fixtureBackend();
  open("/");
  const navigation = within(screen.getByRole("navigation", { name: "Main navigation" }));
  const pages = [
    ["Home", "Home"], ["Markets", "Markets"], ["Spot", "Spot"], ["Futures", "USDⓈ-M Futures"], ["Positions", "Positions"],
    ["Strategies", "Strategies"], ["News", "News"], ["Backtesting", "Backtesting"], ["Performance", "Performance"],
    ["Risk Management", "Risk Management"], ["Settings", "Settings"],
  ];
  expect(navigation.getAllByRole("link").map((link) => link.textContent)).toEqual(pages.map(([name]) => name));
  expect(await screen.findByText(/Read-only · STOPPED/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /start/i })).toBeNull();
  expect(screen.queryByRole("navigation", { name: "Trading terminal" })).toBeNull();
  for (const [name, heading] of pages) {
    fireEvent.click(navigation.getByRole("link", { name }));
    expect(await screen.findByRole("heading", { name: heading, level: 1 })).toBeTruthy();
    expect(navigation.getByRole("link", { name }).getAttribute("aria-current")).toBe("page");
  }
  expect(screen.queryByText("Legacy tools")).toBeNull();
  expect(screen.queryByRole("link", { name: "Paper Execution Monitor" })).toBeNull();
  expect(fetcher.mock.calls.every(([path]) => !path.startsWith("/api/control"))).toBe(true);
});

it("keeps actual balances unavailable and submits an explicit revisioned paper policy", async () => {
  const policy: PaperOperatorPolicy = { spotBudget: null, futuresBudget: null, spotEntries: true, futuresEntries: true,
    allowOnly: false, allow: [], block: [], monthlyLoss: null, maxExposure: null, maxPositionLoss: null, maxMinutes: null,
    maxEntries: null, maxLeverage: null, maxTier: null, disabledStrategies: [], mutedNewsSources: [], maxBookAgeMs: null };
  const settings = { editable: true, reason: null, revision: 0, policy, ceiling: "50", balances: { spot: "20", usdm: "18" },
    monthly: null, sources: [], audit: [] };
  const session = { state: "STOPPED", startedAt: null, endsAt: null, entries: 0, maxTrades: null, openPositions: 0,
    issue: null, liveEnabled: false, marketReady: false, canRecover: false, canReset: false };
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
    if (path.includes("/binance-account/")) return Response.json(accountUnavailable(path.endsWith("/usdm") ? "usdm" : "spot"));
    if (path.includes("/settings")) return Response.json(options?.method === "PUT" ? { ...settings, revision: 1 } : settings);
    return Response.json({ ...terminalFixture(16_000), source: "portfolio-paper", session });
  });
  vi.stubGlobal("fetch", fetcher);
  open("/settings");
  const submit = await screen.findByRole("button", { name: "Save paper policy" });
  await screen.findByText("Editable while stopped");
  expect(screen.getAllByText("Verified available USDT for allocation").every((field) => field.parentElement?.textContent?.includes("Unavailable"))).toBe(true);
  fireEvent.change(screen.getByLabelText("Spot entry budget · USDT"), { target: { value: "10" } });
  await act(async () => { fireEvent.click(submit); });
  const saved = fetcher.mock.calls.find(([, init]) => init?.method === "PUT");
  expect(JSON.parse(String(saved?.[1]?.body))).toMatchObject({ revision: 0, policy: { spotBudget: "10", futuresBudget: null } });
  expect(await screen.findByText("Revision 1")).toBeTruthy();
});

it("shows manual Binance balance refresh and expires account availability without polling", async () => {
  vi.useFakeTimers();
  const now = Date.now();
  const unavailable = { ...accountUnavailable(), refreshEnabled: true };
  const fetcher = vi.fn(async (_path: string, init?: RequestInit) => Response.json(init?.method === "POST" ? { ...unavailable,
    state: "fresh", reason: null, observedAt: now, expiresAt: now + 60_000,
    snapshot: { product: "spot", availableUsdt: "0.000000000000000000000001", assets: [
      { asset: "USDT", available: "0.000000000000000000000001", locked: "3", total: "3.000000000000000000000001" },
      { asset: "BTC", available: "0", locked: "0.000000000000000000000001", total: "0.000000000000000000000001" },
      { asset: "BNB", available: "0", locked: "0", total: "0" },
    ],
      commission: null, notes: [] } } : unavailable));
  vi.stubGlobal("fetch", fetcher);
  try {
    await act(async () => { render(<BinanceAccount product="spot" />); });
    expect(fetcher).toHaveBeenCalledOnce();
    fireEvent.change(screen.getByLabelText("Symbol for fees"), { target: { value: "ETHUSDT" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Refresh Binance account" })); });
    expect(fetcher.mock.calls[1]).toMatchObject(["/api/terminal/binance-account/spot/refresh", { method: "POST", body: '{"symbol":"ETHUSDT"}' }]);
    expect(screen.getByText("fresh")).toBeTruthy();
    expect(screen.getByText("Verified available USDT for allocation").parentElement?.textContent).toContain("0.000000000000000000000001");
    const lockedOnly = screen.getByRole("row", { name: /^BTC / });
    expect(within(lockedOnly).getAllByText("0.000000000000000000000001")).toHaveLength(2);
    expect(screen.getByText("3.000000000000000000000001")).toBeTruthy();
    expect(screen.getByText("Account commission unavailable.")).toBeTruthy();
    expect(screen.queryByRole("row", { name: /^BNB / })).toBeNull();
    fireEvent.click(screen.getByLabelText("Show zero-balance assets"));
    expect(screen.getByRole("row", { name: /^BNB / })).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.getByText("stale")).toBeTruthy();
    expect(screen.getByText("Verified available USDT for allocation").parentElement?.textContent).toContain("Unavailable");
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally { cleanup(); vi.useRealTimers(); }
});

it("checks the public egress IP only on operator action and shows the allowlist and permission warning", async () => {
  const now = Date.now();
  const unavailable = { ...accountUnavailable(), refreshEnabled: true };
  const connectivity = { trigger: "operator" as const, egressIp: "203.0.113.10", checkedAt: now, issue: null,
    warning: "Possible Binance API key, credential, permission or IP allowlist mismatch. Confirm the key has reading permission only. ArbiX never changes Binance permissions or IP restrictions automatically." };
  const fetcher = vi.fn(async (path: string) => Response.json(path === "/api/terminal/binance-account/spot/diagnostic" ?
    { ...unavailable, connectivity } : unavailable));
  vi.stubGlobal("fetch", fetcher);
  await act(async () => { render(<BinanceAccount product="spot" />); });
  expect(fetcher).toHaveBeenCalledOnce();
  expect(screen.queryByText(/Possible Binance API key/)).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check public egress IP" })); });
  expect(fetcher.mock.calls[1]).toMatchObject(["/api/terminal/binance-account/spot/diagnostic", { method: "POST", body: "{}",
    headers: { Accept: "application/json", "X-ArbiX-Account": "read-only", "Content-Type": "application/json" } }]);
  expect(screen.getByText(/Requested by operator/)).toBeTruthy();
  expect(screen.getByText(/Current public egress IP:/).parentElement?.textContent).toContain("203.0.113.10");
  expect(screen.getByText(/Allowlist and permission warning:/).parentElement?.textContent)
    .toContain("Possible Binance API key, credential, permission or IP allowlist mismatch.");
  expect(screen.getByText(/never changes Binance permissions or IP restrictions automatically/)).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("shows the egress diagnostic warning after a Binance -2015 refresh and when the public lookup fails", async () => {
  const now = Date.now();
  const unavailable = { ...accountUnavailable("usdm"), refreshEnabled: true };
  const denied = { ...unavailable, reason: "Binance USDⓈ-M account read failed. HTTP 400, Binance code -2015.",
    connectivity: { trigger: "binance-2015" as const, egressIp: null, checkedAt: now,
      issue: "Public egress IP lookup returned HTTP 503.",
      warning: "Possible Binance API key, credential, permission or IP allowlist mismatch. ArbiX never changes Binance permissions or IP restrictions automatically." } };
  const fetcher = vi.fn(async (_path: string, init?: RequestInit) => Response.json(init?.method === "POST" ? denied : unavailable));
  vi.stubGlobal("fetch", fetcher);
  await act(async () => { render(<BinanceAccount product="usdm" />); });
  expect(screen.queryByText(/Triggered by Binance code -2015/)).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Refresh Binance account" })); });
  expect(screen.getByText(/Triggered by Binance code -2015/)).toBeTruthy();
  expect(screen.getByText(/Public egress IP unavailable: Public egress IP lookup returned HTTP 503\./)).toBeTruthy();
  expect(screen.getByText(/Possible Binance API key, credential, permission or IP allowlist mismatch\./)).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("looks up Binance Futures commission and brackets for the selected contract without starting a refresh on load", async () => {
  const now = Date.now();
  const unavailable = { ...accountUnavailable("usdm"), refreshEnabled: true };
  const fetcher = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Response.json(unavailable);
    if (JSON.parse(String(init.body)).symbol !== "BTCUSDT") {
      return Response.json({ error: "Local account cooldown. Wait 15 seconds before refreshing either product." }, { status: 409 });
    }
    return Response.json({ ...unavailable, state: "fresh", reason: null, observedAt: now, expiresAt: now + 60_000,
      snapshot: { product: "usdm", walletBalance: "0.000000001", availableMargin: "0.0000000001", marginBalance: "0.000000001",
        initialMargin: "0", maintenanceMargin: "0", openOrderInitialMargin: "0", unrealizedPnl: "-0.00000000001",
        marginMode: "single-asset", availableUsdt: "0.0000000001",
        assets: [
          { asset: "BTC", available: "0", total: "0.000000000000000000000002", initialMargin: "0" },
          { asset: "USDC", available: "0", total: "0", initialMargin: "0" },
        ],
        positions: [], notes: [], commission: { symbol: "BTCUSDT", standard: { maker: "0.0002", taker: "0.0004", buyer: null, seller: null },
          special: null, tax: null, discount: null }, bracket: { symbol: "BTCUSDT", notionalCoefficient: null,
          tiers: [{ bracket: 1, maxInitialLeverage: 20, floor: "0", cap: "1000", maintenanceRatio: "0.005", cumulative: "0" }] } } });
  });
  vi.stubGlobal("fetch", fetcher);
  await act(async () => { render(<BinanceAccount product="usdm" />); });
  expect(fetcher).toHaveBeenCalledOnce();
  const input = screen.getByLabelText("Contract for commission and leverage brackets") as HTMLInputElement;
  expect(input.value).toBe("BTCUSDT");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Refresh Binance account" })); });
  expect(fetcher.mock.calls[1]).toMatchObject(["/api/terminal/binance-account/usdm/refresh", { method: "POST", body: '{"symbol":"BTCUSDT"}' }]);
  expect(screen.getByText("Account commission · BTCUSDT").closest("details")?.open).toBe(true);
  expect(screen.getByText("Account leverage brackets · BTCUSDT").closest("details")?.open).toBe(true);
  expect(screen.getByText("0.0004")).toBeTruthy();
  expect(screen.getByText("0.005")).toBeTruthy();
  expect(screen.getByText("Available margin · USDT").parentElement?.textContent).toContain("0.0000000001");
  expect(screen.getByText("-0.00000000001").classList.contains("paper-pnl--loss")).toBe(true);
  expect(within(screen.getByRole("row", { name: /^BTC / })).getByText("0.000000000000000000000002")).toBeTruthy();
  expect(screen.queryByRole("row", { name: /^USDC / })).toBeNull();
  fireEvent.change(input, { target: { value: "ETHUSDT" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Refresh Binance account" })); });
  expect(fetcher.mock.calls[2]).toMatchObject(["/api/terminal/binance-account/usdm/refresh", { method: "POST", body: '{"symbol":"ETHUSDT"}' }]);
  expect(screen.getByText(/Local account cooldown/)).toBeTruthy();
  expect(screen.queryByText("Account commission · ETHUSDT")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("shows the Futures standard estimate independently of unavailable account-specific commission", async () => {
  const fee = { symbol: "BTCUSDT", kind: "standard-estimate", version: "binance-usdt-perpetual-regular-v1",
    source: "Binance published schedule", maker: "0.0002", taker: "0.0005" };
  const fetcher = vi.fn(async () => Response.json({ ...accountUnavailable("usdm"), refreshEnabled: true,
    futuresPaperFee: fee, futuresFallbackFee: fee }));
  vi.stubGlobal("fetch", fetcher);
  await act(async () => { render(<BinanceAccount product="usdm" />); });
  expect(screen.getByText("Account-specific commission unavailable.")).toBeTruthy();
  expect(screen.getByText(/Binance standard estimate/).textContent).toContain("Taker fraction 0.0005");
  expect(screen.queryByText("Account commission · BTCUSDT")).toBeNull();
  expect(fetcher).toHaveBeenCalledOnce();
});

it("renders Momentum Surge research-only alongside all six existing strategies", async () => {
  const workspace: ResearchWorkspaceView = { interactive: false, datasets: [], news: { sources: [], events: [] }, screen: null, run: null,
    comparisons: [], strategies: RESEARCH_STRATEGIES.map((id) => ({ id, version: "1",
      label: id === MOMENTUM_SURGE_STRATEGY ? "Momentum Surge & High-Volume Breakout" : id,
      entryRule: "Confirmed closed-candle fixture", continuationRule: "Fixture continuation", stopBps: 100, targetBps: 200, maxBars: 10,
      ...(id === MOMENTUM_SURGE_STRATEGY && { researchOnly: true }) })) };
  vi.stubGlobal("fetch", vi.fn(async (path: string) => Response.json(path === "/api/terminal/research" ? workspace : terminalFixture(16_000))));
  open("/strategies");
  const label = await screen.findByText(/Momentum Surge & High-Volume Breakout/);
  expect(within(label.closest("tr")!).getByText("Research only")).toBeTruthy();
  expect(within(label.closest("table")!).getAllByRole("row")).toHaveLength(8);
});

it("runs a configured replay through the existing app and shows held-out evidence and attributed news", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const at = Date.UTC(2026, 0, 12);
  const fixture: ResearchWorkspaceView = { interactive: true, strategies: [{ id: "breakout", version: "1", label: "Breakout",
    entryRule: "Range break", continuationRule: "EMA slope", stopBps: 120, targetBps: 240, maxBars: 14 }],
    datasets: [{ id: "tape", instrumentId: "binance:usdm:SOLUSDT", interval: "1m", bars: 90, source: "fixture", trainPercent: 70 }],
    news: { sources: [{ id: "reviewed", status: "available", reason: null }], events: [{
      id: "receipt", title: "Reviewed public statement fixture", url: "https://example.org/1", source: "Reviewed publisher",
      kind: "statement", speaker: "Fixture speaker", publishedAt: at, availableAt: at + 10,
      instruments: ["binance:usdm:SOLUSDT"], relevance: "direct", sentiment: null, uncertainty: "unknown",
    }] }, screen: null, run: null, comparisons: [] };
  const metrics = { trades: 8, wins: 5, losses: 3, netPnl: "1.2", fees: "0.3", funding: "0.01",
    winRate: "62.5", expectancy: "0.15", profitFactor: "2", drawdown: "0.4", returnOverDrawdown: "3", unresolved: false };
  const post = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/terminal/research/replay") {
      post(init?.body);
      fixture.run = { id: 1, instrumentId: "binance:usdm:SOLUSDT", interval: "1m", source: "fixture", strategyId: "breakout",
        version: "1", state: "completed", processed: 90, bars: 90, error: null, inSample: metrics, outOfSample: metrics,
        datasetId: "tape", fingerprint: "a".repeat(64), newsFingerprint: "b".repeat(64), capital: "20", trainPercent: 70,
        directions: { long: metrics, short: { trades: 0, expectancy: null, drawdown: "0", unresolved: false } },
        folds: [{ trainFrom: at, testFrom: at + 100, through: at + 200, training: metrics, test: metrics }],
        curve: [{ at, equity: "20" }, { at: at + 100, equity: "21.2" }] };
      return Response.json(fixture);
    }
    return Response.json(path === "/api/terminal/research" ? fixture : terminalFixture(at));
  }));
  open("/backtesting");
  fireEvent.click(await screen.findByRole("button", { name: "Run replay" }));
  expect(await screen.findByRole("img", { name: "Simulated held-out equity" })).toBeTruthy();
  expect(screen.getByText("Walk-forward windows")).toBeTruthy();
  expect(JSON.parse(post.mock.calls[0]![0])).toEqual({ dataset: "tape", strategy: "breakout", capital: "20" });
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "News" }));
  expect((await screen.findByRole("link", { name: "Reviewed public statement fixture" })).getAttribute("href")).toBe("https://example.org/1");
  expect(screen.getByText(/Sentiment unavailable/)).toBeTruthy();
});

it("shows combined and separate fixture totals and updates through one scheduled read", async () => {
  vi.useFakeTimers();
  const backend = fixtureBackend();
  try {
    await act(async () => { open("/"); });
    expect(screen.getByText("34.90")).toBeTruthy();
    expect(screen.getByText("12.00")).toBeTruthy();
    expect(screen.getByText("14.00")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Demo portfolio equity over time" })).toBeTruthy();
    expect(screen.getAllByText("DEMO DATA")).not.toHaveLength(0);
    expect(screen.getByText("Persisted trading statistics unavailable")).toBeTruthy();
    const projections = () => backend.fetcher.mock.calls.filter(([path]) => path === "/api/terminal");
    expect(projections()).toHaveLength(1);
    backend.setTime(17_000);
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.getAllByText("Stale").length).toBeGreaterThan(0);
    backend.setTime(18_000);
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThan(0);
    expect(projections()).toHaveLength(3);
    backend.hidden.mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(projections()).toHaveLength(3);
    backend.hidden.mockReturnValue(false);
    await act(async () => { fireEvent(document, new Event("visibilitychange")); });
    expect(projections()).toHaveLength(4);
  } finally {
    cleanup();
  }
  await vi.advanceTimersByTimeAsync(10_000);
  expect(backend.fetcher.mock.calls.filter(([path]) => path === "/api/terminal")).toHaveLength(4);
});

it("virtualizes one positions page, selects the Futures instrument chart, and reaches the final fixture page", async () => {
  const { fetcher } = fixtureBackend();
  open("/positions");
  const table = await screen.findByRole("table", { name: "Positions" });
  expect(table.getAttribute("aria-rowcount")).toBe("101");
  expect(within(table).getAllByRole("row")).toHaveLength(13);
  const scroller = screen.getByLabelText("Scrollable positions");
  fireEvent.scroll(scroller, { target: { scrollTop: 800 } });
  expect(within(table).getAllByRole("row").at(-1)?.getAttribute("aria-rowindex")).toBe("29");
  const next = screen.getByRole("button", { name: "Next" });
  fireEvent.click(next);
  expect(await screen.findByText("31–60 of 100")).toBeTruthy();
  fireEvent.click(next);
  expect(await screen.findByText("61–90 of 100")).toBeTruthy();
  fireEvent.click(next);
  expect(await screen.findByText("91–100 of 100")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(true);
  const future = within(screen.getByRole("table")).getAllByRole("button", { name: /BTCUSDT.*Futures/ })[0]!;
  fireEvent.click(future);
  expect(await screen.findByRole("img", { name: "Fixture candlestick chart for binance:usdm:BTCUSDT" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "Technical indicators" })).toBeTruthy();
  expect(screen.getByText("Futures mark price")).toBeTruthy();
  expect(screen.getByText("Executable price")).toBeTruthy();
  expect(screen.getByText("Leverage")).toBeTruthy();
  expect(screen.getByText(/Forming candle/)).toBeTruthy();
  for (const label of ["Entry", "Exit", "Stop-loss", "Take-profit"]) expect(screen.getAllByText(label).length).toBeGreaterThan(1);
  fireEvent.click(screen.getByRole("button", { name: "1M" }));
  expect(await screen.findByRole("img", { name: "Fixture candlestick chart for binance:usdm:BTCUSDT" })).toBeTruthy();
  expect(fetcher.mock.calls.map(([path]) => path).filter((path) => path.startsWith("/api/terminal"))).toEqual([
    "/api/terminal?offset=0", "/api/terminal?offset=30", "/api/terminal?offset=60", "/api/terminal?offset=90",
    "/api/terminal?offset=90&chart=fixture-94&interval=1m", "/api/terminal?offset=90&chart=fixture-94&interval=1M",
  ]);
});

it("jumps directly past position 100 using the reported count and keeps the viewport bounded", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const fetcher = vi.fn(async (path: string) => {
    const url = new URL(path, "http://localhost");
    const offset = Number(url.searchParams.get("offset"));
    const frame = terminalFixture(Date.UTC(2026, 0, 12), 0);
    const total = 1_250;
    return Response.json({ ...frame, positions: {
      ...frame.positions, total, offset, nextOffset: offset + 30 < total ? offset + 30 : null,
      rows: frame.positions!.rows.slice(0, Math.min(30, total - offset)),
    } });
  });
  vi.stubGlobal("fetch", fetcher);
  open("/positions");
  const page = await screen.findByRole("spinbutton", { name: "Page" });
  fireEvent.change(page, { target: { value: "42" } });
  fireEvent.click(screen.getByRole("button", { name: "Go" }));
  expect(await screen.findByText("1231–1250 of 1250")).toBeTruthy();
  const table = screen.getByRole("table", { name: "Positions" });
  expect(table.getAttribute("aria-rowcount")).toBe("1251");
  expect(within(table).getAllByRole("row")).toHaveLength(13);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(true);
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/terminal?offset=0", "/api/terminal?offset=1230"]);
});

it("displays persisted daily counts, partial-exit net P&L and open exposure", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    ...terminalFixture(16_000), source: "spot-paper", futures: null,
    daily: { calendarDate: "2026-12-22", timeZone: "Asia/Dhaka", total: 3, profitable: 2, losing: 1, realizedNetPnl: "-0.25", winRate: "66.67" },
    openSummary: { count: 4, exitPending: 1, exposure: "5.2" },
  })));
  open("/");
  expect(await screen.findByText(/2026-12-22 Asia\/Dhaka/)).toBeTruthy();
  expect(screen.getByText("-0.25")).toBeTruthy();
  expect(screen.getByText("66.67%")).toBeTruthy();
  expect(screen.getByText("5.20")).toBeTruthy();
  expect(screen.queryByText("DEMO DATA")).toBeNull();
});

it("persists timezone and hour preferences and sends the reporting zone on the existing terminal read", async () => {
  const at = Date.UTC(2026, 11, 31, 18, 5);
  localStorage.removeItem("arbix.operator-time.v1");
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const fetcher = vi.fn(async (path: string, _init?: RequestInit) =>
    Response.json(path === "/api/terminal" ? terminalFixture(at) : {}));
  vi.stubGlobal("fetch", fetcher);
  const requestZone = () => new Headers(fetcher.mock.calls.filter(([path]) => path === "/api/terminal").at(-1)?.[1]?.headers)
    .get("X-Arbix-Reporting-Timezone");
  try {
    const first = open("/settings");
    const zone = screen.getByRole<HTMLSelectElement>("combobox", { name: "Timezone" });
    const hours = screen.getByRole<HTMLSelectElement>("combobox", { name: "Time format" });
    expect(zone.value).toBe("Asia/Dhaka");
    expect(hours.value).toBe("12");
    expect((await screen.findByTitle("2026-12-31T18:05:00.000Z")).textContent).toMatch(/12:05:00 AM/);
    expect(requestZone()).toBe("Asia/Dhaka");
    fireEvent.change(zone, { target: { value: "system" } });
    expect(requestZone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    fireEvent.change(zone, { target: { value: "UTC" } });
    fireEvent.change(hours, { target: { value: "24" } });
    first.unmount();
    open("/settings");
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Timezone" }).value).toBe("UTC");
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Time format" }).value).toBe("24");
    expect((await screen.findByTitle("2026-12-31T18:05:00.000Z")).textContent).toMatch(/18:05:00 UTC/);
    expect(requestZone()).toBe("UTC");
  } finally { localStorage.removeItem("arbix.operator-time.v1"); }
});

it("shows Binance Futures traded candles beside a separately labeled market mark", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const now = Date.UTC(2026, 11, 22, 12);
  const projection = { ...terminalFixture(now), source: "spot-paper", futures: null };
  const fetcher = vi.fn(async (path: string) => {
    if (path === "/api/terminal/binance-account/usdm") return Response.json(accountUnavailable("usdm"));
    if (path === "/api/terminal?offset=0&product=usdm") return Response.json(projection);
    if (path !== "/api/terminal?offset=0&chart=usdm-ETHUSDT&interval=1m&product=usdm") throw new Error("Unexpected query");
    return Response.json({ ...projection, chart: {
      instrumentId: "binance:usdm:ETHUSDT", positionId: "usdm-ETHUSDT", source: "binance", interval: "1m",
      observedAt: now, marketMark: { price: "106.75", time: now }, overlays: [],
      candles: [{ time: now, closeTime: now + 59_999, open: "103", high: "108", low: "101", close: "107", volume: "5" }],
    } });
  });
  vi.stubGlobal("fetch", fetcher);
  open("/futures");
  fireEvent.click(await screen.findByRole("button", { name: "ETHUSDT" }));
  expect(await screen.findByRole("img", { name: /Binance.*Futures candlestick chart for binance:usdm:ETHUSDT/ })).toBeTruthy();
  expect(screen.getByText(/Futures mark price 106.75/)).toBeTruthy();
  expect(screen.getByText("Last traded price 107.00")).toBeTruthy();
  expect(screen.getByText("Executable price unavailable")).toBeTruthy();
  expect(fetcher.mock.calls.filter(([path]) => !path.includes("/binance-account/")).length).toBe(2);
});

it("downgrades a retained Futures candle and mark snapshot when the shared refresh fails", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const now = Date.UTC(2026, 11, 22, 12);
  const snapshot = { ...terminalFixture(now), source: "spot-paper", futures: null };
  const terminal = vi.fn<(path: string) => Promise<Response>>()
    .mockImplementationOnce(async () => Response.json(snapshot))
    .mockImplementationOnce(async () => Response.json({ ...snapshot, chart: {
      instrumentId: "binance:usdm:BTCUSDT", positionId: "usdm-BTCUSDT", source: "binance", interval: "1m",
      observedAt: now, marketMark: { price: "106.75", time: now }, overlays: [],
      candles: [{ time: now, closeTime: now + 59_999, open: "103", high: "108", low: "101", close: "107", volume: "5" }],
    } }))
    .mockRejectedValue(new Error("Network unavailable"));
  const fetcher = vi.fn((path: string) => path === "/api/terminal/binance-account/usdm"
    ? Promise.resolve(Response.json(accountUnavailable("usdm"))) : terminal(path));
  vi.stubGlobal("fetch", fetcher);
  await act(async () => { open("/futures"); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "BTCUSDT" })); });
  expect(screen.getByText("Fresh candles")).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
  expect(screen.getByText("Stale candles")).toBeTruthy();
  expect(screen.getByText(/Futures mark price 106.75 · Stale/)).toBeTruthy();
  expect(terminal.mock.calls.map(([path]) => path)).toEqual(["/api/terminal?offset=0&product=usdm",
    "/api/terminal?offset=0&chart=usdm-BTCUSDT&interval=1m&product=usdm", "/api/terminal?offset=0&product=usdm"]);
});
