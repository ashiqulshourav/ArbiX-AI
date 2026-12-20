import { Decimal } from "decimal.js";
import { calculatePaperTakerFee } from "../config/trading-fees.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import { paperCapitalCharge, paperReservationAmount, validateMaximumSafetyCapitalLimit,
  type CapitalConfigurationSnapshot } from "../portfolio/capital-allocation-manager.js";
import type { VirtualWallet } from "../portfolio/virtual-wallet.js";
import { RESEARCH_VENUES, researchSizes } from "./paper-research-sizes.js";

export const PAPER03_PAIR_ENV = "ARBIX_PAPER_03_PAIR";
export const PAPER03_MARK_ENV = "ARBIX_PAPER_03_BTC_MARK_USDT";
export const PAPER03_ETH_MARK_ENV = "ARBIX_PAPER_03_ETH_MARK_USDT";
export const PAPER03_WINDOW_MS = 90_000;
export const PAPER03_SUBMISSION_LIMIT = 1;

const pairs = {
  "BTC/USDT": { baseAsset: "BTC", markEnv: PAPER03_MARK_ENV },
  "ETH/USDT": { baseAsset: "ETH", markEnv: PAPER03_ETH_MARK_ENV },
} as const;
type Paper03Pair = keyof typeof pairs;
const [buyExchange, sellExchange] = RESEARCH_VENUES;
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
  const buyQuote = new Decimal(wallet.getBalance(buyExchange, quoteAsset));
  const sellBase = new Decimal(wallet.getBalance(sellExchange, baseAsset));
  const pairedCapacity = Decimal.min(new Decimal(capital.globalMaxCapitalAllocation).div(2),
    capital.exchangeAllocations[buyExchange] ?? "0", capital.exchangeAllocations[sellExchange] ?? "0");
  const sizes = researchSizes(market, profile.referenceMark);
  for (const size of sizes.reverse()) {
    if (size.targetUsdt > 15 || !("quantity" in size)) continue;
    const { quantity } = size;
    const notional = profile.referenceMark.mul(quantity).toFixed();
    const feeInputs = { quantity, notional, averagePrice: profile.referenceMark.toFixed(), baseAsset, quoteAsset };
    const buyFee = calculatePaperTakerFee({ ...feeInputs, exchange: buyExchange });
    const sellFee = calculatePaperTakerFee({ ...feeInputs, exchange: sellExchange });
    const hold = paperReservationAmount({ buyCost: notional, sellRevenue: notional,
      buyFee: buyFee.quoteValue, sellFee: sellFee.quoteValue });
    if (pairedCapacity.lt(hold) || buyQuote.lt(paperCapitalCharge(notional, buyFee.asset === quoteAsset ? buyFee.amount : "0")) ||
        sellBase.lt(paperCapitalCharge(quantity, sellFee.asset === baseAsset ? sellFee.amount : "0"))) continue;
    if (RESEARCH_VENUES.every((venue) => {
      const rules = market.exchanges[venue]!;
      const check = validateMarketOrderRules(rules, quantity, notional);
      // Size against the reference notional. Price bounds and ticks need the executable book levels.
      return rules.priceTickSize && check.checks.every(({ status, rule }) => status === "passed" || bookPriceChecks.has(rule));
    })) return quantity;
  }
  throw new Error(`PAPER-03 found no funded shared ${baseAsset} size at the 10 or 15 USDT targets under current venue rules.`);
}
