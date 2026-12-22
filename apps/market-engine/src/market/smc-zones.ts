import { Decimal } from "decimal.js";
import { DEFAULT_SMC_ZONE_SETTINGS, SMC_ZONE_LIMITS, type ConfirmedLiquiditySweep, type SmcDealingRange,
  type SmcZone, type SmcZoneSettings, type SmcZones, type StructureBreak, type StructureEvent, type StructureSwing } from "@arbix/shared-types";
import type { ClosedCandle } from "./candle-window.js";

const settingKeys = Object.keys(SMC_ZONE_LIMITS) as (keyof SmcZoneSettings)[];
type SwingPoint = { event: StructureSwing; index: number };
type ZoneState = { zone: SmcZone; lower: Decimal; upper: Decimal; index: number };
type RangeState = { range: SmcDealingRange; lower: Decimal; upper: Decimal; index: number };

export function readSmcZoneSettings(params: URLSearchParams): SmcZoneSettings | undefined | null {
  const settings = { ...DEFAULT_SMC_ZONE_SETTINGS };
  let supplied = false;
  for (const key of settingKeys) {
    const values = params.getAll(key);
    if (!values.length) continue;
    const value = Number(values[0]);
    const [min, max] = SMC_ZONE_LIMITS[key];
    if (values.length !== 1 || !/^\d{1,5}$/.test(values[0]!) || value < min || value > max) return null;
    settings[key] = value;
    supplied = true;
  }
  return supplied ? settings : undefined;
}

export function sameSmcZoneSettings(left: SmcZoneSettings, right: SmcZoneSettings): boolean {
  return settingKeys.every((key) => left[key] === right[key]);
}

function zoneEvidence(kind: SmcZone["kind"], side: SmcZone["side"], eventTime: number, confirmedAt: number,
  lower: Decimal, upper: Decimal) {
  return { id: `${kind}:${side}:${eventTime}`, eventTime, confirmedAt, lower: lower.toFixed(), upper: upper.toFixed(),
    status: "active" as const, mitigatedAt: null, endedAt: null };
}

function fairValueGap(first: ClosedCandle, middle: ClosedCandle, third: ClosedCandle, minBps: number): SmcZone | undefined {
  if (middle.close.eq(middle.open)) return;
  const bullish = middle.close.gt(middle.open);
  const side = bullish ? "bullish" : "bearish";
  const lower = bullish ? first.high : third.high;
  const upper = bullish ? third.low : first.low;
  if (!upper.gt(lower)) return;
  const distance = upper.minus(lower).mul(10_000);
  if (distance.lt(lower.mul(minBps))) return;
  return { ...zoneEvidence("fair-value-gap", side, third.time, third.closeTime + 1, lower, upper),
    kind: "fair-value-gap", side, firstCandle: first.time, middleCandle: middle.time,
    gapBps: distance.div(lower).toSignificantDigits(12).toFixed() };
}

function orderBlock(candles: readonly ClosedCandle[], crossing: number, event: StructureBreak, lookback: number): SmcZone | undefined {
  for (let i = crossing - 1; i >= Math.max(0, crossing - lookback); i--) {
    const bar = candles[i]!;
    // A source belongs to the interval between its own swing confirmation and break.
    if (bar.time < event.reference.confirmedAt) break;
    if (event.direction === "bullish" ? bar.close.lt(bar.open) : bar.close.gt(bar.open)) {
      return { ...zoneEvidence("order-block", event.direction, bar.time, event.confirmedAt, bar.low, bar.high),
        kind: "order-block", side: event.direction, break: event };
    }
  }
}

function equalSwings(prior: SwingPoint | undefined, next: SwingPoint, settings: SmcZoneSettings): boolean {
  if (!prior || next.index - prior.index > settings.swingPairBars) return false;
  const low = Decimal.min(prior.event.price, next.event.price);
  const high = Decimal.max(prior.event.price, next.event.price);
  return high.minus(low).mul(10_000).lte(low.mul(settings.equalSwingBps));
}

function liquidityZone(first: SwingPoint, second: SwingPoint): SmcZone {
  const side = second.event.kind === "SWING_HIGH" ? "upper" : "lower";
  const lower = Decimal.min(first.event.price, second.event.price);
  const upper = Decimal.max(first.event.price, second.event.price);
  const { eventTime, confirmedAt } = second.event;
  return { ...zoneEvidence("liquidity", side, eventTime, confirmedAt, lower, upper), kind: "liquidity", side,
    firstSwing: first.event, secondSwing: second.event, differenceBps: upper.minus(lower).mul(10_000).div(lower).toSignificantDigits(12).toFixed() };
}

