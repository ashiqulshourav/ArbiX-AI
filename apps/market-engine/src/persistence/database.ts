import { randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { hostname } from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

export const DATABASE_PATH_ENV = "ARBIX_DATABASE_PATH";
export const DEFAULT_BUSY_TIMEOUT_MS = 5_000;

const DEFAULT_DATABASE_PATH = fileURLToPath(
  new URL("../../data/arbix.sqlite", import.meta.url),
);
const SCHEMA_VERSION = 1;
const SQLITE_APPLICATION_ID = 1_095_918_168;

export interface EngineDatabaseOptions {
  readonly path?: string;
  readonly busyTimeoutMs?: number;
  readonly schema?: { readonly applicationId: number; readonly migrations: readonly SchemaMigration[] };
}

export interface SchemaMigration {
  readonly version: number;
  readonly name: string;
  readonly up: (database: Database.Database) => void;
}

const initialSchemaMigration: SchemaMigration = {
  version: SCHEMA_VERSION,
  name: "initial_paper_state_schema",
  up(database) {
    database.pragma(`application_id = ${SQLITE_APPLICATION_ID}`);
    database.exec(`
      CREATE TABLE runtime_state (
        singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
        master_state TEXT NOT NULL CHECK (master_state IN ('STOPPED', 'STARTING', 'RUNNING', 'STOPPING', 'ERROR')),
        shutdown_reason TEXT,
        shutdown_confirmed INTEGER NOT NULL CHECK (shutdown_confirmed IN (0, 1)),
        mode TEXT NOT NULL CHECK (mode = 'paper-only'),
        execution_ready INTEGER NOT NULL CHECK (execution_ready = 0),
        updated_at INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE execution_cycles (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        expected_quantity TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('active', 'resolved', 'unresolved')),
        resolution TEXT CHECK (resolution IS NULL OR resolution IN ('paired-fill', 'zero-fill', 'recovered')),
        reason TEXT
      ) STRICT;

      CREATE TABLE execution_legs (
        cycle_id TEXT NOT NULL REFERENCES execution_cycles(id),
        leg TEXT NOT NULL CHECK (leg IN ('buy', 'sell')),
        exchange TEXT NOT NULL CHECK (exchange IN ('binance', 'bybit', 'okx')),
        status TEXT NOT NULL CHECK (status IN ('pending', 'partial', 'zero', 'filled', 'failed', 'unknown')),
        filled_amount TEXT NOT NULL,
        residual_exposure TEXT NOT NULL,
        filled_quote_amount TEXT NOT NULL,
        fee_asset TEXT,
        fee_amount TEXT NOT NULL,
        fee_quote_value TEXT NOT NULL,
        reason TEXT,
        PRIMARY KEY (cycle_id, leg)
      ) STRICT;

      CREATE TABLE execution_context (
        cycle_id TEXT PRIMARY KEY REFERENCES execution_cycles(id),
        opportunity_key TEXT NOT NULL,
        context_json TEXT NOT NULL,
        risk_failure_recorded INTEGER NOT NULL CHECK (risk_failure_recorded IN (0, 1)),
        realized_pnl_recorded TEXT NOT NULL,
        recovery_realized_pnl TEXT NOT NULL,
        wallet_changes_committed INTEGER NOT NULL CHECK (wallet_changes_committed IN (0, 1)),
        reservation_released INTEGER NOT NULL CHECK (reservation_released IN (0, 1)),
        updated_at INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE wallet_balances (
        exchange TEXT NOT NULL CHECK (exchange IN ('binance', 'bybit', 'okx')),
        asset TEXT NOT NULL,
        balance TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (exchange, asset)
      ) STRICT;

      CREATE TABLE wallet_transactions (
        id TEXT PRIMARY KEY,
        batch_id TEXT NOT NULL,
        batch_index INTEGER NOT NULL CHECK (batch_index >= 0),
        -- Exactly one transaction row per batch carries its unique batch key.
        batch_idempotency_key TEXT UNIQUE CHECK (batch_idempotency_key IS NULL OR batch_index = 0),
        idempotency_key TEXT NOT NULL UNIQUE,
        execution_id TEXT REFERENCES execution_cycles(id),
        recovery_id TEXT REFERENCES paper_recoveries(recovery_id),
        exchange TEXT NOT NULL CHECK (exchange IN ('binance', 'bybit', 'okx')),
        asset TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('deposit', 'withdrawal')),
        amount TEXT NOT NULL,
        balance_after TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        UNIQUE (batch_id, batch_index)
      ) STRICT;

      CREATE TABLE capital_reservations (
        id TEXT PRIMARY KEY,
        execution_id TEXT UNIQUE REFERENCES execution_cycles(id),
        buy_exchange TEXT NOT NULL CHECK (buy_exchange IN ('binance', 'bybit', 'okx')),
        sell_exchange TEXT NOT NULL CHECK (sell_exchange IN ('binance', 'bybit', 'okx')),
        amount TEXT NOT NULL,
        quote_asset TEXT NOT NULL,
        quantity_asset TEXT NOT NULL,
        quantity TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'RELEASED')),
        created_at INTEGER NOT NULL,
        released_at INTEGER
      ) STRICT;

      CREATE TABLE paper_recoveries (
        recovery_id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        cycle_id TEXT NOT NULL REFERENCES execution_cycles(id),
        exchange TEXT NOT NULL CHECK (exchange IN ('binance', 'bybit', 'okx')),
        side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
        base_asset TEXT NOT NULL,
        quote_asset TEXT NOT NULL,
        quantity TEXT NOT NULL,
        price TEXT NOT NULL,
        quote_amount TEXT NOT NULL,
        fee_asset TEXT NOT NULL,
        fee_amount TEXT NOT NULL,
        fee_quote_value TEXT NOT NULL,
        residual_base_exposure TEXT NOT NULL,
        wallet_balances_before_json TEXT NOT NULL,
        wallet_balances_after_json TEXT NOT NULL,
        committed INTEGER NOT NULL CHECK (committed IN (0, 1)),
        reason TEXT,
        timestamp INTEGER NOT NULL,
        UNIQUE (cycle_id, recovery_id)
      ) STRICT;

      CREATE TABLE paper_trades (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        cycle_id TEXT NOT NULL UNIQUE REFERENCES execution_cycles(id),
        symbol TEXT NOT NULL,
        base_asset TEXT NOT NULL,
        quote_asset TEXT NOT NULL,
        buy_exchange TEXT NOT NULL CHECK (buy_exchange IN ('binance', 'bybit', 'okx')),
        sell_exchange TEXT NOT NULL CHECK (sell_exchange IN ('binance', 'bybit', 'okx')),
        quantity TEXT NOT NULL,
        buy_price TEXT NOT NULL,
        sell_price TEXT NOT NULL,
        buy_cost TEXT NOT NULL,
        sell_revenue TEXT NOT NULL,
        buy_fee TEXT NOT NULL,
        sell_fee TEXT NOT NULL,
        buy_fee_asset TEXT NOT NULL,
        buy_fee_amount TEXT NOT NULL,
        sell_fee_asset TEXT NOT NULL,
        sell_fee_amount TEXT NOT NULL,
        total_fees TEXT NOT NULL,
        net_profit TEXT NOT NULL,
        fee_verification TEXT NOT NULL CHECK (fee_verification IN ('estimated', 'verified')),
        executed_at INTEGER NOT NULL,
        execution_ready INTEGER NOT NULL CHECK (execution_ready = 0)
      ) STRICT;

      CREATE TABLE risk_daily_state (
        date TEXT PRIMARY KEY,
        daily_net_profit TEXT NOT NULL,
        daily_trade_count INTEGER NOT NULL CHECK (daily_trade_count >= 0),
        consecutive_failed_trades INTEGER NOT NULL CHECK (consecutive_failed_trades >= 0),
        cooldown_until INTEGER,
        updated_at INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE risk_accounting_events (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        execution_id TEXT REFERENCES execution_cycles(id),
        recovery_id TEXT REFERENCES paper_recoveries(recovery_id),
        event_type TEXT NOT NULL CHECK (event_type IN ('trade_success', 'execution_failure', 'realized_pnl')),
        amount TEXT,
        timestamp INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE capital_configuration (
        singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
        maximum_safety_capital_limit TEXT NOT NULL,
        active_global_capital_limit TEXT NOT NULL,
        binance_allocation TEXT,
        bybit_allocation TEXT,
        okx_allocation TEXT,
        updated_at INTEGER NOT NULL
      ) STRICT;

      CREATE INDEX execution_cycles_status_idx ON execution_cycles(status);
      CREATE INDEX capital_reservations_status_idx ON capital_reservations(status);
      CREATE INDEX wallet_transactions_execution_idx ON wallet_transactions(execution_id);
      CREATE INDEX wallet_transactions_recovery_idx ON wallet_transactions(recovery_id);
      CREATE INDEX risk_accounting_execution_idx ON risk_accounting_events(execution_id);
    `);
  },
};

const walletInitialBaselineMigration: SchemaMigration = {
  version: 2,
  name: "wallet_initial_baseline",
  up(database) {
    database.exec(`
      CREATE TABLE wallet_initial_baseline (
        singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
        recorded_at INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE wallet_initial_baseline_balances (
        exchange TEXT NOT NULL CHECK (exchange IN ('binance', 'bybit', 'okx')),
        asset TEXT NOT NULL CHECK (length(asset) > 0 AND asset = upper(asset)),
        balance TEXT NOT NULL CHECK (length(balance) > 0),
        PRIMARY KEY (exchange, asset)
      ) STRICT;
    `);
  },
};

export const ENGINE_DATABASE_MIGRATIONS: readonly SchemaMigration[] = [
  initialSchemaMigration,
  walletInitialBaselineMigration,
  {
    version: 3,
    name: "scanner_hourly_statistics",
    up(database) {
      database.exec(`
        CREATE TABLE scanner_hourly_statistics (
          hour_start INTEGER PRIMARY KEY CHECK (hour_start % 3600000 = 0),
          statistics_json TEXT NOT NULL CHECK (json_type(statistics_json) = 'object')
        ) STRICT;
      `);
    },
  },
  {
    version: 4,
    name: "scanner_session_statistics",
    up(database) {
      database.exec(`
        CREATE TABLE scanner_session_statistics (
          id TEXT PRIMARY KEY,
          statistics_json TEXT NOT NULL CHECK (json_type(statistics_json) = 'object')
        ) STRICT;
      `);
    },
  },
];

export function resolveDatabasePath(path?: string): string {
  const configuredPath = path ?? process.env[DATABASE_PATH_ENV];
  if (configuredPath !== undefined && !configuredPath.trim()) {
    throw new Error(`${DATABASE_PATH_ENV} must not be empty.`);
  }
  const selectedPath = configuredPath ?? DEFAULT_DATABASE_PATH;
  if (selectedPath === ":memory:") return selectedPath;
  return isAbsolute(selectedPath) ? selectedPath : resolve(selectedPath);
}

function tableExists(database: Database.Database, name: string): boolean {
  return Boolean(database.prepare(
    "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?",
  ).get(name));
}

export function runMigrations(
  database: Database.Database,
  migrations: readonly SchemaMigration[] = ENGINE_DATABASE_MIGRATIONS,
  initializeEmptyDatabase = true,
): void {
  const hasMigrationTable = tableExists(database, "schema_migrations");
  if (!hasMigrationTable && !initializeEmptyDatabase) {
    throw new Error("Existing database has no schema_migrations table; refusing to initialize it.");
  }

  const ordered = [...migrations].sort((a, b) => a.version - b.version);
  if (ordered.some((migration, index) =>
    !Number.isInteger(migration.version) || migration.version !== index + 1 ||
    !migration.name.trim()
  )) {
    throw new Error("Database migration versions must be unique and sequential from 1.");
  }

  const currentVersion = hasMigrationTable
    ? (database.prepare(
        "SELECT MAX(version) AS version FROM schema_migrations",
      ).get() as { version: number | null }).version ?? 0
    : 0;
  if (ordered.length > 0 && currentVersion > ordered[ordered.length - 1]!.version) {
    throw new Error("Database schema is newer than this application.");
  }
  const pending = hasMigrationTable
    ? ordered.filter(({ version }) => version > currentVersion)
    : ordered;

  for (const migration of pending) {
    const apply = database.transaction(() => {
      if (!tableExists(database, "schema_migrations")) {
        database.exec(`
          CREATE TABLE schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            applied_at INTEGER NOT NULL
          ) STRICT;
        `);
      }
      migration.up(database);
      database.prepare(
        "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
      ).run(migration.version, migration.name, Date.now());
    });
    apply();
  }

  if (ordered.length === 0 && !tableExists(database, "schema_migrations")) {
    throw new Error("No database migrations are available.");
  }
}

interface WriterLock {
  readonly path: string;
  readonly token: string;
}

interface WriterLockOwner {
  readonly token: string;
  readonly pid: number;
  readonly createdAt: number;
  readonly host?: string;
}

function readWriterLockOwner(path: string): WriterLockOwner {
  const file = lstatSync(path);
  if (!file.isFile() || file.nlink !== 1 || file.size > 1024) {
    throw new Error("Writer lock must be a small, regular file with a single filesystem link.");
  }
  let owner: Partial<WriterLockOwner> | null;
  try {
    owner = JSON.parse(readFileSync(path, "utf8")) as Partial<WriterLockOwner> | null;
  } catch {
    throw new Error("Writer lock ownership metadata is unreadable.");
  }
  if (!owner || typeof owner.token !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(owner.token) ||
      typeof owner.pid !== "number" || !Number.isInteger(owner.pid) || owner.pid <= 0 || owner.pid > 0x7fff_ffff ||
      typeof owner.createdAt !== "number" || !Number.isSafeInteger(owner.createdAt) || owner.createdAt <= 0 ||
      (owner.host !== undefined && (typeof owner.host !== "string" || !owner.host.trim()))) {
    throw new Error("Writer lock ownership metadata is invalid.");
  }
  return { token: owner.token, pid: owner.pid, createdAt: owner.createdAt, host: owner.host };
}

function getWriterOwnerState(owner: WriterLockOwner): "present" | "absent" | "unknown" {
  if (owner.host !== undefined && owner.host !== hostname()) return "unknown";
  try {
    process.kill(owner.pid, 0);
    return "present";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH" ? "absent" : "unknown";
  }
}

function describeWriterLock(path: string): string {
  try {
    const owner = readWriterLockOwner(path);
    if (owner.host === undefined) {
      return `Legacy owner PID ${owner.pid} has no recorded host. Review the owner on this machine before using recover:writer-lock.`;
    }
    const state = getWriterOwnerState(owner);
    if (state === "present") return `Owner PID ${owner.pid} exists. Stop the owning API before reopening this database.`;
    if (state === "absent") return `Owner PID ${owner.pid} is absent. Use recover:writer-lock after verifying the original host.`;
  } catch {
    // Incomplete or unreadable ownership stays fail-closed.
  }
  return "Writer ownership could not be established. Inspect the lock and owning process before proceeding.";
}

function acquireWriterLock(databasePath: string): WriterLock | null {
  if (databasePath === ":memory:") return null;
  const lockPath = `${databasePath}.writer.lock`;
  const token = randomUUID();
  let descriptor: number;
  try {
    descriptor = openSync(lockPath, "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error(
        `Database already has a writer lock at ${lockPath}. ${describeWriterLock(lockPath)}`,
      );
    }
    throw error;
  }
  try {
    writeSync(descriptor, JSON.stringify({ token, pid: process.pid, createdAt: Date.now(), host: hostname() }));
    fsyncSync(descriptor);
  } catch (error) {
    closeSync(descriptor);
    rmSync(lockPath, { force: true });
    throw error;
  }
  closeSync(descriptor);
  return { path: lockPath, token };
}

