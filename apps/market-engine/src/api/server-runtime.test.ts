import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CAPITAL_ALLOCATIONS_ENV } from "../config/capital-allocation-config.js";
import { PAPER_WALLET_BASELINE_ENV } from "../config/paper-wallet-baseline-config.js";
import { SPOT_FEES_ENV } from "../config/spot-fee-config.js";
import { PAPER03_ETH_MARK_ENV, PAPER03_FUNDING_ENV, PAPER03_MARK_ENV, PAPER03_PAIR_ENV } from "../ops/paper03-profile.js";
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

  function open(baseline?: string, capitalEnvironment: NodeJS.ProcessEnv = {}) {
    database?.close();
    const { runtime, engineDatabase } = createApiRuntime({
      [DATABASE_PATH_ENV]: path,
      [PAPER_WALLET_BASELINE_ENV]: baseline,
      ...capitalEnvironment,
    });
    database = engineDatabase;
    return runtime;
  }

  it("rejects an environment ceiling above USD 50 before opening SQLite", () => {
    expect(() => createApiRuntime({ [DATABASE_PATH_ENV]: path, MAX_SAFETY_CAPITAL_LIMIT: "50.0001" }))
      .toThrow(/USD 50 hard maximum/);
    expect(existsSync(path)).toBe(false);
  });

  it("rejects an invalid market allowlist before opening SQLite", () => {
    expect(() => createApiRuntime({ [DATABASE_PATH_ENV]: path, ARBIX_MARKET_SYMBOLS: "BTC,,ETH" }))
      .toThrow(/ARBIX_MARKET_SYMBOLS/);
    expect(existsSync(path)).toBe(false);
  });

  it("blocks PAPER-03 Start for missing fees while the dashboard and SQLite remain available", async () => {
    const session = createApiRuntime({ [DATABASE_PATH_ENV]: path, [PAPER03_MARK_ENV]: "70000" });
    database = session.engineDatabase;
    const api = buildApiApp(session.runtime);
    try {
      const before = await api.inject({ method: "GET", url: "/status?view=paper-execution" });
      expect(before.json()).toMatchObject({ masterState: "STOPPED", canStart: false, adapters: { configured: 0 },
        paperAutomation: { state: "disabled" }, paperMonitor: { spotFees: [
          { venue: "binance", configuration: null }, { venue: "bybit", configuration: null },
        ] } });
      const start = await api.inject({ method: "POST", url: "/control/start" });
      expect(start.statusCode).toBe(409);
      expect(start.json()).toMatchObject({ error: expect.stringMatching(/missing.*BTC\/USDT.*binance, bybit/),
        status: { masterState: "STOPPED", adapters: { configured: 0 } } });
    } finally {
      await api.close();
    }
  });

  it("rejects malformed spot fees before creating SQLite", () => {
    expect(() => createApiRuntime({ [DATABASE_PATH_ENV]: path, [SPOT_FEES_ENV]: '{"apiSecret":"fixture"}' }))
      .toThrow(/spot fee entries/);
    expect(existsSync(path)).toBe(false);
  });

  it("validates read-only preview configuration before opening SQLite", () => {
    expect(() => createApiRuntime({ ARBIX_READ_ONLY_PREVIEW: "true", [DATABASE_PATH_ENV]: path }))
      .toThrow(/must be 0 or 1/);
    expect(() => createApiRuntime({ ARBIX_READ_ONLY_PREVIEW: "1" })).toThrow(/explicit file-backed/);
    expect(() => createApiRuntime({ ARBIX_READ_ONLY_PREVIEW: "1", [DATABASE_PATH_ENV]: path, [PAPER03_MARK_ENV]: "70000" }))
      .toThrow(/cannot be combined with a PAPER-03 trial profile/);
    expect(existsSync(path)).toBe(false);
  });

  it("PAPER-03 prepares only the conservative baseline and remains stopped without a separate automation opt-in", () => {
    const runtime = open(undefined, { [PAPER03_MARK_ENV]: "70000", ARBIX_ENABLE_GATE_PUBLIC_SPOT: "1" });
    expect(runtime.getStatus()).toMatchObject({ masterState: "STOPPED", paperAutomation: { state: "disabled" },
      adapters: { configured: 0 } });
    expect(runtime.getCapitalStatus()).toMatchObject({ activeGlobalCapitalLimit: "40", exchangeAllocations: { binance: "20", bybit: "20" } });
    expect(runtime.wallet.getBalance("binance", "USDT")).toBe("20");
    expect(runtime.wallet.getBalance("bybit", "BTC")).toBe("0.00025714");
    expect(runtime.getPaperExecutionMonitor().paperMonitor.trial)
      .toMatchObject({ symbol: "BTC/USDT", quantity: null, endsAt: null, windowSeconds: 90, submissionLimit: 1 });
    const enabled = open(undefined, { [PAPER03_MARK_ENV]: "70000", ARBIX_ENABLE_PAPER_AUTOMATION: "1" });
    expect(enabled.getStatus()).toMatchObject({ masterState: "STOPPED", paperAutomation: { state: "idle" },
      adapters: { configured: 0 } });
  });

  it("PAPER-03 selects ETH with its own mark, reopens it stopped, and refuses a different pair on the same ledger", () => {
    const environment = { [PAPER03_PAIR_ENV]: "ETH/USDT", [PAPER03_ETH_MARK_ENV]: "2500", ARBIX_MARKET_SYMBOLS: "BTC,ETH" };
    const runtime = open(undefined, environment);
    expect(runtime.wallet.getBalance("binance", "USDT")).toBe("20");
    expect(runtime.wallet.getBalance("bybit", "ETH")).toBe("0.0072");
    expect(runtime.wallet.getBalance("bybit", "BTC")).toBe("0");
    expect(runtime.getPaperExecutionMonitor()).toMatchObject({ masterState: "STOPPED", paperAutomation: { state: "disabled" },
      paperMonitor: { trial: { symbol: "ETH/USDT", referenceMark: "2500", quantity: null,
        fundedDirection: { buyExchange: "binance", sellExchange: "bybit" } },
      capital: { activeGlobalCapitalLimit: "40", exchangeAllocations: { binance: "20", bybit: "20" } } } });
    expect(open(undefined, environment).getStatus()).toMatchObject({ masterState: "STOPPED", canStart: true });
    expect(open(undefined, { [PAPER03_MARK_ENV]: "70000" }).getStatus()).toMatchObject({
      masterState: "ERROR", canStart: false, startupHydrationError: expect.stringMatching(/baseline/i),
    });
  });

  it.each([
    [{ [PAPER03_PAIR_ENV]: "SOL/USDT", [PAPER03_MARK_ENV]: "70000" }, /exactly one pair/],
    [{ [PAPER03_PAIR_ENV]: "BTC/USDT,ETH/USDT", [PAPER03_MARK_ENV]: "70000" }, /exactly one pair/],
    [{ [PAPER03_PAIR_ENV]: "ETH/USDT", [PAPER03_MARK_ENV]: "70000" }, /matching reference mark/],
    [{ [PAPER03_ETH_MARK_ENV]: "2500" }, /matching reference mark/],
    [{ [PAPER03_PAIR_ENV]: "ETH/USDT", [PAPER03_ETH_MARK_ENV]: "0" }, /positive ETH\/USDT/],
  ] as const)("PAPER-03 rejects invalid pair or mark settings before opening SQLite (%j)", (environment, error) => {
    expect(() => createApiRuntime({ [DATABASE_PATH_ENV]: path, ...environment })).toThrow(error);
    expect(existsSync(path)).toBe(false);
  });

  it("PAPER-03 requires an explicit file-backed ledger and respects a lower protected ceiling", () => {
    expect(() => createApiRuntime({ [PAPER03_MARK_ENV]: "70000", [DATABASE_PATH_ENV]: ":memory:" })).toThrow(/file-backed/);
    expect(() => createApiRuntime({ [PAPER03_MARK_ENV]: "70000", [DATABASE_PATH_ENV]: path,
      [PAPER_WALLET_BASELINE_ENV]: JSON.stringify(initial) })).toThrow(/isolated trial allocations and wallet baseline/);
    expect(existsSync(path)).toBe(false);
    const runtime = open(undefined, { [PAPER03_MARK_ENV]: "70000", MAX_SAFETY_CAPITAL_LIMIT: "32" });
    expect(runtime.getCapitalStatus()).toMatchObject({ activeGlobalCapitalLimit: "32", exchangeAllocations: { binance: "16", bybit: "16" } });
    expect(runtime.wallet.getBalance("bybit", "BTC")).toBe("0.00020571");
  });

  it("bidirectional PAPER-03 is explicit, stopped by default and bound to its original ledger seed", () => {
    const settings = { [DATABASE_PATH_ENV]: path, [PAPER03_MARK_ENV]: "45403.3" };
    expect(() => createApiRuntime({ ...settings, [PAPER03_FUNDING_ENV]: "invalid" })).toThrow(/must be single-direction or bidirectional/);
    expect(existsSync(path)).toBe(false);
    const configured = createApiRuntime({ ...settings, [PAPER03_FUNDING_ENV]: "bidirectional" });
    database = configured.engineDatabase;
    const state = configured.runtime.getPaperExecutionMonitor();
    expect(state).toMatchObject({ masterState: "STOPPED", paperAutomation: { state: "disabled" },
      paperMonitor: { trial: { fundingProfile: "bidirectional", quantities: [], venues: ["binance", "bybit"],
        walletBalances: { binance: { USDT: "10", BTC: "0.00021584" }, bybit: { USDT: "10", BTC: "0.00021584" } } } } });
    database?.close();
    const wrongProfile = createApiRuntime(settings);
    database = wrongProfile.engineDatabase;
    expect(wrongProfile.runtime.startupHydrationError).toMatch(/baseline/i);
    expect(wrongProfile.runtime.getStatus().canStart).toBe(false);
  });

  it("initializes fresh capital limits without inferring exchange allocations from wallet inventory", () => {
    const runtime = open(JSON.stringify(initial), { MAX_SAFETY_CAPITAL_LIMIT: "42.5" });
    expect(runtime.getCapitalStatus()).toMatchObject({ activeGlobalCapitalLimit: "42.5", exchangeAllocations: {} });
    expect(database!.connection.prepare("SELECT * FROM capital_configuration").get()).toMatchObject({
      singleton_id: 1,
      maximum_safety_capital_limit: "42.5",
      active_global_capital_limit: "42.5",
      binance_allocation: null,
      bybit_allocation: null,
      okx_allocation: null,
    });
  });

  it("persists API and direct manager updates and restores exact limits across consecutive restarts", async () => {
    const runtime = open();
    const app = buildApiApp(runtime);
    try {
      const payload = {
        globalMaxCapitalAllocation: "40.012345678901234567891",
        exchangeAllocations: { binance: "11.012345678901234567890", bybit: "12.000000000000000000001" },
      };
      const response = await app.inject({ method: "POST", url: "/capital", payload });
      expect(response.statusCode).toBe(200);
      expect(response.json().capital).toMatchObject({
        activeGlobalCapitalLimit: payload.globalMaxCapitalAllocation,
        exchangeAllocations: { binance: "11.01234567890123456789", bybit: "12.000000000000000000001" },
      });
      const afterFirstUpdate = database!.connection.serialize();
      expect((await app.inject({ method: "POST", url: "/capital", payload })).statusCode).toBe(200);
      expect(database!.connection.serialize().equals(afterFirstUpdate)).toBe(true);

      runtime.capitalManager.updateConfig({ exchangeAllocations: { okx: "0.000000000000000000001234" } });
      const expected = runtime.getCapitalStatus();
      expect(database!.connection.prepare("SELECT * FROM capital_configuration").get()).toMatchObject({
        active_global_capital_limit: payload.globalMaxCapitalAllocation,
        binance_allocation: "11.01234567890123456789",
        bybit_allocation: "12.000000000000000000001",
        okx_allocation: "1.234e-21",
      });
      const persisted = database!.connection.serialize();
      for (let restart = 0; restart < 2; restart++) {
        const restored = open();
        expect(restored.getStatus().startupError).toBeNull();
        expect(restored.getCapitalStatus()).toEqual(expected);
        expect(database!.connection.serialize().equals(persisted)).toBe(true);
      }
    } finally {
      await app.close();
    }
  });

  it("rejects invalid and uncommittable updates without changing memory or SQLite", async () => {
    const runtime = open();
    const app = buildApiApp(runtime);
    try {
      const status = runtime.getCapitalStatus();
      const initialState = database!.connection.serialize();
      const valid = { globalMaxCapitalAllocation: "30", exchangeAllocations: { binance: "15", bybit: "15" } };
      const invalid = { ...valid, exchangeAllocations: { ...valid.exchangeAllocations, okx: "0.001" } };
      expect((await app.inject({ method: "POST", url: "/capital", payload: invalid })).statusCode).toBe(400);
      const unknownExchange = Object.assign({ binance: "0" }, { kraken: "1" });
      expect(() => runtime.capitalManager.updateConfig({ exchangeAllocations: unknownExchange }))
        .toThrow(/Unknown exchange/);
      expect(() => database!.transaction(() => runtime.capitalManager.updateConfig(valid)))
        .toThrow(/top-level SQLite transaction/);
      expect(runtime.getCapitalStatus()).toEqual(status);
      expect(database!.connection.serialize().equals(initialState)).toBe(true);

      database!.connection.exec(`
        CREATE TEMP TRIGGER reject_capital_update BEFORE UPDATE ON capital_configuration
        BEGIN SELECT RAISE(ABORT, 'injected capital configuration failure'); END;
      `);
      const failed = await app.inject({ method: "POST", url: "/capital", payload: valid });
      expect(failed.statusCode).toBe(400);
      expect(failed.json().error).toContain("injected capital configuration failure");
      expect(runtime.getCapitalStatus()).toEqual(status);
      expect(database!.connection.serialize().equals(initialState)).toBe(true);
    } finally {
      await app.close();
    }
  });

  it("accepts equivalent explicit startup allocations and rejects conflicting ones without overwriting SQLite", async () => {
    const initialCapital = JSON.stringify({ globalMaxCapitalAllocation: "35.0", exchangeAllocations: { binance: "20", bybit: "15" } });
    const runtime = open(undefined, { [CAPITAL_ALLOCATIONS_ENV]: initialCapital });
    expect(runtime.getStatus().startupError).toBeNull();
    expect(runtime.getCapitalStatus()).toMatchObject({ activeGlobalCapitalLimit: "35", exchangeAllocations: { binance: "20", bybit: "15" } });
    const persisted = database!.connection.serialize();
    const matching = open(undefined, {
      [CAPITAL_ALLOCATIONS_ENV]: JSON.stringify({ globalMaxCapitalAllocation: "35", exchangeAllocations: { bybit: "15.0", binance: "20" } }),
      MAX_SAFETY_CAPITAL_LIMIT: "36",
    });
    expect(matching.getStatus().startupError).toBeNull();
    expect(database!.connection.serialize().equals(persisted)).toBe(true);
    const conflict = open(undefined, {
      [CAPITAL_ALLOCATIONS_ENV]: JSON.stringify({ globalMaxCapitalAllocation: "35", exchangeAllocations: { binance: "19", bybit: "15" } }),
    });
    await expect(conflict.start()).rejects.toThrow(/conflict with the persisted capital configuration/);
    expect(() => conflict.capitalManager.updateConfig({ globalMaxCapitalAllocation: "30" })).toThrow(/conflict/);
    expect(database!.connection.serialize().equals(persisted)).toBe(true);
  });

  it.each([
    { sql: "UPDATE capital_configuration SET maximum_safety_capital_limit = '51'", expected: /USD 50 hard maximum/ },
    { sql: "UPDATE capital_configuration SET active_global_capital_limit = '50.0001'", expected: /maximum safety capital limit/ },
    { sql: "UPDATE capital_configuration SET binance_allocation = 'NaN'", expected: /canonical decimal string/ },
    { sql: "UPDATE capital_configuration SET active_global_capital_limit = '40'", ceiling: "39", expected: /maximum safety capital limit/ },
  ])("fails closed on unsafe persisted capital settings ($sql)", async ({ sql, ceiling, expected }) => {
    open();
    database!.connection.exec(sql);
    const before = database!.connection.serialize();
    const runtime = open(undefined, { MAX_SAFETY_CAPITAL_LIMIT: ceiling });
    const app = buildApiApp(runtime);
    try {
      await expect(runtime.start()).rejects.toThrow(expected);
      expect((await app.inject("/status")).json()).toMatchObject({ masterState: "ERROR", executionReady: false });
      expect((await app.inject({ method: "POST", url: "/capital", payload: { globalMaxCapitalAllocation: "10" } })).statusCode).toBe(400);
      expect(database!.connection.serialize().equals(before)).toBe(true);
    } finally {
      await app.close();
    }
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

  it("reports a competing writer without creating or clearing an operator latch", async () => {
    open();
    const owner = database!;
    const before = owner.connection.serialize();
    const { runtime, engineDatabase } = createApiRuntime({ [DATABASE_PATH_ENV]: path });
    const app = buildApiApp(runtime);
    const expected = {
      masterState: "ERROR",
      startupError: expect.stringContaining("writer lock"),
      startupHydrationError: expect.stringContaining("writer lock"),
      shutdownReason: null,
      emergencyStop: null,
      controlWriteError: null,
      canStart: false,
      canEmergencyStop: false,
      canResetEmergencyStop: false,
      executionReady: false,
    };
    try {
      expect(engineDatabase).toBeUndefined();
      expect((await app.inject("/status")).json()).toMatchObject(expected);
      for (const [action, code] of [["emergency-stop", 503], ["reset-emergency-stop", 409], ["start", 409]] as const) {
        const response = await app.inject({ method: "POST", url: `/control/${action}` });
        expect(response.statusCode).toBe(code);
        expect(response.json().status).toMatchObject(expected);
      }
      expect(owner.connection.serialize().equals(before)).toBe(true);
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
