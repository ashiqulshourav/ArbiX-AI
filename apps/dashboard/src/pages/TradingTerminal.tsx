import { OperatorTimestamp, OperatorTimeSettings, useOperatorTime } from "../components/operator-time";
import type { ResearchScannerProgress } from "../../../../packages/shared-types/src/strategy-research";
import { FuturesCapital, FuturesDataIssues } from "./FuturesCapital";
import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  TERMINAL_FUTURES_CHART_SYMBOLS, TERMINAL_INTERVALS, TERMINAL_PAGE_SIZE,
  type TerminalProjection, type TerminalChart, type TerminalInterval, type TerminalPosition, type TerminalSection, type TerminalProduct, type PaperExitCategory,
} from "../../../../packages/shared-types/src/terminal";
import { loadTerminalProjection, paperControlChanged, postSpotPaperControl } from "../api";
import { ErrorState, LoadingState, MetricCard, SectionCard, StatusBadge } from "../components/ui";
import { BinanceMarkets } from "./BinanceMarkets";
import { CandleChart } from "./CandleChart";
import { PaperActivity, PaperEquity, PaperPnl, PaperRisk, PaperWatchlist } from "./PaperEvidence";
import { NewsEvents, ResearchSection, StrategyDecisions, strategyLabel } from "./StrategyResearch";
import { ShadowPositions } from "./ShadowPositions";
import { activityDate, display } from "./terminal-format";
import { useEvidenceTime } from "./useEvidenceTime";
import { OperatorSettings } from "./OperatorSettings";
import { ProductPerformance, PaperFillHistory } from "./ProductWorkspace";
import { TradingDecisionTimeline } from "./TradingDecisionTimeline";
import "./trading-terminal.css";

const markLabel = { fresh: "Fresh", stale: "Stale", unavailable: "Unavailable" } as const;
const productLabel = { spot: "Spot", usdm: "USDⓈ-M Futures" } as const;
const exitLabels: Record<PaperExitCategory, string> = {
  strategy: "Strategy exits", "stop-loss": "Stop-loss", "take-profit": "Take-profit", "operator-recovery": "Operator recovery",
  "session-drain": "Session drain", emergency: "Emergency or risk exits", other: "Other or unknown",
};
const intervalLabels = { "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "1h": "1H",
  "4h": "4H", "1d": "1D", "1w": "1W", "1M": "1M" } satisfies Record<TerminalInterval, string>;

function ScannerActivity({ scanner, stale }: { scanner: ResearchScannerProgress; stale: boolean }) {
  const { pass, cycleStartedAt, lastCycleAt, lastErrorAt, lastAnalysisAt } = scanner;
  return <SectionCard title="Scanner activity" action={<Link to="/strategies">Trading Decision Timeline</Link>}>
    {stale && <p role="status">Scanner data is stale. Showing the last received update.</p>}
    <dl className="terminal-account">
      <div><dt>Current catalogue pass</dt><dd>{pass ? `${pass.screened} of ${pass.eligible} eligible instruments screened` : "Waiting for first screen"}</dd></div>
      {cycleStartedAt !== null && <div><dt>Cycle in progress since</dt><dd><OperatorTimestamp at={cycleStartedAt} /></dd></div>}
      <div><dt>Last completed cycle</dt><dd><OperatorTimestamp at={lastCycleAt} /></dd></div>
      <div><dt>Last strategy analysis</dt><dd><OperatorTimestamp at={lastAnalysisAt} /></dd></div>
      {lastErrorAt !== null && <div><dt>Last failed cycle</dt><dd><OperatorTimestamp at={lastErrorAt} /></dd></div>}
    </dl>
    <h3>This session’s strategy activity</h3>
    <div className="table-scroll"><table className="data-table">
      <thead><tr><th>Strategy</th><th>Evaluations</th><th>Conditional</th><th>Latest recorded decision</th></tr></thead>
      <tbody>{scanner.strategies.map(({ id, evaluated, conditional, latest }) => <tr key={id}>
        <th scope="row">{id === "volatility" ? "Volatility expansion" : strategyLabel(id)}</th><td>{evaluated}</td><td>{conditional}</td>
        <td>{latest ? <>{latest.instrumentId.split(":")[2]} · {latest.instrumentId.startsWith("binance:spot:") ? "Spot" : "Futures"} · {intervalLabels[latest.interval]}
          {" · "}<OperatorTimestamp at={latest.at} /><br />{latest.decision === "abstain" ? "Abstain" : "Conditional"} · {latest.reason}</> : "No evaluation yet"}</td>
      </tr>)}</tbody>
    </table></div>
    <h3>Strategy abstentions</h3>
    {scanner.abstentions.length ? <ul>{scanner.abstentions.map(({ reason, count }) => <li key={reason}>{count} · {reason}</li>)}
      {scanner.otherAbstentions > 0 && <li>{scanner.otherAbstentions} · Other reasons</li>}</ul> : <p>No recorded abstentions.</p>}
    {scanner.unavailableDetails > 0 && <p>Detailed observations unavailable before evaluation · {scanner.unavailableDetails}</p>}
  </SectionCard>;
}

