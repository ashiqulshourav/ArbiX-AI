import { Decimal } from "decimal.js";
import { RESEARCH_STRATEGIES, type PatternShadowView, type ResearchSignal } from "@arbix/shared-types";
import type { SpotFeeRecord } from "../config/spot-fee-config.js";
import type { BinanceMarketIntelligence } from "../market/binance-market-intelligence.js";
import { entryBookOnTick, stressedEntryPrice } from "../market/entry-price.js";
import { summarizeBook } from "../market/market-features.js";
import { futuresFill } from "../futures/futures-paper-model.js";
import { sharedQuantityGrid } from "../market/quantity-grid.js";
import { fastVolumeSurge, momentumSurge } from "./momentum-surge.js";
import { priceAction } from "./price-action.js";
import { alignedShadowSeries, shadowTriggers, triggerAtQuote, type ShadowTrigger } from "./shadow-structure.js";
import { marketCandleStart } from "../market/candle-window.js";
import { strategyFrame } from "./strategy-evidence.js";
import { classifyMarketRegime } from "../market/market-regime.js";
import { summarizeMarketStructure } from "../market/market-structure.js";
import { evaluateStrategy } from "./strategies.js";
import { insideEntryBand, structuralEntry, structuralRewardRejection } from "./structure-entry.js";
import { patternSupport, topDownPatterns, type PatternFrameCache } from "./top-down-patterns.js";
import type { BinanceCatalogueInstrument } from "@arbix/shared-types";

export type ShadowSample = NonNullable<Awaited<ReturnType<BinanceMarketIntelligence["samplePatternShadow"]>>>;
export type ShadowSide = PatternShadowView["sides"][number]["side"];
export const shadowSides = ["BUY", "LONG", "SHORT"] as const;
const variants = ["baseline", "assisted"] as const;
type Variant = typeof variants[number];
type Rate = { taker: string; asset: "base" | "quote"; decimals: number };
const futureFee = (taker: string): Rate => ({ taker, asset: "quote", decimals: 12 });
type Fees = { source: string; buy: Rate; sell: Rate };
type Plan = { signal: ResearchSignal; side: ShadowSide; support: boolean; opposing: boolean; assisted: boolean; comparison: string;
  trigger: { minute: number | null; threeMinutes: number | null; directionConfirmed: boolean; depthAt: number; entry?: ShadowTrigger } };
type Quote = { qty: Decimal; price: Decimal; cash: Decimal; base: Decimal; fee: Decimal; feeAsset: Rate["asset"] };
const direction = (side: ShadowSide) => side === "SHORT" ? -1 : 1;
const gridFor = (rules: BinanceCatalogueInstrument["rules"]) => sharedQuantityGrid([{ quantityStepSize: rules.quantityStep ?? undefined,
  marketQuantityStepSize: rules.marketQuantityStep ?? undefined, minQuantity: rules.minQuantity ?? undefined,
  marketMinQuantity: rules.marketMinQuantity ?? undefined, maxQuantity: rules.maxQuantity ?? undefined,
  marketMaxQuantity: rules.marketMaxQuantity ?? undefined }]);

export function patternComparison(support: boolean, opposing: boolean, micro: boolean) {
  return !micro ? "Waiting for aligned closed 1m and 3m evidence." : opposing && !support ? "Confirmed opposing pattern with no supporting pattern." :
    support ? "Supporting pattern confirmed." : "No directional pattern veto.";
}

