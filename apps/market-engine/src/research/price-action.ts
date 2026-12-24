import { Decimal } from "decimal.js";
import type { BinanceInstrumentId, MarketCandles } from "@arbix/shared-types";
import { marketCandleStart } from "../market/candle-window.js";
import { summarizeMarketStructure } from "../market/market-structure.js";

export function priceAction(id: BinanceInstrumentId, series: MarketCandles, at: number) {
  if (series.source === "demo" || series.source === "unavailable" || series.observedAt === null || series.observedAt > at) return null;
  const end = marketCandleStart(at, series.interval);
  const bars = series.candles.filter((bar) => bar.closeTime < end && bar.closeTime < series.observedAt!).slice(-30);
  if (bars.length < 3 || bars.some((bar, i) => bar.time !== marketCandleStart(end, series.interval, i - bars.length) ||
      bar.closeTime !== marketCandleStart(end, series.interval, i - bars.length + 1) - 1)) return null;
  const last = bars.at(-1)!, prior = bars.at(-2)!;
  const structure = summarizeMarketStructure(id, { ...series, candles: bars, freshness: "fresh" }, at);
  const events = structure.events.filter((event) => event.confirmedAt <= at);
  const highs = events.filter((event) => event.kind === "SWING_HIGH").slice(-2);
  const lows = events.filter((event) => event.kind === "SWING_LOW").slice(-2);
  const trendline = (anchors: typeof events) => {
    if (anchors.length !== 2) return null;
    const [a, b] = anchors;
    if (b!.eventTime <= a!.eventTime) return null;
    const projected = new Decimal(b!.price).minus(a!.price).mul(last.time - b!.eventTime).div(b!.eventTime - a!.eventTime).plus(b!.price);
    return projected.gt(0) ? { projected: projected.toDecimalPlaces(12).toFixed(), anchors: [a!, b!] } : null;
  };
  const close = new Decimal(last.close), open = new Decimal(last.open), high = new Decimal(last.high), low = new Decimal(last.low);
  const range = high.minus(low), body = close.minus(open).abs();
  const tolerance = close.mul("0.001");
  const breakout = events.filter((event) => "direction" in event).at(-1);
  const level = breakout?.reference.price;
  const retest = breakout && level && breakout.confirmedAt <= last.time && (breakout.direction === "bullish"
    ? new Decimal(prior.close).gte(level) && low.minus(level).abs().lte(tolerance) && close.gt(level)
    : new Decimal(prior.close).lte(level) && high.minus(level).abs().lte(tolerance) && close.lt(level));
  const pattern = retest ? `${breakout!.direction} breakout retest` : range.gt(0) && body.lte(range.div(2)) &&
    Decimal.min(open, close).minus(low).gte(range.mul("0.60")) ? "lower wick rejection" :
    range.gt(0) && body.lte(range.div(2)) && high.minus(Decimal.max(open, close)).gte(range.mul("0.60")) ? "upper wick rejection" :
    breakout?.confirmedAt === last.closeTime + 1 ? `${breakout.direction} ${breakout.kind === "CHOCH" ? "reversal" : "continuation"}` : "no confirmed pattern";
  const zones = (structure.zones?.zones ?? []).filter((zone) => zone.status === "active" && zone.confirmedAt <= at);
  return { interval: series.interval, confirmedAt: last.closeTime + 1, direction: structure.direction,
    support: lows.at(-1)?.price ?? Decimal.min(...bars.slice(0, -1).map((bar) => bar.low)).toFixed(),
    resistance: highs.at(-1)?.price ?? Decimal.max(...bars.slice(0, -1).map((bar) => bar.high)).toFixed(),
    supportLine: trendline(lows), resistanceLine: trendline(highs), pattern, breakout,
    previousDay: series.interval === "1d" ? last : null,
    zones: ["fair-value-gap", "order-block", "liquidity"].flatMap((kind) => {
      const zone = zones.find((candidate) => candidate.kind === kind);
      return zone ? [zone] : [];
    }) };
}

export type PriceActionEvidence = NonNullable<ReturnType<typeof priceAction>>;

export function describePriceAction(frame: PriceActionEvidence): string {
  const day = frame.previousDay;
  const levels = day ? `Previous UTC day O ${day.open} H ${day.high} L ${day.low} C ${day.close}` :
    `Support ${frame.support} · resistance ${frame.resistance}`;
  const lines = [frame.supportLine && `trendline support ${frame.supportLine.projected}`,
    frame.resistanceLine && `trendline resistance ${frame.resistanceLine.projected}`].filter(Boolean);
  const zones = frame.zones.map((zone) => `${zone.kind} ${zone.lower}–${zone.upper}`);
  return `${frame.interval} · ${frame.direction ?? "undetermined"} · ${levels} · ${[frame.pattern, ...lines, ...zones].join(" · ")}`;
}
