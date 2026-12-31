import { Decimal } from "decimal.js";
import type { MarketBook, MarketCandles } from "@arbix/shared-types";
import { marketCandleStart } from "../market/candle-window.js";

export const defaultSurgeThresholds = [10, 20, 30] as const;
const horizons = [1, 5, 15] as const;
const baselineMinutes = 30;
const minuteMs = 60_000;
const bookAgeMs = 15_000;
const minimumQuoteDepth = new Decimal(100);
const minimumTurnover = new Decimal(10_000);

export function surgeThresholds(value: unknown): readonly number[] {
  if (value === undefined) return defaultSurgeThresholds;
  if (!Array.isArray(value) || value.length < 1 || value.length > 8 ||
      value.some((item) => typeof item !== "number" || !Number.isFinite(item) || item < 1 || item > 10_000) ||
      new Set(value).size !== value.length) throw new Error("Surge thresholds need 1–8 distinct percentages between 1 and 10000.");
  return [...value].sort((a, b) => a - b);
}

export interface SurgeVerdict { threshold: number | null; window: number | null; reason: string }
export interface SurgeEvidence {
  confirmedAt: number;
  expiresAt: number;
  lastChangePercent: string;
  long: SurgeVerdict;
  short: SurgeVerdict;
  context: string[];
}

