import { OperatorTimestamp } from "../components/operator-time";
import type { MarketStructureFrame } from "../../../../packages/shared-types/src/market-structure";
import type { SmcZone } from "../../../../packages/shared-types/src/smc-zones";
import { StatusBadge } from "../components/ui";
import { marketSourceLabel } from "./terminal-format";

export const smcLayerLabels = { structure: "Swings and breaks", sweeps: "Liquidity sweeps",
  "fair-value-gap": "Fair value gaps", "order-block": "Order blocks", liquidity: "Equal highs and lows",
  range: "Premium, discount and equilibrium", higher: "Higher-timeframe zones" } as const;
export type SmcLayers = { [Key in keyof typeof smcLayerLabels]: boolean };

export interface SmcChartBand {
  id: string;
  label: string;
  lower: string;
  upper: string;
  from: number;
  tone: "upper" | "lower" | "neutral";
}

function zoneLabel(zone: SmcZone) {
  if (zone.kind === "liquidity") return zone.side === "upper" ? "Equal highs liquidity" : "Equal lows liquidity";
  return `${zone.side === "bullish" ? "Bullish" : "Bearish"} ${zone.kind === "order-block" ? "order block" : "fair value gap"}`;
}

export function marketSmcBands(frame: MarketStructureFrame | undefined, layers: SmcLayers): SmcChartBand[] {
  if (!frame?.zones || frame.freshness !== "fresh") return [];
  const zones = frame.zones.zones.filter((zone) => layers[zone.kind] && zone.endedAt === null).slice(-12);
  const bands: SmcChartBand[] = zones.map((zone) => ({
    id: `${frame.interval}:${zone.id}`, label: `${zoneLabel(zone)} · ${frame.interval} · ${zone.status}`,
    lower: zone.lower, upper: zone.upper, from: zone.confirmedAt,
    tone: zone.side === "bullish" || zone.side === "lower" ? "lower" : "upper",
  }));
  const range = frame.zones.range;
  if (layers.range && range?.status === "active") {
    const levels = [
      ["Discount", range.lowerSwing.price, range.equilibriumLow, "lower"],
      ["Equilibrium", range.equilibriumLow, range.equilibriumHigh, "neutral"],
      ["Premium", range.equilibriumHigh, range.upperSwing.price, "upper"],
    ] as const;
    for (const [label, lower, upper, tone] of levels) bands.push({
      id: `${frame.interval}:range:${label}`, label: `${label} · ${frame.interval}`,
      lower, upper, from: range.confirmedAt, tone,
    });
  }
  return bands;
}

function zoneEvidence(zone: SmcZone) {
  if (zone.kind === "fair-value-gap") return <>{zone.gapBps} bps · First candle <OperatorTimestamp at={zone.firstCandle} /></>;
  if (zone.kind === "order-block") return <>{zone.break.kind} through {zone.break.reference.price} · First breaking close <OperatorTimestamp at={zone.break.eventTime} /></>;
  return `${zone.firstSwing.price} / ${zone.secondSwing.price} · ${zone.differenceBps} bps apart`;
}

export function SmcZonePanel({ value, expired, higher = false }: { value: MarketStructureFrame; expired: boolean; higher?: boolean }) {
  const label = higher ? "Higher-timeframe SMC" : "SMC zones";
  const freshness = expired ? "stale" : value.freshness;
  const zones = freshness === "fresh" ? value.zones : undefined;
  const range = zones?.range;
  return <section aria-label={label} className="terminal-indicators">
    <h3>{label}</h3>
    <div className="terminal-chart-key">
      <StatusBadge tone={freshness === "fresh" ? "teal" : "warning"}>{marketSourceLabel[value.source]} · {freshness}</StatusBadge>
      <span>{value.interval}</span>
      {higher && <span>Direction {freshness === "fresh" ? value.direction ?? "Unavailable" : "Unavailable"}</span>}
      {value.closedThrough !== null && <span>Closed through <OperatorTimestamp at={value.closedThrough} /></span>}
    </div>
    {!zones && <p>Zone evidence unavailable.</p>}
    {range && <p>Range {range.lowerSwing.price}–{range.upperSwing.price} · Midpoint {range.midpoint}
      {" · "}Equilibrium {range.equilibriumLow}–{range.equilibriumHigh} · {range.status}
      {range.status === "active" && ` · Price in ${range.location}`}
      <small>Confirmed <OperatorTimestamp at={range.confirmedAt} /></small>
    </p>}
    {zones && !range && <p>Dealing range unavailable.</p>}
    {zones && (["fair-value-gap", "order-block", "liquidity"] as const).map((kind) => {
      const latest = zones.zones.filter((zone) => zone.kind === kind).slice(-3).reverse();
      return <div key={kind}>
        <h4>{smcLayerLabels[kind]}</h4>
        {latest.length ? <ol className="terminal-structure-events">
          {latest.map((zone) => <li key={zone.id}>
            <strong>{zoneLabel(zone)}</strong> · {zone.lower}–{zone.upper} · {zone.status}
            <small>{zoneEvidence(zone)}</small>
            <small>Event <OperatorTimestamp at={zone.eventTime} /> · Confirmed <OperatorTimestamp at={zone.confirmedAt} /></small>
            {zone.mitigatedAt !== null && <small>Mitigated <OperatorTimestamp at={zone.mitigatedAt} /></small>}
            {zone.endedAt !== null && <small>Ended <OperatorTimestamp at={zone.endedAt} /></small>}
          </li>)}
        </ol> : <p>No confirmed zones in this window.</p>}
      </div>;
    })}
  </section>;
}