export function shadowObservation(row: BinanceCatalogueInstrument, sample: ShadowSample, spotFee?: SpotFeeRecord,
  futuresFee?: { taker: string; source: string }, cache?: PatternFrameCache) {
  const { at, depth, detail } = sample;
  const series = sample.series.flatMap((input) => alignedShadowSeries(input, at) ?? []);
  const grid = gridFor(row.rules);
  const bid = depth.bids[0]?.price;
  const minimum = row.rules.marketMinNotional;
  const amount = grid && bid && minimum ? Decimal.max(grid.minimum, Decimal.max(5, minimum).div(bid)).div(grid.step).ceil().mul(grid.step) : null;
  const sampled = amount && (!grid?.maximum || amount.lte(grid.maximum)) && depth.asks[0] && amount.mul(depth.asks[0].price).lte(20)
    ? amount.toFixed() : null;
  const book = summarizeBook(depth, depth.observedAt, at, "cached", sampled, 15_000);
  const patterns = topDownPatterns(row.id, series, at, book, cache);
  const minute = patterns.frames.find(({ interval }) => interval === "1m");
  const three = patterns.frames.find(({ interval }) => interval === "3m");
  const micro = !!minute && !!three && !!patterns.book && depth.observedAt >= minute.confirmedAt;
  const fees: Fees | undefined = row.product === "spot" ? spotFee && { source: spotFee.source, buy: spotFee.buy, sell: spotFee.sell } :
    futuresFee && { source: futuresFee.source, buy: futureFee(futuresFee.taker), sell: futureFee(futuresFee.taker) };
  const plans: Plan[] = [];
  const abstentions: { interval: string; strategy: string; reason: string }[] = [];
  const minutes = series.find((frame) => frame.interval === "1m");
  const triggers = shadowTriggers(minutes, at);
  const contexts = series.flatMap((input) => {
    const evaluated = sample.contexts.find((context) => context.interval === input.interval &&
      context.confirmedAt === marketCandleStart(at, input.interval)) ?? priceAction(row.id, input, input.observedAt);
    return evaluated ? [evaluated] : [];
  });
  const extremes = series.flatMap((input) => {
    if (!["1d", "4h", "1h"].includes(input.interval)) return [];
    const bar = input.candles.find(c => c.closeTime === input.indicators.closedThrough);
    return bar ? [{ interval: input.interval, confirmedAt: bar.closeTime + 1, high: bar.high, low: bar.low }] : [];
  });
  const higher = contexts.filter(({ interval }) => interval === "1d" || interval === "4h" || interval === "1h");
  const up = higher.filter(({ direction }) => direction === "bullish").length;
  const down = higher.filter(({ direction }) => direction === "bearish").length;
  for (const interval of ["1m", "5m", "15m"] as const) {
    const fast = interval === "1m";
    const input = series.find(item => item.interval === interval);
    const strategies = fast ? ["momentum-surge"] as const : RESEARCH_STRATEGIES;
    if (!input || depth.observedAt < marketCandleStart(at, interval)) {
      for (const strategy of strategies) abstentions.push({ interval, strategy,
        reason: !input ? "Aligned closed candles unavailable." : "Post-close executable book unavailable." });
      continue;
    }
    const structure = summarizeMarketStructure(row.id, input, input.observedAt);
    const setup = input.candles.find(c => c.closeTime === input.indicators.closedThrough)!;
    const detailFrame = { id: row.id, series: input, book, regime: classifyMarketRegime(row.id, interval, input.indicators, at),
      structure: { ...structure, expiresAt: input.indicators.expiresAt } };
    const frame = strategyFrame(detailFrame, at, []);
    if (frame) {
      frame.higherDirection = up >= 2 && up > down ? "bullish" : down >= 2 && down > up ? "bearish" : null;
      frame.surge = fast ? fastVolumeSurge(minutes, book, at) : momentumSurge(minutes, book, at, undefined, true);
    }
    for (const strategy of strategies) {
      const decision = evaluateStrategy(strategy, row.id, input.interval, at, frame);
      const short = decision.side === "SHORT";
      const entry = micro && decision.entry && decision.confirmedAt !== null
        ? triggerAtQuote(short ? triggers.down : triggers.up, short ? -1 : 1, decision.confirmedAt, new Decimal(decision.entry)) : undefined;
      const signal = structuralEntry(decision, frame && { ...frame, fastVolume: true }, contexts, detailFrame.structure, row.rules.priceTick,
        { shadow: { extremes, setup, invalidation: entry?.invalidation } });
      if (entry?.kind === "pullback" && signal.entry && new Decimal(signal.entry).minus(entry.level).mul(short ? -1 : 1).gte(0)) {
        abstentions.push({ interval, strategy, reason: "Stressed entry gives up the pullback improvement." });
        continue;
      }
      if (!frame || !signal.side || signal.side === "SELL" || !signal.entryPolicy || signal.confirmedAt === null || !higher.length) {
        abstentions.push({ interval: input.interval, strategy, reason: signal.side === "SELL" ? "Spot inventory exit only." :
          signal.side && !higher.length ? "Higher timeframe evidence unavailable." : signal.reason });
        continue;
      }
      const side = signal.side;
      signal.expiresAt = Math.min(signal.expiresAt ?? Infinity, frame.validUntil, entry ?
        entry.confirmedAt + (entry.interval === "1m" ? 60_000 : 180_000) : Infinity);
      const bias = side === "SHORT" ? "bearish" : "bullish";
      const support = patternSupport(patterns, bias, strategy);
      const opposing = patternSupport(patterns, bias === "bullish" ? "bearish" : "bullish", strategy);
      plans.push({ signal, side, support, opposing, assisted: micro && (!opposing || support), comparison: patternComparison(support, opposing, micro),
        trigger: { entry, minute: minute?.confirmedAt ?? null, threeMinutes: three?.confirmedAt ?? null, depthAt: depth.observedAt,
          directionConfirmed: micro && [minute.changeBps, three.changeBps].some((move) => move * direction(side) > 0) } });
    }
  }
  return { id: row.id, at, depth, patterns, levels: contexts.map(({ interval, confirmedAt, support, resistance }) =>
    ({ interval, confirmedAt, support, resistance })), plans, abstentions, fees: fees ?? null, derivatives: detail.derivatives ?? null, rules: row.rules };
}

