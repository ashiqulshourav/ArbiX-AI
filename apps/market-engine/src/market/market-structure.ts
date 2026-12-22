import { Decimal } from "decimal.js";
import { DEFAULT_INDICATOR_PERIODS, DEFAULT_SMC_ZONE_SETTINGS, DEFAULT_STRUCTURE_SETTINGS, DEFAULT_SWEEP_SETTINGS, MARKET_STRUCTURE_VERSION,
  STRUCTURE_WINDOW_LIMIT, SWEEP_MAX_PENETRATION_BPS, SWEEP_MAX_VOLUME_RATIO, type BinanceInstrumentId,
  type ConfirmedLiquiditySweep, type UnconfirmedLiquiditySweep, type LiquiditySweeps,
  type MarketCandles, type MarketStructure, type PendingStructureBreak, type SmcZoneSettings, type SmcZones, type StructureDirection, type StructureEvent,
  type StructureOptions, type StructureSettings, type StructureSwing, type SweepSettings } from "@arbix/shared-types";
import { inspectCandleWindow, type ClosedCandle } from "./candle-window.js";
import { projectSmcZones, readSmcZoneSettings, sameSmcZoneSettings } from "./smc-zones.js";

const swingLifetime = 24;
const directionLifetime = 16;
type Bias = Exclude<StructureDirection, "undetermined">;
type Watch = { swing: StructureSwing; candle: ClosedCandle; pivot: number; index: number; attempt?: { first: ClosedCandle; count: number } };
type Projection = Pick<MarketStructure, "status" | "direction" | "events" | "pending"> & { sweeps: LiquiditySweeps; zones: SmcZones };
const projections = new WeakMap<readonly ClosedCandle[], { settings: StructureSettings; sweep: SweepSettings; value: Projection }>();

function readSweepLimit(params: URLSearchParams, key: string, max: number, allowZero: boolean): string | null | undefined {
  const values = params.getAll(key);
  if (!values.length) return undefined;
  if (values.length !== 1 || !/^\d{1,5}(?:\.\d{1,6})?$/.test(values[0]!)) return null;
  const amount = new Decimal(values[0]!);
  return amount.gt(max) || (!allowZero && amount.isZero()) ? null : amount.toFixed();
}

export function readStructureSettings(params: URLSearchParams): StructureOptions | null {
  const settings = { ...DEFAULT_STRUCTURE_SETTINGS };
  for (const key of ["swingLeft", "swingRight", "breakCloses"] as const) {
    const values = params.getAll(key);
    if (!values.length) continue;
    const value = Number(values[0]);
    if (values.length !== 1 || !/^\d$/.test(values[0]!) || value < 1 || value > STRUCTURE_WINDOW_LIMIT) return null;
    settings[key] = value;
  }
  const minPenetrationBps = readSweepLimit(params, "sweepMinBps", SWEEP_MAX_PENETRATION_BPS, true);
  const minVolumeRatio = readSweepLimit(params, "sweepMinVolumeRatio", SWEEP_MAX_VOLUME_RATIO, false);
  const zones = readSmcZoneSettings(params);
  if (minPenetrationBps === null || minVolumeRatio === null || zones === null) return null;
  const sweep = minPenetrationBps !== undefined || minVolumeRatio !== undefined
    ? { minPenetrationBps: minPenetrationBps ?? DEFAULT_SWEEP_SETTINGS.minPenetrationBps, minVolumeRatio: minVolumeRatio ?? null } : undefined;
  return { ...settings, ...(sweep && { sweep }), ...(zones && { zones }) };
}

function beyond(watch: Watch, close: ClosedCandle["close"], side: Bias): boolean {
  return side === "bullish" ? close.gt(watch.candle.high) : close.lt(watch.candle.low);
}