export function useTerminalProjection(enabled: boolean, offset: number | undefined, chartId: string | undefined,
  interval: TerminalInterval = "1m", chartRevision = 0, product?: TerminalProduct) {
  const { timeZone } = useOperatorTime();
  const [state, setState] = useState<{
    projection: TerminalProjection | null; chart?: TerminalChart | null; error?: string;
  }>({ projection: null });

  useEffect(() => {
    if (!enabled) return;
    const session = new AbortController();
    let timer: number | undefined;
    let pendingChart = chartId;
    let lastShadowSample: number | null | undefined;
    let updating = false;
    let immediate = false;
    let cadence = 5_000;
    setState((previous) => ({ projection: previous.projection }));
    const update = async () => {
      if (document.hidden || updating) return;
      updating = true;
      try {
        const signal = AbortSignal.any([session.signal, AbortSignal.timeout(5_000)]);
        const requestedChart = pendingChart;
        const next = await loadTerminalProjection(offset, requestedChart, signal, interval, product, timeZone);
        if (session.signal.aborted) return;
        const active = next.session && ["PREFLIGHT", "RUNNING", "MANAGING_POSITIONS", "DRAINING"].includes(next.session.state) ||
          next.spotControl && next.spotControl.mode !== "stopped" || next.futuresControl && next.futuresControl.mode !== "stopped";
        cadence = active || next.shadowPositions?.length ? 1_000 : 5_000;
        if (next.chart !== undefined) pendingChart = undefined;
        if (chartId?.startsWith("shadow-")) {
          const sample = next.shadowPositions?.find((row) => row.id === chartId)?.markAt;
          if (sample !== undefined && lastShadowSample !== sample && requestedChart !== chartId) pendingChart = chartId;
          lastShadowSample = sample;
        }
        setState((previous) => ({ projection: next, chart: next.chart === undefined ? previous.chart : next.chart }));
      } catch (error) {
        if (session.signal.aborted) return;
        setState((previous) => ({ ...previous, error: error instanceof Error ? error.message : "Terminal data unavailable." }));
      } finally {
        updating = false;
        if (!session.signal.aborted && !document.hidden) timer = window.setTimeout(() => void update(), immediate ? 0 : cadence);
        immediate = false;
      }
    };
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) void update();
    };
    const onControl = () => {
      if (updating) immediate = true;
      else onVisibility();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(paperControlChanged, onControl);
    void update();
    return () => {
      session.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(paperControlChanged, onControl);
    };
  }, [enabled, offset, chartId, interval, chartRevision, product, timeZone]);

  return state;
}

function Portfolio({ projection, stale, product }: { projection: TerminalProjection; stale: boolean; product?: "spot" | "usdm" }) {
  const valuation = stale ? "Stale snapshot" : markLabel[projection.total.freshness];
  return <>
    {!product && <div className="terminal-metrics">
      <MetricCard label="Total portfolio equity · USDT" value={display(projection.total.equity)} note={valuation} icon="wallet" />
      <MetricCard label="Lifetime realized P&L · USDT" value={<PaperPnl value={projection.total.realizedPnl} />} note="Settled records" icon="activity" />
      <MetricCard label="Unrealized P&L · USDT" value={<PaperPnl value={projection.total.unrealizedPnl} />} note={valuation} icon="spark" />
    </div>}
    <div className="terminal-accounts">
      {([["Spot", projection.spot, "spot"], ["USDⓈ-M Futures", projection.futures, "usdm"]] as const)
        .filter(([, , market]) => !product || product === market).map(([title, account, market]) => account ?
        <SectionCard key={title} title={title} action={<StatusBadge tone={account.freshness === "fresh" && !stale ? "teal" : "warning"}>
          {stale ? "Stale" : markLabel[account.freshness]}
        </StatusBadge>}>
          <dl className="terminal-account">
            <div><dt>{market === "usdm" || account.reservedCapital === undefined ? "Wallet balance" : "Available USDT"}</dt><dd>{display(account.balance)} USDT</dd></div>
            {account.reservedCapital !== undefined && <div><dt>Capital in open positions</dt><dd>{display(account.reservedCapital)} USDT</dd></div>}
            <div><dt>Marked equity</dt><dd>{display(account.equity)}</dd></div>
            <div><dt>Realized P&L</dt><dd><PaperPnl value={account.realizedPnl} /></dd></div>
            <div><dt>Unrealized P&L</dt><dd><PaperPnl value={account.unrealizedPnl} /></dd></div>
            <div><dt>Trading fees</dt><dd>{display(account.tradingFees)}</dd></div>
            {title === "USDⓈ-M Futures" && <>
              <div><dt>Funding P&L</dt><dd>{display(account.fundingPnl)}</dd></div>
              <div><dt>Available margin</dt><dd>{display(account.availableMargin)}</dd></div>
            </>}
          </dl>
        </SectionCard> : <SectionCard key={title} title={title} action={<StatusBadge>Inactive</StatusBadge>}>
          <dl className="terminal-account"><div><dt>Balance</dt><dd>Unavailable</dd></div></dl>
        </SectionCard>)}
    </div>
  </>;
}

