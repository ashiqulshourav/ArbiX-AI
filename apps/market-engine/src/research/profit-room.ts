import { Decimal } from "decimal.js";
import type { BinanceInstrumentId, MarketBook, MarketCandles, ResearchSignal } from "@arbix/shared-types";
import { marketCandleStart } from "../market/candle-window.js";
import type { PriceActionEvidence } from "./price-action.js";
import { stressedEntryPrice } from "../market/entry-price.js";
import { researchBars } from "./pattern-window.js";
import { structuralRewardRejection } from "./structure-entry.js";

/** Discovery can use ticker proxies. A shortlist needs actual directional participation and a two-sided book. */
export function profitRoom(minutes: MarketCandles | undefined, book: MarketBook, at: number,
  rates: { buy: string; sell: string } | undefined) {
  const bars = minutes?.interval === "1m" ? researchBars(minutes, at).slice(-45) : [];
  const end = Math.floor(at / 60000) * 60000;
  const last = bars.at(-1);
  if (!last || bars.length !== 45 || last.closed !== end || !rates || book.observedAt === null ||
      book.observedAt < end || at < book.observedAt || at - book.observedAt >= 15000 ||
      book.freshness !== "fresh" || book.liquidity !== "sufficient" || !book.bestAsk || !book.bestBid ||
      book.buySlippageBps === null || book.sellSlippageBps === null || !book.sampleQuantity) return null;
  const ask = new Decimal(book.bestAsk), bid = new Decimal(book.bestBid);
  const spread = ask.minus(bid).div(bid);
  const qty = new Decimal(book.sampleQuantity);
  if (!bid.gt(0) || !spread.gt(0) || spread.gt("0.0025") || !qty.gt(0) ||
      !book.askDepth || !book.bidDepth || Decimal.min(book.askDepth, book.bidDepth).lt(qty)) return null;
  const recent = bars.slice(-15);
  const volume = recent.reduce((s,b) => s+b.v, 0);
  const base = bars.slice(0,30).reduce((s,b) => s+b.v, 0);
  if (!(base > 0 && volume > 0) || recent.reduce((s,b) => s+b.v*b.l, 0) < 10000) return null;
  const moves = [1,3,5,15].map(n => last.c / bars.at(-1-n)!.c - 1);
  const buy = new Decimal(rates.buy), sell = new Decimal(rates.sell);
  const entrySlip = Decimal.max(3, book.buySlippageBps);
  const exitSlip = Decimal.max(3, book.sellSlippageBps);
  const friction = spread.plus(buy).plus(sell).plus(entrySlip.plus(exitSlip).div(10000));
  return { moves, relativeVolume: 2*volume/base, friction: friction.toFixed(), bid, ask,
    reject(signal: Pick<ResearchSignal,"instrumentId"|"side"|"target"|"stop"|"entry">, ratio?: import("./structure-entry.js").ExperimentalRR) {
      if (!signal.target || !signal.stop || !signal.entry) return "Missing structural plan.";
      const short = signal.side === "SHORT", sign = short ? -1 : 1;
      if (!moves.some(move => friction.lt(move * sign))) return "Directional activity below round-trip friction.";
      const spot = signal.instrumentId.startsWith("binance:spot:");
      const quote = stressedEntryPrice(short ? bid : ask, sign, short ? exitSlip : entrySlip);
      const cap = short ? Decimal.min(quote, signal.entry) : Decimal.max(quote, signal.entry);
      const net = (level: string, stress: Decimal) => {
        const out = stressedEntryPrice(new Decimal(level), short ? 1 : -1, stress);
        return out.minus(cap).mul(sign).minus(cap.mul(short ? sell : buy)).minus(out.mul(short ? buy : sell)).mul(qty);
      };
      const slip = short ? entrySlip : exitSlip;
      return structuralRewardRejection(net(signal.target, slip), net(signal.stop, Decimal.max(slip, spot ? 20 : 100)).neg(), ratio);
    } };
}

/** Necessary conditions only. No order or strategy stop is produced by this bound. */
export function structuralRoom(id: BinanceInstrumentId, room: ReturnType<typeof profitRoom>,
  frames: readonly MarketCandles[], contexts: readonly PriceActionEvidence[], at: number, tickValue?: string | null) {
  if (!room || !tickValue || !new Decimal(tickValue).gt(0)) return [];
  const tick = new Decimal(tickValue);
  const sides = id.startsWith("binance:spot:") ? ["BUY"] as const : ["LONG","SHORT"] as const;
  const current = contexts.filter(c => c.confirmedAt === marketCandleStart(at,c.interval));
  return frames.flatMap(frame => {
    const end = marketCandleStart(at, frame.interval);
    const atr = frame.indicators?.values.atr;
    if (!atr || frame.indicators?.closedThrough !== end-1 || frame.observedAt === null ||
        frame.observedAt < end || frame.observedAt > at || frame.source === "demo" || frame.source === "unavailable") return [];
    const range = frame.candles.filter(b => b.closeTime < end).slice(-21,-1);
    if (range.length < 14 || !new Decimal(atr).gt(0)) return [];
    const buffer = Decimal.max(tick, new Decimal(atr).div(10));
    return sides.flatMap(side => {
      const short = side === "SHORT", sign = short ? -1 : 1;
      const entry = short ? room.bid : room.ask;
      const levels = [short ? Decimal.min(...range.map(b=>b.low)) : Decimal.max(...range.map(b=>b.high))];
      for (const c of current) {
        levels.push(new Decimal(short ? c.support : c.resistance));
        for (const zone of c.targetZones ?? c.zones) {
          if (zone.status !== "active" || zone.confirmedAt > c.confirmedAt ||
              (zone.kind === "liquidity" ? zone.side !== (short ? "lower":"upper") : zone.side !== (short ? "bullish":"bearish"))) continue;
          levels.push(entry.gte(zone.lower) && entry.lte(zone.upper) ? entry : new Decimal(short ? zone.upper : zone.lower));
        }
      }
      const distances = levels.map(level => level.minus(entry).mul(sign)).filter(d => d.gte(0));
      if (!distances.length) return [];
      const distance = Decimal.min(...distances);
      if (distance.gt(new Decimal(atr).mul(4)) || distance.lte(buffer)) return [];
      const units = entry.plus(distance.minus(buffer).mul(sign)).div(tick);
      const target = (short ? units.ceil() : units.floor()).mul(tick);
      // Inside-spread stops cannot be executed. Use the opposite best price as an optimistic bound.
      const stop = short ? room.ask : room.bid;
      if (room.reject({instrumentId:id,side,entry:entry.toFixed(),stop:stop.toFixed(),target:target.toFixed()})) return [];
      return [{ side, interval:frame.interval, level:entry.plus(distance.mul(sign)).toFixed(),
        score:target.minus(entry).abs().div(entry).div(room.friction).toNumber() }];
    });
  }).sort((a,b)=>b.score-a.score);
}
