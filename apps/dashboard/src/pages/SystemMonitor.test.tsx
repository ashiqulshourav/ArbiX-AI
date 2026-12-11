// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ArbitragePayload,
  EngineStatusPayload,
  HealthPayload,
  OrderBookSummary,
  OverviewSnapshot,
  RuntimeMarketStatus,
} from "../api";
import type { DashboardOutletContext } from "../components/shell";
import { scannerPayloadFixture } from "../test/arbitrage-fixtures";
import "../styles.css";
import { SystemMonitor } from "./SystemMonitor";

afterEach(cleanup);

const healthData: HealthPayload = {
  status: "ok",
  service: "arbix-market-engine",
  timestamp: "2026-12-11T18:00:00.000Z",
  uptimeSeconds: 3600,
  mode: "paper-only",
  executionReady: false,
};

const runtimeMarkets: RuntimeMarketStatus = {
  discovered: 30,
  mapped: 20,
  selected: 4,
  symbols: ["BTC/USDT", "ETH/USDT", "SOL/USDT", "XRP/USDT"],
  exchangeCounts: { binance: 4, bybit: 3, okx: 2 },
  failedExchanges: ["okx"],
};

const engineData: EngineStatusPayload = {
  status: "RUNNING",
  masterState: "RUNNING",
  mode: "paper-only",
  executionReady: false,
  activeExecutionCount: 1,
  unresolvedExecutionCount: 0,
  startupError: null,
  shutdownReason: null,
  configuredAdapters: 3,
  markets: runtimeMarkets,
};

const orderBooks: OrderBookSummary[] = [
  {
    exchange: "binance",
    symbol: "BTC/USDT",
    valid: true,
    lastUpdatedAt: 1_700_000_000_000,
    ageMs: 120,
  },
  {
    exchange: "binance",
    symbol: "ETH/USDT",
    valid: false,
    lastUpdatedAt: 1_700_000_000_000,
    ageMs: 500,
  },
  {
    exchange: "bybit",
    symbol: "BTC/USDT",
    valid: true,
    lastUpdatedAt: 1_700_000_000_000,
    ageMs: 80,
  },
];

interface SnapshotOptions {
  health?: HealthPayload | null;
  status?: EngineStatusPayload | null;
  books?: OrderBookSummary[] | null;
  arbitrage?: ArbitragePayload | null;
  healthError?: string | null;
  statusError?: string | null;
  orderBooksError?: string | null;
  arbitrageError?: string | null;
}

function makeSnapshot({
  health = healthData,
  status = engineData,
  books = orderBooks,
  arbitrage = scannerPayloadFixture,
  healthError = null,
  statusError = null,
  orderBooksError = null,
  arbitrageError = null,
}: SnapshotOptions = {}): OverviewSnapshot {
  return {
    health: { data: health, error: healthError },
    status: { data: status, error: statusError },
    markets: { data: { total: 4, markets: [] }, error: null },
    orderbooks: {
      data: books === null ? null : { orderBooks: books },
      error: orderBooksError,
    },
    risk: { data: null, error: null },
    portfolio: { data: { trades: [], portfolio: null }, error: null },
    capital: { data: null, error: null },
    arbitrage: { data: arbitrage, error: arbitrageError },
  };
}

function ContextOutlet({ context }: { context: DashboardOutletContext }) {
  return <Outlet context={context} />;
}

