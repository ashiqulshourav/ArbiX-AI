import { OperatorTimestamp } from "../components/operator-time";
import type { ConfirmedLiquiditySweep, MarketStructure, PendingStructureBreak, StructureEvent,
  UnconfirmedLiquiditySweep } from "../../../../packages/shared-types/src/market-structure";
import { StatusBadge } from "../components/ui";
import { display, marketSourceLabel } from "./terminal-format";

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
      {value.closedThrough !== null && <span>Closed through <OperatorTimestamp at={value.closedThrough} /></span>}
    </div>
    {events.length > 0 && <ol className="terminal-structure-events" aria-label="Recent confirmed structure events">
      {events.map((event) => <li key={`${event.kind}:${event.eventTime}:${event.price}`}>
        <strong>{structureEventLabel(event)}</strong> {display(event.price)} · <OperatorTimestamp at={event.eventTime} />
        <small>Confirmed <OperatorTimestamp at={event.confirmedAt} /></small>
      </li>)}
    </ol>}
    {!expired && value.pending.map((event) => <p key={event.direction}>
      Unconfirmed {structureEventLabel(event)} · {event.closedCount}/{value.settings.breakCloses} closes beyond {display(event.reference.price)}
      {" · "}<OperatorTimestamp at={event.eventTime} />
    </p>)}
    {!events.length && status === "ready" && <p>No confirmed events in the current candle window.</p>}
  </section>;
}

export function liquiditySweepLabel(side: ConfirmedLiquiditySweep["side"]) {
  return side === "upper" ? "Upper liquidity sweep" : "Lower liquidity sweep";
}

const sweepReason: Record<UnconfirmedLiquiditySweep["reason"], string> = {
  "penetration-below-minimum": "Below minimum penetration",
  "volume-below-minimum": "Below minimum relative volume",
  "volume-unavailable": "Relative volume unavailable",
};

export function LiquiditySweepPanel({ value, expired }: { value: MarketStructure; expired: boolean }) {
  const sweeps = value.sweeps;
  if (!sweeps) return null;
  const freshness = expired ? "stale" : value.freshness;
  const ready = freshness === "fresh";
  const events = ready ? sweeps.confirmed.slice(-6).reverse() : [];
  const candidates = ready ? sweeps.candidates.slice(-4).reverse() : [];
  return <section aria-label="Liquidity sweeps" className="terminal-indicators">
    <h3>Liquidity sweeps</h3>
    <div className="terminal-chart-key">
      <StatusBadge tone={ready ? "teal" : "warning"}>{marketSourceLabel[value.source]} · {freshness}</StatusBadge>
      <span>{value.interval}</span>
      <span>Minimum {sweeps.settings.minPenetrationBps} bps</span>
      <span>{sweeps.settings.minVolumeRatio === null ? "Volume confirmation off" : `Volume minimum ${sweeps.settings.minVolumeRatio}×`}</span>
    </div>
    {!ready && <p>{statusLabel[freshness]}</p>}
    {ready && !events.length && <p>No confirmed sweeps in the current candle window.</p>}
    {!!events.length && <ol className="terminal-structure-events" aria-label="Recent confirmed liquidity sweeps">
      {events.map((event) => <li key={`${event.side}:${event.eventTime}`}>
        <strong>{liquiditySweepLabel(event.side)}</strong> · Level {event.reference.price}
        <small>Penetration {event.penetration} ({event.penetrationBps} bps)</small>
        <small>Candle <OperatorTimestamp at={event.eventTime} /> · Confirmed <OperatorTimestamp at={event.confirmedAt} /></small>
        <small>Volume {event.volume.actual} · Baseline {event.volume.baseline} ({event.volume.samples} bars)
          · {event.volume.relative === null ? "Relative volume unavailable" : `${event.volume.relative}× relative volume`}</small>
      </li>)}
    </ol>}
    {!!candidates.length && <details>
      <summary>Unconfirmed sweep candidates</summary>
      <ul className="terminal-structure-events">
        {candidates.map((event) => <li key={`${event.side}:${event.eventTime}`}>
          <strong>{event.status === "provisional" ? "Provisional" : "Rejected"} {event.side} sweep</strong>
          <small>{sweepReason[event.reason]} · Level {event.reference.price} · <OperatorTimestamp at={event.eventTime} /></small>
        </li>)}
      </ul>
    </details>}
  </section>;
}