export type Observation = ReturnType<typeof shadowObservation>;
type Holding = { qty: Decimal; cash: Decimal; fundingAt: number | null; stop: Decimal; target: Decimal; at: number; signal: ResearchSignal };
type Trial = { pending?: Plan & { at: number }; holding?: Holding; attemptedAt?: number; seen: number; closes: number; net: Decimal };

function confirmation(plan: Plan) {
  return plan.trigger.entry?.confirmedAt ?? plan.signal.confirmedAt ?? 0;
}

function sameSetup(first: Plan, next: Plan) {
  const a = first.signal, b = next.signal;
  const trigger = first.trigger.entry, current = next.trigger.entry;
  return a.strategyId === b.strategyId && a.version === b.version && a.interval === b.interval &&
    a.confirmedAt === b.confirmedAt && a.target === b.target && a.stop === b.stop &&
    a.entryPolicy?.targetSource === b.entryPolicy?.targetSource && trigger?.confirmedAt === current?.confirmedAt &&
    trigger?.kind === current?.kind && trigger?.interval === current?.interval &&
    trigger?.level === current?.level && trigger?.invalidation === current?.invalidation;
}
type ComparisonEvent = { side: ShadowSide; variant: Variant; reason: string; net?: string;
  model?: { strategy: string; interval: string; confirmation: number | null; price: string; quantity: string;
    fee: string; feeAsset: Rate["asset"]; cash: string; funding: string; trigger?: string } };

function modeledLeg(signal: ResearchSignal, quote: Quote, trigger?: string) {
  return { strategy: signal.strategyId, interval: signal.interval, confirmation: signal.confirmedAt, price: quote.price.toFixed(),
    quantity: quote.qty.toFixed(), fee: quote.fee.toFixed(), feeAsset: quote.feeAsset, cash: quote.cash.toFixed(),
    funding: "0", ...(trigger && { trigger }) };
}

function fill(obs: Observation, qty: Decimal, buy: boolean, step: string, rate: Rate, limit?: Decimal): Quote | null {
  const raw = futuresFill(buy ? obs.depth.asks : obs.depth.bids, buy ? "buy" : "sell", qty, step, limit);
  if (!raw || !raw.quantity.eq(qty)) return null;
  const price = stressedEntryPrice(raw.price, buy ? 1 : -1);
  if (limit && (buy ? price.gt(limit) : price.lt(limit))) return null;
  const notional = price.mul(qty);
  const fee = new Decimal(rate.asset === "base" ? qty : notional).mul(rate.taker).toDecimalPlaces(rate.decimals, Decimal.ROUND_UP);
  return { qty, price, fee, feeAsset: rate.asset, cash: buy ? notional.plus(rate.asset === "quote" ? fee : 0) : notional.minus(rate.asset === "quote" ? fee : 0),
    base: qty.plus(rate.asset === "base" ? buy ? fee.neg() : fee : 0) };
}

/** A bounded paired quote study. It keeps at most one hypothetical holding per product/instrument/side/variant. */
export class ShadowComparison {
  private readonly trials = new Map<string, Trial>();
  private readonly flags = new Map<ShadowSide, number>();