function renderSystemMonitor(snapshot: OverviewSnapshot | null) {
  const context: DashboardOutletContext = {
    snapshot,
    refreshing: false,
    lastUpdated: 1_700_000_000_000,
    refresh: vi.fn(),
  };
  return render(
    <MemoryRouter
      initialEntries={["/system"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path="/" element={<ContextOutlet context={context} />}>
          <Route path="system" element={<SystemMonitor />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function getMetricValue(label: string): string | null {
  const labelElement = Array.from(document.querySelectorAll(".metric-card__label")).find(
    (element) => element.textContent === label,
  );
  return labelElement?.closest(".metric-card")?.querySelector(".metric-card__value")?.textContent ?? null;
}

describe("SystemMonitor", () => {
  it("shows service, engine, discovery, book, and scanner telemetry from the snapshot", () => {
    renderSystemMonitor(makeSnapshot());

    expect(screen.getByRole("heading", { name: "System Monitor" })).toBeTruthy();
    expect(screen.getByText("arbix-market-engine", { selector: ".metric-card__value" })).toBeTruthy();
    expect(screen.getByText(healthData.timestamp, { selector: ".metric-card__value" })).toBeTruthy();
    expect(getMetricValue("Process uptime")).toBe("3,600 seconds");
    expect(screen.getByText("PAPER MODE")).toBeTruthy();
    expect(screen.getByText("false", { selector: ".system-monitor-safety strong" })).toBeTruthy();
    expect(screen.getAllByText("false", { selector: ".system-monitor-api-mode strong" })).toHaveLength(2);
    expect(getMetricValue("Discovered markets")).toBe("30");
    expect(getMetricValue("Mapped markets")).toBe("20");
    expect(getMetricValue("Selected markets")).toBe("4");
    expect(screen.queryByText("None in the API response")).toBeNull();
    expect(screen.getByText("OKX", { selector: ".status-badge" })).toBeTruthy();
    expect(screen.queryByText("Socket connection state")).toBeNull();
    expect(screen.getByText(/WebSocket connection state, CPU and memory usage/)).toBeTruthy();

    const tables = document.querySelectorAll(".data-table");
    expect(tables).toHaveLength(2);
    expect(tables[0].textContent).toContain("4");
    expect(tables[1].textContent).toContain("2");
    expect(tables[1].textContent).toContain("1");
    const evaluatedMetric = Array.from(document.querySelectorAll(".metric-card")).find(
      (card) => card.querySelector(".metric-card__label")?.textContent === "Evaluated directions",
    );
    expect(evaluatedMetric?.querySelector(".metric-card__value")?.textContent).toBe(
      scannerPayloadFixture.evaluatedDirections.toLocaleString(),
    );
  });

  it("preserves valid zero counts instead of treating them as unavailable", () => {
    const zeroEngine: EngineStatusPayload = {
      ...engineData,
      activeExecutionCount: 0,
      unresolvedExecutionCount: 0,
      configuredAdapters: 0,
      markets: {
        ...runtimeMarkets,
        discovered: 0,
        mapped: 0,
        selected: 0,
        symbols: [],
        exchangeCounts: { binance: 0, bybit: 0, okx: 0 },
        failedExchanges: [],
      },
    };
    const zeroScan: ArbitragePayload = {
      ...scannerPayloadFixture,
      evaluatedDirections: 0,
      rejectedDirections: 0,
      skippedMarkets: 0,
      diagnostics: {
        missingQuantity: 0,
        insufficientExchangeCoverage: 0,
        missingOrderBook: 0,
        disconnected: 0,
        invalidOrderBook: 0,
        invalidTimestamp: 0,
        staleOrderBook: 0,
        depthCalculationFailed: 0,
        tradingRulesIncomplete: 0,
        tradingRulesRejected: 0,
        nonProfitable: 0,
      },
    };
    renderSystemMonitor(makeSnapshot({
      status: zeroEngine,
      books: [],
      arbitrage: zeroScan,
    }));

    expect(screen.getByText("None in the API response")).toBeTruthy();
    expect(screen.getAllByText("0", { selector: ".metric-card__value" }).length).toBeGreaterThan(0);
    const tables = document.querySelectorAll(".data-table");
    expect(tables[1].textContent).toContain("0");
    expect(screen.getAllByText("0", { selector: ".system-monitor-diagnostic strong" })).toHaveLength(11);
  });

  it("marks nullable runtime fields and missing nested market telemetry as not reported", () => {
    const partialEngine: EngineStatusPayload = {
      ...engineData,
      masterState: null,
      activeExecutionCount: null,
      unresolvedExecutionCount: null,
      configuredAdapters: null,
      startupError: null,
      shutdownReason: null,
      markets: null,
    };
    renderSystemMonitor(makeSnapshot({ status: partialEngine }));

    expect(screen.getAllByText("Not reported", { selector: ".system-monitor-runtime-field span" })).toHaveLength(3);
    expect(screen.getByText("Market discovery status unavailable")).toBeTruthy();
    expect(screen.getByText("Current uptime only; history is not reported.")).toBeTruthy();
  });

  it("surfaces API errors and distinguishes unavailable payloads", () => {
    renderSystemMonitor(makeSnapshot({
      health: null,
      status: null,
      books: null,
      arbitrage: null,
      healthError: "Health API failed",
      statusError: "Status API failed",
      orderBooksError: "Order books API failed",
      arbitrageError: "Scanner API failed",
    }));

    expect(screen.getByText("Health API failed")).toBeTruthy();
    expect(screen.getByText("Status API failed")).toBeTruthy();
    expect(screen.getByText("Order books API failed")).toBeTruthy();
    expect(screen.getByText("Scanner API failed")).toBeTruthy();
    expect(screen.getAllByText("Unavailable", { selector: ".metric-card__value" }).length).toBeGreaterThan(0);
  });

  it("shows loading labels while the shared snapshot is not ready", () => {
    renderSystemMonitor(null);
    expect(screen.getByText("Loading system telemetry")).toBeTruthy();
    expect(screen.getByText("Loading market discovery status")).toBeTruthy();
    expect(screen.getAllByText("Loading").length).toBeGreaterThan(0);
  });
});
