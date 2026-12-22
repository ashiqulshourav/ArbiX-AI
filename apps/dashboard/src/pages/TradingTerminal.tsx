import { useEffect, useState } from "react";
import { Link, NavLink, useMatch } from "react-router-dom";
import {
  TERMINAL_PAGE_SIZE, type TerminalProjection, type TerminalChart, type TerminalPosition,
} from "../../../../packages/shared-types/src/terminal";
import { loadTerminalProjection, postSpotPaperControl } from "../api";
import { ErrorState, LoadingState, MetricCard, SectionCard, StatusBadge } from "../components/ui";
import "./trading-terminal.css";

const formatter = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
const display = (value: string | null | undefined) => value == null ? "Unavailable" : formatter.format(Number(value));
const markLabel = { fresh: "Fresh", stale: "Stale", unavailable: "Unavailable" } as const;
const productLabel = { spot: "Spot", usdm: "USDⓈ-M Futures" } as const;
const overlayLabels = { entry: "Entry", exit: "Exit", sl: "Stop-loss", tp: "Take-profit" } as const;

function useTerminalProjection(offset: number | undefined, chartId: string | undefined) {
  const [state, setState] = useState<{
    projection: TerminalProjection | null; chart?: TerminalChart | null; error?: string;
  }>({ projection: null });

  useEffect(() => {
    const session = new AbortController();
    let timer: number | undefined;
    let pendingChart = chartId;
    let updating = false;
    setState((previous) => ({ projection: previous.projection }));
    const update = async () => {
      if (document.hidden || updating) return;
      updating = true;
      try {
        const signal = AbortSignal.any([session.signal, AbortSignal.timeout(5_000)]);
        const next = await loadTerminalProjection(offset, pendingChart, signal);
        if (session.signal.aborted) return;
        if (next.chart !== undefined) pendingChart = undefined;
        setState((previous) => ({ projection: next, chart: next.chart === undefined ? previous.chart : next.chart }));
      } catch (error) {
        if (session.signal.aborted) return;
        setState((previous) => ({ ...previous, error: error instanceof Error ? error.message : "Terminal data unavailable." }));
      } finally {
        updating = false;
        if (!session.signal.aborted && !document.hidden) timer = window.setTimeout(() => void update(), 1_000);
      }
    };
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) void update();
    };
    document.addEventListener("visibilitychange", onVisibility);
    void update();
    return () => {
      session.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [offset, chartId]);

  return state;
}

function Portfolio({ projection, stale }: { projection: TerminalProjection; stale: boolean }) {
  const valuation = stale ? "Stale snapshot" : markLabel[projection.total.freshness];
  return <>
    <div className="terminal-metrics">
      <MetricCard label="Total portfolio · USDT" value={display(projection.total.equity)} note={valuation} icon="wallet" />
      <MetricCard label="Realized P&L · USDT" value={display(projection.total.realizedPnl)} note="Closed positions" icon="activity" tone="green" />
      <MetricCard label="Unrealized P&L · USDT" value={display(projection.total.unrealizedPnl)} note={valuation} icon="spark" tone="amber" />
    </div>
    <div className="terminal-accounts">
      {([["Spot", projection.spot], ["USDⓈ-M Futures", projection.futures]] as const).map(([title, account]) => account ?
        <SectionCard key={title} title={title} action={<StatusBadge tone={account.freshness === "fresh" && !stale ? "teal" : "warning"}>
          {stale ? "Stale" : markLabel[account.freshness]}
        </StatusBadge>}>
          <dl className="terminal-account">
            <div><dt>{account.reservedCapital === undefined ? "Balance" : "Available USDT"}</dt><dd>{display(account.balance)} USDT</dd></div>
            {account.reservedCapital !== undefined && <div><dt>Capital in open positions</dt><dd>{display(account.reservedCapital)} USDT</dd></div>}
            <div><dt>Marked equity</dt><dd>{display(account.equity)}</dd></div>
            <div><dt>Realized P&L</dt><dd>{display(account.realizedPnl)}</dd></div>
            <div><dt>Unrealized P&L</dt><dd>{display(account.unrealizedPnl)}</dd></div>
            <div><dt>Trading fees</dt><dd>{display(account.tradingFees)}</dd></div>
            {title === "USDⓈ-M Futures" && <>
              <div><dt>Funding P&L</dt><dd>{display(account.fundingPnl)}</dd></div>
              <div><dt>Available margin</dt><dd>{display(account.availableMargin)}</dd></div>
            </>}
          </dl>
        </SectionCard> : <SectionCard key={title} title={title} action={<StatusBadge>Inactive</StatusBadge>}>
          <p>Futures paper execution is unavailable in this phase.</p>
        </SectionCard>)}
    </div>
  </>;
}

