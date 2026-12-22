import type { PaperMonitorPayload } from "../api";
import { useDashboardContext } from "../components/shell";
import { EmptyState, ErrorState, LoadingState, MetricCard, PageHeader, SectionCard, StatusBadge } from "../components/ui";
import { Icon } from "../components/icons";

const exchangeLabel = { binance: "Binance", bybit: "Bybit", okx: "OKX" };
const venueList = new Intl.ListFormat("en");
const automationLabel = {
  disabled: "Disabled", idle: "Enabled for this launch", watching: "Watching books", rechecking: "Awaiting recheck", paused: "Paused",
};
const storageLabel = { blocked: "Blocked", unavailable: "Unavailable", "file-backed": "File-backed", "in-memory": "In memory" };
const fundingLabel = { funded: "Funded", unfunded: "Unfunded", unknown: "Unknown" };
const quoteLabel = { fresh: "Fresh quote", stale: "Stale quote", unavailable: "Unavailable" };
const bpsFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });
const feePercent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 10 });

function display(value: string | number | null | undefined, unit = ""): string {
  return value === null || value === undefined ? "Unavailable" : `${value}${unit ? ` ${unit}` : ""}`;
}

type Economics = NonNullable<PaperMonitorPayload["marketEconomics"]>;
type EconomicsQuote = Economics["bestFundedQuote"];
const routeKey = ({ symbol, buyExchange, sellExchange }: Economics["directions"][number]) => `${symbol}:${buyExchange}:${sellExchange}`;

function MarketEconomics({ economics, baseAsset }: { economics: Economics | null; baseAsset: string }) {
  if (!economics) return <SectionCard title="Market Economics"><p>Quote economics unavailable.</p></SectionCard>;

  const best = economics.bestFundedQuote;
  const route = ({ buyExchange, sellExchange }: NonNullable<EconomicsQuote> | Economics["directions"][number]) =>
    `${exchangeLabel[buyExchange]} buy → ${exchangeLabel[sellExchange]} sell`;
  const time = (timestamp: number | null) => timestamp === null ? "Unavailable" : new Date(timestamp).toISOString();
  const bps = (value: string | null | undefined) => display(value == null ? null : bpsFormat.format(Number(value)), "bps");
  const usdt = (value: string | undefined) => display(value, "USDT");
  const metrics: Array<[string, (quote: EconomicsQuote) => string]> = [
    ["Best ask", (quote) => usdt(quote?.bestAsk)],
    ["Best bid", (quote) => usdt(quote?.bestBid)],
    ["Top-of-book spread", (quote) => bps(quote?.topOfBookSpreadBps)],
    ["Priced quantity", (quote) => display(quote?.quantity, baseAsset)],
    ["Depth-weighted buy cost", (quote) => usdt(quote?.buyCost)],
    ["Depth-weighted sell proceeds", (quote) => usdt(quote?.sellRevenue)],
    ["Estimated gross profit", (quote) => usdt(quote?.grossProfit)],
    ["Estimated buy fee", (quote) => usdt(quote?.buyFee)],
    ["Estimated sell fee", (quote) => usdt(quote?.sellFee)],
    ["Estimated net P&L", (quote) => usdt(quote?.netProfit)],
    ["Fee-only break-even spread", (quote) => bps(quote?.feeBreakEvenSpreadBps)],
    ["Minimum-net shortfall", (quote) => usdt(quote?.minimumNetShortfall)],
    ["Funding at evaluation", (quote) => fundingLabel[quote?.funding ?? "unknown"]],
  ];
  if (best?.netBuyBase || economics.directions.some(({ quote }) => quote?.netBuyBase !== undefined)) {
    metrics.push(["Net received base", (quote) => display(quote?.netBuyBase, baseAsset)],
      ["Buy quote debit", (quote) => usdt(quote?.buyQuoteDebit)],
      ["Sell base debit", (quote) => display(quote?.sellBaseDebit, baseAsset)],
      ["Net sell proceeds", (quote) => usdt(quote?.netSellQuote)]);
  }

  return <SectionCard title="Market Economics"
    subtitle={`Estimated quotes at the evaluated size. Positive shortfall is below the ${economics.minimumNetProfit} USDT minimum net.`}>
    <div className="scanner-table-scroll"><table className="data-table">
      <thead><tr><th scope="col">Metric</th>
        {economics.directions.map((direction) => <th scope="col" key={routeKey(direction)}>
          {route(direction)}<br /><small>{quoteLabel[direction.freshness]}</small>
        </th>)}
        <th scope="col">Best funded this session{best && <><br /><small>{route(best)}</small></>}</th>
      </tr></thead>
      <tbody>
        <tr><th scope="row">Last evaluation (UTC)</th>
          {economics.directions.map((direction) => <td key={routeKey(direction)}>{time(direction.lastEvaluatedAt)}</td>)}
          <td>{time(best?.evaluatedAt ?? null)}</td>
        </tr>
        {metrics.map(([label, value]) => <tr key={label}><th scope="row">{label}</th>
          {economics.directions.map((direction) => <td key={routeKey(direction)}>{value(direction.quote)}</td>)}
          <td>{value(best)}</td>
        </tr>)}
      </tbody>
    </table></div>
  </SectionCard>;
}

