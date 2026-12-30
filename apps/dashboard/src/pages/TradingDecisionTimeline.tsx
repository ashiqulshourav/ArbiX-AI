import { useEffect, useState } from "react";
import { TERMINAL_INTERVALS } from "../../../../packages/shared-types/src/terminal";
import { RESEARCH_STRATEGIES, type TradingDecisionEvent, type TradingDecisionPage } from "../../../../packages/shared-types/src/strategy-research";
import { loadTradingDecisions } from "../api";
import { SectionCard } from "../components/ui";
import { PaperPnl } from "./PaperEvidence";
import { formatTime } from "./terminal-format";

function DecisionEvidence({ row }: { row: TradingDecisionEvent }) {
  const [expanded, setExpanded] = useState(false);
  const values = row.detail && typeof row.detail === "object" ? row.detail as Record<string, unknown> : null;
  const net = typeof values?.settledPositionNet === "string" ? values.settledPositionNet : null;
  return <>
    <span>{row.summary}</span>
    {typeof values?.price === "string" && <div>Fill price {values.price}</div>}
    {net !== null && <div>Settled net <PaperPnl value={net} /> USDT</div>}
    {row.detail === null ? <div>Recorded evidence unavailable.</div> : <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>Recorded evidence</summary>
      {expanded && <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(row.detail, null, 2)}</pre>}
    </details>}
  </>;
}

export function TradingDecisionTimeline() {
  const [filters, setFilters] = useState(new URLSearchParams());
  const [pages, setPages] = useState<string[]>([]);
  const [result, setResult] = useState<TradingDecisionPage>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(undefined);
    const query = new URLSearchParams(filters);
    const before = pages.at(-1);
    if (before) query.set("before", before);
    void loadTradingDecisions(query, controller.signal).then((page) => {
      if (!controller.signal.aborted) setResult(page);
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) { setResult(undefined); setError(failure.message); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, pages]);
  return <SectionCard title="Trading Decision Timeline" subtitle="Recorded paper evidence · UTC · Earlier analysis may be unavailable">
    <form className="terminal-intervals" onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const applied = new URLSearchParams();
      for (const [name, value] of data) if (typeof value === "string" && value.trim()) applied.set(name, value.trim());
      setPages([]);
      setFilters(applied);
    }}>
      <label>Instrument <input name="instrument" maxLength={44} placeholder="PUMPUSDT" /></label>
      <label>Strategy <select name="strategy"><option value="">All</option>
        {RESEARCH_STRATEGIES.map((id) => <option key={id} value={id}>{id}</option>)}</select></label>
      <label>Timeframe <select name="timeframe"><option value="">All</option>
        {TERMINAL_INTERVALS.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Session <select name="session"><option value="">All</option><option value="unknown">Unrecorded session</option>
        {result?.sessions.map((at) => <option key={at} value={at}>{formatTime(at)} UTC</option>)}</select></label>
      <label>UTC date <input name="date" type="date" /></label>
      <button className="refresh-button" type="submit" disabled={loading}>Apply or refresh</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {loading ? <p role="status">Reading recorded decisions…</p> : result && <>
      {result.dropped > 0 && <p>{result.dropped} observations could not be recorded in this run.</p>}
      {result.rows.length ? <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Observed (UTC)</th><th>Event</th><th>Instrument</th><th>Strategy and timeframe</th><th>Session (UTC)</th><th>Decision or outcome</th></tr></thead>
        <tbody>{result.rows.map((row) => <tr key={row.key}><td>{new Date(row.at).toISOString()}</td><td>{row.kind}</td>
          <td>{row.instrument?.split(":").at(-1) ?? "—"}</td><td>{row.strategy ?? "—"}{row.timeframe && ` · ${row.timeframe}`}</td>
          <td>{row.session === null ? "Unrecorded" : formatTime(row.session)}</td><td><DecisionEvidence row={row} /></td></tr>)}</tbody>
      </table></div> : <p>{result.available ? "No retained evidence matches these filters." : "The trading decision timeline is unavailable in this profile."}</p>}
      <div className="terminal-intervals">
        {pages.length > 0 && <button className="refresh-button" type="button" onClick={() => setPages(pages.slice(0, -1))}>Newer</button>}
        {result.next && <button className="refresh-button" type="button" onClick={() => setPages([...pages, result.next!])}>Older</button>}
      </div>
    </>}
  </SectionCard>;
}