function HomeActivity({ projection, stale }: { projection: TerminalProjection; stale: boolean }) {
  const daily = projection.daily;
  const open = projection.openSummary;
  return <SectionCard title="Today's paper activity"
    subtitle={daily ? `${activityDate(daily)} · One trade per closed position · Realized net includes partial exits` : "Persisted trading statistics unavailable"}
    action={<Link to="/performance">View performance{stale ? " · Stale snapshot" : ""}</Link>}>
    <dl className="terminal-account">
      <div><dt>Total trades</dt><dd>{daily?.total ?? "Unavailable"}</dd></div>
      <div><dt>Profitable trades</dt><dd>{daily?.profitable ?? "Unavailable"}</dd></div>
      <div><dt>Losing trades</dt><dd>{daily?.losing ?? "Unavailable"}</dd></div>
      <div><dt>Realized net P&L · USDT</dt><dd><PaperPnl value={daily?.realizedNetPnl} /></dd></div>
      <div><dt>Win rate</dt><dd>{daily?.winRate == null ? "Unavailable" : `${daily.winRate}%`}</dd></div>
    </dl>
    <h3 className="terminal-subheading">Active positions</h3>
    <dl className="terminal-account">
      <div><dt>Open positions</dt><dd>{open?.count ?? "Unavailable"}</dd></div>
      <div><dt>Exits pending</dt><dd>{open?.exitPending ?? "Unavailable"}</dd></div>
      <div><dt>Open exposure · USDT</dt><dd>{display(open?.exposure)}
        {open?.exposure != null && (stale || projection.total.freshness === "stale") && " · Stale"}</dd></div>
    </dl>
  </SectionCard>;
}

const ROW_HEIGHT = 44;
const WINDOW_ROWS = 12;
const positionColumns = ["Instrument", "Side", "Entry", "Current / mark", "Quantity", "Exposure", "Est. unrealized", "Stop-loss", "Take-profit"];
const demoColumns = [...positionColumns, "Liquidation", "Freshness"];
const paperColumns = [...positionColumns, "Basis / initial margin", "Settled P&L", "Fees (USDT)", "Strategy", "Status", "Entry time", "Exit time"];

function PositionTable({ rows, total, offset, chartId, select, paper }: {
  rows: readonly TerminalPosition[]; total: number; offset: number; chartId?: string; select: (id: string) => void; paper: boolean;
}) {
  const [scroll, setScroll] = useState(0);
  const start = Math.min(Math.max(0, rows.length - WINDOW_ROWS), Math.max(0, Math.floor(scroll / ROW_HEIGHT) - 2));
  return <div className="terminal-scroll" tabIndex={0} aria-label="Scrollable positions"
    onScroll={(event) => setScroll(event.currentTarget.scrollTop)}>
    <div className={`terminal-table${paper ? " terminal-table--spot" : ""}`} role="table" aria-label="Positions" aria-rowcount={total + 1}>
      <div className="terminal-row terminal-row--heading" role="row" aria-rowindex={1}>
        {(paper ? paperColumns : demoColumns).map((column) => <span key={column} role="columnheader">{column}</span>)}
      </div>
      <div className="terminal-row-space" role="rowgroup" style={{ height: rows.length * ROW_HEIGHT }}>
        {rows.slice(start, start + WINDOW_ROWS).map((position, i) =>
          <div className="terminal-row terminal-row--position" key={position.id} role="row"
            aria-rowindex={offset + start + i + 2}
            style={{ top: (start + i) * ROW_HEIGHT, height: ROW_HEIGHT }}>
            <div role="cell">
              <button type="button" className="terminal-instrument" aria-pressed={chartId === position.id}
                onClick={() => select(position.id)}>
                <strong>{position.symbol}</strong><small>{productLabel[position.product]}</small>
              </button>
            </div>
            <div role="cell"><StatusBadge tone={position.side === "LONG" ? "positive" : "warning"}>{position.side}</StatusBadge></div>
            {[position.entry, position.mark, position.quantity, position.exposure, position.unrealizedPnl,
              position.stopLoss, position.takeProfit].map((value, column) =>
              <div role="cell" key={positionColumns[column + 2]} title={column === 1 ? markLabel[position.freshness] : undefined}>{display(value)}</div>)}
            {position.paper ? <>
              <div role="cell">{display(position.paper.costBasis)}</div>
              <div role="cell"><PaperPnl value={position.paper.realizedPnl} /></div>
              <div role="cell">{display(position.paper.fees)}</div>
              <div role="cell">{position.paper.strategy}</div>
              <div role="cell" title={position.paper.detail ?? undefined}>{position.paper.state}</div>
              <div role="cell"><OperatorTimestamp at={position.paper.enteredAt} /></div>
              <div role="cell"><OperatorTimestamp at={position.paper.exitedAt} /></div>
            </> : <>
              <div role="cell">{position.product === "spot" ? "—" : display(position.liquidationPrice)}</div>
              <div role="cell">{markLabel[position.freshness]}</div>
            </>}
          </div>)}
      </div>
    </div>
  </div>;
}

