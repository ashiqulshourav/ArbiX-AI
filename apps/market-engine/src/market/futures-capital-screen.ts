import { Decimal } from "decimal.js";
import type { BinanceCatalogueInstrument, FuturesCapitalScreen, PaperOperatorPolicy } from "@arbix/shared-types";
import { futuresTakerFee } from "../config/futures-fees.js";
import { MARKET_METADATA_MAX_AGE_MS } from "./market-rule-metadata.js";
import { sharedQuantityGrid } from "./quantity-grid.js";

export const observationCapital = { budget: "20", gross: "50", stressedLoss: "0.5" } as const;
type Reason = FuturesCapitalScreen["reasonCodes"][number];
type Evidence = { observedAt: number; bookAt: number; markAt: number; tickerAt: number; nextFundingAt: number;
  bid: string; ask: string; bidQty: string; askQty: string; mark: string; funding: string; quoteVolume: string; high: string; low: string };

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function amount(value: unknown, signed = false): Decimal | null {
  return typeof value === "string" && value.length <= 48 && /^-?\d+(\.\d+)?$/.test(value) &&
    (signed || !value.startsWith("-")) ? new Decimal(value) : null;
}

export function futuresCapitalScreen(instrument: BinanceCatalogueInstrument, value: unknown, rulesAt: number, now: number): FuturesCapitalScreen {
  const reasons: Reason[] = [];
  const raw = record(value);
  const at = typeof raw?.observedAt === "number" && Number.isSafeInteger(raw.observedAt) && raw.observedAt > 0 ? raw.observedAt : null;
  const result: FuturesCapitalScreen = { state: "unavailable", observedAt: at, reasonCodes: reasons, quantity: null, notional: null,
    initialMargin: null, requiredCash: null, roundTripFees: null, stressedLoss: null, spreadBps: null, range24hBps: null };
  if (!raw || at === null) { reasons.push("price-unavailable"); return result; }
  result.expiresAt = Math.min(at, rulesAt) + MARKET_METADATA_MAX_AGE_MS;
  if ([rulesAt, at].some((time) => time > now || now - time >= MARKET_METADATA_MAX_AGE_MS)) {
    reasons.push("stale-screen"); return result;
  }
  if (instrument.tradingStatus !== "TRADING" || instrument.contractType !== "PERPETUAL" || instrument.marginAsset !== "USDT" ||
      instrument.quoteAsset !== "USDT") {
    reasons.push("unsupported-contract"); return { ...result, state: "rejected" };
  }
  const rules = instrument.rules;
  const quantityGrid = rules.quantityStep && rules.marketQuantityStep && rules.minQuantity && rules.marketMinQuantity &&
    rules.maxQuantity && rules.marketMaxQuantity && rules.marketMinNotional && rules.priceTick &&
    sharedQuantityGrid([{ quantityStepSize: rules.quantityStep, marketQuantityStepSize: rules.marketQuantityStep,
      minQuantity: rules.minQuantity, marketMinQuantity: rules.marketMinQuantity,
      maxQuantity: rules.maxQuantity, marketMaxQuantity: rules.marketMaxQuantity }]);
  if (!quantityGrid || instrument.reasons.some((reason) => !["fee-unavailable", "liquidity-unavailable", "resource-budget-denied",
    "resource-budget-unavailable", "insufficient-liquidity"].includes(reason))) {
    reasons.push("trading-rules-unavailable"); return result;
  }
  const timestampsClose = (time: unknown, maxAge: number) => typeof time === "number" && Number.isSafeInteger(time) && time <= now &&
    time <= at + 1_500 && at - time <= maxAge;
  const bid = amount(raw.bid), ask = amount(raw.ask), mark = amount(raw.mark);
  if (!bid?.gt(0) || !ask?.gte(bid) || !mark?.gt(0) || !timestampsClose(raw.bookAt, 15_000) || !timestampsClose(raw.markAt, 15_000)) {
    reasons.push("price-unavailable"); return result;
  }
  let quantity = Decimal.max(quantityGrid.minimum, new Decimal(rules.marketMinNotional!).div(Decimal.min(mark, bid)))
    .div(quantityGrid.step).ceil().mul(quantityGrid.step);
  if (quantity.mul(Decimal.min(mark, bid)).lt(rules.marketMinNotional!)) quantity = quantity.plus(quantityGrid.step);
  const notional = Decimal.max(mark, ask).mul(quantity);
  result.quantity = quantity.toFixed();
  result.notional = notional.toFixed();
  result.initialMargin = result.notional;
  if (!quantityGrid.maximum || quantity.gt(quantityGrid.maximum) || rules.marketMaxNotional && notional.gt(rules.marketMaxNotional)) {
    reasons.push("trading-rules-unavailable"); return result;
  }
  if (notional.gt(observationCapital.gross)) reasons.push("gross-cap-exceeded");
  if (notional.gt(observationCapital.budget)) reasons.push("margin-budget-exceeded");
  if (!amount(raw.bidQty)?.gte(quantity) || !amount(raw.askQty)?.gte(quantity)) reasons.push("depth-insufficient");
  const spread = ask.minus(bid).mul(20_000).div(ask.plus(bid));
  result.spreadBps = spread.toDecimalPlaces(4).toFixed();
  if (spread.gt(25)) reasons.push("spread-too-wide");
  if (!timestampsClose(raw.tickerAt, 120_000) || !amount(raw.quoteVolume)?.gte(10_000_000)) reasons.push("turnover-insufficient");
  const high = amount(raw.high), low = amount(raw.low);
  if (high && low?.gt(0) && high.gte(low)) result.range24hBps = high.minus(low).div(mark).mul(10_000).toDecimalPlaces(4).toFixed();
  const funding = amount(raw.funding, true);
  if (!funding || typeof raw.nextFundingAt !== "number" || !Number.isSafeInteger(raw.nextFundingAt) || raw.nextFundingAt <= now) reasons.push("funding-unavailable");
  else result.expiresAt = Math.min(result.expiresAt, raw.nextFundingAt);
  if (funding?.abs().gt("0.0015")) reasons.push("funding-too-high");
  if (!instrument.fee) reasons.push("fee-unavailable");
  const rate = instrument.fee && Decimal.max(instrument.fee.buyTaker, instrument.fee.sellTaker);
  if (rate && funding) {
    const stressedNotional = notional.mul("1.01");
    const fees = futuresTakerFee(notional, rate).plus(futuresTakerFee(stressedNotional, rate));
    const fundingReserve = stressedNotional.mul(funding.abs());
    const requiredCash = notional.plus(fees).plus(fundingReserve);
    const stressedLoss = ask.minus(bid).mul(quantity).plus(notional.mul("0.01")).plus(fees).plus(fundingReserve);
    result.roundTripFees = fees.toFixed();
    result.requiredCash = requiredCash.toFixed();
    result.stressedLoss = stressedLoss.toFixed();
    if (requiredCash.gt(observationCapital.budget) && !reasons.includes("margin-budget-exceeded")) reasons.push("margin-budget-exceeded");
    if (stressedLoss.gt(observationCapital.stressedLoss)) reasons.push("stressed-loss-exceeded");
  }
  return { ...result, state: reasons.length ? "rejected" : "compatible" };
}

export function applyCapitalPolicy(screen: FuturesCapitalScreen, permitted: boolean, policy?: PaperOperatorPolicy): FuturesCapitalScreen {
  const breaches = (value: string | null, limit: string | null | undefined) => !!value && !!limit && new Decimal(value).gt(limit);
  if (!permitted || breaches(screen.requiredCash, policy?.futuresBudget) || breaches(screen.notional, policy?.maxExposure) ||
      breaches(screen.stressedLoss, policy?.maxPositionLoss)) {
    return { ...screen, state: "rejected", reasonCodes: [...screen.reasonCodes, "operator-policy-blocked"] };
  }
  return screen;
}

export type FuturesScreenEvidence = Evidence;
