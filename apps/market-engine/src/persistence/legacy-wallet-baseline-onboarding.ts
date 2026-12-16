import { createHash } from "node:crypto";
import { closeSync, fsyncSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import Database from "better-sqlite3";
import { normalizeInitialWalletBalances, type PaperWalletBaselineEntry } from "../config/paper-wallet-baseline-config.js";
import { CapitalAllocationManager, type CapitalAllocationConfig } from "../portfolio/capital-allocation-manager.js";
import type { InitialWalletBalances } from "../portfolio/virtual-wallet.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { ENGINE_DATABASE_MIGRATIONS, readOnboardingSchemaVersion, runMigrations, withOfflineEngineDatabase } from "./database.js";
import {
  databaseHasFinancialRecords,
  ExecutionPersistenceRepository,
  findBaselineMismatch,
  insertInitialWalletBaseline,
  readInitialWalletBaseline,
  verifyInitialWalletBaselineLedger,
} from "./execution-persistence-repository.js";

interface LegacyWalletBaselineOptions {
  readonly databasePath: string;
  readonly initialBalances: InitialWalletBalances;
  readonly capital?: CapitalAllocationConfig;
  readonly approval?: { readonly token: string; readonly backupPath: string };
}

class OnboardingValidationRepository extends ExecutionPersistenceRepository {
  constructor(connection: Database.Database, private readonly candidate: readonly PaperWalletBaselineEntry[]) {
    super({ connection, transaction: () => { throw new Error("Onboarding hydration can only read financial records."); } });
  }

  override reconcileInitialWalletBaseline() {
    return this.candidate;
  }

  override reconcileResolvedReservations() {
    return this.initializeSession();
  }
}

function financialFingerprint(database: Database.Database): string {
  const hash = createHash("sha256");
  const tables = database.prepare(`
    SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
      AND name NOT IN ('schema_migrations', 'wallet_initial_baseline', 'wallet_initial_baseline_balances')
    ORDER BY name
  `).pluck().all() as string[];
  for (const table of tables) {
    hash.update(`${JSON.stringify(table)}\n`);
    const identifier = `"${table.replaceAll('"', '""')}"`;
    for (const row of database.prepare(`SELECT * FROM ${identifier} ORDER BY rowid`).safeIntegers().raw().iterate()) {
      hash.update(`${JSON.stringify(row, (_key, value) => typeof value === "bigint" ? { integer: String(value) } : value)}\n`);
    }
  }
  return hash.digest("hex");
}

function inspectLegacyBaseline(
  database: Database.Database,
  entries: readonly PaperWalletBaselineEntry[],
  capital: CapitalAllocationConfig | undefined,
) {
  const schemaVersion = readOnboardingSchemaVersion(database);
  const financialHistory = financialFingerprint(database);
  runMigrations(database, ENGINE_DATABASE_MIGRATIONS, false);
  if (financialFingerprint(database) !== financialHistory) {
    throw new Error("The baseline schema migration would change existing financial records.");
  }
  const existing = readInitialWalletBaseline(database);
  if (!existing.established && !databaseHasFinancialRecords(database)) {
    throw new Error("Use normal API startup to establish a baseline for a pristine database.");
  }
  if (existing.established) {
    const mismatch = findBaselineMismatch(entries, existing.entries);
    if (mismatch) throw new Error(mismatch);
  }
  const repository = new OnboardingValidationRepository(database, entries);
  const state = repository.initializeSession();
  const isTimestamp = (value: number) => Number.isSafeInteger(value) && value > 0;
  if (state.executions.some(({ startedAt }) => !isTimestamp(startedAt)) ||
      state.walletTransactions.some(({ id, timestamp }) => !id.trim() || !isTimestamp(timestamp)) ||
      state.riskDailyStates.some(({ updatedAt }) => !isTimestamp(updatedAt)) ||
      state.accountingEvents.some(({ timestamp }) => !isTimestamp(timestamp))) {
    throw new Error("Legacy financial history contains an invalid record identity or timestamp.");
  }
  const savedCapital = database.prepare(`
    SELECT maximum_safety_capital_limit, active_global_capital_limit, binance_allocation,
      bybit_allocation, okx_allocation, updated_at FROM capital_configuration WHERE singleton_id = 1
  `).get() as {
    maximum_safety_capital_limit: string;
    active_global_capital_limit: string;
    binance_allocation: string | null;
    bybit_allocation: string | null;
    okx_allocation: string | null;
    updated_at: number;
  } | undefined;
  if (savedCapital) {
    if (!Number.isSafeInteger(savedCapital.updated_at) || savedCapital.updated_at <= 0) {
      throw new Error("The persisted capital configuration has an invalid update time.");
    }
    new CapitalAllocationManager({
      maximumSafetyCapitalLimit: savedCapital.maximum_safety_capital_limit,
      globalMaxCapitalAllocation: savedCapital.active_global_capital_limit,
      exchangeAllocations: {
        binance: savedCapital.binance_allocation ?? undefined,
        bybit: savedCapital.bybit_allocation ?? undefined,
        okx: savedCapital.okx_allocation ?? undefined,
      },
    }).restoreReservations(state.executions.flatMap(({ reservation }) => reservation ? [reservation] : []));
  }
  // A new legacy baseline must list every asset observed by the ledger. An existing baseline
  // may already represent assets first deposited by a paper fill through an implicit zero.
  const verified = verifyInitialWalletBaselineLedger(entries, state.walletTransactions, !existing.established);
  const runtime = new MarketEngineRuntime({ capital, executionPersistence: repository });
  if (runtime.startupHydrationError !== null) throw new Error(runtime.startupHydrationError);

  const ledgerVerified: PaperWalletBaselineEntry[] = [];
  const operatorSuppliedWithoutLedgerEvidence: PaperWalletBaselineEntry[] = [];
  for (const entry of entries) {
    const target = verified.has(`${entry.exchange}:${entry.asset}`) ? ledgerVerified : operatorSuppliedWithoutLedgerEvidence;
    target.push(entry);
  }
  return {
    schemaVersion,
    alreadyOnboarded: existing.established,
    financialHistory,
    ledgerVerified,
    operatorSuppliedWithoutLedgerEvidence,
    unresolvedExecutionCount: runtime.executionTracker.getStatus().unresolvedExecutionCount,
    pendingResolvedReservationCount: state.executions.filter(({ status, reservation }) =>
      status === "resolved" && reservation?.status === "ACTIVE").length,
  };
}

function inspectSnapshot(
  image: Buffer,
  entries: readonly PaperWalletBaselineEntry[],
  capital: CapitalAllocationConfig | undefined,
) {
  const directory = mkdtempSync(join(tmpdir(), "arbix-baseline-review-"));
  const path = join(directory, "review.sqlite");
  let database: Database.Database | undefined;
  try {
    writeFileSync(path, image, { flag: "wx", mode: 0o600 });
    database = new Database(path, { fileMustExist: true });
    database.pragma("foreign_keys = ON");
    return database.transaction(() => inspectLegacyBaseline(database!, entries, capital))();
  } finally {
    database?.close();
    for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(`${path}${suffix}`, { force: true });
    rmdirSync(directory);
  }
}

function writeVerifiedBackup(databasePath: string, destination: string, image: Buffer): string {
  if (!destination.trim()) throw new Error("Specify a new backup file before applying onboarding.");
  const absolute = resolve(destination);
  const path = join(realpathSync(dirname(absolute)), basename(absolute));
  const comparable = (value: string) => process.platform === "win32" ? value.toLowerCase() : value;
  if (["", "-wal", "-shm", "-journal", ".writer.lock"].some((suffix) =>
    comparable(`${databasePath}${suffix}`) === comparable(path))) {
    throw new Error("The backup must use a path separate from the database and its sidecars.");
  }
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, image);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  if (!readFileSync(path).equals(image)) throw new Error("Backup verification failed. The database was left unchanged.");
  return path;
}

