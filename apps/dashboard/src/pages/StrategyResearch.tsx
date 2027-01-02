import { OperatorTimestamp } from "../components/operator-time";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { ResearchMetrics, ResearchNewsEvent, ResearchRun, ResearchSignal, ResearchWorkspaceView,
  ValidationMetrics } from "../../../../packages/shared-types/src/strategy-research";
import { GUARDED_RESEARCH_STRATEGIES, MOMENTUM_SURGE_STRATEGY, SHADOW_SESSION_MAX_MINUTES } from "../../../../packages/shared-types/src/strategy-research";
import { loadResearchWorkspace, requestResearch } from "../api";
import { ErrorState, LoadingState, SectionCard, StatusBadge } from "../components/ui";
import { PaperPnl } from "./PaperEvidence";
import { ShadowPositions } from "./ShadowPositions";
import { display } from "./terminal-format";
import { useEvidenceTime } from "./useEvidenceTime";

export const strategyLabel = (key: string) => key === MOMENTUM_SURGE_STRATEGY ? "Momentum Surge & High-Volume Breakout" : key.replaceAll("-", " ");
const instrumentLabel = (key: string) => {
  const [, product, symbol] = key.split(":");
  return `${symbol} ${product === "spot" ? "Spot" : "Futures"}`;
};

export function StrategyDecisions({ entries }: { entries?: readonly ResearchSignal[] }) {
  const now = useEvidenceTime(entries);
  if (!entries?.length) return <p>No screened strategy decisions.</p>;
  const isExpired = (row: ResearchSignal) => row.expiresAt !== undefined && now >= row.expiresAt;
  const sorted = [...entries].sort((a, b) => Number(isExpired(a)) - Number(isExpired(b)) || b.at - a.at);
  return <div className="table-scroll"><table className="data-table">
    <thead><tr><th>Instrument / timeframe</th><th>Strategy</th><th>Conditional levels</th><th>Held-out expectancy</th><th>Decision and evidence</th></tr></thead>
    <tbody>{sorted.map((row) => {
      const expired = isExpired(row);
      const conditional = !expired && row.decision === "conditional" && row.side !== null && row.entry !== null;
      const analysis = expired ? undefined : row.analysis;
      return <tr key={`${row.instrumentId}:${row.interval}:${row.strategyId}`}>
        <td>{instrumentLabel(row.instrumentId)} · {row.interval}</td>
        <td>{strategyLabel(row.strategyId)} <small>v{row.version}</small></td>
        <td>{conditional ? <>{row.side} · {display(row.entry)}
          {row.stop && <small><br />SL {display(row.stop)} · TP {display(row.target)}</small>}</> : "Abstain"}</td>
        <td>{expired || row.expectedNet === null ? "Unavailable" : <><PaperPnl value={row.expectedNet} /> USDT</>}</td>
        <td>{expired ? "Detailed evidence expired." : row.reason}<small>{!expired && <><br />{row.context.join(" · ")}</>}
          {row.confirmedAt !== null && <><br />Confirmed <OperatorTimestamp at={row.confirmedAt} /></>}</small>
          {analysis && <details><summary>Decision context</summary>
            <small>{analysis.source === "demo" ? "DEMO DATA" : analysis.source === "recorded" ? "Recorded market evidence" : "Unavailable"}
              {" · "}{analysis.higherTimeframe}<br />Support {display(analysis.support)} · Resistance {display(analysis.resistance)}
              {analysis.structure.length > 0 && <><br />{analysis.structure.join(" · ")}</>}
              {analysis.scenarios.map((scenario) => <span key={scenario.side}><br />{scenario.side} · {scenario.state} · {scenario.reason}</span>)}
              {analysis.economics ? <><br />Modeled target net <PaperPnl value={analysis.economics.targetNet} /> USDT
                {" · "}Stop loss estimate {display(analysis.economics.stopRisk)} USDT · Reward/risk {display(analysis.economics.rewardToRisk)}
                <br />Quantity {display(analysis.economics.quantity)} · Fee source {analysis.economics.feeSource}
                {row.side !== "BUY" && <> · Funding cost {display(analysis.economics.adverseFunding)} USDT</>}</> : <><br />Modeled net and risk unavailable</>}
            </small>
          </details>}
        </td>
      </tr>;
    })}</tbody>
  </table></div>;
}

