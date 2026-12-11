// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  CapitalPayload,
  OverviewSnapshot,
  RiskPayload,
} from "../api";
import type { DashboardOutletContext } from "../components/shell";
import { scannerPayloadFixture } from "../test/arbitrage-fixtures";
import "../styles.css";
import { RiskManagement } from "./RiskManagement";

afterEach(cleanup);

const riskData: RiskPayload = {
  dailyNetProfit: "-0.0125",
  date: "2026-12-11",
  paused: true,
  coolingDown: false,
  remainingCooldownMs: 0,
  dailyTradeCount: 0,
};

const capitalData: CapitalPayload = {
  activeGlobalCapitalLimit: "50",
  activeGlobalExposure: "0",
};

function makeSnapshot(
  risk: RiskPayload | null = riskData,
  capital: CapitalPayload | null = capitalData,
  riskError: string | null = null,
  capitalError: string | null = null,
): OverviewSnapshot {
  return {
    health: { data: null, error: null },
    status: { data: null, error: null },
    markets: { data: null, error: null },
    orderbooks: { data: { orderBooks: [] }, error: null },
    risk: { data: risk, error: riskError },
    portfolio: { data: { trades: [], portfolio: null }, error: null },
    capital: { data: capital, error: capitalError },
    arbitrage: { data: scannerPayloadFixture, error: null },
  };
}

function ContextOutlet({ context }: { context: DashboardOutletContext }) {
  return <Outlet context={context} />;
}

function renderRiskManagement(snapshot: OverviewSnapshot | null) {
  const context: DashboardOutletContext = {
    snapshot,
    refreshing: false,
    lastUpdated: 1_700_000_000_000,
    refresh: vi.fn(),
  };
  return render(
    <MemoryRouter
      initialEntries={["/risk"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path="/" element={<ContextOutlet context={context} />}>
          <Route path="risk" element={<RiskManagement />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("RiskManagement page", () => {
  it("shows raw risk and capital values with independent status indicators", () => {
    renderRiskManagement(makeSnapshot());

    expect(screen.getByRole("heading", { name: "Risk Management" })).toBeTruthy();
    expect(screen.getByText("PAPER MODE")).toBeTruthy();
    expect(screen.getByText("Paused", { selector: ".status-badge" })).toBeTruthy();
    expect(screen.getByText("Not cooling down", { selector: ".status-badge" })).toBeTruthy();
    expect(screen.getByText("-0.0125", { selector: ".metric-card__value" })).toBeTruthy();
    expect(screen.getByText("2026-12-11", { selector: ".metric-card__value" })).toBeTruthy();
    expect(screen.getByText("Not active", { selector: ".metric-card__value" })).toBeTruthy();
    expect(screen.getByText("50", { selector: ".metric-card__value" })).toBeTruthy();
    expect(screen.getAllByText("0", { selector: ".metric-card__value" })).toHaveLength(2);
    expect(screen.getByText(/denomination is not reported/i)).toBeTruthy();
    expect(screen.getByText(/does not change risk settings/i)).toBeTruthy();
    expect(screen.queryByText(/\$/)).toBeNull();
    const metricLabels = Array.from(
      document.querySelectorAll(".metric-card__label"),
      (element) => element.textContent ?? "",
    );
    expect(metricLabels.join(" ")).not.toMatch(/drawdown|stop.loss|remaining capital|utilization/i);
  });

  it("shows remaining cooldown only when the API reports cooldown active", () => {
    renderRiskManagement(makeSnapshot(
      { ...riskData, paused: false, coolingDown: true, remainingCooldownMs: 17 },
    ));

    expect(screen.getByText("Not paused", { selector: ".status-badge" })).toBeTruthy();
    expect(screen.getByText("Cooling down", { selector: ".status-badge" })).toBeTruthy();
    expect(screen.getByText("17 ms", { selector: ".metric-card__value" })).toBeTruthy();
    expect(screen.getByText("Remaining cooldown: 17 ms")).toBeTruthy();
    expect(screen.queryByText("0 ms")).toBeNull();
  });

  it("distinguishes loading, unavailable data, and independent API errors", () => {
    renderRiskManagement(null);
    expect(screen.getByText("Loading risk metrics")).toBeTruthy();
    expect(screen.getByText("Loading capital protection data")).toBeTruthy();
    cleanup();

    renderRiskManagement(makeSnapshot(null, capitalData));
    expect(screen.getByText("Risk metrics unavailable")).toBeTruthy();
    expect(screen.queryByText("Capital status unavailable")).toBeNull();
    expect(screen.getByText("50", { selector: ".metric-card__value" })).toBeTruthy();
    cleanup();

    renderRiskManagement(makeSnapshot(riskData, null));
    expect(screen.getByText("Capital status unavailable")).toBeTruthy();
    cleanup();

    renderRiskManagement(makeSnapshot(riskData, null, null, "Capital API failed"));
    expect(screen.getByRole("alert").textContent).toContain("Capital API failed");
    expect(screen.getByText("-0.0125", { selector: ".metric-card__value" })).toBeTruthy();
    expect(screen.getAllByText("Unavailable", { selector: ".metric-card__value" })).toHaveLength(2);
  });
});
