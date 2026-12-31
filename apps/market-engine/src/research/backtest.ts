import { setImmediate } from "node:timers/promises";
import { Decimal } from "decimal.js";
import { GUARDED_RESEARCH_STRATEGIES, MOMENTUM_SURGE_STRATEGY, TERMINAL_CANDLE_LIMIT, type BinanceFuturesFee, type DirectionalResearchMetrics, type ResearchMetrics, type ResearchNewsEvent, type ResearchRun,
  type ResearchSignal, type ResearchStrategyId, type ShadowPosition } from "@arbix/shared-types";
import { closePnl, futuresFill } from "../futures/futures-paper-model.js";
import { marketCandleStart } from "../market/candle-window.js";
import { summarizeBook } from "../market/market-features.js";
import type { RecordedStep, ReplayDataset } from "./replay-input.js";
import { continueStrategy, evaluateStrategy, strategyDefinition, type StrategyVersion } from "./strategies.js";
import { replayDetail, researchBookAge, strategyFrame, type StrategyFrame } from "./strategy-evidence.js";
import { futuresTakerFee, usableFuturesFee } from "../config/futures-fees.js";
import { defaultSurgeThresholds, momentumSurge } from "./momentum-surge.js";

interface Frame { step: RecordedStep; evidence: StrategyFrame | null }
interface Holding {
  direction: 1 | -1; quantity: Decimal; entry: Decimal; margin: Decimal; funding: Decimal;
  net: Decimal; feesPaid: Decimal; stop: Decimal; target: Decimal; index: number; due: number | null;
  entryReason: string; remainingEntryFee: Decimal;
}
interface Intent { at: number; nextBar: number; direction: 1 | -1; limit: string; stop: string; target: string; reason: string }
export interface ShadowSpotBounds { maximum: string; maximumNotional: string | null }
export interface ShadowFill {
  at: number; updateId: number; action: "BUY" | "SELL"; quantity: string; price: string; fee: string;
  reason: "entry" | "stop" | "target" | "strategy" | "remainder"; realizedDelta: string; remaining: string;
}

const money = (value: Decimal) => value.toDecimalPlaces(12, Decimal.ROUND_HALF_UP).toFixed();

