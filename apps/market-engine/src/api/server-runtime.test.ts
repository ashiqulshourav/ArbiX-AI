import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PAPER_WALLET_BASELINE_ENV } from "../config/paper-wallet-baseline-config.js";
import { DATABASE_PATH_ENV, type EngineDatabase } from "../persistence/database.js";
import { buildApiApp } from "./app.js";
import { createApiRuntime } from "./server-runtime.js";

const initial = [
  { exchange: "binance", asset: "USDT", balance: "25.125" },
  { exchange: "bybit", asset: "BTC", balance: "0.0001234567890123456789" },
  { exchange: "okx", asset: "BTC", balance: "0.00125" },
];

describe("API paper wallet baseline startup", () => {
  let directory: string;
  let path: string;
  let database: EngineDatabase | undefined;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "arbix-api-wallet-baseline-"));
    path = join(directory, "state.sqlite");
  });

  afterEach(() => {
    database?.close();
    database = undefined;
    rmSync(directory, { recursive: true, force: true });
  });

  function open(baseline?: string) {
    database?.close();
    const { runtime, engineDatabase } = createApiRuntime({
      [DATABASE_PATH_ENV]: path,
      [PAPER_WALLET_BASELINE_ENV]: baseline,
    });
    database = engineDatabase;
    return runtime;
  }

  it("rejects an environment ceiling above USD 50 before opening SQLite", () => {
    expect(() => createApiRuntime({ [DATABASE_PATH_ENV]: path, MAX_SAFETY_CAPITAL_LIMIT: "50.0001" }))
      .toThrow(/USD 50 hard maximum/);
    expect(existsSync(path)).toBe(false);
  });

  it("seeds independent paper wallets and reuses the baseline across equivalent and omitted configuration", () => {
    const expected = {
      binance: { USDT: "25.125" },
      bybit: { BTC: "0.0001234567890123456789" },
      okx: { BTC: "0.00125" },
    };
    const first = open(JSON.stringify(initial));
    expect(first.getStatus()).toMatchObject({ startupError: null, mode: "paper-only", executionReady: false });
    expect(first.getPortfolio().exchanges).toEqual(expected);
    expect(first.wallet.getTransactions()).toEqual([]);
    expect(first.getCapitalStatus()).toMatchObject({ activeGlobalCapitalLimit: "50", exchangeAllocations: {} });
    expect(database!.connection.prepare("SELECT COUNT(*) AS count FROM wallet_balances").get()).toEqual({ count: 0 });
    const persisted = database!.connection.serialize();

    const same = open(JSON.stringify([
      { ...initial[2], asset: " btc " },
      initial[1],
      { ...initial[0], balance: "25.1250" },
    ]));
    expect(same.getStatus().startupError).toBeNull();
    expect(same.getPortfolio().exchanges).toEqual(expected);
    const omitted = open();
    expect(omitted.getStatus().startupError).toBeNull();
    expect(omitted.getPortfolio().exchanges).toEqual(expected);
    expect(database!.connection.serialize().equals(persisted)).toBe(true);
  });

  it("establishes an empty baseline on pristine startup without configuration", async () => {
    const runtime = open();
    expect(runtime.getPortfolio()).toEqual({ exchanges: {}, totalBalances: {} });
    expect(runtime.getStatus().startupError).toBeNull();
    expect(database!.connection.prepare("SELECT COUNT(*) AS count FROM wallet_initial_baseline").get())
      .toEqual({ count: 1 });
    expect(database!.connection.prepare("SELECT COUNT(*) AS count FROM wallet_initial_baseline_balances").get())
      .toEqual({ count: 0 });
    expect(open("[]").getStatus().startupError).toBeNull();
    await expect(open(JSON.stringify(initial)).start()).rejects.toThrow(/missing from the stored baseline/);
  });

  it.each([
    { name: "changed balance", entries: [{ ...initial[0], balance: "25.124" }, ...initial.slice(1)], reason: /binance:USDT/ },
    { name: "added asset", entries: [...initial, { exchange: "okx", asset: "ETH", balance: "0" }], reason: /missing from the stored baseline/ },
    { name: "removed asset", entries: initial.slice(1), reason: /missing from the configuration/ },
    { name: "explicit empty baseline", entries: [], reason: /missing from the configuration/ },
  ])("rejects a $name without writing the stored baseline", async ({ entries, reason }) => {
    open(JSON.stringify(initial));
    const persisted = database!.connection.serialize();
    const rejected = open(JSON.stringify(entries));
    expect(rejected.getStatus()).toMatchObject({ masterState: "ERROR", startupError: expect.stringMatching(reason) });
    await expect(rejected.start()).rejects.toThrow(reason);
    expect(database!.connection.serialize().equals(persisted)).toBe(true);
  });

  it("keeps startup diagnostics available when JSON is invalid and leaves the database unopened", async () => {
    const runtime = open("[invalid");
    const app = buildApiApp(runtime);
    try {
      const status = await app.inject("/status");
      expect(status.json()).toMatchObject({
        masterState: "ERROR",
        startupError: expect.stringContaining(`Invalid ${PAPER_WALLET_BASELINE_ENV}`),
        executionReady: false,
      });
      expect((await app.inject({ method: "POST", url: "/control/start" })).statusCode).toBe(409);
      expect(database).toBeUndefined();
      expect(existsSync(path)).toBe(false);
    } finally {
      await app.close();
    }
  });

  it("rejects malformed persisted asset symbols even when configuration is omitted", async () => {
    open(JSON.stringify(initial));
    database!.connection.prepare(`
      UPDATE wallet_initial_baseline_balances SET asset = 'BTC/USDT' WHERE exchange = 'bybit'
    `).run();
    const persisted = database!.connection.serialize();
    const runtime = open();
    await expect(runtime.start()).rejects.toThrow(/Persisted initial wallet baseline for bybit:BTC\/USDT is invalid/);
    expect(database!.connection.serialize().equals(persisted)).toBe(true);
  });
});
