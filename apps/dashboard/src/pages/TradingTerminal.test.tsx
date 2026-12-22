// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { terminalFixture } from "../../../market-engine/src/api/terminal-fixture";
import type { TerminalProjection } from "../../../../packages/shared-types/src/terminal";
import { TradingTerminal } from "./TradingTerminal";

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
  open("/terminal/positions");
  const row = within(await screen.findByRole("table")).getAllByRole("row")[1]!;
  expect(within(row).getByText("Spot trend following")).toBeTruthy();
  expect(within(row).getByText("-0.12")).toBeTruthy();
  expect(within(row).getByText("0.02")).toBeTruthy();
  expect(within(row).getByText("2026-12-22 12:00:00")).toBeTruthy();
  expect(within(row).getByText("exit pending").getAttribute("title")).toBe("hard stop-loss");
  expect(screen.getByText("Read-only preview")).toBeTruthy();
  expect(screen.getByText(/Futures inactive/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Start Spot" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Light mode" }));
  expect(screen.getByRole("button", { name: "Dark mode" })).toBeTruthy();
  expect(localStorage.getItem("arbix-terminal-theme")).toBe("light");
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/terminal?offset=0"]);
});

function fixtureBackend() {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  let time = 16_000;
  const fetcher = vi.fn(async (path: string) => {
    const url = new URL(path, "http://localhost");
    if (url.pathname !== "/api/terminal") throw new Error("Unexpected read.");
    const offset = url.searchParams.get("offset");
    return Response.json(terminalFixture(time, offset === null ? undefined : Number(offset), url.searchParams.get("chart") ?? undefined));
  });
  vi.stubGlobal("fetch", fetcher);
  return { fetcher, hidden, setTime: (value: number) => { time = value; } };
}

function open(path: string) {
  return render(<MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <TradingTerminal />
  </MemoryRouter>);
}

it("shows combined and separate fixture totals and updates through one scheduled read", async () => {
  vi.useFakeTimers();
  const backend = fixtureBackend();
  try {
    await act(async () => { open("/terminal"); });
    expect(screen.getByText("34.90")).toBeTruthy();
    expect(screen.getByText("12.00 USDT")).toBeTruthy();
    expect(screen.getByText("14.00 USDT")).toBeTruthy();
    expect(screen.getByText("DEMO DATA")).toBeTruthy();
    expect(backend.fetcher.mock.calls).toEqual([["/api/terminal", expect.any(Object)]]);
    backend.setTime(17_000);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(screen.getAllByText("Stale").length).toBeGreaterThan(0);
    backend.setTime(18_000);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThan(0);
    expect(backend.fetcher).toHaveBeenCalledTimes(3);
    backend.hidden.mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(backend.fetcher).toHaveBeenCalledTimes(3);
    backend.hidden.mockReturnValue(false);
    await act(async () => { fireEvent(document, new Event("visibilitychange")); });
    expect(backend.fetcher).toHaveBeenCalledTimes(4);
  } finally {
    cleanup();
  }
  await vi.advanceTimersByTimeAsync(10_000);
  expect(backend.fetcher).toHaveBeenCalledTimes(4);
});

it("virtualizes one positions page, selects the Futures instrument chart, and reaches the final fixture page", async () => {
  const { fetcher } = fixtureBackend();
  open("/terminal/positions");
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
  for (const label of ["Entry", "Exit", "Stop-loss", "Take-profit"]) expect(screen.getAllByText(label).length).toBeGreaterThan(1);
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
    "/api/terminal?offset=0", "/api/terminal?offset=30", "/api/terminal?offset=60", "/api/terminal?offset=90",
    "/api/terminal?offset=90&chart=fixture-94",
  ]);
});
