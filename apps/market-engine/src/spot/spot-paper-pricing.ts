import { Decimal } from "decimal.js";
import { calculateBuyVwap, calculateSellVwap } from "../market/depth-vwap.js";
import { calculatePaperTakerFee, paperTakerRate, type ExchangeFee } from "../config/trading-fees.js";
import type { SpotMarket } from "../market/market-discovery.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import { sharedQuantityGrid } from "../market/quantity-grid.js";
import type { PriceLevel } from "../orderbook/order-book.js";
import { profitStress } from "../portfolio/paper-profit-management.js";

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
  const feeAsset = side === "buy" ? model.paperFeeAsset : model.paperSellFeeAsset ?? model.paperFeeAsset;
  if (feeAsset?.kind !== "base" && feeAsset?.kind !== "quote") return rejectFill(report, "Fee denomination is unsupported.");
  const rate = new Decimal(paperTakerRate(model, side));
  const paysFeeFromInput = side === "buy" ? feeAsset.kind === "quote" : feeAsset.kind === "base";
  const roundingReserve = paysFeeFromInput && rate.gt(0)
    ? new Decimal(10).pow(-(side === "buy" ? model.paperFeeDecimals ?? 18 : model.paperSellFeeDecimals ?? model.paperFeeDecimals ?? 18))
    : new Decimal(0);
  const capacity = available.minus(roundingReserve).div(paysFeeFromInput ? rate.plus(1) : 1);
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
      `${rule}: ${message}`).join(" "));
    return null;
  }
  const notional = new Decimal(fill.totalCost);
  const fee = spotFee(side, market, model, quantity, notional);
  const input = (side === "buy" ? notional : quantity).plus(paysFeeFromInput ? fee.amount : "0");
  if (input.gt(available)) return rejectFill(report, "Fee-inclusive debit exceeds available balance.");
  return { quantity, notional, average: new Decimal(fill.averagePrice), fee, partial: quantity.lt(orderQuantity), input };
}

type SpotFillQuote = NonNullable<ReturnType<typeof priceSpotFill>>;
const proceeds = (leg: SpotFillQuote) => leg.notional.minus(leg.fee.asset === "USDT" ? leg.fee.amount : "0");

export function spotProfitProtection(market: SpotMarket, fee: ExchangeFee, inventory: Decimal, basis: Decimal,
  stop: string, remainingIsDust: (remainder: Decimal, step: Decimal) => boolean) {
  const grid = sharedQuantityGrid([market]);
  if (!grid) return null;
  const tick = new Decimal(market.priceTickSize!);
  const stressed = new Decimal(stop).mul(new Decimal(1).minus(profitStress)).div(tick).floor().mul(tick);
  if (stressed.lte(0)) return null;
  const exit = priceSpotFill("sell", market, fee, [{ price: stressed.toFixed(), quantity: inventory.toFixed() }], inventory);
  if (!exit || exit.partial || !inventory.eq(exit.input) && !remainingIsDust(inventory.minus(exit.input), grid.step)) return null;
  const quoteFee = exit.fee.asset === market.quoteAsset;
  const rate = quoteFee ? new Decimal(paperTakerRate(fee, "sell")) : new Decimal(0);
  const rounding = rate.gt(0) ? new Decimal(10).pow(-(fee.paperSellFeeDecimals ?? fee.paperFeeDecimals ?? 18)) : new Decimal(0);
  // A sub-lot residual realizes zero. Recover its remaining cost basis from the executable sell lot.
  const breakeven = basis.plus(rounding).div(exit.quantity.mul(new Decimal(1).minus(rate))).plus(tick);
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
  stopBps: number; targetBps: number; structuralStop?: string; adaptive: boolean;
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
  function evaluate(fill: SpotFillQuote) {
    const quantity = fill.quantity.minus(fill.fee.asset === market.baseAsset ? fill.fee.amount : "0");
    const baseline = fill.average.mul(stopFactor);
    const stop = betterStop && fill.average.gt(betterStop) ? Decimal.max(baseline, betterStop) : baseline;
    const target = fill.average.mul(targetFactor);
    let targetFailure = "", stressFailure = "", currentFailure = "";
    const exitAt = (price: Decimal, report: (reason: string) => void) => priceSpotFill("sell", market, fee,
      [{ price: price.mul("0.998").div(tick).floor().mul(tick).toFixed(), quantity: quantity.toFixed() }], quantity, false, undefined, report);
    const targetExit = exitAt(target, (reason) => { targetFailure = reason; });
    const stressExit = exitAt(stop, (reason) => { stressFailure = reason; });
    const currentExit = priceSpotFill("sell", market, fee, bids, quantity, false, undefined, (reason) => { currentFailure = reason; });
    const net = targetExit && proceeds(targetExit).minus(fill.input);
    const stress = stressExit && fill.input.minus(proceeds(stressExit));
    const roundTrip = currentExit && fill.input.minus(proceeds(currentExit));
    const remainder = currentExit && quantity.minus(currentExit.input);
    const reason = !targetExit || targetExit.partial ? `Target exit: ${targetFailure || "Only a partial sell was available."}` :
      !stressExit || stressExit.partial ? `Stressed exit: ${stressFailure || "Only a partial sell was available."}` :
      !currentExit || currentExit.partial ? `Current exit: ${currentFailure || "Only a partial sell was available."}` :
      net!.lt(minimumSpotNet) ? "Net target is below the Spot minimum." :
      roundTrip!.gt(maximumSpotEntryLoss) ? "Current round-trip loss exceeds the Spot ceiling." :
      stress!.gt(maximumSpotEntryLoss) ? "Stressed exit loss exceeds the Spot ceiling." :
      remainder?.gt(0) && input.dustAllowed && !input.dustAllowed(remainder, grid!.step)
        ? "Fee-adjusted remainder cannot be safely reconciled." : null;
    return { fill, quantity, stop, target, currentExit, targetExit, stressExit, net, stress, roundTrip, reason };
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
