// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { loadResearchWorkspace } from "../api";
import { ForwardShadow, NewsEvents, PatternShadow, SavedValidation, StrategyDecisions } from "./StrategyResearch";
import { PaperWatchlist } from "./PaperEvidence";
import { ShadowPositions } from "./ShadowPositions";
import type { ResearchSignal } from "../../../../packages/shared-types/src/strategy-research";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("selects pattern-shadow capture explicitly and separates Spot BUY from Futures LONG and SHORT", async () => {
  const value = { state: "stopped", observations: 0, id: null, issue: null, sides: ["BUY", "LONG", "SHORT"].map((side) => ({ side,
    baseline: 0, assisted: 0, withSupport: 0, baselineCloses: 0, assistedCloses: 0, baselineExpectancy: null, assistedExpectancy: null })) };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ interactive: true, strategies: [], news: { sources: [], events: [] },
    screen: null, run: null, datasets: [], comparisons: [], patternShadow: value })));
  const state = (await loadResearchWorkspace(new AbortController().signal)).patternShadow!;
  const action = vi.fn();
  const { rerender } = render(<PatternShadow view={state} working={false} act={action} />);
  expect(action).not.toHaveBeenCalled();
  for (const side of ["BUY", "LONG", "SHORT"]) expect(screen.getByText(side)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start Pattern Shadow" }));
  expect(action).toHaveBeenCalledWith("pattern-shadow-start", { spot: "XRPUSDT", futures: "STRKUSDT", minutes: 15 });
  rerender(<PatternShadow view={{ ...state, state: "running" }} working={false} act={action} />);
  fireEvent.click(screen.getByRole("button", { name: "Stop Pattern Shadow" }));
  expect(action).toHaveBeenLastCalledWith("pattern-shadow-stop");
});

it("renders blank Spot diagnostics without a direction and independently expires displayed levels", async () => {
  vi.useFakeTimers();
  try {
    const at = Date.now();
    const instrumentId = "binance:spot:BTCUSDT";
    const inactive = { instrumentId, side: "BUY" as const, entryLevel: null,
      strategy: "Breakout v1", evidence: null, observedAt: at, reason: "Spot engine stopped." } as const;
    render(<MemoryRouter><PaperWatchlist entries={[inactive]} />
      <PaperWatchlist entries={[{ ...inactive, entryLevel: "100", stopLoss: "98", takeProfit: "102", expiresAt: at + 500 }]} />
      <StrategyDecisions entries={[{ instrumentId, interval: "1m", strategyId: "breakout", version: "1", at,
        expiresAt: at + 1000, confirmedAt: at, side: "BUY", entry: "100", stop: "98", target: "102",
        decision: "conditional", reason: "Fresh fixture", context: [], expectedNet: "0.1", rank: null,
        analysis: { source: "recorded", support: "98", resistance: "102", higherTimeframe: "aligned", structure: ["BOS"], scenarios: [],
          economics: { quantity: "0.19", targetNet: "0.4", stopRisk: "0.2", rewardToRisk: "2", feeSource: "Published estimate", adverseFunding: "0" } },
      }]} /></MemoryRouter>);
    const [inactiveTable, spotTable, strategyTable] = screen.getAllByRole("table");
    expect(within(inactiveTable!).getByText("No active setup")).toBeTruthy();
    expect(within(inactiveTable!).queryByText("BUY")).toBeNull();
    expect(within(spotTable!).getByText("BUY")).toBeTruthy();
    expect(within(strategyTable!).getByText(/BUY · 100/)).toBeTruthy();
    expect(within(strategyTable!).getByText(/Modeled target net/)).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(within(spotTable!).getByText("No active setup")).toBeTruthy();
    expect(within(spotTable!).queryByText("100.00")).toBeNull();
    expect(within(strategyTable!).getByText("Abstain")).toBeTruthy();
    expect(within(strategyTable!).getByText("Detailed evidence expired.")).toBeTruthy();
    expect(within(strategyTable!).queryByText(/SL 98/)).toBeNull();
    expect(within(strategyTable!).queryByText(/Modeled target net/)).toBeNull();
  } finally {
    cleanup();
    vi.useRealTimers();
  }
});