const ROW_HEIGHT = 44;
const WINDOW_ROWS = 12;
const positionColumns = ["Instrument", "Side", "Entry", "Mark", "Quantity", "Exposure", "Unrealized", "Stop-loss", "Take-profit", "Liquidation", "Freshness"];
const paperColumns = ["Instrument", "Entry", "Mark", "Quantity", "Cost basis", "Est. unrealized", "Settled P&L", "Fees (USDT)", "Stop-loss",
  "Take-profit", "Strategy", "Status", "Entry time (UTC)", "Exit time (UTC)"];
const formatTime = (value: number | null) => value === null ? "—" : new Date(value).toISOString().slice(0, 19).replace("T", " ");

function PositionTable({ rows, total, offset, chartId, select, paper }: {
  rows: readonly TerminalPosition[]; total: number; offset: number; chartId?: string; select: (id: string) => void; paper: boolean;
}) {
  const [scroll, setScroll] = useState(0);
  const start = Math.min(Math.max(0, rows.length - WINDOW_ROWS), Math.max(0, Math.floor(scroll / ROW_HEIGHT) - 2));
  return <div className="terminal-scroll" tabIndex={0} aria-label="Scrollable positions"
    onScroll={(event) => setScroll(event.currentTarget.scrollTop)}>
    <div className={`terminal-table${paper ? " terminal-table--spot" : ""}`} role="table" aria-label="Positions" aria-rowcount={total + 1}>
      <div className="terminal-row terminal-row--heading" role="row" aria-rowindex={1}>
        {(paper ? paperColumns : positionColumns).map((column) => <span key={column} role="columnheader">{column}</span>)}
      </div>
      <div className="terminal-row-space" role="rowgroup" style={{ height: rows.length * ROW_HEIGHT }}>
        {rows.slice(start, start + WINDOW_ROWS).map((position, i) =>
          <div className="terminal-row terminal-row--position" key={position.id} role="row"
            aria-rowindex={offset + start + i + 2}
            style={{ top: (start + i) * ROW_HEIGHT, height: ROW_HEIGHT }}>
            {position.paper ? <>
              <div role="cell"><strong>{position.symbol}</strong><small> · {markLabel[position.freshness]}</small></div>
              {[position.entry, position.mark, position.quantity, position.paper.costBasis, position.unrealizedPnl,
                position.paper.realizedPnl, position.paper.fees, position.stopLoss, position.takeProfit].map((value, column) =>
                <div role="cell" key={paperColumns[column + 1]}>{display(value)}</div>)}
              <div role="cell">{position.paper.strategy}</div>
              <div role="cell" title={position.paper.detail ?? undefined}>{position.paper.state}</div>
              <div role="cell">{formatTime(position.paper.enteredAt)}</div>
              <div role="cell">{formatTime(position.paper.exitedAt)}</div>
            </> : <><div role="cell">
              <button type="button" className="terminal-instrument" aria-pressed={chartId === position.id}
                onClick={() => select(position.id)}>
                <strong>{position.symbol}</strong><small>{productLabel[position.product]}</small>
              </button>
            </div>
            <div role="cell"><StatusBadge tone={position.side === "LONG" ? "positive" : "warning"}>{position.side}</StatusBadge></div>
            {[position.entry, position.mark, position.quantity, position.exposure, position.unrealizedPnl,
              position.stopLoss, position.takeProfit, position.liquidationPrice].map((value, column) =>
              <div role="cell" key={positionColumns[column + 2]}>{column === 7 && position.product === "spot" ? "—" : display(value)}</div>)}
            <div role="cell">{markLabel[position.freshness]}</div></>}
          </div>)}
      </div>
    </div>
  </div>;
}