function simulate(dataset: ReplayDataset, strategy: ResearchStrategyId, frames: readonly Frame[], start: number, end: number,
  capital: Decimal, collect: boolean, shadow?: ShadowSpotBounds, monitor = false, version: StrategyVersion = "1", futuresFee?: BinanceFuturesFee) {
  const futures = dataset.instrumentId.startsWith("binance:usdm:");
  const fundingByTime = new Map(dataset.funding.map((item) => [item.at, item]));
  const rules = strategyDefinition(strategy, version);
  const stepSize = new Decimal(dataset.step);
  const slippage = new Decimal(dataset.slippageBps).div(10_000);
  const configured = futuresFee ? { buy: futuresFee.taker, sell: futuresFee.taker } : dataset.fees;
  if (!configured) throw new Error("Replay fee evidence is unavailable.");
  const fees = { buy: new Decimal(configured.buy), sell: new Decimal(configured.sell) };
  let cash = capital;
  let realized = new Decimal(0), tradingFees = new Decimal(0), fundingNet = new Decimal(0);
  let maxEquity = capital, drawdown = new Decimal(0), grossWins = new Decimal(0), grossLosses = new Decimal(0);
  let trades = 0, wins = 0, losses = 0;
  const totals = {
    long: { trades: 0, net: new Decimal(0), high: new Decimal(0), drawdown: new Decimal(0) },
    short: { trades: 0, net: new Decimal(0), high: new Decimal(0), drawdown: new Decimal(0) },
  };
  let pending: Intent | undefined, position: Holding | undefined;
  let exitAfter: number | undefined, latestFill = -1;
  const curve: ResearchRun["curve"] = [];
  const fills: ShadowFill[] = [];
  let latest: ResearchSignal | undefined;
  let decision = "No observation.";
  const cadence = Math.max(1, Math.ceil((end - start) / 119));
  function executable(frame: Frame, side: "buy" | "sell", quantity: Decimal, limit?: string, estimate = false) {
    const book = frame.step.book;
    const bounds = frame.step.execution ?? shadow;
    const execution = frame.step.execution;
    if (!book || !estimate && latestFill === book.updateId || frame.step.availableAt - book.observedAt >= researchBookAge) return null;
    const requested = bounds ? Decimal.min(quantity, bounds.maximum) : quantity;
    const fill = futuresFill(side === "buy" ? book.asks : book.bids, side, requested, execution?.step ?? dataset.step,
      limit === undefined ? undefined : new Decimal(limit));
    if (!fill || fill.quantity.lt(execution?.minimum ?? dataset.minimum)) return null;
    const price = fill.price.mul(new Decimal(1).plus(slippage.mul(side === "buy" ? 1 : -1)));
    const notional = price.mul(fill.quantity);
    if (bounds && (notional.lt(execution?.minNotional ?? dataset.minNotional) ||
      bounds.maximumNotional !== null && notional.gt(bounds.maximumNotional) ||
      limit !== undefined && (side === "buy" ? price.gt(limit) : price.lt(limit)))) return null;
    return { ...fill, price, notional, fee: futures ? futuresTakerFee(notional, fees[side]) : notional.mul(fees[side]), update: book.updateId };
  }
  for (let i = start; i < end; i++) {
    const current = frames[i]!;
    const { step, evidence } = current;
    const now = step.availableAt;
    if (step.newSession || step.entriesBlocked) pending = undefined;
    if (monitor) {
      latest = evaluateStrategy(strategy, dataset.instrumentId, dataset.interval, now, evidence, undefined, version);
      decision = step.entriesBlocked ? "Tape is in exit-only mode." : latest.reason;
    }
    const freshBook = step.book && now - step.book.observedAt < researchBookAge && new Decimal(step.book.asks[0]!.price).gt(step.book.bids[0]!.price);
    const mark = futures ? step.mark && now - step.mark.observedAt < researchBookAge ? new Decimal(step.mark.price) : null
      : freshBook ? new Decimal(step.book!.bids[0]!.price) : null;
    let funded = true;
    let settledFundingAt = 0;
    if (position?.due !== undefined && position.due !== null && dataset.fundingSchedule) {
      while (position.due <= now) {
        const receipt = fundingByTime.get(position.due);
        if (!receipt || receipt.availableAt > now) { funded = false; break; }
        const charge = Decimal.max(new Decimal(receipt.rate).mul(receipt.mark).mul(position.quantity).mul(-position.direction),
          Decimal.max(position.margin.plus(position.funding), 0).neg());
        cash = cash.plus(charge);
        realized = realized.plus(charge);
        fundingNet = fundingNet.plus(charge);
        position.funding = position.funding.plus(charge);
        position.net = position.net.plus(charge);
        settledFundingAt = Math.max(settledFundingAt, receipt.availableAt);
        position.due += dataset.fundingSchedule.intervalMs;
      }
    }
    const heldAtStart = !!position;
    if (position) {
      const currentPosition = position;
      const gross = mark && closePnl(position.direction === 1 ? "LONG" : "SHORT", position.entry.toFixed(), mark, position.quantity);
      const liquidation = futures && mark !== null && gross !== null && currentPosition.margin.plus(currentPosition.funding).plus(gross)
        .lte(mark.mul(currentPosition.quantity).mul(new Decimal(dataset.maintenanceRate).plus(currentPosition.direction === 1 ? fees.sell : fees.buy)));
      const stopReached = !!mark && mark.minus(position.stop).mul(position.direction).lte(0);
      const targetReached = !!mark && mark.minus(position.target).mul(position.direction).gte(0);
      const protective = stopReached || targetReached;
      const heldBars = shadow ? (step.candle.time - frames[position.index]!.step.candle.time) / 60_000 : i - position.index;
      const continuation = continueStrategy(strategy, evidence, position.direction, version);
      const follow = heldBars >= rules.maxBars || continuation === "exit" ||
        (!futures && evaluateStrategy(strategy, dataset.instrumentId, dataset.interval, now, evidence, undefined, version).side === "SELL");
      const continuingExit = exitAfter !== undefined;
      if (follow) exitAfter ??= now;
      const bookTime = step.book?.observedAt ?? 0;
      const protectionKnown = !futures || bookTime >= (step.mark?.availableAt ?? Infinity);
      if (monitor) decision = stopReached ? "Stop-loss crossed at the sampled bid." : targetReached ? "Take-profit crossed at the sampled bid." :
        heldBars >= rules.maxBars ? "Maximum holding window reached. Waiting for later executable depth." :
        exitAfter !== undefined ? "Strategy exit pending later executable depth." :
        continuation === "unavailable" ? "Continuation evidence unavailable. Holding for recorded protection." : "Holding under the strategy continuation rule.";
      if (funded && freshBook && bookTime >= settledFundingAt &&
          ((liquidation || protective) && protectionKnown || exitAfter !== undefined && bookTime > exitAfter)) {
        const fill = executable(current, position.direction === 1 ? "sell" : "buy", position.quantity);
        if (fill) {
          const fraction = fill.quantity.div(position.quantity);
          const pnl = closePnl(position.direction === 1 ? "LONG" : "SHORT", position.entry.toFixed(), fill.price, fill.quantity);
          const isolatedCap = Decimal.max(0, position.margin.plus(position.funding)).mul(fraction);
          const appliedFee = futures ? Decimal.min(fill.fee, Decimal.max(pnl.plus(isolatedCap), 0)) : fill.fee;
          const delta = (futures ? Decimal.max(pnl, isolatedCap.neg()) : pnl).minus(appliedFee);
          cash = cash.plus(futures ? delta : fill.notional.minus(appliedFee));
          realized = realized.plus(delta);
          tradingFees = tradingFees.plus(appliedFee);
          position.net = position.net.plus(delta);
          position.feesPaid = position.feesPaid.plus(appliedFee);
          position.quantity = position.quantity.minus(fill.quantity);
          position.remainingEntryFee = position.remainingEntryFee.mul(new Decimal(1).minus(fraction));
          position.margin = position.margin.mul(new Decimal(1).minus(fraction));
          position.funding = position.funding.mul(new Decimal(1).minus(fraction));
          latestFill = fill.update;
          if (monitor) decision = position.quantity.isZero() ? "Shadow position closed on recorded depth." : "Partial shadow exit. Remainder stays open.";
          if (shadow) fills.push({ at: now, updateId: fill.update, action: "SELL", quantity: fill.quantity.toFixed(),
            price: fill.price.toFixed(), fee: money(appliedFee), reason: stopReached ? "stop" : targetReached ? "target" :
              continuingExit && !follow ? "remainder" : "strategy", realizedDelta: money(delta), remaining: position.quantity.toFixed() });
          if (position.quantity.isZero()) {
            trades++;
            if (position.net.gt(0)) { wins++; grossWins = grossWins.plus(position.net); }
            if (position.net.lt(0)) { losses++; grossLosses = grossLosses.minus(position.net); }
            const side = position.direction === 1 ? totals.long : totals.short;
            side.trades++;
            side.net = side.net.plus(position.net);
            side.high = Decimal.max(side.high, side.net);
            side.drawdown = Decimal.max(side.drawdown, side.high.minus(side.net));
            position = undefined;
            exitAfter = undefined;
          } else exitAfter ??= now;
        }
      }
    } else if (pending && step.candle.time === pending.nextBar && freshBook && mark && step.book!.observedAt > pending.at &&
        (!futures || step.book!.observedAt >= step.mark!.availableAt)) {
      const { direction } = pending;
      const side = direction === 1 ? "buy" : "sell";
      const level = direction === 1 ? step.book!.asks[0]!.price : step.book!.bids[0]!.price;
      const worst = Decimal.max(pending.limit, level).mul(new Decimal(1).plus(slippage));
      const available = Decimal.min(cash, capital);
      const capped = Decimal.min(50, available.div(new Decimal(1).div(dataset.leverage).plus(fees.buy).plus(fees.sell)));
      const grid = step.execution ? new Decimal(step.execution.step) : stepSize;
      const quantity = capped.div(worst).div(grid).floor().mul(grid);
      if (monitor) decision = "Prior entry rejected by its price limit, depth, trading rules or capital and protection checks.";
      const fill = executable(current, side, quantity, pending.limit);
      if (fill && fill.notional.gte(step.execution?.minNotional ?? dataset.minNotional) && fill.price.minus(pending.stop).mul(direction).gt(0) &&
          new Decimal(pending.target).minus(fill.price).mul(direction).gt(0) &&
          mark.minus(pending.stop).mul(direction).gt(0) && new Decimal(pending.target).minus(mark).mul(direction).gt(0)) {
        const schedule = dataset.fundingSchedule;
        const margin = fill.notional.div(dataset.leverage);
        const stopPrice = new Decimal(pending.stop).mul(new Decimal(1).minus(slippage.mul(direction)));
        const exitRate = direction === 1 ? fees.sell : fees.buy;
        const closeReserve = futures ? futuresTakerFee(Decimal.max(stopPrice, pending.target, fill.price).mul(fill.quantity), exitRate)
          : stopPrice.mul(fill.quantity).mul(exitRate);
        const stopLoss = fill.price.minus(stopPrice).abs().mul(fill.quantity).plus(fill.fee).plus(closeReserve);
        if ((!futures || margin.minus(stopLoss).gt(fill.notional.mul(dataset.maintenanceRate))) &&
            margin.plus(fill.fee).plus(closeReserve).lte(available)) {
          position = { direction, entry: fill.price, quantity: fill.quantity, margin, net: fill.fee.neg(), feesPaid: fill.fee, funding: new Decimal(0),
            stop: new Decimal(pending.stop), target: new Decimal(pending.target), index: i,
            entryReason: pending.reason, remainingEntryFee: fill.fee,
            due: schedule ? schedule.anchor + (Math.floor((now - schedule.anchor) / schedule.intervalMs) + 1) * schedule.intervalMs : null };
          cash = cash.minus(futures ? fill.fee : fill.notional.plus(fill.fee));
          realized = realized.minus(fill.fee);
          tradingFees = tradingFees.plus(fill.fee);
          latestFill = fill.update;
          if (monitor) decision = "Shadow entry filled on the next recorded book.";
          if (shadow) fills.push({ at: now, updateId: fill.update, action: "BUY", quantity: fill.quantity.toFixed(),
            price: fill.price.toFixed(), fee: money(fill.fee), reason: "entry", realizedDelta: money(fill.fee.neg()),
            remaining: fill.quantity.toFixed() });
        }
      }
      pending = undefined;
    }
    if (pending && step.candle.time >= pending.nextBar) pending = undefined;
    if (!step.entriesBlocked && !heldAtStart && !position && !pending && i < end - 1) {
      const candidate = latest ?? evaluateStrategy(strategy, dataset.instrumentId, dataset.interval, now, evidence, undefined, version);
      if (candidate.entry && candidate.stop && candidate.target && candidate.side !== "SELL") pending = {
        at: now, nextBar: marketCandleStart(step.candle.time, dataset.interval, 1),
        direction: candidate.side === "SHORT" ? -1 : 1, limit: candidate.entry, stop: candidate.stop, target: candidate.target,
        reason: [rules.entryRule, ...candidate.context].join(" "),
      };
    }
    const equity = position ? mark && funded ?
      futures ? cash.plus(closePnl(position.direction === 1 ? "LONG" : "SHORT", position.entry.toFixed(), mark, position.quantity))
        .minus(futuresTakerFee(mark.mul(position.quantity), position.direction === 1 ? fees.sell : fees.buy))
        : cash.plus(mark.mul(position.quantity)) : null : cash;
    if (equity) {
      maxEquity = Decimal.max(maxEquity, equity);
      drawdown = Decimal.max(drawdown, maxEquity.minus(equity));
    }
    if (collect && ((i - start) % cadence === 0 || i === end - 1)) curve.push({ at: now, equity: equity ? money(equity) : null });
  }
  const metrics: ResearchMetrics = { trades, wins, losses, netPnl: money(realized), fees: money(tradingFees), funding: money(fundingNet),
    winRate: trades ? new Decimal(wins).div(trades).mul(100).toFixed(2) : null,
    expectancy: trades ? money(grossWins.minus(grossLosses).div(trades)) : null,
    profitFactor: grossLosses.gt(0) ? grossWins.div(grossLosses).toFixed(6) : null,
    drawdown: money(drawdown), returnOverDrawdown: drawdown.gt(0) ? realized.div(drawdown).toFixed(6) : null,
    unresolved: !!position };
  const directional = (key: keyof typeof totals): DirectionalResearchMetrics => {
    const value = totals[key];
    return { trades: value.trades, expectancy: value.trades ? money(value.net.div(value.trades)) : null,
      drawdown: money(value.drawdown), unresolved: key === "long" ? position?.direction === 1 : position?.direction === -1 };
  };
  const openShadow = shadow && position ? { quantity: position.quantity.toFixed(), entry: position.entry.toFixed(),
    stop: position.stop.toFixed(), target: position.target.toFixed() } : null;
  let openMonitor: Omit<ShadowPosition, "closedNet"> | undefined;
  if (monitor && openShadow && position && end > start) {
    const last = frames[end - 1]!;
    const book = last.step.book;
    const mark = book && last.step.availableAt - book.observedAt < researchBookAge ? new Decimal(book.bids[0]!.price) : null;
    const estimate = mark && executable(last, "sell", position.quantity, undefined, true);
    openMonitor = { ...openShadow, id: `shadow-${dataset.instrumentId.split(":")[2]}-${strategy}`,
      instrumentId: dataset.instrumentId, strategyId: strategy, enteredAt: frames[position.index]!.step.availableAt,
      entryReason: position.entryReason, mark: mark?.toFixed() ?? null, markAt: mark && book ? book.observedAt : null,
      unrealized: estimate && estimate.quantity.eq(position.quantity) ? money(estimate.notional.minus(estimate.fee)
        .minus(position.entry.mul(position.quantity)).minus(position.remainingEntryFee)) : null,
      stopDistance: mark ? money(mark.minus(position.stop)) : null, targetDistance: mark ? money(position.target.minus(mark)) : null,
      fees: money(position.feesPaid), drawdown: money(drawdown), decision };
  }
  return { metrics, curve, directions: { long: directional("long"), short: directional("short") },
    closedNetPnl: money(totals.long.net.plus(totals.short.net)), fills, openShadow, openMonitor, latest, decision };
}

