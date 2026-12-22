import { Link } from "react-router-dom";
import type { TerminalPaperOverview } from "../../../../packages/shared-types/src/terminal";
import { SectionCard } from "../components/ui";
import { display, formatTime } from "./terminal-format";

export function PaperPnl({ value }: { value?: string | null }) {
  const sign = value == null ? 0 : Number(value);
  return <span className={sign > 0 ? "paper-pnl paper-pnl--gain" : sign < 0 ? "paper-pnl paper-pnl--loss" : undefined}>{display(value)}</span>;
}

export function PaperEquity({ points }: { points?: TerminalPaperOverview["equity"] }) {
  const first = points?.[0];
  const last = points?.at(-1);
  if (!points || !first || !last || points.length < 2) return <SectionCard title="Portfolio equity history">
    <p>{last ? `One recorded valuation · ${display(last.value)} USDT` : "No recorded portfolio equity observations."}</p>
  </SectionCard>;
  const values = points.map((point) => Number(point.value));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const coordinates = points.map(({ at }, index) => {
    const x = 4 + 312 * (at - first.at) / (last.at - first.at || 1);
    const y = high === low ? 38 : 70 - 64 * (values[index]! - low) / (high - low);
    return `${x},${y}`;
  }).join(" ");
  return <SectionCard title="Portfolio equity history" action={<PaperPnl value={String(Number(last.value) - Number(first.value))} />}>
    <svg viewBox="0 0 320 76" className="paper-equity-line" role="img" aria-label="Recorded portfolio equity over time">
      <polyline points={coordinates} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
    <div className="terminal-time-axis"><span>{formatTime(first.at)} UTC · {display(first.value)} USDT</span>
      <span>{formatTime(last.at)} UTC · {display(last.value)} USDT</span></div>
  </SectionCard>;
}

export function PaperWatchlist({ entries, futuresOnly = false }: { entries?: TerminalPaperOverview["watchlist"]; futuresOnly?: boolean }) {
  const visible = entries?.filter((item) => !futuresOnly || item.instrumentId.startsWith("binance:usdm:"));
  return <SectionCard title="Opportunity watchlist" action={<Link to={futuresOnly ? "/risk" : "/markets"}>{futuresOnly ? "View risk" : "View markets"}</Link>}>
    {!visible?.length ? <p>No evaluated paper opportunities or configured conditional entries.</p> :
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Instrument</th><th>Action</th><th>Conditional level</th><th>Strategy / evidence</th><th>Decision</th></tr></thead>
        <tbody>{visible.slice(0, 24).map((item) => <tr key={`${item.instrumentId}:${item.side}`}>
          <td>{item.instrumentId.split(":")[2]} <small>{item.side === "BUY" || item.side === "SELL" ? "Spot" : "Futures"}</small></td>
          <td>{item.side}</td><td>{display(item.entryLevel)}</td><td>{item.strategy}<br />{item.evidence ?? "Evidence unavailable"}</td>
          <td>{item.reason}{item.observedAt !== null && <small> · {formatTime(item.observedAt)} UTC</small>}</td>
        </tr>)}</tbody>
      </table></div>}
  </SectionCard>;
}

export function PaperActivity({ overview }: { overview?: TerminalPaperOverview }) {
  return <div className="terminal-accounts">
    <SectionCard title="Running paper positions" action={<Link to="/positions">View positions</Link>}>
      {!overview?.open.length ? <p>No open position records to display.</p> : <ul className="terminal-structure-events">
        {overview.open.slice(0, 8).map((row) => <li key={row.id}><strong>{row.symbol}</strong> · {row.product === "spot" ? "Spot" : "Futures"} {row.side}
          <small>{row.quantity} · <PaperPnl value={row.unrealizedPnl} /> USDT · {row.freshness}</small></li>)}
      </ul>}
    </SectionCard>
    <SectionCard title="Recent paper activity" action={<Link to="/performance">View performance</Link>}>
      {!overview?.recent.length ? <p>No durable paper fills or funding receipts.</p> : <ul className="terminal-structure-events">
        {overview.recent.slice(0, 8).map((row, index) => <li key={`${row.positionId}:${row.at}:${index}`}>
          <strong>{row.instrumentId.split(":")[2]}</strong> · {row.kind} · {row.quantity}
          <small>{formatTime(row.at)} UTC{row.net !== null && <> · <PaperPnl value={row.net} /> USDT</>}</small></li>)}
      </ul>}
    </SectionCard>
  </div>;
}

export function PaperRisk({ risk }: { risk?: TerminalPaperOverview["risk"] }) {
  return <SectionCard title="Combined paper risk" subtitle="USDT · Fully correlated exposure assumption">
    <dl className="terminal-account">
      <div><dt>Configured capital</dt><dd>{display(risk?.budget)}</dd></div>
      <div><dt>Gross exposure</dt><dd>{display(risk?.gross)}</dd></div>
      <div><dt>Correlated exposure</dt><dd>{display(risk?.correlated)}{risk?.correlatedLimit && ` / ${display(risk.correlatedLimit)}`}</dd></div>
      <div><dt>Reserved capital</dt><dd>{display(risk?.reserved)}</dd></div>
      <div><dt>Available capital</dt><dd>{display(risk?.available)}</dd></div>
      <div><dt>Observed drawdown</dt><dd>{display(risk?.drawdown)}</dd></div>
      <div><dt>Remaining loss budget</dt><dd>{display(risk?.remainingLoss)}</dd></div>
    </dl>
    {risk?.issue && <p role="status">{risk.issue}</p>}
  </SectionCard>;
}