function CandleChart({ chart }: { chart: TerminalChart }) {
  const bars = chart.candles;
  const values = [...bars.flatMap((bar) => [Number(bar.low), Number(bar.high)]), ...chart.overlays.map((line) => Number(line.price))];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const start = bars[0]?.time ?? 0;
  const end = bars.at(-1)?.time ?? 0;
  const y = (price: string) => 6 + 88 * (max - Number(price)) / (max - min || 1);
  const x = (time: number) => 3 + 92 * (time - start) / (end - start || 1);
  if (!bars.length) return <p>Candles unavailable.</p>;

  return <div className="terminal-chart">
    <div className="terminal-plot" role="img" aria-label={`Fixture candlestick chart for ${chart.instrumentId}`}>
      {bars.map((bar) => <div className={`terminal-candle ${Number(bar.close) >= Number(bar.open) ? "terminal-candle--up" : "terminal-candle--down"}`}
        key={bar.time} style={{ left: `${x(bar.time)}%`, top: `${y(bar.high)}%`, height: `${y(bar.low) - y(bar.high)}%` }}>
        <span style={{ top: `${(Math.min(y(bar.open), y(bar.close)) - y(bar.high)) / (y(bar.low) - y(bar.high) || 1) * 100}%`,
          height: `${Math.abs(y(bar.close) - y(bar.open)) / (y(bar.low) - y(bar.high) || 1) * 100}%` }} />
      </div>)}
      {chart.overlays.map((event) => <div key={event.kind}
        className={`terminal-overlay terminal-overlay--${event.kind}`}
        style={{ top: `${y(event.price)}%`, left: `${event.kind === "entry" || event.kind === "exit" ? x(event.time) : 0}%` }}>
        <span>{overlayLabels[event.kind]}</span>
      </div>)}
    </div>
    <div className="terminal-time-axis"><span>{new Date(start).toISOString().slice(11, 16)} UTC</span><span>{new Date(end).toISOString().slice(11, 16)} UTC</span></div>
    <div className="terminal-chart-key">{chart.overlays.map((overlay) =>
      <span key={overlay.kind}><strong>{overlayLabels[overlay.kind]}</strong> {display(overlay.price)}</span>)}</div>
  </div>;
}