export function NewsEvents({ events }: { events?: readonly ResearchNewsEvent[] }) {
  if (!events?.length) return <p>No verified, current events are available.</p>;
  return <ul className="terminal-research-events">
    {events.map((event) => <li key={event.id}>
      <a href={event.url} target="_blank" rel="noreferrer">{event.title}</a>
      <small>{event.source}{event.speaker ? ` · ${event.speaker}` : ""} · Published <OperatorTimestamp at={event.publishedAt} />
        {" · "}Available <OperatorTimestamp at={event.availableAt} /></small>
      <small>{event.relevance === "market-wide" ? "Market-wide" : "Direct relevance"}
        {event.instruments.length ? ` · ${event.instruments.map(instrumentLabel).join(", ")}` : " · Asset attribution unavailable"}
        {" · "}{event.sentiment ?? "Sentiment unavailable"} · Uncertainty {event.uncertainty}</small>
      {event.provenance && <small>{event.provenance.category.replaceAll("-", " ")} · {event.provenance.authenticity}
        {" · "}{event.provenance.confidence} · {event.provenance.likelyImpact ?? "Likely impact unavailable"}</small>}
      {event.reactions?.length ? event.reactions.map((reaction) => <small key={`${reaction.instrumentId}:${reaction.minutes ?? 5}`}>
        {instrumentLabel(reaction.instrumentId)} · {reaction.minutes ?? 5}m · Observed return {display(reaction.returnBps)} bps
        {reaction.realizedVolatilityBps !== undefined && ` · Volatility ${display(reaction.realizedVolatilityBps)} bps`}
        {reaction.volumeChangePercent !== undefined && ` · Volume ${reaction.volumeChangePercent === null ? "unavailable" : `${display(reaction.volumeChangePercent)}% vs prior window`}`}
        {" · "}<OperatorTimestamp at={reaction.beforeAt} />–<OperatorTimestamp at={reaction.throughAt} /> · Attribution undetermined
      </small>) : <small>Observed market reaction unavailable.</small>}
    </li>)}
  </ul>;
}

function Metrics({ value }: { value: ResearchMetrics }) {
  return <dl className="terminal-account">
    <div><dt>Net P&L</dt><dd><PaperPnl value={value.netPnl} /> USDT</dd></div>
    <div><dt>Completed trades</dt><dd>{value.trades}</dd></div>
    <div><dt>Win rate</dt><dd>{value.winRate === null ? "Unavailable" : `${value.winRate}%`}</dd></div>
    <div><dt>Expectancy per trade</dt><dd><PaperPnl value={value.expectancy} /></dd></div>
    <div><dt>Profit factor</dt><dd>{display(value.profitFactor)}</dd></div>
    <div><dt>Maximum drawdown</dt><dd>{display(value.drawdown)} USDT</dd></div>
    <div><dt>Net / drawdown</dt><dd>{display(value.returnOverDrawdown)}</dd></div>
    <div><dt>Fees / funding</dt><dd>{display(value.fees)} / <PaperPnl value={value.funding} /></dd></div>
    {value.unresolved && <div><dt>Ending exposure</dt><dd>Unresolved</dd></div>}
  </dl>;
}

function ValidationSample({ value }: { value: ValidationMetrics }) {
  if (!value.windows) return <>Unavailable</>;
  return <>{value.closed} closed · {value.windows} evaluated
    {value.closed > 0 && <><br /><small>Net <PaperPnl value={value.net} /> · Expectancy <PaperPnl value={value.expectancy} /> USDT</small></>}
    <br /><small>Worst sampled drawdown {display(value.worstDrawdown)} USDT
      {value.unresolved > 0 && ` · Open in ${value.unresolved}`}</small></>;
}

const reviewLabels = { unapproved: "No operator approval", expired: "Approval expired",
  reviewed: "Operator reviewed", unavailable: "Approval evidence unavailable" };

