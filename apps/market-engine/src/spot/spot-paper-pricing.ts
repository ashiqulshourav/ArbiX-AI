import { Decimal } from "decimal.js";
import { calculateBuyVwap, calculateSellVwap } from "../market/depth-vwap.js";
import { calculatePaperTakerFee, paperTakerRate, type ExchangeFee } from "../config/trading-fees.js";
import type { SpotMarket } from "../market/market-discovery.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import { sharedQuantityGrid } from "../market/quantity-grid.js";
import type { PriceLevel } from "../orderbook/order-book.js";
import { profitStress } from "../portfolio/paper-profit-management.js";
import { credibleStructuralReward } from "../research/structure-entry.js";
import { stressedEntryPrice } from "../market/entry-price.js";

export const minimumSpotNet = new Decimal("0.01");
export const maximumSpotEntryLoss = new Decimal("0.30");

export function spotFee(side: "buy" | "sell", market: SpotMarket, model: ExchangeFee, quantity: Decimal, notional: Decimal) {
  return calculatePaperTakerFee({ exchange: "binance", feeInfo: model, side,
    quantity: quantity.toFixed(), notional: notional.toFixed(), averagePrice: notional.div(quantity).toFixed(),
    baseAsset: market.baseAsset, quoteAsset: market.quoteAsset });
}

function rejectFill(report: ((reason: string) => void) | undefined, reason: string) {
  report?.(reason);
  return null;
}

function fundedSpotInput(side: "buy" | "sell", model: ExchangeFee, available: Decimal) {
  const asset = side === "buy" ? model.paperFeeAsset : model.paperSellFeeAsset ?? model.paperFeeAsset;
  if (asset?.kind !== "base" && asset?.kind !== "quote") return null;
  const rate = new Decimal(paperTakerRate(model, side));
  const paysFee = side === "buy" ? asset.kind === "quote" : asset.kind === "base";
  const roundingReserve = paysFee && rate.gt(0) ? new Decimal(10).pow(-(
    side === "buy" ? model.paperFeeDecimals ?? 18 : model.paperSellFeeDecimals ?? model.paperFeeDecimals ?? 18)) : new Decimal(0);
  return { paysFee, capacity: available.minus(roundingReserve).div(paysFee ? rate.plus(1) : 1) };
}

export function priceSpotFill(side: "buy" | "sell", market: SpotMarket, model: ExchangeFee,
  levels: PriceLevel[], available: Decimal, capImpact = side === "buy", quantityLimit?: Decimal, report?: (reason: string) => void) {
  if (!levels.length) return rejectFill(report, "No executable price level.");
  if (available.lte(0)) return rejectFill(report, "No funded balance or sellable inventory.");
  const grid = sharedQuantityGrid([market]);
  if (!grid) return rejectFill(report, "Market quantity grid is unavailable.");
  const best = new Decimal(levels[0]!.price);
  const maxImpact = new Decimal("0.002");
  const eligible = capImpact ? levels.filter(({ price }) => side === "buy"
    ? new Decimal(price).lte(best.mul(new Decimal(1).plus(maxImpact)))
    : new Decimal(price).gte(best.mul(new Decimal(1).minus(maxImpact)))) : levels;
  const worst = new Decimal(eligible.at(-1)!.price);
  const inputFunds = fundedSpotInput(side, model, available);
  if (!inputFunds) return rejectFill(report, "Fee denomination is unsupported.");
  const { capacity, paysFee } = inputFunds;
  const desired = side === "buy" ? capacity.div(worst) : capacity;
  const floor = (value: Decimal) => value.div(grid.step).floor().mul(grid.step);
  const orderQuantity = floor(Decimal.min(desired, grid.maximum ?? desired, quantityLimit ?? desired,
    side === "buy" && market.maxNotional ? new Decimal(market.maxNotional).div(worst) : desired));
  if (orderQuantity.lt(grid.minimum)) return rejectFill(report, "Funded order quantity is below the market minimum.");
  const depth = eligible.reduce((sum, level) => sum.plus(level.quantity), new Decimal(0));
  const quantity = floor(Decimal.min(orderQuantity, depth,
    side === "sell" && market.maxNotional ? new Decimal(market.maxNotional).div(best) : orderQuantity));
  if (quantity.lt(grid.minimum)) return rejectFill(report, "Executable quantity after depth and market caps is below the market minimum.");
  const price = side === "buy" ? calculateBuyVwap : calculateSellVwap;
  const fill = price(eligible, quantity.toFixed());
  const rules = validateMarketOrderRules(market, quantity.toFixed(), fill.totalCost, eligible.map(({ price }) => price));
  if (!fill.fullyFilled) return rejectFill(report, "Order quantity does not have executable depth.");
  if (!rules.complete || !rules.valid) {
    if (report) report(rules.checks.filter(({ status }) => status !== "passed").map(({ rule, message }) =>
      `${rule}: ${message}${rule === "minNotional" ? ` Executable value ${fill.totalCost} ${market.quoteAsset}.` : ""}`).join(" "));
    return null;
  }
  const notional = new Decimal(fill.totalCost);
  const fee = spotFee(side, market, model, quantity, notional);
  const input = (side === "buy" ? notional : quantity).plus(paysFee ? fee.amount : "0");
  if (input.gt(available)) return rejectFill(report, "Fee-inclusive debit exceeds available balance.");
  return { quantity, notional, average: new Decimal(fill.averagePrice), fee, partial: quantity.lt(orderQuantity), input };
}