async function prepareReplay(dataset: ReplayDataset, news: readonly ResearchNewsEvent[], signal: AbortSignal, progress: (count: number) => void,
  surgeThresholdsPercent?: readonly number[]) {
  const tape = dataset.depth;
  const frames: Frame[] = [];
  const coverage = { bars: tape.length, indicatorReady: 0, structureReady: 0, bookFresh: 0, completeFrames: 0 };
  const candles: RecordedStep["candle"][] = [];
  const higher: RecordedStep["candle"][] = [];
  let nextHigher = 0;
  for (const item of tape) {
    signal.throwIfAborted();
    if (item.warmup) {
      candles.length = 0;
      candles.push(...item.warmup);
    }
    candles.push(item.candle);
    if (candles.length > TERMINAL_CANDLE_LIMIT) candles.shift();
    while (dataset.context && nextHigher < dataset.context.bars.length &&
        dataset.context.bars[nextHigher]!.availableAt <= item.availableAt) {
      higher.push(dataset.context.bars[nextHigher++]!.candle);
      if (higher.length > TERMINAL_CANDLE_LIMIT) higher.shift();
    }
    const minimum = item.execution?.minimum ?? dataset.minimum;
    let sample: string | null = minimum;
    if (surgeThresholdsPercent && item.book) {
      const bid = new Decimal(item.book.bids[0]!.price), ask = new Decimal(item.book.asks[0]!.price);
      const grid = new Decimal(item.execution?.step ?? dataset.step);
      const quote = Decimal.max(5, item.execution?.minNotional ?? dataset.minNotional);
      const quantity = Decimal.max(minimum, quote.div(bid)).div(grid).ceil().mul(grid);
      const maximum = Decimal.min(20, item.execution?.maximumNotional ?? 20);
      sample = quantity.mul(ask).gt(maximum) || item.execution && quantity.gt(item.execution.maximum) ? null : quantity.toFixed();
    }
    const book = summarizeBook(item.book, item.book?.observedAt ?? null, item.availableAt, "cached", sample, researchBookAge);
    const detail = replayDetail(dataset.instrumentId, dataset.interval, [...candles], book, item.availableAt,
      dataset.context ? { interval: dataset.context.interval, candles: [...higher] } : undefined);
    const evidence = strategyFrame(detail, item.availableAt, news);
    if (evidence && surgeThresholdsPercent) evidence.surge = momentumSurge(detail.series, book, item.availableAt, surgeThresholdsPercent);
    if (detail.series.indicators?.status === "ready") coverage.indicatorReady++;
    if (detail.structure.status === "ready" && detail.structure.freshness === "fresh") coverage.structureReady++;
    if (book.freshness === "fresh") coverage.bookFresh++;
    if (evidence) coverage.completeFrames++;
    frames.push({ step: item, evidence });
    if (frames.length % 16 === 0) { progress(frames.length); await setImmediate(undefined, { signal }); }
  }
  progress(tape.length);
  signal.throwIfAborted();
  return { frames, coverage };
}

