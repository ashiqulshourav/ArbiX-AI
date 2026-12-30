import { OperatorTimestamp } from "../components/operator-time";
import { Link } from "react-router-dom";
import type { ShadowPosition } from "../../../../packages/shared-types/src/strategy-research";
import { SectionCard, StatusBadge } from "../components/ui";
import { PaperPnl } from "./PaperEvidence";
import { display } from "./terminal-format";

const symbol = (row: ShadowPosition) => row.instrumentId.split(":")[2];
const strategy = (row: ShadowPosition) => row.strategyId.replaceAll("-", " ");
const age = (started: number, now: number) => {
  const minutes = Math.max(0, Math.floor((now - started) / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

export function ShadowPositions({ rows, now, select, selected }: {
  rows: readonly ShadowPosition[]; now: number; select?: (id: string) => void; selected?: string;
}) {
  return <SectionCard title="Shadow positions" subtitle="Simulated positions marked from recorded Binance Spot depth"
    action={<StatusBadge tone="teal">SHADOW</StatusBadge>}>
    {rows.length ? <div className="table-scroll"><table className="data-table">
      <thead><tr><th>Instrument</th><th>Entry / last bid</th><th>Quantity</th><th>Est. unrealized / strategy closed net</th>
        <th>Stop-loss / take-profit</th><th>Last continuation or exit decision</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.id}>
        <td>{select ? <button className="terminal-instrument" type="button" aria-pressed={selected === row.id}
          onClick={() => select(row.id)}>{symbol(row)}</button> : <strong>{symbol(row)}</strong>}
          <small><br />Spot · {strategy(row)} v1</small></td>
        <td>{display(row.entry)} / {display(row.mark)}
          <small><br />{row.markAt === null ? "Bid unavailable" : <>{now - row.markAt >= 15_000 ? "Last sampled" : "Sampled"} <OperatorTimestamp at={row.markAt} /></>}</small></td>
        <td>{display(row.quantity)}</td>
        <td><PaperPnl value={row.unrealized} /> / <PaperPnl value={row.closedNet} /> USDT
          <small><br />Position fees {display(row.fees)} · Strategy drawdown {display(row.drawdown)} USDT</small></td>
        <td>{display(row.stop)} / {display(row.target)}
          <small><br />Distances {display(row.stopDistance)} / {display(row.targetDistance)} USDT</small></td>
        <td>{row.decision}<small><br />Entered <OperatorTimestamp at={row.enteredAt} /> · Held {age(row.enteredAt, now)}
          <br />{row.entryReason}</small></td>
      </tr>)}</tbody>
    </table></div> : <p>No open shadow positions in the saved tapes.</p>}
    {rows.length > 0 && !select && <Link to="/positions">Open shadow charts in Positions</Link>}
  </SectionCard>;
}
