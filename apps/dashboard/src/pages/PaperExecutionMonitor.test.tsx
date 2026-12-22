// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { DashboardShell } from "../components/shell";
import { scannerPayloadFixture } from "../test/arbitrage-fixtures";
import { PaperExecutionMonitor } from "./PaperExecutionMonitor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the read-only preview and disables Start while retaining Emergency Stop", async () => {
  const response = {
    status: "stopped", masterState: "STOPPED", mode: "paper-only", executionReady: false,
    activeExecutionCount: 0, unresolvedExecutionCount: 0, readOnlyPreview: true, canStart: false,
    canEmergencyStop: true, paperAutomation: { state: "disabled", submissions: 0,
      lastEstimatedNetProfit: null, lastOutcome: null },
  };
  const fetcher = vi.fn(async (_path: string) => Response.json(response));
  vi.stubGlobal("fetch", fetcher);
  render(
    <MemoryRouter initialEntries={["/paper-execution"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes><Route element={<DashboardShell />}><Route path="paper-execution" element={<PaperExecutionMonitor />} /></Route></Routes>
    </MemoryRouter>,
  );
  const controls = within(screen.getByRole("region", { name: "Engine Control" }));
  expect(await controls.findByText("Read-only preview")).toBeTruthy();
  expect(controls.getByText("STOPPED")).toBeTruthy();
  expect(controls.getByText("Paper automation · Disabled")).toBeTruthy();
  const start = controls.getByRole<HTMLButtonElement>("button", { name: "Start" });
  expect(start.disabled).toBe(true);
  expect(controls.getByRole<HTMLButtonElement>("button", { name: "Emergency stop" }).disabled).toBe(false);
  fireEvent.click(start);
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/status?view=paper-execution"]);
});

it.each([["BTC", false, false], ["ETH", false, false], ["BTC", true, false], ["BTC", false, true]] as const)(
  "reads one scoped status snapshot for %s (offline OKX %s, bidirectional %s) and separates diagnostics from settled paper results",
  async (baseAsset, offline, bidirectional) => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const symbol = `${baseAsset}/USDT`;
  const observation = { observedAt: now, symbol, stage: "recheck",
    diagnostics: { ...scannerPayloadFixture.diagnostics, staleOrderBook: 2 },
    evaluatedDirections: 0, rejectedDirections: 2, skippedMarkets: 0, positiveCandidates: 0 };
  const buyLeg = { exchange: "binance", status: "filled", filledAmount: "0.1", filledQuoteAmount: "10",
    residualBaseExposure: "0.1", feeAsset: "USDT", feeAmount: "0.01", feeQuoteValue: "0.01", reason: null };
  const economicsQuote = { symbol, buyExchange: "binance", sellExchange: "bybit", evaluatedAt: now - 42,
    bestAsk: "100", bestBid: "100.15", quantity: "0.1", buyCost: "10.01", sellRevenue: "10.015",
    grossProfit: "0.005", buyFee: "0.01001", sellFee: "0.010015", netProfit: "-0.015025", topOfBookSpreadBps: "15",
    feeBreakEvenSpreadBps: "20.02002002002002002", minimumNetShortfall: "0.025025", funding: "funded",
    ...(bidirectional && { netBuyBase: "0.0999", buyQuoteDebit: "10.01", sellBaseDebit: "0.1", netSellQuote: "10.004985" }) };
  const extraRoutes = offline ? [["binance", "okx"], ["okx", "binance"], ["bybit", "okx"], ["okx", "bybit"]]
    .map(([buyExchange, sellExchange]) => ({ symbol, buyExchange, sellExchange, lastEvaluatedAt: now - 42,
      freshness: buyExchange === "okx" ? "stale" : "unavailable",
      quote: buyExchange === "okx" ? { ...economicsQuote, buyExchange, sellExchange, funding: "unfunded" } : null })) : [];
  const response = {
    status: "running", masterState: "RUNNING", mode: "paper-only", executionReady: false, activeExecutionCount: 0,
    unresolvedExecutionCount: 1, paperAutomation: { state: "paused", submissions: 1,
      lastEstimatedNetProfit: "0.08", lastOutcome: "Sell leg pending reconciliation." },
    paperMonitor: {
      sampledAt: now,
      trial: { symbol, venues: offline ? ["binance", "bybit", "okx"] : ["binance", "bybit"],
        fundedDirection: offline || bidirectional ? null : { buyExchange: "binance", sellExchange: "bybit" },
        ...(bidirectional && { fundingProfile: "bidirectional", quantities: ["0.05", "0.075", "0.1"] }),
        referenceMark: "100", quantity: "0.1", windowSeconds: 90, submissionLimit: 1, endsAt: now + 60_000, timedOut: false },
      ...(!offline && { spotFees: [
        { venue: "binance", configuration: { venue: "binance", symbol,
          status: "account-verified", source: "Fixture commission receipt", version: "fee-v2", observedAt: "2026-12-21T11:00:00Z",
          buy: { maker: "0.0007", taker: "0.0009", asset: "base" }, sell: { maker: "0.00075", taker: "0.0012", asset: "quote" } } },
        { venue: "bybit", configuration: baseAsset === "ETH" ? null : { venue: "bybit", symbol,
          status: "estimated", source: "Fixture public schedule", version: "standard-v1", observedAt: null,
          buy: { maker: "0.001", taker: "0.001", asset: "base" }, sell: { maker: "0.001", taker: "0.001", asset: "quote" } } },
      ] }),
      marketEconomics: { minimumNetProfit: "0.01", directions: [
        { symbol, buyExchange: "binance", sellExchange: "bybit", lastEvaluatedAt: now - 42,
          freshness: baseAsset === "ETH" ? "stale" : "fresh", quote: economicsQuote },
        { symbol, buyExchange: "bybit", sellExchange: "binance", lastEvaluatedAt: now - 42, freshness: "unavailable", quote: null },
        ...extraRoutes,
      ], bestFundedQuote: economicsQuote },
      books: [
        { exchange: "binance", symbol, connection: "connected", updatedAt: now - 42, ageMs: 42, freshness: "fresh" },
        { exchange: "bybit", symbol, connection: "disconnected", updatedAt: now - 3000, ageMs: 3000, freshness: "unavailable" },
      ],
      automation: { lastObservation: observation, lastCandidate: {
        symbol, buyExchange: "binance", sellExchange: "bybit", quantity: "0.1", detectedAt: now - 250,
        estimatedNetProfit: "0.09", estimatedFees: "0.0201", recheckedAt: now, recheckedNetProfit: "0.08",
        recheckedFees: "0.0202", delayedSlippage: "-0.006",
      } },
      diagnosticObservation: null, diagnosticEstimate: null,
      executions: [{ cycleId: "cycle-1", symbol, baseAsset, quoteAsset: "USDT",
        expectedQuantity: "0.1", status: "unresolved", resolution: null, reason: "Awaiting reconciliation",
        buyLeg, sellLeg: { ...buyLeg, exchange: "bybit", status: "pending", filledAmount: "0", filledQuoteAmount: "0",
          feeAsset: null, feeAmount: "0", feeQuoteValue: "0", residualBaseExposure: "0" },
      }],
      capital: { activeGlobalCapitalLimit: "38", activeGlobalExposure: "20.2",
        exchangeAllocations: offline ? { binance: "13", bybit: "13", okx: "12" } : { binance: "19.25", bybit: "18.75" }, reservations: [
        { id: "hold-1", executionId: "cycle-1", status: "ACTIVE", amount: "10.1", quoteAsset: "USDT",
          buyExchange: "binance", sellExchange: "bybit" },
      ] },
      lastReport: { endedAt: now - 60_000, stopConfirmed: true,
        settledPaper: { cycles: 1, netProfit: "-0.017" }, settlementError: null },
      reportError: null, system: { cpuMicros: { user: 900_000, system: 100_000 }, rssBytes: 104_857_600,
        uptimeSeconds: 70, storage: "file-backed", storageError: null },
    },
  };
  const fetcher = vi.fn(async (_path: string) => Response.json(response));
  vi.stubGlobal("fetch", fetcher);
  render(
    <MemoryRouter initialEntries={["/paper-execution"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes><Route element={<DashboardShell />}><Route path="paper-execution" element={<PaperExecutionMonitor />} /></Route></Routes>
    </MemoryRouter>,
  );
  expect(await screen.findByRole("heading", { name: "Candidate and recheck" })).toBeTruthy();
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/status?view=paper-execution"]);
  const pane = within(screen.getByRole("region", { name: "Paper execution status" }));
  expect(pane.getByText("0.08")).toBeTruthy();
  expect(pane.getByText("-0.017")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Market Economics" })).toBeTruthy();
  if (!offline) {
    const fees = within(screen.getByRole("table", { name: `${symbol} spot fees` }));
    expect(fees.getByText(`0.07% / 0.09% · ${baseAsset}`)).toBeTruthy();
    expect(fees.getByText("0.075% / 0.12% · USDT")).toBeTruthy();
    expect(fees.getByText("Account verified (operator attested)")).toBeTruthy();
    expect(fees.getByText("Fixture commission receipt · fee-v2")).toBeTruthy();
    expect(fees.getByText(baseAsset === "ETH" ? /Fee configuration missing/ : "Estimated")).toBeTruthy();
  }
  const economicCells = (row: string) => within(screen.getByRole("row", { name: new RegExp(`^${row}`) }))
    .getAllByRole("cell").map((cell) => cell.textContent);
  expect(economicCells("Estimated gross profit").slice(0, 2)).toEqual(["0.005 USDT", "Unavailable"]);
  expect(economicCells("Estimated net P&L").at(-1)).toBe("-0.015025 USDT");
  expect(economicCells("Estimated buy fee")[0]).toBe("0.01001 USDT");
  expect(economicCells("Estimated sell fee")[0]).toBe("0.010015 USDT");
  expect(economicCells("Fee-only break-even spread")[0]).toBe("20.02 bps");
  expect(economicCells("Minimum-net shortfall")[0]).toBe("0.025025 USDT");
  expect(economicCells("Funding at evaluation")).toEqual(offline
    ? ["Funded", "Unknown", "Unknown", "Unfunded", "Unknown", "Unfunded", "Funded"]
    : ["Funded", "Unknown", "Funded"]);
  expect(economicCells("Last evaluation")[0]).toBe(new Date(now - 42).toISOString());
  expect(screen.getByText(baseAsset === "ETH" ? "Stale quote" : "Fresh quote")).toBeTruthy();
  expect(screen.getByText("Best funded this session")).toBeTruthy();
  expect(screen.getByText("disconnected")).toBeTruthy();
  expect(screen.getByText("42 ms")).toBeTruthy();
  expect(screen.getByText("stale order book (2)")).toBeTruthy();
  expect(screen.getByText("Estimated delayed slippage -0.006 USDT")).toBeTruthy();
  expect(screen.getByText("Binance · filled")).toBeTruthy();
  expect(screen.getByText("Bybit · pending")).toBeTruthy();
  expect(screen.getByText(`Residual 0.1 ${baseAsset}`)).toBeTruthy();
  expect(screen.getByText("10.1 USDT")).toBeTruthy();
  expect(screen.getByText("100.0 MiB")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "PAPER-03 trial" })).toBeTruthy();
  expect(screen.getByText(offline ? "Venue scope · Binance, Bybit, and OKX" : "Venue scope · Binance and Bybit")).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: /^Binance buy.*Bybit sell/ })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: /Bybit buy.*Binance sell.*Unavailable/ })).toBeTruthy();
  expect(screen.getByRole("heading", { name: `${symbol} feed` })).toBeTruthy();
  if (offline) {
    expect(screen.getByRole("columnheader", { name: /OKX buy.*Binance sell.*Stale/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /Bybit buy.*OKX sell.*Unavailable/ })).toBeTruthy();
    expect(screen.getByText("Allocations · Binance 13 USDT · Bybit 13 USDT · OKX 12 USDT")).toBeTruthy();
  } else {
    if (bidirectional) {
      expect(screen.getByText("Bidirectional funding")).toBeTruthy();
      expect(economicCells("Net received base")[0]).toBe("0.0999 BTC");
      expect(economicCells("Buy quote debit")[0]).toBe("10.01 USDT");
    } else expect(screen.getByText("Funded direction at setup · Buy on Binance · Sell on Bybit")).toBeTruthy();
    expect(screen.getByText("Allocations · Binance 19.25 USDT · Bybit 18.75 USDT")).toBeTruthy();
  }
  const sizeLabel = bidirectional ? "Sizes 0.05, 0.075, 0.1" : "Size 0.1";
  expect(screen.getByText(new RegExp(`Reference 100 USDT/${baseAsset} · ${sizeLabel} ${baseAsset}`))).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.getByText(/up to 1 guarded submission/)).toBeTruthy();
  expect(screen.getByText(/Stop deadline/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
});