export function SavedValidation({ value }: { value: ResearchWorkspaceView["validation"] }) {
  const [instrument, setInstrument] = useState("");
  if (!value || "reason" in value) return <SectionCard title="Saved strategy validation">
    <p>{value?.reason ?? "No strategy validation snapshot is configured."}</p>
  </SectionCard>;
  const instruments = [...new Set(value.rows.map((row) => row.instrumentId))];
  const selected = instruments.find((id) => id === instrument) ?? instruments[0];
  return <SectionCard title="Saved strategy validation" subtitle="Historical replay and forward shadow are simulations. Neither authorizes execution."
    action={<label>Instrument <select value={selected ?? ""} onChange={(event) => setInstrument(event.target.value)}>
      {instruments.map((id) => <option key={id} value={id}>{instrumentLabel(id)}</option>)}
    </select></label>}>
    <p>Held-out windows {value.windows.complete}/{value.windows.planned} · Shadow sessions {value.shadowSessions.complete}/{value.shadowSessions.planned}
      {" · Saved "}<OperatorTimestamp at={value.asOf} /></p>
    <div className="table-scroll"><table className="data-table">
      <thead><tr><th>Strategy</th><th>Held-out (10 required)</th><th>Archived forward shadow</th><th>Reviewed paper (5 required)</th><th>Research priority</th><th>Spot approval</th></tr></thead>
      <tbody>{value.rows.filter((row) => row.instrumentId === selected).map((row) => <tr key={row.strategyId}>
        <td>{strategyLabel(row.strategyId)} v1</td><td><ValidationSample value={row.heldOut} /></td>
        <td><ValidationSample value={row.shadow} /></td>
        <td>{row.reviewedPaper ? <>{row.reviewedPaper.closed}/5 closes<br /><small>Net <PaperPnl value={row.reviewedPaper.net} /></small></> : "Unavailable"}</td>
        <td>{row.priorityScore === null ? "Insufficient qualifying evidence" : display(row.priorityScore)}</td>
        <td>{reviewLabels[row.approval]}<small><br />{row.catalogueEligible ? "Catalogue eligible" : "Catalogue does not allow execution"}</small></td>
      </tr>)}</tbody>
    </table></div>
  </SectionCard>;
}

const shadowActive = (value: ResearchWorkspaceView | undefined) =>
  value?.shadow?.state === "running" || value?.shadow?.state === "stopping";

