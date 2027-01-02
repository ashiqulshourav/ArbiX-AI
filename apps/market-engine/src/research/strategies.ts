import { Decimal } from "decimal.js";
import { MOMENTUM_SURGE_STRATEGY, RESEARCH_STRATEGIES, type BinanceInstrumentId, type DirectionalResearchMetrics, type ResearchSignal,
  type ResearchStrategy, type ResearchStrategyId, type TerminalInterval } from "@arbix/shared-types";
import { invalidatesNews, type StrategyFrame } from "./strategy-evidence.js";

type Direction = 1 | -1;
type Rule = ResearchStrategy & {
  entry(frame: StrategyFrame): Direction | null;
  hold(frame: StrategyFrame, direction: Direction): boolean;
};

function signal(up: boolean, down: boolean): Direction | null { return up === down ? null : up ? 1 : -1; }
const adequateVolume = (frame: StrategyFrame) => frame.volume.gte(1);

const rules: Record<ResearchStrategyId, Rule> = {
  "trend-following": { id: "trend-following", version: "1", label: "Trend following",
    entryRule: "Regime, EMA slope and close vs EMA agree.", continuationRule: "Close remains on its directional side of EMA.",
    stopBps: 100, targetBps: 200, maxBars: 16,
    entry: (f) => signal(f.regime === "BULLISH_TREND" && f.slope.gt(0) && f.price.gt(f.ema),
      f.regime === "BEARISH_TREND" && f.slope.lt(0) && f.price.lt(f.ema)),
    hold: (f, d) => f.price.minus(f.ema).mul(d).gt(0) },
  "mean-reversion": { id: "mean-reversion", version: "1", label: "Mean reversion",
    entryRule: "Sideways regime, RSI at 30/70 and close outside the mean.", continuationRule: "Exit at SMA or when the sideways regime ends.",
    stopBps: 80, targetBps: 125, maxBars: 10,
    entry: (f) => f.regime === "SIDEWAYS" ? signal(f.rsi.lte(30) && f.price.lt(f.sma), f.rsi.gte(70) && f.price.gt(f.sma)) : null,
    hold: (f, d) => f.regime === "SIDEWAYS" && f.price.minus(f.sma).mul(d).lt(0) },
  breakout: { id: "breakout", version: "1", label: "Breakout",
    entryRule: "Closed price breaks the prior range on at least 1× relative volume.", continuationRule: "Keep while the directional EMA slope holds.",
    stopBps: 120, targetBps: 240, maxBars: 14,
    entry: (f) => adequateVolume(f) ? signal(f.price.gt(f.rangeHigh), f.price.lt(f.rangeLow)) : null,
    hold: (f, d) => f.slope.mul(d).gt(0) },
  momentum: { id: "momentum", version: "1", label: "Momentum",
    entryRule: "Five-bar return reaches 60 bps with volume and directional book imbalance.", continuationRule: "Exit when momentum reverses.",
    stopBps: 95, targetBps: 180, maxBars: 10,
    entry: (f) => adequateVolume(f) ? signal(f.changeBps.gte(60) && f.book.imbalance.gte("0.10"),
      f.changeBps.lte(-60) && f.book.imbalance.lte("-0.10")) : null,
    hold: (f, d) => f.changeBps.mul(d).gt(0) },
  [MOMENTUM_SURGE_STRATEGY]: { id: MOMENTUM_SURGE_STRATEGY, version: "1", label: "Momentum Surge & High-Volume Breakout",
    researchOnly: true, stopBps: 160, targetBps: 320, maxBars: 10,
    entryRule: "A closed 1m, 5m or 15m surge breaks the prior range with volume, turnover and executable liquidity confirmation.",
    continuationRule: "Exit a research position when the latest closed minute reverses against it.",
    entry: (f) => signal(f.surge?.long.threshold != null, f.surge?.short.threshold != null),
    hold: (f, d) => new Decimal(f.surge!.lastChangePercent).mul(d).gte(0) },
  volatility: { id: "volatility", version: "1", label: "Volatility expansion",
    entryRule: "Normalized ATR is 100–400 bps with RSI, slope and return in agreement.", continuationRule: "Exit when ATR or directional slope fails.",
    stopBps: 160, targetBps: 320, maxBars: 12,
    entry: (f) => f.atrBps.gte(100) && f.atrBps.lte(400) ?
      signal(f.changeBps.gt(80) && f.slope.gt(0) && f.rsi.gt(55), f.changeBps.lt(-80) && f.slope.lt(0) && f.rsi.lt(45)) : null,
    hold: (f, d) => f.atrBps.gte(60) && f.atrBps.lte(400) && f.slope.mul(d).gt(0) },
  smc: { id: "smc", version: "1", label: "SMC confirmation",
    entryRule: "New confirmed break, sweep or zone with compatible structure and dealing range.", continuationRule: "Exit on opposing confirmed structure or event.",
    stopBps: 120, targetBps: 230, maxBars: 16,
    entry: (f) => signal(f.smcSide === "bullish" && f.structure !== "bearish" && f.dealingLocation !== "premium",
      f.smcSide === "bearish" && f.structure !== "bullish" && f.dealingLocation !== "discount"),
    hold: (f, d) => { const against = d === 1 ? "bearish" : "bullish"; return f.structure !== against && f.smcSide !== against; } },
};