function releaseWriterLock(lock: WriterLock | null): void {
  if (!lock || !existsSync(lock.path)) return;
  let contents: { token?: unknown };
  try {
    contents = JSON.parse(readFileSync(lock.path, "utf8")) as { token?: unknown };
  } catch {
    throw new Error(`Database writer lock at ${lock.path} changed unexpectedly; refusing to remove it.`);
  }
  if (contents.token !== lock.token) {
    throw new Error(`Database writer lock at ${lock.path} is owned by another process.`);
  }
  rmSync(lock.path);
}

function canonicalDatabasePath(path: string): string {
  return existsSync(path)
    ? realpathSync(path)
    : join(realpathSync(dirname(path)), basename(path));
}

/** Explicit recovery of a local sidecar. The application database is never opened here. */
export function recoverStaleWriterLock(path: string): number | null {
  const requested = resolveDatabasePath(path);
  if (requested === ":memory:" || !existsSync(requested)) {
    throw new Error("Specify an existing local file-backed database.");
  }
  const databasePath = canonicalDatabasePath(requested);
  const databaseFile = statSync(databasePath);
  if (!databaseFile.isFile() || databaseFile.nlink !== 1) {
    throw new Error("Writer lock recovery requires a regular database file with a single filesystem link.");
  }
  const lockPath = `${databasePath}.writer.lock`;
  if (!lstatSync(lockPath, { throwIfNoEntry: false })) return null;

  // SQLite serializes concurrent recovery commands using OS locks, which drop on process exit.
  // Keep this separate guard file in place so every recovery uses the same filesystem object.
  const guardPath = `${lockPath}.recovery`;
  const guardFile = lstatSync(guardPath, { throwIfNoEntry: false });
  if (guardFile && (!guardFile.isFile() || guardFile.nlink !== 1)) {
    throw new Error("Writer lock recovery guard must be a regular local file with a single filesystem link.");
  }
  const guard = new Database(guardPath, { timeout: DEFAULT_BUSY_TIMEOUT_MS });
  try {
    return guard.transaction(() => {
      if (guard.pragma("application_id", { simple: true }) !== 0 ||
          guard.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
        throw new Error("Writer lock recovery guard contains unrelated database data.");
      }
      if (!lstatSync(lockPath, { throwIfNoEntry: false })) return null;
      const owner = readWriterLockOwner(lockPath);
      const state = getWriterOwnerState(owner);
      if (state !== "absent") {
        throw new Error(state === "present"
          ? `Writer lock owner PID ${owner.pid} exists. Stop that process before recovery.`
          : `Cannot establish the status of writer lock owner PID ${owner.pid} on this host.`);
      }
      const current = readWriterLockOwner(lockPath);
      if (current.token !== owner.token || current.pid !== owner.pid ||
          current.createdAt !== owner.createdAt || current.host !== owner.host) {
        throw new Error("Writer lock ownership changed during recovery.");
      }
      rmSync(lockPath);
      return owner.pid;
    }).immediate();
  } finally {
    guard.close();
  }
}