function breakEvidence(watch: Watch, priorDirection: StructureDirection, direction: Bias) {
  const { first, count } = watch.attempt!;
  return { kind: priorDirection === "undetermined" || priorDirection === direction ? "BOS" as const : "CHOCH" as const,
    direction, priorDirection, eventTime: first.closeTime, price: first.close.toFixed(), reference: watch.swing, closedCount: count };
}

function evaluateSweep(watch: Watch, candles: readonly ClosedCandle[], index: number, side: Bias,
  settings: SweepSettings): ConfirmedLiquiditySweep | UnconfirmedLiquiditySweep | undefined {
  const bar = candles[index]!;
  const upper = side === "bullish";
  const level = upper ? watch.candle.high : watch.candle.low;
  const wick = upper ? bar.high : bar.low;
  if (upper ? !wick.gt(level) || !bar.close.lt(level) : !wick.lt(level) || !bar.close.gt(level)) return;

  // The reference's pivot bounds the volume sample even after the candle cache rolls.
  const begin = Math.max(watch.pivot, index - DEFAULT_INDICATOR_PERIODS.volume);
  const samples = index - begin;
  let total = new Decimal(0);
  for (let i = begin; i < index; i++) total = total.plus(candles[i]!.volume);
  const penetration = upper ? wick.minus(level) : level.minus(wick);
  const scaledPenetration = penetration.mul(10_000);
  const evaluatedAt = bar.closeTime + 1;
  const evidence = { side: upper ? "upper" as const : "lower" as const, eventTime: bar.time, evaluatedAt, reference: watch.swing,
    wickPrice: wick.toFixed(), closePrice: bar.close.toFixed(), penetration: penetration.toFixed(),
    penetrationBps: scaledPenetration.div(level).toSignificantDigits(12).toFixed(),
    volume: { actual: bar.volume.toFixed(), samples, baseline: total.div(samples).toSignificantDigits(12).toFixed(),
      relative: total.isZero() ? null : bar.volume.mul(samples).div(total).toSignificantDigits(12).toFixed() } };
  if (scaledPenetration.lt(level.mul(settings.minPenetrationBps))) return { ...evidence, status: "rejected", reason: "penetration-below-minimum" };
  if (settings.minVolumeRatio !== null) {
    if (total.isZero()) return { ...evidence, status: "provisional", reason: "volume-unavailable" };
    if (bar.volume.mul(samples).lt(total.mul(settings.minVolumeRatio))) return { ...evidence, status: "rejected", reason: "volume-below-minimum" };
  }
  return { ...evidence, status: "confirmed", confirmedAt: evaluatedAt };
}

