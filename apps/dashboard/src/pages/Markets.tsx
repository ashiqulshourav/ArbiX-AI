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
import { MarketRow } from "./MarketRow";
import {
  EXCHANGE_IDS,
  filterMarkets,
  getMarketCounts,
  type MarketFilters,
} from "./market-utils";

const EXCHANGE_LABELS: Record<MarketExchangeId, string> = {
  binance: "Binance",
  bybit: "Bybit",
  okx: "OKX",
  gate: "Gate.io",
};

const INITIAL_FILTERS: MarketFilters = {
  search: "",
  exchange: "all",
  allThreeExchanges: false,
  validOrderBook: false,
  sortDirection: "ascending",
};

function formatRefreshTime(timestamp: number | null): string {
  if (timestamp === null) return "Waiting for first API refresh";
  return new Date(timestamp).toLocaleString();
}

export function Markets() {
  const { snapshot, refreshing, lastUpdated, refresh } = useDashboardContext();
  const [filters, setFilters] = useState<MarketFilters>(INITIAL_FILTERS);
  const marketResource = snapshot?.markets;
  const marketPayload = marketResource?.data ?? null;
  const orderBookResource = snapshot?.orderbooks;
  const orderBooks = orderBookResource?.data?.orderBooks ?? null;
  const runtimeMarkets = snapshot?.status.data?.markets ?? null;
  const displayedVenues = EXCHANGE_IDS.filter((exchange) => exchange !== "gate" ||
    runtimeMarkets?.exchangeCounts.gate !== undefined || marketPayload?.markets.some((market) => market.exchanges.gate));
  const selectedMarketSymbols = new Set(
    marketPayload?.markets.map((market) => market.symbol) ?? [],
  );
  const marketStatusMismatch = Boolean(
    marketPayload &&
    runtimeMarkets &&
    (
      runtimeMarkets.selected !== marketPayload.total ||
      runtimeMarkets.symbols.length !== marketPayload.total ||
      runtimeMarkets.symbols.some((symbol) => !selectedMarketSymbols.has(symbol))
    ),
  );
  const discoveryConfirmed = Boolean(
    runtimeMarkets &&
    (
      runtimeMarkets.discovered > 0 ||
      runtimeMarkets.mapped > 0 ||
      runtimeMarkets.failedExchanges.length > 0 ||
      snapshot?.status.data?.masterState?.toUpperCase() === "RUNNING"
    ),
  );
  const marketSourceAvailable = Boolean(
    marketPayload &&
    !marketResource?.error &&
    !marketStatusMismatch &&
    (marketPayload.total > 0 || discoveryConfirmed),
  );
  const marketCounts = getMarketCounts(
    marketPayload?.markets ?? [],
    orderBooks,
  );
  const visibleMarkets = useMemo(
    () =>
      marketSourceAvailable && marketPayload
        ? filterMarkets(marketPayload.markets, orderBooks, filters)
        : [],
    [filters, marketPayload, marketSourceAvailable, orderBooks],
  );
  const orderBookStatusUnavailable = orderBooks === null;
  const failedExchanges = runtimeMarkets?.failedExchanges ?? [];
  const metadataWarnings = displayedVenues.flatMap((exchange) => {
    const metadata = runtimeMarkets?.metadata?.venues[exchange];
    if (!metadata) return [];
    const label = EXCHANGE_LABELS[exchange];
    const warnings: string[] = [];
    if (metadata.state === "retained") warnings.push(`${label} is using its last successful rule update.`);
    if (metadata.state === "stale") warnings.push(`${label} rule metadata expired. New paper cycles are blocked for this venue.`);
    if (metadata.unavailableSelectedMarkets > 0) {
      warnings.push(`${label} has ${metadata.unavailableSelectedMarkets} selected markets with unavailable rules.`);
    }
    return warnings;
  });

  const displayCount = (value: number | null): string =>
    marketSourceAvailable && value !== null
      ? value.toLocaleString()
      : "Unavailable";
  const resetFilters = () => setFilters({ ...INITIAL_FILTERS });

  return (
    <div className="overview-page markets-page">
      <PageHeader
        eyebrow="MARKET INTELLIGENCE"
        title="Markets"
        description="Selected USDT spot markets mapped across supported exchanges. This is a selected market view, not a complete exchange listing."
        action={
          <button
            type="button"
            className="refresh-button"
            onClick={refresh}
            aria-label="Refresh market data"
          >
            <Icon name="refresh" size={15} />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="markets-freshness" aria-live="polite">
        <span className="markets-freshness__label">Last dashboard API refresh</span>
        <time dateTime={lastUpdated === null ? undefined : new Date(lastUpdated).toISOString()}>
          {formatRefreshTime(lastUpdated)}
        </time>
        <StatusBadge tone={refreshing ? "warning" : "neutral"}>
          {refreshing ? "Refreshing" : "Snapshot"}
        </StatusBadge>
      </div>

      {failedExchanges.length > 0 ? (
        <div className="markets-warning" role="status">
          <strong>Partial exchange discovery</strong>
          <span>
            Discovery reported failures for{" "}
            {failedExchanges.map((exchange) => EXCHANGE_LABELS[exchange]).join(", ")}.
            Listed market data reflects only the successful API response.
          </span>
        </div>
      ) : null}

      {metadataWarnings.length > 0 ? (
        <div className="markets-warning" role="status">
          <strong>Market rule refresh</strong>
          {metadataWarnings.map((warning) => <span key={warning}>{warning}</span>)}
        </div>
      ) : null}

      <section className="metric-grid metric-grid--four" aria-label="Selected market summary">
        <MetricCard
          label="Selected markets"
          value={displayCount(marketSourceAvailable ? marketCounts.total : null)}
          note="Configured USDT pairs selected by the runtime."
          icon="markets"
          tone="teal"
        />
        <MetricCard
          label="Available on Binance, Bybit and OKX"
          value={displayCount(marketSourceAvailable ? marketCounts.allThreeExchanges : null)}
          note="Market metadata present on Binance, Bybit, and OKX."
          icon="spark"
          tone="green"
        />
        <MetricCard
          label="Available on exactly two"
          value={displayCount(marketSourceAvailable ? marketCounts.exactlyTwoExchanges : null)}
          note="Market metadata present on exactly two exchanges."
          icon="activity"
          tone="blue"
        />
        <MetricCard
          label="With a valid order book"
          value={displayCount(
            marketSourceAvailable ? marketCounts.withValidOrderBook : null,
          )}
          note="At least one reported valid book; not a connectivity signal."
          icon="books"
          tone="amber"
        />
      </section>

      {marketStatusMismatch ? (
        <ErrorState
          title="Market data is inconsistent"
          message="The selected market symbols or count do not match runtime status. Summary counts are withheld until the API responses agree."
        />
      ) : null}
      {marketResource?.error ? (
        <ErrorState title="Market data unavailable" message={marketResource.error} />
      ) : null}
      {snapshot?.orderbooks.error ? (
        <ErrorState
          title="Order-book status unavailable"
          message={`${snapshot.orderbooks.error} Market metadata remains available, but order-book coverage cannot be calculated.`}
        />
      ) : null}
      {!snapshot ? <LoadingState label="Loading market data" /> : null}
      {snapshot && !marketResource?.error && !marketPayload ? (
        <LoadingState label="Waiting for selected market data" />
      ) : null}
      {snapshot && marketPayload && !marketSourceAvailable && !marketStatusMismatch ? (
        snapshot.status.error ? (
          <ErrorState
            title="Market discovery status unavailable"
            message={`${snapshot.status.error} The API returned no selected markets, so an empty result cannot be confirmed.`}
          />
        ) : (
          <EmptyState
            title="Market discovery has not completed"
            description="The API has not confirmed a completed market selection. Counts are shown as unavailable rather than as a real zero."
          />
        )
      ) : null}

      <SectionCard
        title="Selected markets"
        subtitle="Exchange badges indicate market metadata only. They do not indicate connectivity or executability."
        className="markets-section"
        action={
          <span className="markets-result-count" aria-live="polite">
            {marketSourceAvailable
              ? `Showing ${visibleMarkets.length} of ${marketPayload?.total ?? 0} selected markets`
              : "Market list unavailable"}
          </span>
        }
      >
        <div className="markets-filters">
          <label className="markets-search">
            <span>Search symbol or base asset</span>
            <input
              type="search"
              value={filters.search}
              onChange={(event) =>
                setFilters((current) => ({ ...current, search: event.target.value }))
              }
              placeholder="e.g. BTC or BTC/USDT"
              aria-label="Search by symbol or base asset"
            />
          </label>
          <label className="markets-exchange-filter">
            <span>Exchange availability</span>
            <select
              value={filters.exchange}
              onChange={(event) => {
                const selected = event.currentTarget.value;
                const exchange = displayedVenues.find((candidate) => candidate === selected);
                setFilters((current) => ({
                  ...current,
                  exchange: selected === "all" ? "all" : exchange ?? "all",
                }));
              }}
              aria-label="Filter by exchange availability"
            >
              <option value="all">Any exchange</option>
              {displayedVenues.map((exchange) => (
                <option key={exchange} value={exchange}>
                  {EXCHANGE_LABELS[exchange]}
                </option>
              ))}
            </select>
          </label>
          <label className="markets-checkbox">
            <input
              type="checkbox"
              checked={filters.allThreeExchanges}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  allThreeExchanges: event.target.checked,
                }))
              }
            />
            <span>Available on Binance, Bybit and OKX</span>
          </label>
          <label className="markets-checkbox">
            <input
              type="checkbox"
              checked={filters.validOrderBook}
              disabled={orderBooks === null}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  validOrderBook: event.target.checked,
                }))
              }
            />
            <span>At least one valid order book</span>
          </label>
          {orderBooks === null ? (
            <span className="markets-filter-note">Order-book status unavailable</span>
          ) : null}
          <button
            type="button"
            className="markets-reset"
            onClick={resetFilters}
            disabled={
              filters.search === "" &&
              filters.exchange === "all" &&
              !filters.allThreeExchanges &&
              !filters.validOrderBook &&
              filters.sortDirection === "ascending"
            }
          >
            Reset filters
          </button>
        </div>

        {marketSourceAvailable && marketPayload && marketPayload.total === 0 ? (
          <EmptyState
            title="No selected USDT spot markets"
            description="Market discovery completed, but no configured market is available on at least two supported exchanges."
          />
        ) : null}
        {marketSourceAvailable && marketPayload && marketPayload.total > 0 ? (
          visibleMarkets.length === 0 ? (
            <EmptyState
              title="No markets match these filters"
              description="Try a different search or availability filter, or reset the filters to see all selected markets."
            />
          ) : (
            <>
              <div className="markets-table-scroll" role="region" aria-label="Selected market results" tabIndex={0}>
                <table className="markets-table">
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        aria-sort={filters.sortDirection}
                      >
                        <button
                          type="button"
                          className="markets-sort"
                          onClick={() =>
                            setFilters((current) => ({
                              ...current,
                              sortDirection:
                                current.sortDirection === "ascending"
                                  ? "descending"
                                  : "ascending",
                            }))
                          }
                          aria-label={`Sort by symbol, currently ${filters.sortDirection}`}
                        >
                          Market / symbol
                          <span>{filters.sortDirection === "ascending" ? "↑" : "↓"}</span>
                        </button>
                      </th>
                      <th scope="col">Base asset</th>
                      <th scope="col">Quote asset</th>
                      {displayedVenues.map((exchange) => (
                        <th scope="col" key={exchange}>{EXCHANGE_LABELS[exchange]} availability</th>
                      ))}
                      <th scope="col">Valid order-book coverage</th>
                      <th scope="col">Market details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleMarkets.map((market) => (
                      <MarketRow
                        key={market.symbol}
                        market={market}
                        orderBooks={orderBooks}
                        orderBookStatusUnavailable={orderBookStatusUnavailable}
                        displayedVenues={displayedVenues}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="markets-table-hint">
                On smaller screens, scroll horizontally to view all table columns.
              </p>
            </>
          )
        ) : null}
      </SectionCard>
    </div>
  );
}