export function TradingTerminal() {
  const positions = useMatch("/terminal/positions") !== null;
  const [offset, setOffset] = useState(0);
  const [chartId, setChartId] = useState<string>();
  const { projection, chart, error } = useTerminalProjection(positions ? offset : undefined, positions ? chartId : undefined);
  const page = projection?.positions;
  const pageReady = page?.offset === offset;
  const isPaper = projection?.source === "spot-paper";
  const [light, setLight] = useState(() => localStorage.getItem("arbix-terminal-theme") === "light");
  const [pending, setPending] = useState(false);
  const [controlError, setControlError] = useState<string>();
  const control = projection?.spotControl;
  const request = async (action: Parameters<typeof postSpotPaperControl>[0]) => {
    if (action === "recover" && !window.confirm("Start Binance public data for guarded exits of retained paper inventory?")) return;
    setPending(true);
    setControlError(undefined);
    try { await postSpotPaperControl(action); }
    catch (error) { setControlError(error instanceof Error ? error.message : "Spot paper control failed."); }
    finally { setPending(false); }
  };
  const movePage = (next: number) => {
    setOffset(next);
    setChartId(undefined);
  };
  return <div className={`terminal-shell${light ? " terminal-shell--light" : ""}`}>
    <header className="terminal-header">
      <Link to="/" className="terminal-brand">ArbiX<span>AI</span></Link>
      <nav aria-label="Trading terminal">
        <NavLink to="/terminal" end>Portfolio</NavLink>
        <NavLink to="/terminal/positions">Positions</NavLink>
        <Link to="/">Legacy dashboard</Link>
      </nav>
      <button type="button" className="refresh-button" onClick={() => {
        localStorage.setItem("arbix-terminal-theme", light ? "dark" : "light");
        setLight(!light);
      }}>{light ? "Dark mode" : "Light mode"}</button>
      <StatusBadge tone="warning">{isPaper ? "SPOT PAPER" : projection ? "DEMO DATA" : "TERMINAL"}</StatusBadge>
    </header>
    <main className="main-content overview-page">
      <div className="terminal-title">
        <div><p>BINANCE / SPOT + USDⓈ-M</p><h1>{positions ? "Positions" : "Trading terminal"}</h1></div>
        <span>{projection ? `${isPaper ? "Ledger" : "Fixture"} snapshot ${new Date(projection.asOf).toISOString().slice(11, 19)} UTC` : "Waiting for status"}</span>
      </div>
      {control && <SectionCard title="Spot paper control" action={<StatusBadge>{control.readOnly ? "Read-only preview" : control.mode.toUpperCase()}</StatusBadge>}>
        <p>{control.automation ? "Strategy automation opted in" : "Strategy automation off"} · {control.openPositions} open · Futures inactive</p>
        {control.latched && <p>Emergency or restart latch active.</p>}
        {(controlError ?? control.issue) && <p role="status">{controlError ?? control.issue}</p>}
        {!control.readOnly && <div className="terminal-actions">
          <button type="button" className="refresh-button" disabled={pending || !control.canStart} onClick={() => void request("start")}>Start Spot</button>
          <button type="button" className="refresh-button" disabled={control.mode === "stopped"} onClick={() => void request("stop")}>Stop Spot</button>
          <button type="button" className="refresh-button" onClick={() => void request("emergency-stop")}>Emergency stop</button>
          {control.canRecover && <button type="button" className="refresh-button" disabled={pending} onClick={() => void request("recover")}>Recover open inventory</button>}
          {control.canReset && <button type="button" className="refresh-button" disabled={pending} onClick={() => void request("reset")}>Reset Spot latch</button>}
        </div>}
      </SectionCard>}
      {error && <ErrorState title={projection ? "Terminal snapshot is stale" : "Terminal data unavailable"} message={error} />}
      {!projection && !error && <LoadingState label="Loading fixture data" />}
      {projection && !positions && <Portfolio projection={projection} stale={!!error} />}
      {positions && page && <>
        <SectionCard title={isPaper ? "Spot positions" : "Open positions"} action={<span className="terminal-count">{page.total} {isPaper ? "in paper ledger" : "in fixture"}</span>}>
          {pageReady ? <PositionTable key={offset} rows={page.rows} total={page.total} offset={offset} select={setChartId} chartId={chartId} paper={isPaper} />
            : <div className="terminal-scroll"><LoadingState label="Loading positions page" /></div>}
          <div className="terminal-pagination">
            <span>{pageReady && (page.rows.length ? `${offset + 1}–${offset + page.rows.length} of ${page.total}` : "No positions on this page")}</span>
            <button type="button" className="refresh-button" disabled={!pageReady || !offset}
              onClick={() => movePage(Math.max(0, offset - TERMINAL_PAGE_SIZE))}>Previous</button>
            <button type="button" className="refresh-button" disabled={!pageReady || page.nextOffset === null}
              onClick={() => page.nextOffset !== null && movePage(page.nextOffset)}>Next</button>
          </div>
        </SectionCard>
        {!isPaper && <SectionCard title={chart ? chart.instrumentId.split(":").slice(1).join(" · ").toUpperCase() : "Instrument chart"}
          subtitle="Fixture candlesticks · 1 minute">
          {chart && chart.positionId === chartId ? <CandleChart chart={chart} />
            : <p className="terminal-chart-hint">{chart === null ? "Chart unavailable." : chartId ? "Loading chart…" : "Select a position to view its chart."}</p>}
        </SectionCard>}
      </>}
    </main>
  </div>;
}
