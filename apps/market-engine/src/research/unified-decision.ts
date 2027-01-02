import { Decimal } from "decimal.js";
import { MOMENTUM_SURGE_STRATEGY, type BinanceCatalogueInstrument, type BinanceFuturesFee, type MarketIntelligence,
  type ResearchDecisionAnalysis, type ResearchSignal, type TerminalPosition } from "@arbix/shared-types";
import { futuresFeeLabel, futuresTakerFee, usableFuturesFee } from "../config/futures-fees.js";
import { sharedQuantityGrid } from "../market/quantity-grid.js";
import { marketCandleStart } from "../market/candle-window.js";
import { strategyDefinition } from "./strategies.js";
import type { StrategyFrame } from "./strategy-evidence.js";
import type { PriceActionEvidence } from "./price-action.js";
import type { PositionStructureReview } from "../portfolio/paper-profit-management.js";

const price = (amount: Decimal) => amount.toDecimalPlaces(12).toFixed();
type FuturesCosts = { fee: BinanceFuturesFee | null; fundingInterval?: number };

export function structureContext(detail: MarketIntelligence, frame: StrategyFrame | null): string[] {
  if (!frame) return [];
  const context = [frame.structure, frame.smcEvidence, frame.dealingLocation].filter((item): item is NonNullable<typeof item> => item !== null);
  const structure = detail.structure;
  if (!structure || structure.id !== frame.id || structure.interval !== frame.interval || structure.freshness !== "fresh" ||
      structure.closedThrough !== frame.confirmedAt - 1 || structure.expiresAt === null || structure.expiresAt <= frame.at) return context;
  const range = structure.zones?.range;
  if (range?.status === "active" && range.confirmedAt <= frame.at) {
    context.push(`Dealing range ${range.lowerSwing.price}–${range.upperSwing.price} · ${range.location}`);
  }
  const zones = structure.zones?.zones ?? [];
  for (const kind of ["fair-value-gap", "order-block", "liquidity"] as const) {
    const zone = zones.find((item) => item.kind === kind && item.status === "active" && item.confirmedAt <= frame.at);
    if (zone) context.push(`${zone.side} ${zone.kind.replaceAll("-", " ")} ${zone.lower}–${zone.upper}`);
  }
  const sweep = structure.sweeps?.confirmed.find((item) => item.confirmedAt === frame.confirmedAt);
  if (sweep) context.push(`${sweep.side} liquidity sweep at ${sweep.reference.price}`);
  return context;
}

export function explainSetup(signal: ResearchSignal, frame: StrategyFrame | null, detail: MarketIntelligence,
  instrument: BinanceCatalogueInstrument | undefined, structure = structureContext(detail, frame), futuresCosts?: FuturesCosts): ResearchDecisionAnalysis {
  const spot = signal.instrumentId.startsWith("binance:spot:");
  const sides = spot ? ["BUY", "SELL"] as const : ["LONG", "SHORT"] as const;
  const view = detail.id === signal.instrumentId && instrument?.id === signal.instrumentId && instrument.product === "usdm" ? detail.derivatives : undefined;
  const futuresContext = !spot ? view && view.observedAt <= signal.at && signal.at - view.observedAt < 60_000 ? [
    `Futures mark ${view.markPrice} · open interest ${view.openInterest} · funding rate ${view.fundingRate}`,
    view.basisBps === undefined ? "Futures mark–index basis unavailable." : `Futures mark–index basis ${view.basisBps} bps.`,
    ...(instrument?.capital?.expiresAt !== undefined && instrument.capital.expiresAt > signal.at &&
      instrument.capital.observedAt !== null && instrument.capital.observedAt <= signal.at && instrument.capital.initialMargin !== null ?
      [`Indicative initial margin ${instrument.capital.initialMargin} USDT. Liquidation risk requires verified margin terms.`] : []),
  ] : ["Fresh Futures mark, open interest and funding evidence unavailable."] : [];
  const unmet = signal.reason === "Technical entry conditions were not met." ? strategyDefinition(signal.strategyId).entryRule : signal.reason;
  return { source: detail.series.source === "demo" ? "demo" : frame ? "recorded" : "unavailable", support: frame?.rangeLow.toFixed() ?? null,
    resistance: frame?.rangeHigh.toFixed() ?? null, higherTimeframe: frame?.higher ?? "unavailable",
    structure: [...structure.slice(0, Math.max(0, 8 - futuresContext.length)), ...futuresContext],
    scenarios: sides.map((side) => {
      const selected = signal.decision === "conditional" && signal.side === side;
      const surge = signal.strategyId === MOMENTUM_SURGE_STRATEGY ? (side === "BUY" || side === "LONG" ? frame?.surge?.long : frame?.surge?.short) : undefined;
      return { side, state: selected ? side === "SELL" ? "inventory-only" : "conditional" : "wait",
        reason: !selected && surge?.threshold === null ? surge.reason : selected || signal.decision === "abstain" ? unmet :
          "Current rule evidence does not support this direction." };
    }), economics: scenarioEconomics(signal, detail, instrument, futuresCosts) };
}