type SpotFillQuote = NonNullable<ReturnType<typeof priceSpotFill>>;
const proceeds = (leg: SpotFillQuote) => leg.notional.minus(leg.fee.asset === "USDT" ? leg.fee.amount : "0");
type DustCheck = (remaining: Decimal, step: Decimal) => boolean;

function stressedExitPrice(market: SpotMarket, anchor: Decimal.Value, stress = profitStress) {
  const tick = new Decimal(market.priceTickSize ?? 0);
  return tick.gt(0) ? new Decimal(anchor).mul(new Decimal(1).minus(stress)).div(tick).floor().mul(tick) : new Decimal(0);
}

/** An upper bound at a real best bid, before depth can reduce the amount that is sellable. */
export function spotExitUpperBound(market: SpotMarket, fee: ExchangeFee, inventory: Decimal, bid: Decimal) {
  const grid = sharedQuantityGrid([market]);
  const funded = fundedSpotInput("sell", fee, inventory);
  if (!grid || !funded || !bid.gt(0) || !market.minNotional) return null;
  const maxByNotional = market.maxNotional ? new Decimal(market.maxNotional).div(bid) : funded.capacity;
  const quantity = Decimal.max(0, Decimal.min(funded.capacity, grid.maximum ?? funded.capacity, maxByNotional)
    .div(grid.step).floor().mul(grid.step));
  const gross = quantity.mul(bid);
  const reason = quantity.lt(grid.minimum) ? "below minimum lot" : gross.lt(market.minNotional) ? "below minimum notional" : null;
  return { quantity: quantity.toFixed(), gross: gross.toFixed(), minimumLot: grid.minimum.toFixed(),
    minimumNotional: market.minNotional, step: grid.step.toFixed(), reason };
}

/** Keep the proposed reduction if its remainder still supports a legal stressed exit. */
export function fitSpotPartialExit(input: {
  market: SpotMarket; fee: ExchangeFee; bids: PriceLevel[]; inventory: Decimal; proposed: SpotFillQuote;
  anchor: Decimal.Value; capImpact: boolean; remainingIsDust: DustCheck;
}) {
  const { market, fee, bids, inventory, proposed, anchor, capImpact, remainingIsDust } = input;
  const grid = sharedQuantityGrid([market]);
  const stressed = stressedExitPrice(market, anchor);
  if (!grid || !stressed.gt(0) || !market.minNotional) return null;
  const leavesValidExit = (fill: SpotFillQuote) => spotProfitProtection(market, fee, inventory.minus(fill.input),
    new Decimal(0), anchor, remainingIsDust) !== null;
  if (leavesValidExit(proposed)) return proposed;

  const legalQuantity = Decimal.max(grid.minimum, new Decimal(market.minNotional).div(stressed))
    .div(grid.step).ceil().mul(grid.step);
  const baseFee = (fee.paperSellFeeAsset ?? fee.paperFeeAsset)?.kind === "base";
  const rate = new Decimal(paperTakerRate(fee, "sell"));
  const reserve = baseFee && rate.gt(0) ? new Decimal(10).pow(-(fee.paperSellFeeDecimals ?? fee.paperFeeDecimals ?? 18)) : new Decimal(0);
  const protect = baseFee ? legalQuantity.mul(rate.plus(1)).plus(reserve) : legalQuantity;
  const maximumDebit = inventory.minus(protect);
  if (maximumDebit.lte(0) || maximumDebit.gte(proposed.input)) return null;
  const reduced = priceSpotFill("sell", market, fee, bids, maximumDebit, capImpact, proposed.quantity);
  return reduced && leavesValidExit(reduced) ? { ...reduced, partial: true } : null;
}

