import type {
  MarketExchangeId,
  ScannerDiagnostics,
} from "../api";
import { useDashboardContext } from "../components/shell";
import {
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  MetricCard,
  PageHeader,
  SectionCard,
  StatusBadge,
  type TableColumn,
} from "../components/ui";
import { Icon } from "../components/icons";

const EXCHANGES: Array<{ id: MarketExchangeId; label: string }> = [
  { id: "binance", label: "Binance" },
  { id: "bybit", label: "Bybit" },
  { id: "okx", label: "OKX" },
  { id: "gate", label: "Gate.io" },
];

const DIAGNOSTICS: Array<{ key: keyof ScannerDiagnostics; label: string }> = [
  { key: "missingQuantity", label: "Missing quantity" },
  { key: "insufficientExchangeCoverage", label: "Insufficient exchange coverage" },
  { key: "missingOrderBook", label: "Missing order book" },
  { key: "disconnected", label: "Disconnected scanner observations" },
  { key: "invalidOrderBook", label: "Invalid order book" },
  { key: "invalidTimestamp", label: "Invalid timestamp" },
  { key: "staleOrderBook", label: "Stale order book" },
  { key: "staleMarketMetadata", label: "Expired market rules" },
  { key: "unavailableMarketMetadata", label: "Unavailable market rules" },
  { key: "depthCalculationFailed", label: "Depth calculation failed" },
  { key: "tradingRulesIncomplete", label: "Trading rules incomplete" },
  { key: "tradingRulesRejected", label: "Trading rules rejected" },
  { key: "nonProfitable", label: "Non-profitable" },
];

interface ExchangeMarketCount {
  exchange: string;
  count: number;
}

interface ExchangeBookCount {
  exchange: string;
  tracked: number;
  valid: number;
}

const exchangeMarketColumns: TableColumn<ExchangeMarketCount>[] = [
  { key: "exchange", heading: "Exchange", render: (row) => row.exchange },
  {
    key: "count",
    heading: "Markets",
    align: "right",
    render: (row) => <span className="tabular">{row.count.toLocaleString()}</span>,
  },
];

const exchangeBookColumns: TableColumn<ExchangeBookCount>[] = [
  { key: "exchange", heading: "Exchange", render: (row) => row.exchange },
  {
    key: "tracked",
    heading: "Tracked books",
    align: "right",
    render: (row) => <span className="tabular">{row.tracked.toLocaleString()}</span>,
  },
  {
    key: "valid",
    heading: "Valid books",
    align: "right",
    render: (row) => <span className="tabular">{row.valid.toLocaleString()}</span>,
  },
];

function showValue(
  value: string | number | boolean | null | undefined,
  available: boolean,
  loading: boolean,
): string {
  if (!available) return loading ? "Loading" : "Unavailable";
  if (value === null || value === undefined) return "Not reported";
  return typeof value === "number" ? value.toLocaleString() : String(value);
}

function optionalStatusText(
  value: string | null | undefined,
  available: boolean,
  loading: boolean,
): string {
  if (!available) return loading ? "Loading" : "Unavailable";
  return value ?? "Not reported";
}

