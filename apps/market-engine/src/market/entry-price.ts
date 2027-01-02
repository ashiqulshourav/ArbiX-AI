import { Decimal } from "decimal.js";
import type { PriceLevel } from "../orderbook/order-book.js";

/** A buy cap rounds down and a sell floor rounds up. Neither can become more aggressive. */
export function legalEntryLimit(price: Decimal, tick: Decimal, direction: 1 | -1): Decimal {
  const units = price.div(tick);
  return (direction === 1 ? units.floor() : units.ceil()).mul(tick);
}

/** Validate venue order prices independently of the calculated VWAP, which can be between ticks. */
export function entryBookOnTick(levels: readonly PriceLevel[], tick: Decimal): boolean {
  return tick.isFinite() && tick.gt(0) && levels.length > 0 && levels.every(({ price }) => {
    const value = new Decimal(price);
    return value.isFinite() && value.gt(0) && value.mod(tick).isZero();
  });
}

export function breachesEntryLimit(price: Decimal, limit: Decimal, direction: 1 | -1): boolean {
  return direction === 1 ? price.gt(limit) : price.lt(limit);
}

export const fastEntryStressBps = 3;

export function stressedEntryPrice(price: Decimal, direction: 1 | -1, bps: Decimal.Value = fastEntryStressBps): Decimal {
  return price.mul(new Decimal(1).plus(new Decimal(bps).mul(direction).div(10_000)));
}

/** The venue tick must cover the stress in the adverse direction. The signal band and risk gates bound that tick. */
export function fastEntryLimit(quote: Decimal, tick: Decimal, direction: 1 | -1): Decimal {
  const stressed = stressedEntryPrice(quote, direction);
  return legalEntryLimit(stressed, tick, direction === 1 ? -1 : 1);
}