async function evaluateReplay(dataset: ReplayDataset, strategy: ResearchStrategyId, frames: readonly Frame[], capital: Decimal,
  trainPercent: number, signal: AbortSignal, bounds?: ShadowSpotBounds, version: StrategyVersion = "1", futuresFee?: BinanceFuturesFee) {
  const tape = dataset.depth;
  const pivot = Math.floor(tape.length * trainPercent / 100);
  const inSample = simulate(dataset, strategy, frames, 0, pivot, capital, false, bounds, false, version, futuresFee).metrics;
  const heldOut = simulate(dataset, strategy, frames, pivot, tape.length, capital, true, bounds, false, version, futuresFee);
  const folds: ResearchRun["folds"] = [];
  for (let i = 0; i < 3; i++) {
    await setImmediate(undefined, { signal });
    const testFrom = pivot + Math.floor((tape.length - pivot) * i / 3);
    const through = pivot + Math.floor((tape.length - pivot) * (i + 1) / 3);
    const trainFrom = Math.max(0, testFrom - pivot);
    folds.push({ trainFrom: tape[trainFrom]!.availableAt, testFrom: tape[testFrom]!.availableAt, through: tape[through - 1]!.availableAt,
      training: simulate(dataset, strategy, frames, trainFrom, testFrom, capital, false, bounds, false, version, futuresFee).metrics,
      test: simulate(dataset, strategy, frames, testFrom, through, capital, false, bounds, false, version, futuresFee).metrics });
  }
  return { inSample, outOfSample: heldOut.metrics, directions: heldOut.directions, curve: heldOut.curve, folds,
    ...(bounds && { heldOutFills: heldOut.fills, openHeldOutPosition: heldOut.openShadow }) };
}

