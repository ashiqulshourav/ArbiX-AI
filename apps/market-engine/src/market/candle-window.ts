import { Decimal } from "decimal.js";
import { TERMINAL_CANDLE_LIMIT, TERMINAL_CHART_MAX_AGE, type MarketDataFreshness, type TerminalCandle,
  type TerminalInterval } from "@arbix/shared-types";

const minute = 60_000;
const widths = { "1m": minute, "3m": 3 * minute, "5m": 5 * minute, "15m": 15 * minute, "1h": 60 * minute, "4h": 240 * minute,
  "1d": 1440 * minute, "1w": 10080 * minute } as const;
const monday = Date.UTC(1970, 0, 5);

export function marketCandleIndex(time: number, interval: TerminalInterval): number {
  if (interval === "1M") {
    const date = new Date(time);
    return 12 * date.getUTCFullYear() + date.getUTCMonth();
  }
  return Math.floor((time - (interval === "1w" ? monday : 0)) / widths[interval]);
}

export function marketCandleStart(time: number, interval: TerminalInterval, offset = 0): number {
  const index = marketCandleIndex(time, interval) + offset;
  if (interval === "1M") return Date.UTC(Math.floor(index / 12), index % 12, 1);
  return index * widths[interval] + (interval === "1w" ? monday : 0);
}

export interface ClosedCandle {
  time: number;
  closeTime: number;
  open: Decimal;
  close: Decimal;
  high: Decimal;
  low: Decimal;
  volume: Decimal;
}

interface CandleWindow {
  candles: readonly TerminalCandle[];
  closed: readonly ClosedCandle[];
  forming: boolean;
  gaps: number;
  valid: boolean;
}

const windows = new WeakMap<readonly TerminalCandle[], { interval: TerminalInterval; observedAt: number; window: CandleWindow }>();

function parseWindow(candles: readonly TerminalCandle[], interval: TerminalInterval, observedAt: number): CandleWindow {
  const view = candles.length > TERMINAL_CANDLE_LIMIT ? candles.slice(-TERMINAL_CANDLE_LIMIT) : candles;
  const invalid = { candles: [], closed: [], forming: false, gaps: 0, valid: false };
  const closed: ClosedCandle[] = [];
  let gaps = 0;
  let previous: number | undefined;
  try {
    for (const bar of view) {
      const index = marketCandleIndex(bar.time, interval);
      if (!Number.isSafeInteger(bar.time) || bar.time <= 0 || bar.time > observedAt ||
          bar.time !== marketCandleStart(bar.time, interval) || bar.closeTime !== marketCandleStart(bar.time, interval, 1) - 1 ||
          previous !== undefined && index <= previous) return invalid;
      if (bar.closeTime < observedAt) {
        const { time, closeTime } = bar;
        const high = new Decimal(bar.high);
        const low = new Decimal(bar.low);
        const close = new Decimal(bar.close);
        const volume = new Decimal(bar.volume);
        const open = new Decimal(bar.open);
        if (![high, low, open, close, volume].every((number) => number.isFinite()) || low.lte(0) || high.lt(low) ||
            open.lt(low) || open.gt(high) || close.lt(low) || close.gt(high) || volume.lt(0)) return invalid;
        if (previous !== undefined) gaps += index - previous - 1;
        closed.push({ time, closeTime, open, high, low, close, volume });
      }
      previous = index;
    }
  } catch {
    return invalid;
  }
  const last = view.at(-1);
  return { candles: view, closed, forming: !!last && last.closeTime >= observedAt, gaps, valid: true };
}

export function inspectCandleWindow(candles: readonly TerminalCandle[], interval: TerminalInterval, now: number, observedAt: number) {
  const cached = windows.get(candles);
  const window = cached?.interval === interval && cached.observedAt === observedAt ? cached.window : parseWindow(candles, interval, observedAt);
  if (cached?.window !== window) windows.set(candles, { interval, observedAt, window });
  const latest = window.closed.at(-1);
  const last = window.candles.at(-1);
  const currentSlot = marketCandleIndex(now, interval);
  const trailing = latest ? currentSlot - marketCandleIndex(latest.time, interval) - 1
    : last ? currentSlot - marketCandleIndex(last.time, interval) : 0;
  const missingIntervals = window.gaps + Math.max(0, trailing);
  const freshness: MarketDataFreshness = !window.valid ? "invalid" : !last ? "missing"
    : observedAt > now || now - observedAt >= TERMINAL_CHART_MAX_AGE ? "stale" : missingIntervals ? "missing" : "fresh";
  return { window, latest, missingIntervals, freshness,
    expiresAt: freshness === "fresh" ? Math.min(observedAt + TERMINAL_CHART_MAX_AGE, marketCandleStart(now, interval, 1)) : null };
}
