import type { BinanceInstrumentId } from "./binance-catalogue.js";
import type { MarketObservation } from "./market-intelligence.js";
import type { TerminalInterval } from "./terminal.js";
import type { SmcZoneSettings, SmcZones } from "./smc-zones.js";

export const MARKET_STRUCTURE_VERSION = 1;
export const STRUCTURE_WINDOW_LIMIT = 5;
export const DEFAULT_STRUCTURE_SETTINGS: StructureSettings = { swingLeft: 2, swingRight: 2, breakCloses: 2 };
export const STRUCTURE_STATUSES = ["ready", "insufficient-history", "missing", "stale", "invalid"] as const;
export const STRUCTURE_DIRECTIONS = ["bullish", "bearish", "undetermined"] as const;
export const DEFAULT_SWEEP_SETTINGS: SweepSettings = { minPenetrationBps: "0", minVolumeRatio: null };
export const SWEEP_MAX_PENETRATION_BPS = 10_000;
export const SWEEP_MAX_VOLUME_RATIO = 100;

export interface StructureSettings { swingLeft: number; swingRight: number; breakCloses: number }
export interface StructureOptions extends StructureSettings { sweep?: SweepSettings; zones?: SmcZoneSettings }
export interface SweepSettings { minPenetrationBps: string; minVolumeRatio: string | null }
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

interface SweepEvidence {
  side: "upper" | "lower";
  eventTime: number;
  evaluatedAt: number;
  reference: StructureSwing;
  wickPrice: string;
  closePrice: string;
  penetration: string;
  penetrationBps: string;
  volume: { actual: string; baseline: string; relative: string | null; samples: number };
}

export type ConfirmedLiquiditySweep = SweepEvidence & { status: "confirmed"; confirmedAt: number };
export type UnconfirmedLiquiditySweep = SweepEvidence & ({ status: "provisional"; reason: "volume-unavailable" } |
  { status: "rejected"; reason: "penetration-below-minimum" | "volume-below-minimum" });
export interface LiquiditySweeps {
  settings: SweepSettings;
  confirmed: readonly ConfirmedLiquiditySweep[];
  candidates: readonly UnconfirmedLiquiditySweep[];
}

export interface MarketStructureFrame extends MarketObservation {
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
  sweeps?: LiquiditySweeps;
  zones?: SmcZones;
}

export interface MarketStructure extends MarketStructureFrame {
  context?: MarketStructureFrame;
}
