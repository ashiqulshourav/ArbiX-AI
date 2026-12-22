import { Decimal } from "decimal.js";

export type FeeVerificationStatus = "estimated" | "verified";

export type PaperFeeAsset =
  | { readonly kind: "base" }
  | { readonly kind: "quote" }
  | {
      readonly kind: "third";
      readonly asset: string;
      /** Quote value of one fee token, supplied by paper configuration. */
      readonly quotePerUnit: string;
    };

export interface ExchangeFee {
  maker: number | string;
  taker: number | string;
  status: FeeVerificationStatus;
  source: string;
  venue?: string;
  version?: string;
  /** Paper accounting denomination; it is not account-specific exchange verification. */
  paperFeeAsset?: PaperFeeAsset;
  paperSellFeeAsset?: PaperFeeAsset;
  /** Maximum paper fee precision in the charged asset for the rounded model. */
  paperFeeDecimals?: number;
  paperSellFeeDecimals?: number;
  paperSellTaker?: string;
}

export const RECEIVED_SPOT_FEE_MODEL = "spot-received-v1";
export const CONFIGURED_SPOT_FEE_MODEL = "spot-configured-v1";
export type PaperFeeModel = typeof RECEIVED_SPOT_FEE_MODEL | typeof CONFIGURED_SPOT_FEE_MODEL;
export type PaperSide = "buy" | "sell";

export function paperTakerRate(fee: ExchangeFee, side: PaperSide): string {
  return String(side === "sell" ? fee.paperSellTaker ?? fee.taker : fee.taker);
}

export interface FeeCharge {
  readonly asset: string;
  readonly amount: string;
  readonly quoteValue: string;
}

// Published baseline rates, not verified personal account rates.
// Rates are decimal fractions: 0.001 = 0.1%.

export const TRADING_FEES: Record<string, ExchangeFee> = {
  binance: {
    maker: 0.001,
    taker: 0.001,
    status: "estimated",
    source: "Published regular spot baseline",
    // Existing quote-denominated paper estimate, explicitly not an exchange-account claim.
    paperFeeAsset: { kind: "quote" },
  },
  okx: {
    venue: "okx",
    maker: 0.001,
    taker: 0.001,
    status: "estimated",
    source: "Repository OKX spot paper assumption",
    version: "okx-spot-paper-v1",
    paperFeeAsset: { kind: "quote" },
  },
  bybit: {
    maker: 0.001,
    taker: 0.001,
    status: "estimated",
    source: "Published VIP 0 spot baseline",
    paperFeeAsset: { kind: "quote" },
  },
};

export function getTakerFee(exchange: string): number {
  return Number(getTakerFeeInfo(exchange).taker);
}

function validTakerFee(exchange: string, fee?: ExchangeFee): fee is ExchangeFee {
  return !!fee && (typeof fee.taker === "number" || /^0(?:\.\d+)?$/.test(fee.taker)) &&
    Number.isFinite(Number(fee.taker)) && Number(fee.taker) >= 0 && Number(fee.taker) < 1 &&
    (fee.paperFeeDecimals === undefined || (Number.isSafeInteger(fee.paperFeeDecimals) && fee.paperFeeDecimals >= 0 && fee.paperFeeDecimals <= 18)) &&
    (fee.paperSellFeeAsset === undefined || fee.paperSellFeeAsset.kind === "quote" || fee.paperSellFeeAsset.kind === "base" || fee.paperSellFeeAsset.kind === "third") &&
    (exchange !== "okx" || (fee.venue === exchange && fee.status === "estimated" &&
      typeof fee.source === "string" && !!fee.source.trim() && typeof fee.version === "string" &&
      !!fee.version.trim() && fee.paperFeeAsset?.kind === "quote" &&
      (fee.paperSellFeeAsset === undefined || fee.paperSellFeeAsset.kind === "quote")));
}

// Versioned estimates for the explicitly selected received-asset paper model.
// Eight decimals and upward rounding are simulator policy, not exchange statements.
const receivedSpotFees: Readonly<Partial<Record<string, ExchangeFee>>> = Object.fromEntries([
  ["binance", "Binance published regular spot schedule"],
  ["bybit", "Bybit published VIP 0 crypto-to-crypto spot schedule"],
].map(([venue, source]) => [venue, Object.freeze({
  venue, source, version: RECEIVED_SPOT_FEE_MODEL, status: "estimated", maker: 0.001, taker: 0.001,
  paperFeeAsset: Object.freeze({ kind: "base" }), paperSellFeeAsset: Object.freeze({ kind: "quote" }),
  paperFeeDecimals: 8,
})]));

export function findTakerFeeInfo(exchange: string, model?: PaperFeeModel): ExchangeFee | undefined {
  const id = exchange.toLowerCase();
  const fee = model === undefined ? TRADING_FEES[id] : model === RECEIVED_SPOT_FEE_MODEL ? receivedSpotFees[id] : undefined;
  return validTakerFee(id, fee) ? fee : undefined;
}

export function getTakerFeeInfo(exchange: string, model?: PaperFeeModel): ExchangeFee {
  const fee = findTakerFeeInfo(exchange, model);
  if (!fee) throw new Error(`Trading fee not configured or invalid: ${exchange}`);
  return fee;
}