export function ForwardShadow({ value, disabled, start, stop }: {
  value?: ResearchWorkspaceView; disabled: boolean;
  start: (input: { symbols: string[]; minutes: number }) => void; stop: () => void;
}) {
  const [strategy, setStrategy] = useState<string>("breakout");
  const shadow = value?.shadow;
  if (!shadow) return <SectionCard title="Forward shadow research">
    <p>Use the Development shadow profile to collect and resume simulated results.</p>
  </SectionCard>;
  const active = shadowActive(value);
  const duration = shadow.endsAt !== null && shadow.startedAt !== null ? shadow.endsAt - shadow.startedAt : 0;
  const rows = shadow.results.filter((row) => row.strategyId === strategy);
  const open = shadow.results.flatMap((row) => row.position ? [row.position] : []);
  return <SectionCard title="Forward shadow research" subtitle="Recorded Binance Spot data · Simulated positions"
    action={<StatusBadge tone={shadow.state === "failed" ? "negative" : "teal"}>{shadow.state}</StatusBadge>}>
    <form className="terminal-catalogue-filters" onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      start({ symbols: String(data.get("symbols")).split(",").map((symbol) => symbol.trim().toUpperCase()), minutes: Number(data.get("minutes")) });
    }}>
      <label>Spot pairs <input name="symbols" defaultValue="BTCUSDT,SOLUSDT,XRPUSDT" required disabled={active} /></label>
      <label>Minutes <input name="minutes" type="number" min={1} max={SHADOW_SESSION_MAX_MINUTES} defaultValue={4} required disabled={active} /></label>
      <button className="refresh-button" type="submit" disabled={disabled || active || value?.run?.state === "running"}>Start shadow</button>
      <button className="refresh-button" type="button" disabled={disabled || shadow.state !== "running"} onClick={stop}>Stop shadow</button>
    </form>
    {active && duration > 0 && <p><progress aria-label="Shadow window progress" max={duration}
      value={Math.min(duration, Math.max(0, Date.now() - shadow.startedAt!))} /> Ends <OperatorTimestamp at={shadow.endsAt} /></p>}
    <p>{shadow.saved} observations saved · {shadow.attempts} capture attempts{shadow.message && ` · ${shadow.message}`}</p>
    {shadow.sessionId && <p>Shadow session <code>{shadow.sessionId}</code></p>}
    {open.length > 0 && <p>Open simulations across all strategies · {open.map((row) => `${instrumentLabel(row.instrumentId)} ${strategyLabel(row.strategyId)}`).join(", ")}</p>}
    {shadow.instruments.some((item) => item.reason !== null) && <ul>
      {shadow.instruments.flatMap((item) => item.reason ? [<li key={item.symbol}>{item.symbol} · {item.reason}</li>] : [])}
    </ul>}
    <label>Result strategy <select value={strategy} onChange={(event) => setStrategy(event.target.value)}>
      {GUARDED_RESEARCH_STRATEGIES.map((id) => <option key={id} value={id}>{strategyLabel(id)} v1</option>)}
    </select></label>
    {rows.length ? <div className="table-scroll"><table className="data-table">
      <thead><tr><th>Instrument</th><th>Saved observations</th><th>Closed trades</th><th>Closed net / fees</th><th>Sampled drawdown</th>
        <th>Selected strategy position and decision</th><th>Validation progress</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.instrumentId}>
        <td>{instrumentLabel(row.instrumentId)}</td><td>{row.samples}</td><td>{row.closed}</td>
        <td>{row.closed ? <><PaperPnl value={row.net} /> USDT</> : "No closes"}<small><br />Fees {display(row.fees)} USDT</small></td>
        <td>{display(row.drawdown)} USDT</td><td>{row.position ? "Open simulation" : "Flat"}<small><br />{row.decision}</small></td>
        <td>{row.progress && <>
          <span>Held-out {row.progress.historicClosed}/10 · <PaperPnl value={row.progress.historicNet} /></span><br />
          <span>Reviewed paper {row.progress.reviewedClosed}/5 · <PaperPnl value={row.progress.reviewedNet} /></span><br />
          <small>Shadow {row.progress.shadowClosed} · <PaperPnl value={row.progress.shadowNet} /> USDT
            {row.progress.overlappingShadow && " · Potential overlap excluded"}</small><br />
          <small>{row.progress.catalogueEligible ? "Execution catalogue eligible" : "Execution catalogue ineligible"}</small><br />
        </>}
        {reviewLabels[row.approval]}<small><br />{row.evidenceReady ? "Reviewed count and net thresholds met" : "Reviewed count or net thresholds unmet"}</small></td>
      </tr>)}</tbody>
    </table></div> : <p>No saved observations for this view.</p>}
    {rows.some((row) => row.latest) && <>
      <h3>Latest recorded decisions</h3>
      <StrategyDecisions entries={rows.flatMap((row) => row.latest ? [row.latest] : [])} />
    </>}
  </SectionCard>;
}

function ReplayCurve({ run }: { run: ResearchRun }) {
  const known = run.curve.flatMap((point) => point.equity === null ? [] : [Number(point.equity)]);
  if (known.length < 2) return <p>Held-out equity curve unavailable.</p>;
  const low = Math.min(...known);
  const high = Math.max(...known);
  let drawing = false;
  const segments = run.curve.map((point, index) => {
    if (point.equity === null) { drawing = false; return ""; }
    const x = 4 + index * 312 / Math.max(1, run.curve.length - 1);
    const y = high === low ? 38 : 70 - 64 * (Number(point.equity) - low) / (high - low);
    const command = drawing ? "L" : "M";
    drawing = true;
    return `${command}${x} ${y}`;
  }).join(" ");
  return <svg viewBox="0 0 320 76" className="paper-equity-line" role="img" aria-label="Simulated held-out equity">
    <path d={segments} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
  </svg>;
}

