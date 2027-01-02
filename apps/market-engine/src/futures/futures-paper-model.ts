import { Decimal } from "decimal.js";
import type { BinanceFuturesFee, TerminalInstrumentId } from "@arbix/shared-types";
import type { PriceLevel } from "../orderbook/order-book.js";
import type { PaperProfitState } from "../portfolio/paper-profit-management.js";
import type { FuturesRiskAndLeverageManager, FuturesRiskInput, FuturesRiskTier,
  GuardedFuturesRiskEvidence } from "../risk/futures-risk-and-leverage-manager.js";

export type FuturesSide = "LONG" | "SHORT";
type Decision = Extract<ReturnType<FuturesRiskAndLeverageManager["evaluate"]>, { allowed: true }>;
export interface FuturesTerms {
  revision: string;
  observedAt: number;
  minNotional: string;
  maxNotional: string;
  step: string;
  minQuantity: string;
  maxQuantity: string;
  tick: string;
  fee: string;
  feeEvidence?: BinanceFuturesFee;
  maintenance: string;
  maxLeverage: number;
  fundingIntervalMs: number;
}
export type FuturesMarketTerms = Omit<FuturesTerms, "fee" | "feeEvidence">;
export interface FuturesPlan {
  id: string;
  symbol: string;
  side: FuturesSide;
  strategy: string;
  entry: string;
  stop: string;
  takeProfit: string;
  notional: string;
  requestedTier?: FuturesRiskTier;
  stressBps: string;
  maxFundingRate: string;
  maxHoldingMs: number;
  evidence?: NonNullable<FuturesRiskInput["evidence"]> & { takerFee?: string };
  research?: GuardedFuturesRiskEvidence & { signalId?: string; quantityLimit: string; takerFee: string; targetNet: string; context?: readonly string[]; interval?: "1m" | "3m" | "5m" | "15m" };
  highApproval?: FuturesRiskInput["highApproval"];
}
export interface FuturesMarket {
  indexPrice?: string;
  symbol: string;
  revision: string;
  observedAt: number;
  mark: string;
  markAt: number;
  indicativeFundingRate: string;
  nextFundingAt: number;
  bids: readonly PriceLevel[];
  asks: readonly PriceLevel[];
}
export interface FundingReceipt { time: number; rate: string; mark: string }
export interface FuturesPosition {
  id: number;
  planId: string;
  instrumentId: TerminalInstrumentId;
  symbol: string;
  side: FuturesSide;
  strategy: string;
  quantity: string;
  entry: string;
  stop: string;
  takeProfit: string;
  initialMargin: string;
  exitReserve: string;
  funding: string;
  fees: string;
  realized: string;
  enteredAt: number;
  expiresAt: number;
  closedAt: number | null;
  nextFundingAt: number;
  exitReason: string | null;
  research?: FuturesPlan["research"];
  researchInterval?: import("@arbix/shared-types").TerminalInterval;
  entryAudit?: object;
  forwardRisk?: { stressBps: string; fundingRate: string };
  trailing?: { at: number };
  profit?: PaperProfitState;
  terms: FuturesTerms;
  decision: Decision;
}
export interface FuturesFill { quantity: Decimal; price: Decimal; notional: Decimal }

export function paperAmount(value: unknown): Decimal {
  if (typeof value !== "string" || !/^-?\d{1,24}(?:\.\d{1,30})?$/.test(value)) throw new Error("Invalid Futures decimal.");
  return new Decimal(value);
}

export const sideSign = (side: FuturesSide) => side === "LONG" ? 1 : -1;
export const closePnl = (side: FuturesSide, entry: string, price: Decimal, quantity: Decimal) =>
  price.minus(entry).mul(quantity).mul(sideSign(side));

export function futuresFill(levels: readonly PriceLevel[], side: "buy" | "sell", requested: Decimal,
  step: string, limit?: Decimal): FuturesFill | null {
  let remaining = requested;
  let notional = new Decimal(0);
  let previous: Decimal | undefined;
  for (const level of levels) {
    const price = paperAmount(level.price);
    const quantity = paperAmount(level.quantity);
    if (price.lte(0) || quantity.lte(0) || previous && (side === "buy" ? price.lte(previous) : price.gte(previous))) return null;
    if (limit && (side === "buy" ? price.gt(limit) : price.lt(limit))) break;
    previous = price;
    const taken = Decimal.min(remaining, quantity).div(step).floor().mul(step);
    notional = notional.plus(taken.mul(price));
    remaining = remaining.minus(taken);
    if (remaining.isZero()) break;
  }
  const quantity = requested.minus(remaining);
  return quantity.gt(0) ? { quantity, notional, price: notional.div(quantity) } : null;
}

export function liquidationPrice(side: FuturesSide, entry: Decimal, quantity: Decimal, collateral: Decimal,
  maintenance: string, fee: string): Decimal | null {
  const sign = sideSign(side);
  const bufferRate = new Decimal(maintenance).plus(fee);
  const price = entry.minus(collateral.div(quantity).mul(sign)).div(new Decimal(1).minus(bufferRate.mul(sign)));
  return price.gt(0) ? price : null;
}

export function positionCollateral(position: FuturesPosition): Decimal {
  return Decimal.max(0, new Decimal(position.initialMargin).plus(position.funding));
}
