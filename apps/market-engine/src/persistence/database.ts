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
import Database from "better-sqlite3";

export const DEFAULT_BUSY_TIMEOUT_MS = 5_000;

export interface EngineDatabaseOptions {
  readonly path: string;
  readonly busyTimeoutMs?: number;
  readonly schema: { readonly applicationId: number; readonly migrations: readonly SchemaMigration[] };
}

export interface SchemaMigration {
  readonly version: number;
  readonly name: string;
  readonly up: (database: Database.Database) => void;
}

function resolveDatabasePath(path: string): string {
  if (!path?.trim()) throw new Error("An explicit database path is required.");
  return path === ":memory:" || isAbsolute(path) ? path : resolve(path);
}

function tableExists(database: Database.Database, name: string): boolean {
  return Boolean(database.prepare(
    "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?",
  ).get(name));
}

export function runMigrations(
  database: Database.Database,
  migrations: readonly SchemaMigration[],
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

function recoveryPaths(path: string) {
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
  return { databasePath, lockPath };
}

function requireAbsentOwner(owner: WriterLockOwner, strictHost: boolean): void {
  if (strictHost && owner.host !== hostname()) throw new Error("Writer lock is missing a matching recorded host.");
  const state = getWriterOwnerState(owner);
  if (state !== "absent") throw new Error(state === "present"
    ? `Writer lock owner PID ${owner.pid} exists. Stop that process before recovery.`
    : `Cannot establish the status of writer lock owner PID ${owner.pid} on this host.`);
}

function sameOwner(current: WriterLockOwner, expected: WriterLockOwner) {
  return current.token === expected.token && current.pid === expected.pid &&
    current.createdAt === expected.createdAt && current.host === expected.host;
}

/** Explicit recovery of a local sidecar. The application database is never opened here. */
export function recoverStaleWriterLock(path: string): number | null {
  return recoverWriterMarker(recoveryPaths(path).lockPath);
}

/** The standalone launcher holds the session guard and Windows deny-write handles for this batch. */
export function recoverStandaloneWriterLocks(paths: readonly string[]): Array<number | null> {
  const batch = paths.map((path) => {
    const { lockPath } = recoveryPaths(path);
    const owner = lstatSync(lockPath, { throwIfNoEntry: false }) ? readWriterLockOwner(lockPath) : null;
    if (owner) requireAbsentOwner(owner, true);
    return { lockPath, owner };
  });
  return batch.map(({ lockPath, owner }) => owner ? recoverWriterMarker(lockPath, owner) : null);
}

function recoverWriterMarker(lockPath: string, expected?: WriterLockOwner): number | null {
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
      if (expected && !sameOwner(owner, expected)) throw new Error("Writer lock ownership changed before recovery.");
      requireAbsentOwner(owner, !!expected);
      const current = readWriterLockOwner(lockPath);
      if (!sameOwner(current, owner)) throw new Error("Writer lock ownership changed during recovery.");
      requireAbsentOwner(current, !!expected);
      rmSync(lockPath);
      return owner.pid;
    }).immediate();
  } finally {
    guard.close();
  }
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

  constructor(options: EngineDatabaseOptions) {
    const path = resolveDatabasePath(options.path);
    const { applicationId, migrations } = options.schema;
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

      runMigrations(database, migrations, !existedBeforeOpen);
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