function ReplayResult({ run }: { run: ResearchRun }) {
  return <SectionCard title="Replay results" subtitle={`${instrumentLabel(run.instrumentId)} · ${run.interval} · ${run.source === "fixture" ? "DEMO DATA" : "Recorded inputs"}`}
    action={<StatusBadge tone={run.state === "failed" ? "negative" : "teal"}>{run.state}</StatusBadge>}>
    {run.state === "running" && <><progress aria-label="Replay progress" value={run.processed} max={run.bars} /> <span>{run.processed}/{run.bars} bars</span></>}
    {run.error && <p>{run.error}</p>}
    <details className="strategy-evidence">
      <summary>Replay inputs</summary>
      <dl>
        <dt>Dataset</dt><dd>{run.datasetId}</dd>
        {run.sessionId && <><dt>Replay session</dt><dd><code>{run.sessionId}</code></dd></>}
        <dt>Starting capital</dt><dd>{run.capital} USDT</dd>
        {run.surgeThresholdsPercent && <><dt>Closed surge tiers</dt><dd>{run.surgeThresholdsPercent.join("%, ")}%</dd></>}
        <dt>Training split</dt><dd>{run.trainPercent}%</dd>
        <dt>Dataset fingerprint</dt><dd><code>{run.fingerprint}</code></dd>
        <dt>News evidence fingerprint</dt><dd><code>{run.newsFingerprint}</code></dd>
        {run.futuresFee && <>
          <dt>Futures fee assumption</dt><dd>{run.futuresFee.kind === "account-verified" ? "Binance account rate" :
            run.futuresFee.kind === "standard-estimate" ? "Binance standard estimate" : "Operator estimate"}
            {" · "}{run.futuresFee.version} · Taker fraction {run.futuresFee.taker} on both legs · {run.futuresFee.source}</dd>
        </>}
      </dl>
    </details>
    {run.inSample && run.outOfSample && <>
      <div className="terminal-accounts"><div><h3>Training</h3><Metrics value={run.inSample} /></div>
        <div><h3>Held-out</h3><Metrics value={run.outOfSample} /></div></div>
      {run.directions && <p>Held-out closed trades by side · {run.instrumentId.includes(":spot:") ? "Spot BUY" : "LONG"} {run.directions.long.trades}
        {run.instrumentId.includes(":usdm:") && <> · SHORT {run.directions.short.trades}</>}</p>}
      <ReplayCurve run={run} />
      <h3>Walk-forward windows</h3>
      <table className="data-table">
        <thead><tr><th>Test begins</th><th>Training net</th><th>Test net</th><th>Test trades</th><th>Test drawdown</th></tr></thead>
        <tbody>{run.folds.map((fold) => <tr key={fold.testFrom}><td><OperatorTimestamp at={fold.testFrom} /></td>
          <td><PaperPnl value={fold.training.netPnl} /></td><td><PaperPnl value={fold.test.netPnl} /></td>
          <td>{fold.test.trades}</td><td>{display(fold.test.drawdown)}</td></tr>)}</tbody>
      </table>
    </>}
  </SectionCard>;
}

type Action = Parameters<typeof requestResearch>[0];
export function PatternShadow({ view, working, act }: {
  view: NonNullable<ResearchWorkspaceView["patternShadow"]>; working: boolean; act: (action: Action, input?: unknown) => void;
}) {
  const running = view.state === "running";
  const expectancy = (value: string | null) => value === null ? "Unavailable" : `${value} USDT`;
  return <SectionCard title="Pattern Shadow Research" subtitle="Public Binance observations and hypothetical outcomes">
    <p role="status">{view.state.toUpperCase()} · {view.observations} recorded observations</p>
    {view.issue && <p>{view.issue}</p>}
    <form className="terminal-intervals" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      act("pattern-shadow-start", { spot: String(fields.get("spot") ?? "").trim().toUpperCase(),
        futures: String(fields.get("futures") ?? "").trim().toUpperCase(), minutes: Number(fields.get("minutes")) });
    }}>
      <label>Spot symbol <input name="spot" defaultValue="XRPUSDT" maxLength={28} disabled={running || working} /></label>
      <label>Futures symbol <input name="futures" defaultValue="STRKUSDT" maxLength={28} disabled={running || working} /></label>
      <label>Minutes <input name="minutes" type="number" defaultValue={15} min={1} max={20} required disabled={running || working} /></label>
      <button type="submit" disabled={working || running}>Start Pattern Shadow</button>
      <button type="button" disabled={working || !running} onClick={() => act("pattern-shadow-stop")}>Stop Pattern Shadow</button>
    </form>
    <div className="table-scroll"><table className="data-table">
      <thead><tr><th>Side</th><th>Baseline candidates</th><th>Pattern-assisted candidates</th><th>Pattern support</th>
        <th>Baseline closes / expectancy</th><th>Assisted closes / expectancy</th></tr></thead>
      <tbody>{view.sides.map((side) => <tr key={side.side}><td>{side.side}</td><td>{side.baseline}</td><td>{side.assisted}</td>
        <td>{side.withSupport}</td><td>{side.baselineCloses} / {expectancy(side.baselineExpectancy)}</td>
        <td>{side.assistedCloses} / {expectancy(side.assistedExpectancy)}</td></tr>)}</tbody>
    </table></div>
    {view.id && <small>Evidence file · pattern-{view.id}.jsonl</small>}
  </SectionCard>;
}

