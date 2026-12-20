import { useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type {
  ArbitrageOpportunitySummary,
  MarketExchangeId,
  OpportunitySession,
  OpportunitySummary,
  ScannerDiagnostics,
  TradingRuleCheck,
  TradingRuleFailure,
} from "../api";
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
  filterArbitrageOpportunities,
  INITIAL_ARBITRAGE_FILTERS,
  type ArbitrageFilters,
} from "./arbitrage-utils";

const EXCHANGES: MarketExchangeId[] = ["binance", "bybit", "okx", "gate"];
const EXCHANGE_LABELS: Record<MarketExchangeId, string> = {
  binance: "Binance",
  bybit: "Bybit",
  okx: "OKX",
  gate: "Gate.io",
};

const DIAGNOSTICS: Array<{
  key: keyof ScannerDiagnostics;
  label: string;
  description: string;
}> = [
  {
    key: "missingQuantity",
    label: "Missing quantity",
    description: "Selected markets without a configured scan quantity.",
  },
  {
    key: "insufficientExchangeCoverage",
    label: "Insufficient exchange coverage",
    description: "Markets available on fewer than two supported exchanges.",
  },
  {
    key: "missingOrderBook",
    label: "Missing order book",
    description: "Directions skipped because one or both books were unavailable.",
  },
  {
    key: "disconnected",
    label: "Disconnected at scan time",
    description: "Directions rejected when a captured exchange connection was not connected.",
  },
  {
    key: "invalidOrderBook",
    label: "Invalid order book",
    description: "Directions rejected because a captured book failed validation.",
  },
  {
    key: "invalidTimestamp",
    label: "Invalid timestamp",
    description: "Directions rejected because a book update timestamp was invalid.",
  },
  {
    key: "staleOrderBook",
    label: "Stale order book",
    description: "Directions rejected because a book was outside the scanner age limit.",
  },
  {
    key: "staleMarketMetadata",
    label: "Expired market rules",
    description: "Directions rejected after the last successful venue rule update expired.",
  },
  {
    key: "unavailableMarketMetadata",
    label: "Unavailable market rules",
    description: "Directions with missing or invalid venue metadata.",
  },
  {
    key: "depthCalculationFailed",
    label: "Depth calculation failed",
    description: "Directions without a complete depth-based fill calculation.",
  },
  {
    key: "tradingRulesIncomplete",
    label: "Incomplete trading rules",
    description: "Directions rejected when required market-rule data was incomplete.",
  },
  {
    key: "tradingRulesRejected",
    label: "Trading-rule rejected",
    description: "Directions that failed one or more known exchange trading rules.",
  },
  {
    key: "nonProfitable",
    label: "Non-profitable direction",
    description: "Directions whose calculated net profit was not positive.",
  },
];

function formatRefreshTime(timestamp: number | null): string {
  return timestamp === null ? "Waiting for first API refresh" : new Date(timestamp).toLocaleString();
}

