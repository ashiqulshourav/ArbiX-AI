import type { MarketStructure, PendingStructureBreak, StructureEvent } from "../../../../packages/shared-types/src/market-structure";
import { StatusBadge } from "../components/ui";
import { display, formatTime, marketSourceLabel } from "./terminal-format";

export function structureEventLabel(event: StructureEvent | PendingStructureBreak) {
  if ("direction" in event) return `${event.direction === "bullish" ? "Bullish" : "Bearish"} ${event.kind}`;
  return event.kind === "SWING_HIGH" ? "Swing high" : "Swing low";
}

const statusLabel: Record<MarketStructure["status"], string> = {
  ready: "Structure available",
  "insufficient-history": "Insufficient closed history for BOS and CHOCH",
  invalid: "Invalid candles",
  missing: "Missing or discontinuous candles",
  stale: "Candle observation expired",
};

export function MarketStructurePanel({ value, expired }: { value: MarketStructure; expired: boolean }) {
  const status = expired ? "stale" : value.status;
  const events = expired ? [] : value.events.slice(-8).reverse();
  return <section aria-label="Market structure" className="terminal-indicators">
    <h3>Market structure</h3>
    <div className="terminal-chart-key">
      <StatusBadge tone={status === "ready" ? "teal" : "warning"}>{marketSourceLabel[value.source]} · {expired ? "stale" : value.freshness}</StatusBadge>
      <span>{value.interval} · {statusLabel[status]}</span>
      <span>Direction {expired ? "Unavailable" : value.direction ?? "Unavailable"}</span>
      {value.closedThrough !== null && <span>Closed through {formatTime(value.closedThrough)} UTC</span>}
    </div>
    {events.length > 0 && <ol className="terminal-structure-events" aria-label="Recent confirmed structure events">
      {events.map((event) => <li key={`${event.kind}:${event.eventTime}:${event.price}`}>
        <strong>{structureEventLabel(event)}</strong> {display(event.price)} · {formatTime(event.eventTime)} UTC
        <small>Confirmed {formatTime(event.confirmedAt)} UTC</small>
      </li>)}
    </ol>}
    {!expired && value.pending.map((event) => <p key={event.direction}>
      Unconfirmed {structureEventLabel(event)} · {event.closedCount}/{value.settings.breakCloses} closes beyond {display(event.reference.price)}
      {" · "}{formatTime(event.eventTime)} UTC
    </p>)}
    {!events.length && status === "ready" && <p>No confirmed events in the current candle window.</p>}
  </section>;
}