export function momentumSurge(series: MarketCandles | undefined, book: MarketBook, now: number,
  thresholds: readonly number[] = defaultSurgeThresholds): SurgeEvidence | null {
  if (!series || series.interval !== "1m" || series.freshness !== "fresh" || series.source === "demo" || series.source === "unavailable" ||
      series.observedAt === null || series.observedAt > now || book.freshness !== "fresh" || book.observedAt === null ||
      book.source === "demo" || book.source === "unavailable" || book.observedAt > now || now - book.observedAt >= bookAgeMs) return null;
  const end = marketCandleStart(now, "1m");
  if (book.observedAt < end) return null;
  const needed = baselineMinutes + horizons.at(-1)!;
  const bars = series.candles.filter((bar) => bar.closeTime < end && bar.closeTime < series.observedAt!).slice(-needed);
  if (bars.length !== needed || bars.some((bar, i) => bar.time !== end - (needed - i) * minuteMs || bar.closeTime !== bar.time + minuteMs - 1)) return null;
  const values = bars.map(({ open, high, low, close, volume }) => ({ open: new Decimal(open), high: new Decimal(high),
    low: new Decimal(low), close: new Decimal(close), volume: new Decimal(volume) }));
  if (values.some((bar) => Object.values(bar).some((value) => !value.isFinite()) || bar.low.lte(0) || bar.volume.lt(0) ||
      bar.high.lt(Decimal.max(bar.open, bar.close)) || bar.low.gt(Decimal.min(bar.open, bar.close)))) return null;
  const last = values.at(-1)!;
  const turnover = (window: typeof values) => window.reduce((total, bar) => total.plus(bar.volume.mul(bar.low)), new Decimal(0));
  const sumVolume = (window: typeof values) => window.reduce((total, bar) => total.plus(bar.volume), new Decimal(0));
  const windows = horizons.map((minutes) => {
    const sample = values.slice(-minutes);
    const baseline = values.slice(-minutes - baselineMinutes, -minutes);
    const baselineVolume = sumVolume(baseline);
    const open = sample[0]!.open;
    return { minutes, open, move: last.close.div(open).minus(1).mul(100),
      high: Decimal.max(...sample.map((bar) => bar.high)), low: Decimal.min(...sample.map((bar) => bar.low)),
      ceiling: Decimal.max(...baseline.map((bar) => bar.high)), floor: Decimal.min(...baseline.map((bar) => bar.low)),
      relative: baselineVolume.gt(0) ? sumVolume(sample).mul(baselineMinutes).div(baselineVolume.mul(minutes)) : null,
      turnover: turnover(sample) };
  });
  const amount = (value: string | null) => value !== null && /^-?\d+(?:\.\d+)?$/.test(value) ? new Decimal(value) : null;
  const bid = amount(book.bestBid), ask = amount(book.bestAsk), bidDepth = amount(book.bidDepth), askDepth = amount(book.askDepth);
  const spread = amount(book.spreadBps), imbalance = amount(book.imbalance);
  const buySlippage = amount(book.buySlippageBps), sellSlippage = amount(book.sellSlippageBps);
  const sampleQuantity = amount(book.sampleQuantity);
  const liquid = book.liquidity === "sufficient" && !!bid?.gt(0) && !!ask?.gt(bid!) && !!sampleQuantity?.gt(0) &&
    sampleQuantity.mul(bid!).gte(5) && !!bidDepth?.mul(bid!).gte(minimumQuoteDepth) && !!askDepth?.mul(ask!).gte(minimumQuoteDepth);

  function assess(sign: 1 | -1): SurgeVerdict {
    const attempts = windows.map((window): SurgeVerdict => {
      const move = window.move.mul(sign);
      const threshold = thresholds.filter((level) => move.gte(level)).at(-1);
      const extreme = sign === 1 ? window.high : window.low;
      const excursion = extreme.minus(window.open).div(window.open).mul(100 * sign);
      const rejected = (reason: string): SurgeVerdict => ({ threshold: null, window: window.minutes, reason });
      if (threshold === undefined) return rejected(excursion.gte(thresholds[0]!) ? "Wick crossed the threshold without a confirming close." : "No closed surge threshold reached.");
      const breakout = sign === 1 ? window.ceiling : window.floor;
      if (last.close.minus(breakout).mul(sign).lte(0)) return rejected("Close has not broken the prior range.");
      if (last.close.minus(last.open).mul(sign).lt(0) || extreme.minus(last.close).mul(sign).gt(extreme.minus(window.open).mul(sign).div(4))) {
        return rejected("Surge is fading after the spike.");
      }
      if (!window.relative?.gte(2) || window.turnover.lt(minimumTurnover)) return rejected("Relative volume or conservative USDT turnover is too low.");
      if (!liquid) return rejected("Executable book depth is thin or unavailable.");
      if (!spread?.gte(0) || spread.gt(20)) return rejected("Executable bid-ask spread is too wide or unavailable.");
      if (!buySlippage?.gte(0) || !sellSlippage?.gte(0) || buySlippage.gt(15) || sellSlippage.gt(15) ||
          spread.plus(buySlippage).plus(sellSlippage).gt(40)) return rejected("Sampled two-leg slippage is excessive or unavailable.");
      if (!imbalance?.mul(sign).gte("0.10")) return rejected("Book imbalance does not confirm this direction.");
      const executable = (sign === 1 ? ask : bid)!;
      if (executable.minus(last.close).abs().div(last.close).mul(10_000).gt(40) || executable.minus(breakout).mul(sign).lte(0)) {
        return rejected("Executable price has run away from the close or lost the breakout.");
      }
      return { threshold, window: window.minutes, reason: `${window.minutes}m breakout confirmed at the ${threshold}% tier.` };
    });
    const qualified = attempts.filter((item) => item.threshold !== null).sort((a, b) => b.threshold! - a.threshold!);
    return qualified[0] ?? attempts.find((item) => item.reason !== "No closed surge threshold reached.") ?? attempts[0]!;
  }

  return { confirmedAt: end, expiresAt: Math.min(end + minuteMs, book.observedAt + bookAgeMs), lastChangePercent: windows[0]!.move.toFixed(),
    long: assess(1), short: assess(-1),
    context: [`Surge tiers ${thresholds.join(" / ")}% · Closed 1m bars`, ...windows.map(({ minutes, move, relative, turnover: lowerBound }) =>
      `${minutes}m ${move.toFixed(2)}% · ${relative?.toFixed(2) ?? "unavailable"}× volume · at least ${lowerBound.toFixed(2)} USDT turnover`),
      `Book spread ${book.spreadBps ?? "unavailable"} bps · imbalance ${book.imbalance ?? "unavailable"} · sample ${book.sampleQuantity ?? "unavailable"} base`,
      `Buy/sell slippage ${book.buySlippageBps ?? "unavailable"} / ${book.sellSlippageBps ?? "unavailable"} bps`] };
}