export function onboardLegacyWalletBaseline(options: LegacyWalletBaselineOptions) {
  const entries = normalizeInitialWalletBalances(options.initialBalances);
  return withOfflineEngineDatabase(options.databasePath, (databasePath) => {
    const image = readFileSync(databasePath);
    const review = inspectSnapshot(image, entries, options.capital);
    const approvalToken = createHash("sha256")
      .update(JSON.stringify(["arbix-wallet-baseline-v1", databasePath, entries, options.capital ?? {}]))
      .update(image)
      .digest("hex");
    const report = {
      databasePath,
      sourceSchemaVersion: review.schemaVersion,
      ledgerVerified: review.ledgerVerified,
      operatorSuppliedWithoutLedgerEvidence: review.operatorSuppliedWithoutLedgerEvidence,
      unresolvedExecutionCount: review.unresolvedExecutionCount,
      pendingResolvedReservationCount: review.pendingResolvedReservationCount,
    };
    if (review.alreadyOnboarded) return { ...report, outcome: "already-onboarded" as const };
    const approval = options.approval;
    if (!approval) return { ...report, outcome: "dry-run" as const, approvalToken };
    if (approval.token !== approvalToken) {
      throw new Error("Approval does not match the database snapshot and baseline. Run and review a new dry run.");
    }

    const backupPath = writeVerifiedBackup(databasePath, approval.backupPath, image);
    const database = new Database(databasePath, { fileMustExist: true, timeout: 0 });
    try {
      database.pragma("foreign_keys = ON");
      database.pragma("synchronous = FULL");
      database.transaction(() => {
        if (!readFileSync(databasePath).equals(image)) {
          throw new Error("The source database changed after review. Run a new dry run.");
        }
        const current = inspectLegacyBaseline(database, entries, options.capital);
        if (current.alreadyOnboarded || current.schemaVersion !== review.schemaVersion ||
            current.financialHistory !== review.financialHistory) {
          throw new Error("The source database no longer matches the reviewed history.");
        }
        insertInitialWalletBaseline(database, entries);
        const stored = readInitialWalletBaseline(database);
        if (readOnboardingSchemaVersion(database) !== ENGINE_DATABASE_MIGRATIONS.length ||
            !stored.established || findBaselineMismatch(entries, stored.entries) ||
            financialFingerprint(database) !== review.financialHistory) {
          throw new Error("Baseline insertion did not preserve the reviewed inventory and financial records.");
        }
      }).exclusive();
    } finally {
      database.close();
    }
    return { ...report, outcome: "applied" as const, backupPath };
  });
}
