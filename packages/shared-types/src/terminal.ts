export type TerminalProduct = "spot" | "usdm";
export type TerminalInstrumentId = `binance:${TerminalProduct}:${string}`;

export function terminalInstrumentId(product: TerminalProduct, symbol: string): TerminalInstrumentId {
  if (!/^[A-Z0-9]{1,24}USDT$/.test(symbol)) throw new Error("Invalid Binance USDT instrument symbol.");
  return `binance:${product}:${symbol}`;
}

export type TerminalFreshness = "fresh" | "stale" | "unavailable";
export const TERMINAL_PAGE_SIZE = 30;

export interface TerminalPosition {
  id: string;
  instrumentId: TerminalInstrumentId;
  product: TerminalProduct;
  symbol: string;
  side: "LONG" | "SHORT";
  entry: string;
  mark: string | null;
  quantity: string;
  exposure: string | null;
  unrealizedPnl: string | null;
  stopLoss: string;
  takeProfit: string;
  liquidationPrice: string | null;
  freshness: TerminalFreshness;
}

export interface TerminalAccountProjection {
  balance: string;
  equity: string | null;
  realizedPnl: string;
  unrealizedPnl: string | null;
  tradingFees: string;
  fundingPnl: string;
  availableMargin: string | null;
  freshness: TerminalFreshness;
}

export interface TerminalCandle {
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
}

export interface TerminalChart {
  positionId: string;
  instrumentId: TerminalInstrumentId;
  candles: readonly TerminalCandle[];
  overlays: readonly { kind: "entry" | "exit" | "sl" | "tp"; price: string; time: number }[];
}

export interface TerminalProjection {
  source: "fixture";
  asOf: number;
  spot: TerminalAccountProjection;
  futures: TerminalAccountProjection;
  total: {
    equity: string | null;
    realizedPnl: string;
    unrealizedPnl: string | null;
    freshness: TerminalFreshness;
  };
  positions: {
    total: number; offset: number; nextOffset: number | null; rows: readonly TerminalPosition[];
  } | null;
  chart?: TerminalChart | null;
}