it("orders recent evidence ahead of expired rows and reorders at the expiry deadline", async () => {
  vi.useFakeTimers();
  try {
    const at = Date.now();
    const base: ResearchSignal = { instrumentId: "binance:spot:BTCUSDT", interval: "15m", strategyId: "smc", version: "1", at,
      confirmedAt: at - 1000, side: "BUY", entry: "100", stop: "98", target: "102", decision: "conditional",
      reason: "Fresh fixture", context: ["Volatility-buffered target 102"], expectedNet: null, rank: null };
    render(<StrategyDecisions entries={[
      { ...base, instrumentId: "binance:spot:XRPUSDT", expiresAt: at },
      { ...base, instrumentId: "binance:spot:SOLUSDT", at: at - 300, expiresAt: at + 1000 },
      { ...base, expiresAt: at + 500 },
    ]} />);
    const rows = () => screen.getAllByRole("row").slice(1);
    expect(rows().map((row) => row.querySelector("td")?.textContent)).toEqual(["BTCUSDT Spot · 15m", "SOLUSDT Spot · 15m", "XRPUSDT Spot · 15m"]);
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(rows()[0]!.textContent).toContain("SOLUSDT Spot");
    expect(within(rows()[1]!).getByText("Abstain")).toBeTruthy();
    expect(within(rows()[1]!).queryByText(/BUY|target 102|SL 98/)).toBeNull();
  } finally {
    cleanup();
    vi.useRealTimers();
  }
});

it("decodes and displays source authenticity and measured news returns with separate unavailable values", async () => {
  const at = 1797968460000;
  const event = { id: "test", title: "Bitcoin regulatory notice", url: "https://www.sec.gov/news/test", source: "U.S. SEC",
    kind: "announcement", speaker: null, publishedAt: at, availableAt: at, instruments: ["binance:spot:BTCUSDT"],
    relevance: "direct", uncertainty: "unknown", sentiment: null, provenance: { category: "regulatory-macro", authenticity: "first-party",
      confidence: "source-attributed", reference: "Publisher fixture", likelyImpact: null }, reactions: [{ instrumentId: "binance:spot:BTCUSDT",
      beforeAt: at - 1, throughAt: at + 300_000, sampledAt: at + 310_000, returnBps: "-10" }] };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ interactive: false, strategies: [], screen: null, run: null, comparisons: [], datasets: [], news: {
    events: [event], sources: [{ id: "sec", status: "available", category: "regulatory-macro", publisher: "U.S. SEC", reason: null, checkedAt: at }],
  } })));
  const workspace = await loadResearchWorkspace(new AbortController().signal);
  render(<NewsEvents events={workspace.news.events} />);
  expect(screen.getByRole("link", { name: event.title })).toBeTruthy();
  expect(screen.getByText(/first-party.*Likely impact unavailable/)).toBeTruthy();
  expect(screen.getByText(/Observed return.*-10.*Attribution undetermined/)).toBeTruthy();
});

