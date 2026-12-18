import { useMemo, useState } from "react";
import type { MarketExchangeId } from "../api";
import { useDashboardContext } from "../components/shell";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  MetricCard,
  PageHeader,
  SectionCard,
  StatusBadge,
} from "../components/ui";
import { Icon } from "../components/icons";
import {
  buildOrderBookRows,
  filterOrderBookRows,
  ORDER_BOOK_STALE_AFTER_MS,
  type OrderBookFilters,
  type OrderBookRow,
  type OrderBookStatus,
} from "./orderbook-utils";

const EXCHANGES: Array<{ id: MarketExchangeId; label: string }> = [
  { id: "binance", label: "Binance" },
  { id: "bybit", label: "Bybit" },
  { id: "okx", label: "OKX" },
  { id: "gate", label: "Gate.io" },
];

const INITIAL_FILTERS: OrderBookFilters = { search: "", exchange: "all" };

function formatAge(ageMs: number | null): string {
  return ageMs === null ? "Not reported" : `${ageMs.toLocaleString()} ms`;
}

function formatTimestamp(timestamp: number | null | undefined): string {
  if (timestamp === undefined || timestamp === null || timestamp <= 0) {
    return "Not reported";
  }
  return new Date(timestamp).toLocaleString();
}

function statusTone(status: OrderBookStatus): "neutral" | "warning" | "negative" {
  if (status === "invalid") return "negative";
  if (status === "stale") return "warning";
  return "neutral";
}

function statusLabel(status: OrderBookStatus): string {
  if (status === "invalid") return "Invalid";
  if (status === "stale") return "Stale";
  if (status === "valid") return "Valid";
  return "Unavailable";
}

function BookStatus({ row }: { row: OrderBookRow }) {
  return (
    <div className="order-books-status">
      <StatusBadge tone={statusTone(row.status)}>{statusLabel(row.status)}</StatusBadge>
      {row.book?.valid && row.book.ageMs === null ? (
        <span className="order-books-row-note">Age not reported</span>
      ) : null}
    </div>
  );
}

function BookRow({ row }: { row: OrderBookRow }) {
  const metadata = row.market.exchanges[row.exchange];
  return (
    <tr>
      <td>
        <strong className="order-books-symbol">{row.market.symbol}</strong>
        <span className="order-books-row-note">Selected market metadata</span>
      </td>
      <td>{EXCHANGES.find((exchange) => exchange.id === row.exchange)?.label}</td>
      <td><BookStatus row={row} /></td>
      <td className="order-books-time">
        {formatTimestamp(row.book?.lastUpdatedAt)}
      </td>
      <td className="order-books-time">{formatAge(row.book?.ageMs ?? null)}</td>
      <td className="order-books-unavailable">
        <span>Not exposed by API</span>
        <small>Bid / ask levels and spread</small>
      </td>
      <td className="order-books-exchange-symbol">
        {metadata?.exchangeSymbol ?? "Not reported"}
      </td>
    </tr>
  );
}

