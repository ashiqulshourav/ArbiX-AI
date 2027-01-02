import { Decimal } from "decimal.js";
import type { MarketBook, MarketCandles } from "@arbix/shared-types";
import { marketCandleStart } from "../market/candle-window.js";
import { activityMinutes } from "../market/market-activity.js";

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

export interface SurgeVerdict { threshold: number | null; window: number | null; reason: string;
  setup?: "continuation" | "pullback" | "rejection"; boundary?: string }
export interface SurgeEvidence {
  confirmedAt: number;
  expiresAt: number;
  lastChangePercent: string;
  lastPrice?: string;
  long: SurgeVerdict;
  short: SurgeVerdict;
  context: string[];
}
export type SurgeMissing = "closed-candles" | "post-close-depth";
type SurgeAssessment = { evidence: SurgeEvidence; missing: null } | { evidence: null; missing: SurgeMissing };
export const surgeMissingReason = (missing: SurgeMissing) => missing === "closed-candles"
  ? "Fresh contiguous closed 1m candles are unavailable for surge research."
  : "Fresh post-close executable depth is unavailable for surge research.";

export function assessMomentumSurge(series: MarketCandles | undefined, book: MarketBook, now: number,
  thresholds: readonly number[] = defaultSurgeThresholds, revised = false, fast = false, windowMinutes?: "1m" | "3m" | "5m"): SurgeAssessment {
  const candlesMissing = { evidence: null, missing: "closed-candles" } as const;
  if (!series || series.interval !== "1m" || series.freshness !== "fresh" || series.source === "demo" || series.source === "unavailable" ||
      series.observedAt === null || series.observedAt > now || fast && !series.indicators?.values) return candlesMissing;
  const end = marketCandleStart(now, "1m");
  const windowsToCheck = fast ? windowMinutes ? [Number.parseInt(windowMinutes, 10)] : [1, 3, 5] : revised ? activityMinutes : horizons;
  const needed = baselineMinutes + windowsToCheck.at(-1)!;
  const bars = series.candles.filter((bar) => bar.closeTime < end && bar.closeTime < series.observedAt!).slice(-(needed + Number(revised)));
  if (bars.length < needed || bars.some((bar, i) => bar.time !== end - (bars.length - i) * minuteMs || bar.closeTime !== bar.time + minuteMs - 1)) return candlesMissing;
  const values = bars.map(({ open, high, low, close, volume }) => ({ open: new Decimal(open), high: new Decimal(high),
    low: new Decimal(low), close: new Decimal(close), volume: new Decimal(volume) }));
  if (values.some((bar) => Object.values(bar).some((value) => !value.isFinite()) || bar.low.lte(0) || bar.volume.lt(0) ||
      bar.high.lt(Decimal.max(bar.open, bar.close)) || bar.low.gt(Decimal.min(bar.open, bar.close)))) return candlesMissing;
  if (book.freshness !== "fresh" || book.observedAt === null || book.source === "demo" || book.source === "unavailable" ||
      book.observedAt < end || book.observedAt > now || now - book.observedAt >= bookAgeMs || !book.bestBid || !book.bestAsk ||
      fast && !book.spreadBps) return { evidence: null, missing: "post-close-depth" };
  if (fast) {
    // The impulse must clear two prior ATRs and four executable spreads.
    const prior = values.slice(-16, -1);
    const range = prior.slice(1).reduce((sum, { high, low }, i) => {
      const close = prior[i]!.close;
      return sum.plus(Decimal.max(high.minus(low), high.minus(close).abs(), low.minus(close).abs()));
    }, new Decimal(0));
    const reference = prior.at(-1)!.close;
    if (range.lte(0) || reference.lte(0)) return candlesMissing;
    thresholds = [Decimal.max(range.div(14).div(reference).mul(200), new Decimal(book.spreadBps!).div(25))
      .toDecimalPlaces(4, Decimal.ROUND_UP).toNumber()];
  }
  const last = values.at(-1)!;
  const turnover = (window: typeof values) => window.reduce((total, bar) => total.plus(bar.volume.mul(bar.low)), new Decimal(0));
  const sumVolume = (window: typeof values) => window.reduce((total, bar) => total.plus(bar.volume), new Decimal(0));
  const windowsFor = (data: typeof values, prior: boolean) => windowsToCheck.map((minutes) => {
    const sample = data.slice(-minutes);
    const baseline = data.slice(-minutes - baselineMinutes, -minutes);
    const baselineVolume = sumVolume(baseline);
    const open = sample[0]!.open;
    const close = sample.at(-1)!.close;
    return { minutes, open, close, prior, move: close.div(open).minus(1).mul(100),
      high: Decimal.max(...sample.map((bar) => bar.high)), low: Decimal.min(...sample.map((bar) => bar.low)),
      ceiling: Decimal.max(...baseline.map((bar) => bar.high)), floor: Decimal.min(...baseline.map((bar) => bar.low)),
      relative: baselineVolume.gt(0) ? sumVolume(sample).mul(baselineMinutes).div(baselineVolume.mul(minutes)) : null,
      turnover: turnover(sample) };
  });
  const windows = windowsFor(values, false);
  const priorWindows = revised && values.length > needed ? windowsFor(values.slice(0, -1), true) : [];
  const amount = (value: string | null) => value !== null && /^-?\d+(?:\.\d+)?$/.test(value) ? new Decimal(value) : null;
  const bid = amount(book.bestBid), ask = amount(book.bestAsk), bidDepth = amount(book.bidDepth), askDepth = amount(book.askDepth);
  const spread = amount(book.spreadBps), imbalance = amount(book.imbalance);
  const buySlippage = amount(book.buySlippageBps), sellSlippage = amount(book.sellSlippageBps);
  const sampleQuantity = amount(book.sampleQuantity);
  const liquid = book.liquidity === "sufficient" && !!bid?.gt(0) && !!ask?.gt(bid!) && !!sampleQuantity?.gt(0) &&
    sampleQuantity.mul(bid!).gte(5) && !!bidDepth?.mul(bid!).gte(minimumQuoteDepth) && !!askDepth?.mul(ask!).gte(minimumQuoteDepth);

  function assess(sign: 1 | -1): SurgeVerdict {
    const attempts = [...windows, ...priorWindows].map((window): SurgeVerdict => {
      const move = window.move.mul(sign);
      const threshold = thresholds.filter((level) => move.gte(level)).at(-1);
      const extreme = sign === 1 ? window.high : window.low;
      const excursion = extreme.minus(window.open).div(window.open).mul(100 * sign);
      const rejected = (reason: string): SurgeVerdict => ({ threshold: null, window: window.minutes, reason });
      if (threshold === undefined) return rejected(excursion.gte(thresholds[0]!) ? "Wick crossed the threshold without a confirming close." : "No closed surge threshold reached.");
      const breakout = sign === 1 ? window.ceiling : window.floor;
      if (last.close.minus(breakout).mul(sign).lte(0)) return rejected("Close has not broken the prior range.");
      if (last.close.minus(last.open).mul(sign).lt(0) || extreme.minus(window.close).mul(sign).gt(extreme.minus(window.open).mul(sign).div(4))) {
        return rejected("Surge is fading after the spike.");
      }
      const retest = sign === 1 ? last.low : last.high;
      if (window.prior && (window.close.minus(breakout).mul(sign).lte(0) ||
          retest.minus(window.open).mul(sign).lt(window.close.minus(window.open).mul(sign).div(2)) ||
          window.close.minus(retest).mul(sign).lt(window.close.minus(window.open).mul(sign).div(10)))) {
        return rejected("No defended pullback within the impulse range.");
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
      const setup = !window.prior ? "continuation" : retest.minus(breakout).mul(sign).lte(0) ? "rejection" : "pullback";
      if (fast && setup === "rejection") return rejected("Pullback did not defend the broken level.");
      return { threshold, window: window.minutes, reason: revised ? `${window.minutes}m ${setup} confirmed at the ${threshold}% surge tier.` :
        `${window.minutes}m breakout confirmed at the ${threshold}% tier.`, ...(revised && { setup, boundary: breakout.toFixed() }) };
    });
    const qualified = attempts.filter((item) => item.threshold !== null).sort((a, b) => b.threshold! - a.threshold! ||
      Number(a.setup === "continuation") - Number(b.setup === "continuation"));
    return qualified[0] ?? attempts.find((item) => item.reason !== "No closed surge threshold reached.") ?? attempts[0]!;
  }

  return { missing: null, evidence: { confirmedAt: end, expiresAt: Math.min(end + minuteMs, book.observedAt + bookAgeMs), lastChangePercent: windows[0]!.move.toFixed(),
    ...(revised && { lastPrice: last.close.toFixed() }),
    long: assess(1), short: assess(-1),
    context: [`Surge tiers ${thresholds.join(" / ")}% · Closed 1m bars`, ...windows.map(({ minutes, move, relative, turnover: lowerBound }) =>
      `${minutes}m ${move.toFixed(2)}% · ${relative?.toFixed(2) ?? "unavailable"}× volume · at least ${lowerBound.toFixed(2)} USDT turnover`),
      `Book spread ${book.spreadBps ?? "unavailable"} bps · imbalance ${book.imbalance ?? "unavailable"} · sample ${book.sampleQuantity ?? "unavailable"} base`,
      `Buy/sell slippage ${book.buySlippageBps ?? "unavailable"} / ${book.sellSlippageBps ?? "unavailable"} bps`] } };
}

export function momentumSurge(series: MarketCandles | undefined, book: MarketBook, now: number,
  thresholds: readonly number[] = defaultSurgeThresholds, revised = false): SurgeEvidence | null {
  return assessMomentumSurge(series, book, now, thresholds, revised).evidence;
}

export function fastVolumeSurge(series: MarketCandles | undefined, book: MarketBook, now: number): SurgeEvidence | null {
  return assessMomentumSurge(series, book, now, undefined, true, true).evidence;
}
