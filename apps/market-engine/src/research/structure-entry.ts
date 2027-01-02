import { Decimal } from "decimal.js";
import type { MarketStructure, ResearchSignal, TerminalInterval } from "@arbix/shared-types";
import { marketCandleStart } from "../market/candle-window.js";
import { fastEntryLimit, legalEntryLimit } from "../market/entry-price.js";
import type { PriceActionEvidence, threeMinuteSwings } from "./price-action.js";
import type { StrategyFrame } from "./strategy-evidence.js";

export const minimumStructuralRewardRisk = new Decimal("1.25");
const structuralMinNet = new Decimal("0.01");

type Level = { price: string; source: string };
export type ShadowLevels = {
  extremes: { interval: TerminalInterval; confirmedAt: number; high: string; low: string }[];
  setup: { high: string; low: string };
  invalidation?: number;
};

export function structuralEntry(signal: ResearchSignal, frame: StrategyFrame | null, contexts: readonly PriceActionEvidence[],
  structure: MarketStructure | undefined, tickValue: string | null,
  expanded?: { invalidation?: number; threeMinute?: ReturnType<typeof threeMinuteSwings>; shadow?: ShadowLevels;
    exitModel?: import("./experimental-exits.js").ExitModel }): ResearchSignal {
  if (!frame || signal.decision !== "conditional" || signal.side === "SELL" || !signal.entry || !signal.stop) return signal;
  const reject = (reason: string): ResearchSignal => ({ ...signal, decision: "abstain", side: null, entry: null, stop: null,
    target: null, rank: null, expectedNet: null, reason });
  if (!tickValue) return reject("Exchange tick is unavailable for structural protection.");
  const tick = new Decimal(tickValue);
  if (!tick.isFinite() || !tick.gt(0)) return reject("Volatility or the exchange tick is unavailable.");
  const sign = signal.side === "SHORT" ? -1 : 1;
  const quote = new Decimal(signal.entry);
  if (!quote.isFinite() || !quote.gt(0)) return reject("Executable entry quote is unavailable.");
  if (!quote.eq(legalEntryLimit(quote, tick, sign))) return reject("Executable entry quote is off the exchange price tick.");
  const reference = signal.strategyId === "momentum-surge" && frame.surge?.lastPrice ? new Decimal(frame.surge.lastPrice) : frame.price;
  const drift = Decimal.min(50, Decimal.max(10, frame.atrBps.div(2)));
  if (quote.minus(reference).abs().div(reference).mul(10_000).gt(drift)) return reject("Executable entry has drifted from the confirming close.");
  const entry = frame.fastVolume ? fastEntryLimit(quote, tick, sign) : quote;
  if (!entry.gt(0) || [quote, reference].some((value) => entry.minus(value).abs().div(value).mul(10_000).gt(drift))) {
    return reject("Stressed entry and exchange tick exceed the confirmed drift band.");
  }
  const atr = frame.price.mul(frame.atrBps).div(10_000);
  if (!atr.gt(0) || !tick.gt(0)) return reject("Volatility or the exchange tick is unavailable.");
  const model = expanded?.exitModel;
  if (model && model !== "Structural") {
    if (!frame.experiment || !atr.isFinite() || frame.confirmedAt !== marketCandleStart(frame.at, frame.interval))
      return reject("ATR protection requires the current closed experimental frame.");
    // Freeze both levels at confirmation. Never widen the original strategy risk envelope.
    const target = legalEntryLimit(entry.plus(atr.mul(3 * sign)), tick, sign);
    const desired = entry.minus(atr.mul(1.5 * sign));
    const stressedBound = entry.mul(signal.stop).div(quote);
    const limit = sign === 1 ? Decimal.max(desired, signal.stop, stressedBound) : Decimal.min(desired, signal.stop, stressedBound);
    const stop = legalEntryLimit(limit, tick, sign === 1 ? -1 : 1);
    if (target.lte(0) || target.minus(entry).mul(sign).lte(0) || stop.lte(0) ||
        stop.minus(sign === 1 ? frame.book.bid : frame.book.ask).mul(sign).gte(0))
      return reject("ATR protection is outside the executable price grid.");
    return { ...signal, entry: entry.toFixed(), stop: stop.toFixed(), target: target.toFixed(),
      entryPolicy: { version: frame.fastVolume ? "fast-volume-v1" : "structure-activity-v2",
        reference: reference.toFixed(), driftBps: drift.toFixed(), targetSource: model + " 3x closed ATR",
        ...(frame.fastVolume && { quote: quote.toFixed() }) },
      context: [...signal.context, model + " ATR " + atr.toFixed() + ", stop capped at 1.5 ATR and strategy limit"] };
  }
  const candidates: Level[] = [{ price: (sign === 1 ? frame.rangeHigh : frame.rangeLow).toFixed(), source: "Closed range" }];
  const shadow = expanded?.shadow;
  for (const bar of shadow?.extremes ?? []) {
    if (bar.confirmedAt !== marketCandleStart(frame.at, bar.interval)) continue;
    candidates.push({ price: sign === 1 ? bar.high : bar.low, source: `${bar.interval} previous ${sign === 1 ? "high" : "low"}` });
  }
  const fresh = contexts.filter((context) => context.confirmedAt === marketCandleStart(frame.at, context.interval));
  for (const c of fresh) {
    // In shadow, micro pivots time entries. Active liquidity pools and opposing zones still block a farther target.
    if (shadow && c.interval === "1m") {
      for (const zone of c.targetZones ?? c.zones) addZone(zone, c.confirmedAt, "1m SMC");
      continue;
    }
    candidates.push({ price: sign === 1 ? c.resistance : c.support, source: `${c.interval} ${sign === 1 ? "resistance" : "support"}` });
    if (!shadow && c.previousDay) candidates.push(...[c.previousDay.high, c.previousDay.low, c.previousDay.close]
      .map((value) => ({ price: value, source: "Previous UTC day" })));
    if (!expanded) continue;
    const line = sign === 1 ? c.resistanceLine : c.supportLine;
    if (line && line.anchors.every(({ confirmedAt }) => confirmedAt <= c.confirmedAt)) {
      candidates.push({ price: line.projected, source: `${c.interval} confirmed trendline` });
    }
    for (const price of (sign === 1 ? c.swings?.highs : c.swings?.lows) ?? []) {
      candidates.push({ price, source: `${c.interval} confirmed swing` });
    }
    for (const zone of c.targetZones ?? c.zones) addZone(zone, c.confirmedAt, `${c.interval} SMC`);
  }
  const three = expanded?.threeMinute;
  if (three && three.confirmedAt === Math.floor(frame.at / 180_000) * 180_000) {
    for (const price of sign === 1 ? three.highs : three.lows) candidates.push({ price, source: "3m confirmed swing" });
  }
  function addZone(zone: NonNullable<MarketStructure["zones"]>["zones"][number], confirmedThrough: number, source: string) {
    if (zone.status !== "active" || zone.confirmedAt > confirmedThrough) return;
    if (zone.kind === "liquidity" ? zone.side !== (sign === 1 ? "upper" : "lower") : zone.side !== (sign === 1 ? "bearish" : "bullish")) return;
    // A zone already containing the entry is the nearest obstacle on that side.
    if (expanded && entry.gte(zone.lower) && entry.lte(zone.upper)) {
      candidates.push({ price: entry.toFixed(), source: `${source} ${zone.kind}` });
    } else candidates.push({ price: sign === 1 ? zone.lower : zone.upper, source: `${source} ${zone.kind}` });
  }
  if (structure?.id === frame.id && structure.interval === frame.interval && structure.closedThrough === frame.confirmedAt - 1 &&
      structure.freshness === "fresh" && (structure.expiresAt ?? 0) > frame.at) {
    for (const zone of structure.zones?.zones ?? []) addZone(zone, frame.at, "SMC");
  }
  const barrier = candidates.map((level) => ({ ...level, distance: new Decimal(level.price).minus(entry).mul(sign) }))
    .filter(({ distance }) => distance.gt(0) || expanded && distance.isZero()).sort((a, b) => a.distance.cmp(b.distance))[0];
  if (!barrier) return reject("No confirmed structural level ahead of entry.");
  if (barrier.distance.gt(atr.mul(4))) return reject("Nearest confirmed level exceeds the four-ATR target envelope.");
  const buffer = Decimal.max(tick, atr.div(10));
  const raw = new Decimal(barrier.price).minus(buffer.mul(sign)).div(tick);
  const target = (sign === 1 ? raw.floor() : raw.ceil()).mul(tick);
  const primary = fresh.find((c) => c.interval === frame.interval);
  if (frame.experiment && !primary && expanded?.invalidation === undefined) return reject("Missing confirmed structural invalidation.");
  const anchor = primary && (sign === 1 ? primary.support : primary.resistance);
  let stop = anchor !== undefined ? new Decimal(anchor).minus(buffer.mul(sign)) : new Decimal(signal.stop);
  if (frame.experiment && expanded?.invalidation === undefined && stop.minus(signal.stop).mul(sign).lt(0))
    return reject("Structural invalidation exceeds the strategy stop distance.");
  if (expanded?.invalidation !== undefined) {
    const rawStop = new Decimal(expanded.invalidation).minus(buffer.mul(sign)).div(tick);
    stop = (sign === 1 ? rawStop.floor() : rawStop.ceil()).mul(tick);
    if (stop.minus(signal.stop).mul(sign).lt(0)) return reject("Structural invalidation exceeds the strategy stop distance.");
  }
  if (shadow) {
    // Keep the invalidation fixed between books. If the pivot exceeds the strategy limit, try the setup wick.
    if (shadow.invalidation !== undefined || !primary || stop.minus(signal.stop).mul(sign).lt(0)) {
      const wick = shadow.invalidation ?? (sign === 1 ? shadow.setup.low : shadow.setup.high);
      stop = new Decimal(wick).minus(buffer.mul(sign));
    }
    if (stop.minus(signal.stop).mul(sign).lt(0)) return reject("Structural invalidation exceeds the strategy stop distance.");
  }
  const stopUnits = (sign === 1 ? Decimal.max(signal.stop, stop) : Decimal.min(signal.stop, stop)).div(tick);
  const boundedStop = (sign === 1 ? stopUnits.ceil() : stopUnits.floor()).mul(tick);
  if (!target.gt(0) || target.minus(entry).mul(sign).lte(0)) return reject("Volatility-buffered structural target is at or behind entry.");
  if (!boundedStop.gt(0) || boundedStop.minus(sign === 1 ? frame.book.bid : frame.book.ask).mul(sign).gte(0)) {
    return reject("Structural stop is outside the executable protective range.");
  }
  return { ...signal, entry: entry.toFixed(), stop: boundedStop.toFixed(), target: target.toFixed(),
    entryPolicy: { version: frame.fastVolume ? "fast-volume-v1" : expanded ? "structure-activity-v2" : "structure-activity-v1",
      reference: reference.toFixed(), driftBps: drift.toFixed(), targetSource: barrier.source,
      ...(frame.fastVolume && { quote: quote.toFixed() }) },
    context: [...signal.context, `${barrier.source} ${barrier.price} · Volatility-buffered target ${target.toFixed()}`] };
}

export type ExperimentalRR = "0.75" | "1.0" | "1.25";
export function credibleStructuralReward(net: Decimal, stressedLoss: Decimal, ratio?: ExperimentalRR): boolean {
  return structuralRewardRejection(net, stressedLoss, ratio) === null;
}

export function structuralRewardRejection(net: Decimal, stressedLoss: Decimal, ratio?: ExperimentalRR) {
  if (!net.isFinite() || net.lt(structuralMinNet)) return "Net target below 0.01 USDT or unavailable";
  if (!stressedLoss.isFinite() || !stressedLoss.gt(0)) return "Non-positive or unavailable stressed loss estimate";
  const threshold = ratio === "0.75" || ratio === "1.0" ? ratio : minimumStructuralRewardRisk;
  return net.lt(stressedLoss.mul(threshold)) ? "Net reward-to-stressed-risk below " + threshold : null;
}

export function insideEntryBand(signal: Pick<ResearchSignal, "entryPolicy" | "entry">, price: Decimal): boolean {
  const policy = signal.entryPolicy;
  if (!policy || !signal.entry) return false;
  return [policy.reference, policy.quote ?? signal.entry].every((value) => price.minus(value).abs().div(value).mul(10_000).lte(policy.driftBps));
}