function project(candles: readonly ClosedCandle[], settings: StructureSettings, sweep: SweepSettings, zones: SmcZoneSettings): Projection {
  const { swingLeft, swingRight, breakCloses } = settings;
  const cached = projections.get(candles);
  if (cached?.settings.swingLeft === swingLeft && cached.settings.swingRight === swingRight &&
      cached.settings.breakCloses === breakCloses && cached.sweep.minPenetrationBps === sweep.minPenetrationBps &&
      cached.sweep.minVolumeRatio === sweep.minVolumeRatio && sameSmcZoneSettings(cached.value.zones.settings, zones)) return cached.value;
  // Only publish break labels once all possible reference and direction history is present.
  const firstPublishable = swingLeft + swingRight + swingLifetime + directionLifetime;
  const sides = ["bullish", "bearish"] as const;
  const watches: Partial<Record<Bias, Watch>> = {};
  const events: StructureEvent[] = [];
  const confirmed: ConfirmedLiquiditySweep[] = [];
  const candidates: UnconfirmedLiquiditySweep[] = [];
  let lastBreak: { side: Bias; index: number } | undefined;
  const directionAt = (index: number): StructureDirection =>
    lastBreak && index - lastBreak.index <= directionLifetime ? lastBreak.side : "undetermined";

  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i]!;
    for (const side of sides) {
      const watch = watches[side];
      if (!watch) continue;
      if (i - watch.index > swingLifetime) {
        delete watches[side];
        continue;
      }
      const sweepEvent = evaluateSweep(watch, candles, i, side, sweep);
      if (sweepEvent?.status === "confirmed") confirmed.push(sweepEvent);
      else if (sweepEvent) candidates.push(sweepEvent);
      if (!beyond(watch, bar.close, side)) {
        watch.attempt = undefined;
        continue;
      }
      if (watch.attempt) watch.attempt.count++;
      else if (i + breakCloses - 1 - watch.index <= swingLifetime && !beyond(watch, candles[i - 1]!.close, side)) {
        watch.attempt = { first: bar, count: 1 };
      }
      if (watch.attempt?.count !== breakCloses) continue;
      if (i >= firstPublishable) {
        events.push({ ...breakEvidence(watch, directionAt(i), side), status: "confirmed", confirmedAt: bar.closeTime + 1 });
      }
      lastBreak = { side, index: i };
      delete watches[side];
    }

    const pivot = i - swingRight;
    if (pivot < swingLeft) continue;
    const candidate = candles[pivot]!;
    let high = true;
    let low = true;
    for (let peer = pivot - swingLeft; peer <= i && (high || low); peer++) {
      if (peer === pivot) continue;
      const other = candles[peer]!;
      high = high && candidate.high.gt(other.high);
      low = low && candidate.low.lt(other.low);
    }
    for (const side of sides) {
      if (side === "bullish" ? !high : !low) continue;
      const swing: StructureSwing = { kind: side === "bullish" ? "SWING_HIGH" : "SWING_LOW", status: "confirmed",
        eventTime: candidate.time, confirmedAt: bar.closeTime + 1, price: (side === "bullish" ? candidate.high : candidate.low).toFixed() };
      events.push(swing);
      watches[side] = { swing, candle: candidate, pivot, index: i };
    }
  }

  const last = candles.length - 1;
  const ready = last >= firstPublishable;
  const pending: PendingStructureBreak[] = [];
  if (ready) for (const side of sides) {
    const watch = watches[side];
    if (watch?.attempt) pending.push({ ...breakEvidence(watch, directionAt(last), side), status: "unconfirmed", confirmedAt: null });
  }
  const value: Projection = { status: ready ? "ready" : "insufficient-history", direction: ready ? directionAt(last) : null,
    events, pending, sweeps: { settings: { ...sweep }, confirmed, candidates },
    zones: projectSmcZones(candles, events, confirmed, zones, swingLeft + swingRight) };
  projections.set(candles, { settings: { ...settings }, sweep: value.sweeps.settings, value });
  return value;
}

export function summarizeMarketStructure(id: BinanceInstrumentId, series: Pick<MarketCandles,
  "interval" | "candles" | "observedAt" | "source" | "freshness">, now: number,
  options: StructureOptions = DEFAULT_STRUCTURE_SETTINGS): MarketStructure {
  const { interval, candles, observedAt, source, freshness } = series;
  const { sweep = DEFAULT_SWEEP_SETTINGS, zones = DEFAULT_SMC_ZONE_SETTINGS, ...settings } = options;
  const base = { version: MARKET_STRUCTURE_VERSION, id, interval, settings, source, observedAt, closedThrough: null,
    expiresAt: null, direction: null, events: [], pending: [], sweeps: { settings: sweep, confirmed: [], candidates: [] },
    zones: { settings: zones, zones: [], range: null } } as const;
  if (freshness !== "fresh") return { ...base, freshness, status: freshness };
  if (observedAt === null || !candles.length) return { ...base, freshness: "missing", status: "missing" };
  const snapshot = inspectCandleWindow(candles, interval, now, observedAt);
  if (snapshot.freshness !== "fresh") return { ...base, freshness: snapshot.freshness, status: snapshot.freshness };
  return { ...base, freshness: "fresh", closedThrough: snapshot.latest?.closeTime ?? null, expiresAt: snapshot.expiresAt,
    ...project(snapshot.window.closed, settings, sweep, zones) };
}