function scenarioEconomics(signal: ResearchSignal, detail: MarketIntelligence,
  instrument: BinanceCatalogueInstrument | undefined, futuresCosts?: FuturesCosts): ResearchDecisionAnalysis["economics"] {
  if (detail.series.source === "demo" || !instrument || detail.id !== signal.instrumentId || instrument.id !== signal.instrumentId ||
      (instrument.product === "spot" ? signal.side !== "BUY" : signal.side !== "LONG" && signal.side !== "SHORT") ||
      signal.decision !== "conditional" || !signal.entry ||
      !signal.stop || !signal.target || detail.book.freshness !== "fresh") return null;
  const { book, derivatives } = detail;
  if (!book.sampleQuantity || book.buySlippageBps === null || book.sellSlippageBps === null) return null;
  const { rules, fee } = instrument;
  const grid = sharedQuantityGrid([{ quantityStepSize: rules.quantityStep ?? undefined,
    marketQuantityStepSize: rules.marketQuantityStep ?? undefined, minQuantity: rules.minQuantity ?? undefined,
    marketMinQuantity: rules.marketMinQuantity ?? undefined, maxQuantity: rules.maxQuantity ?? undefined,
    marketMaxQuantity: rules.marketMaxQuantity ?? undefined }]);
  const quantity = new Decimal(book.sampleQuantity);
  if (!grid || !quantity.mod(grid.step).isZero() || quantity.lt(grid.minimum) ||
      grid.maximum && quantity.gt(grid.maximum) || !rules.marketMinNotional) return null;
  const rule = strategyDefinition(signal.strategyId);
  // These public inputs provide only the next funding event. Later funding requires reviewed interval and rate evidence.
  const through = marketCandleStart(signal.at, signal.interval, rule.maxBars + 1);
  const direction = signal.side === "SHORT" ? -1 : 1;
  let funding = new Decimal(0);
  const futures = instrument.product === "usdm";
  const futuresFee = futures ? futuresCosts?.fee : null;
  if (futures) {
    if (!usableFuturesFee(futuresFee, instrument.symbol, signal.at) || !derivatives || derivatives.observedAt > signal.at ||
        signal.at - derivatives.observedAt >= 60_000 || derivatives.nextFundingAt <= signal.at) return null;
    if (derivatives.nextFundingAt <= through) {
      const interval = futuresCosts?.fundingInterval;
      if (!interval || derivatives.nextFundingAt + interval <= through) return null;
      funding = Decimal.max(derivatives.markPrice, signal.entry, signal.target, signal.stop).mul(quantity)
        .mul(Decimal.max(0, new Decimal(derivatives.fundingRate).mul(direction)));
    }
  } else if (!fee) return null;
  const source = futuresFee ? futuresFeeLabel(futuresFee) : fee!.source;
  const adverse = (observed: string) => Decimal.max(new Decimal(observed), 3).div(10_000);
  const buy = new Decimal(futuresFee?.taker ?? fee!.buyTaker), sell = new Decimal(futuresFee?.taker ?? fee!.sellTaker);
  const cost = (notional: Decimal, rate: Decimal) => futures ? futuresTakerFee(notional, rate) : notional.mul(rate);
  const cap = new Decimal(signal.entry);
  const fastQuote = signal.entryPolicy?.version === "fast-volume-v1" ? signal.entryPolicy.quote : undefined;
  const estimated = new Decimal(fastQuote ?? signal.entry)
    .mul(new Decimal(1).plus(adverse(direction === 1 ? book.buySlippageBps : book.sellSlippageBps).mul(direction)));
  if (fastQuote && estimated.minus(cap).mul(direction).gt(0)) return null;
  const priceIn = fastQuote ? cap : estimated;
  const entry = priceIn.mul(quantity);
  const entryFee = cost(entry, direction === 1 ? buy : sell);
  if (entry.plus(entryFee).gt(20) || entry.lt(rules.marketMinNotional)) return null;
  const exitFactor = new Decimal(1).minus(adverse(direction === 1 ? book.sellSlippageBps : book.buySlippageBps).mul(direction));
  const exitValue = (level: string) => new Decimal(level).mul(exitFactor).mul(quantity);
  function exit(level: string) {
    const out = exitValue(level);
    if (out.lt(rules.marketMinNotional!) || rules.marketMaxNotional &&
        Decimal.max(entry, out).gt(rules.marketMaxNotional)) return null;
    return out.minus(entry).mul(direction).minus(entryFee).minus(cost(out, direction === 1 ? sell : buy)).minus(funding);
  }
  const target = exit(signal.target), stop = exit(signal.stop);
  return target === null || stop === null || !stop.lt(0) ? null : {
    estimatedFees: price(entryFee.plus(cost(exitValue(signal.target), direction === 1 ? sell : buy))),
    slippageBps: { entry: adverse(direction === 1 ? book.buySlippageBps : book.sellSlippageBps).mul(10000).toFixed(),
      exit: adverse(direction === 1 ? book.sellSlippageBps : book.buySlippageBps).mul(10000).toFixed() },
    quantity: quantity.toFixed(), targetNet: price(target), stopRisk: price(stop.neg()),
    rewardToRisk: target.gt(0) ? price(target.div(stop.neg())) : null, feeSource: source, adverseFunding: price(funding),
    ...(futuresFee && { futuresFee }),
  };
}