function PositionDetails({ position, stale }: { position: TerminalPosition; stale: boolean }) {
  const paper = position.paper;
  const details = position.details;
  const guidance = position.researchGuidance;
  const now = useEvidenceTime(guidance ? [guidance] : undefined);
  return <SectionCard title={`${position.symbol} · ${productLabel[position.product]}`}
    action={<StatusBadge tone={position.side === "LONG" ? "positive" : "warning"}>{position.side}</StatusBadge>}>
    <dl className="terminal-account">
      <div><dt>Entry price</dt><dd>{display(position.entry)}</dd></div>
      <div><dt>{position.product === "spot" ? "Current bid" : "Futures mark price"}</dt>
        <dd>{display(position.mark)} · {markLabel[stale && position.mark !== null ? "stale" : position.freshness]}</dd></div>
      {position.product === "usdm" && <div><dt>Executable price</dt><dd>{display(details?.executablePrice)}</dd></div>}
      <div><dt>Quantity</dt><dd>{display(position.quantity)}</dd></div>
      <div><dt>Position size · USDT</dt><dd>{display(position.exposure)}</dd></div>
      <div><dt>Estimated unrealized P&L · USDT</dt><dd><PaperPnl value={position.unrealizedPnl} /></dd></div>
      {paper && <div><dt>Settled P&L · USDT</dt><dd><PaperPnl value={paper.realizedPnl} /></dd></div>}
      <div><dt>Stop-loss</dt><dd>{display(position.stopLoss)}</dd></div>
      <div><dt>Take-profit</dt><dd>{display(position.takeProfit)}</dd></div>
      {paper && paper.state !== "closed" && <div><dt>Protection</dt><dd>{paper.state === "exit pending" ? paper.detail ?? "Guarded exit pending" :
        position.stopLoss && position.takeProfit ? "Paper SL/TP recorded" : "Protection unavailable"}</dd></div>}
      {paper?.state === "open" && <div><dt>Research protection review</dt><dd>{!stale && guidance && guidance.expiresAt > now ? <>
        {guidance.decision}{guidance.stop !== null && <><br />Proposed stop {display(guidance.stop)}</>}
        {guidance.target !== null && <><br />Proposed target {display(guidance.target)}</>}
      </> : "Current evidence unavailable"}</dd></div>}
      <div><dt>Strategy</dt><dd>{paper?.strategy ?? details?.strategy ?? "Unavailable"}</dd></div>
      <div><dt>Entered</dt><dd><OperatorTimestamp at={paper?.enteredAt ?? details?.enteredAt ?? null} /></dd></div>
      {paper && <>
        <div><dt>Status</dt><dd>{paper.state}</dd></div>
        <div><dt>Exited</dt><dd><OperatorTimestamp at={paper.exitedAt} /></dd></div>
      </>}
      {position.product === "usdm" && <>
        <div><dt>Leverage</dt><dd>{details?.leverage ? `${details.leverage}×` : "Unavailable"}</dd></div>
        {details?.leverageTier && <div><dt>Leverage tier</dt><dd>{details.leverageTier}</dd></div>}
        <div><dt>Margin · USDT</dt><dd>{display(details?.margin)}</dd></div>
        <div><dt>Liquidation price</dt><dd>{display(position.liquidationPrice)}</dd></div>
      </>}
    </dl>
  </SectionCard>;
}

export function ProtectionConnectivity({ control, stale }: {
  control?: TerminalProjection["spotControl"]; stale: boolean;
}) {
  if (!control?.protectionConnectivity?.length) return null;
  return <SectionCard title="Open-position connectivity" action={control.latched ? <StatusBadge tone="warning">Financial recovery latch active</StatusBadge> : undefined}>
    {control.protectionConnectivity.map((row) => <dl className="terminal-account" key={row.symbol}>
      <div><dt>{row.symbol}</dt><dd>{stale ? "Status stale" : row.connection === "rest" ? "Public REST" : `WebSocket ${row.connection}`}
        {!stale && row.degraded && " · Degraded"}</dd></div>
      <div><dt>Last fresh observation</dt><dd><OperatorTimestamp at={row.lastFreshAt} /></dd></div>
      <div><dt>Retries</dt><dd>{row.retries}</dd></div>
      <div><dt>Next retry</dt><dd>{stale ? "Unavailable" : <OperatorTimestamp at={row.nextRetryAt} />}</dd></div>
      <div><dt>{row.connection === "rest" ? "Position REST" : "REST fallback"}</dt><dd>{stale ? "Unavailable" : row.fallback}</dd></div>
    </dl>)}
  </SectionCard>;
}