export function withOfflineEngineDatabase<T>(path: string, work: (databasePath: string) => T): T {
  if (!path.trim() || path === ":memory:") throw new Error("Specify an existing database file for onboarding.");
  const requestedPath = resolveDatabasePath(path);
  if (!existsSync(requestedPath)) throw new Error("The onboarding database file does not exist.");
  const databasePath = canonicalDatabasePath(requestedPath);
  const metadata = statSync(databasePath);
  if (!metadata.isFile() || metadata.nlink !== 1) {
    throw new Error("Onboarding requires a regular database file with a single filesystem link.");
  }
  const lock = acquireWriterLock(databasePath);
  try {
    if (requestedPath !== databasePath && existsSync(`${requestedPath}.writer.lock`) &&
        realpathSync(`${requestedPath}.writer.lock`) !== realpathSync(`${databasePath}.writer.lock`)) {
      throw new Error("The database is in use through the supplied path's writer lock.");
    }
    if (["-wal", "-shm", "-journal"].some((suffix) => lstatSync(`${databasePath}${suffix}`, { throwIfNoEntry: false }))) {
      throw new Error("Onboarding requires a cleanly closed database without SQLite journal sidecars.");
    }
    return work(databasePath);
  } finally {
    releaseWriterLock(lock);
  }
}