export function reviewPositionStructure(position: TerminalPosition, frame: StrategyFrame | undefined, context: readonly PriceActionEvidence[],
  tick: string | null, initialStop: string, at: number): PositionStructureReview {
  const fresh = (item: PriceActionEvidence) => item.confirmedAt === marketCandleStart(at, item.interval);
  const primary = context.find((item) => item.interval === frame?.interval && fresh(item));
  const higher = context.filter((item) => (item.interval === "1h" || item.interval === "4h") && item.interval !== frame?.interval && fresh(item));
  if (!position.paper || position.freshness !== "fresh" || !frame || frame.id !== position.instrumentId || frame.at > at || frame.validUntil <= at ||
      !primary || primary.confirmedAt !== frame.confirmedAt || !higher.length) {
    return { key: "unavailable", reason: "Fresh closed-candle multi-timeframe evidence is unavailable.", exit: false, trail: null, evidence: null };
  }
  const favorable = position.side === "LONG" ? "bullish" : "bearish";
  const opposing = position.side === "LONG" ? "bearish" : "bullish";
  const event = primary.breakout;
  const exit = !!event && event.confirmedAt > position.paper.enteredAt && event.confirmedAt <= at &&
    event.direction === opposing && primary.direction === opposing && higher.some((item) => item.direction === opposing);
  const aligned = primary.direction === favorable && higher.some((item) => item.direction === favorable);
  const guidance = aligned && !exit ? reviewProtection(position, frame, tick, at, initialStop) : undefined;
  return { key: [primary.confirmedAt, ...higher.flatMap(({ interval, confirmedAt, direction }) => [interval, confirmedAt, direction]), exit].join(":"),
    reason: exit ? "An opposing BOS or CHOCH after entry is confirmed by higher-timeframe structure." : aligned ?
      "Confirmed structure supports continuation within existing protection." : "Structure gives no confirmed continuation adjustment or exit.",
    exit, trail: guidance?.stop ?? null, evidence: { primary, higher, atrBps: frame.atrBps, confirmedAt: frame.confirmedAt,
      frameObservedAt: frame.at, validUntil: frame.validUntil, strategy: position.paper.strategy } };
}

