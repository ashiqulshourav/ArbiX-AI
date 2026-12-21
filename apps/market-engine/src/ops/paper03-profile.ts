import { Decimal } from "decimal.js";
import { calculatePaperTakerFee } from "../config/trading-fees.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import { paperCapitalCharge, paperReservationAmount, validateMaximumSafetyCapitalLimit,
  type CapitalConfigurationSnapshot } from "../portfolio/capital-allocation-manager.js";
import type { VirtualWallet } from "../portfolio/virtual-wallet.js";
import { researchSizes, sharedQuantityGrid } from "./paper-research-sizes.js";

export const PAPER03_PAIR_ENV = "ARBIX_PAPER_03_PAIR";
export const PAPER03_MARK_ENV = "ARBIX_PAPER_03_BTC_MARK_USDT";
export const PAPER03_ETH_MARK_ENV = "ARBIX_PAPER_03_ETH_MARK_USDT";
export const PAPER03_WINDOW_MS = 90_000;
export const PAPER03_SUBMISSION_LIMIT = 1;
export const PAPER03_VENUES = Object.freeze(["binance", "bybit"] as const);

const pairs = {
  "BTC/USDT": { baseAsset: "BTC", markEnv: PAPER03_MARK_ENV },
  "ETH/USDT": { baseAsset: "ETH", markEnv: PAPER03_ETH_MARK_ENV },
} as const;
type Paper03Pair = keyof typeof pairs;
const [buyExchange, sellExchange] = PAPER03_VENUES;
const bookPriceChecks = new Set(["priceTickSize", "minPrice", "maxPrice"]);

export function resolvePaper03Selection(environment: NodeJS.ProcessEnv): { symbol: Paper03Pair; reference: string } | undefined {
  const selection = environment[PAPER03_PAIR_ENV];
  const btcMark = environment[PAPER03_MARK_ENV];
  const ethMark = environment[PAPER03_ETH_MARK_ENV];
  if (selection === undefined && btcMark === undefined && ethMark === undefined) return undefined;

  const symbol = selection ?? "BTC/USDT";
  if (symbol !== "BTC/USDT" && symbol !== "ETH/USDT") {
    throw new Error(`${PAPER03_PAIR_ENV} must select exactly one pair, BTC/USDT or ETH/USDT.`);
  }
  const reference = environment[pairs[symbol].markEnv];
  if (reference === undefined || (symbol === "BTC/USDT" ? ethMark : btcMark) !== undefined) {
    throw new Error(`PAPER-03 ${symbol} requires only its matching reference mark in ${pairs[symbol].markEnv}.`);
  }
  return { symbol, reference };
}

export function createPaper03Profile(reference: string, startupCeiling = "50", symbol: Paper03Pair = "BTC/USDT") {
  if (symbol !== "BTC/USDT" && symbol !== "ETH/USDT") throw new Error("Unsupported PAPER-03 pair.");
  const { baseAsset, markEnv } = pairs[symbol];
  if (!/^\d+(?:\.\d+)?$/.test(reference)) throw new Error(`${markEnv} must be a decimal ${symbol} reference price.`);
  const referenceMark = new Decimal(reference);
  if (!referenceMark.isFinite() || !referenceMark.gt(0)) {
    throw new Error(`${markEnv} must be a positive ${symbol} reference price.`);
  }
  const ceiling = Decimal.min(validateMaximumSafetyCapitalLimit(startupCeiling), "40").toFixed();
  const perVenue = new Decimal(ceiling).div(2);
  const sellInventory = perVenue.mul("0.9").div(referenceMark).toDecimalPlaces(8, Decimal.ROUND_DOWN);
  if (!sellInventory.gt(0)) throw new Error(`PAPER-03 cannot fund ${baseAsset} inventory at the supplied reference price.`);

  return Object.freeze({
    symbol,
    venues: PAPER03_VENUES,
    baseAsset,
    referenceMark,
    fundedDirection: { buyExchange, sellExchange },
    capital: {
      maximumSafetyCapitalLimit: ceiling,
      globalMaxCapitalAllocation: ceiling,
      exchangeAllocations: { binance: perVenue.toFixed(), bybit: perVenue.toFixed() },
    },
    initialBalances: { binance: { USDT: perVenue.toFixed() }, bybit: { [baseAsset]: sellInventory.toFixed() } },
  });
}

export type Paper03Profile = ReturnType<typeof createPaper03Profile>;

function referenceLegs(market: MappedMarket, profile: Paper03Profile, quantity: string) {
  const notional = profile.referenceMark.mul(quantity).toFixed();
  const feeInputs = { quantity, notional, averagePrice: profile.referenceMark.toFixed(),
    baseAsset: market.baseAsset, quoteAsset: market.quoteAsset };
  return profile.venues.map((exchange) => ({ exchange, notional, quantity,
    fee: calculatePaperTakerFee({ ...feeInputs, exchange }) }));
}