export function readOnboardingSchemaVersion(database: Database.Database): number {
  if (database.pragma("application_id", { simple: true }) !== SQLITE_APPLICATION_ID ||
      !tableExists(database, "schema_migrations")) {
    throw new Error("The onboarding database does not have a recognized ArbiX schema.");
  }
  const migrations = database.prepare("SELECT version, name FROM schema_migrations ORDER BY version")
    .all() as Array<{ version: number; name: string }>;
  if (migrations.length === 0 || migrations.some(({ version, name }, index) =>
    version !== index + 1 || ENGINE_DATABASE_MIGRATIONS[index]?.name !== name)) {
    throw new Error("The onboarding database has unsupported or incomplete migration history.");
  }
  return migrations.length;
}

function removeNewDatabaseFiles(path: string): void {
  for (const suffix of ["", "-wal", "-shm"]) {
    rmSync(`${path}${suffix}`, { force: true });
  }
}

function verifyDatabaseIntegrity(database: Database.Database): void {
  const integrity = database.pragma("integrity_check") as Array<{ integrity_check: string }>;
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok") {
    throw new Error("SQLite database integrity check failed.");
  }
  const foreignKeyViolations = database.pragma("foreign_key_check") as unknown[];
  if (foreignKeyViolations.length > 0) {
    throw new Error("SQLite database contains foreign-key violations.");
  }
}