export function reviewProtection(position: TerminalPosition, frame: StrategyFrame | null, tick: string | null,
  now: number, initialStop = position.stopLoss): TerminalPosition["researchGuidance"] {
  if (!position.paper || position.paper.state !== "open" || position.freshness !== "fresh" || !frame ||
      frame.id !== position.instrumentId || frame.at > now || frame.validUntil <= now ||
      !tick || !position.stopLoss || !position.takeProfit || !position.mark) return undefined;
  const sign = position.side === "SHORT" ? -1 : 1;
  const entry = new Decimal(position.entry), stop = new Decimal(position.stopLoss), target = new Decimal(position.takeProfit);
  const mark = new Decimal(position.mark), executable = sign === 1 ? frame.book.bid : frame.book.ask;
  const buffer = frame.price.mul(frame.atrBps).div(20_000);
  const initialRisk = entry.minus(initialStop).mul(sign);
  const sameDirection = sign === 1 ? frame.slope.gt(0) : frame.slope.lt(0);
  const result = { stop: null, target: null, expiresAt: frame.validUntil };
  if (mark.minus(stop).mul(sign).lte(0) || executable.minus(stop).mul(sign).lte(0) || target.minus(mark).mul(sign).lte(0)) {
    return { ...result, decision: "An existing protective level needs review. Keep the durable exit controls." };
  }
  if (frame.structure === (sign === 1 ? "bearish" : "bullish") || frame.smcSide === (sign === 1 ? "bearish" : "bullish")) {
    return { ...result, decision: "Opposing confirmed structure. Review continuation under the existing exit rules." };
  }
  if (!initialRisk.gt(0) || !buffer.gt(0) || !sameDirection || executable.minus(entry).mul(sign).lt(initialRisk)) {
    return { ...result, decision: "Keep current protection until directional evidence and the favorable move are sufficient." };
  }
  if (position.product === "usdm" && (!position.liquidationPrice ||
      stop.minus(position.liquidationPrice).mul(sign).lte(buffer.mul(2)))) {
    return { ...result, decision: "No adjustment. The current Futures liquidation buffer is unavailable or too small." };
  }
  const raw = sign === 1 ? frame.rangeLow.minus(buffer) : frame.rangeHigh.plus(buffer);
  const units = raw.div(tick);
  const candidate = (sign === 1 ? units.floor() : units.ceil()).mul(tick);
  const stopProposal = candidate.gt(0) && candidate.minus(stop).mul(sign).gt(0) &&
    Decimal.min(executable.minus(candidate).mul(sign), mark.minus(candidate).mul(sign)).gte(buffer) ? candidate.toFixed() : null;
  const barrier = sign === 1 ? frame.rangeHigh : frame.rangeLow;
  const unitsToTarget = barrier.minus(buffer.mul(sign)).div(tick);
  const closer = (sign === 1 ? unitsToTarget.floor() : unitsToTarget.ceil()).mul(tick);
  const targetProposal = closer.gt(0) && target.minus(closer).mul(sign).gt(0) &&
    closer.minus(entry).mul(sign).gte(initialRisk) &&
    Decimal.min(closer.minus(executable).mul(sign), closer.minus(mark).mul(sign)).gte(buffer) ? closer.toFixed() : null;
  if (!stopProposal && !targetProposal) {
    return { ...result, decision: "Keep current protection. The confirmed range does not support a tighter stop." };
  }
  return { ...result, decision: "Review protection against the confirmed price range. Existing protection remains active.",
    stop: stopProposal, target: targetProposal };
}
