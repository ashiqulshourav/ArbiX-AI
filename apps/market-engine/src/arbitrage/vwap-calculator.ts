import { Decimal } from "decimal.js";
import type { PriceLevel } from "../orderbook/order-book.js";

export interface VwapResult {
  requestedQuantity: string;
  filledQuantity: string;
  totalCost: string;
  averagePrice: string;
  remainingQuantity: string;
  fullyFilled: boolean;
}

export function calculateBuyVwap(
  asks: PriceLevel[],
  quantity: string,
): VwapResult {
  return calculateVwap(asks, quantity);
}

export function calculateSellVwap(
  bids: PriceLevel[],
  quantity: string,
): VwapResult {
  return calculateVwap(bids, quantity);
}

function calculateVwap(levels: PriceLevel[], quantity: string): VwapResult {
  const requested = new Decimal(quantity);

  if (!requested.isFinite() || requested.lte(0)) {
    throw new Error("Quantity must be greater than zero.");
  }

  let remaining = requested;
  let filled = new Decimal(0);
  let total = new Decimal(0);

  for (const level of levels) {
    const price = new Decimal(level.price);
    const available = new Decimal(level.quantity);

    if (
      !price.isFinite() ||
      !available.isFinite() ||
      price.lte(0) ||
      available.lte(0)
    ) {
      continue;
    }

    const take = Decimal.min(remaining, available);

    total = total.plus(take.mul(price));
    filled = filled.plus(take);
    remaining = remaining.minus(take);

    if (remaining.isZero()) break;
  }

  const averagePrice = filled.gt(0) ? total.div(filled) : new Decimal(0);

  return {
    requestedQuantity: requested.toString(),
    filledQuantity: filled.toString(),
    totalCost: total.toString(),
    averagePrice: averagePrice.toString(),
    remainingQuantity: remaining.toString(),
    fullyFilled: remaining.isZero(),
  };
}