function useWorkspace() {
  const [value, setValue] = useState<ResearchWorkspaceView>();
  const [error, setError] = useState<string>();
  const [working, setWorking] = useState(false);
  const session = useRef<AbortController>();
  useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    loadResearchWorkspace(controller.signal).then(setValue, (failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Research data unavailable.");
    });
    return () => controller.abort();
  }, []);
  const replayRunning = value?.run?.state === "running";
  const running = replayRunning || shadowActive(value) || value?.patternShadow?.state === "running";
  useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    let timer: number;
    const update = async () => {
      try {
        const next = await loadResearchWorkspace(controller.signal);
        if (controller.signal.aborted) return;
        setValue(next);
        setError(undefined);
        if (next.run?.state === "running" || shadowActive(next) || next.patternShadow?.state === "running") {
          timer = window.setTimeout(() => void update(), replayRunning ? 800 : 2_000);
        }
      } catch {
        if (!controller.signal.aborted) setError("Research progress is unavailable. The server still owns the task.");
      }
    };
    timer = window.setTimeout(() => void update(), replayRunning ? 800 : 2_000);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [running, replayRunning]);
  const act = async (action: Action, input?: unknown) => {
    const parent = session.current?.signal;
    if (!parent || parent.aborted) return;
    setWorking(true);
    setError(undefined);
    try {
      const view = await requestResearch(action, AbortSignal.any([parent, AbortSignal.timeout(25_000)]), input);
      if (!parent.aborted) { setValue(view); return true; }
    } catch (failure) {
      if (!parent.aborted) setError(failure instanceof Error ? failure.message : "Research action failed.");
    } finally { if (!parent.aborted) setWorking(false); }
  };
  return { value, error, working, act };
}