export function SpotEngineControl({ control, stale, product = "spot", shared = false }: {
  control: NonNullable<TerminalProjection["spotControl"]>; stale: boolean; product?: "spot" | "usdm"; shared?: boolean;
}) {
  const productName = product === "spot" ? "Spot" : "Futures";
  const [pending, setPending] = useState(false);
  const [controlError, setControlError] = useState<string>();
  const request = async (action: Parameters<typeof postSpotPaperControl>[0]) => {
    if (action === "recover" && !window.confirm("Close retained paper positions at current executable prices? A loss is possible.")) return;
    setPending(true);
    setControlError(undefined);
    try { await postSpotPaperControl(action, product, action === "recover" ? true : undefined); }
    catch (error) { setControlError(error instanceof Error ? error.message : "Paper control failed."); }
    finally { setPending(false); }
  };
  return <section className="engine-control" aria-label={`${productName} paper control`}>
    <div className="engine-control__summary">
      <div className="engine-control__state">
        <span className="engine-control__label">{productName} paper</span><strong>{control.mode.toUpperCase()}</strong>
        {control.readOnly && <StatusBadge tone="warning">Read-only preview</StatusBadge>}
      </div>
      <div className="engine-control__metrics">
        <span>{control.automation ? "Strategy automation opted in" : "Strategy automation off"}</span>
        <span>{control.openPositions} open</span>{product === "spot" && !shared && <span>Futures inactive</span>}
      </div>
      {control.latched && <div className="engine-control__shutdown">Emergency or restart latch active</div>}
      {(controlError ?? control.issue) && <div className="engine-control__error" role="status">{controlError ?? control.issue}</div>}
    </div>
    {!control.readOnly && <div className="engine-control__actions">
      <button type="button" className="engine-control__button engine-control__button--start"
        disabled={stale || pending || !control.canStart} onClick={() => void request("start")}>Start {productName}</button>
      <button type="button" className="engine-control__button engine-control__button--stop"
        disabled={!shared && !stale && control.mode === "stopped"} onClick={() => void request("stop")}>Stop {shared ? "paper engines" : productName}</button>
      <button type="button" className="engine-control__button engine-control__button--emergency"
        onClick={() => void request("emergency-stop")}>Emergency stop</button>
      {control.canRecover && <button type="button" className="engine-control__button" disabled={stale || pending}
        onClick={() => void request("recover")}>Recover open inventory</button>}
      {control.canReset && <button type="button" className="engine-control__button" disabled={stale || pending}
        onClick={() => void request("reset")}>Reset {productName} latch</button>}
    </div>}
  </section>;
}

export type TerminalOutlet = {
  terminal: ReturnType<typeof useTerminalProjection>;
  offset: number; chartId?: string; movePage: (next: number) => void; selectChart: (id: string) => void;
  interval: TerminalInterval; setInterval: (next: TerminalInterval) => void; refreshChart: () => void;
  light: boolean; toggleTheme: () => void;
};

const sectionTitles: Record<TerminalSection, string> = {
  home: "Home", markets: "Markets", spot: "Spot", futures: "USDⓈ-M Futures", positions: "Positions", strategies: "Strategies",
  news: "News", backtesting: "Backtesting", performance: "Performance", risk: "Risk Management", settings: "Settings",
};

