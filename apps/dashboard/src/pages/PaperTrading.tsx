import { useMemo, useState } from "react";
import type {
  ExchangeId,
  PaperTradeSummary,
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
import {
  filterAndSortPaperTrades,
  type PaperTradeFilters,
} from "./paper-trading-utils";

const EXCHANGES: Array<{ id: ExchangeId; label: string }> = [
  { id: "binance", label: "Binance" },
  { id: "bybit", label: "Bybit" },
  { id: "okx", label: "OKX" },
];

const EXCHANGE_LABELS: Record<ExchangeId, string> = {
  binance: "Binance",
  bybit: "Bybit",
  okx: "OKX",
};

const INITIAL_FILTERS: PaperTradeFilters = {
  search: "",
  exchange: "all",
  sort: "newest",
};

function formatExecutionTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

const tradeColumns: TableColumn<PaperTradeSummary>[] = [
  {
    key: "executedAt",
    heading: "Execution time",
    render: (trade) => (
      <time dateTime={new Date(trade.executedAt).toISOString()}>
        {formatExecutionTime(trade.executedAt)}
      </time>
    ),
  },
  {
    key: "symbol",
    heading: "Symbol",
    render: (trade) => <strong className="paper-trading-symbol">{trade.symbol}</strong>,
  },
  {
    key: "route",
    heading: "Buy → sell exchange",
    render: (trade) => (
      <span className="paper-trading-route">
        {EXCHANGE_LABELS[trade.buyExchange]} <span aria-hidden="true">→</span>{" "}
        {EXCHANGE_LABELS[trade.sellExchange]}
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
    key: "netProfit",
    heading: "Net P&L",
    align: "right",
    render: (trade) => (
      <span className="paper-trading-pnl">
        {trade.netProfit} {trade.quoteAsset}
      </span>
    ),
  },
  {
    key: "id",
    heading: "Trade ID",
    render: (trade) => <span className="paper-trading-id">{trade.id}</span>,
  },
];

interface WalletBalance {
  asset: string;
  balance: string;
}

const balanceColumns: TableColumn<WalletBalance>[] = [
  {
    key: "asset",
    heading: "Asset",
    render: (balance) => <strong>{balance.asset}</strong>,
  },
  {
    key: "balance",
    heading: "Paper balance",
    align: "right",
    render: (balance) => <span className="tabular">{balance.balance}</span>,
  },
];

export function PaperTrading() {
  const { snapshot, refresh } = useDashboardContext();
  const [filters, setFilters] = useState<PaperTradeFilters>(INITIAL_FILTERS);
  const portfolioResource = snapshot?.portfolio;
  const portfolioData =
    portfolioResource?.data && !portfolioResource.error
      ? portfolioResource.data
      : null;
  const trades = portfolioData?.trades ?? null;
  const riskResource = snapshot?.risk;
  const risk = riskResource?.data && !riskResource.error ? riskResource.data : null;
  const filteredTrades = useMemo(
    () => (trades ? filterAndSortPaperTrades(trades, filters) : []),
    [filters, trades],
  );
  const wallet = portfolioData?.portfolio ?? null;
  const walletBalances = useMemo(
    () =>
      wallet
        ? Object.entries(wallet.totalBalances)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([asset, balance]) => ({ asset, balance }))
        : [],
    [wallet],
  );
  const resetFilters = () => setFilters({ ...INITIAL_FILTERS });
  const portfolioPending = !snapshot;
  const riskPending = !snapshot;
  const tradeCountValue = trades
    ? trades.length.toLocaleString()
    : portfolioPending
      ? "Loading"
      : "Unavailable";
  const dailyPnlValue = risk
    ? risk.dailyNetProfit
    : riskPending
      ? "Loading"
      : "Unavailable";
  const dailyTradeCountValue = risk
    ? risk.dailyTradeCount.toLocaleString()
    : riskPending
      ? "Loading"
      : "Unavailable";
  const walletValue = wallet
    ? "Available"
    : portfolioPending
      ? "Loading"
      : "Unavailable";

  return (
    <div className="overview-page paper-trading-page">
      <PageHeader
        eyebrow="SIMULATED ACTIVITY"
        title="Paper Trading"
        description="Read-only paper-trade summaries and paper-wallet balances reported by the API. No live trading controls are available."
        action={
          <button
            type="button"
            className="refresh-button"
            onClick={refresh}
            aria-label="Refresh paper trading data"
          >
            <Icon name="refresh" size={15} />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="paper-trading-mode">
        <StatusBadge tone="teal">PAPER MODE</StatusBadge>
        <span>Simulated trading data only</span>
      </div>

      <section className="metric-grid metric-grid--four" aria-label="Paper trading summary">
        <MetricCard
          label="Paper trades returned"
          value={tradeCountValue}
          note="Recorded trade summaries in the current API response."
          icon="paper"
        />
        <MetricCard
          label="Today's net P&L"
          value={dailyPnlValue}
          note={
            risk
              ? `Risk date ${risk.date}; denomination not reported.`
              : "Risk P&L unavailable."
          }
          icon="activity"
        />
        <MetricCard
          label="Today's trade count"
          value={dailyTradeCountValue}
          note={risk ? `Count for risk date ${risk.date}.` : "Risk trade count unavailable."}
          icon="clock"
        />
        <MetricCard
          label="Paper wallet balances"
          value={walletValue}
          note="Asset balances only; no USD valuation is provided."
          icon="wallet"
        />
      </section>

      {portfolioResource?.error ? (
        <ErrorState
          title="Paper trade and wallet data unavailable"
          message={portfolioResource.error}
        />
      ) : null}
      {riskResource?.error ? (
        <ErrorState title="Daily risk data unavailable" message={riskResource.error} />
      ) : null}

      <SectionCard
        title="Paper trade history"
        subtitle="The API returns trade summaries only; order status, individual fills, fees, and execution lifecycle details are not provided."
        className="paper-trading-section"
        action={
          <span className="markets-result-count" aria-live="polite">
            {trades
              ? `Showing ${filteredTrades.length} of ${trades.length} trades`
              : "Trade history unavailable"}
          </span>
        }
      >
        <div className="paper-trading-filters">
          <label className="markets-search">
            <span>Search symbol or trade ID</span>
            <input
              type="search"
              value={filters.search}
              onChange={(event) =>
                setFilters((current) => ({ ...current, search: event.target.value }))
              }
              placeholder="Symbol or trade ID"
              aria-label="Search paper trades by symbol or trade ID"
            />
          </label>
          <label className="markets-exchange-filter">
            <span>Exchange</span>
            <select
              value={filters.exchange}
              onChange={(event) => {
                const value = event.currentTarget.value;
                const exchange = EXCHANGES.find((candidate) => candidate.id === value);
                setFilters((current) => ({
                  ...current,
                  exchange: value === "all" ? "all" : exchange?.id ?? "all",
                }));
              }}
              aria-label="Filter paper trades by exchange"
            >
              <option value="all">Any exchange</option>
              {EXCHANGES.map((exchange) => (
                <option key={exchange.id} value={exchange.id}>{exchange.label}</option>
              ))}
            </select>
          </label>
          <label className="markets-exchange-filter">
            <span>Execution time</span>
            <select
              value={filters.sort}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  sort: event.currentTarget.value === "oldest" ? "oldest" : "newest",
                }))
              }
              aria-label="Sort execution time"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
          <button
            type="button"
            className="markets-reset"
            onClick={resetFilters}
            disabled={
              filters.search === "" &&
              filters.exchange === "all" &&
              filters.sort === "newest"
            }
          >
            Reset filters
          </button>
        </div>

        {!snapshot ? <LoadingState label="Loading paper trade summaries" /> : null}
        {snapshot && !trades && !portfolioResource?.error && !portfolioPending ? (
          <EmptyState
            title="Paper trade data unavailable"
            description="The API response did not include a paper-trade summary."
          />
        ) : null}
        {trades && trades.length === 0 ? (
          <EmptyState
            title="No paper trades reported"
            description="The API returned no recorded paper-trade summaries."
          />
        ) : null}
        {trades && trades.length > 0 && filteredTrades.length === 0 ? (
          <EmptyState
            title="No trades match these filters"
            description="Try a different symbol, trade ID, or exchange, or reset the filters."
          />
        ) : null}
        {trades && filteredTrades.length > 0 ? (
          <DataTable
            columns={tradeColumns}
            rows={filteredTrades}
            rowKey={(trade) => trade.id}
            emptyTitle="No paper trades"
            emptyDescription="No recorded paper-trade summaries were returned."
          />
        ) : null}
      </SectionCard>

      <SectionCard
        title="Paper wallet balances"
        subtitle="These are paper portfolio balances, not exchange wallet balances. The API does not provide their USD valuation."
        className="paper-wallet-section"
      >
        {portfolioPending ? (
          <LoadingState label="Waiting for paper wallet data" />
        ) : wallet ? (
          walletBalances.length > 0 ? (
            <DataTable
              columns={balanceColumns}
              rows={walletBalances}
              rowKey={(balance) => balance.asset}
              emptyTitle="No balances reported"
              emptyDescription="The paper portfolio returned no asset balances."
            />
          ) : (
            <EmptyState
              title="No asset balances reported"
              description="The paper portfolio is available, but its balance record contains no assets."
            />
          )
        ) : (
          <EmptyState
            title="Paper wallet balances unavailable"
            description="The API did not return a paper portfolio balance record."
          />
        )}
      </SectionCard>
    </div>
  );
}