export function ResearchSection({ page, onCatalogueReload }: {
  page: "strategies" | "news" | "backtesting" | "performance" | "markets"; onCatalogueReload?: () => void;
}) {
  const { value, error, working, act } = useWorkspace();
  const disabled = !value?.interactive || working;
  if (!value && !error) return <LoadingState label="Loading research workspace" />;
  return <>
    {error && <ErrorState title="Research workspace" message={error} />}
    {page === "strategies" && value?.patternShadow && <PatternShadow view={value.patternShadow} working={working}
      act={(action, input) => void act(action, input)} />}
    {!value?.patternShadow && (page === "strategies" || page === "backtesting") && <ForwardShadow value={value} disabled={disabled}
      start={(input) => void act("shadow-start", input)} stop={() => void act("shadow-stop")} />}
    {page === "strategies" && value?.shadow && <ShadowPositions
      rows={value.shadow.results.flatMap((row) => row.position ? [row.position] : [])} now={Date.now()} />}
    {page === "markets" && <SectionCard title="Bounded strategy screen" action={<div className="terminal-intervals">
      <button type="button" className="refresh-button" disabled={disabled}
        onClick={() => void act("catalogue").then((ok) => { if (ok) onCatalogueReload?.(); })}>Reload local catalogue</button>
      <button type="button" className="refresh-button" disabled={disabled} onClick={() => void act("screen")}>Screen next batch</button>
    </div>}>
      {value?.screen && <p>{value.screen.checked}/{value.screen.eligible} eligibility rows visited · {value.screen.detailed} details in latest batch</p>}
      <StrategyDecisions entries={value?.screen?.signals} />
    </SectionCard>}
    {page === "strategies" && <>
      <SavedValidation value={value?.validation} />
      <SectionCard title="Versioned strategy rules" subtitle="Paper admission requires separately reviewed evidence.">
        <div className="table-scroll"><table className="data-table"><thead><tr><th>Strategy</th><th>Entry</th><th>Continuation and exit</th><th>Protection</th><th>Evaluation</th></tr></thead>
          <tbody>{value?.strategies.map((rule) => {
            const result = [...value.comparisons].reverse().find((run) => run.strategyId === rule.id && run.version === rule.version);
            return <tr key={rule.id}>
              <td>{rule.label} v{rule.version}{rule.researchOnly && <small><br />Research only</small>}</td><td>{rule.entryRule}</td><td>{rule.continuationRule}</td>
              <td>SL {rule.stopBps} bps · TP {rule.targetBps} bps · {rule.maxBars} bars</td>
              <td>{result?.outOfSample ? <>
                <span>{result.source === "fixture" ? "DEMO DATA" : "Recorded replay"} · {instrumentLabel(result.instrumentId)} · </span>
                <PaperPnl value={result.outOfSample.netPnl} />
              </> : "Awaiting evidence"}</td>
            </tr>;
          })}</tbody>
        </table></div>
        <Link to="/performance">Compare held-out results</Link>
      </SectionCard>
      <SectionCard title="Latest strategy decisions"><StrategyDecisions entries={value?.screen?.signals} /></SectionCard>
    </>}
    {page === "news" && <SectionCard title="Global Crypto & Technology Intelligence" action={<button type="button" className="refresh-button"
      disabled={disabled} onClick={() => void act("news")}>Refresh sources</button>}>
      {value?.news.sources.length ? <ul className="terminal-research-events">{value.news.sources.map((source) => <li key={source.id}>
        {source.publisher ?? source.id} · {source.status}{source.reason && ` · ${source.reason}`}
        {source.checkedAt !== undefined && <small>Checked <OperatorTimestamp at={source.checkedAt} /></small>}
      </li>)}</ul> : <p>No news sources are configured.</p>}
      <NewsEvents events={value?.news.events} />
      <h3>Latest decisions for affected instruments</h3>
      <StrategyDecisions entries={value?.screen?.signals.filter((signal) => value.news.events.some((event) =>
        event.availableAt <= signal.at && event.instruments.includes(signal.instrumentId))).slice(0, 6)} />
    </SectionCard>}
    {page === "backtesting" && <>
      <SectionCard title="Confirmation-time replay" subtitle="One bounded job using configured observations, fees, depth and funding.">
        {value?.datasets.length ? <form className="terminal-catalogue-filters" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          void act("replay", { dataset: fields.get("dataset"), strategy: fields.get("strategy"), capital: fields.get("capital") });
        }}>
          <label>Recorded dataset <select name="dataset">{value.datasets.map((item) => <option key={item.id} value={item.id}>
            {item.id} · {item.bars} bars · {item.trainPercent}% training · {item.source === "fixture" ? "Demo fixture" : "Recorded"}
          </option>)}</select></label>
          <label>Strategy <select name="strategy">{value.strategies.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          <label>Paper USDT <input name="capital" type="number" min={1} max={50} step="0.01" defaultValue={20} required /></label>
          <button className="refresh-button" type="submit" disabled={disabled || value.run?.state === "running" || shadowActive(value)}>Run replay</button>
          {value.run?.state === "running" && <button className="refresh-button" type="button" onClick={() => void act("cancel")}>Cancel replay</button>}
        </form> : <p>No recorded dataset is configured.</p>}
      </SectionCard>
      {value?.run && <ReplayResult run={value.run} />}
    </>}
    {page === "performance" && <SectionCard title="Strategy comparison" action={<Link to="/backtesting">Backtesting</Link>}>
      {!value?.comparisons.length ? <p>No completed held-out evaluations.</p> :
        <div className="terminal-accounts">{value.comparisons.slice().reverse().map((run) => run.outOfSample && <article key={run.id}>
          <h3>{strategyLabel(run.strategyId)} · {instrumentLabel(run.instrumentId)} · {run.interval}</h3>
          <p>{run.source === "fixture" ? "DEMO DATA" : "Recorded inputs"} · Held-out results</p>
          <Metrics value={run.outOfSample} />
        </article>)}</div>}
    </SectionCard>}
  </>;
}