export function TradingTerminal({ section = "home" }: { section?: TerminalSection }) {
  const [catalogueRevision, setCatalogueRevision] = useState(0);
  const { terminal: { projection, chart, error }, offset, chartId, selectChart, movePage, light, toggleTheme,
    interval, setInterval, refreshChart } = useOutletContext<TerminalOutlet>();
  const product = section === "spot" ? "spot" : section === "futures" ? "usdm" : undefined;
  const page = projection?.positions?.product === product ? projection?.positions : undefined;
  const pageReady = page?.offset === offset;
  const isPaper = projection?.source === "spot-paper" || projection?.source === "portfolio-paper";
  const paper = projection?.paperOverview;
  const observation = projection?.futuresControl?.observationSymbol;
  const contracts = observation ? [observation] : paper?.watchlist.filter((item) => item.side === "LONG" || item.side === "SHORT")
    .map((item) => item.instrumentId.split(":")[2]!) ?? [];
  const demo = projection?.source === "fixture";
  const positions = section === "positions";
  const selected = (pageReady ? page?.rows.find((row) => row.id === chartId) : undefined) ??
    (product ? paper?.open.find((row) => row.id === chartId && row.product === product) : undefined);
  const selectedShadow = projection?.shadowPositions?.find((row) => row.id === chartId);
  const pageCount = Math.ceil((page?.total ?? 0) / TERMINAL_PAGE_SIZE);
  const pageNumber = Math.floor(offset / TERMINAL_PAGE_SIZE) + 1;
  const intervalControls = <div className="terminal-intervals" aria-label="Chart interval">
    {TERMINAL_INTERVALS.map((item) => <button key={item} type="button" className="refresh-button"
      aria-pressed={interval === item} onClick={() => setInterval(item)}>{intervalLabels[item]}</button>)}
    <button type="button" className="refresh-button" onClick={refreshChart}>Refresh chart</button>
  </div>;
  return <div className="overview-page">
      <div className="terminal-title">
        <div><p>BINANCE / SPOT + USDⓈ-M</p><h1>{sectionTitles[section]}</h1></div>
        {projection && <span>{projection.session?.experimental ? "Isolated guarded research ledgers" : projection.session?.research ? "Guarded research ledger" : projection.shadowPositions ? "Shadow workspace" :
          demo ? "Demo" : "Paper ledger"} · <OperatorTimestamp at={projection.asOf} style="clock" /></span>}
      </div>
      {projection?.session?.research && <p>{projection.session.research.integrated ? "Spot and Futures · Isolated 20 USDT per product" : "BTC/USDT · Breakout v1 · Isolated 20 USDT simulated capital"} · {projection.session.research.closed} {projection.session.research.integrated ? "guarded Spot closes · Spot net" : "guarded research closes · Net"} <PaperPnl value={projection.session.research.net} /> USDT · Independent review required for approval credit</p>}
      {projection?.shadowPositions && positions && <>
        <ShadowPositions rows={projection.shadowPositions} now={projection.asOf} selected={chartId}
          select={positions ? (id) => { setInterval("1m"); selectChart(id); } : undefined} />
        {positions && selectedShadow && <SectionCard title="Shadow position chart" subtitle="Binance Spot · Recorded 1m candles · Entry, stop-loss and take-profit">
          {chart?.positionId === selectedShadow.id
            ? <CandleChart chart={chart} now={projection.asOf} staleSnapshot={!!error} shadow />
            : <p>{error ? "Shadow chart unavailable." : "Loading recorded chart…"}</p>}
        </SectionCard>}
      </>}
      {demo && <div className="terminal-demo-notice"><StatusBadge tone="warning">DEMO DATA</StatusBadge>
        {projection?.shadowPositions ? " Portfolio equity and fixture positions shown below are separate from shadow research."
          : " Fixture prices, positions, and balances are simulated."}</div>}
      {error && <ErrorState title={projection ? "Terminal snapshot is stale" : "Terminal data unavailable"} message={error} />}
      {!projection && !error && ["home", "spot", "futures", "positions", "performance"].includes(section) && <LoadingState label="Loading terminal data" />}
      {projection && section === "performance" && <>
        <Portfolio projection={projection} stale={!!error} />
        {isPaper && <SectionCard title="Paper exits by reason" subtitle={projection.daily ? `${activityDate(projection.daily)} · Net P&L of positions closed today` : undefined}>
          {projection.daily?.exits?.length ? <dl className="terminal-account">
            {projection.daily.exits.map((row) => <div key={row.category}><dt>{exitLabels[row.category]}</dt>
              <dd>{row.closed} closed · <PaperPnl value={row.net} /> USDT</dd></div>)}
          </dl> : <p>{projection.daily?.exits ? "No paper positions closed today." : "Exit reasons unavailable."}</p>}
        </SectionCard>}
      </>}
      {section === "home" && <>
        {projection && <SectionCard title="Portfolio summary" subtitle={`${demo ? "DEMO DATA" : error ? "Stale paper snapshot" : "Paper ledger"} · USDT`}
          action={<Link to="/performance">View performance</Link>}>
          <dl className="portfolio-summary">
            <div><dt>Total equity</dt><dd>{display(projection.total.equity)}</dd><small>{error ? "Stale" : markLabel[projection.total.freshness]}</small></div>
            <div><dt>Available balance</dt><dd>{display(paper?.risk?.available ?? (isPaper && !projection.futures ? projection.spot?.balance : null))}</dd></div>
            <div><dt>Lifetime realized P&L</dt><dd><PaperPnl value={projection.total.realizedPnl} /></dd></div>
            <div><dt>Current unrealized P&L</dt><dd><PaperPnl value={projection.total.unrealizedPnl} /></dd></div>
          </dl>
          {paper?.capitalContributions?.length ? <dl className="terminal-account">
            {paper.capitalContributions.map((receipt) => <div key={receipt.product}>
              <dt>{receipt.product === "spot" ? "Spot" : "Futures"} simulated capital contribution</dt>
              <dd>+{display(receipt.contribution)} USDT · <OperatorTimestamp at={receipt.at} /> · Outside trading P&L</dd>
            </div>)}
          </dl> : null}
        </SectionCard>}
        {paper?.cohort && <SectionCard title="Paper cohort performance and risk"
          subtitle={error ? "Stale paper snapshot" : "Isolated guarded research · USDT"}>
          {paper.cohort.experimentalRR && <><h3>Experimental Paper Trading &middot; Minimum stressed R:R {paper.cohort.experimentalRR}</h3>
            {paper.cohort.exitSummary && <p>Exit model &middot; {paper.cohort.exitSummary}</p>}
            <p>Breakout &middot; Range boundary (mean-reversion) &middot; Liquidity sweep (smc) &middot; High-volume continuation (momentum) &middot; Top-down SMC / pattern (trend-following)</p></>}
          <p>Cohort {paper.cohort.id} · <OperatorTimestamp at={paper.cohort.createdAt} /></p>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th scope="col">Scope</th><th scope="col">Starting capital</th><th scope="col">Cohort net P&amp;L</th>
                <th scope="col">Loss limit</th><th scope="col">Drawdown</th><th scope="col">Open risk reserve</th><th scope="col">Headroom</th></tr></thead>
              <tbody>{(["spot", "usdm", "combined"] as const).map((scope) => {
                const row = paper.cohort!.scopes[scope];
                return <tr key={scope}><th scope="row">{scope === "spot" ? "Spot" : scope === "usdm" ? "Futures" : "Combined"}</th>
                  <td>{display(row.capital)}</td><td><PaperPnl value={row.pnl} /></td>
                  <td>{display(row.limit)} ({row.limitPercent}%)</td><td>{display(row.drawdown)}</td>
                  <td>{display(row.reserve)}</td><td>{row.lockedAt !== null ? <>Locked <OperatorTimestamp at={row.lockedAt} /></> : display(row.remaining)}</td></tr>;
              })}</tbody>
            </table>
          </div>
          {(["spot", "usdm"] as const).map((product) => {
            const cohort = paper.cohort!;
            const latest = cohort.latestAdmissions?.find((row) => row.product === product);
            return <p key={product}><strong>{product === "spot" ? "Spot" : "Futures"}</strong> · {cohort.blockers[product] ?? "Cohort risk gate clear."}
              {latest && <> Latest recorded admission · {latest.instrument} · {latest.reason} · <OperatorTimestamp at={latest.at} /></>}</p>;
          })}
        </SectionCard>}
        <div className="terminal-home-lead">
          <PaperEquity points={(demo ? projection.demoOverview : paper)?.equity} demo={demo} to="/performance" />
          {projection && <HomeActivity projection={projection} stale={!!error} />}
        </div>
        {projection?.research?.scanner && <ScannerActivity scanner={projection.research.scanner} stale={!!error} />}
        <PaperWatchlist entries={(demo ? projection.demoOverview : paper)?.watchlist} demo={demo} />
        <PaperActivity overview={demo ? projection.demoOverview : paper} demo={demo} />
        <div className="terminal-accounts">
          <SectionCard title="Account balances" action={<Link to="/spot">Spot account</Link>}>
            <dl className="terminal-account">
              <div><dt>Spot wallet · USDT</dt><dd>{display(projection?.spot?.balance)}</dd></div>
              <div><dt><Link to="/futures">Futures wallet · USDT</Link></dt><dd>{display(projection?.futures?.balance)}</dd></div>
            </dl>
          </SectionCard>
          <SectionCard title="Session and risk" action={<Link to="/risk">View risk limits</Link>}>
            <dl className="terminal-account">
              <div><dt>Session</dt><dd>{projection?.session?.state.replaceAll("_", " ") ?? "Read-only · STOPPED"}</dd></div>
              <div><dt>Available loss budget</dt><dd>{display(paper?.risk?.remainingLoss)}</dd></div>
              <div><dt>Live trading</dt><dd>Locked</dd></div>
            </dl>
            {(projection?.session?.issue ?? paper?.risk?.issue) && <p role="status">{projection?.session?.issue ?? paper?.risk?.issue}</p>}
          </SectionCard>
        </div>
        <SectionCard title="Research decisions" action={<Link to="/markets">Market screen</Link>}>
          <StrategyDecisions entries={projection?.research?.signals} />
          {projection?.research?.summaries.map((summary, index) => <p key={`${summary.strategyId}:${index}`}>
            {summary.strategyId} · {summary.source === "fixture" ? "Demo replay" : "Held-out"} · {summary.trades} trades · <PaperPnl value={summary.netPnl} /> USDT
          </p>)}
        </SectionCard>
        <SectionCard title="Current news context" action={<Link to="/news">News sources</Link>}>
          <NewsEvents events={projection?.research?.news} />
        </SectionCard>
        {projection?.shadowPositions && <ShadowPositions rows={projection.shadowPositions} now={projection.asOf} />}
      </>}
      {product && <ProductPerformance product={product} projection={projection} stale={!!error} select={selectChart} />}
      {(section === "home" || section === "spot" || positions) && <ProtectionConnectivity control={projection?.spotControl} stale={!!error} />}
      {(section === "home" || section === "futures" || positions) && <ProtectionConnectivity control={projection?.futuresControl} stale={!!error} />}
      {section === "futures" && <>
        {projection?.futuresControl ? <SectionCard title="Futures paper execution">
          {projection.session ? <p>{projection.futuresControl.mode.toUpperCase()} · {projection.futuresControl.automation ? "Automation opted in" : "Automation off"} · {projection.futuresControl.openPositions} open</p>
            : <SpotEngineControl control={projection.futuresControl} product="usdm" shared={!!projection.spotControl} stale={!!error} />}
          {observation && <p>Observation · {observation}</p>}
          {projection.futuresControl.marketDataRecovering && <p role="status">Public market data degraded. New entries are blocked.</p>}
          {projection.futuresControl.marketDataIssue && <><small>Latest market data issue</small>
            <FuturesDataIssues items={[projection.futuresControl.marketDataIssue]} /></>}
          <FuturesCapital screen={projection.futuresCapital} />
        </SectionCard> : <SectionCard title="Futures execution" action={<StatusBadge>Inactive</StatusBadge>}>
          <p>USDⓈ-M paper execution is inactive in this profile.</p>
        </SectionCard>}
        {projection?.futuresControl && <PaperWatchlist entries={paper?.watchlist} futuresOnly />}
        {isPaper && <SectionCard title="Futures market chart" subtitle="Binance public OHLCV · On request">
          <div className="terminal-intervals" aria-label="Futures instrument">
            {(projection.futuresControl ? contracts : TERMINAL_FUTURES_CHART_SYMBOLS).map((symbol) => <button className="refresh-button" key={symbol} type="button"
              aria-pressed={chartId === `usdm-${symbol}`} onClick={() => selectChart(`usdm-${symbol}`)}>{symbol}</button>)}
          </div>
          {chartId?.startsWith("usdm-") && intervalControls}
          {chartId?.startsWith("usdm-") && chart && chart.positionId === chartId && chart.interval === interval
            ? <CandleChart chart={chart} now={projection.asOf} staleSnapshot={!!error} />
            : <p>{!chartId?.startsWith("usdm-") ? "Select a contract during an active paper session." : chart === null || error ? "Candles unavailable." : "Loading chart…"}</p>}
        </SectionCard>}
      </>}
      {section === "markets" && <><BinanceMarkets catalogueRevision={catalogueRevision} /><PaperWatchlist entries={paper?.watchlist} /></>}
      {section === "strategies" && isPaper && <TradingDecisionTimeline />}
      {(section === "markets" || section === "strategies" || section === "news" || section === "backtesting" || section === "performance") &&
        <ResearchSection key={section} page={section} onCatalogueReload={() => setCatalogueRevision((revision) => revision + 1)} />}
      {section === "risk" && (paper ? <PaperRisk risk={paper.risk} /> : <SectionCard title="Spot paper exposure">
        <dl className="terminal-account">
          <div><dt>Available cash</dt><dd>{projection?.spotControl ? `${display(projection.spot?.balance)} USDT` : "Unavailable"}</dd></div>
          <div><dt>Capital in open positions</dt><dd>{projection?.spotControl ? `${display(projection.spot?.reservedCapital)} USDT` : "Unavailable"}</dd></div>
          <div><dt>Emergency or restart latch</dt><dd>{projection?.spotControl ? projection.spotControl.latched ? "Active" : "Clear" : "See Engine Control"}</dd></div>
        </dl>
      </SectionCard>)}
      {section === "settings" && <><SectionCard title="Appearance" subtitle="Stored on this browser">
        <button type="button" className="refresh-button" onClick={toggleTheme}>{light ? "Switch to dark mode" : "Switch to light mode"}</button>
      </SectionCard><SectionCard title="Date and time" subtitle="Stored on this browser"><OperatorTimeSettings /></SectionCard>
      <SectionCard title="Operating profile">
        <p>{demo ? "Read-only demo" : "Paper trading"} · Live trading locked</p>
        <p>Spot automation {projection?.spotControl?.automation ? "opted in" : "off"} · Futures automation {projection?.futuresControl?.automation ? "opted in" : "off"}</p>
      </SectionCard><OperatorSettings session={projection?.session} stale={!!error} /></>}
      {(positions || product) && projection && page && <>
        <SectionCard title={product ? `${productLabel[product]} positions` : projection?.source === "portfolio-paper" ? "Spot and Futures positions" : isPaper ? "Spot positions"
          : projection?.shadowPositions ? "DEMO fixture positions" : "Open positions"}
          action={<span className="terminal-count">{page.total} {isPaper ? "in paper ledger" : "in fixture"}</span>}>
          {pageReady ? <PositionTable key={offset} rows={page.rows} total={page.total} offset={offset} select={selectChart} chartId={chartId} paper={isPaper} />
            : <div className="terminal-scroll"><LoadingState label="Loading positions page" /></div>}
          <div className="terminal-pagination">
            <span>{pageReady && (page.rows.length ? `${offset + 1}–${offset + page.rows.length} of ${page.total}` : "No positions on this page")}</span>
            {pageCount > 1 && <form className="terminal-page-jump" key={offset} onSubmit={(event) => {
              event.preventDefault();
              const next = Number(new FormData(event.currentTarget).get("page"));
              if (pageReady && Number.isSafeInteger(next) && next >= 1 && next <= pageCount && next !== pageNumber) {
                movePage((next - 1) * TERMINAL_PAGE_SIZE);
              }
            }}>
              <label>Page <input type="number" name="page" min={1} max={pageCount} defaultValue={pageNumber} disabled={!pageReady} required /></label>
              <span>of {pageCount}</span>
              <button type="submit" className="refresh-button" disabled={!pageReady}>Go</button>
            </form>}
            <button type="button" className="refresh-button" disabled={!pageReady || !offset}
              onClick={() => movePage(Math.max(0, offset - TERMINAL_PAGE_SIZE))}>Previous</button>
            <button type="button" className="refresh-button" disabled={!pageReady || page.nextOffset === null}
              onClick={() => page.nextOffset !== null && movePage(page.nextOffset)}>Next</button>
          </div>
        </SectionCard>
        {selected && <PositionDetails position={selected} stale={!!error} />}
        <SectionCard title="Instrument chart" subtitle={demo ? "DEMO DATA · Simulated OHLCV" : "Binance public OHLCV · On request"}>
          {selected && intervalControls}
          {selected && chart && chart.positionId === selected.id && chart.interval === interval
            ? <CandleChart chart={chart} position={selected} now={projection.asOf} staleSnapshot={!!error} />
            : <p className="terminal-chart-hint">{!selected ? "Select a position to view its chart."
              : chart === null || error ? "Chart unavailable." : "Loading chart…"}</p>}
        </SectionCard>
      </>}
      {product && !demo && (product === "spot" ? projection?.spot : projection?.futures) && <PaperFillHistory key={product} product={product} />}
  </div>;
}
