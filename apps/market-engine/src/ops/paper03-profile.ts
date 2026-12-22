import { Decimal } from "decimal.js";
import { calculatePaperTakerFee, findTakerFeeInfo, getTakerFeeInfo, paperTakerRate, RECEIVED_SPOT_FEE_MODEL, type ExchangeFee, type PaperSide } from "../config/trading-fees.js";
import type { SpotFeeLookup } from "../config/spot-fee-config.js";
import { CORE_MARKET_VENUES, type ExchangeId } from "../market/market-discovery.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import { paperCapitalCharge, paperReservationAmount, validateMaximumSafetyCapitalLimit,
  type CapitalAllocationManager, type CapitalConfigurationSnapshot } from "../portfolio/capital-allocation-manager.js";
import type { InitialWalletBalances, VirtualWallet } from "../portfolio/virtual-wallet.js";
import { researchSizes, sharedQuantityGrid } from "./paper-research-sizes.js";

export const PAPER03_PAIR_ENV = "ARBIX_PAPER_03_PAIR";
export const PAPER03_MARK_ENV = "ARBIX_PAPER_03_BTC_MARK_USDT";
export const PAPER03_ETH_MARK_ENV = "ARBIX_PAPER_03_ETH_MARK_USDT";
export const PAPER03_FUNDING_ENV = "ARBIX_PAPER_03_FUNDING";
export const PAPER03_WINDOW_MS = 90_000;
export const PAPER03_SUBMISSION_LIMIT = 1;
export const PAPER03_VENUES = Object.freeze(["binance", "bybit"] as const);
export const OFFLINE_PAPER03_VENUES = Object.freeze([...CORE_MARKET_VENUES] as const);

const pairs = {
  "BTC/USDT": { baseAsset: "BTC", markEnv: PAPER03_MARK_ENV },
  "ETH/USDT": { baseAsset: "ETH", markEnv: PAPER03_ETH_MARK_ENV },
} as const;
type Paper03Pair = keyof typeof pairs;
type Paper03Funding = "single-direction" | "bidirectional";
const [buyExchange, sellExchange] = PAPER03_VENUES;
const bookPriceChecks = new Set(["priceTickSize", "minPrice", "maxPrice"]);

export function resolvePaper03Selection(environment: NodeJS.ProcessEnv):
  { symbol: Paper03Pair; reference: string; funding: Paper03Funding } | undefined {
  const selection = environment[PAPER03_PAIR_ENV];
  const btcMark = environment[PAPER03_MARK_ENV];
  const ethMark = environment[PAPER03_ETH_MARK_ENV];
  const funding = environment[PAPER03_FUNDING_ENV] ?? "single-direction";
  if (funding !== "single-direction" && funding !== "bidirectional") {
    throw new Error(`${PAPER03_FUNDING_ENV} must be single-direction or bidirectional.`);
  }
  if (selection === undefined && btcMark === undefined && ethMark === undefined && environment[PAPER03_FUNDING_ENV] === undefined) return undefined;

  const symbol = selection ?? "BTC/USDT";
  if (symbol !== "BTC/USDT" && symbol !== "ETH/USDT") {
    throw new Error(`${PAPER03_PAIR_ENV} must select exactly one pair, BTC/USDT or ETH/USDT.`);
  }
  const reference = environment[pairs[symbol].markEnv];
  if (reference === undefined || (symbol === "BTC/USDT" ? ethMark : btcMark) !== undefined) {
    throw new Error(`PAPER-03 ${symbol} requires only its matching reference mark in ${pairs[symbol].markEnv}.`);
  }
  return { symbol, reference, funding };
}

