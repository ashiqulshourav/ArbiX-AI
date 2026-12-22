import { Decimal } from "decimal.js";
import type { SpotMarket } from "./market-discovery.js";

export const MARKET_METADATA_REFRESH_MS = 60_000;
export const MARKET_METADATA_MAX_AGE_MS = 300_000;

const ruleFields = [
  "minPrice", "maxPrice", "priceTickSize", "quantityStepSize", "marketQuantityStepSize",
  "minQuantity", "marketMinQuantity", "maxQuantity", "marketMaxQuantity", "minNotional", "maxNotional",
] as const satisfies readonly (keyof SpotMarket)[];
const numericRule = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function hasValidRules(market: SpotMarket): boolean {
  const values = new Map<(typeof ruleFields)[number], Decimal>();
  for (const field of ruleFields) {
    const value = market[field];
    if (value === undefined) continue;
    if (typeof value !== "string" || !numericRule.test(value) || !Number.isFinite(Number(value))) return false;
    const parsed = new Decimal(value);
    if (!parsed.isFinite() || !parsed.gt(0)) return false;
    values.set(field, parsed);
  }
  return ([
    ["minPrice", "maxPrice"], ["minQuantity", "maxQuantity"], ["minNotional", "maxNotional"],
    ["marketMinQuantity", "marketMaxQuantity"], ["minQuantity", "marketMaxQuantity"],
    ["marketMinQuantity", "maxQuantity"],
  ] as const).every(([min, max]) => {
    const minimum = values.get(min);
    const maximum = values.get(max);
    return !minimum || !maximum || minimum.lte(maximum);
  });
}

export function canReplaceMarketRules(previous: SpotMarket, next: SpotMarket): boolean {
  return hasValidRules(next) && ruleFields.every((field) =>
    previous[field] === undefined || next[field] !== undefined);
}
