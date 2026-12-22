import type { StructureBreak, StructureSwing } from "./market-structure.js";

export const SMC_ZONE_LIMITS = {
  minGapBps: [0, 10_000],
  blockLookback: [1, 12],
  equalSwingBps: [0, 1000],
  swingPairBars: [1, 32],
  equilibriumBps: [0, 4900],
  zoneExpiryBars: [1, 48],
} as const;
export type SmcZoneSettings = { [Key in keyof typeof SMC_ZONE_LIMITS]: number };
export const DEFAULT_SMC_ZONE_SETTINGS: SmcZoneSettings = {
  minGapBps: 0, blockLookback: 5, equalSwingBps: 10, swingPairBars: 20, equilibriumBps: 500, zoneExpiryBars: 24,
};

export const SMC_ZONE_STATUSES = ["active", "mitigated", "invalidated", "expired"] as const;
export type SmcZoneStatus = typeof SMC_ZONE_STATUSES[number];

interface ZoneEvidence {
  id: string;
  lower: string;
  upper: string;
  eventTime: number;
  confirmedAt: number;
  status: SmcZoneStatus;
  mitigatedAt: number | null;
  endedAt: number | null;
}

export type SmcZone = ZoneEvidence & (
  | { kind: "fair-value-gap"; side: "bullish" | "bearish"; firstCandle: number; middleCandle: number; gapBps: string }
  | { kind: "order-block"; side: "bullish" | "bearish"; break: StructureBreak }
  | { kind: "liquidity"; side: "upper" | "lower"; firstSwing: StructureSwing; secondSwing: StructureSwing; differenceBps: string }
);

export const SMC_RANGE_LOCATIONS = ["discount", "equilibrium", "premium", "outside"] as const;
export interface SmcDealingRange {
  lowerSwing: StructureSwing;
  upperSwing: StructureSwing;
  eventTime: number;
  confirmedAt: number;
  midpoint: string;
  equilibriumLow: string;
  equilibriumHigh: string;
  location: typeof SMC_RANGE_LOCATIONS[number];
  status: "active" | "invalidated" | "expired";
  endedAt: number | null;
}

export interface SmcZones {
  settings: SmcZoneSettings;
  zones: readonly SmcZone[];
  range: SmcDealingRange | null;
}