export class EngineDatabase {
  readonly connection: Database.Database;
  readonly path: string;
  private readonly writerLock: WriterLock | null;
  private closed = false;

  constructor(options: EngineDatabaseOptions = {}) {
    const path = resolveDatabasePath(options.path);
    const applicationId = options.schema?.applicationId ?? SQLITE_APPLICATION_ID;
    const busyTimeoutMs = options.busyTimeoutMs ?? DEFAULT_BUSY_TIMEOUT_MS;
    if (!Number.isInteger(busyTimeoutMs) || busyTimeoutMs < 0) {
      throw new Error("Database busy timeout must be a non-negative integer.");
    }

    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.path = path === ":memory:" ? path : canonicalDatabasePath(path);
    this.writerLock = acquireWriterLock(this.path);
    const existedBeforeOpen = this.path !== ":memory:" && existsSync(this.path);
    let database: Database.Database | null = null;
    try {
      database = new Database(this.path, {
        fileMustExist: existedBeforeOpen && this.path !== ":memory:",
      });
      this.connection = database;
      database.pragma(`busy_timeout = ${busyTimeoutMs}`);
      database.pragma("foreign_keys = ON");
      verifyDatabaseIntegrity(database);
      if (existedBeforeOpen && this.path !== ":memory:") {
        if (!tableExists(database, "schema_migrations")) {
          throw new Error(
            "Existing database has no schema_migrations table; refusing to initialize it.",
          );
        }
        if (database.pragma("application_id", { simple: true }) !== applicationId) {
          throw new Error("Existing SQLite database belongs to another application; refusing to open it.");
        }
      }

      if (this.path !== ":memory:") {
        const journalMode = database.pragma("journal_mode = WAL", { simple: true });
        if (journalMode !== "wal") {
          throw new Error(`SQLite WAL mode is unavailable (reported ${String(journalMode)}).`);
        }
      }
      database.pragma("synchronous = FULL");
      if (database.pragma("foreign_keys", { simple: true }) !== 1) {
        throw new Error("SQLite foreign-key enforcement could not be enabled.");
      }

      runMigrations(database, options.schema?.migrations ?? ENGINE_DATABASE_MIGRATIONS, !existedBeforeOpen);
      verifyDatabaseIntegrity(database);
    } catch (error) {
      let closedCleanly = database === null;
      if (database?.open) {
        try {
          database.close();
          closedCleanly = true;
        } catch {
          closedCleanly = false;
        }
      }
      if (closedCleanly && !existedBeforeOpen && this.path !== ":memory:") {
        removeNewDatabaseFiles(this.path);
      }
      if (closedCleanly) releaseWriterLock(this.writerLock);
      throw error;
    }
  }

  transaction<T>(work: (database: Database.Database) => T): T {
    if (this.closed || !this.connection.open) {
      throw new Error("Database is closed.");
    }
    return this.connection.transaction(() => work(this.connection))();
  }

  close(): void {
    if (this.closed) return;
    if (this.connection.open) this.connection.close();
    releaseWriterLock(this.writerLock);
    this.closed = true;
  }
}

export function openEngineDatabase(options: EngineDatabaseOptions = {}): EngineDatabase {
  return new EngineDatabase(options);
}