export const researchStrategies: ResearchStrategy[] = RESEARCH_STRATEGIES.map((id) => {
  const { entry, hold, ...definition } = rules[id];
  return definition;
});
export type StrategyVersion = "1" | "2";
const breakoutV2: Rule = { ...rules.breakout, version: "2", label: "Breakout with ATR confirmation",
  entryRule: "Confirmed range break by more than a quarter ATR, directional EMA slope and at least 1× relative volume.",
  entry: (frame) => {
    const cushion = frame.price.mul(frame.atrBps).div(40_000);
    return adequateVolume(frame) ? signal(frame.slope.gt(0) && frame.price.minus(frame.rangeHigh).gt(cushion),
      frame.slope.lt(0) && frame.rangeLow.minus(frame.price).gt(cushion)) : null;
  } };
export const strategyDefinition = (id: ResearchStrategyId, version: StrategyVersion = "1") =>
  id === "breakout" && version === "2" ? breakoutV2 : rules[id];

export function evaluateStrategy(id: ResearchStrategyId, instrumentId: BinanceInstrumentId, interval: TerminalInterval,
  at: number, frame: StrategyFrame | null, verified?: { long: DirectionalResearchMetrics; short: DirectionalResearchMetrics },
  version: StrategyVersion = "1"): ResearchSignal {
  const rule = strategyDefinition(id, version);
  const base: ResearchSignal = { instrumentId, interval, strategyId: id, version: rule.version, at, confirmedAt: null,
    side: null, entry: null, stop: null, target: null, expectedNet: null, rank: null, decision: "abstain",
    reason: "Closed candles or executable book evidence unavailable.", context: [] };
  if (!instrumentId.endsWith("USDT")) return { ...base, reason: "Paper capital and cost rules require a USDT quote." };
  if (!frame || frame.id !== instrumentId || frame.interval !== interval || frame.at > at || frame.validUntil <= at) return base;
  base.confirmedAt = frame.confirmedAt;
  const { book } = frame;
  base.context = [frame.regime, `ATR ${frame.atrBps.toFixed(2)} bps`, `Relative volume ${frame.volume.toFixed(2)}×`,
    `Spread ${book.spread.toFixed(2)} bps`, `Book imbalance ${book.imbalance.toFixed(2)}`];
  if (frame.smcEvidence) base.context.push(frame.smcEvidence);
  if (frame.dealingLocation) base.context.push(`SMC range ${frame.dealingLocation}`);
  if (frame.news.length) base.context.push(`${frame.news.length} verified news items in scope`);
  const surge = id === MOMENTUM_SURGE_STRATEGY ? frame.surge : undefined;
  if (id === MOMENTUM_SURGE_STRATEGY) {
    if (!surge || surge.confirmedAt > at || surge.expiresAt <= at) return { ...base, reason: "Fresh contiguous closed 1m candles and executable depth are required for surge research." };
    base.confirmedAt = surge.confirmedAt;
    base.expiresAt = Math.min(frame.validUntil, surge.expiresAt);
    base.context = [...surge.context, `Upside: ${surge.long.reason}`, `Downside: ${surge.short.reason}`];
  }
  if (book.spread.gt(30) || Decimal.min(book.bidDepth.mul(book.bid), book.askDepth.mul(book.ask)).lt(20)) {
    return { ...base, reason: "Spread or visible executable depth is outside policy." };
  }
  const direction = !frame.experiment || id === "breakout" ? rule.entry(frame)
    : id === "momentum" && frame.fastVolume ? signal(
        frame.experiment.momentum?.direction === 1 && frame.surge?.long.setup === "continuation",
        frame.experiment.momentum?.direction === -1 && frame.surge?.short.setup === "continuation")
    : id === "momentum" ? frame.volume.gt(1) && frame.changeBps.mul(frame.slope).gt(0) && frame.experiment.momentum?.direction === rule.entry(frame) ? rule.entry(frame) : null
    : id === "mean-reversion" || id === "smc" || id === "trend-following" ? frame.experiment[id]?.direction ?? null : null;
  if (direction === null) return { ...base, reason: surge ? "No directional surge passed confirmation and execution-quality checks." : "Technical entry conditions were not met." };
  if (invalidatesNews(frame, direction)) return { ...base, reason: "Verified adverse news blocks this direction." };
  // An experimentally confirmed range rejection or sweep can be counter-trend.
  const reversal = frame.experiment && (id === "mean-reversion" || id === "smc");
  if (!reversal && frame.higherDirection === (direction === 1 ? "bearish" : "bullish")) {
    return { ...base, reason: "Available higher-timeframe evidence opposes the setup." };
  }
  const spot = frame.id.startsWith("binance:spot:");
  const side = direction === 1 ? (spot ? "BUY" : "LONG") : (spot ? "SELL" : "SHORT");
  const entry = direction === 1 ? frame.book.ask : frame.book.bid;
  const protective = (riskBps: number) => entry.mul(new Decimal(1).plus(new Decimal(riskBps * direction).div(10_000))).toFixed();
  const measured = direction === 1 ? verified?.long : verified?.short;
  const distinct = !rule.researchOnly && measured && !measured.unresolved && measured.trades >= 10 && measured.expectancy !== null
    && new Decimal(measured.expectancy).gt(0) && side !== "SELL";
  const rank = distinct ? new Decimal(measured!.expectancy!).div(Decimal.max("0.01", measured!.drawdown)).toFixed(8) : null;
  return { ...base, decision: "conditional", side, entry: entry.toFixed(),
    stop: side === "SELL" ? null : protective(-rule.stopBps),
    target: side === "SELL" ? null : protective(rule.targetBps),
    reason: surge ? `Research only. ${(direction === 1 ? surge.long : surge.short).reason}${side === "SELL" ? " Spot inventory exit only." : ""}` :
      side === "SELL" ? "Spot inventory exit only." : distinct ? "Positive held-out expectancy. Operator review required." :
      "Technical setup only. Eligible held-out performance unavailable.",
    expectedNet: distinct ? measured!.expectancy : null, rank };
}

export function continueStrategy(id: ResearchStrategyId, frame: StrategyFrame | null, direction: Direction,
  version: StrategyVersion = "1"): "hold" | "exit" | "unavailable" {
  const result = continuationCheck(id, frame, direction, version);
  return result === "hold" || result === "unavailable" ? result : "exit";
}

export function continuationCheck(id: ResearchStrategyId, frame: StrategyFrame | null, direction: Direction,
  version: StrategyVersion = "1"): "hold" | "rule-failed" | "news-veto" | "unavailable" {
  if (!frame) return "unavailable";
  if (id === MOMENTUM_SURGE_STRATEGY && !frame.surge) return "unavailable";
  if (frame.experiment && id === "mean-reversion"
      ? frame.price.minus(frame.rangeHigh.plus(frame.rangeLow).div(2)).mul(direction).gte(0)
      : !strategyDefinition(id, version).hold(frame, direction)) return "rule-failed";
  return invalidatesNews(frame, direction) ? "news-veto" : "hold";
}
