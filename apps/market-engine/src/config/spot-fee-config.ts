import type { ExchangeFee } from "./trading-fees.js";

export const SPOT_FEES_ENV = "ARBIX_SPOT_FEES";
const symbols = ["BTC/USDT", "ETH/USDT"] as const;

interface SpotSideFees {
  readonly maker: string;
  readonly taker: string;
  readonly asset: "base" | "quote";
  readonly decimals: number;
}

export interface SpotFeeRecord {
  readonly venue: "binance";
  readonly symbol: string;
  readonly status: "estimated" | "account-verified";
  readonly source: string;
  readonly version: string;
  readonly observedAt: string | null;
  readonly buy: SpotSideFees;
  readonly sell: SpotSideFees;
}

export interface ConfiguredSpotFee extends ExchangeFee {
  readonly record: SpotFeeRecord;
}

export type SpotFeeLookup = (venue: string, symbol: string) => ConfiguredSpotFee | undefined;

function objectWithKeys(value: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every((key) => Object.hasOwn(value, key))) {
    throw new Error(`Invalid ${label} in spot fee configuration.`);
  }
  return value as Record<string, unknown>;
}

function readSide(value: unknown): SpotSideFees {
  const { maker, taker, asset, decimals } = objectWithKeys(value, ["maker", "taker", "asset", "decimals"], "fee side");
  const ratePattern = /^0(?:\.\d{1,12})?$/;
  if (typeof maker !== "string" || !ratePattern.test(maker) ||
      typeof taker !== "string" || !ratePattern.test(taker) ||
      (asset !== "base" && asset !== "quote") ||
      typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error("Spot fee sides require nonnegative decimal fraction strings, base or quote denomination and a rounding precision from 0 to 18.");
  }
  return Object.freeze({ maker, taker, asset, decimals });
}

function readObservationTime(value: unknown, required: boolean): string | null {
  if (value === null && !required) return null;
  if (typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) {
    const parsed = Date.parse(value);
    const normalized = value.length === 20 ? `${value.slice(0, -1)}.000Z` : value;
    if (Number.isFinite(parsed) && new Date(parsed).toISOString() === normalized) return normalized;
  }
  throw new Error("Spot fee configuration requires a valid UTC observation time for account-verified rates.");
}

function readFee(value: unknown): ConfiguredSpotFee {
  const entry = objectWithKeys(value, ["venue", "symbol", "status", "source", "version", "observedAt", "buy", "sell"], "fee entry");
  const { venue, symbol, status, source, version, observedAt } = entry;
  if (venue !== "binance" || typeof symbol !== "string" || !/^[A-Z0-9]{1,16}\/USDT$/.test(symbol) ||
      (status !== "estimated" && status !== "account-verified") ||
      typeof source !== "string" || source.trim().length === 0 || source.length > 200 || /[\x00-\x1f\x7f]/.test(source) ||
      typeof version !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(version)) {
    throw new Error("Invalid spot fee venue, symbol, evidence, source or version.");
  }
  const buy = readSide(entry.buy);
  const sell = readSide(entry.sell);
  const record: SpotFeeRecord = Object.freeze({ venue, symbol, status, source, version,
    observedAt: readObservationTime(observedAt, status === "account-verified"), buy, sell });
  return Object.freeze({
    record, venue, source, version, status: status === "account-verified" ? "verified" : "estimated",
    maker: buy.maker, taker: buy.taker, paperSellTaker: sell.taker,
    paperFeeAsset: Object.freeze({ kind: buy.asset }), paperSellFeeAsset: Object.freeze({ kind: sell.asset }),
    paperFeeDecimals: buy.decimals, paperSellFeeDecimals: sell.decimals,
  });
}

export function loadSpotFeeConfig(environment: NodeJS.ProcessEnv): SpotFeeLookup {
  const input = environment[SPOT_FEES_ENV];
  const lookup = new Map<string, ConfiguredSpotFee>();
  let entries: unknown;
  if (input === undefined) entries = [];
  else if (input === "standard-estimate") {
    entries = symbols.map((symbol) => ({
      venue: "binance", symbol, status: "estimated", version: "regular-spot-v1", observedAt: null,
      source: "Binance published regular spot schedule",
      buy: { maker: "0.001", taker: "0.001", asset: "base", decimals: 8 },
      sell: { maker: "0.001", taker: "0.001", asset: "quote", decimals: 8 },
    }));
  } else {
    try {
      if (input.length > 24_576) throw new Error();
      entries = JSON.parse(input);
    } catch {
      throw new Error(`${SPOT_FEES_ENV} must be standard-estimate or a JSON array of spot fee entries.`);
    }
  }
  if (!Array.isArray(entries) || entries.length > 24) throw new Error("Expected at most 24 explicitly scoped Spot fee entries.");
  for (const entry of entries) {
    const fee = readFee(entry);
    const key = `${fee.record.venue} ${fee.record.symbol}`;
    if (lookup.has(key)) throw new Error(`Duplicate spot fee entry for ${key}.`);
    lookup.set(key, fee);
  }
  return (venue, symbol) => lookup.get(`${venue} ${symbol}`);
}

export function restoreBinanceSpotFee(value: unknown, symbol: string): ConfiguredSpotFee {
  const fee = readFee(value);
  if (fee.record.venue !== "binance" || fee.record.symbol !== symbol) throw new Error("Persisted Binance Spot fees do not match the instrument.");
  return fee;
}