export function spotProfitProtection(market: SpotMarket, fee: ExchangeFee, inventory: Decimal, basis: Decimal,
  stop: Decimal.Value, remainingIsDust: DustCheck) {
  const grid = sharedQuantityGrid([market]);
  if (!grid) return null;
  const stressed = stressedExitPrice(market, stop);
  if (stressed.lte(0)) return null;
  const exit = priceSpotFill("sell", market, fee, [{ price: stressed.toFixed(), quantity: inventory.toFixed() }], inventory);
  if (!exit || exit.partial || !inventory.eq(exit.input) && !remainingIsDust(inventory.minus(exit.input), grid.step)) return null;
  const quoteFee = exit.fee.asset === market.quoteAsset;
  const rate = quoteFee ? new Decimal(paperTakerRate(fee, "sell")) : new Decimal(0);
  const rounding = rate.gt(0) ? new Decimal(10).pow(-(fee.paperSellFeeDecimals ?? fee.paperFeeDecimals ?? 18)) : new Decimal(0);
  // A sub-lot residual realizes zero. Recover its remaining cost basis from the executable sell lot.
  const breakeven = basis.plus(rounding).div(exit.quantity.mul(new Decimal(1).minus(rate))).plus(market.priceTickSize!);
  return { breakeven, stressedNet: proceeds(exit).minus(basis) };
}

export function* smallerSpotQuantities(quantity: Decimal, grid: NonNullable<ReturnType<typeof sharedQuantityGrid>>) {
  const lots = quantity.div(grid.step);
  const limits = [lots.minus(1), ...[15, 14, 12, 10, 8, 6].map((part) => lots.mul(part).div(16).floor())];
  let previous = lots;
  for (const limit of limits) {
    const qty = limit.mul(grid.step);
    if (limit.gte(previous) || qty.lt(grid.minimum)) continue;
    previous = limit;
    yield qty;
  }
}

