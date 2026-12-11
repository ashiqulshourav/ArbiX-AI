export type FeeVerificationStatus = "estimated" | "verified";

export interface ExchangeFee {
  maker: number;
  taker: number;
  status: FeeVerificationStatus;
  source: string;
}

// Published baseline rates, not verified personal account rates.
// Rates are decimal fractions: 0.001 = 0.1%.

export const TRADING_FEES: Record<string, ExchangeFee> = {
  binance: {
    maker: 0.001,
    taker: 0.001,
    status: "estimated",
    source: "Published regular spot baseline",
  },
  okx: {
    maker: 0.001,
    taker: 0.001,
    status: "estimated",
    source: "Published regular spot baseline",
  },
  bybit: {
    maker: 0.001,
    taker: 0.001,
    status: "estimated",
    source: "Published VIP 0 spot baseline",
  },
};

export function getTakerFee(exchange: string): number {
  const fee = TRADING_FEES[exchange.toLowerCase()];

  if (!fee) {
    throw new Error(`Trading fee not configured: ${exchange}`);
  }

  return fee.taker;
}

export function getTakerFeeInfo(exchange: string): ExchangeFee {
  const fee = TRADING_FEES[exchange.toLowerCase()];

  if (!fee) {
    throw new Error(`Trading fee not configured: ${exchange}`);
  }

  return fee;
}