describe("saved research validation", () => {
  it("decodes actual samples and keeps shadow gains separate from operator approval", async () => {
    const evidence = { windows: 2, closed: 3, net: "0.12", expectancy: "0.04", worstDrawdown: "0.08", unresolved: 0 };
    const row = { instrumentId: "binance:spot:BTCUSDT", strategyId: "smc", heldOut: evidence, shadow: evidence,
      priorityScore: null, approval: "unapproved", catalogueEligible: false, reviewedPaper: { closed: 0, net: null } };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      interactive: false, strategies: [], news: { sources: [], events: [] }, screen: null, run: null, comparisons: [], datasets: [],
      validation: { asOf: 1797968460000, windows: { complete: 2, planned: 3 }, shadowSessions: { complete: 1, planned: 1 },
        rows: [row, { ...row, instrumentId: "binance:spot:SOLUSDT", strategyId: "breakout", approval: "expired",
          reviewedPaper: { closed: 2, net: "-0.07" } }] },
    })));
    const workspace = await loadResearchWorkspace(new AbortController().signal);
    render(<SavedValidation value={workspace.validation} />);
    expect(screen.getByText(/Held-out windows 2\/3/)).toBeTruthy();
    expect(screen.getByText("No operator approval")).toBeTruthy();
    expect(screen.getByText("0/5 closes")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Instrument"), { target: { value: "binance:spot:SOLUSDT" } });
    expect(screen.getByText("Approval expired")).toBeTruthy();
    expect(screen.getByText("2/5 closes")).toBeTruthy();
    expect(screen.queryByText("No operator approval")).toBeNull();
  });

  it("decodes and renders independent shadow controls with breakout as the default result view", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      interactive: true, strategies: [], news: { sources: [], events: [] }, screen: null, run: null, comparisons: [], datasets: [],
      shadow: { state: "stopped", startedAt: null, endsAt: null, attempts: 0, saved: 0, message: null, instruments: [],
        results: [{ instrumentId: "binance:spot:BTCUSDT", strategyId: "breakout", samples: 3, closed: 1,
          net: "0.02", drawdown: "0.1", open: false, approval: "unapproved", evidenceReady: false },
        { instrumentId: "binance:spot:XRPUSDT", strategyId: "smc", samples: 3, closed: 0, net: "0", drawdown: "0.01",
          open: true, approval: "unapproved", evidenceReady: false, position: {
            id: "shadow-XRPUSDT-smc", instrumentId: "binance:spot:XRPUSDT", strategyId: "smc",
            entry: "0.7686", enteredAt: 1797970981769, entryReason: "Recorded fixture", quantity: "25.6",
            mark: "0.7687", markAt: 1797971041898, unrealized: "-0.04", closedNet: "0", fees: "0.019",
            drawdown: "0.01", stop: "0.76", target: "0.79", stopDistance: "0.0087", targetDistance: "0.0213",
            decision: "Holding under the strategy continuation rule.",
          } }] },
    })));
    const value = await loadResearchWorkspace(new AbortController().signal);
    const start = vi.fn();
    const stop = vi.fn();
    const { rerender } = render(<ForwardShadow value={value} disabled={false} start={start} stop={stop} />);
    expect(screen.getByText("BTCUSDT Spot")).toBeTruthy();
    expect(screen.getByText("No operator approval")).toBeTruthy();
    expect(screen.getByText("Open simulations across all strategies · XRPUSDT Spot smc")).toBeTruthy();
    expect(screen.getByText("Flat")).toBeTruthy();
    expect(screen.queryByText("Open simulation")).toBeNull();
    fireEvent.change(screen.getByLabelText("Result strategy"), { target: { value: "smc" } });
    expect(screen.getByText("Open simulation")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start shadow" }));
    expect(start).toHaveBeenCalledWith({ symbols: ["BTCUSDT", "SOLUSDT", "XRPUSDT"], minutes: 4 });
    rerender(<ForwardShadow value={{ ...value, shadow: { ...value.shadow!, state: "running" } }} disabled={false} start={start} stop={stop} />);
    expect((screen.getByRole("button", { name: "Start shadow" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Stop shadow" }));
    expect(stop).toHaveBeenCalledOnce();
  });
  it("shows a saved shadow position separately with its sampled bid and chart control", () => {
    const select = vi.fn();
    render(<ShadowPositions now={1797971088194} select={select} rows={[{
      id: "shadow-BTCUSDT-breakout", instrumentId: "binance:spot:BTCUSDT", strategyId: "breakout", entry: "45578.679503",
      enteredAt: 1797970981769, entryReason: "Closed price broke the range.", quantity: "0.00043", mark: "45554.56", markAt: 1797971041898,
      unrealized: "-0.0554", closedNet: "0", fees: "0.019598832186", drawdown: "0.029970218476", stop: "45038.36532",
      target: "46679.43936", stopDistance: "516.19468", targetDistance: "1124.87936", decision: "Holding under the strategy continuation rule.",
    }]} />);
    expect(screen.getByText("SHADOW")).toBeTruthy();
    expect(screen.getByText(/Last sampled/)).toBeTruthy();
    expect(screen.getByText(/Position fees/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "BTCUSDT" }));
    expect(select).toHaveBeenCalledWith("shadow-BTCUSDT-breakout");
  });
});
