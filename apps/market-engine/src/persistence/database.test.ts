import { execFile, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DATABASE_PATH_ENV,
  EngineDatabase,
  ENGINE_DATABASE_MIGRATIONS,
  openEngineDatabase,
  recoverStaleWriterLock,
  resolveDatabasePath,
  runMigrations,
} from "./database.js";

let testDirectory = "";
const openStores: EngineDatabase[] = [];

function createStore(path: string): EngineDatabase {
  const store = openEngineDatabase({ path });
  openStores.push(store);
  return store;
}

function createCycle(database: Database.Database, id: string): void {
  database.prepare(`
    INSERT INTO execution_cycles (
      id, symbol, expected_quantity, started_at, status, resolution, reason
    ) VALUES (?, 'BTC/USDT', '0.1', 1, 'unresolved', NULL, 'test')
  `).run(id);
}

function createTrade(
  database: Database.Database,
  id: string,
  idempotencyKey: string,
  cycleId: string,
): void {
  database.prepare(`
    INSERT INTO paper_trades (
      id, idempotency_key, cycle_id, symbol, base_asset, quote_asset,
      buy_exchange, sell_exchange, quantity, buy_price, sell_price, buy_cost,
      sell_revenue, buy_fee, sell_fee, buy_fee_asset, buy_fee_amount,
      sell_fee_asset, sell_fee_amount, total_fees, net_profit,
      fee_verification, executed_at, execution_ready
    ) VALUES (
      ?, ?, ?, 'BTC/USDT', 'BTC', 'USDT', 'binance', 'bybit', '0.1',
      '100', '101', '10', '10.1', '0.01', '0.01', 'USDT', '0.01',
      'USDT', '0.01', '0.02', '0.08', 'estimated', 1, 0
    )
  `).run(id, idempotencyKey, cycleId);
}

afterEach(() => {
  for (const store of openStores.splice(0)) store.close();
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
  testDirectory = "";
});

function makeTempDirectory(): string {
  testDirectory = mkdtempSync(join(tmpdir(), "arbix-persistence-"));
  return testDirectory;
}