function hasLegalReferenceSize(market: MappedMarket, profile: Paper03Profile, quantity: string, notional: string): boolean {
  return profile.venues.every((venue) => {
    const rules = market.exchanges[venue];
    if (!rules?.priceTickSize) return false;
    // Price bounds and ticks need executable book levels.
    return validateMarketOrderRules(rules, quantity, notional).checks.every(({ status, rule }) =>
      status === "passed" || bookPriceChecks.has(rule));
  });
}

export function selectPaper03Quantity(
  market: MappedMarket | undefined,
  profile: Paper03Profile,
  wallet: Pick<VirtualWallet, "getBalance">,
  capital: CapitalConfigurationSnapshot,
): string {
  if (market?.symbol !== profile.symbol || !market.exchanges.binance || !market.exchanges.bybit) {
    throw new Error(`PAPER-03 requires healthy Binance and Bybit ${profile.symbol} rule catalogues before starting feeds.`);
  }
  const { baseAsset, quoteAsset } = market;
  const pairedCapacity = Decimal.min(new Decimal(capital.globalMaxCapitalAllocation).div(2),
    capital.exchangeAllocations[buyExchange] ?? "0", capital.exchangeAllocations[sellExchange] ?? "0");
  const sizes = researchSizes(profile.venues.map((venue) => market.exchanges[venue]), profile.referenceMark);
  for (const size of sizes.reverse()) {
    if (size.targetUsdt > 15 || !("quantity" in size)) continue;
    const { quantity } = size;
    const legs = referenceLegs(market, profile, quantity);
    const notional = legs[0]!.notional;
    if (!hasLegalReferenceSize(market, profile, quantity, notional)) continue;
    const hold = paperReservationAmount({ buyCost: notional, sellRevenue: notional,
      buyFee: legs[0]!.fee.quoteValue, sellFee: legs[1]!.fee.quoteValue });
    if (pairedCapacity.lt(hold)) continue;
    const available = (exchange: typeof PAPER03_VENUES[number], asset: string, amount: Decimal) =>
      new Decimal(wallet.getBalance(exchange, asset)).gte(amount);
    if (legs.some((buy, index) => {
      const sell = legs[1 - index]!;
      const buyFee = buy.fee.asset === quoteAsset ? buy.fee.amount : "0";
      const sellFee = sell.fee.asset === baseAsset ? sell.fee.amount : "0";
      return available(buy.exchange, quoteAsset, paperCapitalCharge(notional, buyFee)) &&
        available(sell.exchange, baseAsset, paperCapitalCharge(quantity, sellFee)) &&
        [buy, sell].every(({ exchange, fee }) => fee.asset === quoteAsset || fee.asset === baseAsset ||
          available(exchange, fee.asset, new Decimal(fee.amount)));
    })) return quantity;
  }
  throw new Error(`PAPER-03 found no funded shared ${baseAsset} size at the 10 or 15 USDT targets under current venue rules.`);
}

export function describePaper03BidirectionalFunding(market: MappedMarket, profile: Paper03Profile, quantity: string) {
  const rules = profile.venues.map((venue) => market.exchanges[venue]);
  const grid = sharedQuantityGrid(rules);
  if (!grid || rules.some((rule) => !rule?.minNotional)) return null;
  const minNotional = Decimal.max(...rules.map((rule) => rule!.minNotional!));
  const minimumQuantity = Decimal.max(grid.minimum, minNotional.div(profile.referenceMark))
    .div(grid.step).ceil().mul(grid.step).toFixed();

  const requirements = (size: string) => {
    const legs = referenceLegs(market, profile, size);
    const notional = legs[0]!.notional;
    if (!hasLegalReferenceSize(market, profile, size, notional) || legs.some(({ fee }) => fee.asset !== market.quoteAsset)) return null;
    const perVenue = Object.fromEntries(legs.map(({ exchange, fee }) => [exchange, {
      quoteRequired: paperCapitalCharge(notional, fee.amount).toFixed(), baseRequired: size,
    }]));
    const seedValue = legs.reduce((total, { fee }) => total.plus(notional).plus(notional).plus(fee.amount), new Decimal(0));
    return { quantity: size, perVenue, seedValueAtReference: seedValue.toFixed(),
      fitsTrialCeiling: seedValue.lte(profile.capital.maximumSafetyCapitalLimit) };
  };
  return { sharedGrid: grid.step.toFixed(), selectedSize: requirements(quantity), minimumLegalSize: requirements(minimumQuantity) };
}