function advanceZone(state: ZoneState, bar: ClosedCandle, index: number, expiry: number,
  sweeps: readonly ConfirmedLiquiditySweep[] | undefined): boolean {
  const { zone, lower, upper } = state;
  if (index - state.index > expiry) zone.status = "expired";
  else if (zone.side === "bullish" || zone.side === "lower" ? bar.close.lt(lower) : bar.close.gt(upper)) zone.status = "invalidated";
  if (zone.status === "expired" || zone.status === "invalidated") {
    zone.endedAt = bar.closeTime + 1;
    return false;
  }
  if (zone.status === "active") {
    const touched = zone.kind === "liquidity"
      ? sweeps?.some((sweep) => sweep.side === zone.side && sweep.reference.eventTime === zone.secondSwing.eventTime &&
        (zone.side === "upper" ? bar.high.gt(upper) : bar.low.lt(lower)))
      : bar.high.gte(lower) && bar.low.lte(upper);
    if (touched) {
      zone.status = "mitigated";
      zone.mitigatedAt = bar.closeTime + 1;
    }
  }
  return true;
}

function dealingRange(high: SwingPoint | undefined, low: SwingPoint | undefined, index: number, settings: SmcZoneSettings): RangeState | undefined {
  if (!high || !low || high.event.eventTime === low.event.eventTime || Math.abs(high.index - low.index) > settings.swingPairBars) return;
  const lower = new Decimal(low.event.price);
  const upper = new Decimal(high.event.price);
  if (!upper.gt(lower)) return;
  const midpoint = lower.plus(upper).div(2);
  const offset = upper.minus(lower).mul(settings.equilibriumBps).div(10_000);
  return { lower, upper, index, range: { lowerSwing: low.event, upperSwing: high.event,
    eventTime: Math.max(high.event.eventTime, low.event.eventTime), confirmedAt: Math.max(high.event.confirmedAt, low.event.confirmedAt),
    midpoint: midpoint.toFixed(), equilibriumLow: midpoint.minus(offset).toFixed(), equilibriumHigh: midpoint.plus(offset).toFixed(),
    status: "active", location: "equilibrium", endedAt: null } };
}

function advanceRange(state: RangeState, bar: ClosedCandle, index: number, expiry: number) {
  const { range, lower, upper } = state;
  if (range.status !== "active") return;
  const outside = bar.close.lt(lower) || bar.close.gt(upper);
  range.location = outside ? "outside" : bar.close.lt(range.equilibriumLow) ? "discount"
    : bar.close.gt(range.equilibriumHigh) ? "premium" : "equilibrium";
  if (index - state.index > expiry) range.status = "expired";
  else if (outside) range.status = "invalidated";
  if (range.status !== "active") range.endedAt = bar.closeTime + 1;
}

export function projectSmcZones(candles: readonly ClosedCandle[], events: readonly StructureEvent[],
  sweeps: readonly ConfirmedLiquiditySweep[], settings: SmcZoneSettings, swingWindow: number): SmcZones {
  const zones: SmcZone[] = [];
  let active: ZoneState[] = [];
  const swings: Partial<Record<StructureSwing["kind"], { last: SwingPoint; paired: boolean }>> = {};
  const firstPair = 2 * settings.swingPairBars + swingWindow;
  const byClose = new Map(candles.map((bar, index) => [bar.closeTime, index]));
  const sweepsByClose = new Map<number, ConfirmedLiquiditySweep[]>();
  for (const sweep of sweeps) {
    const at = sweepsByClose.get(sweep.confirmedAt);
    if (at) at.push(sweep);
    else sweepsByClose.set(sweep.confirmedAt, [sweep]);
  }
  let range: RangeState | undefined;
  let cursor = 0;
  const register = (zone: SmcZone | undefined, index: number) => {
    if (!zone) return;
    zones.push(zone);
    active.push({ zone, lower: new Decimal(zone.lower), upper: new Decimal(zone.upper), index });
  };
  for (const [index, bar] of candles.entries()) {
    const confirmedAt = bar.closeTime + 1;
    if (active.length) active = active.filter((state) => advanceZone(state, bar, index, settings.zoneExpiryBars, sweepsByClose.get(confirmedAt)));
    if (range) advanceRange(range, bar, index, settings.zoneExpiryBars);
    if (index >= 2) register(fairValueGap(candles[index - 2]!, candles[index - 1]!, bar, settings.minGapBps), index);
    let updatedSwing = false;
    while (events[cursor]?.confirmedAt === confirmedAt) {
      const event = events[cursor++]!;
      if ("direction" in event) {
        const crossing = byClose.get(event.eventTime);
        if (crossing !== undefined) register(orderBlock(candles, crossing, event, settings.blockLookback), index);
      } else {
        const prior = swings[event.kind];
        const next = { event, index };
        const paired = equalSwings(prior?.last, next, settings);
        if (prior && !prior.paired && paired && index >= firstPair) register(liquidityZone(prior.last, next), index);
        swings[event.kind] = { last: next, paired };
        updatedSwing = true;
      }
    }
    if (updatedSwing) {
      range = dealingRange(swings.SWING_HIGH?.last, swings.SWING_LOW?.last, index, settings);
      if (range) advanceRange(range, bar, index, settings.zoneExpiryBars);
    }
  }
  return { settings: { ...settings }, zones, range: range?.range ?? null };
}