export function calculatePaperTakerFee(params: {
  readonly exchange: string;
  readonly feeInfo?: ExchangeFee;
  readonly side?: PaperSide;
  readonly quantity: string;
  readonly notional: string;
  readonly averagePrice: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly previousFill?: { quantity: string; notional: string; feeAsset: string | null; feeAmount: string };
}): FeeCharge {
  const fee = params.feeInfo ?? getTakerFeeInfo(params.exchange);
  if (!validTakerFee(params.exchange.toLowerCase(), fee)) {
    throw new Error(`Invalid paper fee configuration for ${params.exchange}.`);
  }
  if (fee.paperSellFeeAsset && !params.side) throw new Error("Side is required for this paper fee model.");
  const rate = new Decimal(paperTakerRate(fee, params.side ?? "buy"));
  const quantity = new Decimal(params.quantity);
  const notional = new Decimal(params.notional);
  const averagePrice = new Decimal(params.averagePrice);
  const denomination = params.side === "sell" ? fee.paperSellFeeAsset ?? fee.paperFeeAsset : fee.paperFeeAsset;
  const decimals = params.side === "sell" ? fee.paperSellFeeDecimals ?? fee.paperFeeDecimals : fee.paperFeeDecimals;

  if (!denomination) {
    throw new Error(`Paper fee asset is not configured for ${params.exchange}.`);
  }
  if (
    !rate.isFinite() || rate.isNegative() || rate.gte(1) ||
    !quantity.isFinite() || quantity.lte(0) ||
    !notional.isFinite() || notional.lte(0) ||
    !averagePrice.isFinite() || averagePrice.lte(0)
  ) {
    throw new Error(`Invalid paper fee configuration or execution values for ${params.exchange}.`);
  }

  if (denomination.kind === "base" || denomination.kind === "quote") {
    const isBase = denomination.kind === "base";
    const asset = isBase ? params.baseAsset : params.quoteAsset;
    const basis = isBase ? quantity : notional;
    const previous = params.previousFill;
    let amount = basis.mul(rate);
    if (decimals !== undefined) {
      if (previous?.feeAsset && previous.feeAsset !== asset) throw new Error("Paper fee asset changed across partial fills.");
      const priorBasis = isBase ? previous?.quantity : previous?.notional;
      amount = basis.plus(priorBasis ?? "0").mul(rate).toDecimalPlaces(decimals, Decimal.ROUND_UP)
        .minus(previous?.feeAmount ?? "0");
    }
    if (amount.lt(0) || (decimals !== undefined && amount.gte(basis))) {
      throw new Error("Rounded paper fee is incompatible with the fill amount.");
    }
    return { asset, amount: amount.toString(), quoteValue: (isBase ? amount.mul(averagePrice) : amount).toString() };
  }

  if (denomination.kind !== "third" || decimals !== undefined) throw new Error("Unsupported paper fee denomination.");
  const asset = denomination.asset.trim().toUpperCase();
  const quotePerUnit = new Decimal(denomination.quotePerUnit);
  if (!asset || asset === params.baseAsset.toUpperCase() || asset === params.quoteAsset.toUpperCase() ||
      !quotePerUnit.isFinite() || quotePerUnit.lte(0)) {
    throw new Error(`Invalid third-asset paper fee configuration for ${params.exchange}.`);
  }
  const quoteValue = notional.mul(rate);
  const ConservativeDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_UP });
  const amount = new ConservativeDecimal(quoteValue.toString())
    .div(denomination.quotePerUnit);
  const chargedQuoteValue = new Decimal(amount.toString()).mul(quotePerUnit);
  return { asset, amount: amount.toString(), quoteValue: chargedQuoteValue.toString() };
}

type FilledFee = { filledAmount: string; feeAsset: string | null; feeAmount: string };

export function paperFilledBaseFee(fill: FilledFee, baseAsset: unknown, model: unknown): string | undefined {
  if ((model === RECEIVED_SPOT_FEE_MODEL || model === CONFIGURED_SPOT_FEE_MODEL) && fill.feeAsset === baseAsset) return fill.feeAmount;
}

/** Matched gross fills expense their fees. Only the unmatched portion needs an offset. */
export function unmatchedPaperBase(buy: FilledFee, sell: FilledFee, baseAsset: string, model?: PaperFeeModel): Decimal {
  return unmatchedBaseAfterFees(
    { filledAmount: buy.filledAmount, baseFeeAmount: paperFilledBaseFee(buy, baseAsset, model) },
    { filledAmount: sell.filledAmount, baseFeeAmount: paperFilledBaseFee(sell, baseAsset, model) },
  );
}

export function unmatchedBaseAfterFees(
  buy: { filledAmount: string; baseFeeAmount?: string }, sell: { filledAmount: string; baseFeeAmount?: string },
): Decimal {
  const delta = new Decimal(buy.filledAmount).minus(sell.filledAmount);
  if (delta.isZero()) return delta;
  const excess = delta.gt(0) ? buy : sell;
  if (excess.baseFeeAmount === undefined) return delta;
  const feeOnExcess = new Decimal(excess.baseFeeAmount).mul(delta.abs()).div(excess.filledAmount);
  return delta.minus(feeOnExcess);
}
