export const FUTURES_DATA_SOURCES = ["exchangeInfo", "depth", "premiumIndex", "fundingRate", "klines", "openInterest"] as const;
export const FUTURES_DATA_FAILURES = ["network", "timeout", "upstream", "stale", "invalid"] as const;
export interface FuturesDataDiagnostic {
  endpoint: (typeof FUTURES_DATA_SOURCES)[number];
  failure: (typeof FUTURES_DATA_FAILURES)[number];
  symbol: string;
  at: number;
  status?: number;
}

export const FUTURES_CAPITAL_REASONS = [
  "unsupported-contract", "trading-rules-unavailable", "stale-screen", "price-unavailable", "fee-unavailable",
  "depth-insufficient", "spread-too-wide", "turnover-insufficient", "funding-unavailable", "funding-too-high",
  "gross-cap-exceeded", "margin-budget-exceeded", "stressed-loss-exceeded", "operator-policy-blocked",
] as const;
export interface FuturesCapitalScreen {
  state: "compatible" | "rejected" | "unavailable";
  observedAt: number | null;
  expiresAt?: number;
  reasonCodes: readonly (typeof FUTURES_CAPITAL_REASONS)[number][];
  quantity: string | null;
  notional: string | null;
  initialMargin: string | null;
  requiredCash: string | null;
  roundTripFees: string | null;
  stressedLoss: string | null;
  spreadBps: string | null;
  range24hBps: string | null;
}
