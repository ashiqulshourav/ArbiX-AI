// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ApiResource,
  ArbitragePayload,
  ExchangeId,
  OverviewSnapshot,
} from "../api";
import type { DashboardOutletContext } from "../components/shell";
import { decodeArbitrage } from "../api";
import { scannerOpportunityFixture, scannerPayloadFixture } from "../test/arbitrage-fixtures";
import { ArbitrageScanner } from "./ArbitrageScanner";

afterEach(cleanup);

function secondOpportunity() {
  const opportunity = scannerOpportunityFixture;
  const symbol = "ETH/USDT";
  const buyExchange: ExchangeId = "bybit";
  const sellExchange: ExchangeId = "okx";
  return {
    ...opportunity,
    symbol,
    buyExchange,
    sellExchange,
    tradingRulesComplete: false,
    result: {
      ...opportunity.result,
      netProfit: "0.0009",
      profitable: true,
    },
    orderBooks: {
      ...opportunity.orderBooks,
      buy: { ...opportunity.orderBooks.buy, exchange: buyExchange, symbol },
      sell: { ...opportunity.orderBooks.sell, exchange: sellExchange, symbol },
    },
  };
}

function makeSnapshot(
  arbitrage: ApiResource<ArbitragePayload>,
): OverviewSnapshot {
  return {
    health: { data: null, error: null },
    status: { data: null, error: null },
    markets: {
      data: {
        total: 1,
        markets: [{
          symbol: "BTC/USDT",
          baseAsset: "BTC",
          quoteAsset: "USDT",
          exchanges: {},
        }],
      },
      error: null,
    },
    orderbooks: { data: { orderBooks: [] }, error: null },
    risk: { data: null, error: null },
    portfolio: { data: { trades: [], portfolio: null }, error: null },
    capital: { data: null, error: null },
    arbitrage,
  };
}

function ContextOutlet({ context }: { context: DashboardOutletContext }) {
  return <Outlet context={context} />;
}