function Observation({ view }: { view: PaperMonitorPayload }) {
  const observation = view.automationObservation ?? view.diagnosticObservation;
  if (!observation) return <p>No scanner observation recorded.</p>;
  const source = view.automationObservation ? `Automation ${view.automationObservation.stage}` : "Diagnostic scan";
  const reasons = Object.entries(observation.diagnostics).filter(([, count]) => count > 0);
  return (
    <div className="paper-monitor-reasons">
      <p>{source} {observation.symbol ?? ""} · {new Date(observation.observedAt).toLocaleTimeString()} · {observation.positiveCandidates} positive</p>
      <p>{observation.evaluatedDirections} evaluated · {observation.rejectedDirections} rejected · {observation.skippedMarkets} markets skipped</p>
      {reasons.length > 0 ? (
        <ul>{reasons.map(([reason, count]) => <li key={reason}>{reason.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)} ({count})</li>)}</ul>
      ) : <p>No rejection categories reported for this observation.</p>}
    </div>
  );
}

type Execution = PaperMonitorPayload["executions"][number];

function Leg({ execution, side }: { execution: Execution; side: "buyLeg" | "sellLeg" }) {
  const leg = execution[side];
  return (
    <div className="paper-monitor-lines">
      <strong>{exchangeLabel[leg.exchange]} · {leg.status}</strong>
      <span>Filled {leg.filledAmount} {execution.baseAsset} · {leg.filledQuoteAmount} {execution.quoteAsset}</span>
      <span>Fee {leg.feeAsset ? `${leg.feeAmount} ${leg.feeAsset} (${leg.feeQuoteValue} ${execution.quoteAsset})` : "unavailable"}</span>
      <span>Residual {leg.residualBaseExposure} {execution.baseAsset}</span>
      {leg.reason && <span>{leg.reason}</span>}
    </div>
  );
}

