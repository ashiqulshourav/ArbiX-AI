import { Decimal } from "decimal.js";
import type { ExchangeId } from "../market/market-discovery.js";
import type { InitialWalletBalances } from "../portfolio/virtual-wallet.js";

export const PAPER_WALLET_BASELINE_ENV = "ARBIX_PAPER_WALLET_BASELINE";

export interface PaperWalletBaselineEntry {
  readonly exchange: ExchangeId;
  readonly asset: string;
  readonly balance: string;
}

export function isPaperWalletBaselineExchange(value: unknown): value is ExchangeId {
  return value === "binance" || value === "bybit" || value === "okx";
}

export function isPaperWalletBaselineAsset(value: string): boolean {
  return /^[A-Z0-9]{1,32}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeEntries(entries: readonly unknown[]): PaperWalletBaselineEntry[] {
  const normalized = new Map<string, PaperWalletBaselineEntry>();
  for (const [index, entry] of entries.entries()) {
    if (!isRecord(entry) || Object.keys(entry).length !== 3 ||
        !Object.hasOwn(entry, "exchange") || !Object.hasOwn(entry, "asset") || !Object.hasOwn(entry, "balance")) {
      throw new Error(`Entry ${index + 1} must contain exchange, asset, and balance.`);
    }
    const { exchange, asset, balance } = entry;
    if (!isPaperWalletBaselineExchange(exchange)) {
      throw new Error(`Entry ${index + 1} has an unsupported exchange. Use binance, bybit, or okx.`);
    }
    const symbol = typeof asset === "string" ? asset.trim() : "";
    if (!/^[A-Za-z0-9]{1,32}$/.test(symbol)) {
      throw new Error(`Entry ${index + 1} has an invalid asset symbol. Use 1 to 32 ASCII letters or digits.`);
    }
    const normalizedAsset = symbol.toUpperCase();
    const key = `${exchange}:${normalizedAsset}`;
    if (normalized.has(key)) {
      throw new Error(`Duplicate configured initial balance for ${key}.`);
    }
    const literal = typeof balance === "string" ? balance.trim() : "";
    const match = /^(\+?(?:\d+(?:\.\d*)?|\.\d+))(?:e[+-]?\d+)?$/i.exec(literal);
    if (!match) {
      throw new Error(`Initial balance for ${key} must be a finite nonnegative decimal string.`);
    }
    const amount = new Decimal(literal);
    if (!amount.isFinite() || (amount.isZero() && /[1-9]/.test(match[1]!))) {
      throw new Error(`Initial balance for ${key} is outside the supported decimal range.`);
    }
    normalized.set(key, { exchange, asset: normalizedAsset, balance: amount.toString() });
  }
  return [...normalized.keys()].sort().map((key) => normalized.get(key)!);
}

export function normalizeInitialWalletBalances(configured: InitialWalletBalances): PaperWalletBaselineEntry[] {
  if (!isRecord(configured)) throw new Error("Configured initial balances must be an object.");
  const entries: unknown[] = [];
  for (const [exchange, assets] of Object.entries(configured)) {
    if (!isPaperWalletBaselineExchange(exchange)) {
      throw new Error(`Invalid configured initial balance exchange: ${exchange}.`);
    }
    if (!isRecord(assets)) throw new Error(`Invalid configured initial balances for ${exchange}.`);
    for (const [asset, balance] of Object.entries(assets)) entries.push({ exchange, asset, balance });
  }
  return normalizeEntries(entries);
}

export function loadPaperWalletBaselineFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): InitialWalletBalances | undefined {
  const raw = environment[PAPER_WALLET_BASELINE_ENV];
  if (raw === undefined) return undefined;
  try {
    if (!raw.trim()) throw new Error("Set it to a JSON array, or unset it to use the persisted baseline.");
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("Expected valid JSON containing an array of paper wallet balances.");
    }
    if (!Array.isArray(parsed)) throw new Error("Expected a JSON array of paper wallet balances.");
    const balances: InitialWalletBalances = {};
    for (const { exchange, asset, balance } of normalizeEntries(parsed)) {
      (balances[exchange] ??= {})[asset] = balance;
    }
    return balances;
  } catch (error) {
    throw new Error(`Invalid ${PAPER_WALLET_BASELINE_ENV}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
