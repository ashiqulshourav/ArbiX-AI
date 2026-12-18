import type {
  ArbitrageOpportunitySummary,
  MarketExchangeId,
  OrderBookSummary,
  PaperTradeSummary,
} from "../api";
import { Icon } from "../components/icons";
import {
  ChartContainer,
  DataTable,
  EmptyState,
  ErrorState,
  ExchangeStatus,
  LoadingState,
  MetricCard,
  PageHeader,
  SectionCard,
  StatusBadge,
  type TableColumn,
} from "../components/ui";
import { useDashboardContext } from "../components/shell";

const exchanges: MarketExchangeId[] = ["binance", "bybit", "okx", "gate"];

function exchangeName(exchange: MarketExchangeId): string {
  if (exchange === "gate") return "Gate.io";
  return exchange === "okx"
    ? "OKX"
    : exchange[0].toUpperCase() + exchange.slice(1);
}

function quoteFromSymbol(symbol: string): string {
  return symbol.split("/")[1] ?? "quote units";
}

function metricNote(
  snapshotReady: boolean,
  error: string | null | undefined,
  fallback: string,
): string {
  if (!snapshotReady) return "Connecting to local market engine";
  if (error) return "API data unavailable";
  return fallback;
}

const tradeColumns: TableColumn<PaperTradeSummary>[] = [
  {
    key: "time",
    heading: "Time",
    render: (trade) => (
      <span className="table-time">
        {new Date(trade.executedAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })}
      </span>
    ),
  },
  {
    key: "market",
    heading: "Market",
    render: (trade) => <span className="table-market">{trade.symbol}</span>,
  },
  {
    key: "route",
    heading: "Paper route",
    render: (trade) => (
      <span className="trade-route">
        {exchangeName(trade.buyExchange)}
        <Icon name="arrow" size={14} />
        {exchangeName(trade.sellExchange)}
      </span>
    ),
  },
  {
    key: "quantity",
    heading: "Quantity",
    align: "right",
    render: (trade) => <span className="tabular">{trade.quantity}</span>,
  },
  {
    key: "pnl",
    heading: "Net P&L",
    align: "right",
    render: (trade) => (
      <span className={`pnl-value${trade.netProfit.startsWith("-") ? " pnl-value--negative" : ""}`}>
        {trade.netProfit} <small>{trade.quoteAsset}</small>
      </span>
    ),
  },
];

function getBookCoverage(books: OrderBookSummary[]) {
  return exchanges.filter((exchange) => exchange !== "gate" || books.some((book) => book.exchange === exchange)).map((exchange) => {
    const exchangeBooks = books.filter((book) => book.exchange === exchange);
    return {
      exchange,
      valid: exchangeBooks.filter((book) => book.valid).length,
      tracked: exchangeBooks.length,
    };
  });
}