export function createPaper03Profile(reference: string, startupCeiling = "50", symbol: Paper03Pair = "BTC/USDT",
  funding: Paper03Funding = "single-direction"): Paper03Profile {
  if (symbol !== "BTC/USDT" && symbol !== "ETH/USDT") throw new Error("Unsupported PAPER-03 pair.");
  const { baseAsset, markEnv } = pairs[symbol];
  if (!/^\d+(?:\.\d+)?$/.test(reference)) throw new Error(`${markEnv} must be a decimal ${symbol} reference price.`);
  const referenceMark = new Decimal(reference);
  if (!referenceMark.isFinite() || !referenceMark.gt(0)) {
    throw new Error(`${markEnv} must be a positive ${symbol} reference price.`);
  }
  const ceiling = Decimal.min(validateMaximumSafetyCapitalLimit(startupCeiling), "40").toFixed();
  const perVenue = new Decimal(ceiling).div(2);
  if (funding !== "single-direction" && funding !== "bidirectional") throw new Error("Invalid PAPER-03 funding mode.");
  const bidirectional = funding === "bidirectional";
  const quoteSeed = bidirectional ? perVenue.div(2) : perVenue;
  // Pool both assets locally at each venue, leaving one percent of the total marked budget unused.
  const sellInventory = perVenue.mul(bidirectional ? "0.49" : "0.9")
    .div(referenceMark).toDecimalPlaces(8, Decimal.ROUND_DOWN);
  if (!sellInventory.gt(0)) throw new Error(`PAPER-03 cannot fund ${baseAsset} inventory at the supplied reference price.`);

  return Object.freeze({
    funding,
    symbol,
    venues: PAPER03_VENUES,
    baseAsset,
    referenceMark,
    fundedDirection: bidirectional ? null : Object.freeze({ buyExchange, sellExchange }),
    capital: {
      maximumSafetyCapitalLimit: ceiling,
      globalMaxCapitalAllocation: ceiling,
      exchangeAllocations: { binance: perVenue.toFixed(), bybit: perVenue.toFixed() },
    },
    initialBalances: bidirectional
      ? { binance: { USDT: quoteSeed.toFixed(), [baseAsset]: sellInventory.toFixed() },
          bybit: { USDT: quoteSeed.toFixed(), [baseAsset]: sellInventory.toFixed() } }
      : { binance: { USDT: quoteSeed.toFixed() }, bybit: { [baseAsset]: sellInventory.toFixed() } },
  });
}

export interface Paper03Profile {
  readonly funding: Paper03Funding;
  readonly symbol: Paper03Pair;
  readonly baseAsset: "BTC" | "ETH";
  readonly referenceMark: Decimal;
  readonly venues: readonly ExchangeId[];
  readonly fundedDirection: { readonly buyExchange: ExchangeId; readonly sellExchange: ExchangeId } | null;
  readonly capital: { readonly maximumSafetyCapitalLimit: string; readonly globalMaxCapitalAllocation: string;
    readonly exchangeAllocations: Partial<Record<ExchangeId, string>> };
  readonly initialBalances: InitialWalletBalances;
}

/** The operator environment still constructs only the two-venue profile. */
export function createOfflinePaper03Profile(
  reference: string,
  symbol: Paper03Pair,
  initialBalances: InitialWalletBalances,
  exchangeAllocations: Paper03Profile["capital"]["exchangeAllocations"],
  startupCeiling = "50",
): Paper03Profile {
  const profile = createPaper03Profile(reference, startupCeiling, symbol);
  let markedSeed = new Decimal(0);
  const balances: InitialWalletBalances = {};
  for (const [venue, assets] of Object.entries(initialBalances)) {
    if (!OFFLINE_PAPER03_VENUES.some((approved) => approved === venue)) throw new Error("Unsupported offline PAPER-03 wallet venue.");
    const entries = Object.entries(assets);
    for (const [asset, raw] of entries) {
      if (asset !== profile.baseAsset && asset !== "USDT") throw new Error("Unsupported offline PAPER-03 wallet asset.");
      const amount = new Decimal(raw);
      if (!amount.isFinite() || amount.lt(0)) throw new Error("Invalid offline PAPER-03 wallet balance.");
      markedSeed = markedSeed.plus(asset === "USDT" ? amount : amount.mul(profile.referenceMark));
    }
    balances[venue as ExchangeId] = Object.freeze(Object.fromEntries(entries));
  }
  if (markedSeed.gt(profile.capital.maximumSafetyCapitalLimit)) {
    throw new Error(`Offline PAPER-03 opening inventory requires ${markedSeed.toFixed()} USDT at reference and exceeds the trial ceiling.`);
  }
  return Object.freeze({ ...profile, venues: OFFLINE_PAPER03_VENUES, fundedDirection: null,
    initialBalances: Object.freeze(balances), capital: Object.freeze({ ...profile.capital,
      exchangeAllocations: Object.freeze({ ...exchangeAllocations }) }) });
}

function referenceLegs(market: MappedMarket, profile: Paper03Profile, quantity: string, venues = profile.venues) {
  const notional = profile.referenceMark.mul(quantity).toFixed();
  const feeInputs = { quantity, notional, averagePrice: profile.referenceMark.toFixed(),
    baseAsset: market.baseAsset, quoteAsset: market.quoteAsset };
  return venues.map((exchange) => ({ exchange, notional, quantity,
    fee: calculatePaperTakerFee({ ...feeInputs, exchange }) }));
}

