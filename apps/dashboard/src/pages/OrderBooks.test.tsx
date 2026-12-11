// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MarketSummary, OverviewSnapshot } from "../api";
import type { DashboardOutletContext } from "../components/shell";
import { scannerPayloadFixture } from "../test/arbitrage-fixtures";
import "../styles.css";
import { OrderBooks } from "./OrderBooks";
import { buildOrderBookRows, filterOrderBookRows } from "./orderbook-utils";

afterEach(cleanup);

const markets: MarketSummary[] = [
  {
    symbol: "BTC/USDT",
    baseAsset: "BTC",
    quoteAsset: "USDT",
    exchanges: {
      binance: {
        exchange: "binance",
        symbol: "BTC/USDT",
        exchangeSymbol: "BTCUSDT",
        baseAsset: "BTC",
        quoteAsset: "USDT",
      },
      bybit: {
        exchange: "bybit",
        symbol: "BTC/USDT",
        exchangeSymbol: "BTCUSDT",
        baseAsset: "BTC",
        quoteAsset: "USDT",
      },
      okx: {
        exchange: "okx",
        symbol: "BTC/USDT",
        exchangeSymbol: "BTC-USDT",
        baseAsset: "BTC",
        quoteAsset: "USDT",
      },
    },
  },
  {
    symbol: "ETH/USDT",
    baseAsset: "ETH",
    quoteAsset: "USDT",
    exchanges: {
      binance: {
        exchange: "binance",
        symbol: "ETH/USDT",
        exchangeSymbol: "ETHUSDT",
        baseAsset: "ETH",
        quoteAsset: "USDT",
      },
    },
  },
];

const orderBooks = [
  {
    exchange: "binance" as const,
    symbol: "BTC/USDT",
    valid: true,
    lastUpdatedAt: 1_700_000_000_000,
    ageMs: 125,
  },
  {
    exchange: "bybit" as const,
    symbol: "BTC/USDT",
    valid: false,
    lastUpdatedAt: 1_700_000_000_000,
    ageMs: 5_000,
  },
  {
    exchange: "okx" as const,
    symbol: "BTC/USDT",
    valid: true,
    lastUpdatedAt: 1_700_000_000_000,
    ageMs: 3_001,
  },
];

function makeSnapshot(): OverviewSnapshot {
  return {
    health: { data: null, error: null },
    status: { data: null, error: null },
    markets: { data: { total: markets.length, markets }, error: null },
    orderbooks: { data: { orderBooks }, error: null },
    risk: { data: null, error: null },
    portfolio: { data: { trades: [], portfolio: null }, error: null },
    capital: { data: null, error: null },
    arbitrage: { data: scannerPayloadFixture, error: null },
  };
}

function ContextOutlet({ context }: { context: DashboardOutletContext }) {
  return <Outlet context={context} />;
}

function renderOrderBooks(snapshot: OverviewSnapshot | null) {
  const context: DashboardOutletContext = {
    snapshot,
    refreshing: false,
    lastUpdated: 1_700_000_000_000,
    refresh: vi.fn(),
  };
  return render(
    <MemoryRouter
      initialEntries={["/order-books"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path="/" element={<ContextOutlet context={context} />}>
          <Route path="order-books" element={<OrderBooks />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("order-book utilities", () => {
  it("uses selected exchange metadata and distinguishes missing, invalid, stale, and valid books", () => {
    const rows = buildOrderBookRows(markets, orderBooks);
    expect(rows.map((row) => row.status)).toEqual([
      "valid",
      "invalid",
      "stale",
      "unavailable",
    ]);

    const filtered = filterOrderBookRows(rows, { search: "btc", exchange: "okx" });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].market.symbol).toBe("BTC/USDT");
    expect(filtered[0].exchange).toBe("okx");
  });

  it("filters exchange-symbol text and returns no rows for an unmatched exchange", () => {
    const rows = buildOrderBookRows(markets, orderBooks);
    expect(
      filterOrderBookRows(rows, { search: "BTC-USDT", exchange: "all" }),
    ).toHaveLength(1);
    expect(
      filterOrderBookRows(rows, { search: "ETH", exchange: "okx" }),
    ).toHaveLength(0);
  });

  it("uses the age threshold boundary from the backend monitor", () => {
    const rows = buildOrderBookRows([markets[0]], [
      { ...orderBooks[0], ageMs: 3_000 },
    ]);
    expect(rows[0].status).toBe("valid");
  });
});

describe("OrderBooks page", () => {
  it("shows actual statuses, age and explicit API limitations", () => {
    renderOrderBooks(makeSnapshot());

    expect(screen.getByRole("heading", { name: "Order Books" })).toBeTruthy();
    expect(screen.getByText("Showing 4 of 4 exchange books")).toBeTruthy();
    expect(screen.getByText("Valid", { selector: ".status-badge" })).toBeTruthy();
    expect(screen.getByText("Invalid", { selector: ".status-badge" })).toBeTruthy();
    expect(screen.getByText("Stale", { selector: ".status-badge" })).toBeTruthy();
    expect(screen.getByText("Unavailable", { selector: ".status-badge" })).toBeTruthy();
    expect(screen.getByText("125 ms")).toBeTruthy();
    expect(screen.getAllByText("Bid / ask levels and spread")).toHaveLength(4);
    expect(screen.getAllByText("Not exposed by API")).toHaveLength(4);
    expect(screen.getByText("BTC-USDT")).toBeTruthy();
    expect(
      screen.getAllByText(new Date(orderBooks[0].lastUpdatedAt).toLocaleString()),
    ).toHaveLength(4);
  });

  it("combines symbol and exchange filters and resets to all selected books", async () => {
    const user = userEvent.setup();
    renderOrderBooks(makeSnapshot());

    await user.type(screen.getByRole("searchbox", { name: "Search order books by symbol" }), "btc");
    await user.selectOptions(screen.getByLabelText("Filter order books by exchange"), "okx");
    expect(screen.getByText("Showing 1 of 4 exchange books")).toBeTruthy();
    expect(screen.getByText("Stale", { selector: ".status-badge" })).toBeTruthy();
    expect(screen.queryByText("ETH/USDT")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByText("Showing 4 of 4 exchange books")).toBeTruthy();
  });

  it("shows loading, unavailable and empty states without inventing books", () => {
    renderOrderBooks(null);
    expect(screen.getByRole("status").textContent).toContain("Loading order-book data");
    cleanup();

    const snapshot = makeSnapshot();
    snapshot.orderbooks = { data: null, error: "API request failed" };
    renderOrderBooks(snapshot);
    expect(screen.getByRole("alert").textContent).toContain("API request failed");
    expect(screen.getAllByText("Unavailable", { selector: ".metric-card__value" })).toHaveLength(4);
    cleanup();

    snapshot.markets = { data: { total: 0, markets: [] }, error: null };
    snapshot.orderbooks = { data: { orderBooks: [] }, error: null };
    renderOrderBooks(snapshot);
    expect(screen.getByText("No selected markets")).toBeTruthy();
    expect(screen.getAllByText("0", { selector: ".metric-card__value" })).toHaveLength(6);
  });
});