function MarketActivityChart({ books }: { books: OrderBookSummary[] }) {
  const coverage = getBookCoverage(books);
  const largestCount = Math.max(...coverage.map((item) => item.tracked));
  if (largestCount === 0) {
    return (
      <EmptyState
        title="No order-book snapshots yet"
        description="Market activity appears here after the API reports tracked order books."
      />
    );
  }

  return (
    <ChartContainer caption="Current order-book coverage · point-in-time API snapshot, not historical prices">
      <div
        className="coverage-chart"
        role="img"
        aria-label="Valid and tracked order-book counts by exchange"
      >
        <div className="coverage-chart__grid">
          <span>{largestCount}</span><span>{Math.ceil(largestCount / 2)}</span><span>0</span>
        </div>
        <div className="coverage-chart__columns">
          {coverage.map(({ exchange, valid, tracked }) => {
            const totalHeight = tracked === 0
              ? 0
              : Math.max(8, Math.round((tracked / largestCount) * 100));
            const validHeight = tracked === 0
              ? 0
              : Math.round((valid / tracked) * totalHeight);
            return (
              <div className="coverage-chart__column" key={exchange}>
                <div className="coverage-chart__bar-area">
                  <div
                    className="coverage-chart__bar"
                    style={{ height: `${totalHeight}%` }}
                    title={`${valid} valid of ${tracked} tracked books`}
                  >
                    <span style={{ height: `${validHeight}%` }} />
                  </div>
                </div>
                <strong>{valid}<small> / {tracked}</small></strong>
                <span>{exchangeName(exchange)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </ChartContainer>
  );
}

function OpportunityList({
  opportunities,
}: {
  opportunities: ArbitrageOpportunitySummary[];
}) {
  if (opportunities.length === 0) {
    return (
      <EmptyState
        title="No opportunities detected"
        description="No eligible opportunities were returned by the latest scanner request."
      />
    );
  }
  return (
    <div className="opportunity-list">
      {opportunities.slice(0, 4).map((opportunity, index) => (
        <div className="opportunity-row" key={`${opportunity.symbol}-${opportunity.buyExchange}-${opportunity.sellExchange}`}>
          <span className="opportunity-row__rank">{String(index + 1).padStart(2, "0")}</span>
          <div className="opportunity-row__market">
            <strong>{opportunity.symbol}</strong>
            <span>{exchangeName(opportunity.buyExchange)} <Icon name="arrow" size={12} /> {exchangeName(opportunity.sellExchange)}</span>
          </div>
          <div className="opportunity-row__profit">
            <strong>{opportunity.result.netProfit}</strong>
            <span>{quoteFromSymbol(opportunity.symbol)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function SystemHealth({
  healthError,
  healthStatus,
  engineState,
  activeExecutions,
  unresolvedExecutions,
}: {
  healthError: string | null;
  healthStatus: string | null;
  engineState: string | null;
  activeExecutions: number | null;
  unresolvedExecutions: number | null;
}) {
  if (healthError) {
    return <ErrorState title="System health unavailable" message={healthError} />;
  }
  if (healthStatus === null) return <LoadingState label="Checking local API health" />;

  const engineTone = engineState === "RUNNING"
    ? "positive"
    : engineState === "ERROR"
      ? "negative"
      : "warning";
  return (
    <div className="health-summary">
      <div className="health-summary__headline">
        <span className="health-summary__icon"><Icon name="activity" size={19} /></span>
        <div>
          <strong>{healthStatus === "ok" ? "API responding" : healthStatus}</strong>
          <span>Paper-only service health</span>
        </div>
        <StatusBadge tone={healthStatus === "ok" ? "positive" : "warning"}>
          {healthStatus}
        </StatusBadge>
      </div>
      <div className="health-summary__stats">
        <div><span>Engine state</span><StatusBadge tone={engineTone}>{engineState ?? "Not reported"}</StatusBadge></div>
        <div><span>Active executions</span><strong>{activeExecutions ?? "Not reported"}</strong></div>
        <div><span>Unresolved cycles</span><strong>{unresolvedExecutions ?? "Not reported"}</strong></div>
      </div>
      <div className="health-summary__safety">
        <Icon name="shield" size={15} />
        <span>Execution is disabled by the backend.</span>
      </div>
    </div>
  );
}

export function Overview() {
  const { snapshot, refreshing, lastUpdated, refresh } = useDashboardContext();
  const capital = snapshot?.capital.data;
  const risk = snapshot?.risk.data;
  const trades = snapshot?.portfolio.data?.trades ?? [];
  const books = snapshot?.orderbooks.data?.orderBooks ?? [];
  const opportunities = snapshot?.arbitrage.data?.opportunities ?? [];
  const coverage = getBookCoverage(books);
  const recentTrades = [...trades]
    .sort((left, right) => right.executedAt - left.executedAt)
    .slice(0, 6);
  const apiHealthError = snapshot?.health.error ?? null;

  return (
    <div className="overview-page">
      <PageHeader
        eyebrow="COMMAND CENTER"
        title="Overview"
        description="A real-time view of market coverage, paper activity, and engine health."
        action={
          <button className="refresh-button" type="button" onClick={refresh}>
            <Icon name="refresh" size={16} />
            <span>{refreshing ? "Refreshing" : "Refresh"}</span>
          </button>
        }
      />

      <div className="overview-meta">
        <span className="overview-meta__mode"><span /> PAPER ENVIRONMENT</span>
        <span>
          {lastUpdated
            ? `Updated ${new Date(lastUpdated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : "Waiting for local API"}
        </span>
        <span className="overview-meta__poll"><span /> 15s refresh</span>
      </div>

      <div className="metric-grid">
        <MetricCard
          label="Total portfolio value"
          value="Unavailable"
          note={!snapshot
            ? "Connecting to local market engine"
            : snapshot.portfolio.error
              ? "API data unavailable"
              : snapshot.portfolio.data?.portfolio
                ? "No USD conversion feed is exposed"
                : "Portfolio status not initialized"}
          icon="wallet"
          tone="blue"
        />
        <MetricCard
          label="Available capital"
          value="Unavailable"
          note={!snapshot
            ? "Connecting to local market engine"
            : snapshot.portfolio.error
              ? "API data unavailable"
              : snapshot.portfolio.data?.portfolio
                ? "Free wallet value is not exposed"
                : "Portfolio status not initialized"}
          icon="shield"
          tone="green"
        />
        <MetricCard
          label="Active capital allocation"
          value={!snapshot ? "—" : capital?.activeGlobalCapitalLimit ?? "Unavailable"}
          note={metricNote(
            snapshot !== null,
            snapshot?.capital.error,
            capital
              ? `Limit ${capital.activeGlobalCapitalLimit} · reserved exposure ${capital.activeGlobalExposure}`
              : "Capital status not initialized",
          )}
          icon="activity"
          tone="teal"
        />
        <MetricCard
          label="Today's paper P&L"
          value={!snapshot ? "—" : risk?.dailyNetProfit ?? "Unavailable"}
          note={risk
            ? `Risk day ${risk.date} · quote denomination not supplied`
            : metricNote(snapshot !== null, snapshot?.risk.error, "No risk P&L reported")}
          icon="markets"
          tone="violet"
        />
        <MetricCard
          label="Detected opportunities"
          value={snapshot
            ? snapshot.arbitrage.data?.opportunities.length ?? "Unavailable"
            : "—"}
          note={metricNote(
            snapshot !== null,
            snapshot?.arbitrage.error,
            "Latest scanner response",
          )}
          icon="spark"
          tone="amber"
        />
      </div>

      <div className="overview-grid overview-grid--wide-left">
        <SectionCard
          title="Market activity"
          subtitle="Reported order-book coverage by venue"
          action={<span className="section-card__live"><span /> SNAPSHOT</span>}
          className="market-activity-card"
        >
          {snapshot?.orderbooks.error ? (
            <ErrorState title="Market data unavailable" message={snapshot.orderbooks.error} />
          ) : !snapshot ? (
            <LoadingState />
          ) : (
            <MarketActivityChart books={books} />
          )}
        </SectionCard>

        <SectionCard
          title="Exchange connectivity"
          subtitle="Connection state is not exposed by the current API"
          action={<StatusBadge>UNREPORTED</StatusBadge>}
        >
          <div className="exchange-list">
            {coverage.map(({ exchange, valid, tracked }) => {
              const detail = snapshot?.orderbooks.error
                ? "Order-book telemetry unavailable"
                : `${valid} valid · ${tracked} tracked books`;
              return (
                <ExchangeStatus
                  key={exchange}
                  exchange={exchange}
                  state="unknown"
                  detail={detail}
                />
              );
            })}
          </div>
          {snapshot?.orderbooks.error ? (
            <p className="section-footnote">{snapshot.orderbooks.error}</p>
          ) : (
            <p className="section-footnote">
              Book validity is shown as market-data evidence, not a socket connection guarantee.
            </p>
          )}
        </SectionCard>
      </div>

      <div className="overview-grid">
        <SectionCard
          title="Current opportunities"
          subtitle="Latest eligible results returned by the scanner"
          action={
            <span className="section-count">
              {snapshot?.arbitrage.data?.opportunities.length ?? "—"}
            </span>
          }
        >
          {snapshot?.arbitrage.error ? (
            <ErrorState title="Scanner unavailable" message={snapshot.arbitrage.error} />
          ) : !snapshot ? (
            <LoadingState />
          ) : (
            <OpportunityList opportunities={opportunities} />
          )}
        </SectionCard>

        <SectionCard
          title="System health"
          subtitle="Runtime and safety status from the local API"
        >
          <SystemHealth
            healthError={apiHealthError}
            healthStatus={snapshot?.health.data?.status ?? null}
            engineState={snapshot?.status.data?.masterState ?? null}
            activeExecutions={snapshot?.status.data?.activeExecutionCount ?? null}
            unresolvedExecutions={snapshot?.status.data?.unresolvedExecutionCount ?? null}
          />
          {snapshot?.status.error ? (
            <p className="section-footnote">{snapshot.status.error}</p>
          ) : null}
        </SectionCard>
      </div>

      <SectionCard
        title="Recent paper activity"
        subtitle="Completed simulated executions reported by the portfolio endpoint"
        action={
          <span className="table-live-label">
            <Icon name="clock" size={14} />
            {trades.length} total
          </span>
        }
      >
        {snapshot?.portfolio.error ? (
          <ErrorState title="Paper activity unavailable" message={snapshot.portfolio.error} />
        ) : !snapshot ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={tradeColumns}
            rows={recentTrades}
            rowKey={(trade) => trade.id}
            emptyTitle="No paper executions yet"
            emptyDescription="Completed paper trades will appear here when the API reports them."
          />
        )}
      </SectionCard>

      <footer className="overview-footer">
        <span><Icon name="shield" size={14} /> PAPER-ONLY · NO LIVE ORDERS</span>
        <span>Portfolio valuation and free capital require additional API data.</span>
      </footer>
    </div>
  );
}
