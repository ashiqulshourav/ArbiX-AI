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

export type PaperSide = "buy" | "sell";

export function paperTakerRate(fee: ExchangeFee, side: PaperSide): string {
  return String(side === "sell" ? fee.paperSellTaker ?? fee.taker : fee.taker);
}

export interface FeeCharge {
  readonly asset: string;
  readonly amount: string;
  readonly quoteValue: string;
}

export function calculatePaperTakerFee(params: {
  readonly exchange: string;
  readonly feeInfo: ExchangeFee;
  readonly side?: PaperSide;
  readonly quantity: string;
  readonly notional: string;
  readonly averagePrice: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly previousFill?: { quantity: string; notional: string; feeAsset: string | null; feeAmount: string };
}): FeeCharge {
  const fee = params.feeInfo;
  if (!fee || params.exchange !== "binance" || fee.venue !== undefined && fee.venue !== params.exchange ||
      !Number.isFinite(Number(fee.taker)) || Number(fee.taker) < 0 || Number(fee.taker) >= 1 ||
      typeof fee.taker === "string" && !/^0(?:\.\d+)?$/.test(fee.taker)) {
    throw new Error(`Invalid paper fee configuration for ${params.exchange}.`);
  }
  if (fee.paperSellFeeAsset && !params.side) throw new Error("Side is required for this paper fee model.");
  const rate = new Decimal(paperTakerRate(fee, params.side ?? "buy"));
  const quantity = new Decimal(params.quantity);
  const notional = new Decimal(params.notional);
  const averagePrice = new Decimal(params.averagePrice);
  const denomination = params.side === "sell" ? fee.paperSellFeeAsset ?? fee.paperFeeAsset : fee.paperFeeAsset;
  const decimals = params.side === "sell" ? fee.paperSellFeeDecimals ?? fee.paperFeeDecimals : fee.paperFeeDecimals;

  if (!denomination || decimals !== undefined && (!Number.isSafeInteger(decimals) || decimals < 0 || decimals > 18)) {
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