export async function backtest(dataset: ReplayDataset, strategy: ResearchStrategyId, capital: Decimal, trainPercent: number,
  news: readonly ResearchNewsEvent[], signal: AbortSignal, progress: (count: number) => void,
  feeInput?: { selected: BinanceFuturesFee; selectedAt: number }, surgeThresholdsPercent: readonly number[] = defaultSurgeThresholds) {
  if (!capital.isFinite() || capital.lte(0) || capital.gt(50) || !Number.isInteger(trainPercent) || trainPercent < 50 || trainPercent > 80) {
    throw new Error("Replay needs 0–50 USDT and a 50–80% chronological training split.");
  }
  const futures = dataset.instrumentId.startsWith("binance:usdm:");
  if (futures && (!feeInput || !usableFuturesFee(feeInput.selected, dataset.instrumentId.slice("binance:usdm:".length), feeInput.selectedAt))) {
    throw new Error("Futures replay requires verified account rates or an explicit fee estimate.");
  }
  const surge = strategy === MOMENTUM_SURGE_STRATEGY;
  if (surge && (dataset.interval !== "1m" || !dataset.depth.some(({ book }) => book))) throw new Error("Surge replay requires a 1m dataset with recorded depth.");
  const { frames } = await prepareReplay(dataset, news, signal, progress, surge ? surgeThresholdsPercent : undefined);
  return evaluateReplay(dataset, strategy, frames, capital, trainPercent, signal, undefined, "1", futures ? feeInput?.selected : undefined);
}