describe("SQLite persistence foundation", () => {
  it("creates and reopens the database with migrations applied once", () => {
    const path = join(makeTempDirectory(), "state.sqlite");
    const store = createStore(path);
    store.connection.prepare(`
      INSERT INTO runtime_state (
        singleton_id, master_state, shutdown_confirmed, mode, execution_ready, updated_at
      ) VALUES (1, 'STOPPED', 1, 'paper-only', 0, 123)
    `).run();
    runMigrations(store.connection);
    expect(store.connection.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get())
      .toEqual({ count: 4 });
    store.close();
    openStores.pop();

    const reopened = createStore(path);
    expect(reopened.connection.prepare(
      "SELECT master_state, mode, execution_ready FROM runtime_state WHERE singleton_id = 1",
    ).get()).toEqual({
      master_state: "STOPPED",
      mode: "paper-only",
      execution_ready: 0,
    });
    expect(reopened.connection.prepare(
      "SELECT COUNT(*) AS count FROM schema_migrations",
    ).get()).toEqual({ count: 4 });
    expect(reopened.connection.prepare(
      "SELECT name FROM schema_migrations ORDER BY version",
    ).all()).toEqual([
      { name: "initial_paper_state_schema" },
      { name: "wallet_initial_baseline" },
      { name: "scanner_hourly_statistics" },
      { name: "scanner_session_statistics" },
    ]);
  });

  it("opens a v3 store and preserves hourly scanner history when adding session reports", () => {
    const path = join(makeTempDirectory(), "v3.sqlite");
    const legacy = new Database(path);
    try {
      runMigrations(legacy, ENGINE_DATABASE_MIGRATIONS.slice(0, 3));
      legacy.prepare("INSERT INTO scanner_hourly_statistics VALUES (?, ?)").run(3_600_000, '{"scans":2}');
    } finally {
      legacy.close();
    }
    const upgraded = createStore(path);
    expect(upgraded.connection.prepare("SELECT statistics_json FROM scanner_hourly_statistics").pluck().get()).toBe('{"scans":2}');
    expect(upgraded.connection.prepare("SELECT COUNT(*) FROM scanner_session_statistics").pluck().get()).toBe(0);
  });

  it("rolls back a failed migration, including migration bookkeeping", () => {
    const database = new Database(":memory:");
    expect(() => runMigrations(database, [{
      version: 1,
      name: "deliberately_failing_test_migration",
      up(connection) {
        connection.exec("CREATE TABLE migration_probe (value TEXT) STRICT");
        throw new Error("migration failed");
      },
    }])).toThrow("migration failed");

    const remainingTables = database.prepare(
      "SELECT name FROM sqlite_schema WHERE type = 'table'",
    ).all();
    expect(remainingTables).toEqual([]);
    database.close();
  });

  it("enforces foreign keys and applies WAL durability configuration", () => {
    const store = createStore(join(makeTempDirectory(), "configured.sqlite"));
    expect(store.connection.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(store.connection.pragma("foreign_keys", { simple: true })).toBe(1);
    expect(store.connection.pragma("busy_timeout", { simple: true })).toBe(5_000);
    expect(store.connection.pragma("synchronous", { simple: true })).toBe(2);
    const tableSchemas = store.connection.prepare(
      "SELECT sql FROM sqlite_schema WHERE type = 'table'",
    ).all() as Array<{ sql: string }>;
    expect(tableSchemas.every(({ sql }) => !/\bREAL\b/i.test(sql))).toBe(true);
    expect(() => store.connection.prepare(`
      INSERT INTO execution_legs (
        cycle_id, leg, exchange, status, filled_amount, residual_exposure,
        filled_quote_amount, fee_amount, fee_quote_value
      ) VALUES ('missing-cycle', 'buy', 'binance', 'pending', '0', '0', '0', '0', '0')
    `).run()).toThrow(/FOREIGN KEY constraint failed/);
  });

  it("round-trips high-precision decimal values exactly as TEXT", () => {
    const store = createStore(join(makeTempDirectory(), "decimal.sqlite"));
    const amount = "12345678901234567890.000000000000000001";
    store.transaction((database) => {
      database.prepare(`
        INSERT INTO wallet_balances (exchange, asset, balance, updated_at)
        VALUES ('binance', 'BTC', ?, 1)
      `).run(amount);
    });
    const row = store.connection.prepare(
      "SELECT balance, typeof(balance) AS storage_type FROM wallet_balances WHERE exchange = 'binance' AND asset = 'BTC'",
    ).get() as { balance: string; storage_type: string };
    expect(row).toEqual({ balance: amount, storage_type: "text" });
    expect(() => store.transaction((database) => {
      database.prepare("UPDATE wallet_balances SET balance = '0'").run();
      throw new Error("rollback");
    })).toThrow("rollback");
    expect(store.connection.prepare(
      "SELECT balance FROM wallet_balances WHERE exchange = 'binance' AND asset = 'BTC'",
    ).get()).toEqual({ balance: amount });
  });

  it("enforces unique batch, transaction, recovery, trade, and accounting idempotency keys", () => {
    const store = createStore(join(makeTempDirectory(), "idempotency.sqlite"));
    const database = store.connection;
    createCycle(database, "cycle-1");
    createCycle(database, "cycle-2");

    const insertWalletTransaction = database.prepare(`
      INSERT INTO wallet_transactions (
        id, batch_id, batch_index, batch_idempotency_key, idempotency_key,
        execution_id, exchange, asset, type, amount, balance_after, timestamp
      ) VALUES (?, ?, ?, ?, ?, 'cycle-1', 'binance', 'BTC', 'deposit', '0.1', '0.1', 1)
    `);
    insertWalletTransaction.run("tx-1", "batch-1", 0, "batch-key-1", "tx-key-1");
    expect(() => insertWalletTransaction.run(
      "tx-2", "batch-2", 0, "batch-key-1", "tx-key-2",
    )).toThrow(/UNIQUE constraint failed/);
    expect(() => insertWalletTransaction.run(
      "tx-1", "batch-3", 0, "batch-key-3", "tx-key-3",
    )).toThrow(/UNIQUE constraint failed/);
    expect(() => insertWalletTransaction.run(
      "tx-3", "batch-4", 0, "batch-key-4", "tx-key-1",
    )).toThrow(/UNIQUE constraint failed/);

    const insertRecovery = database.prepare(`
      INSERT INTO paper_recoveries (
        recovery_id, idempotency_key, cycle_id, exchange, side, base_asset,
        quote_asset, quantity, price, quote_amount, fee_asset, fee_amount,
        fee_quote_value, residual_base_exposure, wallet_balances_before_json,
        wallet_balances_after_json, committed, timestamp
      ) VALUES (?, ?, ?, 'binance', 'sell', 'BTC', 'USDT', '0.1', '100',
        '10', 'USDT', '0', '0', '0', '{}', '{}', 1, 1)
    `);
    insertRecovery.run("recovery-1", "recovery-key-1", "cycle-1");
    expect(() => insertRecovery.run("recovery-1", "recovery-key-2", "cycle-1"))
      .toThrow(/UNIQUE constraint failed/);
    expect(() => insertRecovery.run("recovery-2", "recovery-key-1", "cycle-2"))
      .toThrow(/UNIQUE constraint failed/);

    createTrade(database, "trade-1", "trade-key-1", "cycle-1");
    expect(() => createTrade(database, "trade-2", "trade-key-1", "cycle-2"))
      .toThrow(/UNIQUE constraint failed/);

    const insertAccounting = database.prepare(`
      INSERT INTO risk_accounting_events (
        id, idempotency_key, execution_id, recovery_id, event_type, amount, timestamp
      ) VALUES (?, ?, 'cycle-1', 'recovery-1', 'realized_pnl', '0.01', 1)
    `);
    insertAccounting.run("event-1", "event-key-1");
    expect(() => insertAccounting.run("event-2", "event-key-1"))
      .toThrow(/UNIQUE constraint failed/);
  });

  it("rejects a corrupt existing database without replacing its bytes", () => {
    const path = join(makeTempDirectory(), "corrupt.sqlite");
    const corruptContents = Buffer.from("preserve existing database bytes");
    writeFileSync(path, corruptContents);

    expect(() => openEngineDatabase({ path })).toThrow();
    expect(readFileSync(path)).toEqual(corruptContents);
    expect(() => readFileSync(`${path}.writer.lock`)).toThrow();
  });

  it("blocks a second process from opening the same database for writing", () => {
    const path = join(makeTempDirectory(), "exclusive.sqlite");
    const store = createStore(path);
    const moduleUrl = pathToFileURL(fileURLToPath(new URL("./database.ts", import.meta.url))).href;
    const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
    const script = `
      import { openEngineDatabase } from ${JSON.stringify(moduleUrl)};
      try {
        openEngineDatabase({ path: process.env.ARBIX_TEST_DATABASE_PATH });
        process.exitCode = 2;
      } catch (error) {
        console.log(error instanceof Error ? error.message : String(error));
        process.exitCode = String(error).includes("writer lock") ? 0 : 3;
      }
    `;
    const child = spawnSync(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "--eval", script],
      {
        cwd: packageRoot,
        encoding: "utf8",
        timeout: 20_000,
        env: { ...process.env, ARBIX_TEST_DATABASE_PATH: path },
      },
    );
    expect(child.error).toBeUndefined();
    expect(child.status).toBe(0);
    expect(child.stdout).toContain("writer lock");
    const lock = readFileSync(`${path}.writer.lock`);
    expect(() => recoverStaleWriterLock(path)).toThrow(/owner PID .* exists/);
    expect(readFileSync(`${path}.writer.lock`)).toEqual(lock);
    store.connection.prepare("SELECT 1").get();
  });

  it("releases the writer lock on safe, idempotent close", () => {
    const path = join(makeTempDirectory(), "close.sqlite");
    const store = createStore(path);
    const lockPath = `${path}.writer.lock`;
    expect(() => readFileSync(lockPath)).not.toThrow();

    store.close();
    openStores.pop();
    expect(() => readFileSync(lockPath)).toThrow();
    const reopened = createStore(path);
    const newLock = readFileSync(lockPath);
    store.close();
    expect(readFileSync(lockPath)).toEqual(newLock);
    expect(reopened.connection.open).toBe(true);
  });

  it("serializes recovery of a stranded legacy lock without changing the paper data", async () => {
    const path = join(makeTempDirectory(), "stranded.sqlite");
    const moduleUrl = new URL("./database.ts", import.meta.url).href;
    const childArgs = ["--import", "tsx", "--input-type=module", "--eval"];
    const options = { cwd: fileURLToPath(new URL("../../", import.meta.url)),
      env: { ...process.env, ARBIX_TEST_DATABASE_PATH: path }, timeout: 20_000 };
    const child = await promisify(execFile)(process.execPath, [...childArgs, `
      import { EngineDatabase } from ${JSON.stringify(moduleUrl)};
      const store = new EngineDatabase({ path: process.env.ARBIX_TEST_DATABASE_PATH });
      store.connection.exec("INSERT INTO runtime_state VALUES (1, 'RUNNING', null, 0, 'paper-only', 0, 1)");
      console.log(process.pid);
      // Intentionally leave the writer lock through process exit.
      process.exit(0);
    `], options);
    const lock = `${path}.writer.lock`;
    const { token, pid, createdAt } = JSON.parse(readFileSync(lock, "utf8"));
    expect(pid).toBe(Number(child.stdout.trim()));
    writeFileSync(lock, JSON.stringify({ token, pid, createdAt }));
    const before = readFileSync(path);
    const walBefore = readFileSync(`${path}-wal`);
    const script = `
      import { recoverStaleWriterLock } from ${JSON.stringify(moduleUrl)};
      console.log(JSON.stringify(recoverStaleWriterLock(process.env.ARBIX_TEST_DATABASE_PATH)));
    `;
    const results = await Promise.all([0, 1].map(async () => {
      const result = await promisify(execFile)(process.execPath, [...childArgs, script], options);
      return JSON.parse(result.stdout);
    }));
    expect(results).toContain(pid);
    expect(results).toContain(null);
    // Reuse the same guard after SQLite has initialized its file.
    writeFileSync(lock, JSON.stringify({ token, pid, createdAt }));
    expect(recoverStaleWriterLock(path)).toBe(pid);
    expect(readFileSync(path)).toEqual(before);
    expect(readFileSync(`${path}-wal`)).toEqual(walBefore);
    expect(createStore(path).connection.prepare("SELECT master_state FROM runtime_state").get())
      .toEqual({ master_state: "RUNNING" });
  }, 30_000);

  it("preserves malformed, foreign and inaccessible writer locks", () => {
    const path = join(makeTempDirectory(), "unverified.sqlite");
    createStore(path).close();
    const lock = `${path}.writer.lock`;
    const owner = { token: randomUUID(), pid: 269_000, createdAt: Date.now(), host: hostname() };
    for (const content of ["{", JSON.stringify({ ...owner, host: `${hostname()}-foreign` })]) {
      writeFileSync(lock, content);
      expect(() => recoverStaleWriterLock(path)).toThrow();
      expect(readFileSync(lock, "utf8")).toBe(content);
    }
    writeFileSync(lock, JSON.stringify(owner));
    const signal = vi.spyOn(process, "kill").mockImplementationOnce(() => {
      throw Object.assign(new Error("permission denied"), { code: "EPERM" });
    });
    try {
      expect(() => recoverStaleWriterLock(path)).toThrow(/Cannot establish/);
      expect(readFileSync(lock, "utf8")).toBe(JSON.stringify(owner));
      expect(signal).toHaveBeenCalledWith(owner.pid, 0);
    } finally {
      signal.mockRestore();
    }
  });

  it("adds the wallet baseline schema without changing existing financial rows", () => {
    const path = join(makeTempDirectory(), "legacy.sqlite");
    const legacy = new Database(path);
    runMigrations(legacy, [ENGINE_DATABASE_MIGRATIONS[0]!]);
    legacy.prepare(`
      INSERT INTO execution_cycles (
        id, symbol, expected_quantity, started_at, status, resolution, reason
      ) VALUES ('cycle-legacy', 'BTC/USDT', '0.1', 111, 'resolved', 'paired-fill', NULL)
    `).run();
    legacy.prepare(`
      INSERT INTO wallet_balances (exchange, asset, balance, updated_at)
      VALUES ('binance', 'USDT', '1000', 111)
    `).run();
    legacy.prepare(`
      INSERT INTO wallet_transactions (
        id, batch_id, batch_index, batch_idempotency_key, idempotency_key,
        execution_id, recovery_id, exchange, asset, type, amount, balance_after, timestamp
      ) VALUES (
        'tx-legacy', 'batch-legacy', 0, 'batch-legacy', 'batch-legacy:0',
        'cycle-legacy', NULL, 'binance', 'USDT', 'withdrawal', '1', '999', 111
      )
    `).run();
    const walletBalanceColumns = legacy.prepare("PRAGMA table_info(wallet_balances)").all();
    const transactionColumns = legacy.prepare("PRAGMA table_info(wallet_transactions)").all();
    const financialRows = {
      cycle: legacy.prepare("SELECT * FROM execution_cycles").get(),
      balance: legacy.prepare("SELECT * FROM wallet_balances").get(),
      transaction: legacy.prepare("SELECT * FROM wallet_transactions").get(),
    };
    legacy.close();

    const upgraded = createStore(path);
    expect(upgraded.connection.prepare(
      "SELECT version, name FROM schema_migrations ORDER BY version",
    ).all()).toEqual([
      { version: 1, name: "initial_paper_state_schema" },
      { version: 2, name: "wallet_initial_baseline" },
      { version: 3, name: "scanner_hourly_statistics" },
      { version: 4, name: "scanner_session_statistics" },
    ]);
    expect(upgraded.connection.prepare("PRAGMA table_info(wallet_balances)").all())
      .toEqual(walletBalanceColumns);
    expect(upgraded.connection.prepare("PRAGMA table_info(wallet_transactions)").all())
      .toEqual(transactionColumns);
    expect(upgraded.connection.prepare("SELECT * FROM execution_cycles").get())
      .toEqual(financialRows.cycle);
    expect(upgraded.connection.prepare("SELECT * FROM wallet_balances").get())
      .toEqual(financialRows.balance);
    expect(upgraded.connection.prepare("SELECT * FROM wallet_transactions").get())
      .toEqual(financialRows.transaction);
    expect(upgraded.connection.prepare(
      "SELECT COUNT(*) AS count FROM wallet_initial_baseline",
    ).get()).toEqual({ count: 0 });
    expect(upgraded.connection.prepare(
      "SELECT COUNT(*) AS count FROM wallet_initial_baseline_balances",
    ).get()).toEqual({ count: 0 });
  });

  it("refuses an existing SQLite file with no recognized migration history", () => {
    const path = join(makeTempDirectory(), "unrecognized.sqlite");
    const database = new Database(path);
    database.exec("CREATE TABLE existing_state (value TEXT) STRICT");
    database.close();

    expect(() => openEngineDatabase({ path })).toThrow(
      "Existing database has no schema_migrations table; refusing to initialize it.",
    );
    expect(readFileSync(path).length).toBeGreaterThan(0);
  });

  it("resolves an explicit database environment path and rejects an empty one", () => {
    const previousPath = process.env[DATABASE_PATH_ENV];
    try {
      delete process.env[DATABASE_PATH_ENV];
      expect(resolveDatabasePath()).toBe(join(
        fileURLToPath(new URL("../../", import.meta.url)),
        "data",
        "arbix.sqlite",
      ));
      process.env[DATABASE_PATH_ENV] = join(makeTempDirectory(), "configured.sqlite");
      expect(resolveDatabasePath()).toBe(resolveDatabasePath(process.env[DATABASE_PATH_ENV]));
      expect(resolveDatabasePath()).toContain("configured.sqlite");
      process.env[DATABASE_PATH_ENV] = " ";
      expect(() => resolveDatabasePath()).toThrow(`${DATABASE_PATH_ENV} must not be empty.`);
    } finally {
      if (previousPath === undefined) delete process.env[DATABASE_PATH_ENV];
      else process.env[DATABASE_PATH_ENV] = previousPath;
    }
  });
});
