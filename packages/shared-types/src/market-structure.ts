import type { BinanceInstrumentId } from "./binance-catalogue.js";
import type { MarketObservation } from "./market-intelligence.js";
import type { TerminalInterval } from "./terminal.js";

export const MARKET_STRUCTURE_VERSION = 1;
export const STRUCTURE_WINDOW_LIMIT = 5;
export const DEFAULT_STRUCTURE_SETTINGS: StructureSettings = { swingLeft: 2, swingRight: 2, breakCloses: 2 };
export const STRUCTURE_STATUSES = ["ready", "insufficient-history", "missing", "stale", "invalid"] as const;
export const STRUCTURE_DIRECTIONS = ["bullish", "bearish", "undetermined"] as const;

export interface StructureSettings { swingLeft: number; swingRight: number; breakCloses: number }
export type StructureDirection = typeof STRUCTURE_DIRECTIONS[number];

export interface StructureSwing {
  kind: "SWING_HIGH" | "SWING_LOW";
  status: "confirmed";
  eventTime: number;
  confirmedAt: number;
  price: string;
}

interface BreakEvidence {
  kind: "BOS" | "CHOCH";
  direction: Exclude<StructureDirection, "undetermined">;
  priorDirection: StructureDirection;
  eventTime: number;
  price: string;
  reference: StructureSwing;
  closedCount: number;
}

export type StructureBreak = BreakEvidence & { status: "confirmed"; confirmedAt: number };
export type PendingStructureBreak = BreakEvidence & { status: "unconfirmed"; confirmedAt: null };
export type StructureEvent = StructureSwing | StructureBreak;

export interface MarketStructure extends MarketObservation {
  version: typeof MARKET_STRUCTURE_VERSION;
  id: BinanceInstrumentId;
  interval: TerminalInterval;
  closedThrough: number | null;
  expiresAt: number | null;
  settings: StructureSettings;
  status: typeof STRUCTURE_STATUSES[number];
  direction: StructureDirection | null;
  events: readonly StructureEvent[];
  pending: readonly PendingStructureBreak[];
}
