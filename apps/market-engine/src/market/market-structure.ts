import { DEFAULT_STRUCTURE_SETTINGS, MARKET_STRUCTURE_VERSION, STRUCTURE_WINDOW_LIMIT, type BinanceInstrumentId,
  type MarketCandles, type MarketStructure, type PendingStructureBreak, type StructureDirection, type StructureEvent,
  type StructureSettings, type StructureSwing } from "@arbix/shared-types";
import { inspectCandleWindow, type ClosedCandle } from "./candle-window.js";

const swingLifetime = 24;
const directionLifetime = 16;
type Bias = Exclude<StructureDirection, "undetermined">;
type Watch = { swing: StructureSwing; candle: ClosedCandle; index: number; attempt?: { first: ClosedCandle; count: number } };
type Projection = Pick<MarketStructure, "status" | "direction" | "events" | "pending">;
const projections = new WeakMap<readonly ClosedCandle[], { settings: StructureSettings; value: Projection }>();

export function readStructureSettings(params: URLSearchParams): StructureSettings | null {
  const settings = { ...DEFAULT_STRUCTURE_SETTINGS };
  for (const key of ["swingLeft", "swingRight", "breakCloses"] as const) {
    const values = params.getAll(key);
    if (!values.length) continue;
    const value = Number(values[0]);
    if (values.length !== 1 || !/^\d$/.test(values[0]!) || value < 1 || value > STRUCTURE_WINDOW_LIMIT) return null;
    settings[key] = value;
  }
  return settings;
}

function beyond(watch: Watch, close: ClosedCandle["close"], side: Bias): boolean {
  return side === "bullish" ? close.gt(watch.candle.high) : close.lt(watch.candle.low);
}

function breakEvidence(watch: Watch, priorDirection: StructureDirection, direction: Bias) {
  const { first, count } = watch.attempt!;
  return { kind: priorDirection === "undetermined" || priorDirection === direction ? "BOS" as const : "CHOCH" as const,
    direction, priorDirection, eventTime: first.closeTime, price: first.close.toFixed(), reference: watch.swing, closedCount: count };
}

function project(candles: readonly ClosedCandle[], settings: StructureSettings): Projection {
  const { swingLeft, swingRight, breakCloses } = settings;
  const cached = projections.get(candles);
  if (cached?.settings.swingLeft === swingLeft && cached.settings.swingRight === swingRight &&
      cached.settings.breakCloses === breakCloses) return cached.value;
  // Only publish break labels once all possible reference and direction history is present.
  const firstPublishable = swingLeft + swingRight + swingLifetime + directionLifetime;
  const sides = ["bullish", "bearish"] as const;
  const watches: Partial<Record<Bias, Watch>> = {};
  const events: StructureEvent[] = [];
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
      watches[side] = { swing, candle: candidate, index: i };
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
    events, pending };
  projections.set(candles, { settings: { ...settings }, value });
  return value;
}

export function summarizeMarketStructure(id: BinanceInstrumentId, series: Pick<MarketCandles,
  "interval" | "candles" | "observedAt" | "source" | "freshness">, now: number,
  settings: StructureSettings = DEFAULT_STRUCTURE_SETTINGS): MarketStructure {
  const { interval, candles, observedAt, source, freshness } = series;
  const base = { version: MARKET_STRUCTURE_VERSION, id, interval, settings, source, observedAt, closedThrough: null,
    expiresAt: null, direction: null, events: [], pending: [] } as const;
  if (freshness !== "fresh") return { ...base, freshness, status: freshness };
  if (observedAt === null || !candles.length) return { ...base, freshness: "missing", status: "missing" };
  const snapshot = inspectCandleWindow(candles, interval, now, observedAt);
  if (snapshot.freshness !== "fresh") return { ...base, freshness: snapshot.freshness, status: snapshot.freshness };
  return { ...base, freshness: "fresh", closedThrough: snapshot.latest?.closeTime ?? null, expiresAt: snapshot.expiresAt,
    ...project(snapshot.window.closed, settings) };
}