function hasLegalReferenceSize(market: MappedMarket, venues: readonly ExchangeId[], quantity: string, notional: string): boolean {
  return venues.every((venue) => {
    const rules = market.exchanges[venue];
    if (!rules?.priceTickSize) return false;
    // Price bounds and ticks need executable book levels.
    return validateMarketOrderRules(rules, quantity, notional).checks.every(({ status, rule }) =>
      status === "passed" || bookPriceChecks.has(rule));
  });
}

function referenceFee(market: MappedMarket, profile: Paper03Profile, exchange: ExchangeId, configured?: SpotFeeLookup): ExchangeFee {
  if (!configured) return getTakerFeeInfo(exchange, profile.funding === "bidirectional" ? RECEIVED_SPOT_FEE_MODEL : undefined);
  const fee = configured(exchange, market.symbol);
  if (!fee) throw new Error(`Spot fee configuration is missing for ${market.symbol} on ${exchange}.`);
  return fee;
}

function referenceFunding(market: MappedMarket, profile: Paper03Profile, quantity: string,
  buyExchange: ExchangeId, sellExchange: ExchangeId, buy: ExchangeFee, sell: ExchangeFee) {
  const notional = profile.referenceMark.mul(quantity).toFixed();
  const inputs = { quantity, notional, averagePrice: profile.referenceMark.toFixed(),
    baseAsset: market.baseAsset, quoteAsset: market.quoteAsset };
  const buyFee = calculatePaperTakerFee({ ...inputs, exchange: buyExchange, feeInfo: buy, side: "buy" });
  const sellFee = calculatePaperTakerFee({ ...inputs, exchange: sellExchange, feeInfo: sell, side: "sell" });
  return { buyExchange, sellExchange,
    amount: paperReservationAmount({ buyCost: notional, sellRevenue: notional, buyFee: buyFee.quoteValue, sellFee: sellFee.quoteValue }),
    quoteAsset: market.quoteAsset, quantityAsset: market.baseAsset, quantity,
    buyQuoteRequired: paperCapitalCharge(notional, buyFee.asset === market.quoteAsset ? buyFee.amount : "0").toString(),
    sellBaseRequired: paperCapitalCharge(quantity, sellFee.asset === market.baseAsset ? sellFee.amount : "0").toString(),
  };
}

export function selectPaper03Quantity(
  market: MappedMarket | undefined,
  profile: Paper03Profile,
  wallet: Pick<VirtualWallet, "getBalance">,
  capital: CapitalConfigurationSnapshot,
  configured?: SpotFeeLookup,
  admission?: Pick<CapitalAllocationManager, "getFundingStatus">,
): string {
  if (market?.symbol !== profile.symbol || !market.exchanges.binance || !market.exchanges.bybit) {
    throw new Error(`PAPER-03 requires healthy Binance and Bybit ${profile.symbol} rule catalogues before starting feeds.`);
  }
  const { baseAsset, quoteAsset } = market;
  const fees = profile.venues.map((venue) => referenceFee(market, profile, venue, configured));
  const pairedCapacity = Decimal.min(new Decimal(capital.globalMaxCapitalAllocation).div(2),
    capital.exchangeAllocations[buyExchange] ?? "0", capital.exchangeAllocations[sellExchange] ?? "0");
  const sizes = researchSizes(profile.venues.map((venue) => market.exchanges[venue]), profile.referenceMark);
  for (const size of sizes.reverse()) {
    if (size.targetUsdt > 15 || !("quantity" in size)) continue;
    const { quantity } = size;
    const notional = profile.referenceMark.mul(quantity).toFixed();
    if (!hasLegalReferenceSize(market, profile.venues, quantity, notional)) continue;
    if (profile.venues.some((buy, index) => {
      const sell = profile.venues[1 - index]!;
      const requirements = referenceFunding(market, profile, quantity, buy, sell, fees[index]!, fees[1 - index]!);
      return admission ? admission.getFundingStatus(requirements, wallet) === "funded"
        : pairedCapacity.gte(requirements.amount) &&
          new Decimal(wallet.getBalance(buy, quoteAsset)).gte(requirements.buyQuoteRequired) &&
          new Decimal(wallet.getBalance(sell, baseAsset)).gte(requirements.sellBaseRequired);
    })) return quantity;
  }
  throw new Error(`PAPER-03 found no funded shared ${baseAsset} size at the 10 or 15 USDT targets under current venue rules.`);
}