export function planSpotEntry(input: {
  market: SpotMarket; fee: ExchangeFee; asks: PriceLevel[]; bids: PriceLevel[]; available: Decimal;
  stopBps: number; targetBps: number; structuralStop?: string; structuralTarget?: string; experimentalRR?: import("../research/structure-entry.js").ExperimentalRR; fastEntryLimit?: string; adaptive: boolean;
  dustAllowed?: (remainder: Decimal, step: Decimal) => boolean;
}) {
  const { market, fee, asks, bids, available } = input;
  const grid = sharedQuantityGrid([market]);
  const sizingRejections: { quantity?: string; reason: string }[] = [];
  const initial = grid && priceSpotFill("buy", market, fee, asks, available, true, undefined,
    (reason) => sizingRejections.push({ reason: `Buy: ${reason}` }));
  if (!initial || !grid) {
    return { plan: null, attempts: [], sizingRejections, reason: sizingRejections[0]?.reason ?? "Market quantity grid is unavailable." };
  }
  const tick = new Decimal(market.priceTickSize!);
  const stopFactor = new Decimal(1).minus(new Decimal(input.stopBps).div(10_000));
  const targetFactor = new Decimal(1).plus(new Decimal(input.targetBps).div(10_000));
  const betterStop = input.structuralStop && bids[0] && new Decimal(bids[0].price).gt(input.structuralStop)
    ? new Decimal(input.structuralStop) : undefined;
  const depthLimited = initial.partial;
  const entryCap = input.fastEntryLimit === undefined ? undefined : new Decimal(input.fastEntryLimit);
  function evaluate(fill: SpotFillQuote) {
    const quantity = fill.quantity.minus(fill.fee.asset === market.baseAsset ? fill.fee.amount : "0");
    const baseline = (entryCap ?? fill.average).mul(stopFactor);
    const protective = betterStop && fill.average.gt(betterStop) ? Decimal.max(baseline, betterStop) : baseline;
    const stop = input.structuralTarget ? protective.div(tick).ceil().mul(tick) : protective;
    const target = input.structuralTarget ? new Decimal(input.structuralTarget) : fill.average.mul(targetFactor);
    let targetFailure = "", stressFailure = "", currentFailure = "";
    const exitAt = (price: Decimal, report: (reason: string) => void) => priceSpotFill("sell", market, fee,
      [{ price: stressedExitPrice(market, price).toFixed(), quantity: quantity.toFixed() }], quantity, false, undefined, report);
    const targetExit = exitAt(target, (reason) => { targetFailure = reason; });
    const stressExit = exitAt(stop, (reason) => { stressFailure = reason; });
    const currentExit = priceSpotFill("sell", market, fee, bids, quantity, false, undefined, (reason) => { currentFailure = reason; });
    // A depth-limited IOC may fill close to the exchange minimum. Require one additional
    // execution-stress allowance on the actual fee-adjusted lot before recording that partial buy.
    const checkPartial = depthLimited || fill.partial;
    const partialPrice = checkPartial ? stressedExitPrice(market, stop, profitStress.mul(2)) : null;
    const partialInventory = partialPrice ? spotExitUpperBound(market, fee, quantity, partialPrice) : null;
    let partialFailure = "";
    const partialExit = partialPrice?.gt(0) ? priceSpotFill("sell", market, fee,
      [{ price: partialPrice.toFixed(), quantity: quantity.toFixed() }], quantity, false, undefined, (reason) => { partialFailure = reason; }) : null;
    const partialCheck = partialPrice && { price: partialPrice.toFixed(), netInventory: quantity.toFixed(), ...partialInventory };
    const capNotional = entryCap?.mul(fill.quantity);
    const capFee = capNotional && spotFee("buy", market, fee, fill.quantity, capNotional);
    const cost = capNotional ? capNotional.plus(capFee?.asset === market.quoteAsset ? capFee.amount : 0) : fill.input;
    const net = targetExit && proceeds(targetExit).minus(cost);
    const stress = stressExit && cost.minus(proceeds(stressExit));
    const roundTrip = currentExit && cost.minus(proceeds(currentExit));
    const unsafeRemainder = [currentExit, stressExit, targetExit, partialExit].some((exit) => {
      const remainder = exit && quantity.minus(exit.input);
      return remainder?.gt(0) && input.dustAllowed && !input.dustAllowed(remainder, grid!.step);
    });
    const reason = entryCap && (!entryCap.gt(0) || !entryCap.mod(tick).isZero() || stressedEntryPrice(fill.average, 1).gt(entryCap))
      ? "Stressed executable VWAP exceeds the fast entry limit." :
      capNotional && (cost.gt(available) || market.maxNotional && capNotional.gt(market.maxNotional))
      ? "Fast entry limit exceeds available capital or market notional." :
      input.structuralTarget && (target.lte(entryCap ?? fill.average) || !target.mod(tick).isZero() || !bids[0] || stop.gte(bids[0].price))
      ? "Executable prices invalidate the structural stop or target." :
      !targetExit || targetExit.partial ? `Target exit: ${targetFailure || "Only a partial sell was available."}` :
      !stressExit || stressExit.partial ? `Stressed exit: ${stressFailure || "Only a partial sell was available."}` :
      !currentExit || currentExit.partial ? `Current exit: ${currentFailure || "Only a partial sell was available."}` :
      checkPartial && (!partialExit || partialExit.partial || !partialInventory || partialInventory.reason) ?
        `Partial IOC rejected before fill. Buffered stressed exit: ${partialFailure || "The fee-adjusted lot could not be fully exited."}` :
      net!.lt(minimumSpotNet) ? "Net target is below the Spot minimum." :
      input.structuralTarget && !credibleStructuralReward(net!, stress!, input.experimentalRR) ? "Structural reward-to-risk is too low after fees and adverse execution." :
      roundTrip!.gt(maximumSpotEntryLoss) ? "Current round-trip loss exceeds the Spot ceiling." :
      stress!.gt(maximumSpotEntryLoss) ? "Stressed exit loss exceeds the Spot ceiling." :
      unsafeRemainder ? "Fee-adjusted remainder cannot be safely reconciled." : null;
    return { fill, quantity, stop, target, currentExit, targetExit, stressExit, partialCheck, net, stress, roundTrip, reason };
  }
  const full = evaluate(initial);
  const attempts = [full];
  if (!full.reason || !input.adaptive) return { plan: full.reason ? null : full, attempts, sizingRejections, reason: full.reason };

  // Check the adjacent lot first. Larger reductions use a fixed budget of evaluations.
  // A binary search would incorrectly assume monotonic depth, fee rounding and minimum notional.
  for (const qty of smallerSpotQuantities(initial.quantity, grid)) {
    const fill = priceSpotFill("buy", market, fee, asks, available, true, qty,
      (reason) => sizingRejections.push({ quantity: qty.toFixed(), reason: `Buy: ${reason}` }));
    if (!fill) continue;
    const attempt = evaluate(fill);
    attempts.push(attempt);
    if (!attempt.reason) return { plan: attempt, attempts, sizingRejections, reason: null };
  }
  return { plan: null, attempts, sizingRejections, reason: full.reason };
}
