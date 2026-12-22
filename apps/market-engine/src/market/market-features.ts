import { Decimal } from "decimal.js";
import { TERMINAL_CANDLE_LIMIT, TERMINAL_CHART_MAX_AGE, type MarketBook, type MarketCandles, type MarketDataSource,
  type TerminalCandle, type TerminalInterval } from "@arbix/shared-types";
import { calculateBuyVwap, calculateSellVwap } from "../arbitrage/vwap-calculator.js";
import type { OrderBookSnapshot } from "../orderbook/order-book.js";

export const MARKET_DEPTH_LEVELS = 20;
export const MARKET_DETAIL_BUDGET = 2;
export const SHARED_BOOK_MAX_AGE_MS = 2_000;
export const REST_BOOK_MAX_AGE_MS = 15_000;
const minute = 60_000;
const widths = { "1m": minute, "5m": 5 * minute, "15m": 15 * minute, "1h": 60 * minute, "4h": 240 * minute,
  "1d": 1440 * minute, "1w": 10080 * minute } as const;
const monday = Date.UTC(1970, 0, 5);

function slot(time: number, interval: TerminalInterval): number {
  if (interval === "1M") {
    const date = new Date(time);
    return 12 * date.getUTCFullYear() + date.getUTCMonth();
  }
  return Math.floor((time - (interval === "1w" ? monday : 0)) / widths[interval]);
}

export function marketCandleStart(time: number, interval: TerminalInterval, offset = 0): number {
  const index = slot(time, interval) + offset;
  if (interval === "1M") return Date.UTC(Math.floor(index / 12), index % 12, 1);
  return index * widths[interval] + (interval === "1w" ? monday : 0);
}

export function summarizeCandles(candles: readonly TerminalCandle[], interval: TerminalInterval, now: number,
  observedAt: number | null, source: MarketDataSource): MarketCandles {
  const missing: MarketCandles = { interval, candles: [], source: "unavailable", observedAt: null, freshness: "missing",
    forming: false, missingIntervals: null, trend: null, movementPercent: null, volatilityPercent: null };
  if (!candles.length || observedAt === null) return missing;
  const view = candles.slice(-TERMINAL_CANDLE_LIMIT);
  const last = view.at(-1)!;
  let gaps = Math.max(0, slot(now, interval) - slot(last.time, interval));
  let previousSlot: number | undefined;
  let first: Decimal | undefined;
  let previousClose: Decimal | undefined;
  let squares = new Decimal(0);
  let returns = 0;
  for (const bar of view) {
    const index = slot(bar.time, interval);
    if (bar.time !== marketCandleStart(bar.time, interval) || bar.closeTime !== marketCandleStart(bar.time, interval, 1) - 1 ||
        bar.time > now || previousSlot !== undefined && index <= previousSlot) {
      return { ...missing, source, observedAt, freshness: "invalid" };
    }
    if (previousSlot !== undefined) gaps += index - previousSlot - 1;
    previousSlot = index;
    if (bar.closeTime >= now) continue;
    const close = new Decimal(bar.close);
    if (!close.isFinite() || close.lte(0)) return { ...missing, source, observedAt, freshness: "invalid" };
    first ??= close;
    if (previousClose) {
      squares = squares.plus(close.div(previousClose).minus(1).pow(2));
      returns++;
    }
    previousClose = close;
  }
  const movement = gaps === 0 && returns && first && previousClose ? previousClose.div(first).minus(1).mul(100) : null;
  return { interval, candles: view, source, observedAt,
    freshness: observedAt > now || now - observedAt >= TERMINAL_CHART_MAX_AGE ? "stale" : gaps ? "missing" : "fresh",
    forming: last.closeTime >= now, missingIntervals: gaps, movementPercent: movement?.toFixed(6) ?? null,
    trend: movement === null ? null : movement.gt(0) ? "up" : movement.lt(0) ? "down" : "flat",
    volatilityPercent: movement === null ? null : squares.div(returns).sqrt().mul(100).toFixed(6) };
}

export function spreadMetrics(bidValue: string, askValue: string) {
  const bid = new Decimal(bidValue);
  const ask = new Decimal(askValue);
  if (!bid.isFinite() || !ask.isFinite() || bid.lte(0) || ask.lte(bid)) return null;
  const spread = ask.minus(bid);
  return { spread: spread.toFixed(), spreadBps: spread.mul(20_000).div(ask.plus(bid)).toFixed(6) };
}

export function summarizeBook(snapshot: OrderBookSnapshot | null, observedAt: number | null, now: number,
  source: MarketDataSource, quantity: string | null, maximumAge = REST_BOOK_MAX_AGE_MS): MarketBook {
  const empty: MarketBook = { source, observedAt, freshness: observedAt === null ? "missing" : "invalid",
    bestBid: null, bestAsk: null, spread: null, spreadBps: null, bidDepth: null, askDepth: null,
    imbalance: null, sampleQuantity: quantity, buySlippageBps: null, sellSlippageBps: null, liquidity: "unavailable" };
  if (!snapshot || observedAt === null) return empty;
  const bids = snapshot.bids.slice(0, MARKET_DEPTH_LEVELS);
  const asks = snapshot.asks.slice(0, MARKET_DEPTH_LEVELS);
  const bestBid = bids[0]?.price;
  const bestAsk = asks[0]?.price;
  if (!bestBid || !bestAsk) return empty;
  const spread = spreadMetrics(bestBid, bestAsk);
  if (!spread) return empty;
  const summarizeSide = (levels: OrderBookSnapshot["bids"]) =>
    levels.reduce((total, { quantity: amount }) => total.plus(amount), new Decimal(0));
  const bid = summarizeSide(bids);
  const ask = summarizeSide(asks);
  const stale = observedAt > now || now - observedAt >= maximumAge;
  const buy = !stale && quantity ? calculateBuyVwap(asks, quantity) : null;
  const sell = !stale && quantity ? calculateSellVwap(bids, quantity) : null;
  return { ...empty, ...spread, bestBid, bestAsk, freshness: stale ? "stale" : "fresh", bidDepth: bid.toFixed(), askDepth: ask.toFixed(),
    imbalance: bid.minus(ask).div(bid.plus(ask)).toFixed(6),
    buySlippageBps: buy?.fullyFilled ? new Decimal(buy.averagePrice).div(bestAsk).minus(1).mul(10_000).toFixed(6) : null,
    sellSlippageBps: sell?.fullyFilled ? new Decimal(1).minus(new Decimal(sell.averagePrice).div(bestBid)).mul(10_000).toFixed(6) : null,
    liquidity: !buy || !sell ? "unavailable" : buy.fullyFilled && sell.fullyFilled ? "sufficient" : "insufficient" };
}