function minimumReferenceQuantity(market: MappedMarket, venues: readonly ExchangeId[], mark: Decimal) {
  const rules = venues.map((venue) => market.exchanges[venue]);
  const grid = sharedQuantityGrid(rules);
  if (!grid || rules.some((rule) => !rule?.minNotional)) return null;
  const minNotional = Decimal.max(...rules.map((rule) => rule!.minNotional!));
  const quantity = Decimal.max(grid.minimum, minNotional.div(mark))
    .div(grid.step).ceil().mul(grid.step).toFixed();
  return { grid, quantity };
}

export function selectBidirectionalPaper03Sizes(
  market: MappedMarket | undefined, profile: Paper03Profile, wallet: Pick<VirtualWallet, "getBalance">,
  capital: Pick<CapitalAllocationManager, "getFundingStatus" | "getReservedWalletBalance" | "getStatus">,
  configured?: SpotFeeLookup,
): readonly string[] {
  const venues = PAPER03_VENUES;
  const minimum = market?.symbol === profile.symbol && minimumReferenceQuantity(market, venues, profile.referenceMark);
  if (!market || !minimum) throw new Error("Bidirectional PAPER-03 requires complete Binance and Bybit rules.");
  const { grid } = minimum;
  const mark = profile.referenceMark;
  const least = new Decimal(minimum.quantity);
  const status = capital.getStatus(0);
  const pairedCapacity = new Decimal(status.activeGlobalCapitalLimit).minus(status.activeGlobalExposure).div(2);
  const fees = venues.map((venue) => referenceFee(market, profile, venue, configured));
  const feeRates = fees.flatMap((fee) => (["buy", "sell"] as const).map((side) => paperTakerRate(fee, side)));
  const notionalCapacity = Decimal.min(pairedCapacity, ...venues.map((venue) => new Decimal(status.exchangeAllocations[venue] ?? "0")
    .minus(status.activeExchangeExposure[venue] ?? "0"))).div(new Decimal(1).plus(Decimal.max(...feeRates)));
  const feeFactor = (fee: ExchangeFee, side: PaperSide, asset: "quote" | "base") =>
    new Decimal(1).plus((side === "buy" ? fee.paperFeeAsset : fee.paperSellFeeAsset ?? fee.paperFeeAsset)?.kind === asset
      ? paperTakerRate(fee, side) : "0");
  const ceilings = venues.flatMap((venue, index) => {
    const rule = market.exchanges[venue]!;
    const quote = new Decimal(wallet.getBalance(venue, market.quoteAsset)).minus(capital.getReservedWalletBalance(venue, market.quoteAsset));
    const base = new Decimal(wallet.getBalance(venue, market.baseAsset)).minus(capital.getReservedWalletBalance(venue, market.baseAsset));
    return [quote.div(mark).div(feeFactor(fees[index]!, "buy", "quote")), base.div(feeFactor(fees[index]!, "sell", "base")),
      ...(rule.maxNotional === undefined ? [] : [new Decimal(rule.maxNotional).div(mark)])];
  });
  let largest = Decimal.min(notionalCapacity.div(mark), ...ceilings, ...(grid.maximum ? [grid.maximum] : []))
    .div(grid.step).floor().mul(grid.step);
  const fundedAt = (quantity: string) => {
    const notional = mark.mul(quantity).toFixed();
    if (!hasLegalReferenceSize(market, venues, quantity, notional)) return false;
    return venues.every((buy, index) => {
      const sell = venues[1 - index]!;
      return capital.getFundingStatus(referenceFunding(market, profile, quantity, buy, sell, fees[index]!, fees[1 - index]!), wallet) === "funded";
    });
  };
  if (largest.lt(least) || !fundedAt(least.toFixed())) {
    throw new Error("Bidirectional PAPER-03 found no shared size funded in both directions.");
  }
  if (largest.gt(least) && !fundedAt(largest.toFixed())) {
    // Exact rounded charges at the edge can exceed the unrounded ceiling. Search the shared grid.
    let low = least.div(grid.step);
    let high = largest.div(grid.step);
    while (high.minus(low).gt(1)) {
      const midpoint = low.plus(high).div(2).floor();
      if (fundedAt(midpoint.mul(grid.step).toFixed())) low = midpoint;
      else high = midpoint;
    }
    largest = low.mul(grid.step);
  }
  const middle = least.plus(largest).div(2).div(grid.step).floor().mul(grid.step);
  return Object.freeze([...new Set([least, middle, largest].map((size) => size.toFixed()))]);
}

