import { getTakerFee } from "../config/trading-fees.js";

export interface ProfitResult {
  buyExchange: string;
  sellExchange: string;
  quantity: number;
  buyCost: number;
  sellRevenue: number;
  buyFee: number;
  sellFee: number;
  totalFees: number;
  grossProfit: number;
  netProfit: number;
  netRoi: number;
  profitable: boolean;
}

export function calculateNetProfit(
  buyExchange: string,
  sellExchange: string,
  buyPrice: number,
  sellPrice: number,
  quantity: number,
): ProfitResult {
  const buyCost = buyPrice * quantity;
  const sellRevenue = sellPrice * quantity;

  const buyFeeRate = getTakerFee(buyExchange);
  const sellFeeRate = getTakerFee(sellExchange);

  const buyFee = buyCost * buyFeeRate;
  const sellFee = sellRevenue * sellFeeRate;

  const grossProfit = sellRevenue - buyCost;
  const totalFees = buyFee + sellFee;
  const netProfit = grossProfit - totalFees;

  const netRoi = buyCost > 0 ? (netProfit / buyCost) * 100 : 0;

  return {
    buyExchange,
    sellExchange,
    quantity,
    buyCost,
    sellRevenue,
    buyFee,
    sellFee,
    totalFees,
    grossProfit,
    netProfit,
    netRoi,
    profitable: netProfit > 0,
  };
}
