import { Decimal } from "decimal.js";
import { calculatePaperTakerFee, paperTakerRate, type ExchangeFee, type FeeCharge, type PaperSide } from "../config/trading-fees.js";
import { calculateBuyVwap, calculateSellVwap } from "./vwap-calculator.js";

export interface DepthProfitResult {
  quantity: string;
  buyAveragePrice: string;
  sellAveragePrice: string;
  buyCost: string;
  sellRevenue: string;
  buyFee: string;
  sellFee: string;
  buyFeeAmount: string;
  buyFeeAsset: string;
  sellFeeAmount: string;
  sellFeeAsset: string;
  totalFees: string;
  grossProfit: string;
  netProfit: string;
  netRoi: string;
  profitable: boolean;
  fullyFilled: boolean;
}

export function calculateDepthProfit(params: {
  buyAsks: { price: string; quantity: string }[];
  sellBids: { price: string; quantity: string }[];
  quantity: string;
  buyFeeRate: string;
  sellFeeRate: string;
  buyFeeInfo?: ExchangeFee;
  sellFeeInfo?: ExchangeFee;
  buyExchange?: string;
  sellExchange?: string;
  baseAsset?: string;
  quoteAsset?: string;
}): DepthProfitResult | null {
  const { buyAsks, sellBids, quantity, buyFeeRate, sellFeeRate } = params;

  const buyFeeRateDecimal = new Decimal(buyFeeRate);
  const sellFeeRateDecimal = new Decimal(sellFeeRate);

  if (
    !buyFeeRateDecimal.isFinite() ||
    !sellFeeRateDecimal.isFinite() ||
    buyFeeRateDecimal.lt(0) ||
    sellFeeRateDecimal.lt(0)
  ) {
    throw new Error("Invalid trading fee rate.");
  }
  if (
    (params.buyFeeInfo && !new Decimal(paperTakerRate(params.buyFeeInfo, "buy")).eq(buyFeeRateDecimal)) ||
    (params.sellFeeInfo && !new Decimal(paperTakerRate(params.sellFeeInfo, "sell")).eq(sellFeeRateDecimal))
  ) {
    throw new Error("Configured fee information does not match the supplied fee rates.");
  }

  const buy = calculateBuyVwap(buyAsks, quantity);
  const sell = calculateSellVwap(sellBids, quantity);

  if (!buy.fullyFilled || !sell.fullyFilled) {
    return null;
  }

  const buyCost = new Decimal(buy.totalCost);
  const sellRevenue = new Decimal(sell.totalCost);

  const buyFeeCharge = calculateDepthFee({
    side: "buy",
    feeInfo: params.buyFeeInfo,
    exchange: params.buyExchange,
    quantity,
    notional: buyCost,
    averagePrice: buy.averagePrice,
    rate: buyFeeRateDecimal,
    baseAsset: params.baseAsset,
    quoteAsset: params.quoteAsset,
  });
  const sellFeeCharge = calculateDepthFee({
    side: "sell",
    feeInfo: params.sellFeeInfo,
    exchange: params.sellExchange,
    quantity,
    notional: sellRevenue,
    averagePrice: sell.averagePrice,
    rate: sellFeeRateDecimal,
    baseAsset: params.baseAsset,
    quoteAsset: params.quoteAsset,
  });
  const buyFee = new Decimal(buyFeeCharge.quoteValue);
  const sellFee = new Decimal(sellFeeCharge.quoteValue);

  const totalFees = buyFee.plus(sellFee);
  const grossProfit = sellRevenue.minus(buyCost);
  const netProfit = grossProfit.minus(totalFees);

  const netRoi = buyCost.gt(0)
    ? netProfit.div(buyCost).mul(100)
    : new Decimal(0);

  return {
    quantity,
    buyAveragePrice: buy.averagePrice,
    sellAveragePrice: sell.averagePrice,
    buyCost: buyCost.toString(),
    sellRevenue: sellRevenue.toString(),
    buyFee: buyFee.toString(),
    sellFee: sellFee.toString(),
    buyFeeAmount: buyFeeCharge.amount,
    buyFeeAsset: buyFeeCharge.asset,
    sellFeeAmount: sellFeeCharge.amount,
    sellFeeAsset: sellFeeCharge.asset,
    totalFees: totalFees.toString(),
    grossProfit: grossProfit.toString(),
    netProfit: netProfit.toString(),
    netRoi: netRoi.toString(),
    profitable: netProfit.gt(0),
    fullyFilled: true,
  };
}

function calculateDepthFee(params: {
  readonly side: PaperSide;
  readonly feeInfo: ExchangeFee | undefined;
  readonly exchange: string | undefined;
  readonly quantity: string;
  readonly notional: Decimal;
  readonly averagePrice: string;
  readonly rate: Decimal;
  readonly baseAsset: string | undefined;
  readonly quoteAsset: string | undefined;
}): FeeCharge {
  if (params.feeInfo && params.exchange && params.baseAsset && params.quoteAsset) {
    return calculatePaperTakerFee({
      exchange: params.exchange,
      side: params.side,
      feeInfo: params.feeInfo,
      quantity: params.quantity,
      notional: params.notional.toString(),
      averagePrice: params.averagePrice,
      baseAsset: params.baseAsset,
      quoteAsset: params.quoteAsset,
    });
  }

  const amount = params.notional.mul(params.rate);
  return { asset: params.quoteAsset ?? "QUOTE_ESTIMATE", amount: amount.toString(), quoteValue: amount.toString() };
}