function renderScanner(snapshot: OverviewSnapshot | null) {
  const context: DashboardOutletContext = {
    snapshot,
    refreshing: false,
    lastUpdated: 1_700_000_000_000,
    refresh: vi.fn(),
  };
  return render(
    <MemoryRouter
      initialEntries={["/scanner"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path="/" element={<ContextOutlet context={context} />}>
          <Route path="scanner" element={<ArbitrageScanner />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("ArbitrageScanner", () => {
  it("shows persisted UTC history when scanning is paused", async () => {
    const hourStart = Date.parse("2026-12-20T12:00:00Z");
    const data = decodeArbitrage({ ...scannerPayloadFixture, opportunities: [], opportunitySummary: {
      recording: false, persistenceError: null, retentionHours: 168,
      hours: [{ hourStart, scans: 8, distinctOpportunities: 2, estimatedNetProfit: "0.42",
        peakEstimatedNetProfit: "0.31", observedDurationMs: 4_500, diagnostics: { nonProfitable: 7 } }],
      sessions: [{ id: "test-session", startedAt: hourStart + 10_000, endedAt: hourStart + 71_000, stopConfirmed: true,
        runningMs: 61_000, observedMs: 14_000, scans: 4, freshScans: 3, distinctOpportunities: 2,
        estimatedNetProfit: "0.42", settledPaper: { cycles: 2, netProfit: "-0.045" }, settlementError: null }],
    } });
    renderScanner(makeSnapshot({ data, error: null }));
    expect(screen.getByRole("heading", { name: "Opportunity history" })).toBeTruthy();
    expect(screen.getByText("Paused")).toBeTruthy();
    const session = within(screen.getByRole("region", { name: "Session profitability research" }));
    expect(session.getByText("3/4")).toBeTruthy();
    expect(session.getByText("61")).toBeTruthy();
    expect(session.getByText("14")).toBeTruthy();
    expect(session.getByText("0.42")).toBeTruthy();
    expect(session.getByText("-0.045 (2 cycles)")).toBeTruthy();
    const row = within(screen.getByRole("region", { name: "Hourly opportunity history" }))
      .getByRole("row", { name: /2026-12-20 12:00/ });
    expect(within(row).getByText("0.42")).toBeTruthy();
    expect(within(row).getByText("4.5")).toBeTruthy();
    await userEvent.setup().click(within(row).getByText("1 category"));
    expect(within(row).getByText(/\(7\)$/)).toBeTruthy();
  });

  it("shows loading states before the shared dashboard refresh completes", () => {
    renderScanner(null);

    expect(screen.getByRole("status").textContent).toContain("Loading arbitrage scanner data");
    expect(screen.getByText("Loading diagnostics")).toBeTruthy();
    expect(screen.getByText("Loading rule failures")).toBeTruthy();
  });

  it("shows a populated scan and accessible depth, fee and book details", async () => {
    const user = userEvent.setup();
    renderScanner(makeSnapshot({ data: scannerPayloadFixture, error: null }));

    expect(screen.getByRole("heading", { name: "Arbitrage Scanner" })).toBeTruthy();
    expect(screen.getByText("PAPER MODE")).toBeTruthy();
    expect(screen.getByText("Not execution-ready")).toBeTruthy();
    expect(screen.getByText("0.0018")).toBeTruthy();
    expect(screen.getByText("Trading-rule failures")).toBeTruthy();
    expect(screen.getByText(/at least 5 USDT/)).toBeTruthy();

    await user.click(screen.getByRole("button", {
      name: "View details for BTC/USDT: Binance to Bybit",
    }));

    expect(screen.getByRole("region", {
      name: "BTC/USDT opportunity details",
    })).toBeTruthy();
    expect(screen.getAllByText("0.0001 USDT (0.0001 USDT value)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Connection at detection")).toHaveLength(2);
    expect(screen.getAllByText("Captured levels")).toHaveLength(2);
    expect(screen.getByText("Fee verification")).toBeTruthy();
    expect(screen.getByRole("button", {
      name: "Hide details for BTC/USDT: Binance to Bybit",
    })).toBeTruthy();
  });

  it("combines visible filters, sorts by net profit and resets controls", async () => {
    const user = userEvent.setup();
    const payload = {
      ...scannerPayloadFixture,
      opportunities: [scannerPayloadFixture.opportunities[0], secondOpportunity()],
    };
    renderScanner(makeSnapshot({ data: payload, error: null }));

    expect(screen.getByText("Showing 2 of 2")).toBeTruthy();
    await user.type(screen.getByRole("searchbox", { name: "Search opportunities by symbol" }), "eth");
    expect(screen.getByText("Showing 1 of 2")).toBeTruthy();
    let opportunityRows = document.querySelectorAll(
      ".scanner-table tbody tr:not(.scanner-details-row)",
    );
    expect(opportunityRows).toHaveLength(1);
    expect(opportunityRows[0].textContent).toContain("ETH/USDT");
    expect(opportunityRows[0].textContent).not.toContain("BTC/USDT");

    await user.selectOptions(screen.getByLabelText("Filter by buy exchange"), "bybit");
    await user.selectOptions(screen.getByLabelText("Filter by sell exchange"), "okx");
    await user.click(screen.getByLabelText("Complete trading rules"));
    expect(screen.getByText("No opportunities match these filters")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByText("Showing 2 of 2")).toBeTruthy();
    opportunityRows = document.querySelectorAll(
      ".scanner-table tbody tr:not(.scanner-details-row)",
    );
    expect(opportunityRows).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Sort by net profit ascending" }));
    opportunityRows = document.querySelectorAll(
      ".scanner-table tbody tr:not(.scanner-details-row)",
    );
    expect(opportunityRows[0].textContent).toContain("ETH/USDT");
  });

  it("shows real zero-opportunity diagnostics instead of an empty generic state", () => {
    const zeroScan = {
      ...scannerPayloadFixture,
      opportunities: [],
      ruleFailures: [],
      rejectedDirections: 2,
      diagnostics: {
        ...scannerPayloadFixture.diagnostics,
        tradingRulesRejected: 0,
        staleOrderBook: 2,
      },
    };
    renderScanner(makeSnapshot({ data: zeroScan, error: null }));

    expect(screen.getByText("No profitable opportunities in this scan")).toBeTruthy();
    const staleDiagnostic = screen.getByText("Stale order book").closest(".scanner-diagnostic");
    expect(staleDiagnostic).toBeTruthy();
    expect(within(staleDiagnostic as HTMLElement).getByText("2")).toBeTruthy();
    expect(screen.getByText(/not proof of exchange health/)).toBeTruthy();
    expect(screen.getByText("No trading-rule failures reported")).toBeTruthy();
  });

  it("reports scanner diagnostics unavailable when the API request fails", () => {
    renderScanner(makeSnapshot({
      data: null,
      error: "/arbitrage: HTTP 503",
    }));

    expect(screen.getByRole("alert").textContent).toContain("/arbitrage: HTTP 503");
    expect(screen.getByText("Diagnostics unavailable")).toBeTruthy();
    expect(
      Array.from(document.querySelectorAll(".metric-card__value")).map((value) =>
        value.textContent,
      ),
    ).toEqual(["Unavailable", "Unavailable", "Unavailable", "Unavailable"]);
    expect(screen.getByText("No opportunity or diagnostic counts are shown as zero when the API request fails."))
      .toBeTruthy();
  });

  it("brings expanded scanner details into view on narrow screens", async () => {
    const originalWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
    const originalScrollIntoView = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollIntoView",
    );
    const scrollIntoView = vi.fn();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    try {
      const user = userEvent.setup();
      renderScanner(makeSnapshot({ data: scannerPayloadFixture, error: null }));
      await user.click(screen.getByRole("button", {
        name: "View details for BTC/USDT: Binance to Bybit",
      }));
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "start" });
    } finally {
      if (originalWidth) {
        Object.defineProperty(window, "innerWidth", originalWidth);
      }
      if (originalScrollIntoView) {
        Object.defineProperty(
          HTMLElement.prototype,
          "scrollIntoView",
          originalScrollIntoView,
        );
      } else {
        delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
      }
    }
  });
});
