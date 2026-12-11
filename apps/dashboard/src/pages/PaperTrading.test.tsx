// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  OverviewSnapshot,
  PaperTradeSummary,
  RiskPayload,
  TradesPayload,
} from "../api";
import type { DashboardOutletContext } from "../components/shell";
import { scannerPayloadFixture } from "../test/arbitrage-fixtures";
import "../styles.css";
import { PaperTrading } from "./PaperTrading";
import { filterAndSortPaperTrades } from "./paper-trading-utils";

afterEach(cleanup);

const trades: PaperTradeSummary[] = [
  {
    id: "trade-btc-1",
    symbol: "BTC/USDT",
    buyExchange: "binance",
    sellExchange: "bybit",
    quantity: "0.01",
    netProfit: "0.25",
    quoteAsset: "USDT",
    executedAt: 1_700_000_002_000,
  },
  {
    id: "trade-eth-2",
    symbol: "ETH/USDT",
    buyExchange: "bybit",
    sellExchange: "okx",
    quantity: "0.5",
    netProfit: "-0.04",
    quoteAsset: "USDT",
    executedAt: 1_700_000_001_000,
  },
  {
    id: "trade-sol-3",
    symbol: "SOL/USDC",
    buyExchange: "okx",
    sellExchange: "binance",
    quantity: "2",
    netProfit: "0.10",
    quoteAsset: "USDC",
    executedAt: 1_700_000_000_000,
  },
];

const riskData: RiskPayload = {
  dailyNetProfit: "-0.012",
  date: "2026-12-11",
  paused: false,
  coolingDown: false,
  remainingCooldownMs: 0,
  dailyTradeCount: 2,
};

function makeSnapshot(
  portfolioData: TradesPayload | null = {
    trades,
    portfolio: { totalBalances: { BTC: "0.125", USDT: "49.50" } },
  },
  risk: RiskPayload | null = riskData,
  portfolioError: string | null = null,
  riskError: string | null = null,
): OverviewSnapshot {
  return {
    health: { data: null, error: null },
    status: { data: null, error: null },
    markets: { data: null, error: null },
    orderbooks: { data: { orderBooks: [] }, error: null },
    risk: { data: risk, error: riskError },
    portfolio: { data: portfolioData, error: portfolioError },
    capital: { data: null, error: null },
    arbitrage: { data: scannerPayloadFixture, error: null },
  };
}

function ContextOutlet({ context }: { context: DashboardOutletContext }) {
  return <Outlet context={context} />;
}

function renderPaperTrading(snapshot: OverviewSnapshot | null) {
  const context: DashboardOutletContext = {
    snapshot,
    refreshing: false,
    lastUpdated: 1_700_000_000_000,
    refresh: vi.fn(),
  };
  return render(
    <MemoryRouter
      initialEntries={["/paper-trading"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path="/" element={<ContextOutlet context={context} />}>
          <Route path="paper-trading" element={<PaperTrading />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function getTradeIds(): string[] {
  return Array.from(
    document.querySelectorAll(".paper-trading-id"),
    (element) => element.textContent ?? "",
  );
}

describe("paper-trading utilities", () => {
  it("searches symbol or trade ID and matches either exchange side", () => {
    expect(
      filterAndSortPaperTrades(trades, {
        search: "TRADE-ETH",
        exchange: "okx",
        sort: "newest",
      }),
    ).toEqual([trades[1]]);
    expect(
      filterAndSortPaperTrades(trades, {
        search: "eth",
        exchange: "bybit",
        sort: "newest",
      }),
    ).toEqual([trades[1]]);
    expect(
      filterAndSortPaperTrades(trades, {
        search: "eth",
        exchange: "binance",
        sort: "newest",
      }),
    ).toEqual([]);
  });

  it("sorts execution timestamps newest or oldest without changing trade values", () => {
    expect(
      filterAndSortPaperTrades(trades, {
        search: "",
        exchange: "all",
        sort: "newest",
      }).map((trade) => trade.id),
    ).toEqual(["trade-btc-1", "trade-eth-2", "trade-sol-3"]);
    expect(
      filterAndSortPaperTrades(trades, {
        search: "",
        exchange: "all",
        sort: "oldest",
      }).map((trade) => trade.id),
    ).toEqual(["trade-sol-3", "trade-eth-2", "trade-btc-1"]);
  });
});

describe("PaperTrading page", () => {
  it("uses the API daily P&L and count and displays paper balances by asset", () => {
    renderPaperTrading(makeSnapshot());

    expect(screen.getByRole("heading", { name: "Paper Trading" })).toBeTruthy();
    expect(screen.getByText("PAPER MODE")).toBeTruthy();
    expect(screen.getByText("-0.012", { selector: ".metric-card__value" })).toBeTruthy();
    expect(screen.getByText("Risk date 2026-12-11; denomination not reported.")).toBeTruthy();
    expect(screen.getByText("2", { selector: ".metric-card__value" })).toBeTruthy();
    expect(screen.getByText("0.25 USDT")).toBeTruthy();
    expect(screen.getByText("-0.04 USDT")).toBeTruthy();
    expect(screen.getByText("0.10 USDC")).toBeTruthy();
    expect(screen.getByText("49.50")).toBeTruthy();
    expect(screen.getByText("0.125")).toBeTruthy();
    expect(screen.getByText(/not exchange wallet balances/i)).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Fees" })).toBeNull();
    expect(screen.queryByText(/\$/)).toBeNull();
  });

  it("combines symbol and exchange filters, then resets them", async () => {
    const user = userEvent.setup();
    renderPaperTrading(makeSnapshot());

    await user.type(
      screen.getByRole("searchbox", { name: "Search paper trades by symbol or trade ID" }),
      "eth",
    );
    await user.selectOptions(screen.getByLabelText("Filter paper trades by exchange"), "okx");
    expect(screen.getByText("Showing 1 of 3 trades")).toBeTruthy();
    expect(getTradeIds()).toEqual(["trade-eth-2"]);

    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByText("Showing 3 of 3 trades")).toBeTruthy();
    expect(getTradeIds()).toEqual(["trade-btc-1", "trade-eth-2", "trade-sol-3"]);
  });

  it("changes table order using the execution-time selector", async () => {
    const user = userEvent.setup();
    renderPaperTrading(makeSnapshot());

    await user.selectOptions(screen.getByLabelText("Sort execution time"), "oldest");
    expect(getTradeIds()).toEqual(["trade-sol-3", "trade-eth-2", "trade-btc-1"]);
  });

  it("distinguishes loading, errors, empty history, and unavailable wallet data", () => {
    renderPaperTrading(null);
    expect(screen.getByText("Loading paper trade summaries")).toBeTruthy();
    cleanup();

    renderPaperTrading(makeSnapshot(null, null, "Portfolio endpoint failed", "Risk endpoint failed"));
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(screen.getByText("Portfolio endpoint failed")).toBeTruthy();
    expect(screen.getByText("Risk endpoint failed")).toBeTruthy();
    expect(screen.getAllByText("Unavailable", { selector: ".metric-card__value" })).toHaveLength(4);
    cleanup();

    renderPaperTrading(makeSnapshot({
      trades: [],
      portfolio: null,
    }));
    expect(screen.getByText("No paper trades reported")).toBeTruthy();
    expect(screen.getByText("Paper wallet balances unavailable")).toBeTruthy();
    expect(screen.getByText("0", { selector: ".metric-card__value" })).toBeTruthy();
  });
});
