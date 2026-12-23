import { Decimal } from "decimal.js";
import type { BinanceFuturesFee } from "@arbix/shared-types";

export type FuturesFeeResolver = (symbol: string, now: number) => BinanceFuturesFee | null;

const standard = {
  kind: "standard-estimate", version: "binance-usdt-perpetual-regular-v1",
  source: "https://www.binance.com/en/vip-institutional-services?tab=trader",
  maker: "0.0002", taker: "0.0005",
} as const;

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= max && !/[\p{C}]/u.test(value);
}

function validRate(value: unknown): value is string {
  return typeof value === "string" && /^(?:0|0\.\d{1,16})$/.test(value) && new Decimal(value).lte("0.01");
}

export function futuresFeeSymbol(symbol: unknown): symbol is string {
  return typeof symbol === "string" && /^[A-Z0-9]{1,24}USDT$/.test(symbol);
}

export function usableFuturesFee(fee: BinanceFuturesFee | null | undefined, symbol: string, now: number): fee is BinanceFuturesFee {
  return !!fee && futuresFeeSymbol(symbol) && fee.symbol === symbol && validRate(fee.maker) && validRate(fee.taker) &&
    text(fee.source, 160) && text(fee.version, 64) && (fee.kind === "account-verified" ?
      Number.isSafeInteger(fee.expiresAt) && fee.expiresAt! > now :
      fee.expiresAt === undefined && (fee.kind === "operator-estimate" || fee.kind === "standard-estimate" &&
        fee.version === standard.version && fee.source === standard.source && fee.maker === standard.maker && fee.taker === standard.taker));
}

/** A rate set changes economics identity when its source, scope or modeled rates change. */
export function futuresFeeIdentity(fee: BinanceFuturesFee): string {
  return JSON.stringify([fee.symbol, fee.kind, fee.version, fee.source, fee.maker, fee.taker]);
}

export function futuresFeeLabel(fee: BinanceFuturesFee): string {
  const kind = { "account-verified": "Binance account rate", "standard-estimate": "Binance standard estimate",
    "operator-estimate": "Operator estimate" }[fee.kind];
  return `${kind} · ${fee.version} · taker on entry and exit`;
}

export function futuresTakerFee(notional: Decimal, rate: Decimal.Value): Decimal {
  return notional.mul(rate).toDecimalPlaces(12, Decimal.ROUND_UP);
}

export function loadFuturesFees(raw: string | undefined, account?: FuturesFeeResolver) {
  let standardEnabled = raw === "standard-estimate";
  const overrides = new Map<string, BinanceFuturesFee>();
  if (raw !== undefined && !standardEnabled) {
    if (raw.length > 8192) throw new Error("Invalid USDⓈ-M fee configuration size.");
    let config: unknown;
    try { config = JSON.parse(raw); } catch { throw new Error("Invalid USDⓈ-M fee configuration."); }
    if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("Invalid USDⓈ-M fee configuration.");
    const root = config as Record<string, unknown>;
    if (root.version !== 1 || typeof root.standardEstimate !== "boolean" || !Array.isArray(root.overrides) || root.overrides.length > 32 ||
        Object.keys(root).some((key) => !["version", "standardEstimate", "overrides"].includes(key))) {
      throw new Error("Specify a versioned USDⓈ-M fee configuration and explicit estimate policy.");
    }
    standardEnabled = root.standardEstimate;
    for (const row of root.overrides) {
      if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).some((key) =>
        !["symbol", "kind", "source", "version", "maker", "taker"].includes(key)) || row.kind !== "operator-estimate" ||
        !usableFuturesFee(row, row.symbol, 0) || overrides.has(row.symbol)) {
        throw new Error("USDⓈ-M operator fee estimates require a unique USDT symbol, rates, source and version.");
      }
      overrides.set(row.symbol, { ...row, maker: new Decimal(row.maker).toFixed(), taker: new Decimal(row.taker).toFixed() });
    }
  }
  const fallback = (symbol: string) => futuresFeeSymbol(symbol) ?
    overrides.get(symbol) ?? (standardEnabled ? { ...standard, symbol } : null) : null;
  const resolve: FuturesFeeResolver = (symbol, now) => {
    if (!futuresFeeSymbol(symbol)) return null;
    const verified = account?.(symbol, now);
    if (verified?.kind === "account-verified" && usableFuturesFee(verified, symbol, now)) return verified;
    return fallback(symbol);
  };
  return Object.assign(resolve, { fallback });
}
