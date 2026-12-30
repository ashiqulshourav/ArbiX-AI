import { OperatorTimestamp } from "../components/operator-time";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { TerminalPaperOverview } from "../../../../packages/shared-types/src/terminal";
import { SectionCard } from "../components/ui";
import { display } from "./terminal-format";
import { useEvidenceTime } from "./useEvidenceTime";

export function PaperPnl({ value }: { value?: string | null }) {
  const sign = value == null ? 0 : Number(value);
  return <span className={sign > 0 ? "paper-pnl paper-pnl--gain" : sign < 0 ? "paper-pnl paper-pnl--loss" : undefined}>{display(value)}</span>;
}

const equityRanges = [["15m", 900_000], ["1h", 3_600_000], ["All retained", Infinity]] as const;

export function PaperEquity({ points, demo, title = "Portfolio equity history", to }: {
  points?: TerminalPaperOverview["equity"]; demo?: boolean; title?: string; to?: string;
}) {
  const [range, setRange] = useState(equityRanges[2][1]);
  const last = points?.at(-1);
  const visible = last ? points?.filter((point) => last.at - point.at <= range) ?? [] : [];
  const first = visible[0];
  const rangeButtons = last && <div className="terminal-intervals" aria-label="Equity history range">
    {equityRanges.map(([label, span]) => <button key={label} type="button" className="refresh-button" aria-pressed={range === span}
      onClick={() => setRange(span)}>{label}</button>)}
  </div>;
  if (!first || !last || visible.length < 2) return <SectionCard title={title} action={to && <Link to={to}>View performance</Link>}>
    {rangeButtons}<p>{last ? `One retained valuation in this range · ${display(last.value)} USDT` : "No recorded equity observations."}</p>
  </SectionCard>;
  const values = visible.map((point) => Number(point.value));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const coordinates = visible.map(({ at }, index) => {
    const x = 4 + 312 * (at - first.at) / (last.at - first.at || 1);
    const y = high === low ? 38 : 70 - 64 * (values[index]! - low) / (high - low);
    return `${x},${y}`;
  }).join(" ");
  return <SectionCard title={title} subtitle={demo ? "DEMO DATA · Illustrative asset values" : "Recorded asset values · USDT"}
    action={to ? <Link to={to}>View performance</Link> : <PaperPnl value={String(Number(last.value) - Number(first.value))} />}>
    {rangeButtons}
    <svg key={range} viewBox="0 0 320 76" preserveAspectRatio="none" className="paper-equity-line" role="img"
      aria-label={demo ? "Demo portfolio equity over time" : "Recorded portfolio equity over time"}>
      <line x1="4" x2="316" y1="18" y2="18" className="portfolio-equity-guide" />
      <line x1="4" x2="316" y1="46" y2="46" className="portfolio-equity-guide" />
      <polygon points={`4,74 ${coordinates} 316,74`} className="portfolio-equity-fill" />
      <polyline points={coordinates} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
    </svg>
    <div className="terminal-time-axis"><span><OperatorTimestamp at={first.at} /> · {display(first.value)} USDT</span>
      <span><OperatorTimestamp at={last.at} /> · {display(last.value)} USDT</span></div>
  </SectionCard>;
}

export function PaperWatchlist({ entries, futuresOnly = false, demo = false }: {
  entries?: TerminalPaperOverview["watchlist"]; futuresOnly?: boolean; demo?: boolean;
}) {
  const visible = entries?.filter((item) => !futuresOnly || item.instrumentId.startsWith("binance:usdm:"));
  const now = useEvidenceTime(visible);
  return <SectionCard title="Opportunity watchlist" subtitle={demo ? "DEMO DATA · Conditional setups" : "Conditional entries and exit levels"}
    action={<Link to={futuresOnly ? "/risk" : "/markets"}>{futuresOnly ? "View risk" : "View markets"}</Link>}>
    {!visible?.length ? <p>No evaluated paper opportunities or configured conditional entries.</p> :
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Instrument</th><th>Direction</th><th>Entry / trigger</th><th>Stop-loss</th><th>Take-profit</th><th>Strategy / evidence</th><th>Decision</th></tr></thead>
        <tbody>{visible.slice(0, 24).map((item) => {
          const expired = item.expiresAt !== undefined && now >= item.expiresAt;
          const level = expired ? null : item.entryLevel;
          return <tr key={`${item.instrumentId}:${item.side}`}>
            <td>{item.instrumentId.split(":")[2]} <small>{item.side === "BUY" || item.side === "SELL" ? "Spot" : "Futures"}</small></td>
            <td>{level === null ? "No active setup" : item.side}</td><td>{display(level)}</td>
            <td>{display(level === null ? null : item.stopLoss)}</td><td>{display(level === null ? null : item.takeProfit)}</td>
            <td>{item.strategy}<br />{item.evidence ?? "Evidence unavailable"}</td>
            <td>{expired && item.entryLevel !== null ? "Market evidence expired." : item.reason}
              {item.observedAt !== null && <small> · <OperatorTimestamp at={item.observedAt} /></small>}</td>
          </tr>;
        })}</tbody>
      </table></div>}
  </SectionCard>;
}

export function PaperActivity({ overview, demo }: { overview?: TerminalPaperOverview; demo?: boolean }) {
  return <div className="terminal-accounts">
    <SectionCard title={demo ? "Demo positions" : "Running paper positions"} action={<Link to="/positions">View positions</Link>}>
      {!overview?.open.length ? <p>No open position records to display.</p> : <ul className="terminal-structure-events">
        {overview.open.slice(0, 8).map((row) => <li key={row.id}><strong>{row.symbol}</strong> · {row.product === "spot" ? "Spot" : "Futures"} {row.side}
          <small>{row.quantity} · <PaperPnl value={row.unrealizedPnl} /> USDT · {row.freshness}</small></li>)}
      </ul>}
    </SectionCard>
    <SectionCard title={demo ? "Recent demo activity" : "Recent paper activity"} action={<Link to="/performance">View performance</Link>}>
      {!overview?.recent.length ? <p>No durable paper fills or funding receipts.</p> : <ul className="terminal-structure-events">
        {overview.recent.slice(0, 8).map((row, index) => <li key={`${row.positionId}:${row.at}:${index}`}>
          <strong>{row.instrumentId.split(":")[2]}</strong> · {row.kind} · {row.quantity}
          <small><OperatorTimestamp at={row.at} />{row.net !== null && <> · <PaperPnl value={row.net} /> USDT</>}</small></li>)}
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
