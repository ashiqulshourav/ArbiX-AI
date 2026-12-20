// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { DashboardShell } from "../components/shell";
import { scannerPayloadFixture } from "../test/arbitrage-fixtures";
import { PaperExecutionMonitor } from "./PaperExecutionMonitor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("reads one scoped status snapshot and separates diagnostics from settled paper results", async () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const observation = { observedAt: now, symbol: "BTC/USDT", stage: "recheck",
    diagnostics: { ...scannerPayloadFixture.diagnostics, staleOrderBook: 2 },
    evaluatedDirections: 0, rejectedDirections: 2, skippedMarkets: 0, positiveCandidates: 0 };
  const buyLeg = { exchange: "binance", status: "filled", filledAmount: "0.1", filledQuoteAmount: "10",
    residualBaseExposure: "0.1", feeAsset: "USDT", feeAmount: "0.01", feeQuoteValue: "0.01", reason: null };
  const response = {
    status: "running", masterState: "RUNNING", mode: "paper-only", executionReady: false, activeExecutionCount: 0,
    unresolvedExecutionCount: 1, paperAutomation: { state: "paused", submissions: 1,
      lastEstimatedNetProfit: "0.08", lastOutcome: "Sell leg pending reconciliation." },
    paperMonitor: {
      sampledAt: now,
      trial: { referenceMark: "100", quantity: "0.1", windowSeconds: 90, submissionLimit: 1, endsAt: now + 60_000, timedOut: false },
      books: [
        { exchange: "binance", symbol: "BTC/USDT", connection: "connected", updatedAt: now - 42, ageMs: 42, freshness: "fresh" },
        { exchange: "bybit", symbol: "BTC/USDT", connection: "disconnected", updatedAt: now - 3000, ageMs: 3000, freshness: "unavailable" },
      ],
      automation: { lastObservation: observation, lastCandidate: {
        symbol: "BTC/USDT", buyExchange: "binance", sellExchange: "bybit", quantity: "0.1", detectedAt: now - 250,
        estimatedNetProfit: "0.09", estimatedFees: "0.0201", recheckedAt: now, recheckedNetProfit: "0.08",
        recheckedFees: "0.0202", delayedSlippage: "-0.006",
      } },
      diagnosticObservation: null, diagnosticEstimate: null,
      executions: [{ cycleId: "cycle-1", symbol: "BTC/USDT", baseAsset: "BTC", quoteAsset: "USDT",
        expectedQuantity: "0.1", status: "unresolved", resolution: null, reason: "Awaiting reconciliation",
        buyLeg, sellLeg: { ...buyLeg, exchange: "bybit", status: "pending", filledAmount: "0", filledQuoteAmount: "0",
          feeAsset: null, feeAmount: "0", feeQuoteValue: "0", residualBaseExposure: "0" },
      }],
      capital: { activeGlobalCapitalLimit: "42", activeGlobalExposure: "20.2", reservations: [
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
  expect(screen.getByText("disconnected")).toBeTruthy();
  expect(screen.getByText("42 ms")).toBeTruthy();
  expect(screen.getByText("stale order book (2)")).toBeTruthy();
  expect(screen.getByText("Estimated delayed slippage -0.006 USDT")).toBeTruthy();
  expect(screen.getByText("Binance · filled")).toBeTruthy();
  expect(screen.getByText("Bybit · pending")).toBeTruthy();
  expect(screen.getByText("Residual 0.1 BTC")).toBeTruthy();
  expect(screen.getByText("10.1 USDT")).toBeTruthy();
  expect(screen.getByText("100.0 MiB")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "PAPER-03 trial" })).toBeTruthy();
  expect(screen.getByText(/up to 1 guarded submission/)).toBeTruthy();
  expect(screen.getByText(/Stop deadline/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
});