export function describePaper03BidirectionalFunding(market: MappedMarket, profile: Paper03Profile, quantity: string,
  configured?: SpotFeeLookup) {
  const minimum = minimumReferenceQuantity(market, profile.venues, profile.referenceMark);
  if (!minimum) return null;
  const fees = profile.venues.map((venue) => referenceFee(market, profile, venue, configured));

  const requirements = (size: string) => {
    if (!hasLegalReferenceSize(market, profile.venues, size, profile.referenceMark.mul(size).toFixed())) return null;
    const [forward, reverse] = profile.venues.map((buy, i) =>
      referenceFunding(market, profile, size, buy, profile.venues[1 - i]!, fees[i]!, fees[1 - i]!));
    const perVenue = {
      [buyExchange]: { quoteRequired: forward!.buyQuoteRequired, baseRequired: reverse!.sellBaseRequired },
      [sellExchange]: { quoteRequired: reverse!.buyQuoteRequired, baseRequired: forward!.sellBaseRequired },
    };
    const seedValue = Object.values(perVenue).reduce((total, { quoteRequired, baseRequired }) =>
      total.plus(quoteRequired).plus(profile.referenceMark.mul(baseRequired)), new Decimal(0));
    return { quantity: size, perVenue, seedValueAtReference: seedValue.toFixed(),
      fitsTrialCeiling: seedValue.lte(profile.capital.maximumSafetyCapitalLimit) };
  };
  return { sharedGrid: minimum.grid.step.toFixed(), selectedSize: requirements(quantity), minimumLegalSize: requirements(minimum.quantity) };
}

export function sizeOfflinePaper03Routes(
  market: MappedMarket,
  profile: Paper03Profile,
  wallet: Pick<VirtualWallet, "getBalance">,
  capital: Pick<CapitalAllocationManager, "getFundingStatus">,
) {
  const available = profile.venues.filter((venue) => {
    const rule = market.exchanges[venue];
    return rule?.minNotional && (venue !== "okx" || !!rule.okxRuleEvidence) &&
      findTakerFeeInfo(venue)?.paperFeeAsset?.kind === "quote";
  });
  function requirements(venues: readonly ExchangeId[], quantity: string) {
    const legs = referenceLegs(market, profile, quantity, venues);
    const notional = legs[0]!.notional;
    if (!hasLegalReferenceSize(market, venues, quantity, notional)) return [];
    return legs.flatMap((buy) => legs.filter((sell) => sell !== buy).map((sell) => {
      const hold = paperReservationAmount({ buyCost: notional, sellRevenue: notional,
        buyFee: buy.fee.quoteValue, sellFee: sell.fee.quoteValue });
      const buyQuoteRequired = paperCapitalCharge(notional, buy.fee.amount).toFixed();
      return { buyExchange: buy.exchange, sellExchange: sell.exchange,
        amount: hold, quoteAsset: market.quoteAsset, quantityAsset: market.baseAsset, quantity,
        buyQuoteRequired, sellBaseRequired: quantity, markedSeed: new Decimal(buyQuoteRequired).plus(notional).toFixed() };
    }));
  }

  const minimumRouteFunding = available.flatMap((buy) => available.filter((sell) => sell !== buy).flatMap((sell) => {
    const pair = [buy, sell];
    const minimum = minimumReferenceQuantity(market, pair, profile.referenceMark);
    return minimum ? requirements(pair, minimum.quantity).filter((route) => route.buyExchange === buy) : [];
  }));
  const venueSets: readonly (readonly ExchangeId[])[] = available.length === 3 ? [available, PAPER03_VENUES] : [available];
  for (const venues of venueSets) {
    const sizes = researchSizes(venues.map((venue) => market.exchanges[venue]), profile.referenceMark);
    for (const size of sizes.reverse()) {
      if (size.targetUsdt > 15 || !("quantity" in size)) continue;
      const funded = requirements(venues, size.quantity).some((route) =>
        (!venues.includes("okx") || route.buyExchange === "okx" || route.sellExchange === "okx") &&
        capital.getFundingStatus(route, wallet) === "funded");
      if (funded) return { quantity: size.quantity, venues, minimumRouteFunding };
    }
  }
  const requirementsText = minimumRouteFunding.map((route) =>
    `${route.buyExchange} buy / ${route.sellExchange} sell: ${route.buyQuoteRequired} USDT + ${route.sellBaseRequired} ${market.baseAsset}, ${route.amount} USDT hold per venue`);
  throw new Error(`Offline PAPER-03 found no funded shared size. Minimum at reference: ${requirementsText.join("; ") || "unavailable"}.`);
}