/** Standalone research uses one shared evidence projection for the six fixed rules. */
export async function spotResearchReplay(dataset: ReplayDataset, signal: AbortSignal, bounds?: ShadowSpotBounds,
  heldOutDepth = false, monitor = false, compareBreakout = false) {
  if (!dataset.instrumentId.startsWith("binance:spot:") || !dataset.instrumentId.endsWith("USDT") ||
      dataset.interval !== "1m" || dataset.source !== "recorded") {
    throw new Error("The supervised research tape must be recorded Binance Spot USDT 1m.");
  }
  if (!bounds && dataset.depth.some(({ book }) => book !== null)) {
    throw new Error("Candle-only research cannot consume forward depth.");
  }
  const shadow = bounds && !heldOutDepth ? bounds : undefined;
  const { frames, coverage } = await prepareReplay(dataset, [], signal, () => {});
  const from = !shadow ? Math.floor(frames.length * dataset.trainPercent / 100)
    : frames.findIndex(({ step }) => step.book !== null);
  const capital = new Decimal(20);
  const results = [];
  const selected = GUARDED_RESEARCH_STRATEGIES.map((strategy): [ResearchStrategyId, StrategyVersion] => [strategy, "1"]);
  if (compareBreakout) selected.push(["breakout", "2"]);
  for (const [strategy, version] of selected) {
    signal.throwIfAborted();
    const decisions: Record<string, number> = {};
    for (let i = from < 0 ? frames.length : from; i < frames.length; i++) {
      const { step, evidence } = frames[i]!;
      const decision = evaluateStrategy(strategy, dataset.instrumentId, dataset.interval, step.availableAt, evidence, undefined, version);
      const key = decision.side ?? decision.reason;
      decisions[key] = (decisions[key] ?? 0) + 1;
    }
    const replay = !shadow ? await evaluateReplay(dataset, strategy, frames, capital, dataset.trainPercent, signal, bounds, version) : null;
    const forward = shadow && from >= 0 ? simulate(dataset, strategy, frames, from, frames.length, capital, false, shadow, monitor, version) : null;
    results.push({
      strategy, version, decisions, inSample: replay?.inSample ?? null,
      heldOut: replay?.outOfSample ?? null, folds: replay?.folds ?? [],
      ...(replay?.heldOutFills && { heldOutFills: replay.heldOutFills, openHeldOutPosition: replay.openHeldOutPosition }),
      shadow: forward ? { metrics: forward.metrics, closedNetPnl: forward.closedNetPnl,
        fills: forward.fills, openPosition: forward.openShadow } : null,
      ...(monitor && forward && { monitoring: { position: forward.openMonitor, latest: forward.latest, decision: forward.decision } }),
    });
  }
  return { coverage, evaluationBars: from < 0 ? 0 : frames.length - from, results };
}
