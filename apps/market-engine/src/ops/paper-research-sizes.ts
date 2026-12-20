import { Decimal } from "decimal.js";
import type { MappedMarket } from "../market/market-mapper.js";

export const RESEARCH_TARGETS = [10, 15, 20] as const;
export const RESEARCH_VENUES = ["binance", "bybit"] as const;
export type ResearchTarget = typeof RESEARCH_TARGETS[number];
export type ResearchSize = { targetUsdt: ResearchTarget; quantity: string } |
  { targetUsdt: ResearchTarget; reason: "quantityRulesUnavailable" | "belowMinimumQuantity" };

function commonMultiple(left: bigint, right: bigint): bigint {
  let x = left;
  let y = right;
  while (y !== 0n) [x, y] = [y, x % y];
  return left / x * right;
}

export function researchSizes(market: MappedMarket, mark: Decimal): ResearchSize[] {
  const rules = RESEARCH_VENUES.map((venue) => market.exchanges[venue]);
  if (rules.some((rule) => !rule?.quantityStepSize)) {
    return RESEARCH_TARGETS.map((targetUsdt) => ({ targetUsdt, reason: "quantityRulesUnavailable" }));
  }
  const steps = rules.flatMap((rule) => [rule?.quantityStepSize, rule?.marketQuantityStepSize])
    .filter((step): step is string => step !== undefined).map((step) => new Decimal(step));
  const places = Math.max(...steps.map((step) => step.decimalPlaces()));
  if (places > 18 || steps.some((step) => !step.isFinite() || !step.gt(0))) {
    return RESEARCH_TARGETS.map((targetUsdt) => ({ targetUsdt, reason: "quantityRulesUnavailable" }));
  }
  const scale = new Decimal(10).pow(places);
  const ticks = steps.reduce((grid, step) => commonMultiple(grid, BigInt(step.mul(scale).toFixed(0))), 1n);
  const grid = new Decimal(ticks.toString()).div(scale);
  const minima = rules.flatMap((rule) => [rule?.minQuantity, rule?.marketMinQuantity]);
  const maxima = rules.flatMap((rule) => [rule?.maxQuantity, rule?.marketMaxQuantity]);
  const minimum = Decimal.max(grid, ...minima.filter((value): value is string => value !== undefined));
  return RESEARCH_TARGETS.map((targetUsdt) => {
    const target = new Decimal(targetUsdt).div(mark);
    const limit = Decimal.min(target, ...maxima.filter((value): value is string => value !== undefined));
    const quantity = limit.div(grid).floor().mul(grid);
    return quantity.lt(minimum) ? { targetUsdt, reason: "belowMinimumQuantity" }
      : { targetUsdt, quantity: quantity.toFixed() };
  });
}
