import { Decimal } from "decimal.js";
import { calculateBuyVwap, calculateSellVwap } from "./vwap-calculator.js";

export interface DepthProfitResult {
  quantity: string;
  buyAveragePrice: string;
  sellAveragePrice: string;
  buyCost: string;
  sellRevenue: string;
  buyFee: string;
  sellFee: string;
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

  const buy = calculateBuyVwap(buyAsks, quantity);
  const sell = calculateSellVwap(sellBids, quantity);

  if (!buy.fullyFilled || !sell.fullyFilled) {
    return null;
  }

  const buyCost = new Decimal(buy.totalCost);
  const sellRevenue = new Decimal(sell.totalCost);

  const buyFee = buyCost.mul(buyFeeRateDecimal);
  const sellFee = sellRevenue.mul(sellFeeRateDecimal);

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
    totalFees: totalFees.toString(),
    grossProfit: grossProfit.toString(),
    netProfit: netProfit.toString(),
    netRoi: netRoi.toString(),
    profitable: netProfit.gt(0),
    fullyFilled: true,
  };
}