  capture(obs: Observation): ComparisonEvent[] {
    const events: ComparisonEvent[] = [];
    const spot = obs.id.startsWith("binance:spot:");
    for (const side of spot ? ["BUY"] as const : ["LONG", "SHORT"] as const) {
      if (obs.plans.some((plan) => plan.side === side && plan.support)) this.flags.set(side, (this.flags.get(side) ?? 0) + 1);
      for (const variant of variants) {
        const key = `${obs.id}/${side}/${variant}`;
        const state = this.trials.get(key) ?? { seen: 0, closes: 0, net: new Decimal(0) };
        this.trials.set(key, state);
        const candidates = obs.plans.filter(p => p.side === side && (variant === "baseline" || p.assisted) &&
          confirmation(p) <= obs.depth.observedAt && obs.at < (p.signal.expiresAt ?? Infinity));
        if (candidates.length) state.seen++;
        const record = (reason: string, model?: ComparisonEvent["model"], net?: string) =>
          events.push({ side, variant, reason, ...(model && { model }), ...(net !== undefined && { net }) });
        const sign = direction(side);
        const buy = sign === 1;
        const { rules, fees } = obs;
        const tick = new Decimal(rules.priceTick ?? 0);
        const grid = gridFor(rules);
        if (!fees || !grid || !rules.marketMinNotional || !entryBookOnTick(obs.depth.bids, tick) || !entryBookOnTick(obs.depth.asks, tick) ||
            obs.at - obs.depth.observedAt >= 15_000 || obs.depth.observedAt > obs.at) {
          if (state.pending || candidates.length) record("Fresh legal depth, rules or fee evidence unavailable.");
          state.pending = undefined;
          continue;
        }
        const mark = spot ? new Decimal(obs.depth.bids[0]!.price) : obs.derivatives && obs.derivatives.observedAt <= obs.at &&
          obs.at - obs.derivatives.observedAt < 60_000 ? new Decimal(obs.derivatives.markPrice) : null;
        const nextFunding = obs.derivatives?.nextFundingAt;
        const closeRate = buy ? fees.sell : fees.buy;
        const openRate = buy ? fees.buy : fees.sell;
        const step = grid.step.toFixed();
        const minimum = new Decimal(rules.marketMinNotional);
        const old = state.holding;
        if (old) {
          if (old.fundingAt !== null && obs.at >= old.fundingAt) {
            record("Funding boundary crossed without a settlement receipt. Outcome unresolved.");
            continue;
          }
          const trigger = mark && (mark.minus(old.stop).mul(sign).lte(0) ? "stop" : mark.minus(old.target).mul(sign).gte(0) ?
            "target" : obs.at - old.at >= 90_000 ? "time" : null);
          if (trigger && obs.depth.observedAt > old.at) {
            const exit = fill(obs, old.qty, !buy, step, closeRate);
            if (!exit || old.qty.lt(grid.minimum) || grid.maximum && old.qty.gt(grid.maximum) || !old.qty.mod(grid.step).isZero() ||
                exit.price.mul(exit.qty).lt(minimum) || rules.marketMaxNotional && exit.price.mul(exit.qty).gt(rules.marketMaxNotional)) {
              record("Full executable exit depth unavailable."); continue;
            }
            const net = exit.cash.minus(old.cash).mul(sign);
            state.closes++;
            state.net = state.net.plus(net);
            state.holding = undefined;
            record("Hypothetical close from later executable depth.", modeledLeg(old.signal, exit, trigger), net.toFixed());
          }
          continue;
        }
        const queued = state.pending;
        const expired = queued && obs.at >= Math.min(queued.at + 15_000, queued.signal.expiresAt ?? Infinity);
        if (queued && !expired && obs.depth.observedAt <= queued.at) continue;
        state.pending = undefined;
        if (queued && !expired && candidates.some(p => sameSetup(queued, p))) {
          const cap = new Decimal(queued.signal.entry!), stop = new Decimal(queued.signal.stop!), target = new Decimal(queued.signal.target!);
          const nearest = new Decimal(buy ? obs.depth.asks[0]!.price : obs.depth.bids[0]!.price);
          if (!insideEntryBand(queued.signal, nearest) || (buy ? stressedEntryPrice(nearest, 1).gt(cap) : stressedEntryPrice(nearest, -1).lt(cap))) {
            record("Fresh price exceeded the 3 bps cap or drift band."); continue;
          }
          if (!mark || mark.minus(stop).mul(sign).lte(0) || mark.minus(target).mul(sign).gte(0) || !spot && (!nextFunding || nextFunding <= obs.at + 105_000)) {
            record("Protection range, fresh mark or funding window unavailable."); continue;
          }
          const stressedStop = stressedEntryPrice(stop, buy ? -1 : 1, spot ? 20 : 100);
          const stressedTarget = stressedEntryPrice(target, buy ? -1 : 1);
          const rate = new Decimal(openRate.taker).plus(closeRate.taker);
          const maxLoss = new Decimal(spot ? "0.30" : "0.50");
          const size = Decimal.min(new Decimal(spot ? 12 : 20).div(Decimal.max(cap, nearest).mul(rate.plus(1))),
            maxLoss.div(cap.minus(stressedStop).abs().plus(Decimal.max(cap, stressedStop, stressedTarget).mul(rate))), grid.maximum ?? Infinity);
          const qty = size.div(grid.step).floor().mul(grid.step);
          const entry = fill(obs, qty, buy, step, openRate, cap);
          const owned = entry && entry.base.div(grid.step).floor().mul(grid.step);
          if (!entry || !owned || qty.lt(grid.minimum) || owned.lt(grid.minimum) || (spot && closeRate.asset !== "quote") ||
              Decimal.min(entry.price.mul(qty), stressedStop.mul(owned), mark.mul(qty)).lt(minimum) ||
              rules.marketMaxNotional && Decimal.max(entry.price, stressedStop, stressedTarget).mul(qty).gt(rules.marketMaxNotional)) {
            record("Executable lot, fee-adjusted exit quantity or notional failed."); continue;
          }
          const exitProbe = fill(obs, owned, !buy, step, closeRate);
          if (!exitProbe || exitProbe.price.mul(owned).lt(minimum)) { record("Executable exit depth unavailable."); continue; }
          const entryCash = cap.mul(qty).mul(new Decimal(1).plus(openRate.asset === "quote" ? new Decimal(openRate.taker).mul(sign) : 0));
          const proceeds = (price: Decimal) => price.mul(owned).mul(new Decimal(1).minus(new Decimal(closeRate.taker).mul(sign))).minus(entryCash).mul(sign);
          const loss = proceeds(stressedStop).neg();
          const gate = loss.gt(maxLoss) ? "Stressed loss exceeded the research ceiling." : structuralRewardRejection(proceeds(stressedTarget), loss);
          if (gate) { record(gate); continue; }
          state.holding = { qty: owned, cash: entry.cash, fundingAt: spot ? null : nextFunding!, stop, target, at: obs.at, signal: queued.signal };
          record("Hypothetical entry on an independent executable book.", modeledLeg(queued.signal, entry));
          continue;
        }
        if (queued) record(expired ? "Confirmation window expired." : "Confirmed structure or directional evidence changed.");
        // A changed quote, a different strategy on the same candle, or an expired book cannot rearm this side.
        const next = candidates.find(p => confirmation(p) > (state.attemptedAt ?? 0));
        if (next) {
          state.pending = { ...next, at: obs.at };
          state.attemptedAt = obs.at;
        }
      }
    }
    return events;
  }

  view(): PatternShadowView["sides"] {
    return shadowSides.map((side) => {
      function sum(states: Trial[]) {
        const closes = states.reduce((all, item) => all + item.closes, 0);
        return { seen: states.reduce((all, item) => all + item.seen, 0), closes,
          expectancy: closes ? states.reduce((all, item) => all.plus(item.net), new Decimal(0)).div(closes).toDecimalPlaces(8).toFixed() : null };
      }
      const scoped = [...this.trials].filter(([key]) => key.includes(`/${side}/`));
      const baseline = sum(scoped.filter(([key]) => key.endsWith("/baseline")).map(([, value]) => value));
      const assisted = sum(scoped.filter(([key]) => key.endsWith("/assisted")).map(([, value]) => value));
      return { side, baseline: baseline.seen, assisted: assisted.seen, withSupport: this.flags.get(side) ?? 0,
        baselineCloses: baseline.closes, assistedCloses: assisted.closes, baselineExpectancy: baseline.expectancy, assistedExpectancy: assisted.expectancy };
    });
  }
}
