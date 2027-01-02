import type { MarketStructure, SmcZone } from "@arbix/shared-types";
import { directionOf, scaleAt, volumeRatio, type Bar, type Direction, type PatternState } from "./pattern-window.js";

type Model = "choch-displacement-poi" | "sweep-order-block" | "inducement-lower-order-block" | "bos-breaker";
type Anchor = { model: Model; direction: Direction; at: number; zone?: SmcZone };
export type SmcSetup = { model: Model; direction: Direction; state: PatternState; observedAt: number; stateAt: number;
  displacementAt: number | null; retestAt: number | null; confirmedAt: number | null; zone: { id: string; lower: string; upper: string } | null;
  invalidation: string | null; failedBreaker: boolean };

const directional = (zone: SmcZone, side: Direction) => zone.kind !== "liquidity" && zone.side === side;
const usable = (zone: SmcZone, at: number) => zone.confirmedAt <= at && (zone.endedAt === null || zone.endedAt > at);
const descending = (a: SmcZone, b: SmcZone) => b.confirmedAt - a.confirmedAt;

function advance(bars: readonly Bar[], anchor: Anchor, zones: readonly SmcZone[]): SmcSetup | null {
  const first = bars.findIndex(({ closed }) => closed === anchor.at);
  if (first < 0) return null;
  const sign = anchor.direction === "bullish" ? 1 : -1;
  const { at, direction, model } = anchor;
  const out: SmcSetup = { model, direction, observedAt: at, stateAt: at, state: "observed", zone: null,
    invalidation: null, displacementAt: null, retestAt: null, confirmedAt: null, failedBreaker: false };
  let zone: SmcZone | undefined;
  function select(available: SmcZone, time: number) {
    zone = available;
    Object.assign(out, { zone: { id: zone.id, lower: zone.lower, upper: zone.upper }, invalidation: sign > 0 ? zone.lower : zone.upper,
      state: "awaiting-pullback", stateAt: time });
  }
  if (anchor.zone) select(anchor.zone, at);
  for (let i = first + 1; i < bars.length && i <= first + 12; i++) {
    const bar = bars[i]!;
    const atr = scaleAt(bars, i);
    if (!atr) continue;
    if (!zone) {
      if (model === "choch-displacement-poi" && out.displacementAt === null) {
        if ((bar.c - bar.o) * sign < atr * 1.25 || (volumeRatio(bars, i) ?? 0) < 1.2) continue;
        out.displacementAt = bar.closed;
      }
      const after = out.displacementAt ?? at + 1;
      const candidate = zones.find((z) => directional(z, direction) && usable(z, bar.closed) &&
        z.confirmedAt >= after && (model !== "inducement-lower-order-block" || z.kind === "order-block"));
      if (candidate) select(candidate, bar.closed);
      continue;
    }
    if ((bar.c - Number(out.invalidation)) * sign < 0 ||
        (model !== "bos-breaker" && zone.endedAt !== null && zone.endedAt <= bar.closed && zone.status === "invalidated")) {
      return { ...out, state: "invalidated", stateAt: bar.closed, failedBreaker: model === "bos-breaker" };
    }
    if (model !== "bos-breaker" && zone.status === "expired" && zone.endedAt !== null && zone.endedAt <= bar.closed &&
        out.state !== "confirmed") return { ...out, state: "expired", stateAt: bar.closed };
    if (out.state === "awaiting-pullback" && bar.h >= Number(zone.lower) && bar.l <= Number(zone.upper)) {
      Object.assign(out, { state: "retest", retestAt: bar.closed, stateAt: bar.closed });
    } else if (out.state === "retest" && (bar.c - Number(sign > 0 ? zone.upper : zone.lower)) * sign >= atr * 0.15 &&
        (bar.c - bar.o) * sign >= atr * 0.3) {
      Object.assign(out, { state: "confirmed", confirmedAt: bar.closed, stateAt: bar.closed });
    }
  }
  return bars.length - 1 > first + 12 ? { ...out, state: "expired", stateAt: bars[first + 13]!.closed } : out;
}

export function smcSetups(bars: readonly Bar[], structure: MarketStructure, intermediate?: MarketStructure): SmcSetup[] {
  const last = bars.at(-1);
  if (!last || structure.closedThrough !== last.closed - 1 || structure.freshness !== "fresh") return [];
  const zones = [...structure.zones?.zones ?? []].sort(descending);
  const anchors: Anchor[] = [];
  for (const event of structure.events) {
    if (!("direction" in event) || event.confirmedAt > last.closed) continue;
    const { direction, confirmedAt: at } = event;
    if (event.kind === "CHOCH") anchors.push({ model: "choch-displacement-poi", direction, at });
    else {
      const breaker = zones.find((z) => z.kind === "order-block" && z.side !== direction && z.status === "invalidated" &&
        z.endedAt !== null && z.endedAt >= event.eventTime && z.endedAt <= at && z.confirmedAt < z.endedAt &&
        (direction === "bullish" ? Number(event.price) > Number(z.upper) : Number(event.price) < Number(z.lower)));
      if (breaker) anchors.push({ model: "bos-breaker", direction, at, zone: breaker });
    }
  }
  for (const sweep of structure.sweeps?.confirmed ?? []) {
    const { confirmedAt: at } = sweep;
    if (at > last.closed) continue;
    const direction = directionOf(sweep.side === "lower" ? 1 : -1);
    const price = Number(sweep.wickPrice);
    const block = zones.find((z) => z.kind === "order-block" && directional(z, direction) && usable(z, at) &&
      price >= Number(z.lower) && price <= Number(z.upper));
    if (block) anchors.push({ model: "sweep-order-block", direction, at, zone: block });
    if (intermediate?.id !== structure.id) continue;
    const known = intermediate.events.filter(({ confirmedAt }) => confirmedAt < at);
    const parentBreak = known.filter((event) => "direction" in event).at(-1);
    const lower = known.filter(({ kind }) => kind === "SWING_LOW").at(-1);
    const upper = known.filter(({ kind }) => kind === "SWING_HIGH").at(-1);
    // A micro swing is internal only if the sweep leaves a confirmed parent range intact.
    if (parentBreak && parentBreak.direction === direction && lower && upper && price > Number(lower.price) && price < Number(upper.price)) {
      anchors.push({ model: "inducement-lower-order-block", direction, at });
    }
  }
  return anchors.sort((a, b) => b.at - a.at).slice(0, 12).flatMap((anchor) => {
    const setup = advance(bars, anchor, zones);
    return setup ? [setup] : [];
  }).slice(0, 8);
}
