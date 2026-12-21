import { Decimal } from "decimal.js";
import type { SpotMarket } from "../market/market-discovery.js";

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

type QuantityRules = Pick<SpotMarket, "quantityStepSize" | "marketQuantityStepSize" | "minQuantity" |
  "marketMinQuantity" | "maxQuantity" | "marketMaxQuantity">;

export function sharedQuantityGrid(rules: readonly (QuantityRules | undefined)[]) {
  if (rules.length < 2 || rules.some((rule) => !rule?.quantityStepSize)) return null;
  const steps = rules.flatMap((rule) => [rule?.quantityStepSize, rule?.marketQuantityStepSize])
    .filter((step): step is string => step !== undefined).map((step) => new Decimal(step));
  if (steps.some((step) => !step.isFinite() || !step.gt(0))) return null;
  const places = Math.max(...steps.map((step) => step.decimalPlaces()));
  if (places > 18) return null;
  const scale = new Decimal(10).pow(places);
  const ticks = steps.reduce((grid, step) => commonMultiple(grid, BigInt(step.mul(scale).toFixed(0))), 1n);
  const grid = new Decimal(ticks.toString()).div(scale);
  const minima = rules.flatMap((rule) => [rule?.minQuantity, rule?.marketMinQuantity]);
  const maxima = rules.flatMap((rule) => [rule?.maxQuantity, rule?.marketMaxQuantity]);
  const minimum = Decimal.max(grid, ...minima.filter((value): value is string => value !== undefined));
  const definedMaxima = maxima.filter((value): value is string => value !== undefined);
  return { step: grid, minimum, maximum: definedMaxima.length ? Decimal.min(...definedMaxima) : null };
}

export function researchSizes(rules: readonly (QuantityRules | undefined)[], mark: Decimal): ResearchSize[] {
  const grid = sharedQuantityGrid(rules);
  if (!grid) return RESEARCH_TARGETS.map((targetUsdt) => ({ targetUsdt, reason: "quantityRulesUnavailable" }));
  return RESEARCH_TARGETS.map((targetUsdt) => {
    const target = new Decimal(targetUsdt).div(mark);
    const limit = grid.maximum ? Decimal.min(target, grid.maximum) : target;
    const quantity = limit.div(grid.step).floor().mul(grid.step);
    return quantity.lt(grid.minimum) ? { targetUsdt, reason: "belowMinimumQuantity" }
      : { targetUsdt, quantity: quantity.toFixed() };
  });
}
