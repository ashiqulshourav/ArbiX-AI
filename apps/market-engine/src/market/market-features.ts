import { Decimal } from "decimal.js";
import { type IndicatorPeriods, type MarketBook, type MarketCandles, type MarketDataSource,
  type TerminalCandle, type TerminalInterval } from "@arbix/shared-types";
import { calculateBuyVwap, calculateSellVwap } from "../arbitrage/vwap-calculator.js";
import type { OrderBookSnapshot } from "../orderbook/order-book.js";
import { inspectCandleWindow } from "./candle-window.js";
import { summarizeIndicators } from "./technical-indicators.js";
export { marketCandleStart } from "./candle-window.js";

export const MARKET_DEPTH_LEVELS = 20;
export const MARKET_DETAIL_BUDGET = 2;
export const SHARED_BOOK_MAX_AGE_MS = 2_000;
export const REST_BOOK_MAX_AGE_MS = 15_000;

export function summarizeCandles(candles: readonly TerminalCandle[], interval: TerminalInterval, now: number,
  observedAt: number | null, source: MarketDataSource, periods?: IndicatorPeriods): MarketCandles {
  const indicators = summarizeIndicators(candles, interval, now, observedAt, source, periods);
  const missing: MarketCandles = { interval, candles: [], source: "unavailable", observedAt: null, freshness: "missing",
    forming: false, missingIntervals: null, trend: null, movementPercent: null, volatilityPercent: null, indicators };
  if (!candles.length || observedAt === null) return missing;
  const { window, freshness, missingIntervals } = inspectCandleWindow(candles, interval, now, observedAt);
  if (!window.valid) return { ...missing, source, observedAt, freshness };
  const { closed } = window;
  const returns = Math.max(0, closed.length - 1);
  let squares = new Decimal(0);
  const movement = missingIntervals === 0 && returns > 0 ? closed.at(-1)!.close.div(closed[0]!.close).minus(1).mul(100) : null;
  if (movement !== null) {
    for (let i = 1; i < closed.length; i++) squares = squares.plus(closed[i]!.close.div(closed[i - 1]!.close).minus(1).pow(2));
  }
  return { interval, candles: window.candles, source, observedAt, freshness, forming: window.forming, missingIntervals,
    movementPercent: movement?.toFixed(6) ?? null, trend: movement === null ? null : movement.gt(0) ? "up" : movement.lt(0) ? "down" : "flat",
    volatilityPercent: movement === null ? null : squares.div(returns).sqrt().mul(100).toFixed(6), indicators };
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
