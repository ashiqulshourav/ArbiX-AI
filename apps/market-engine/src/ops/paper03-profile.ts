import { Decimal } from "decimal.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import { validateMaximumSafetyCapitalLimit } from "../portfolio/capital-allocation-manager.js";
import { RESEARCH_VENUES, researchSizes } from "./paper-research-sizes.js";

export const PAPER03_MARK_ENV = "ARBIX_PAPER_03_BTC_MARK_USDT";
export const PAPER03_WINDOW_MS = 90_000;
export const PAPER03_SUBMISSION_LIMIT = 1;

const bookPriceChecks = new Set(["priceTickSize", "minPrice", "maxPrice"]);

export function createPaper03Profile(reference: string, startupCeiling = "50") {
  if (!/^\d+(?:\.\d+)?$/.test(reference)) throw new Error(`${PAPER03_MARK_ENV} must be a decimal BTC/USDT reference price.`);
  const referenceMark = new Decimal(reference);
  if (!referenceMark.isFinite() || !referenceMark.gt(0)) {
    throw new Error(`${PAPER03_MARK_ENV} must be a positive BTC/USDT reference price.`);
  }
  const ceiling = Decimal.min(validateMaximumSafetyCapitalLimit(startupCeiling), "40").toFixed();
  const perVenue = new Decimal(ceiling).div(2);
  const sellInventory = perVenue.mul("0.9").div(referenceMark).toDecimalPlaces(8, Decimal.ROUND_DOWN);
  if (!sellInventory.gt(0)) throw new Error("PAPER-03 cannot fund BTC inventory at the supplied reference price.");

  return {
    referenceMark,
    sellInventory,
    capital: {
      maximumSafetyCapitalLimit: ceiling,
      globalMaxCapitalAllocation: ceiling,
      exchangeAllocations: { binance: perVenue.toFixed(), bybit: perVenue.toFixed() },
    },
    initialBalances: { binance: { USDT: perVenue.toFixed() }, bybit: { BTC: sellInventory.toFixed() } },
  };
}

export type Paper03Profile = ReturnType<typeof createPaper03Profile>;

export function selectPaper03Quantity(market: MappedMarket | undefined, profile: Paper03Profile): string {
  if (market?.symbol !== "BTC/USDT" || !market.exchanges.binance || !market.exchanges.bybit) {
    throw new Error("PAPER-03 requires healthy Binance and Bybit BTC/USDT rule catalogues before starting feeds.");
  }
  const sizes = researchSizes(market, profile.referenceMark);
  for (const size of sizes.reverse()) {
    if (size.targetUsdt > 15 || !("quantity" in size) || profile.sellInventory.lt(size.quantity)) continue;
    const notional = profile.referenceMark.mul(size.quantity).toFixed();
    if (RESEARCH_VENUES.every((venue) => {
      const rules = market.exchanges[venue]!;
      const check = validateMarketOrderRules(rules, size.quantity, notional);
      // Size against the reference notional. Price bounds and ticks need the executable book levels.
      return rules.priceTickSize && check.checks.every(({ status, rule }) => status === "passed" || bookPriceChecks.has(rule));
    })) return size.quantity;
  }
  throw new Error("PAPER-03 found no funded shared BTC size at the 10 or 15 USDT targets under current venue rules.");
}