export function SystemMonitor() {
  const { snapshot, refresh } = useDashboardContext();
  const loading = snapshot === null;
  const healthResource = snapshot?.health;
  const statusResource = snapshot?.status;
  const marketsResource = snapshot?.markets;
  const orderBooksResource = snapshot?.orderbooks;
  const arbitrageResource = snapshot?.arbitrage;
  const health = healthResource?.data && !healthResource.error
    ? healthResource.data
    : null;
  const engine = statusResource?.data && !statusResource.error
    ? statusResource.data
    : null;
  const runtimeMarkets = engine?.markets ?? null;
  const orderBooks =
    orderBooksResource?.data && !orderBooksResource.error
      ? orderBooksResource.data.orderBooks
      : null;
  const scan =
    arbitrageResource?.data && !arbitrageResource.error
      ? arbitrageResource.data
      : null;
  const marketCounts: ExchangeMarketCount[] = runtimeMarkets
    ? EXCHANGES.flatMap(({ id, label }) => {
        const count = runtimeMarkets.exchangeCounts[id];
        return count === undefined ? [] : [{ exchange: label, count }];
      })
    : [];
  const bookCounts: ExchangeBookCount[] = orderBooks
    ? EXCHANGES.filter(({ id }) => id !== "gate" || runtimeMarkets?.exchangeCounts.gate !== undefined ||
        orderBooks.some((book) => book.exchange === id)).map(({ id, label }) => {
        const booksForExchange = orderBooks.filter((book) => book.exchange === id);
        return {
          exchange: label,
          tracked: booksForExchange.length,
          valid: booksForExchange.filter((book) => book.valid).length,
        };
      })
    : [];
  const executionReady = health?.executionReady ?? engine?.executionReady;

  return (
    <div className="overview-page system-monitor-page">
      <PageHeader
        eyebrow="SYSTEM TELEMETRY"
        title="System Monitor"
        description="Read-only service, engine, market-discovery, order-book, and scanner telemetry from the shared dashboard snapshot."
        action={
          <button
            type="button"
            className="refresh-button"
            onClick={refresh}
            aria-label="Refresh system telemetry"
          >
            <Icon name="refresh" size={15} />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="system-monitor-safety" role="note">
        <StatusBadge tone="teal">PAPER MODE</StatusBadge>
        <span>
          API executionReady:{" "}
          <strong>
            {executionReady === false
              ? "false"
              : executionReady === undefined
                ? (loading ? "Loading" : "Unavailable")
                : "Unavailable"}
          </strong>
        </span>
        <span>Monitoring only · no system controls</span>
      </div>

      {!snapshot ? <LoadingState label="Loading system telemetry" /> : null}

      <SectionCard
        title="Service health"
        subtitle="Health endpoint values, including its API timestamp and current process uptime."
        className="system-monitor-section"
      >
        <div className="metric-grid metric-grid--four system-monitor-service-grid">
          <MetricCard
            label="Health status"
            value={showValue(health?.status, Boolean(health), loading)}
            note="GET /health status."
            icon="activity"
          />
          <MetricCard
            label="Service name"
            value={showValue(health?.service, Boolean(health), loading)}
            note="GET /health service."
            icon="system"
          />
          <MetricCard
            label="API timestamp"
            value={showValue(health?.timestamp, Boolean(health), loading)}
            note="Timestamp returned by the health endpoint."
            icon="clock"
          />
          <MetricCard
            label="Process uptime"
            value={health ? `${health.uptimeSeconds.toLocaleString()} seconds` : showValue(undefined, false, loading)}
            note="Current uptime only; history is not reported."
            icon="clock"
          />
        </div>
        {snapshot && healthResource?.error ? (
          <ErrorState title="Health endpoint error" message={healthResource.error} />
        ) : null}
        {snapshot && !healthResource?.error && !health ? (
          <EmptyState
            title="Health data unavailable"
            description="The shared snapshot contains no decoded health payload."
          />
        ) : null}
        <div className="system-monitor-api-mode">
          <span>
            Health API mode: <strong>{showValue(health?.mode, Boolean(health), loading)}</strong>
          </span>
          <span>
            Health executionReady:{" "}
            <strong>
              {showValue(health?.executionReady, Boolean(health), loading)}
            </strong>
          </span>
        </div>
      </SectionCard>

      <SectionCard
        title="Engine state and runtime"
        subtitle="Engine lifecycle fields and optional runtime values as reported by the status endpoint."
        className="system-monitor-section"
      >
        <div className="metric-grid metric-grid--four system-monitor-engine-grid">
          <MetricCard
            label="Engine status"
            value={showValue(engine?.status, Boolean(engine), loading)}
            note="Status endpoint value."
            icon="system"
          />
          <MetricCard
            label="Master state"
            value={showValue(engine?.masterState, Boolean(engine), loading)}
            note="Not inferred from service health."
            icon="activity"
          />
          <MetricCard
            label="Active executions"
            value={showValue(engine?.startupHydrationError ? undefined : engine?.activeExecutionCount, Boolean(engine), loading)}
            note="Active execution count."
            icon="paper"
          />
          <MetricCard
            label="Unresolved executions"
            value={showValue(engine?.startupHydrationError ? undefined : engine?.unresolvedExecutionCount, Boolean(engine), loading)}
            note="Unresolved execution count."
            icon="clock"
          />
        </div>
        <div className="system-monitor-api-mode">
          <span>
            Engine API mode: <strong>{showValue(engine?.mode, Boolean(engine), loading)}</strong>
          </span>
          <span>
            Engine executionReady:{" "}
            <strong>
              {showValue(engine?.executionReady, Boolean(engine), loading)}
            </strong>
          </span>
        </div>
        <div className="system-monitor-runtime-grid">
          <div className="system-monitor-runtime-field">
            <strong>Configured adapters</strong>
            <span>{showValue(engine?.configuredAdapters, Boolean(engine), loading)}</span>
          </div>
          <div className="system-monitor-runtime-field">
            <strong>Startup error</strong>
            <span className={engine?.startupError ? "system-monitor-runtime-error" : ""}>
              {optionalStatusText(engine?.startupError, Boolean(engine), loading)}
            </span>
          </div>
          <div className="system-monitor-runtime-field">
            <strong>Shutdown reason</strong>
            <span>{optionalStatusText(engine?.shutdownReason, Boolean(engine), loading)}</span>
          </div>
        </div>
        {snapshot && statusResource?.error ? (
          <ErrorState title="Engine status endpoint error" message={statusResource.error} />
        ) : null}
        {snapshot && !statusResource?.error && !engine ? (
          <EmptyState
            title="Engine status unavailable"
            description="The shared snapshot contains no decoded engine status payload."
          />
        ) : null}
      </SectionCard>

      <SectionCard
        title="Market discovery"
        subtitle="Runtime discovery counts and failed discovery exchanges; market metadata is not a connectivity signal."
        className="system-monitor-section"
      >
        {loading ? (
          <LoadingState label="Loading market discovery status" />
        ) : runtimeMarkets ? (
          <>
            <div className="metric-grid metric-grid--four system-monitor-market-metrics">
              <MetricCard
                label="Discovered markets"
                value={runtimeMarkets.discovered.toLocaleString()}
                note="Runtime-discovered market count."
                icon="markets"
              />
              <MetricCard
                label="Mapped markets"
                value={runtimeMarkets.mapped.toLocaleString()}
                note="Runtime-mapped market count."
                icon="markets"
              />
              <MetricCard
                label="Selected markets"
                value={runtimeMarkets.selected.toLocaleString()}
                note="Runtime-selected market count."
                icon="spark"
              />
            </div>
            <h3 className="system-monitor-subheading">Exchange market counts</h3>
            <DataTable
              columns={exchangeMarketColumns}
              rows={marketCounts}
              rowKey={(row) => row.exchange}
              emptyTitle="Exchange counts unavailable"
              emptyDescription="No exchange market counts were returned."
            />
            <div className="system-monitor-failures">
              <strong>Failed discovery exchanges</strong>
              {runtimeMarkets.failedExchanges.length > 0 ? (
                <div className="system-monitor-badges">
                  {runtimeMarkets.failedExchanges.map((exchange) => (
                    <StatusBadge key={exchange} tone="warning">
                      {EXCHANGES.find((item) => item.id === exchange)?.label ?? exchange}
                    </StatusBadge>
                  ))}
                </div>
              ) : (
                <span>None in the API response</span>
              )}
            </div>
          </>
        ) : (
          <EmptyState
            title="Market discovery status unavailable"
            description={
              engine
                ? "The status endpoint did not report runtime market-discovery details."
                : "Market-discovery counts cannot be read without engine status data."
            }
          />
        )}
        {snapshot && marketsResource?.error ? (
          <ErrorState
            title="Selected market endpoint error"
            message={`${marketsResource.error} Runtime discovery counts, when available, come from the engine status endpoint.`}
          />
        ) : null}
      </SectionCard>

      <SectionCard
        title="Order-book telemetry"
        subtitle="Tracked and valid counts are computed only from returned order-book summaries. Valid books do not prove WebSocket connectivity."
        className="system-monitor-section"
      >
        {orderBooks ? (
          <DataTable
            columns={exchangeBookColumns}
            rows={bookCounts}
            rowKey={(row) => row.exchange}
            emptyTitle="No exchanges reported"
            emptyDescription="The API returned no order-book summary groups."
          />
        ) : null}
        {snapshot && orderBooksResource?.error ? (
          <ErrorState title="Order-book telemetry error" message={orderBooksResource.error} />
        ) : null}
        {snapshot && !orderBooksResource?.error && !orderBooks ? (
          <EmptyState
            title="Order-book telemetry unavailable"
            description="The API did not return order-book summary data."
          />
        ) : null}
      </SectionCard>

      <SectionCard
        title="Scanner activity"
        subtitle="Counters and diagnostics from the latest arbitrage scanner response. Disconnected is a scanner diagnostic, not live socket status."
        className="system-monitor-section"
      >
        {scan ? (
          <>
            <div className="metric-grid metric-grid--four system-monitor-scanner-metrics">
              <MetricCard
                label="Evaluated directions"
                value={scan.evaluatedDirections.toLocaleString()}
                note="Scanner response count."
                icon="scanner"
              />
              <MetricCard
                label="Rejected directions"
                value={scan.rejectedDirections.toLocaleString()}
                note="Scanner response count."
                icon="activity"
              />
              <MetricCard
                label="Skipped markets"
                value={scan.skippedMarkets.toLocaleString()}
                note="The API field is skippedMarkets."
                icon="markets"
              />
            </div>
            <h3 className="system-monitor-subheading">Scanner diagnostics</h3>
            <div className="system-monitor-diagnostics">
              {DIAGNOSTICS.filter(({ key }) => scan.diagnostics[key] !== undefined).map(({ key, label }) => (
                <div className="system-monitor-diagnostic" key={key}>
                  <span>{label}</span>
                  <strong>{(scan.diagnostics[key] ?? 0).toLocaleString()}</strong>
                </div>
              ))}
            </div>
          </>
        ) : null}
        {snapshot && arbitrageResource?.error ? (
          <ErrorState title="Scanner telemetry error" message={arbitrageResource.error} />
        ) : null}
        {snapshot && !arbitrageResource?.error && !scan ? (
          <EmptyState
            title="Scanner activity unavailable"
            description="The API did not return arbitrage activity or diagnostics."
          />
        ) : null}
      </SectionCard>

      <SectionCard
        title="Additional telemetry"
        subtitle="Unavailable fields are not inferred from other API responses."
        className="system-monitor-section"
      >
        <EmptyState
          title="Not reported by the current API"
          description="WebSocket connection state, CPU and memory usage, event-loop latency, system logs, and uptime history are not exposed by the available dashboard endpoints."
        />
      </SectionCard>
    </div>
  );
}
