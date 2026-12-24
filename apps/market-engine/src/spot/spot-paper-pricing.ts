import { Decimal } from "decimal.js";
import { calculateBuyVwap, calculateSellVwap } from "../market/depth-vwap.js";
import { calculatePaperTakerFee, paperTakerRate, type ExchangeFee } from "../config/trading-fees.js";
import type { SpotMarket } from "../market/market-discovery.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import { sharedQuantityGrid } from "../market/quantity-grid.js";
import type { PriceLevel } from "../orderbook/order-book.js";

export const minimumSpotNet = new Decimal("0.01");
export const maximumSpotEntryLoss = new Decimal("0.30");

export function spotFee(side: "buy" | "sell", market: SpotMarket, model: ExchangeFee, quantity: Decimal, notional: Decimal) {
  return calculatePaperTakerFee({ exchange: "binance", feeInfo: model, side,
    quantity: quantity.toFixed(), notional: notional.toFixed(), averagePrice: notional.div(quantity).toFixed(),
    baseAsset: market.baseAsset, quoteAsset: market.quoteAsset });
}

export function priceSpotFill(side: "buy" | "sell", market: SpotMarket, model: ExchangeFee,
  levels: PriceLevel[], available: Decimal, capImpact = side === "buy") {
  if (!levels.length || available.lte(0)) return null;
  const grid = sharedQuantityGrid([market]);
  if (!grid) return null;
  const best = new Decimal(levels[0]!.price);
  const maxImpact = new Decimal("0.002");
  const eligible = capImpact ? levels.filter(({ price }) => side === "buy"
    ? new Decimal(price).lte(best.mul(new Decimal(1).plus(maxImpact)))
    : new Decimal(price).gte(best.mul(new Decimal(1).minus(maxImpact)))) : levels;
  const worst = new Decimal(eligible.at(-1)!.price);
  const feeAsset = side === "buy" ? model.paperFeeAsset : model.paperSellFeeAsset ?? model.paperFeeAsset;
  if (feeAsset?.kind !== "base" && feeAsset?.kind !== "quote") return null;
  const rate = new Decimal(paperTakerRate(model, side));
  const paysFeeFromInput = side === "buy" ? feeAsset.kind === "quote" : feeAsset.kind === "base";
  const roundingReserve = paysFeeFromInput && rate.gt(0)
    ? new Decimal(10).pow(-(side === "buy" ? model.paperFeeDecimals ?? 18 : model.paperSellFeeDecimals ?? model.paperFeeDecimals ?? 18))
    : new Decimal(0);
  const capacity = available.minus(roundingReserve).div(paysFeeFromInput ? rate.plus(1) : 1);
  const desired = side === "buy" ? capacity.div(worst) : capacity;
  const floor = (value: Decimal) => value.div(grid.step).floor().mul(grid.step);
  const orderQuantity = floor(Decimal.min(desired, grid.maximum ?? desired,
    side === "buy" && market.maxNotional ? new Decimal(market.maxNotional).div(worst) : desired));
  if (orderQuantity.lt(grid.minimum)) return null;
  const depth = eligible.reduce((sum, level) => sum.plus(level.quantity), new Decimal(0));
  const quantity = floor(Decimal.min(orderQuantity, depth,
    side === "sell" && market.maxNotional ? new Decimal(market.maxNotional).div(best) : orderQuantity));
  if (quantity.lt(grid.minimum)) return null;
  const price = side === "buy" ? calculateBuyVwap : calculateSellVwap;
  const fill = price(eligible, quantity.toFixed());
  const rules = validateMarketOrderRules(market, quantity.toFixed(), fill.totalCost, eligible.map(({ price }) => price));
  if (!fill.fullyFilled || !rules.complete || !rules.valid) return null;
  const notional = new Decimal(fill.totalCost);
  const fee = spotFee(side, market, model, quantity, notional);
  const input = (side === "buy" ? notional : quantity).plus(paysFeeFromInput ? fee.amount : "0");
  if (input.gt(available)) return null;
  return { quantity, notional, average: new Decimal(fill.averagePrice), fee, partial: quantity.lt(orderQuantity), input };
}