export function PaperExecutionMonitor() {
  const { snapshot, refreshing, refresh } = useDashboardContext();
  const status = snapshot?.status.data;
  const view = status?.paperMonitor;
  const automation = status?.paperAutomation;
  const trial = view?.trial;
  const symbol = trial?.symbol ?? "BTC/USDT";
  const baseAsset = symbol.split("/")[0];
  const candidate = view?.candidate;
  const report = view?.lastReport;
  const settled = report?.settledPaper;
  return (
    <div className="overview-page paper-monitor-page">
      <PageHeader eyebrow="PAPER MODE" title="Paper Execution Monitor"
        description={view ? `Read-only snapshot from ${new Date(view.sampledAt).toLocaleTimeString()}.` : "Read-only execution and feed telemetry."}
        action={<button type="button" className="refresh-button" onClick={refresh} disabled={refreshing}>
          <Icon name="refresh" size={15} /> Refresh telemetry
        </button>} />
      {!snapshot ? <LoadingState label="Loading paper execution telemetry" /> : !view ? (
        <ErrorState title="Paper execution telemetry unavailable"
          message={snapshot.status.error ?? "The API did not provide a monitor snapshot."} />
      ) : <>
        {trial && <SectionCard title="PAPER-03 trial"
          action={<StatusBadge>{trial.timedOut ? "Time limit reached" : trial.endsAt === null ? "Idle" : "Window open"}</StatusBadge>}>
          <p>{symbol} · {trial.windowSeconds} s from Start · up to {trial.submissionLimit} guarded submission</p>
          <p>Venue scope · {venueList.format(trial.venues.map((venue) => exchangeLabel[venue]))}</p>
          {trial.fundingProfile === "bidirectional" && <p>Bidirectional funding</p>}
          {trial.fundedDirection && <p>Funded direction at setup · Buy on {exchangeLabel[trial.fundedDirection.buyExchange]} · Sell on {exchangeLabel[trial.fundedDirection.sellExchange]}</p>}
          <p>Allocations · {trial.venues.map((venue) => `${exchangeLabel[venue]} ${display(view.capital?.exchangeAllocations[venue], "USDT")}`).join(" · ")}</p>
          <p>Reference {trial.referenceMark} USDT/{baseAsset} · {trial.quantities.length
            ? `Sizes ${trial.quantities.join(", ")} ${baseAsset}`
            : `Size ${trial.quantity === null ? "set from venue rules at Start" : `${trial.quantity} ${baseAsset}`}`}
            {trial.endsAt !== null && ` · Stop deadline ${new Date(trial.endsAt).toLocaleTimeString()}`}</p>
        </SectionCard>}
        <section className="metric-grid metric-grid--four" aria-label="Paper execution status">
          <MetricCard label="Engine" value={display(status.masterState)} icon="system"
            note={status.startupHydrationError ? "Execution ledger unavailable"
              : `${display(status.activeExecutionCount)} active · ${display(status.unresolvedExecutionCount)} unresolved`} />
          <MetricCard label="Paper automation" value={automation ? automationLabel[automation.state] : "Unavailable"}
            icon="activity" note={automation ? `${automation.submissions} submitted to guarded executor` : "Automation status unavailable"} />
          <MetricCard label="Estimated net (USDT)" icon="spark"
            value={display(candidate?.recheckedNetProfit ?? candidate?.estimatedNetProfit ?? view.diagnosticEstimate)}
            note={candidate ? (candidate.recheckedNetProfit === null ? "Candidate at detection" : "Candidate at delayed recheck") : "Diagnostic session estimates"} />
          <MetricCard label="Settled paper P&L (USDT)" value={display(settled?.netProfit)} icon="wallet"
            note={settled && report?.endedAt ? `${settled.cycles} cycles · report at ${new Date(report.endedAt).toLocaleString()}${report.stopConfirmed === false ? " · stop unconfirmed" : ""}`
              : report?.settlementError ?? "Available from a finalized paper session"} />
        </section>

        <SectionCard title={`${symbol} feed`}>
          <div className="scanner-table-scroll"><table className="data-table">
            <thead><tr><th>Venue</th><th>Connection</th><th>Freshness</th><th>Book age</th><th>Last update</th></tr></thead>
            <tbody>{view.books.map((book) => <tr key={book.exchange}>
              <th scope="row">{exchangeLabel[book.exchange]}</th><td>{display(book.connection)}</td>
              <td><StatusBadge tone={book.freshness === "fresh" ? "positive" : "neutral"}>{book.freshness}</StatusBadge></td>
              <td>{display(book.ageMs, "ms")}</td><td>{book.updatedAt === null ? "Unavailable" : new Date(book.updatedAt).toLocaleTimeString()}</td>
            </tr>)}</tbody>
          </table></div>
        </SectionCard>

        <SectionCard title={`${symbol} spot fees`} subtitle="Paper execution uses taker rates.">
          {view.spotFees ? <div className="scanner-table-scroll"><table className="data-table" aria-label={`${symbol} spot fees`}>
            <thead><tr><th>Venue</th><th>Buy maker / taker</th><th>Sell maker / taker</th><th>Evidence</th></tr></thead>
            <tbody>{view.spotFees.map(({ venue, configuration }) => {
              const rate = (value: string) => feePercent.format(Number(value));
              return <tr key={venue}>
                <th scope="row">{exchangeLabel[venue]}</th>
                {configuration ? <>
                  <td>{rate(configuration.buy.maker)} / {rate(configuration.buy.taker)} · {configuration.buy.asset === "base" ? baseAsset : "USDT"}</td>
                  <td>{rate(configuration.sell.maker)} / {rate(configuration.sell.taker)} · {configuration.sell.asset === "base" ? baseAsset : "USDT"}</td>
                  <td>{configuration.status === "account-verified" ? "Account verified (operator attested)" : "Estimated"}
                    <div>{configuration.source} · {configuration.version}</div>
                    {configuration.observedAt && <div>{configuration.observedAt}</div>}</td>
                </> : <td colSpan={3}>Unavailable · Fee configuration missing</td>}
              </tr>;
            })}</tbody>
          </table></div> : <p>Fee configuration unavailable.</p>}
        </SectionCard>

        <MarketEconomics economics={view.marketEconomics} baseAsset={baseAsset} />

        <SectionCard title="Candidate and recheck" subtitle="Positive delayed slippage means the gross estimate worsened at recheck."
          action={automation && <StatusBadge>{automationLabel[automation.state]}</StatusBadge>}>
          {candidate ? <div className="paper-monitor-lines">
            <strong>{candidate.symbol} · {exchangeLabel[candidate.buyExchange]} → {exchangeLabel[candidate.sellExchange]} · {candidate.quantity} base</strong>
            <span>Detected {new Date(candidate.detectedAt).toLocaleTimeString()} · estimated fees {candidate.estimatedFees} USDT</span>
            <span>Delayed recheck {candidate.recheckedAt === null ? "not recorded" : new Date(candidate.recheckedAt).toLocaleTimeString()}
              {candidate.recheckedFees !== null && ` · estimated fees ${candidate.recheckedFees} USDT`}</span>
            <span>Estimated delayed slippage {display(candidate.delayedSlippage, "USDT")}</span>
          </div> : <p>No automated candidate recorded.</p>}
          {automation?.lastOutcome && <p>{automation.lastOutcome}</p>}
          <Observation view={view} />
        </SectionCard>

        <SectionCard title="Paper executions" subtitle="Up to six cycles, with unresolved and active work shown first.">
          {view.executions.length === 0 ? <EmptyState title={status.startupHydrationError ? "Execution ledger unavailable" : "No cycles reported"}
            description={status.startupHydrationError ?? "Paper cycle leg outcomes appear here."} /> : (
            <div className="scanner-table-scroll"><table className="data-table paper-monitor-executions">
              <thead><tr><th>Cycle</th><th>Lifecycle</th><th>Buy leg</th><th>Sell leg</th></tr></thead>
              <tbody>{view.executions.map((execution) => <tr key={execution.cycleId}>
                <th scope="row"><div className="paper-monitor-lines"><strong>{execution.symbol}</strong>
                  <span>{execution.expectedQuantity} {execution.baseAsset}</span><small>{execution.cycleId}</small></div></th>
                <td><div className="paper-monitor-lines">
                  <StatusBadge tone={execution.status === "unresolved" ? "negative" : "neutral"}>{execution.status}</StatusBadge>
                  {execution.resolution && <span>{execution.resolution}</span>}
                  {execution.reason && <span>{execution.reason}</span>}
                </div></td>
                <td><Leg execution={execution} side="buyLeg" /></td><td><Leg execution={execution} side="sellLeg" /></td>
              </tr>)}</tbody>
            </table></div>
          )}
        </SectionCard>

        <SectionCard title="Capital reservations" subtitle="Up to six active holds, shown per venue. Global exposure includes both venues.">
          {view.capital ? <>
            <p>Global exposure {view.capital.exposure} / {view.capital.limit} USD</p>
            {view.capital.reservations.length === 0 ? <p>No active holds reported.</p> : (
              <div className="scanner-table-scroll"><table className="data-table">
                <thead><tr><th>Cycle</th><th>Venue pair</th><th>Per-venue hold</th><th>State</th></tr></thead>
                <tbody>{view.capital.reservations.map((hold) => <tr key={hold.id}>
                  <th scope="row">{hold.executionId ?? hold.id}</th>
                  <td>{exchangeLabel[hold.buyExchange]} → {exchangeLabel[hold.sellExchange]}</td>
                  <td>{hold.amount} {hold.quoteAsset}</td><td>{hold.status}</td>
                </tr>)}</tbody>
              </table></div>
            )}
          </> : <p>Capital telemetry unavailable.</p>}
        </SectionCard>

        <SectionCard title="Runtime and SQLite">
          <div className="system-monitor-runtime-grid">
            <div className="system-monitor-runtime-field"><strong>Process CPU time</strong>
              <span>{((view.system.cpuUserMicros + view.system.cpuSystemMicros) / 1_000_000).toFixed(2)} s since launch</span></div>
            <div className="system-monitor-runtime-field"><strong>RSS</strong><span>{(view.system.rssBytes / 1_048_576).toFixed(1)} MiB</span></div>
            <div className="system-monitor-runtime-field"><strong>Uptime</strong><span>{view.system.uptimeSeconds.toLocaleString()} s</span></div>
            <div className="system-monitor-runtime-field"><strong>SQLite</strong><span>{storageLabel[view.system.storage]}</span></div>
          </div>
          {view.system.storageError && <ErrorState title="SQLite blocked" message={view.system.storageError} />}
          {view.reportError && <ErrorState title="Session statistics persistence issue" message={view.reportError} />}
        </SectionCard>
      </>}
    </div>
  );
}
