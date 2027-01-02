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
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EngineDatabase, recoverStandaloneWriterLocks, recoverStaleWriterLock, runMigrations } from "./database.js";
import { openSpotPaperDatabase } from "../spot/spot-paper-ledger.js";

let testDirectory = "";
const openStores: EngineDatabase[] = [];

function createStore(path: string): EngineDatabase {
  const store = openSpotPaperDatabase(path);
  openStores.push(store);
  return store;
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
  it("reopens the Binance Spot database with each migration applied once", () => {
    const path = join(makeTempDirectory(), "state.sqlite");
    const store = createStore(path);
    store.connection.exec("INSERT INTO spot_account VALUES (1, '20', '19.75', '0', '0.25', 'stopped')");
    store.close();
    const reopened = createStore(path);
    expect(reopened.connection.prepare("SELECT cash, fees, control FROM spot_account").get()).toEqual({
      cash: "19.75", fees: "0.25", control: "stopped",
    });
    expect(reopened.connection.prepare("SELECT name FROM schema_migrations ORDER BY version").pluck().all()).toEqual([
      "spot_paper_positions", "spot_daily_fill_index", "spot_research_confirmation_identity",
    ]);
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
      INSERT INTO spot_fills VALUES (1, 999, 'buy', 1, 1, 'fixture', '1', '10', 'USDT', '0', '0', 'test')
    `).run()).toThrow(/FOREIGN KEY constraint failed/);
  });

  it("round-trips high-precision decimal values exactly as TEXT", () => {
    const store = createStore(join(makeTempDirectory(), "decimal.sqlite"));
    const amount = "12345678901234567890.000000000000000001";
    store.transaction((database) => {
      database.prepare("INSERT INTO spot_account VALUES (1, '20', '0', ?, '0', 'stopped')").run(amount);
    });
    expect(store.connection.prepare("SELECT realized, typeof(realized) AS storage_type FROM spot_account").get())
      .toEqual({ realized: amount, storage_type: "text" });
    expect(() => store.transaction((database) => {
      database.prepare("UPDATE spot_account SET realized = '0'").run();
      throw new Error("rollback");
    })).toThrow("rollback");
    expect(store.connection.prepare("SELECT realized FROM spot_account").pluck().get()).toBe(amount);
  });

  it("rejects a corrupt existing database without replacing its bytes", () => {
    const path = join(makeTempDirectory(), "corrupt.sqlite");
    const corruptContents = Buffer.from("preserve existing database bytes");
    writeFileSync(path, corruptContents);

    expect(() => openSpotPaperDatabase(path)).toThrow();
    expect(readFileSync(path)).toEqual(corruptContents);
    expect(() => readFileSync(`${path}.writer.lock`)).toThrow();
  });

  it("blocks a second process from opening the same database for writing", () => {
    const path = join(makeTempDirectory(), "exclusive.sqlite");
    const store = createStore(path);
    const moduleUrl = new URL("../spot/spot-paper-ledger.ts", import.meta.url).href;
    const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
    const script = `
      import { openSpotPaperDatabase } from ${JSON.stringify(moduleUrl)};
      try {
        openSpotPaperDatabase(process.env.ARBIX_TEST_DATABASE_PATH);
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
    const spotLedgerUrl = new URL("../spot/spot-paper-ledger.ts", import.meta.url).href;
    const childArgs = ["--import", "tsx", "--input-type=module", "--eval"];
    const options = { cwd: fileURLToPath(new URL("../../", import.meta.url)),
      env: { ...process.env, ARBIX_TEST_DATABASE_PATH: path }, timeout: 20_000 };
    const child = await promisify(execFile)(process.execPath, [...childArgs, `
      import { openSpotPaperDatabase } from ${JSON.stringify(spotLedgerUrl)};
      const store = openSpotPaperDatabase(process.env.ARBIX_TEST_DATABASE_PATH);
      store.connection.exec("INSERT INTO spot_account VALUES (1, '20', '19', '0', '1', 'armed')");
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
    expect(createStore(path).connection.prepare("SELECT control FROM spot_account").get())
      .toEqual({ control: "armed" });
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

  it("standalone batch preserves both markers when either owner is active or ambiguous", () => {
    const folder = makeTempDirectory();
    const spot = join(folder, "standalone-spot.sqlite"), futures = join(folder, "standalone-futures.sqlite");
    createStore(spot).close();
    createStore(futures).close();
    const owner = { token: randomUUID(), pid: 269_011, createdAt: Date.now(), host: hostname() };
    const spotLock = `${spot}.writer.lock`, futuresLock = `${futures}.writer.lock`;
    const original = readFileSync(spot);
    writeFileSync(spotLock, JSON.stringify(owner));
    const signal = vi.spyOn(process, "kill").mockImplementation((pid) => {
      if (pid === process.pid) return true;
      throw Object.assign(new Error("Fixture owner exited."), { code: "ESRCH" });
    });
    try {
      for (const other of [{ ...owner, pid: process.pid }, { ...owner, host: undefined }, { ...owner, host: "another-host" }]) {
        writeFileSync(futuresLock, JSON.stringify(other));
        expect(() => recoverStandaloneWriterLocks([spot, futures])).toThrow();
        expect(readFileSync(spotLock, "utf8")).toBe(JSON.stringify(owner));
        expect(readFileSync(futuresLock, "utf8")).toBe(JSON.stringify(other));
      }
      writeFileSync(futuresLock, JSON.stringify({ ...owner, pid: 269_012 }));
      expect(recoverStandaloneWriterLocks([spot, futures])).toEqual([269_011, 269_012]);
      expect(recoverStandaloneWriterLocks([spot, futures])).toEqual([null, null]);
      expect(readFileSync(spot)).toEqual(original);
    } finally { signal.mockRestore(); }
  });

  it("refuses an existing SQLite file with no recognized migration history", () => {
    const path = join(makeTempDirectory(), "unrecognized.sqlite");
    const database = new Database(path);
    database.exec("CREATE TABLE existing_state (value TEXT) STRICT");
    database.close();

    expect(() => openSpotPaperDatabase(path)).toThrow(
      "Existing database has no schema_migrations table; refusing to initialize it.",
    );
    expect(readFileSync(path).length).toBeGreaterThan(0);
  });

});