function formatTimestamp(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

function formatAge(ageMs: number): string {
  return ageMs < 1_000 ? `${ageMs} ms` : `${(ageMs / 1_000).toFixed(1)} s`;
}

function opportunityId(opportunity: ArbitrageOpportunitySummary): string {
  return `scanner-details-${[
    opportunity.symbol,
    opportunity.buyExchange,
    opportunity.sellExchange,
    opportunity.detectedAt,
  ].join("-").replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

function exchangeName(exchange: MarketExchangeId): string {
  return EXCHANGE_LABELS[exchange];
}

function RuleChecks({ checks }: { checks: TradingRuleCheck[] }) {
  if (checks.length === 0) return <span>No failed checks reported</span>;
  return (
    <ul className="scanner-rule-checks">
      {checks.map((check, index) => (
        <li key={`${check.rule}-${index}`}>
          <strong>{check.rule}</strong>
          <span>{check.message}</span>
        </li>
      ))}
    </ul>
  );
}

function RuleFailureRow({
  failure,
  quoteAsset,
  baseAsset,
}: {
  failure: TradingRuleFailure;
  quoteAsset: string;
  baseAsset: string;
}) {
  return (
    <tr>
      <td><strong className="scanner-market">{failure.symbol}</strong></td>
      <td>{exchangeName(failure.buyExchange)} <Icon name="arrow" size={12} /> {exchangeName(failure.sellExchange)}</td>
      <td className="scanner-number">{failure.quantity}<small>{baseAsset}</small></td>
      <td className="scanner-number">{failure.buyNotional}<small>{quoteAsset}</small></td>
      <td className="scanner-number">{failure.sellNotional}<small>{quoteAsset}</small></td>
      <td className="scanner-number">
        {failure.buyMinNotional === undefined
          ? "Not reported"
          : <>{failure.buyMinNotional}<small>{quoteAsset}</small></>}
      </td>
      <td className="scanner-number">
        {failure.sellMinNotional === undefined
          ? "Not reported"
          : <>{failure.sellMinNotional}<small>{quoteAsset}</small></>}
      </td>
      <td><RuleChecks checks={failure.buyFailures} /></td>
      <td><RuleChecks checks={failure.sellFailures} /></td>
    </tr>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function BookSnapshot({
  label,
  exchange,
  symbol,
  ageMs,
  snapshot,
}: {
  label: string;
  exchange: MarketExchangeId;
  symbol: string;
  ageMs: number;
  snapshot: ArbitrageOpportunitySummary["orderBooks"]["buy"];
}) {
  return (
    <section className="scanner-book-snapshot">
      <h4>{label} — {exchangeName(exchange)}</h4>
      <dl className="scanner-detail-grid">
        <DetailField label="Market" value={symbol} />
        <DetailField label="Observed at" value={formatTimestamp(snapshot.observedAt)} />
        <DetailField label="Validity at detection" value={snapshot.valid ? "Valid" : "Invalid"} />
        <DetailField
          label="Connection at detection"
          value={snapshot.connected ? "Connected" : "Disconnected"}
        />
        <DetailField label="Reported book age" value={formatAge(ageMs)} />
        <DetailField
          label="Captured levels"
          value={`${snapshot.asks.length} asks · ${snapshot.bids.length} bids`}
        />
      </dl>
    </section>
  );
}

function OpportunityDetails({
  opportunity,
  quoteAsset,
  baseAsset,
  id,
  panelRef,
}: {
  opportunity: ArbitrageOpportunitySummary;
  quoteAsset: string;
  baseAsset: string;
  id: string;
  panelRef: RefObject<HTMLDivElement>;
}) {
  const { result } = opportunity;
  return (
    <div
      ref={panelRef}
      id={id}
      className="scanner-details"
      role="region"
      aria-labelledby={`${id}-heading`}
      style={{ maxWidth: "calc(100vw - 88px)" }}
    >
      <div className="scanner-details__heading">
        <div>
          <h3 id={`${id}-heading`}>{opportunity.symbol} opportunity details</h3>
          <p>Values are the scanner’s captured depth calculation, not a guarantee of profit.</p>
        </div>
        <div className="scanner-details__badges">
          <StatusBadge tone="teal">Paper-only opportunity</StatusBadge>
          <StatusBadge tone="warning">Not execution-ready</StatusBadge>
        </div>
      </div>
      <div className="scanner-details__notice">
        Fee values use configured scanner rates and are not account-specific verified exchange fees.
        Inventory on one exchange does not automatically fund a trade on another.
      </div>
      <dl className="scanner-detail-grid">
        <DetailField label="Quantity" value={`${result.quantity} ${baseAsset}`} />
        <DetailField label="Buy average price" value={`${result.buyAveragePrice} ${quoteAsset} / ${baseAsset}`} />
        <DetailField label="Sell average price" value={`${result.sellAveragePrice} ${quoteAsset} / ${baseAsset}`} />
        <DetailField label="Buy cost" value={`${result.buyCost} ${quoteAsset}`} />
        <DetailField label="Sell revenue" value={`${result.sellRevenue} ${quoteAsset}`} />
        <DetailField label="Gross profit" value={`${result.grossProfit} ${quoteAsset}`} />
        <DetailField label="Buy fee amount" value={`${result.buyFeeAmount} ${result.buyFeeAsset} (${result.buyFee} ${quoteAsset} value)`} />
        <DetailField label="Sell fee amount" value={`${result.sellFeeAmount} ${result.sellFeeAsset} (${result.sellFee} ${quoteAsset} value)`} />
        <DetailField label="Total estimated fees" value={`${result.totalFees} ${quoteAsset}`} />
        <DetailField label="Net profit" value={`${result.netProfit} ${quoteAsset}`} />
        <DetailField label="Net ROI" value={`${result.netRoi}%`} />
        <DetailField label="Fully filled" value={result.fullyFilled ? "Yes" : "No"} />
        <DetailField label="Fee verification" value={opportunity.feeVerification} />
        <DetailField
          label="Trading rules"
          value={opportunity.tradingRulesComplete ? "Complete" : "Incomplete"}
        />
        <DetailField label="Detected at" value={formatTimestamp(opportunity.detectedAt)} />
      </dl>
      <div className="scanner-book-grid">
        <BookSnapshot
          label="Buy"
          exchange={opportunity.buyExchange}
          symbol={opportunity.symbol}
          ageMs={opportunity.buyBookAgeMs}
          snapshot={opportunity.orderBooks.buy}
        />
        <BookSnapshot
          label="Sell"
          exchange={opportunity.sellExchange}
          symbol={opportunity.symbol}
          ageMs={opportunity.sellBookAgeMs}
          snapshot={opportunity.orderBooks.sell}
        />
      </div>
      <p className="scanner-details__footnote">
        Book validity and connection values describe the captured scan snapshot only; they do not
        establish current connectivity or execution readiness.
      </p>
    </div>
  );
}

function OpportunityRow({
  opportunity,
  quoteAsset,
  baseAsset,
  expanded,
  onToggle,
}: {
  opportunity: ArbitrageOpportunitySummary;
  quoteAsset: string;
  baseAsset: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const id = opportunityId(opportunity);
  const { result } = opportunity;

  useEffect(() => {
    if (expanded && window.innerWidth <= 760) {
      panelRef.current?.scrollIntoView({ block: "nearest", inline: "start" });
    }
  }, [expanded]);

  return (
    <>
      <tr>
        <td>
          <strong className="scanner-market">{opportunity.symbol}</strong>
          <span className="scanner-cell-note">Quote asset: {quoteAsset}</span>
        </td>
        <td>{exchangeName(opportunity.buyExchange)}</td>
        <td>{exchangeName(opportunity.sellExchange)}</td>
        <td className="scanner-number">{result.quantity} <small>{baseAsset}</small></td>
        <td className="scanner-number">{result.buyAveragePrice}<small>{quoteAsset} / {baseAsset}</small></td>
        <td className="scanner-number">{result.sellAveragePrice}<small>{quoteAsset} / {baseAsset}</small></td>
        <td className="scanner-number">{result.grossProfit}<small>{quoteAsset}</small></td>
        <td className="scanner-number">{result.totalFees}<small>{quoteAsset} estimated</small></td>
        <td className="scanner-number scanner-profit">{result.netProfit}<small>{quoteAsset}</small></td>
        <td className="scanner-number">{result.netRoi}%</td>
        <td className="scanner-number">{formatAge(opportunity.buyBookAgeMs)}</td>
        <td className="scanner-number">{formatAge(opportunity.sellBookAgeMs)}</td>
        <td>
          <StatusBadge tone={opportunity.tradingRulesComplete ? "positive" : "warning"}>
            {opportunity.tradingRulesComplete ? "Rules complete" : "Rules incomplete"}
          </StatusBadge>
        </td>
        <td>
          <button
            type="button"
            className="scanner-details-toggle"
            aria-expanded={expanded}
            aria-controls={id}
            aria-label={`${expanded ? "Hide" : "View"} details for ${opportunity.symbol}: ${exchangeName(opportunity.buyExchange)} to ${exchangeName(opportunity.sellExchange)}`}
            onClick={onToggle}
          >
            {expanded ? "Hide details" : "View details"}
          </button>
        </td>
      </tr>
      <tr className="scanner-details-row" hidden={!expanded}>
        <td colSpan={14}>
          <OpportunityDetails
            opportunity={opportunity}
            quoteAsset={quoteAsset}
            baseAsset={baseAsset}
            id={id}
            panelRef={panelRef}
          />
        </td>
      </tr>
    </>
  );
}

function SessionResearch({ sessions }: { sessions: OpportunitySession[] }) {
  if (sessions.length === 0) return null;
  return (
    <SectionCard title="Session research" className="scanner-section"
      subtitle="Sampled time counts nearby scans. Fresh coverage is the share of scans with at least one fresh paired direction.">
      <div className="scanner-table-scroll scanner-history-scroll" role="region" tabIndex={0} aria-label="Session profitability research">
        <table className="data-table">
          <thead><tr>
            <th scope="col">Started (UTC)</th>
            <th scope="col">State</th>
            <th scope="col">Running (s)</th>
            <th scope="col">Sampled (s)</th>
            <th scope="col">Fresh scans</th>
            <th scope="col">Distinct</th>
            <th scope="col">Estimated net (USDT)</th>
            <th scope="col">Settled paper P&amp;L (USDT)</th>
          </tr></thead>
          <tbody>
            {sessions.map((session) => {
              const started = new Date(session.startedAt).toISOString();
              const state = session.stopConfirmed === null ? (session.endedAt === null ? "Running" : "Stopping")
                : session.stopConfirmed ? "Stopped" : "Stop unconfirmed";
              return (
                <tr key={session.id}>
                  <th scope="row"><time dateTime={started}>{started.slice(0, 19).replace("T", " ")}</time></th>
                  <td>{state}</td>
                  <td>{(session.runningMs / 1_000).toLocaleString(undefined, { maximumFractionDigits: 1 })}</td>
                  <td>{(session.observedMs / 1_000).toLocaleString(undefined, { maximumFractionDigits: 1 })}</td>
                  <td>{session.scans ? `${session.freshScans}/${session.scans}` : "No samples"}</td>
                  <td>{session.distinctOpportunities.toLocaleString()}</td>
                  <td>{session.estimatedNetProfit}</td>
                  <td>{session.settledPaper ? `${session.settledPaper.netProfit} (${session.settledPaper.cycles} cycles)`
                    : session.settlementError ? <span title={session.settlementError}>Unavailable</span> : "After Stop"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

function OpportunityHistory({ summary }: { summary: OpportunitySummary | null }) {
  return (
    <SectionCard
      title="Opportunity history"
      subtitle={summary ? `Latest ${summary.retentionHours} UTC hours. Estimated net uses the first positive observation per opportunity. Duration is sampled across nearby scans.` : undefined}
      className="scanner-section"
      action={summary && <StatusBadge tone={summary.recording ? "teal" : "neutral"}>
        {summary.recording ? "Sampling on request" : "Paused"}
      </StatusBadge>}
    >
      {summary?.persistenceError && <p role="alert">{summary.persistenceError}</p>}
      {!summary ? (
        <EmptyState title="History unavailable" description="Opportunity history requires the interactive API with SQLite." />
      ) : summary.hours.length === 0 ? (
        <EmptyState title="No scans recorded" description="Start the engine and use a page that requests scanner data." />
      ) : (
        <div className="scanner-table-scroll scanner-history-scroll" role="region" tabIndex={0} aria-label="Hourly opportunity history">
          <table className="data-table">
            <thead><tr>
              <th scope="col">UTC hour</th>
              <th scope="col">Scans</th>
              <th scope="col">Distinct</th>
              <th scope="col">Estimated net (USDT)</th>
              <th scope="col">Peak estimate (USDT)</th>
              <th scope="col">Observed duration (s)</th>
              <th scope="col">Scanner reasons</th>
            </tr></thead>
            <tbody>
              {summary.hours.map((hour) => {
                const utc = new Date(hour.hourStart).toISOString();
                const reasons = DIAGNOSTICS.filter(({ key }) => hour.diagnostics[key]);
                return (
                  <tr key={hour.hourStart}>
                    <th scope="row"><time dateTime={utc}>{utc.slice(0, 16).replace("T", " ")}</time></th>
                    <td>{hour.scans.toLocaleString()}</td>
                    <td>{hour.distinctOpportunities.toLocaleString()}</td>
                    <td>{hour.estimatedNetProfit}</td>
                    <td>{hour.peakEstimatedNetProfit}</td>
                    <td>{(hour.observedDurationMs / 1_000).toLocaleString()}</td>
                    <td>{reasons.length === 0 ? "None" : (
                      <details>
                        <summary>{reasons.length} {reasons.length === 1 ? "category" : "categories"}</summary>
                        <ul>{reasons.map(({ key, label }) => <li key={key}>{label} ({hour.diagnostics[key]?.toLocaleString()})</li>)}</ul>
                      </details>
                    )}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

export function ArbitrageScanner() {
  const { snapshot, refreshing, lastUpdated, refresh } = useDashboardContext();
  const [filters, setFilters] = useState<ArbitrageFilters>(INITIAL_ARBITRAGE_FILTERS);
  const [expandedOpportunity, setExpandedOpportunity] = useState<string | null>(null);
  const resource = snapshot?.arbitrage;
  const scan = resource?.data ?? null;
  const opportunities = scan?.opportunities ?? [];
  const displayedVenues = EXCHANGES.filter((exchange) => exchange !== "gate" ||
    snapshot?.status.data?.markets?.exchangeCounts.gate !== undefined ||
    opportunities.some(({ buyExchange, sellExchange }) => buyExchange === "gate" || sellExchange === "gate"));
  const quoteAssets = useMemo(
    () => new Map(snapshot?.markets.data?.markets.map((market) => [
      market.symbol,
      { quoteAsset: market.quoteAsset, baseAsset: market.baseAsset },
    ]) ?? []),
    [snapshot?.markets.data],
  );
  const filteredOpportunities = useMemo(
    () => filterArbitrageOpportunities(opportunities, filters),
    [opportunities, filters],
  );
  const dataState = scan
    ? "Unavailable"
    : resource?.error
      ? "Unavailable"
      : "Loading";
  const resetDisabled =
    filters.search === "" &&
    filters.buyExchange === "all" &&
    filters.sellExchange === "all" &&
    !filters.positiveNetProfit &&
    !filters.completeTradingRules &&
    filters.sortDirection === "descending";

  const updateExchangeFilter = (
    key: "buyExchange" | "sellExchange",
    value: string,
  ) => {
    const exchange = displayedVenues.find((candidate) => candidate === value) ?? "all";
    setFilters((current) => ({ ...current, [key]: exchange }));
  };

  return (
    <div className="overview-page scanner-page">
      <PageHeader
        eyebrow="LIVE MARKET SCAN"
        title="Arbitrage Scanner"
        description="Live cross-exchange spot arbitrage opportunities evaluated against order-book depth, configured fees and exchange trading rules."
        action={
          <button
            type="button"
            className="refresh-button"
            onClick={refresh}
            aria-label="Refresh arbitrage scan"
          >
            <Icon name="refresh" size={15} />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="scanner-freshness" aria-live="polite">
        <span>Last dashboard API refresh</span>
        <time dateTime={lastUpdated === null ? undefined : new Date(lastUpdated).toISOString()}>
          {formatRefreshTime(lastUpdated)}
        </time>
        <StatusBadge tone={refreshing ? "warning" : "neutral"}>
          {refreshing ? "Refreshing" : "Snapshot"}
        </StatusBadge>
      </div>

      <div className="scanner-safety-banner" role="note">
        <StatusBadge tone="teal">PAPER MODE</StatusBadge>
        <p>
          Read-only monitoring. Opportunities are estimates, not guaranteed profit; none are
          execution-ready. Cross-exchange wallet inventory remains independent.
        </p>
      </div>

      <section className="metric-grid metric-grid--four" aria-label="Scanner summary">
        <MetricCard
          label="Profitable opportunities"
          value={scan ? scan.opportunities.length.toLocaleString() : dataState}
          note="Opportunities returned by the latest scanner response."
          icon="spark"
          tone="green"
        />
        <MetricCard
          label="Evaluated directions"
          value={scan ? scan.evaluatedDirections.toLocaleString() : dataState}
          note="Cross-exchange directions evaluated by the scanner."
          icon="scanner"
          tone="teal"
        />
        <MetricCard
          label="Rejected directions"
          value={scan ? scan.rejectedDirections.toLocaleString() : dataState}
          note="Directions rejected by market-data, depth, or rule checks."
          icon="activity"
          tone="amber"
        />
        <MetricCard
          label="Skipped markets"
          value={scan ? scan.skippedMarkets.toLocaleString() : dataState}
          note="Markets not evaluated due to scanner prerequisites."
          icon="markets"
          tone="blue"
        />
      </section>

      {!snapshot ? <LoadingState label="Loading arbitrage scanner data" /> : null}
      {resource?.error ? (
        <ErrorState title="Arbitrage scanner unavailable" message={resource.error} />
      ) : null}
      {snapshot && !resource?.error && !scan ? (
        <LoadingState label="Waiting for scanner response" />
      ) : null}

      <SectionCard
        title="Opportunities"
        subtitle="Depth-based estimates only. Net profit uses the selected market’s reported quote asset."
        className="scanner-section"
        action={
          <span className="scanner-result-count" aria-live="polite">
            {scan
              ? `Showing ${filteredOpportunities.length} of ${scan.opportunities.length}`
              : "Results unavailable"}
          </span>
        }
      >
        <div className="scanner-filters">
          <label className="scanner-filter scanner-filter--search">
            <span>Search symbol</span>
            <input
              type="search"
              value={filters.search}
              onChange={(event) =>
                setFilters((current) => ({ ...current, search: event.target.value }))
              }
              placeholder="e.g. BTC/USDT"
              aria-label="Search opportunities by symbol"
            />
          </label>
          {(["buyExchange", "sellExchange"] as const).map((filterKey) => (
            <label className="scanner-filter" key={filterKey}>
              <span>{filterKey === "buyExchange" ? "Buy exchange" : "Sell exchange"}</span>
              <select
                value={filters[filterKey]}
                onChange={(event) => updateExchangeFilter(filterKey, event.currentTarget.value)}
                aria-label={`Filter by ${filterKey === "buyExchange" ? "buy" : "sell"} exchange`}
              >
                <option value="all">Any exchange</option>
                {displayedVenues.map((exchange) => (
                  <option value={exchange} key={exchange}>{exchangeName(exchange)}</option>
                ))}
              </select>
            </label>
          ))}
          <label className="scanner-checkbox">
            <input
              type="checkbox"
              checked={filters.positiveNetProfit}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  positiveNetProfit: event.target.checked,
                }))
              }
            />
            <span>Positive net profit</span>
          </label>
          <label className="scanner-checkbox">
            <input
              type="checkbox"
              checked={filters.completeTradingRules}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  completeTradingRules: event.target.checked,
                }))
              }
            />
            <span>Complete trading rules</span>
          </label>
          <button
            type="button"
            className="scanner-reset"
            onClick={() => setFilters({ ...INITIAL_ARBITRAGE_FILTERS })}
            disabled={resetDisabled}
          >
            Reset filters
          </button>
        </div>

        {!scan ? (
          <EmptyState
            title={resource?.error ? "Scanner results unavailable" : "Waiting for scanner results"}
            description={resource?.error
              ? "No opportunity or diagnostic counts are shown as zero when the API request fails."
              : "The dashboard will show results after the shared API refresh completes."}
          />
        ) : filteredOpportunities.length === 0 ? (
          <EmptyState
            title={scan.opportunities.length === 0
              ? "No profitable opportunities in this scan"
              : "No opportunities match these filters"}
            description={scan.opportunities.length === 0
              ? "The scanner returned no eligible opportunities. Review the actual rejection diagnostics below."
              : "Adjust or reset the filters to view the returned opportunities."}
          />
        ) : (
          <div
            className="scanner-table-scroll"
            role="region"
            tabIndex={0}
            aria-label="Arbitrage opportunities table"
          >
            <table className="scanner-table">
              <thead>
                <tr>
                  <th scope="col">Market</th>
                  <th scope="col">Buy exchange</th>
                  <th scope="col">Sell exchange</th>
                  <th scope="col">Quantity</th>
                  <th scope="col">Buy average price</th>
                  <th scope="col">Sell average price</th>
                  <th scope="col">Gross profit</th>
                  <th scope="col">Total estimated fees</th>
                  <th scope="col" aria-sort={filters.sortDirection}>
                    <button
                      type="button"
                      className="scanner-sort"
                      onClick={() =>
                        setFilters((current) => ({
                          ...current,
                          sortDirection: current.sortDirection === "descending"
                            ? "ascending"
                            : "descending",
                        }))
                      }
                      aria-label={`Sort by net profit ${filters.sortDirection === "descending" ? "ascending" : "descending"}`}
                    >
                      Net profit <span aria-hidden="true">{filters.sortDirection === "descending" ? "↓" : "↑"}</span>
                    </button>
                  </th>
                  <th scope="col">Net ROI</th>
                  <th scope="col">Buy book age</th>
                  <th scope="col">Sell book age</th>
                  <th scope="col">Trading-rule status</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {filteredOpportunities.map((opportunity) => {
                  const key = opportunityId(opportunity);
                  const asset = quoteAssets.get(opportunity.symbol);
                  return (
                    <OpportunityRow
                      key={key}
                      opportunity={opportunity}
                      quoteAsset={asset?.quoteAsset ?? "Not reported"}
                      baseAsset={asset?.baseAsset ?? "Not reported"}
                      expanded={expandedOpportunity === key}
                      onToggle={() =>
                        setExpandedOpportunity((current) => current === key ? null : key)
                      }
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {scan ? (
          <p className="scanner-table-footnote">
            Fee totals are quote-value estimates from configured rates. A detected opportunity is
            not guaranteed profit and cannot be executed from this page.
          </p>
        ) : null}
      </SectionCard>

      {scan?.opportunitySummary?.sessions && <SessionResearch sessions={scan.opportunitySummary.sessions} />}
      {scan?.opportunitySummary !== undefined && <OpportunityHistory summary={scan.opportunitySummary} />}

      <SectionCard
        title="Scanner diagnostics"
        subtitle="Counts are reported by the latest scan and may count directions, not unique markets."
        className="scanner-section"
      >
        {scan ? (
          <>
            <div className="scanner-diagnostics-grid">
              {DIAGNOSTICS.filter(({ key }) => scan.diagnostics[key] !== undefined).map(({ key, label, description }) => (
                <article className="scanner-diagnostic" key={key}>
                  <div className="scanner-diagnostic__top">
                    <strong>{label}</strong>
                    <span className={(scan.diagnostics[key] ?? 0) > 0
                      ? "scanner-diagnostic__count scanner-diagnostic__count--active"
                      : "scanner-diagnostic__count"}>
                      {(scan.diagnostics[key] ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <p>{description}</p>
                </article>
              ))}
            </div>
            <p className="scanner-diagnostics-note">
              A zero diagnostic count means the scanner reported no rejections in that category;
              it is not proof of exchange health or current connectivity.
            </p>
          </>
        ) : (
          <EmptyState
            title={resource?.error
              ? "Diagnostics unavailable"
              : snapshot
                ? "Waiting for diagnostics"
                : "Loading diagnostics"}
            description={resource?.error
              ? "The scanner request failed, so diagnostic counts are unavailable rather than zero."
              : "Diagnostic counts will appear when the shared dashboard refresh returns a scan."}
          />
        )}
      </SectionCard>

      <SectionCard
        title="Trading-rule failures"
        subtitle="Rejected directions are not executable opportunities. Messages are returned by the market-rule validator."
        className="scanner-section"
        action={
          <span className="scanner-result-count">
            {scan ? `${scan.ruleFailures.length} reported` : "Unavailable"}
          </span>
        }
      >
        {!scan ? (
          <EmptyState
            title={resource?.error
              ? "Rule failures unavailable"
              : snapshot
                ? "Waiting for rule failures"
                : "Loading rule failures"}
            description={resource?.error
              ? "Rule-failure details require a valid scanner response."
              : "Rule-failure details will appear with the shared dashboard scan response."}
          />
        ) : scan.ruleFailures.length === 0 ? (
          <EmptyState
            title="No trading-rule failures reported"
            description="The latest scanner response included no rule-failure entries."
          />
        ) : (
          <div
            className="scanner-table-scroll scanner-rule-table-scroll"
            role="region"
            tabIndex={0}
            aria-label="Trading-rule failures table"
          >
            <table className="data-table scanner-rule-table">
              <thead>
                <tr>
                  <th scope="col">Market</th>
                  <th scope="col">Buy → sell</th>
                  <th scope="col">Quantity</th>
                  <th scope="col">Buy notional</th>
                  <th scope="col">Sell notional</th>
                  <th scope="col">Buy min. notional</th>
                  <th scope="col">Sell min. notional</th>
                  <th scope="col">Failed buy checks</th>
                  <th scope="col">Failed sell checks</th>
                </tr>
              </thead>
              <tbody>
                {scan.ruleFailures.map((failure, index) => (
                  <RuleFailureRow
                    key={`${failure.symbol}-${failure.buyExchange}-${failure.sellExchange}-${index}`}
                    failure={failure}
                    quoteAsset={quoteAssets.get(failure.symbol)?.quoteAsset ?? "Not reported"}
                    baseAsset={quoteAssets.get(failure.symbol)?.baseAsset ?? "Not reported"}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