export function OrderBooks() {
  const { snapshot, refreshing, lastUpdated, refresh } = useDashboardContext();
  const [filters, setFilters] = useState<OrderBookFilters>(INITIAL_FILTERS);
  const marketResource = snapshot?.markets;
  const orderBookResource = snapshot?.orderbooks;
  const markets = marketResource?.data?.markets ?? null;
  const orderBooks = orderBookResource?.data?.orderBooks ?? null;
  const expectedRows = useMemo(
    () => (markets ? buildOrderBookRows(markets, orderBooks ?? []) : []),
    [markets, orderBooks],
  );
  const visibleRows = useMemo(
    () => filterOrderBookRows(expectedRows, filters),
    [expectedRows, filters],
  );
  const displayedVenues = EXCHANGES.filter(({ id }) => id !== "gate" ||
    snapshot?.status.data?.markets?.exchangeCounts.gate !== undefined ||
    expectedRows.some(({ exchange }) => exchange === id));
  const counts = useMemo(
    () => ({
      valid: expectedRows.filter((row) => row.status === "valid").length,
      stale: expectedRows.filter((row) => row.status === "stale").length,
      invalid: expectedRows.filter((row) => row.status === "invalid").length,
      unavailable: expectedRows.filter((row) => row.status === "unavailable").length,
    }),
    [expectedRows],
  );
  const resetFilters = () => setFilters({ ...INITIAL_FILTERS });
  const statusDataAvailable = orderBooks !== null && !orderBookResource?.error;
  const dataState = !snapshot || (!orderBooks && !orderBookResource?.error)
    ? "Loading"
    : "Unavailable";
  const displayCount = (value: number | null) =>
    value === null ? dataState : value.toLocaleString();
  const displayStatusCount = (value: number) =>
    statusDataAvailable ? value.toLocaleString() : dataState;

  return (
    <div className="overview-page order-books-page">
      <PageHeader
        eyebrow="MARKET DATA"
        title="Order Books"
        description="Read-only order-book status for selected markets. Exchange metadata does not indicate connectivity or executability."
        action={
          <button
            type="button"
            className="refresh-button"
            onClick={refresh}
            aria-label="Refresh order-book data"
          >
            <Icon name="refresh" size={15} />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="markets-freshness" aria-live="polite">
        <span className="markets-freshness__label">Last dashboard API refresh</span>
        <time dateTime={lastUpdated === null ? undefined : new Date(lastUpdated).toISOString()}>
          {lastUpdated === null ? "Waiting for first API refresh" : new Date(lastUpdated).toLocaleString()}
        </time>
        <StatusBadge tone={refreshing ? "warning" : "neutral"}>
          {refreshing ? "Refreshing" : "Snapshot"}
        </StatusBadge>
      </div>

      <section className="metric-grid metric-grid--order-books" aria-label="Order-book summary">
        <MetricCard
          label="Selected markets"
          value={displayCount(markets?.length ?? null)}
          note="Selected markets returned by the API."
          icon="markets"
        />
        <MetricCard
          label="Expected exchange books"
          value={displayCount(markets ? expectedRows.length : null)}
          note="Selected market and exchange metadata pairs."
          icon="books"
        />
        <MetricCard
          label="Valid books"
          value={displayStatusCount(counts.valid)}
          note="API-reported valid; age is shown separately."
          icon="activity"
        />
        <MetricCard
          label="Stale books"
          value={displayStatusCount(counts.stale)}
          note={`Reported age exceeds ${ORDER_BOOK_STALE_AFTER_MS.toLocaleString()} ms.`}
          icon="clock"
          tone="amber"
        />
        <MetricCard
          label="Invalid books"
          value={displayStatusCount(counts.invalid)}
          note="API explicitly reports invalid."
          icon="activity"
        />
        <MetricCard
          label="Unavailable books"
          value={displayStatusCount(counts.unavailable)}
          note="Expected metadata pair has no status entry."
          icon="shield"
        />
      </section>

      {marketResource?.error ? (
        <ErrorState title="Selected markets unavailable" message={marketResource.error} />
      ) : null}
      {orderBookResource?.error ? (
        <ErrorState title="Order-book status unavailable" message={orderBookResource.error} />
      ) : null}
      {!snapshot ? <LoadingState label="Loading order-book data" /> : null}
      {snapshot && !markets && !marketResource?.error ? (
        <LoadingState label="Waiting for selected market data" />
      ) : null}
      {snapshot && !orderBooks && !orderBookResource?.error ? (
        <LoadingState label="Waiting for order-book status" />
      ) : null}

      <SectionCard
        title="Selected exchange books"
        subtitle="The API reports validity, last update time, and age. It does not expose book levels, spread, depth, or live connection state."
        className="order-books-section"
        action={
          <span className="markets-result-count" aria-live="polite">
            {markets
              ? `Showing ${visibleRows.length} of ${expectedRows.length} exchange books`
              : "Market list unavailable"}
          </span>
        }
      >
        <p className="order-books-age-note">
          Status and age reflect the last shared API snapshot. “Stale” is derived from reported
          age above the market-engine health monitor’s existing 3,000 ms reference; the endpoint
          does not return this classification. Data updates with the shared dashboard refresh.
        </p>
        <div className="order-books-filters">
          <label className="markets-search">
            <span>Search symbol</span>
            <input
              type="search"
              value={filters.search}
              onChange={(event) =>
                setFilters((current) => ({ ...current, search: event.target.value }))
              }
              placeholder="e.g. BTC or BTCUSDT"
              aria-label="Search order books by symbol"
            />
          </label>
          <label className="markets-exchange-filter">
            <span>Exchange</span>
            <select
              value={filters.exchange}
              onChange={(event) => {
                const value = event.currentTarget.value;
                const exchange = displayedVenues.find((candidate) => candidate.id === value);
                setFilters((current) => ({
                  ...current,
                  exchange: value === "all" ? "all" : exchange?.id ?? "all",
                }));
              }}
              aria-label="Filter order books by exchange"
            >
              <option value="all">All exchanges</option>
              {displayedVenues.map((exchange) => (
                <option key={exchange.id} value={exchange.id}>{exchange.label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="markets-reset"
            onClick={resetFilters}
            disabled={filters.search === "" && filters.exchange === "all"}
          >
            Reset filters
          </button>
        </div>

        {markets && markets.length === 0 ? (
          <EmptyState
            title="No selected markets"
            description="The API returned no selected markets to display."
          />
        ) : null}
        {markets && markets.length > 0 && visibleRows.length === 0 ? (
          <EmptyState
            title="No books match these filters"
            description="Try another symbol or exchange, or reset the filters."
          />
        ) : null}
        {visibleRows.length > 0 ? (
          <>
            <div className="order-books-table-scroll" role="region" aria-label="Order-book status results" tabIndex={0}>
              <table className="order-books-table">
                <thead>
                  <tr>
                    <th scope="col">Market</th>
                    <th scope="col">Exchange</th>
                    <th scope="col">Book status</th>
                    <th scope="col">Last update</th>
                    <th scope="col">Reported age</th>
                    <th scope="col">Price levels / spread</th>
                    <th scope="col">Exchange symbol</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => (
                    <BookRow key={`${row.market.symbol}:${row.exchange}`} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
            <p className="markets-table-hint">
              On narrow screens, scroll the table horizontally to view all reported fields.
            </p>
          </>
        ) : null}
      </SectionCard>
    </div>
  );
}
