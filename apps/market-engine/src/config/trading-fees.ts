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
  maker: number;
  taker: number;
  status: FeeVerificationStatus;
  source: string;
  venue?: string;
  version?: string;
  /** Paper accounting denomination; it is not account-specific exchange verification. */
  paperFeeAsset?: PaperFeeAsset;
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
  return getTakerFeeInfo(exchange).taker;
}

function validTakerFee(exchange: string, fee?: ExchangeFee): fee is ExchangeFee {
  return !!fee && Number.isFinite(fee.taker) && fee.taker >= 0 && fee.taker < 1 &&
    (exchange !== "okx" || (fee.venue === exchange && fee.status === "estimated" &&
      typeof fee.source === "string" && !!fee.source.trim() && typeof fee.version === "string" &&
      !!fee.version.trim() && fee.paperFeeAsset?.kind === "quote"));
}

export function findTakerFeeInfo(exchange: string): ExchangeFee | undefined {
  const id = exchange.toLowerCase();
  const fee = TRADING_FEES[id];
  return validTakerFee(id, fee) ? fee : undefined;
}

export function getTakerFeeInfo(exchange: string): ExchangeFee {
  const fee = findTakerFeeInfo(exchange);
  if (!fee) throw new Error(`Trading fee not configured or invalid: ${exchange}`);
  return fee;
}

export function calculatePaperTakerFee(params: {
  readonly exchange: string;
  readonly feeInfo?: ExchangeFee;
  readonly quantity: string;
  readonly notional: string;
  readonly averagePrice: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
}): FeeCharge {
  const fee = params.feeInfo ?? getTakerFeeInfo(params.exchange);
  if (!validTakerFee(params.exchange.toLowerCase(), fee)) {
    throw new Error(`Invalid paper fee configuration for ${params.exchange}.`);
  }
  const rate = new Decimal(String(fee.taker));
  const quantity = new Decimal(params.quantity);
  const notional = new Decimal(params.notional);
  const averagePrice = new Decimal(params.averagePrice);
  const denomination = fee.paperFeeAsset;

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

  if (denomination.kind === "base") {
    const amount = quantity.mul(rate);
    return { asset: params.baseAsset, amount: amount.toString(), quoteValue: amount.mul(averagePrice).toString() };
  }
  if (denomination.kind === "quote") {
    const amount = notional.mul(rate);
    return { asset: params.quoteAsset, amount: amount.toString(), quoteValue: amount.toString() };
  }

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
