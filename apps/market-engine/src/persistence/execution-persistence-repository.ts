import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import { calculatePaperTakerFee, CONFIGURED_SPOT_FEE_MODEL, RECEIVED_SPOT_FEE_MODEL, unmatchedPaperBase } from "../config/trading-fees.js";
import { restoreExecutionFees } from "../config/spot-fee-config.js";
import {
  isPaperWalletBaselineAsset,
  isPaperWalletBaselineExchange,
  normalizeInitialWalletBalances,
  type PaperWalletBaselineEntry,
} from "../config/paper-wallet-baseline-config.js";
import {
  CapitalAllocationManager,
  paperCapitalCharge,
  paperReservationAmount,
  type CapitalConfigurationSnapshot,
  type CapitalReservationRecord,
  type CapitalReservationStatus,
} from "../portfolio/capital-allocation-manager.js";
import type {
  InitialWalletBalances,
  WalletBatchPlan,
  WalletTransaction,
} from "../portfolio/virtual-wallet.js";
import type { ExchangeId } from "../market/market-discovery.js";
import type { PaperRecoveryRecord } from "../runtime/execution-tracker.js";
import type { EngineDatabase } from "./database.js";

export type PersistedLegStatus =
  | "pending"
  | "partial"
  | "zero"
  | "filled"
  | "failed"
  | "unknown";

export type PaperEmergencyTrigger = "operator" | "drain-timeout" | "interrupted";
export type PaperControlState = { readonly kind: "stopped" | "armed" | PaperEmergencyTrigger; readonly updatedAt: number };

function readPaperControlState(database: EngineDatabase["connection"]): PaperControlState | undefined {
  const row = database.prepare("SELECT * FROM runtime_state WHERE singleton_id = 1").get() as
    { master_state: string; shutdown_reason: PaperEmergencyTrigger | null; shutdown_confirmed: number;
      mode: string; execution_ready: number; updated_at: number } | undefined;
  if (!row) return undefined;
  if (row.mode !== "paper-only" || row.execution_ready !== 0 || !Number.isSafeInteger(row.updated_at) || row.updated_at <= 0) {
    throw new Error("Invalid persisted paper runtime control state.");
  }
  const { master_state: state, shutdown_reason: reason, shutdown_confirmed: confirmed, updated_at: updatedAt } = row;
  if (state === "STOPPED" && reason === null && confirmed === 1) return { kind: "stopped", updatedAt };
  if (state === "RUNNING" && reason === null && confirmed === 0) return { kind: "armed", updatedAt };
  if (state === "ERROR" && confirmed === 0 && (reason === "operator" || reason === "drain-timeout" || reason === "interrupted")) {
    return { kind: reason, updatedAt };
  }
  throw new Error("Invalid persisted paper runtime control state.");
}

export interface PersistedExecutionLeg {
  readonly side: "buy" | "sell";
  readonly exchange: ExchangeId;
  readonly status: PersistedLegStatus;
  readonly filledAmount: string;
  readonly residualExposure: string;
  readonly filledQuoteAmount: string;
  readonly feeAsset: string | null;
  readonly feeAmount: string;
  readonly feeQuoteValue: string;
  readonly reason: string | null;
}

export interface CreatePersistedExecution {
  readonly cycleId: string;
  readonly symbol: string;
  readonly expectedQuantity: string;
  readonly startedAt: number;
  readonly opportunityKey: string;
  readonly contextJson: string;
  readonly buyExchange: ExchangeId;
  readonly sellExchange: ExchangeId;
  readonly reservation: CapitalReservationRecord | null;
}

export interface PersistExecutionLeg {
  readonly cycleId: string;
  readonly opportunityKey: string;
  readonly idempotencyKey: string;
  readonly leg: PersistedExecutionLeg;
  readonly contextJson: string;
  readonly walletBatch: WalletBatchPlan | null;
  readonly flags: ExecutionPersistenceFlags;
}

export interface ExecutionPersistenceFlags {
  readonly riskFailureRecorded: boolean;
  readonly realizedPnlRecorded: string;
  readonly recoveryRealizedPnl: string;
  readonly walletChangesCommitted: boolean;
  readonly reservationReleased: boolean;
}

export interface PersistExecutionProgress {
  readonly cycleId: string;
  readonly status: "active" | "resolved" | "unresolved";
  readonly resolution: "paired-fill" | "zero-fill" | "recovered" | null;
  readonly reason: string | null;
  readonly legs: readonly [PersistedExecutionLeg, PersistedExecutionLeg];
  readonly contextJson: string;
  readonly expectedQuantity: string;
  readonly flags: ExecutionPersistenceFlags;
  readonly paperTrade?: PersistedPaperTrade;
  readonly riskState?: PersistedRiskDailyState;
  readonly accountingEvents?: readonly PersistedRiskAccountingEvent[];
}

export interface PersistedPaperTrade {
  readonly id: string;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly buyExchange: ExchangeId;
  readonly sellExchange: ExchangeId;
  readonly quantity: string;
  readonly buyPrice: string;
  readonly sellPrice: string;
  readonly buyCost: string;
  readonly sellRevenue: string;
  readonly buyFee: string;
  readonly sellFee: string;
  readonly buyFeeAsset: string;
  readonly buyFeeAmount: string;
  readonly sellFeeAsset: string;
  readonly sellFeeAmount: string;
  readonly totalFees: string;
  readonly netProfit: string;
  readonly feeVerification: "estimated" | "verified";
  readonly executedAt: number;
  readonly executionReady: false;
}

export interface PersistedRiskDailyState {
  readonly date: string;
  readonly dailyNetProfit: string;
  readonly dailyTradeCount: number;
  readonly consecutiveFailedTrades: number;
  readonly cooldownUntil: number | null;
  readonly updatedAt: number;
}

export interface PersistedRiskAccountingEvent {
  readonly idempotencyKey: string;
  readonly executionId: string;
  readonly recoveryId: string | null;
  readonly eventType: "trade_success" | "execution_failure" | "realized_pnl";
  readonly amount: string | null;
  readonly timestamp: number;
}

export interface PersistedWalletBalance {
  readonly exchange: ExchangeId;
  readonly asset: string;
  readonly balance: string;
}

export type PersistedInitialWalletBaseline = PaperWalletBaselineEntry;

export interface PersistedWalletTransaction {
  readonly id: string;
  readonly batchId: string;
  readonly batchIndex: number;
  readonly batchIdempotencyKey: string | null;
  readonly idempotencyKey: string;
  readonly executionId: string | null;
  readonly recoveryId: string | null;
  readonly exchange: ExchangeId;
  readonly asset: string;
  readonly type: "deposit" | "withdrawal";
  readonly amount: string;
  readonly balanceAfter: string;
  readonly timestamp: number;
}

export interface PersistedExecutionState {
  readonly cycleId: string;
  readonly symbol: string;
  readonly expectedQuantity: string;
  readonly startedAt: number;
  readonly status: "active" | "resolved" | "unresolved";
  readonly resolution: "paired-fill" | "zero-fill" | "recovered" | null;
  readonly reason: string | null;
  readonly legs: readonly [PersistedExecutionLeg, PersistedExecutionLeg];
  readonly context: Record<string, unknown>;
  readonly opportunityKey: string;
  readonly reservation: CapitalReservationRecord | null;
  readonly recoveries: readonly PaperRecoveryRecord[];
  readonly trade: PersistedPaperTrade | null;
}

export interface PersistedRuntimeState {
  readonly walletBalances: readonly PersistedWalletBalance[];
  readonly walletTransactions: readonly PersistedWalletTransaction[];
  readonly executions: readonly PersistedExecutionState[];
  readonly riskDailyStates: readonly PersistedRiskDailyState[];
  readonly accountingEvents: readonly PersistedRiskAccountingEvent[];
}

export interface PersistRecoveryBatch {
  readonly cycleId: string;
  readonly record: PaperRecoveryRecord;
  readonly walletBatch: WalletBatchPlan | null;
  readonly contextJson: string;
  readonly flags: ExecutionPersistenceFlags;
}

export interface PersistRecoveryResolution {
  readonly cycleId: string;
  readonly recoveryId: string;
  readonly status: "resolved" | "unresolved";
  readonly resolution: "recovered" | null;
  readonly reason: string | null;
  readonly contextJson: string;
  readonly flags: ExecutionPersistenceFlags;
  readonly riskState?: PersistedRiskDailyState;
  readonly accountingEvents?: readonly PersistedRiskAccountingEvent[];
}

interface WalletTransactionRow {
  readonly exchange: string;
  readonly asset: string;
  readonly type: string;
  readonly amount: string;
  readonly balance_after: string;
  readonly timestamp: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) &&
    Object.values(value).every((entry) => typeof entry === "string");
}

function canonicalDecimal(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Invalid persisted ${label}.`);
  }
  let decimal: Decimal;
  try {
    decimal = new Decimal(value);
  } catch {
    throw new Error(`Invalid persisted ${label}.`);
  }
  if (!decimal.isFinite() || decimal.toString() !== value) {
    throw new Error(`Persisted ${label} must be a canonical decimal string.`);
  }
  return value;
}

function sameCapitalAllocations(left: CapitalConfigurationSnapshot, right: CapitalConfigurationSnapshot): boolean {
  return left.globalMaxCapitalAllocation === right.globalMaxCapitalAllocation &&
    (["binance", "bybit", "okx"] as const).every((exchange) =>
      left.exchangeAllocations[exchange] === right.exchangeAllocations[exchange]);
}

function readCapitalConfiguration(database: EngineDatabase["connection"]): CapitalConfigurationSnapshot | undefined {
  const row = database.prepare(`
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
  if (!row) return undefined;
  if (!Number.isSafeInteger(row.updated_at) || row.updated_at <= 0) {
    throw new Error("The persisted capital configuration has an invalid update time.");
  }
  const exchangeAllocations: CapitalConfigurationSnapshot["exchangeAllocations"] = {};
  for (const exchange of ["binance", "bybit", "okx"] as const) {
    const amount = row[`${exchange}_allocation`];
    if (amount !== null) exchangeAllocations[exchange] = canonicalDecimal(amount, `${exchange} capital allocation`);
  }
  return new CapitalAllocationManager({
    maximumSafetyCapitalLimit: canonicalDecimal(row.maximum_safety_capital_limit, "startup capital ceiling"),
    globalMaxCapitalAllocation: canonicalDecimal(row.active_global_capital_limit, "active global capital limit"),
    exchangeAllocations,
  }).getConfiguration();
}

function restoreActiveCapitalReservations(
  database: EngineDatabase["connection"],
  manager: CapitalAllocationManager,
): void {
  const active = database.prepare(`
    SELECT r.id, r.execution_id AS executionId, r.buy_exchange AS buyExchange, r.sell_exchange AS sellExchange,
      r.amount, r.quote_asset AS quoteAsset, r.quantity_asset AS quantityAsset, r.quantity, r.status, x.context_json
    FROM capital_reservations r JOIN execution_context x ON x.cycle_id = r.execution_id WHERE r.status = 'ACTIVE'
  `).all() as Array<CapitalReservationRecord & { context_json: string }>;
  manager.restoreReservations(active.map(({ context_json, ...reservation }) =>
    validateReservationAmounts(reservation, JSON.parse(context_json)),
  ));
}

function validateReservationAmounts(
  reservation: CapitalReservationRecord,
  context: Record<string, unknown>,
  allowLegacy = true,
): CapitalReservationRecord {
  const result = reservationResult(context);
  const quote = {
    buyCost: canonicalDecimal(result.buyCost, "opportunity buy cost"),
    buyFee: canonicalDecimal(result.buyFee, "opportunity buy fee"),
    sellRevenue: canonicalDecimal(result.sellRevenue, "opportunity sell revenue"),
    sellFee: canonicalDecimal(result.sellFee, "opportunity sell fee"),
  };
  if (!new Decimal(quote.buyCost).gt(0) || !new Decimal(quote.sellRevenue).gt(0) ||
      new Decimal(quote.buyFee).lt(0) || new Decimal(quote.sellFee).lt(0)) {
    throw new Error("Reservation requires positive notional and nonnegative fees on both venues.");
  }
  const amount = paperReservationAmount(quote);
  // One historic per-venue amount was calculated only from the buy leg. Validate
  // that representation but restore the conservative bound without changing the row.
  const legacyAmount = new Decimal(quote.buyCost).plus(quote.buyFee);
  if ((reservation.amount !== amount && (!allowLegacy || !legacyAmount.eq(reservation.amount))) ||
      reservation.quoteAsset !== "USDT" || reservation.quoteAsset !== context.quoteAsset ||
      reservation.quantityAsset !== context.baseAsset ||
      !isPaperWalletBaselineAsset(reservation.quantityAsset) || reservation.quantityAsset === reservation.quoteAsset ||
      !new Decimal(reservation.quantity).eq(String(context.expectedQuantity))) {
    throw new Error(`Persisted reservation amounts do not match execution ${reservation.executionId}.`);
  }
  const buyQuoteRequired = paperCapitalCharge(
    quote.buyCost,
    result.buyFeeAsset === reservation.quoteAsset ? quote.buyFee : "0",
  ).toString();
  const sellBaseRequired = paperCapitalCharge(
    reservation.quantity,
    result.sellFeeAsset === reservation.quantityAsset ? canonicalDecimal(result.sellFeeAmount, "sell base fee") : "0",
  ).toString();
  return { ...reservation, amount, buyQuoteRequired, sellBaseRequired };
}

function reservationResult(context: Record<string, unknown>): Record<string, unknown> {
  const opportunity = context.initialOpportunity;
  return isRecord(opportunity) && isRecord(opportunity.result) ? opportunity.result : {};
}

function capitalConfigurationValues(configuration: CapitalConfigurationSnapshot) {
  const { maximumSafetyCapitalLimit, globalMaxCapitalAllocation, exchangeAllocations } = configuration;
  return [
    maximumSafetyCapitalLimit, globalMaxCapitalAllocation,
    exchangeAllocations.binance ?? null, exchangeAllocations.bybit ?? null, exchangeAllocations.okx ?? null,
    Date.now(),
  ];
}

function assertCapitalConfigurationCommitted(
  database: EngineDatabase["connection"],
  configuration: CapitalConfigurationSnapshot,
): void {
  const stored = readCapitalConfiguration(database);
  if (!stored || stored.maximumSafetyCapitalLimit !== configuration.maximumSafetyCapitalLimit ||
      !sameCapitalAllocations(stored, configuration)) {
    throw new Error("The capital configuration write did not preserve the validated limits.");
  }
}

function canonicalizeContext(value: unknown): unknown {
  if (typeof value === "string" &&
      /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) {
    const decimal = new Decimal(value);
    if (decimal.isFinite()) return decimal.toString();
  }
  if (Array.isArray(value)) return value.map(canonicalizeContext);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, canonicalizeContext(entry)]),
    );
  }
  return value;
}

function canonicalContextJson(value: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    throw new Error("Persisted execution context must be valid JSON.");
  }
  return JSON.stringify(canonicalizeContext(parsed));
}

function validateLeg(leg: PersistedExecutionLeg): void {
  canonicalDecimal(leg.filledAmount, "filled amount");
  canonicalDecimal(leg.residualExposure, "residual exposure");
  canonicalDecimal(leg.filledQuoteAmount, "filled quote amount");
  canonicalDecimal(leg.feeAmount, "fee amount");
  canonicalDecimal(leg.feeQuoteValue, "fee quote value");
}

function insertLeg(
  database: EngineDatabase["connection"],
  cycleId: string,
  leg: PersistedExecutionLeg,
): void {
  validateLeg(leg);
  database.prepare(`
    INSERT INTO execution_legs (
      cycle_id, leg, exchange, status, filled_amount, residual_exposure,
      filled_quote_amount, fee_asset, fee_amount, fee_quote_value, reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cycle_id, leg) DO UPDATE SET
      exchange = excluded.exchange,
      status = excluded.status,
      filled_amount = excluded.filled_amount,
      residual_exposure = excluded.residual_exposure,
      filled_quote_amount = excluded.filled_quote_amount,
      fee_asset = excluded.fee_asset,
      fee_amount = excluded.fee_amount,
      fee_quote_value = excluded.fee_quote_value,
      reason = excluded.reason
  `).run(
    cycleId,
    leg.side,
    leg.exchange,
    leg.status,
    leg.filledAmount,
    leg.residualExposure,
    leg.filledQuoteAmount,
    leg.feeAsset,
    leg.feeAmount,
    leg.feeQuoteValue,
    leg.reason,
  );
}

type WalletMovement = Pick<PersistedWalletTransaction, "exchange" | "asset" | "type" | "amount">;

function assertExecutionWalletMovement(
  cycleId: string,
  legs: readonly PersistedExecutionLeg[],
  baseAsset: string,
  quoteAsset: string,
  movements: readonly WalletMovement[],
): void {
  const actual = new Map<string, Decimal>();
  const expected = new Map<string, Decimal>();
  const add = (totals: Map<string, Decimal>, exchange: ExchangeId, asset: string, amount: Decimal) => {
    const key = `${exchange}:${asset.toUpperCase()}`;
    totals.set(key, (totals.get(key) ?? new Decimal(0)).plus(amount));
  };
  for (const { exchange, asset, type, amount } of movements) {
    add(actual, exchange, asset, new Decimal(amount).mul(type === "deposit" ? 1 : -1));
  }
  for (const leg of legs) {
    const direction = leg.side === "buy" ? 1 : -1;
    add(expected, leg.exchange, baseAsset, new Decimal(leg.filledAmount).mul(direction));
    add(expected, leg.exchange, quoteAsset, new Decimal(leg.filledQuoteAmount).mul(-direction));
    const fee = new Decimal(leg.feeAmount);
    if (fee.gt(0) && leg.feeAsset) add(expected, leg.exchange, leg.feeAsset, fee.negated());
  }
  const zero = new Decimal(0);
  if ([...new Set([...actual.keys(), ...expected.keys()])].some((key) =>
    !(actual.get(key) ?? zero).eq(expected.get(key) ?? zero))) {
    throw new Error(`Execution wallet ledger does not match fills for ${cycleId}.`);
  }
}

const FINANCIAL_RECORD_TABLES = [
  "execution_cycles",
  "execution_legs",
  "execution_context",
  "wallet_balances",
  "wallet_transactions",
  "capital_reservations",
  "capital_configuration",
  "paper_recoveries",
  "paper_trades",
  "risk_daily_state",
  "risk_accounting_events",
] as const;

export function databaseHasFinancialRecords(database: EngineDatabase["connection"]): boolean {
  return FINANCIAL_RECORD_TABLES.some((table) =>
    database.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get() !== undefined);
}

export function readInitialWalletBaseline(
  database: EngineDatabase["connection"],
): { established: boolean; entries: PersistedInitialWalletBaseline[] } {
  const header = database.prepare(
    "SELECT recorded_at FROM wallet_initial_baseline WHERE singleton_id = 1",
  ).get() as { recorded_at: number } | undefined;
  const rows = database.prepare(`
    SELECT exchange, asset, balance
    FROM wallet_initial_baseline_balances
    ORDER BY exchange, asset
  `).all() as Array<{ exchange: string; asset: string; balance: string }>;
  if (!header) {
    if (rows.length > 0) throw new Error("Persisted initial wallet baseline is incomplete.");
    return { established: false, entries: [] };
  }
  if (!Number.isSafeInteger(header.recorded_at) || header.recorded_at <= 0) {
    throw new Error("Persisted initial wallet baseline is incomplete.");
  }
  const entries: PersistedInitialWalletBaseline[] = [];
  for (const row of rows) {
    const key = `${row.exchange}:${row.asset}`;
    if (!isPaperWalletBaselineExchange(row.exchange) || !isPaperWalletBaselineAsset(row.asset)) {
      throw new Error(`Persisted initial wallet baseline for ${key} is invalid.`);
    }
    let balance: string;
    try {
      balance = canonicalDecimal(row.balance, "initial wallet baseline");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Persisted initial wallet baseline for ${key} is invalid: ${detail}`);
    }
    if (new Decimal(balance).isNegative()) {
      throw new Error(`Persisted initial wallet baseline for ${key} is invalid.`);
    }
    entries.push({
      exchange: row.exchange,
      asset: row.asset,
      balance,
    });
  }
  return { established: true, entries };
}

export function findBaselineMismatch(
  configured: readonly PersistedInitialWalletBaseline[],
  stored: readonly PersistedInitialWalletBaseline[],
): string | null {
  const configuredAmounts = new Map(configured.map((entry) => [
    `${entry.exchange}:${entry.asset}`,
    entry.balance,
  ]));
  const storedAmounts = new Map(stored.map((entry) => [
    `${entry.exchange}:${entry.asset}`,
    entry.balance,
  ]));
  const keys = [...new Set([...configuredAmounts.keys(), ...storedAmounts.keys()])].sort();
  for (const key of keys) {
    const left = configuredAmounts.get(key);
    const right = storedAmounts.get(key);
    const message = `Configured initial balance for ${key} does not match the persisted wallet baseline.`;
    if (left === undefined) return `${message} The asset is missing from the configuration.`;
    if (right === undefined) return `${message} The asset is missing from the stored baseline.`;
    if (left !== right) return message;
  }
  return null;
}

export function insertInitialWalletBaseline(
  database: EngineDatabase["connection"],
  entries: readonly PersistedInitialWalletBaseline[],
): void {
  if (!database.inTransaction) throw new Error("Initial wallet baseline insertion requires a transaction.");
  database.prepare("INSERT INTO wallet_initial_baseline (singleton_id, recorded_at) VALUES (1, ?)")
    .run(Date.now());
  const insert = database.prepare(`
    INSERT INTO wallet_initial_baseline_balances (exchange, asset, balance) VALUES (?, ?, ?)
  `);
  for (const entry of entries) insert.run(entry.exchange, entry.asset, entry.balance);
}

export function verifyInitialWalletBaselineLedger(
  baseline: readonly PersistedInitialWalletBaseline[],
  transactions: readonly PersistedWalletTransaction[],
  requireExplicitLedgerAssets = false,
): ReadonlySet<string> {
  const expected = new Map(baseline.map(({ exchange, asset, balance }) => [`${exchange}:${asset}`, balance]));
  const verified = new Set<string>();
  for (const transaction of transactions) {
    const key = `${transaction.exchange}:${transaction.asset}`;
    if (verified.has(key)) continue;
    const configured = expected.get(key);
    if (configured === undefined && requireExplicitLedgerAssets) {
      throw new Error(`Supply an explicit original balance for ledger asset ${key}, including zero if applicable.`);
    }
    const initial = new Decimal(configured ?? "0");
    const amount = new Decimal(transaction.amount);
    // Replay the first movement in the wallet's original direction to reproduce its rounding.
    const after = transaction.type === "deposit" ? initial.plus(amount) : initial.minus(amount);
    if (after.isNegative() || !after.eq(transaction.balanceAfter)) {
      throw new Error(`Persisted wallet baseline for ${key} does not match ledger history.`);
    }
    verified.add(key);
  }
  return verified;
}

function sameTransaction(
  left: WalletTransactionRow,
  right: WalletTransaction,
): boolean {
  return left.exchange === right.exchange &&
    left.asset === right.asset &&
    left.type === right.type &&
    left.amount === right.amount &&
    left.balance_after === right.balanceAfter &&
    left.timestamp === right.timestamp;
}

export class ExecutionPersistenceRepository {
  private sessionInitialized = false;
  private sessionState: PersistedRuntimeState | null = null;
  private transactionFailed = false;
  private transactionFailure: unknown;

  constructor(private readonly database: Pick<EngineDatabase, "connection" | "transaction">) {}

  loadPaperControlState(): PaperControlState | undefined {
    this.assertUsable();
    return readPaperControlState(this.database.connection);
  }

  hasDurableControlStorage(): boolean {
    return !this.database.connection.memory;
  }

  savePaperControlState(control: PaperControlState): void {
    this.transaction((database) => {
      const current = readPaperControlState(database);
      const expected = control.kind === "stopped" || control.kind === "armed" ? null : control.kind;
      if (control.kind === "armed" && current && current.kind !== "stopped") {
        throw new Error("An existing paper stop or interrupted run must be acknowledged before starting.");
      }
      // Clearing the latch is never a substitute for durably settling an execution.
      if (control.kind === "stopped" && database.prepare(`
        SELECT 1 FROM execution_cycles WHERE status != 'resolved'
        UNION ALL SELECT 1 FROM capital_reservations WHERE status = 'ACTIVE' LIMIT 1
      `).get()) {
        throw new Error("Paper shutdown cannot be confirmed while durable exposure remains.");
      }
      const state = expected ? "ERROR" : control.kind === "armed" ? "RUNNING" : "STOPPED";
      database.prepare(`
        INSERT INTO runtime_state (singleton_id, master_state, shutdown_reason, shutdown_confirmed, mode, execution_ready, updated_at)
        VALUES (1, ?, ?, ?, 'paper-only', 0, ?)
        ON CONFLICT(singleton_id) DO UPDATE SET master_state = excluded.master_state,
          shutdown_reason = excluded.shutdown_reason, shutdown_confirmed = excluded.shutdown_confirmed, updated_at = excluded.updated_at
      `).run(state, expected, Number(control.kind === "stopped"), control.updatedAt);
      const written = readPaperControlState(database);
      if (written?.kind !== control.kind || written.updatedAt !== control.updatedAt) {
        throw new Error("Paper runtime control state was not persisted.");
      }
    });
  }

  getWriteBlockReason(): string | null {
    if (!this.transactionFailed) return null;
    const detail = this.transactionFailure instanceof Error
      ? this.transactionFailure.message
      : "unknown transaction failure";
    return `Execution persistence is fail-closed after a transaction error: ${detail}`;
  }

  blockWritesAfterFailure(error: unknown): void {
    if (this.transactionFailed) return;
    this.transactionFailed = true;
    this.transactionFailure = error;
  }

  getCommittedReservationStatus(reservationId: string, executionId: string | null): CapitalReservationStatus | null {
    const database = this.database.connection;
    if (database.inTransaction) throw new Error("Reservation state must be read outside a SQLite transaction.");
    const row = database.prepare(`
      SELECT r.execution_id, r.status, r.released_at, c.status AS cycle_status, c.resolution,
        x.reservation_released, json_extract(x.context_json, '$.reservationReleased') AS context_released
      FROM capital_reservations r JOIN execution_cycles c ON c.id = r.execution_id
        JOIN execution_context x ON x.cycle_id = r.execution_id WHERE r.id = ?
    `).get(reservationId) as Record<string, unknown> | undefined;
    if (!row) {
      const reservation = database.prepare("SELECT 1 FROM capital_reservations WHERE id = ?").get(reservationId);
      const cycle = executionId && database.prepare("SELECT 1 FROM execution_cycles WHERE id = ?").get(executionId);
      if (reservation || cycle) throw new Error("Durable reservation ownership is inconsistent.");
      return null;
    }
    if (row.execution_id !== executionId) throw new Error("Durable reservation ownership is inconsistent.");
    if (row.status === "ACTIVE") return "ACTIVE";
    if (row.status === "RELEASED" && row.cycle_status === "resolved" && row.resolution !== null &&
        row.released_at !== null && row.reservation_released === 1 && row.context_released === 1) {
      return "RELEASED";
    }
    throw new Error("Durable reservation release lacks completed settlement.");
  }

  initializeSession(): PersistedRuntimeState {
    this.assertUsable();
    if (this.sessionInitialized) return this.sessionState!;
    const snapshot = this.loadAndValidateRuntimeState();
    this.sessionState = snapshot;
    this.sessionInitialized = true;
    return snapshot;
  }

  loadCapitalConfiguration(): CapitalConfigurationSnapshot | undefined {
    this.assertUsable();
    return readCapitalConfiguration(this.database.connection);
  }

  initializeCapitalConfiguration(configuration: CapitalConfigurationSnapshot): void {
    this.assertCapitalTransactionBoundary();
    this.transaction((database) => this.insertCapitalConfiguration(database, configuration));
  }

  private insertCapitalConfiguration(database: EngineDatabase["connection"], configuration: CapitalConfigurationSnapshot): void {
    const manager = new CapitalAllocationManager(configuration);
    restoreActiveCapitalReservations(database, manager);
    const validated = manager.getConfiguration();
    const result = database.prepare(`
      INSERT INTO capital_configuration (singleton_id, maximum_safety_capital_limit,
        active_global_capital_limit, binance_allocation, bybit_allocation, okx_allocation, updated_at)
      VALUES (1, ?, ?, ?, ?, ?, ?)
    `).run(...capitalConfigurationValues(validated));
    if (result.changes !== 1) throw new Error("Initial capital configuration was not written.");
    assertCapitalConfigurationCommitted(database, validated);
  }

  updateCapitalConfiguration(next: CapitalConfigurationSnapshot, current: CapitalConfigurationSnapshot): void {
    this.assertCapitalTransactionBoundary();
    this.transaction((database) => {
      const stored = readCapitalConfiguration(database);
      if (!stored || !sameCapitalAllocations(stored, current)) {
        throw new Error("The stored capital configuration changed. Restart before updating allocations.");
      }
      if (next.maximumSafetyCapitalLimit !== current.maximumSafetyCapitalLimit) {
        throw new Error("Maximum safety capital limit is startup-only configuration.");
      }
      const verifier = new CapitalAllocationManager({ ...stored, maximumSafetyCapitalLimit: current.maximumSafetyCapitalLimit }, () =>
        Boolean(database.prepare("SELECT 1 FROM execution_cycles WHERE status IN ('active', 'unresolved') LIMIT 1").get()));
      restoreActiveCapitalReservations(database, verifier);
      verifier.updateConfig({
        globalMaxCapitalAllocation: next.globalMaxCapitalAllocation,
        exchangeAllocations: next.exchangeAllocations,
      });
      const validated = verifier.getConfiguration();
      if (!sameCapitalAllocations(validated, next)) {
        throw new Error("The proposed capital configuration does not match the validated limits.");
      }
      if (sameCapitalAllocations(stored, validated)) return;
      const result = database.prepare(`
        UPDATE capital_configuration SET maximum_safety_capital_limit = ?, active_global_capital_limit = ?,
          binance_allocation = ?, bybit_allocation = ?, okx_allocation = ?, updated_at = ? WHERE singleton_id = 1
      `).run(...capitalConfigurationValues(validated));
      if (result.changes !== 1) throw new Error("Capital configuration update was not written.");
      assertCapitalConfigurationCommitted(database, validated);
    });
  }

  private assertCapitalTransactionBoundary(): void {
    if (this.database.connection.inTransaction) {
      throw new Error("Capital configuration writes require a top-level SQLite transaction.");
    }
  }

  reconcileResolvedReservations(initialConfiguration?: CapitalConfigurationSnapshot): PersistedRuntimeState {
    const state = this.initializeSession();
    const pending = state.executions.filter(({ status, reservation }) =>
      status === "resolved" && reservation?.status === "ACTIVE");
    if (pending.length === 0 && !initialConfiguration) return state;

    this.sessionState = this.transaction((database) => {
      if (initialConfiguration) this.insertCapitalConfiguration(database, initialConfiguration);
      if (pending.length === 0) return state;
      // Validate the entire ledger before completing releases left by older versions.
      const validated = this.loadAndValidateRuntimeState();
      this.validateSavedExposure(database);
      for (const { cycleId, status, reservation } of validated.executions) {
        if (status === "resolved" && reservation?.status === "ACTIVE") {
          this.releaseResolvedReservation(database, cycleId, reservation.id);
        }
      }
      return this.loadAndValidateRuntimeState();
    });
    return this.sessionState;
  }

  reconcileInitialWalletBaseline(
    configured?: InitialWalletBalances,
  ): readonly PersistedInitialWalletBaseline[] {
    const normalized = configured === undefined ? undefined : normalizeInitialWalletBalances(configured);
    return this.transaction((database) => {
      const existing = readInitialWalletBaseline(database);
      if (existing.established) {
        const mismatch = normalized && findBaselineMismatch(normalized, existing.entries);
        if (mismatch) throw new Error(mismatch);
        return existing.entries;
      }
      if (databaseHasFinancialRecords(database)) {
        throw new Error(
          "Persisted initial wallet baseline is missing, but this database already contains financial records. Refusing to infer a baseline from ledger history or adopt the current configuration.",
        );
      }
      const entries = normalized ?? [];
      insertInitialWalletBaseline(database, entries);
      return entries;
    });
  }

  createExecution(execution: CreatePersistedExecution): void {
    this.assertUsable();
    const expectedQuantity = canonicalDecimal(execution.expectedQuantity, "expected quantity");
    const contextJson = canonicalContextJson(execution.contextJson);
    const context: Record<string, unknown> = JSON.parse(contextJson);
    const reservation = execution.reservation;
    if (!reservation || reservation.executionId !== execution.cycleId ||
        reservation.buyExchange !== execution.buyExchange || reservation.sellExchange !== execution.sellExchange ||
        reservation.status !== "ACTIVE" || canonicalDecimal(reservation.quantity, "reservation quantity") !== expectedQuantity ||
        context.reservationId !== reservation.id || context.reservationReleased !== false) {
      throw new Error("Initial capital reservation does not match the execution cycle.");
    }
    canonicalDecimal(reservation.amount, "reservation amount");
    const validated = validateReservationAmounts(reservation, context, false);

    this.transaction((database) => {
      const control = readPaperControlState(database);
      if (control && control.kind !== "armed") {
        throw new Error("Durable paper execution requires an armed runtime with no emergency stop.");
      }
      const manager = this.validateSavedExposure(database);
      const active = manager.getReservations();
      new CapitalAllocationManager(manager.getConfiguration()).restoreReservations([...active, validated]);
      database.prepare(`
        INSERT INTO execution_cycles (
          id, symbol, expected_quantity, started_at, status, resolution, reason
        ) VALUES (?, ?, ?, ?, 'active', NULL, NULL)
      `).run(
        execution.cycleId,
        execution.symbol,
        execution.expectedQuantity,
        execution.startedAt,
      );
      insertLeg(database, execution.cycleId, {
        side: "buy",
        exchange: execution.buyExchange,
        status: "pending",
        filledAmount: "0",
        residualExposure: expectedQuantity,
        filledQuoteAmount: "0",
        feeAsset: null,
        feeAmount: "0",
        feeQuoteValue: "0",
        reason: null,
      });
      insertLeg(database, execution.cycleId, {
        side: "sell",
        exchange: execution.sellExchange,
        status: "pending",
        filledAmount: "0",
        residualExposure: expectedQuantity,
        filledQuoteAmount: "0",
        feeAsset: null,
        feeAmount: "0",
        feeQuoteValue: "0",
        reason: null,
      });
      database.prepare(`
          INSERT INTO capital_reservations (
            id, execution_id, buy_exchange, sell_exchange, amount,
            quote_asset, quantity_asset, quantity, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
      `).run(
          reservation.id,
          execution.cycleId,
          reservation.buyExchange,
          reservation.sellExchange,
          reservation.amount,
          reservation.quoteAsset,
          reservation.quantityAsset,
          reservation.quantity,
          execution.startedAt,
      );
      database.prepare(`
        INSERT INTO execution_context (
          cycle_id, opportunity_key, context_json, risk_failure_recorded,
          realized_pnl_recorded, recovery_realized_pnl,
          wallet_changes_committed, reservation_released, updated_at
        ) VALUES (?, ?, ?, 0, '0', '0', 0, 0, ?)
      `).run(
        execution.cycleId,
        execution.opportunityKey,
        contextJson,
        execution.startedAt,
      );
    });
  }

  persistLegUpdate(update: PersistExecutionLeg): readonly string[] {
    validateLeg(update.leg);
    const contextJson = canonicalContextJson(update.contextJson);
    const batch = update.walletBatch;
    if (batch) this.validateWalletBatch(update.leg.exchange, batch);

    return this.transaction((database) => {
      const current = database.prepare(`
        SELECT leg.filled_amount, cycle.status
        FROM execution_legs leg JOIN execution_cycles cycle ON cycle.id = leg.cycle_id
        WHERE leg.cycle_id = ? AND leg.leg = ?
      `).get(update.cycleId, update.leg.side) as { filled_amount: string; status: string } | undefined;
      if (!current) throw new Error("Execution leg was not created before persistence.");
      if (new Decimal(update.leg.filledAmount).lt(current.filled_amount)) {
        throw new Error("Persisted execution fill cannot decrease.");
      }

      if (batch) {
        const existing = database.prepare(`
          SELECT idempotency_key FROM wallet_transactions
          WHERE batch_idempotency_key = ?
        `).get(update.idempotencyKey) as { idempotency_key: string } | undefined;
        if (existing) {
          return this.assertIdempotentReplay(database, update, batch);
        }
      }

      if (current.status === "resolved" || update.flags.reservationReleased) {
        throw new Error("A resolved execution leg cannot be changed.");
      }
      if (!batch && new Decimal(update.leg.filledAmount).gt(current.filled_amount)) {
        throw new Error("An increased fill requires a durable wallet batch.");
      }
      const reservation = this.requireActiveReservation(database, update.cycleId);
      const venue = update.leg.side === "buy" ? reservation.buyExchange : reservation.sellExchange;
      const limit = update.leg.side === "buy" ? reservation.buyQuoteRequired! : reservation.sellBaseRequired!;
      const debit = update.leg.side === "buy"
        ? paperCapitalCharge(update.leg.filledQuoteAmount, update.leg.feeAsset === reservation.quoteAsset ? update.leg.feeAmount : "0")
        : paperCapitalCharge(update.leg.filledAmount, update.leg.feeAsset === reservation.quantityAsset ? update.leg.feeAmount : "0");
      if (update.leg.exchange !== venue ||
          debit.gt(limit) ||
          paperCapitalCharge(update.leg.filledQuoteAmount, update.leg.feeQuoteValue).gt(reservation.amount)) {
        throw new Error("Persisted paper fill does not match its venue or held capital bound.");
      }

      const transactionIds = batch
        ? this.persistWalletBatch(database, update.cycleId, update.idempotencyKey, null, batch)
        : [];
      if (batch) {
        if (this.hasWalletBaseline(database)) {
          const movements = database.prepare(`
            SELECT exchange, asset, type, amount FROM wallet_transactions
            WHERE execution_id = ? AND exchange = ? AND recovery_id IS NULL ORDER BY rowid
          `).all(update.cycleId, venue) as WalletMovement[];
          assertExecutionWalletMovement(update.cycleId, [update.leg], reservation.quantityAsset, reservation.quoteAsset, movements);
        }
      }

      insertLeg(database, update.cycleId, update.leg);
      this.updateExecutionContext(database, update.cycleId, contextJson, update.flags);
      return transactionIds;
    });
  }

  persistExecutionProgress(progress: PersistExecutionProgress): void {
    canonicalDecimal(progress.expectedQuantity, "expected quantity");
    const contextJson = canonicalContextJson(progress.contextJson);
    for (const leg of progress.legs) validateLeg(leg);
    if (progress.status !== "resolved" && progress.resolution !== null) {
      throw new Error("Unresolved execution progress cannot carry a resolution.");
    }
    if (progress.paperTrade) {
      if (progress.status !== "resolved" || progress.resolution !== "paired-fill") {
        throw new Error("A paper trade can only be persisted for a resolved paired fill.");
      }
      this.validatePaperTrade(progress.paperTrade);
    }
    this.validateResolution(progress);

    this.transaction((database) => {
      const cycle = this.readCycle(database, progress.cycleId);
      if (cycle.expected_quantity !== progress.expectedQuantity) {
        throw new Error("Execution progress does not match the durable expected quantity.");
      }
      this.assertDurableExecutionFills(database, progress);
      if (cycle.status === "resolved") {
        this.assertResolutionReplay(database, progress.cycleId, cycle.resolution, progress);
        return;
      }
      if (progress.flags.reservationReleased) {
        throw new Error("Execution progress cannot release capital before durable resolution.");
      }
      this.requireActiveReservation(database, progress.cycleId);
      const result = database.prepare(`
        UPDATE execution_cycles
        SET status = ?, resolution = ?, reason = ?
        WHERE id = ?
      `).run(progress.status, progress.resolution, progress.reason, progress.cycleId);
      if (result.changes !== 1) throw new Error("Execution cycle was not created before progress persistence.");
      if (progress.status !== "resolved") {
        for (const leg of progress.legs) insertLeg(database, progress.cycleId, leg);
      }
      if (progress.paperTrade) {
        this.persistPaperTrade(database, progress.cycleId, progress.paperTrade);
      }
      this.persistRiskAccounting(
        database,
        progress.cycleId,
        progress.riskState,
        progress.accountingEvents ?? [],
      );
      this.updateExecutionContext(
        database,
        progress.cycleId,
        contextJson,
        progress.flags,
      );
      if (progress.status === "resolved") {
        this.loadAndValidateRuntimeState();
        this.releaseResolvedReservation(database, progress.cycleId);
      }
    });
  }

  persistRecoveryBatch(update: PersistRecoveryBatch): readonly string[] {
    const record = update.record;
    const contextJson = canonicalContextJson(update.contextJson);
    this.validateRecoveryRecord(record, update.walletBatch);

    return this.transaction((database) => {
      const cycle = database.prepare(`
        SELECT status FROM execution_cycles WHERE id = ?
      `).get(update.cycleId) as { status: string } | undefined;
      const existing = database.prepare(`
        SELECT * FROM paper_recoveries WHERE recovery_id = ?
      `).get(record.recoveryId);
      if (existing) {
        this.assertSameRecovery(existing as Record<string, unknown>, update);
        return update.walletBatch ? this.assertRecoveryBatchReplay(database, update) : [];
      }
      if (!cycle || cycle.status === "resolved" || update.flags.reservationReleased) {
        throw new Error("Recovery requires an existing unresolved execution cycle.");
      }
      const reservation = this.requireActiveReservation(database, update.cycleId);
      const venue = record.side === "buy" ? reservation.sellExchange : reservation.buyExchange;
      if (record.exchange !== venue || record.baseAsset !== reservation.quantityAsset || record.quoteAsset !== reservation.quoteAsset) {
        throw new Error("Paper recovery does not match the capital reservation.");
      }
      if (record.committed) {
        let total = paperCapitalCharge(record.quoteAmount, record.feeQuoteValue);
        const committed = database.prepare(`
          SELECT quote_amount, fee_quote_value FROM paper_recoveries WHERE cycle_id = ? AND committed = 1
        `).all(update.cycleId) as Array<{ quote_amount: string; fee_quote_value: string }>;
        for (const previous of committed) total = total.plus(paperCapitalCharge(previous.quote_amount, previous.fee_quote_value));
        if (total.gt(reservation.amount)) throw new Error("Persisted paper recovery exceeds the held capital bound.");
      }

      database.prepare(`
        INSERT INTO paper_recoveries (
          recovery_id, idempotency_key, cycle_id, exchange, side, base_asset,
          quote_asset, quantity, price, quote_amount, fee_asset, fee_amount,
          fee_quote_value, residual_base_exposure, wallet_balances_before_json,
          wallet_balances_after_json, committed, reason, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        record.recoveryId,
        `paper-recovery:${record.recoveryId}`,
        update.cycleId,
        record.exchange,
        record.side,
        record.baseAsset,
        record.quoteAsset,
        record.quantity,
        record.price,
        record.quoteAmount,
        record.feeAsset,
        record.feeAmount,
        record.feeQuoteValue,
        record.residualBaseExposure,
        canonicalContextJson(JSON.stringify(record.walletBalancesBefore)),
        canonicalContextJson(JSON.stringify(record.walletBalancesAfter)),
        record.committed ? 1 : 0,
        record.reason,
        record.timestamp,
      );
      const transactionIds = update.walletBatch
        ? this.persistWalletBatch(
          database,
          update.cycleId,
          `recovery:${record.recoveryId}`,
          record.recoveryId,
          update.walletBatch,
        )
        : [];
      database.prepare(`
        UPDATE execution_cycles SET status = 'unresolved', resolution = NULL, reason = ?
        WHERE id = ?
      `).run(
        record.committed
          ? "Recovery is durably recorded; tracker reconciliation is pending."
          : `Paper recovery was not committed: ${record.reason ?? "wallet transaction failed"}`,
        update.cycleId,
      );
      this.updateExecutionContext(
        database,
        update.cycleId,
        contextJson,
        update.flags,
      );
      return transactionIds;
    });
  }

  persistRecoveryResolution(update: PersistRecoveryResolution): void {
    const contextJson = canonicalContextJson(update.contextJson);
    if ((update.status === "resolved") !== (update.resolution === "recovered")) {
      throw new Error("Recovery resolution status and outcome do not match.");
    }

    this.transaction((database) => {
      const cycle = this.readCycle(database, update.cycleId);
      const recovery = database.prepare(`
        SELECT committed, residual_base_exposure,
          rowid = (SELECT MAX(rowid) FROM paper_recoveries WHERE cycle_id = ?) AS latest
        FROM paper_recoveries WHERE recovery_id = ? AND cycle_id = ?
      `).get(update.cycleId, update.recoveryId, update.cycleId) as
        { committed: number; residual_base_exposure: string; latest: number } | undefined;
      if (!recovery) throw new Error("Recovery must be durably recorded before reconciliation.");
      if (update.status === "resolved" &&
          (recovery.latest !== 1 || recovery.committed !== 1 ||
           !new Decimal(recovery.residual_base_exposure).isZero())) {
        throw new Error("Recovery cannot resolve before the latest committed recovery closes exposure.");
      }
      if (cycle.status === "resolved") {
        this.assertResolutionReplay(database, update.cycleId, cycle.resolution, update);
        return;
      }
      if (update.flags.reservationReleased) {
        throw new Error("Recovery progress cannot release capital before durable resolution.");
      }
      this.requireActiveReservation(database, update.cycleId);
      const result = database.prepare(`
        UPDATE execution_cycles SET status = ?, resolution = ?, reason = ?
        WHERE id = ?
      `).run(update.status, update.resolution, update.reason, update.cycleId);
      if (result.changes !== 1) throw new Error("Execution cycle is missing during recovery reconciliation.");
      this.persistRiskAccounting(
        database,
        update.cycleId,
        update.riskState,
        update.accountingEvents ?? [],
      );
      this.updateExecutionContext(
        database,
        update.cycleId,
        contextJson,
        update.flags,
      );
      if (update.status === "resolved") {
        this.loadAndValidateRuntimeState();
        this.releaseResolvedReservation(database, update.cycleId);
      }
    });
  }

  releaseReservation(cycleId: string, reservationId: string): void {
    this.transaction((database) => {
      this.loadAndValidateRuntimeState();
      this.validateSavedExposure(database);
      this.releaseResolvedReservation(database, cycleId, reservationId);
    });
  }

  private validateSavedExposure(database: EngineDatabase["connection"]): CapitalAllocationManager {
    const saved = readCapitalConfiguration(database);
    if (!saved) throw new Error("Durable capital configuration is required.");
    const manager = new CapitalAllocationManager(saved);
    restoreActiveCapitalReservations(database, manager);
    return manager;
  }

  private requireActiveReservation(database: EngineDatabase["connection"], cycleId: string): CapitalReservationRecord {
    const reservation = this.validateSavedExposure(database).getReservations().find(({ executionId }) => executionId === cycleId);
    if (!reservation) throw new Error(`Execution ${cycleId} requires its active capital reservation.`);
    return reservation;
  }

  private readCycle(database: EngineDatabase["connection"], cycleId: string): {
    status: string;
    resolution: string | null;
    expected_quantity: string;
  } {
    const cycle = database.prepare(`
      SELECT status, resolution, expected_quantity FROM execution_cycles WHERE id = ?
    `).get(cycleId) as ReturnType<ExecutionPersistenceRepository["readCycle"]> | undefined;
    if (!cycle) throw new Error(`Execution cycle ${cycleId} does not exist.`);
    return cycle;
  }

  private assertDurableExecutionFills(
    database: EngineDatabase["connection"],
    progress: PersistExecutionProgress,
  ): void {
    const readLeg = database.prepare("SELECT * FROM execution_legs WHERE cycle_id = ? AND leg = ?");
    for (const leg of progress.legs) {
      const row = readLeg.get(progress.cycleId, leg.side) as Record<string, unknown> | undefined;
      if (!row || row.exchange !== leg.exchange || row.filled_amount !== leg.filledAmount ||
          row.filled_quote_amount !== leg.filledQuoteAmount || row.fee_asset !== leg.feeAsset ||
          row.fee_amount !== leg.feeAmount || row.fee_quote_value !== leg.feeQuoteValue ||
          (progress.status === "resolved" &&
            (row.status !== leg.status || row.residual_exposure !== leg.residualExposure))) {
        throw new Error(`Execution progress for ${progress.cycleId} does not match its durable fills.`);
      }
    }
    if (progress.status !== "resolved") return;
    const movements = database.prepare(`
      SELECT exchange, asset, type, amount FROM wallet_transactions WHERE execution_id = ? ORDER BY rowid
    `).all(progress.cycleId) as WalletMovement[];
    if (database.prepare("SELECT 1 FROM paper_recoveries WHERE cycle_id = ? LIMIT 1").get(progress.cycleId) ||
        (progress.resolution === "zero-fill" && movements.length > 0) ||
        progress.flags.walletChangesCommitted !== (movements.length > 0)) {
      throw new Error(`Execution ${progress.cycleId} has wallet or recovery records that contradict its resolution.`);
    }
    const context: Record<string, unknown> = JSON.parse(progress.contextJson);
    if (typeof context.baseAsset !== "string" || typeof context.quoteAsset !== "string" ||
        !context.baseAsset || !context.quoteAsset || context.baseAsset === context.quoteAsset) {
      throw new Error(`Invalid execution wallet assets for ${progress.cycleId}.`);
    }
    assertExecutionWalletMovement(progress.cycleId, progress.legs, context.baseAsset, context.quoteAsset, movements);
  }

  private assertResolutionReplay(
    database: EngineDatabase["connection"],
    cycleId: string,
    resolution: string | null,
    update: PersistExecutionProgress | PersistRecoveryResolution,
  ): void {
    const saved = database.prepare("SELECT context_json FROM execution_context WHERE cycle_id = ?")
      .get(cycleId) as { context_json: string } | undefined;
    if (update.status !== "resolved" || resolution !== update.resolution || !saved) {
      throw new Error(`Execution ${cycleId} already has a different durable resolution.`);
    }
    const incoming: Record<string, unknown> = JSON.parse(canonicalContextJson(update.contextJson));
    if ("paperTrade" in update && update.paperTrade &&
        canonicalContextJson(JSON.stringify(update.paperTrade)) !== JSON.stringify(incoming.trade)) {
      throw new Error(`Execution ${cycleId} already has a different durable paper trade.`);
    }
    incoming.reservationReleased = JSON.parse(saved.context_json).reservationReleased;
    if (canonicalContextJson(JSON.stringify(incoming)) !== saved.context_json) {
      throw new Error(`Execution ${cycleId} already has a different durable resolution context.`);
    }
  }

  private releaseResolvedReservation(
    database: EngineDatabase["connection"],
    cycleId: string,
    reservationId?: string,
  ): void {
    const cycle = this.readCycle(database, cycleId);
    if (cycle.status !== "resolved" || cycle.resolution === null) {
      throw new Error(`Capital reservation cannot be released before execution ${cycleId} is resolved.`);
    }
    const reservation = database.prepare(`
      SELECT id, status, released_at FROM capital_reservations WHERE execution_id = ?
    `).get(cycleId) as { id: string; status: string; released_at: number | null } | undefined;
    const context = database.prepare(`
      SELECT context_json, reservation_released FROM execution_context WHERE cycle_id = ?
    `).get(cycleId) as { context_json: string; reservation_released: number } | undefined;
    if (!context) throw new Error(`Persisted execution context is missing for ${cycleId}.`);
    const parsed: Record<string, unknown> = JSON.parse(context.context_json);
    const alreadyReleased = reservation?.status === "RELEASED";
    if (parsed.cycleId !== cycleId || parsed.status !== cycle.status || parsed.resolution !== cycle.resolution ||
        parsed.reservationId !== reservation?.id ||
        (reservationId !== undefined && reservation?.id !== reservationId) ||
        parsed.reservationReleased !== alreadyReleased ||
        context.reservation_released !== Number(alreadyReleased) ||
        (reservation && (reservation.released_at !== null) !== alreadyReleased)) {
      throw new Error(`Persisted reservation ownership or release state is inconsistent for ${cycleId}.`);
    }
    if (!reservation || alreadyReleased) return;

    const now = Date.now();
    const released = database.prepare(`
      UPDATE capital_reservations SET status = 'RELEASED', released_at = ?
      WHERE id = ? AND execution_id = ? AND status = 'ACTIVE'
    `).run(now, reservation.id, cycleId);
    if (released.changes !== 1) throw new Error(`Capital reservation ${reservation.id} could not be released.`);

    parsed.reservationReleased = true;
    const result = database.prepare(`
      UPDATE execution_context SET reservation_released = 1, context_json = ?, updated_at = ?
      WHERE cycle_id = ?
    `).run(canonicalContextJson(JSON.stringify(parsed)), now, cycleId);
    if (result.changes !== 1) throw new Error(`Capital release flag could not be recorded for ${cycleId}.`);
  }

  private loadAndValidateRuntimeState(): PersistedRuntimeState {
    const database = this.database.connection;
    const integrity = database.pragma("integrity_check") as Array<{ integrity_check: string }>;
    if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok") {
      throw new Error("Persisted SQLite integrity check failed during startup hydration.");
    }
    if ((database.pragma("foreign_key_check") as unknown[]).length > 0) {
      throw new Error("Persisted SQLite foreign-key check failed during startup hydration.");
    }

    const walletBalances = database.prepare(`
      SELECT exchange, asset, balance FROM wallet_balances ORDER BY exchange, asset
    `).all() as Array<{ exchange: string; asset: string; balance: string }>;
    const walletTransactions = database.prepare(`
      SELECT rowid AS sequence, id, batch_id AS batchId, batch_index AS batchIndex,
        batch_idempotency_key AS batchIdempotencyKey,
        idempotency_key AS idempotencyKey, execution_id AS executionId,
        recovery_id AS recoveryId, exchange, asset, type, amount,
        balance_after AS balanceAfter, timestamp
      FROM wallet_transactions ORDER BY rowid
    `).all() as Array<PersistedWalletTransaction & { sequence: number }>;
    const cycles = database.prepare(`
      SELECT id, symbol, expected_quantity, started_at, status, resolution, reason
      FROM execution_cycles ORDER BY rowid
    `).all() as Array<{
      id: string; symbol: string; expected_quantity: string; started_at: number;
      status: string; resolution: string | null; reason: string | null;
    }>;
    const legs = database.prepare(`
      SELECT cycle_id, leg, exchange, status, filled_amount, residual_exposure,
        filled_quote_amount, fee_asset, fee_amount, fee_quote_value, reason
      FROM execution_legs ORDER BY cycle_id, leg
    `).all() as Array<{
      cycle_id: string; leg: string; exchange: string; status: string;
      filled_amount: string; residual_exposure: string; filled_quote_amount: string;
      fee_asset: string | null; fee_amount: string; fee_quote_value: string;
      reason: string | null;
    }>;
    const contexts = database.prepare(`
      SELECT cycle_id, opportunity_key, context_json, risk_failure_recorded,
        realized_pnl_recorded, recovery_realized_pnl, wallet_changes_committed,
        reservation_released
      FROM execution_context
    `).all() as Array<{
      cycle_id: string; opportunity_key: string; context_json: string;
      risk_failure_recorded: number; realized_pnl_recorded: string;
      recovery_realized_pnl: string; wallet_changes_committed: number;
      reservation_released: number;
    }>;
    const reservations = database.prepare(`
      SELECT id, execution_id, buy_exchange, sell_exchange, amount, quote_asset,
        quantity_asset, quantity, status, released_at
      FROM capital_reservations
    `).all() as Array<{
      id: string; execution_id: string | null; buy_exchange: string;
      sell_exchange: string; amount: string; quote_asset: string;
      quantity_asset: string; quantity: string; status: string; released_at: number | null;
    }>;
    const recoveries = database.prepare(`
      SELECT recovery_id, idempotency_key, cycle_id, exchange, side, base_asset,
        quote_asset, quantity, price, quote_amount, fee_asset, fee_amount,
        fee_quote_value, residual_base_exposure, wallet_balances_before_json,
        wallet_balances_after_json, committed, reason, timestamp
      FROM paper_recoveries ORDER BY rowid
    `).all() as Array<Record<string, unknown>>;
    const paperTradeRows = database.prepare(`
      SELECT * FROM paper_trades ORDER BY rowid
    `).all() as Array<Record<string, unknown>>;
    const riskDailyStates = database.prepare(`
      SELECT date, daily_net_profit, daily_trade_count, consecutive_failed_trades,
        cooldown_until, updated_at
      FROM risk_daily_state ORDER BY date
    `).all() as Array<{
      date: string; daily_net_profit: string; daily_trade_count: number;
      consecutive_failed_trades: number; cooldown_until: number | null; updated_at: number;
    }>;
    const eventRows = database.prepare(`
      SELECT idempotency_key, execution_id, recovery_id, event_type, amount, timestamp
      FROM risk_accounting_events ORDER BY timestamp, id
    `).all() as Array<{
      idempotency_key: string; execution_id: string | null; recovery_id: string | null;
      event_type: string; amount: string | null; timestamp: number;
    }>;

    const executionById = new Map<string, PersistedExecutionState>();
    const legsByCycle = new Map<string, Map<string, PersistedExecutionLeg>>();
    for (const row of legs) {
      if (!["buy", "sell"].includes(row.leg) ||
          !["binance", "bybit", "okx"].includes(row.exchange) ||
          !["pending", "partial", "zero", "filled", "failed", "unknown"].includes(row.status)) {
        throw new Error(`Invalid persisted execution leg in cycle ${row.cycle_id}.`);
      }
      const leg: PersistedExecutionLeg = {
        side: row.leg as "buy" | "sell",
        exchange: row.exchange as ExchangeId,
        status: row.status as PersistedLegStatus,
        filledAmount: canonicalDecimal(row.filled_amount, "filled amount"),
        residualExposure: canonicalDecimal(row.residual_exposure, "residual exposure"),
        filledQuoteAmount: canonicalDecimal(row.filled_quote_amount, "filled quote amount"),
        feeAsset: row.fee_asset,
        feeAmount: canonicalDecimal(row.fee_amount, "fee amount"),
        feeQuoteValue: canonicalDecimal(row.fee_quote_value, "fee quote value"),
        reason: row.reason,
      };
      if (["filledAmount", "residualExposure", "filledQuoteAmount", "feeAmount", "feeQuoteValue"]
        .some((key) => new Decimal(leg[key as keyof PersistedExecutionLeg] as string).isNegative())) {
        throw new Error(`Negative persisted execution amount in cycle ${row.cycle_id}.`);
      }
      const cycleLegs = legsByCycle.get(row.cycle_id) ?? new Map<string, PersistedExecutionLeg>();
      if (cycleLegs.has(row.leg)) throw new Error(`Duplicate persisted leg in cycle ${row.cycle_id}.`);
      cycleLegs.set(row.leg, leg);
      legsByCycle.set(row.cycle_id, cycleLegs);
    }

    const contextByCycle = new Map(contexts.map((row) => [row.cycle_id, row]));
    const reservationsByCycle = new Map<string, CapitalReservationRecord>();
    for (const row of reservations) {
      if (!row.execution_id || !["binance", "bybit", "okx"].includes(row.buy_exchange) ||
          !["binance", "bybit", "okx"].includes(row.sell_exchange) ||
          !["ACTIVE", "RELEASED"].includes(row.status) ||
          (row.status === "ACTIVE"
            ? row.released_at !== null
            : !Number.isSafeInteger(row.released_at) || row.released_at! <= 0)) {
        throw new Error(`Invalid persisted capital reservation ${row.id}.`);
      }
      canonicalDecimal(row.amount, "reservation amount");
      canonicalDecimal(row.quantity, "reservation quantity");
      if (!new Decimal(row.amount).gt(0) || !new Decimal(row.quantity).gt(0) ||
          row.buy_exchange === row.sell_exchange) {
        throw new Error(`Invalid persisted capital reservation ${row.id}.`);
      }
      if (reservationsByCycle.has(row.execution_id)) {
        throw new Error(`Multiple persisted reservations belong to cycle ${row.execution_id}.`);
      }
      reservationsByCycle.set(row.execution_id, {
        id: row.id,
        executionId: row.execution_id,
        buyExchange: row.buy_exchange as ExchangeId,
        sellExchange: row.sell_exchange as ExchangeId,
        amount: row.amount,
        quoteAsset: row.quote_asset,
        quantityAsset: row.quantity_asset,
        quantity: row.quantity,
        status: row.status as CapitalReservationRecord["status"],
      });
    }

    const recoveriesByCycle = new Map<string, PaperRecoveryRecord[]>();
    const recoveryById = new Map<string, PaperRecoveryRecord>();
    const recoveryCycleById = new Map<string, string>();
    for (const row of recoveries) {
      if (typeof row.recovery_id !== "string" ||
          row.idempotency_key !== `paper-recovery:${row.recovery_id}` ||
          typeof row.cycle_id !== "string" ||
          !["binance", "bybit", "okx"].includes(String(row.exchange)) ||
          (row.side !== "buy" && row.side !== "sell") ||
          (row.committed !== 0 && row.committed !== 1) ||
          !Number.isSafeInteger(row.timestamp) || Number(row.timestamp) <= 0 ||
          typeof row.base_asset !== "string" || !row.base_asset.trim() ||
          typeof row.quote_asset !== "string" || !row.quote_asset.trim() ||
          typeof row.fee_asset !== "string" || !row.fee_asset.trim()) {
        throw new Error("Invalid persisted paper recovery identity.");
      }
      let before: Record<string, string>;
      let after: Record<string, string>;
      try {
        before = JSON.parse(String(row.wallet_balances_before_json)) as Record<string, string>;
        after = JSON.parse(String(row.wallet_balances_after_json)) as Record<string, string>;
      } catch {
        throw new Error(`Invalid persisted wallet snapshot for recovery ${String(row.recovery_id)}.`);
      }
      if (!isStringRecord(before) || !isStringRecord(after) ||
          Object.keys(before).length !== Object.keys(after).length) {
        throw new Error(`Inconsistent persisted wallet snapshot for recovery ${String(row.recovery_id)}.`);
      }
      for (const asset of Object.keys(before)) {
        canonicalDecimal(before[asset]!, "recovery wallet balance");
        canonicalDecimal(after[asset]!, "recovery wallet balance");
        if (new Decimal(before[asset]!).isNegative() || new Decimal(after[asset]!).isNegative()) {
          throw new Error(`Negative persisted wallet snapshot for recovery ${String(row.recovery_id)}.`);
        }
      }
      const record: PaperRecoveryRecord = {
        recoveryId: String(row.recovery_id),
        exchange: String(row.exchange),
        side: row.side,
        baseAsset: String(row.base_asset),
        quoteAsset: String(row.quote_asset),
        quantity: canonicalDecimal(String(row.quantity), "recovery quantity"),
        price: canonicalDecimal(String(row.price), "recovery price"),
        quoteAmount: canonicalDecimal(String(row.quote_amount), "recovery quote amount"),
        feeAsset: String(row.fee_asset),
        feeAmount: canonicalDecimal(String(row.fee_amount), "recovery fee amount"),
        feeQuoteValue: canonicalDecimal(String(row.fee_quote_value), "recovery fee quote value"),
        residualBaseExposure: canonicalDecimal(String(row.residual_base_exposure), "recovery residual exposure"),
        walletBalancesBefore: before,
        walletBalancesAfter: after,
        committed: row.committed === 1,
        reason: typeof row.reason === "string" ? row.reason : null,
        timestamp: Number(row.timestamp),
      };
      if (!record.quantity || !new Decimal(record.quantity).gt(0) ||
          !new Decimal(record.price).gt(0) || !new Decimal(record.quoteAmount).gt(0) ||
          new Decimal(record.feeAmount).isNegative() ||
          new Decimal(record.feeQuoteValue).isNegative() ||
          new Decimal(record.residualBaseExposure).isNegative() ||
          (!record.committed && (!record.reason ||
            JSON.stringify(before) !== JSON.stringify(after)))) {
        throw new Error(`Inconsistent persisted recovery ${record.recoveryId}.`);
      }
      if (recoveryById.has(record.recoveryId)) {
        throw new Error(`Duplicate persisted recovery ID ${record.recoveryId}.`);
      }
      recoveryById.set(record.recoveryId, record);
      recoveryCycleById.set(record.recoveryId, String(row.cycle_id));
      const list = recoveriesByCycle.get(String(row.cycle_id)) ?? [];
      list.push(record);
      recoveriesByCycle.set(String(row.cycle_id), list);
    }

    const tradeByCycle = new Map<string, PersistedPaperTrade>();
    for (const row of paperTradeRows) {
      if (typeof row.cycle_id !== "string" || row.idempotency_key !== `paper-trade:${row.cycle_id}` ||
          row.execution_ready !== 0) {
        throw new Error("Invalid persisted paper trade identity or safety state.");
      }
      const trade: PersistedPaperTrade = {
        id: String(row.id),
        symbol: String(row.symbol),
        baseAsset: String(row.base_asset),
        quoteAsset: String(row.quote_asset),
        buyExchange: String(row.buy_exchange) as ExchangeId,
        sellExchange: String(row.sell_exchange) as ExchangeId,
        quantity: String(row.quantity),
        buyPrice: String(row.buy_price),
        sellPrice: String(row.sell_price),
        buyCost: String(row.buy_cost),
        sellRevenue: String(row.sell_revenue),
        buyFee: String(row.buy_fee),
        sellFee: String(row.sell_fee),
        buyFeeAsset: String(row.buy_fee_asset),
        buyFeeAmount: String(row.buy_fee_amount),
        sellFeeAsset: String(row.sell_fee_asset),
        sellFeeAmount: String(row.sell_fee_amount),
        totalFees: String(row.total_fees),
        netProfit: String(row.net_profit),
        feeVerification: row.fee_verification as PersistedPaperTrade["feeVerification"],
        executedAt: Number(row.executed_at),
        executionReady: false,
      };
      this.validatePaperTrade(trade);
      if (!["binance", "bybit", "okx"].includes(trade.buyExchange) ||
          !["binance", "bybit", "okx"].includes(trade.sellExchange) ||
          trade.buyExchange === trade.sellExchange ||
          (trade.feeVerification !== "estimated" && trade.feeVerification !== "verified")) {
        throw new Error("Persisted paper trade contains invalid exchange or fee metadata.");
      }
      if (tradeByCycle.has(String(row.cycle_id))) {
        throw new Error(`Duplicate persisted paper trade for cycle ${String(row.cycle_id)}.`);
      }
      tradeByCycle.set(String(row.cycle_id), trade);
    }

    for (const row of cycles) {
      const cycleLegs = legsByCycle.get(row.id);
      const contextRow = contextByCycle.get(row.id);
      if (!cycleLegs || cycleLegs.size !== 2 ||
          !cycleLegs.has("buy") || !cycleLegs.has("sell") || !contextRow) {
        throw new Error(`Persisted execution ${row.id} is missing one or more required records.`);
      }
      if (!["active", "resolved", "unresolved"].includes(row.status) ||
          ![null, "paired-fill", "zero-fill", "recovered"].includes(row.resolution)) {
        throw new Error(`Invalid persisted execution status for ${row.id}.`);
      }
      const expectedQuantity = canonicalDecimal(row.expected_quantity, "expected quantity");
      if (!new Decimal(expectedQuantity).gt(0) ||
          (row.status === "resolved") !== (row.resolution !== null)) {
        throw new Error(`Inconsistent persisted execution resolution for ${row.id}.`);
      }
      let context: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(contextRow.context_json);
        if (!isRecord(parsed)) throw new Error();
        context = parsed;
      } catch {
        throw new Error(`Invalid persisted execution context for ${row.id}.`);
      }
      const restoreLeg = (leg: PersistedExecutionLeg): PersistedExecutionLeg => {
        // Earlier writers initialized untouched legs with a zero residual.
        if (row.status === "active" && leg.status === "pending" &&
            leg.filledAmount === "0" && leg.residualExposure === "0") {
          return { ...leg, residualExposure: expectedQuantity };
        }
        return leg;
      };
      const buyLeg = restoreLeg(cycleLegs.get("buy")!);
      const sellLeg = restoreLeg(cycleLegs.get("sell")!);
      const contextBuy = isRecord(context.buyLeg) ? context.buyLeg : null;
      const contextSell = isRecord(context.sellLeg) ? context.sellLeg : null;
      let reservation = reservationsByCycle.get(row.id) ?? null;
      const contextReservationId = context.reservationId;
      const contextRecoveries = context.recoveryTransactions;
      const contextStatus = context.status;
      if (context.cycleId !== row.id || context.symbol !== row.symbol ||
          context.expectedQuantity !== expectedQuantity ||
          context.opportunityKey !== contextRow.opportunity_key ||
          (context.buyExchange !== buyLeg.exchange) || (context.sellExchange !== sellLeg.exchange) ||
          contextStatus !== row.status ||
          (row.status === "resolved" && context.resolution !== row.resolution) ||
          !contextBuy || !contextSell ||
          contextBuy.status !== buyLeg.status || contextBuy.filledAmount !== buyLeg.filledAmount ||
          contextBuy.filledQuoteAmount !== buyLeg.filledQuoteAmount ||
          contextBuy.feeAsset !== buyLeg.feeAsset ||
          contextBuy.feeAmount !== buyLeg.feeAmount ||
          contextBuy.feeQuoteValue !== buyLeg.feeQuoteValue ||
          contextSell.status !== sellLeg.status || contextSell.filledAmount !== sellLeg.filledAmount ||
          contextSell.filledQuoteAmount !== sellLeg.filledQuoteAmount ||
          contextSell.feeAsset !== sellLeg.feeAsset ||
          contextSell.feeAmount !== sellLeg.feeAmount ||
          contextSell.feeQuoteValue !== sellLeg.feeQuoteValue ||
          !Array.isArray(contextRecoveries) ||
          contextRecoveries.length !== (recoveriesByCycle.get(row.id)?.length ?? 0) ||
          contextReservationId !== (reservation?.id ?? undefined) ||
          context.reservationReleased !== (contextRow.reservation_released === 1) ||
          context.riskFailureRecorded !== (contextRow.risk_failure_recorded === 1) ||
          context.walletChangesCommitted !== (contextRow.wallet_changes_committed === 1) ||
          context.realizedPnlRecorded !== contextRow.realized_pnl_recorded ||
          context.recoveryRealizedPnl !== contextRow.recovery_realized_pnl) {
        throw new Error(`Persisted execution context does not match records for cycle ${row.id}.`);
      }
      for (const sideLeg of [buyLeg, sellLeg]) {
        if (new Decimal(sideLeg.filledAmount).gt(expectedQuantity) ||
            new Decimal(sideLeg.residualExposure).gt(expectedQuantity) ||
            !new Decimal(sideLeg.residualExposure).eq(
              sideLeg.status === "unknown"
                ? expectedQuantity
                : Decimal.max(0, new Decimal(expectedQuantity).minus(sideLeg.filledAmount)),
            )) {
          throw new Error(`Persisted fill/residual relationship is invalid for cycle ${row.id}.`);
        }
      }
      if (reservation && (reservation.executionId !== row.id ||
          reservation.buyExchange !== buyLeg.exchange ||
          reservation.sellExchange !== sellLeg.exchange ||
          (reservation.status === "RELEASED" && row.status !== "resolved") ||
          ((reservation.status === "RELEASED") !== (contextRow.reservation_released === 1)))) {
        throw new Error(`Persisted reservation ownership/status mismatch for cycle ${row.id}.`);
      }
      if (reservation) {
        reservation = validateReservationAmounts(reservation, context);
      } else if (row.status !== "resolved") {
        throw new Error(`Unresolved cycle ${row.id} has no durable capital reservation.`);
      }
      if (!reservation && contextRow.reservation_released === 1) {
        throw new Error(`Cycle ${row.id} records a released reservation that does not exist.`);
      }
      const cycleRecoveries = recoveriesByCycle.get(row.id) ?? [];
      if (reservation?.status === "ACTIVE") {
        let recoveryTotal = paperCapitalCharge("0", "0");
        for (const recovery of cycleRecoveries) {
          if (recovery.committed) recoveryTotal = recoveryTotal.plus(paperCapitalCharge(recovery.quoteAmount, recovery.feeQuoteValue));
        }
        if ([buyLeg, sellLeg].some((leg) =>
          paperCapitalCharge(leg.filledQuoteAmount, leg.feeQuoteValue).gt(reservation.amount)) ||
          recoveryTotal.gt(reservation.amount)) {
          throw new Error(`Persisted exposure exceeds the held capital bound for cycle ${row.id}.`);
        }
      }
      if (context.feeModel !== undefined && context.feeModel !== RECEIVED_SPOT_FEE_MODEL && context.feeModel !== CONFIGURED_SPOT_FEE_MODEL) {
        throw new Error(`Unknown persisted paper fee model for cycle ${row.id}.`);
      }
      if (context.feeModel === CONFIGURED_SPOT_FEE_MODEL) {
        const fees = restoreExecutionFees(context.feeSnapshot, row.symbol, buyLeg.exchange, sellLeg.exchange);
        for (const [side, leg, feeInfo] of [["buy", buyLeg, fees.buy], ["sell", sellLeg, fees.sell]] as const) {
          if (new Decimal(leg.filledAmount).isZero()) continue;
          const fee = calculatePaperTakerFee({ exchange: leg.exchange, side, feeInfo, quantity: leg.filledAmount,
            notional: leg.filledQuoteAmount, averagePrice: new Decimal(leg.filledQuoteAmount).div(leg.filledAmount).toString(),
            baseAsset: String(context.baseAsset), quoteAsset: String(context.quoteAsset) });
          if (leg.feeAsset !== fee.asset || !new Decimal(leg.feeAmount).eq(fee.amount)) {
            throw new Error(`Persisted leg fee disagrees with fee configuration for cycle ${row.id}.`);
          }
        }
      } else if (context.feeSnapshot !== undefined) {
        throw new Error(`Unexpected persisted paper fee snapshot for cycle ${row.id}.`);
      }
      const imbalance = unmatchedPaperBase(buyLeg, sellLeg, String(context.baseAsset), context.feeModel);
      let outstandingRecoveryExposure = imbalance.abs();
      cycleRecoveries.forEach((recovery, index) => {
        const saved = contextRecoveries[index];
        if (!isRecord(saved) || saved.recoveryId !== recovery.recoveryId ||
            saved.committed !== recovery.committed ||
            saved.residualBaseExposure !== recovery.residualBaseExposure) {
          throw new Error(`Persisted recovery context mismatch for cycle ${row.id}.`);
        }
        const expectedSide = imbalance.gt(0) ? "sell" : "buy";
        const expectedExchange = imbalance.gt(0) ? buyLeg.exchange : sellLeg.exchange;
        if (imbalance.isZero() || recovery.side !== expectedSide ||
            recovery.exchange !== expectedExchange || recovery.baseAsset !== context.baseAsset ||
            recovery.quoteAsset !== context.quoteAsset) {
          throw new Error(`Persisted recovery identity does not match exposure in cycle ${row.id}.`);
        }
        const baseFee = recovery.feeAsset.toUpperCase() === recovery.baseAsset
          ? new Decimal(recovery.feeAmount)
          : new Decimal(0);
        const offset = recovery.side === "sell"
          ? new Decimal(recovery.quantity).plus(baseFee)
          : new Decimal(recovery.quantity).minus(baseFee);
        if (!offset.gt(0) || offset.gt(outstandingRecoveryExposure)) {
          throw new Error(`Persisted recovery exceeds outstanding exposure in cycle ${row.id}.`);
        }
        const expectedResidual = recovery.committed
          ? outstandingRecoveryExposure.minus(offset)
          : outstandingRecoveryExposure;
        if (!expectedResidual.eq(recovery.residualBaseExposure)) {
          throw new Error(`Persisted recovery residual does not reconcile in cycle ${row.id}.`);
        }
        if (recovery.committed) outstandingRecoveryExposure = expectedResidual;
      });
      if (row.status === "resolved") {
        if (row.resolution !== "recovered" && cycleRecoveries.length > 0) {
          throw new Error(`Persisted recovery records contradict the resolution for ${row.id}.`);
        }
        if (row.resolution === "paired-fill" &&
            (buyLeg.status !== "filled" || sellLeg.status !== "filled" ||
              !new Decimal(buyLeg.filledAmount).eq(expectedQuantity) ||
              !new Decimal(sellLeg.filledAmount).eq(expectedQuantity) ||
              !new Decimal(buyLeg.residualExposure).isZero() ||
              !new Decimal(sellLeg.residualExposure).isZero())) {
          throw new Error(`Resolved paired execution ${row.id} has incomplete fills.`);
        }
        if (row.resolution === "zero-fill" &&
            (buyLeg.status !== "zero" || sellLeg.status !== "zero" ||
              !new Decimal(buyLeg.filledAmount).isZero() ||
              !new Decimal(sellLeg.filledAmount).isZero() || context.walletChangesCommitted)) {
          throw new Error(`Resolved zero-fill execution ${row.id} has non-zero fills.`);
        }
        if (row.resolution === "recovered" &&
            (!cycleRecoveries.length ||
              [buyLeg, sellLeg].some(({ status }) => !["filled", "zero", "failed"].includes(status)) ||
              !cycleRecoveries[cycleRecoveries.length - 1]!.committed ||
              !new Decimal(cycleRecoveries[cycleRecoveries.length - 1]!.residualBaseExposure).isZero() ||
              !outstandingRecoveryExposure.isZero())) {
          throw new Error(`Resolved recovery ${row.id} lacks a committed zero-residual record.`);
        }
      }
      const trade = tradeByCycle.get(row.id) ?? null;
      if ((trade && (row.status !== "resolved" || row.resolution !== "paired-fill" ||
            trade.symbol !== row.symbol ||
            trade.buyExchange !== buyLeg.exchange ||
            trade.sellExchange !== sellLeg.exchange ||
            trade.baseAsset !== context.baseAsset ||
            trade.quoteAsset !== context.quoteAsset ||
            !new Decimal(trade.quantity).eq(expectedQuantity) ||
            trade.buyCost !== buyLeg.filledQuoteAmount ||
            trade.sellRevenue !== sellLeg.filledQuoteAmount ||
            trade.buyFee !== buyLeg.feeQuoteValue ||
            trade.sellFee !== sellLeg.feeQuoteValue))) {
        throw new Error(`Persisted paper trade does not match execution ${row.id}.`);
      }
      executionById.set(row.id, {
        cycleId: row.id,
        symbol: row.symbol,
        expectedQuantity,
        startedAt: row.started_at,
        status: row.status as PersistedExecutionState["status"],
        resolution: row.resolution as PersistedExecutionState["resolution"],
        reason: row.reason,
        legs: [buyLeg, sellLeg],
        context,
        opportunityKey: contextRow.opportunity_key,
        reservation,
        recoveries: cycleRecoveries,
        trade,
      });
    }
    if (executionById.size !== cycles.length || contextByCycle.size !== cycles.length ||
        legsByCycle.size !== cycles.length || reservationsByCycle.size !== reservations.length ||
        recoveries.some((row) => !executionById.has(String(row.cycle_id))) ||
        tradeByCycle.size !== paperTradeRows.length) {
      throw new Error("Persisted execution relationships contain orphaned records.");
    }

    const transactionsByBatch = new Map<string, Array<typeof walletTransactions[number]>>();
    const lastBalance = new Map<string, Decimal>();
    for (const transaction of walletTransactions) {
      if (!["binance", "bybit", "okx"].includes(transaction.exchange) ||
          (transaction.type !== "deposit" && transaction.type !== "withdrawal") ||
          !transaction.asset || transaction.asset !== transaction.asset.trim().toUpperCase() ||
          !Number.isSafeInteger(transaction.batchIndex) || transaction.batchIndex < 0 ||
          transaction.idempotencyKey !== `${transaction.batchId}:${transaction.batchIndex}` ||
          (transaction.batchIndex === 0
            ? transaction.batchIdempotencyKey !== transaction.batchId
            : transaction.batchIdempotencyKey !== null)) {
        throw new Error(`Invalid persisted wallet transaction ${transaction.id}.`);
      }
      const amount = new Decimal(canonicalDecimal(transaction.amount, "wallet transaction amount"));
      const after = new Decimal(canonicalDecimal(transaction.balanceAfter, "wallet transaction balance"));
      if (!amount.gt(0) || after.isNegative()) {
        throw new Error(`Invalid persisted wallet transaction amount ${transaction.id}.`);
      }
      const key = `${transaction.exchange}:${transaction.asset}`;
      const prior = lastBalance.get(key);
      if (prior) {
        const expected = transaction.type === "deposit" ? prior.plus(amount) : prior.minus(amount);
        if (expected.isNegative() || !expected.eq(after)) {
          throw new Error(`Persisted wallet ledger does not reconcile for ${key}.`);
        }
      } else {
        const start = transaction.type === "deposit" ? after.minus(amount) : after.plus(amount);
        if (start.isNegative()) throw new Error(`Persisted wallet ledger begins with a negative ${key} balance.`);
      }
      lastBalance.set(key, after);
      const batch = transactionsByBatch.get(transaction.batchId) ?? [];
      batch.push(transaction);
      transactionsByBatch.set(transaction.batchId, batch);
      if (transaction.executionId && !executionById.has(transaction.executionId)) {
        throw new Error(`Wallet transaction ${transaction.id} references an unknown execution.`);
      }
      if (!transaction.executionId) {
        throw new Error(`Wallet transaction ${transaction.id} has no execution owner.`);
      }
      if (transaction.recoveryId) {
        const recovery = recoveryById.get(transaction.recoveryId);
        if (!recovery || !recovery.committed || recovery.exchange !== transaction.exchange ||
            transaction.executionId !== recoveryCycleById.get(transaction.recoveryId)) {
          throw new Error(`Wallet transaction ${transaction.id} does not match its recovery.`);
        }
      }
    }
    for (const [batchId, batch] of transactionsByBatch) {
      if (batch.some((item, index) => item.batchIndex !== index) ||
          !batch[0] || batch[0].batchIdempotencyKey !== batchId) {
        throw new Error(`Persisted wallet batch ${batchId} is incomplete or unordered.`);
      }
    }
    const balanceMap = new Map<string, string>();
    for (const row of walletBalances) {
      if (!["binance", "bybit", "okx"].includes(row.exchange) ||
          !row.asset || row.asset !== row.asset.trim().toUpperCase()) {
        throw new Error("Invalid persisted wallet balance identity.");
      }
      const value = new Decimal(canonicalDecimal(row.balance, "wallet balance"));
      const key = `${row.exchange}:${row.asset}`;
      const ledgerBalance = lastBalance.get(key);
      if (value.isNegative() || !ledgerBalance || !value.eq(ledgerBalance)) {
        throw new Error(`Persisted wallet balance does not match its ledger for ${key}.`);
      }
      balanceMap.set(key, value.toString());
    }
    if (balanceMap.size !== lastBalance.size) {
      throw new Error("Persisted wallet ledger and balance snapshots have different keys.");
    }

    const movementsByCycle = new Map<string, WalletMovement[]>();
    const cyclesWithWalletTransactions = new Set<string>();
    for (const transaction of walletTransactions) {
      const executionId = transaction.executionId!;
      cyclesWithWalletTransactions.add(executionId);
      if (transaction.recoveryId !== null) continue;
      const movements = movementsByCycle.get(executionId) ?? [];
      movements.push(transaction);
      movementsByCycle.set(executionId, movements);
    }
    for (const execution of executionById.values()) {
      assertExecutionWalletMovement(
        execution.cycleId,
        execution.legs,
        String(execution.context.baseAsset),
        String(execution.context.quoteAsset),
        movementsByCycle.get(execution.cycleId) ?? [],
      );
      if (execution.context.walletChangesCommitted !== cyclesWithWalletTransactions.has(execution.cycleId)) {
        throw new Error(`Execution wallet-commit flag does not match ledger for ${execution.cycleId}.`);
      }
    }

    for (const recovery of recoveryById.values()) {
      const batch = transactionsByBatch.get(`recovery:${recovery.recoveryId}`) ?? [];
      if (recovery.committed !== (batch.length > 0) ||
          batch.some((transaction) => transaction.recoveryId !== recovery.recoveryId)) {
        throw new Error(`Persisted recovery wallet batch mismatch for ${recovery.recoveryId}.`);
      }
      if (recovery.committed) {
        const expected = recovery.side === "buy"
          ? [
              { asset: recovery.quoteAsset, type: "withdrawal", amount: recovery.quoteAmount },
              { asset: recovery.baseAsset, type: "deposit", amount: recovery.quantity },
            ]
          : [
              { asset: recovery.baseAsset, type: "withdrawal", amount: recovery.quantity },
              { asset: recovery.quoteAsset, type: "deposit", amount: recovery.quoteAmount },
            ];
        if (new Decimal(recovery.feeAmount).gt(0)) {
          expected.push({
            asset: recovery.feeAsset,
            type: "withdrawal",
            amount: recovery.feeAmount,
          });
        }
        if (batch.length !== expected.length ||
            batch.some((transaction, index) => {
              const operation = expected[index]!;
              return transaction.exchange !== recovery.exchange ||
                transaction.asset !== operation.asset.toUpperCase() ||
                transaction.type !== operation.type ||
                transaction.amount !== operation.amount;
            })) {
          throw new Error(`Recovery ledger does not match financial details for ${recovery.recoveryId}.`);
        }
      }
      const byAsset = new Map<string, typeof batch>();
      for (const transaction of batch) {
        if (transaction.exchange !== recovery.exchange) {
          throw new Error(`Recovery ${recovery.recoveryId} contains a cross-exchange wallet transaction.`);
        }
        const list = byAsset.get(transaction.asset) ?? [];
        list.push(transaction);
        byAsset.set(transaction.asset, list);
      }
      for (const asset of new Set([
        ...Object.keys(recovery.walletBalancesBefore),
        ...Object.keys(recovery.walletBalancesAfter),
        ...byAsset.keys(),
      ])) {
        const assetTransactions = byAsset.get(asset) ?? [];
        const before = new Decimal(recovery.walletBalancesBefore[asset] ?? "0");
        const after = new Decimal(recovery.walletBalancesAfter[asset] ?? "0");
        if (assetTransactions.length === 0) {
          if (!before.eq(after)) {
            throw new Error(`Recovery ${recovery.recoveryId} changed an unledgered wallet asset.`);
          }
          continue;
        }
        const first = assetTransactions[0]!;
        const firstBalance = new Decimal(first.balanceAfter);
        const inferredBefore = first.type === "deposit"
          ? firstBalance.minus(first.amount)
          : firstBalance.plus(first.amount);
        const last = assetTransactions[assetTransactions.length - 1]!;
        if (!inferredBefore.eq(before) || !new Decimal(last.balanceAfter).eq(after)) {
          throw new Error(`Persisted recovery snapshot mismatch for ${recovery.recoveryId}:${asset}.`);
        }
      }
    }

    const accountingEvents: PersistedRiskAccountingEvent[] = eventRows.map((row) => {
      if (!row.execution_id || !executionById.has(row.execution_id) ||
          !["trade_success", "execution_failure", "realized_pnl"].includes(row.event_type) ||
          !Number.isSafeInteger(row.timestamp)) {
        throw new Error("Invalid persisted risk accounting event.");
      }
      if (row.amount !== null) canonicalDecimal(row.amount, "risk accounting amount");
      const execution = executionById.get(row.execution_id)!;
      const keys = execution.context.accountedRiskEventKeys;
      if (!Array.isArray(keys) || !keys.includes(row.idempotency_key)) {
        throw new Error(`Risk accounting event ${row.idempotency_key} is not recorded in its execution context.`);
      }
      if (row.event_type === "trade_success" &&
          (!execution.trade || row.recovery_id !== null ||
            execution.context.riskSuccessRecorded !== true)) {
        throw new Error(`Trade accounting event does not match execution ${row.execution_id}.`);
      }
      if (row.event_type === "execution_failure" &&
          (row.amount !== null ||
            (execution.context.riskFailureRecorded !== true &&
              execution.context.riskSuccessRecorded !== true) ||
            row.recovery_id !== null)) {
        throw new Error(`Failure accounting event does not match execution ${row.execution_id}.`);
      }
      if (row.recovery_id &&
          (!recoveryById.get(row.recovery_id)?.committed ||
            recoveryCycleById.get(row.recovery_id) !== row.execution_id)) {
        throw new Error(`Risk accounting event references an uncommitted recovery ${row.recovery_id}.`);
      }
      return {
        idempotencyKey: row.idempotency_key,
        executionId: row.execution_id,
        recoveryId: row.recovery_id,
        eventType: row.event_type as PersistedRiskAccountingEvent["eventType"],
        amount: row.amount,
        timestamp: row.timestamp,
      };
    });
    const stateByDate = new Map<string, PersistedRiskDailyState>();
    for (const state of riskDailyStates) {
      canonicalDecimal(state.daily_net_profit, "daily net P&L");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(state.date) ||
          !Number.isInteger(state.daily_trade_count) || state.daily_trade_count < 0 ||
          !Number.isInteger(state.consecutive_failed_trades) || state.consecutive_failed_trades < 0 ||
          !Number.isSafeInteger(state.updated_at) ||
          (state.cooldown_until !== null && !Number.isSafeInteger(state.cooldown_until))) {
        throw new Error(`Invalid persisted risk state for ${state.date}.`);
      }
      const dailyEvents = accountingEvents.filter(({ timestamp }) =>
        new Date(timestamp).toISOString().slice(0, 10) === state.date);
      const dailyProfit = dailyEvents.reduce((sum, event) =>
        event.eventType === "trade_success" || event.eventType === "realized_pnl"
          ? sum.plus(event.amount ?? "0")
          : sum, new Decimal(0));
      const dailyTrades = dailyEvents.filter(({ eventType }) => eventType === "trade_success").length;
      if (!dailyProfit.eq(state.daily_net_profit) || dailyTrades !== state.daily_trade_count) {
        throw new Error(`Persisted risk daily totals do not reconcile for ${state.date}.`);
      }
      if (state.consecutive_failed_trades >
          dailyEvents.filter(({ eventType }) => eventType === "execution_failure").length) {
        throw new Error(`Persisted failure count does not reconcile for ${state.date}.`);
      }
      stateByDate.set(state.date, {
        date: state.date,
        dailyNetProfit: state.daily_net_profit,
        dailyTradeCount: state.daily_trade_count,
        consecutiveFailedTrades: state.consecutive_failed_trades,
        cooldownUntil: state.cooldown_until,
        updatedAt: state.updated_at,
      });
    }
    const eventKeysByCycle = new Map<string, Set<string>>();
    for (const event of accountingEvents) {
      const keys = eventKeysByCycle.get(event.executionId) ?? new Set<string>();
      keys.add(event.idempotencyKey);
      eventKeysByCycle.set(event.executionId, keys);
      const eventDate = new Date(event.timestamp).toISOString().slice(0, 10);
      if (!stateByDate.has(eventDate)) {
        throw new Error(`Persisted accounting events have no daily risk snapshot for ${eventDate}.`);
      }
    }
    for (const execution of executionById.values()) {
      const recordedKeys = execution.context.accountedRiskEventKeys;
      const actualKeys = eventKeysByCycle.get(execution.cycleId) ?? new Set<string>();
      if (!Array.isArray(recordedKeys) || recordedKeys.length !== actualKeys.size ||
          recordedKeys.some((key) => typeof key !== "string" || !actualKeys.has(key))) {
        throw new Error(`Persisted risk accounting keys do not reconcile for ${execution.cycleId}.`);
      }
      const executionEvents = accountingEvents.filter(({ executionId }) =>
        executionId === execution.cycleId);
      const tradeSuccesses = executionEvents.filter(({ eventType }) =>
        eventType === "trade_success");
      if ((execution.context.riskSuccessRecorded === true) !== (tradeSuccesses.length === 1) ||
          tradeSuccesses.some(() => !execution.trade)) {
        throw new Error(`Persisted risk success flag does not reconcile for ${execution.cycleId}.`);
      }
      const accountedPnl = executionEvents.reduce((sum, event) =>
        event.eventType === "realized_pnl" || event.eventType === "trade_success"
          ? sum.plus(event.amount ?? "0")
          : sum, new Decimal(0));
      if (!accountedPnl.eq(String(execution.context.realizedPnlRecorded))) {
        throw new Error(`Persisted execution P&L does not reconcile for ${execution.cycleId}.`);
      }
    }

    return {
      walletBalances: walletBalances.map((row) => ({
        exchange: row.exchange as ExchangeId,
        asset: row.asset,
        balance: row.balance,
      })),
      walletTransactions: walletTransactions.map(({ sequence: _sequence, ...row }) => row),
      executions: [...executionById.values()],
      riskDailyStates: riskDailyStates.map((row) => ({
        date: row.date,
        dailyNetProfit: row.daily_net_profit,
        dailyTradeCount: row.daily_trade_count,
        consecutiveFailedTrades: row.consecutive_failed_trades,
        cooldownUntil: row.cooldown_until,
        updatedAt: row.updated_at,
      })),
      accountingEvents,
    };
  }

  private assertIdempotentReplay(
    database: EngineDatabase["connection"],
    update: PersistExecutionLeg,
    batch: WalletBatchPlan,
  ): readonly string[] {
    const rows = database.prepare(`
      SELECT id, exchange, asset, type, amount, balance_after, timestamp
      FROM wallet_transactions WHERE batch_id = ? ORDER BY batch_index
    `).all(update.idempotencyKey) as (WalletTransactionRow & { id: string })[];
    if (rows.length !== batch.transactions.length ||
        rows.some((row, index) => !sameTransaction(row, batch.transactions[index]!))) {
      throw new Error("Wallet batch idempotency key was reused for different transactions.");
    }
    const leg = database.prepare(`
      SELECT exchange, status, filled_amount, residual_exposure, filled_quote_amount,
        fee_asset, fee_amount, fee_quote_value, reason
      FROM execution_legs WHERE cycle_id = ? AND leg = ?
    `).get(update.cycleId, update.leg.side) as Record<string, unknown> | undefined;
    if (!leg || leg.exchange !== update.leg.exchange || leg.status !== update.leg.status ||
        leg.filled_amount !== update.leg.filledAmount ||
        leg.residual_exposure !== update.leg.residualExposure ||
        leg.filled_quote_amount !== update.leg.filledQuoteAmount ||
        leg.fee_asset !== update.leg.feeAsset || leg.fee_amount !== update.leg.feeAmount ||
        leg.fee_quote_value !== update.leg.feeQuoteValue || leg.reason !== update.leg.reason) {
      throw new Error("Wallet batch idempotency key was reused for a different fill state.");
    }
    return rows.map(({ id }) => id);
  }

  private validateRecoveryRecord(
    record: PaperRecoveryRecord,
    walletBatch: WalletBatchPlan | null,
  ): void {
    if (!record.recoveryId.trim() || record.exchange === "" ||
        !Number.isSafeInteger(record.timestamp) || record.timestamp <= 0 ||
        record.committed !== (walletBatch !== null) ||
        (!record.committed && (!record.reason ||
          canonicalContextJson(JSON.stringify(record.walletBalancesBefore)) !==
          canonicalContextJson(JSON.stringify(record.walletBalancesAfter))))) {
      throw new Error("Persisted recovery record is inconsistent with its wallet batch.");
    }
    for (const [label, value] of [
      ["recovery quantity", record.quantity],
      ["recovery price", record.price],
      ["recovery quote amount", record.quoteAmount],
      ["recovery fee amount", record.feeAmount],
      ["recovery fee quote value", record.feeQuoteValue],
      ["recovery residual exposure", record.residualBaseExposure],
    ] as const) {
      canonicalDecimal(value, label);
    }
    for (const balances of [record.walletBalancesBefore, record.walletBalancesAfter]) {
      for (const amount of Object.values(balances)) canonicalDecimal(amount, "recovery wallet balance");
    }
    if (walletBatch) {
      this.validateWalletBatch(record.exchange, walletBatch);
      for (const change of walletBatch.balanceChanges) {
        const asset = change.asset.toUpperCase();
        if (!new Decimal(record.walletBalancesBefore[asset] ?? "0").eq(change.balanceBefore) ||
            !new Decimal(record.walletBalancesAfter[asset] ?? "0").eq(change.balanceAfter)) {
          throw new Error("Recovery wallet snapshot does not match the committed wallet batch.");
        }
      }
    }
  }

  private assertSameRecovery(
    existing: Record<string, unknown>,
    update: PersistRecoveryBatch,
  ): void {
    const record = update.record;
    const matches =
      existing.idempotency_key === `paper-recovery:${record.recoveryId}` &&
      existing.cycle_id === update.cycleId &&
      existing.exchange === record.exchange &&
      existing.side === record.side &&
      existing.base_asset === record.baseAsset &&
      existing.quote_asset === record.quoteAsset &&
      existing.quantity === record.quantity &&
      existing.price === record.price &&
      existing.quote_amount === record.quoteAmount &&
      existing.fee_asset === record.feeAsset &&
      existing.fee_amount === record.feeAmount &&
      existing.fee_quote_value === record.feeQuoteValue &&
      existing.residual_base_exposure === record.residualBaseExposure &&
      existing.wallet_balances_before_json === canonicalContextJson(
        JSON.stringify(record.walletBalancesBefore),
      ) &&
      existing.wallet_balances_after_json === canonicalContextJson(
        JSON.stringify(record.walletBalancesAfter),
      ) &&
      existing.committed === (record.committed ? 1 : 0) &&
      existing.reason === record.reason &&
      existing.timestamp === record.timestamp;
    if (!matches) {
      throw new Error("Recovery ID was reused for different durable recovery details.");
    }
  }

  private assertRecoveryBatchReplay(
    database: EngineDatabase["connection"],
    update: PersistRecoveryBatch,
  ): readonly string[] {
    const key = `recovery:${update.record.recoveryId}`;
    const rows = database.prepare(`
      SELECT id, exchange, asset, type, amount, balance_after, timestamp
      FROM wallet_transactions WHERE batch_id = ? ORDER BY batch_index
    `).all(key) as (WalletTransactionRow & { id: string })[];
    if (rows.length !== update.walletBatch!.transactions.length ||
        rows.some((row, index) => !sameTransaction(row, update.walletBatch!.transactions[index]!))) {
      throw new Error("Recovery ID was reused for a different wallet batch.");
    }
    return rows.map(({ id }) => id);
  }

  private persistWalletBatch(
    database: EngineDatabase["connection"],
    cycleId: string,
    batchKey: string,
    recoveryId: string | null,
    batch: WalletBatchPlan,
  ): readonly string[] {
    const baseline = this.hasWalletBaseline(database) ? readInitialWalletBaseline(database) : undefined;
    for (const change of batch.balanceChanges) {
      const currentBalance = database.prepare(`
        SELECT balance FROM wallet_balances WHERE exchange = ? AND asset = ?
      `).get(change.exchange, change.asset) as { balance: string } | undefined;
      const expected = currentBalance?.balance ?? (baseline?.established
        ? baseline.entries.find(({ exchange, asset }) => exchange === change.exchange && asset === change.asset)?.balance ?? "0"
        : undefined);
      if (expected !== undefined && expected !== change.balanceBefore) {
        throw new Error(
          `Persisted ${change.asset} balance on ${change.exchange} does not match the wallet.`,
        );
      }
      database.prepare(`
        INSERT INTO wallet_balances (exchange, asset, balance, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(exchange, asset) DO UPDATE SET
          balance = excluded.balance,
          updated_at = excluded.updated_at
      `).run(change.exchange, change.asset, change.balanceAfter, Date.now());
    }

    const insertTransaction = database.prepare(`
      INSERT INTO wallet_transactions (
        id, batch_id, batch_index, batch_idempotency_key, idempotency_key,
        execution_id, recovery_id, exchange, asset, type, amount, balance_after, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    return batch.transactions.map((transaction, index) => {
      const id = randomUUID();
      insertTransaction.run(
        id,
        batchKey,
        index,
        index === 0 ? batchKey : null,
        `${batchKey}:${index}`,
        cycleId,
        recoveryId,
        transaction.exchange,
        transaction.asset,
        transaction.type,
        canonicalDecimal(transaction.amount, "wallet transaction amount"),
        canonicalDecimal(transaction.balanceAfter, "wallet transaction balance"),
        transaction.timestamp,
      );
      return id;
    });
  }

  private hasWalletBaseline(database: EngineDatabase["connection"]): boolean {
    return database.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'wallet_initial_baseline'").get() !== undefined &&
      database.prepare("SELECT 1 FROM wallet_initial_baseline WHERE singleton_id = 1").get() !== undefined;
  }

  private persistPaperTrade(
    database: EngineDatabase["connection"],
    cycleId: string,
    trade: PersistedPaperTrade,
  ): void {
    const idempotencyKey = `paper-trade:${cycleId}`;
    const existing = database.prepare(`
      SELECT * FROM paper_trades WHERE cycle_id = ?
    `).get(cycleId) as Record<string, unknown> | undefined;
    if (existing) {
      const matches =
        existing.id === trade.id &&
        existing.idempotency_key === idempotencyKey &&
        existing.symbol === trade.symbol &&
        existing.base_asset === trade.baseAsset &&
        existing.quote_asset === trade.quoteAsset &&
        existing.buy_exchange === trade.buyExchange &&
        existing.sell_exchange === trade.sellExchange &&
        existing.quantity === trade.quantity &&
        existing.buy_price === trade.buyPrice &&
        existing.sell_price === trade.sellPrice &&
        existing.buy_cost === trade.buyCost &&
        existing.sell_revenue === trade.sellRevenue &&
        existing.buy_fee === trade.buyFee &&
        existing.sell_fee === trade.sellFee &&
        existing.buy_fee_asset === trade.buyFeeAsset &&
        existing.buy_fee_amount === trade.buyFeeAmount &&
        existing.sell_fee_asset === trade.sellFeeAsset &&
        existing.sell_fee_amount === trade.sellFeeAmount &&
        existing.total_fees === trade.totalFees &&
        existing.net_profit === trade.netProfit &&
        existing.fee_verification === trade.feeVerification &&
        existing.executed_at === trade.executedAt &&
        existing.execution_ready === 0;
      if (!matches) throw new Error("Execution cycle already has a different durable paper trade.");
      return;
    }

    const decimals = [
      trade.quantity, trade.buyPrice, trade.sellPrice, trade.buyCost,
      trade.sellRevenue, trade.buyFee, trade.sellFee, trade.buyFeeAmount,
      trade.sellFeeAmount, trade.totalFees, trade.netProfit,
    ];
    for (const value of decimals) canonicalDecimal(value, "paper trade amount");
    if (trade.executionReady !== false) throw new Error("Live-ready paper trades cannot be persisted.");
    database.prepare(`
      INSERT INTO paper_trades (
        id, idempotency_key, cycle_id, symbol, base_asset, quote_asset,
        buy_exchange, sell_exchange, quantity, buy_price, sell_price, buy_cost,
        sell_revenue, buy_fee, sell_fee, buy_fee_asset, buy_fee_amount,
        sell_fee_asset, sell_fee_amount, total_fees, net_profit,
        fee_verification, executed_at, execution_ready
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      trade.id,
      idempotencyKey,
      cycleId,
      trade.symbol,
      trade.baseAsset,
      trade.quoteAsset,
      trade.buyExchange,
      trade.sellExchange,
      trade.quantity,
      trade.buyPrice,
      trade.sellPrice,
      trade.buyCost,
      trade.sellRevenue,
      trade.buyFee,
      trade.sellFee,
      trade.buyFeeAsset,
      trade.buyFeeAmount,
      trade.sellFeeAsset,
      trade.sellFeeAmount,
      trade.totalFees,
      trade.netProfit,
      trade.feeVerification,
      trade.executedAt,
    );
  }

  private validatePaperTrade(trade: PersistedPaperTrade): void {
    if (!trade.id || !trade.symbol || !Number.isSafeInteger(trade.executedAt)) {
      throw new Error("Invalid durable paper trade identity.");
    }
    for (const value of [
      trade.quantity, trade.buyPrice, trade.sellPrice, trade.buyCost,
      trade.sellRevenue, trade.buyFee, trade.sellFee, trade.buyFeeAmount,
      trade.sellFeeAmount, trade.totalFees, trade.netProfit,
    ]) canonicalDecimal(value, "paper trade amount");
    if (trade.executionReady !== false ||
        !new Decimal(trade.quantity).gt(0) ||
        !new Decimal(trade.buyPrice).gt(0) ||
        !new Decimal(trade.sellPrice).gt(0) ||
        !new Decimal(trade.buyCost).gt(0) ||
        !new Decimal(trade.sellRevenue).gt(0) ||
        !new Decimal(trade.buyFee).gte(0) ||
        !new Decimal(trade.sellFee).gte(0) ||
        !new Decimal(trade.buyFeeAmount).gte(0) ||
        !new Decimal(trade.sellFeeAmount).gte(0) ||
        !new Decimal(trade.totalFees).eq(new Decimal(trade.buyFee).plus(trade.sellFee)) ||
        !new Decimal(trade.netProfit).eq(
          new Decimal(trade.sellRevenue)
            .minus(trade.buyCost)
            .minus(trade.buyFee)
            .minus(trade.sellFee),
        ) ||
        !new Decimal(trade.netProfit).gt(0)) {
      throw new Error("Persisted paper trade financial relationships are invalid.");
    }
  }

  private persistRiskAccounting(
    database: EngineDatabase["connection"],
    cycleId: string,
    state: PersistedRiskDailyState | undefined,
    events: readonly PersistedRiskAccountingEvent[],
  ): void {
    for (const event of events) {
      if (event.executionId !== cycleId || !event.idempotencyKey.trim()) {
        throw new Error("Risk accounting event does not match its execution cycle.");
      }
      if (event.amount !== null) canonicalDecimal(event.amount, "risk accounting amount");
      const existing = database.prepare(`
        SELECT execution_id, recovery_id, event_type, amount, timestamp
        FROM risk_accounting_events WHERE idempotency_key = ?
      `).get(event.idempotencyKey) as {
        execution_id: string | null;
        recovery_id: string | null;
        event_type: string;
        amount: string | null;
        timestamp: number;
      } | undefined;
      if (existing) {
        if (existing.execution_id !== cycleId ||
            existing.recovery_id !== event.recoveryId ||
            existing.event_type !== event.eventType ||
            existing.amount !== event.amount ||
            existing.timestamp !== event.timestamp) {
          throw new Error("Risk accounting idempotency key was reused for different values.");
        }
        continue;
      }
      database.prepare(`
        INSERT INTO risk_accounting_events (
          id, idempotency_key, execution_id, recovery_id, event_type, amount, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        event.idempotencyKey,
        cycleId,
        event.recoveryId,
        event.eventType,
        event.amount,
        event.timestamp,
      );
    }

    if (!state) return;
    canonicalDecimal(state.dailyNetProfit, "daily net P&L");
    if (!Number.isInteger(state.dailyTradeCount) || state.dailyTradeCount < 0 ||
        !Number.isInteger(state.consecutiveFailedTrades) || state.consecutiveFailedTrades < 0 ||
        !Number.isSafeInteger(state.updatedAt) ||
        (state.cooldownUntil !== null && !Number.isSafeInteger(state.cooldownUntil))) {
      throw new Error("Invalid persisted daily risk state.");
    }
    database.prepare(`
      INSERT INTO risk_daily_state (
        date, daily_net_profit, daily_trade_count, consecutive_failed_trades,
        cooldown_until, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(date) DO UPDATE SET
        daily_net_profit = excluded.daily_net_profit,
        daily_trade_count = excluded.daily_trade_count,
        consecutive_failed_trades = excluded.consecutive_failed_trades,
        cooldown_until = excluded.cooldown_until,
        updated_at = excluded.updated_at
    `).run(
      state.date,
      state.dailyNetProfit,
      state.dailyTradeCount,
      state.consecutiveFailedTrades,
      state.cooldownUntil,
      state.updatedAt,
    );
  }

  private updateExecutionContext(
    database: EngineDatabase["connection"],
    cycleId: string,
    contextJson: string,
    flags: ExecutionPersistenceFlags,
  ): void {
    const row = database.prepare("SELECT context_json FROM execution_context WHERE cycle_id = ?").get(cycleId) as
      { context_json: string } | undefined;
    if (!row) throw new Error("Execution context was not created before persistence.");
    const current: Record<string, unknown> = JSON.parse(row.context_json);
    const next: Record<string, unknown> = JSON.parse(contextJson);
    const currentResult = reservationResult(current);
    const nextResult = reservationResult(next);
    if (["reservationId", "expectedQuantity", "baseAsset", "quoteAsset"].some((key) => current[key] !== next[key]) ||
        ["buyCost", "buyFee", "buyFeeAsset", "sellRevenue", "sellFee", "sellFeeAmount", "sellFeeAsset"]
          .some((key) => currentResult[key] !== nextResult[key])) {
      throw new Error(`The capital reservation basis cannot change for execution ${cycleId}.`);
    }
    const result = database.prepare(`
      UPDATE execution_context
      SET context_json = ?, risk_failure_recorded = ?, realized_pnl_recorded = ?,
        recovery_realized_pnl = ?, wallet_changes_committed = ?,
        reservation_released = ?, updated_at = ?
      WHERE cycle_id = ?
    `).run(
      contextJson,
      flags.riskFailureRecorded ? 1 : 0,
      canonicalDecimal(flags.realizedPnlRecorded, "realized P&L"),
      canonicalDecimal(flags.recoveryRealizedPnl, "recovery realized P&L"),
      flags.walletChangesCommitted ? 1 : 0,
      flags.reservationReleased ? 1 : 0,
      Date.now(),
      cycleId,
    );
    if (result.changes !== 1) throw new Error("Execution context was not created before persistence.");
  }

  private transaction<T>(work: (database: EngineDatabase["connection"]) => T): T {
    this.assertUsable();
    try {
      if (this.database.connection.inTransaction) {
        throw new Error("Financial writes require a top-level SQLite transaction.");
      }
      return this.database.transaction(work);
    } catch (error) {
      this.blockWritesAfterFailure(error);
      throw error;
    }
  }

  private assertUsable(): void {
    const blocked = this.getWriteBlockReason();
    if (blocked) throw new Error(blocked);
  }

  private validateWalletBatch(exchange: string, batch: WalletBatchPlan): void {
    if (batch.transactions.length === 0 || batch.balanceChanges.length === 0) {
      throw new Error("Persisted wallet batch must contain transactions and balance changes.");
    }
    const balances = new Map<string, { before: Decimal; current: Decimal; after: Decimal }>();
    for (const change of batch.balanceChanges) {
      if (change.exchange !== exchange) {
        throw new Error("Wallet batch exchange does not match its execution leg.");
      }
      const before = new Decimal(canonicalDecimal(change.balanceBefore, "wallet balance before"));
      const after = new Decimal(canonicalDecimal(change.balanceAfter, "wallet balance after"));
      if (before.isNegative() || after.isNegative()) {
        throw new Error("Persisted wallet balances cannot be negative.");
      }
      const key = `${change.exchange}:${change.asset}`;
      if (balances.has(key)) throw new Error("Wallet batch contains duplicate balance changes.");
      balances.set(key, { before, current: before, after });
    }

    for (const transaction of batch.transactions) {
      if (transaction.exchange !== exchange ||
          (transaction.type !== "deposit" && transaction.type !== "withdrawal")) {
        throw new Error("Wallet transaction identity does not match its execution leg.");
      }
      const amount = new Decimal(canonicalDecimal(transaction.amount, "wallet transaction amount"));
      const balanceAfter = new Decimal(canonicalDecimal(
        transaction.balanceAfter,
        "wallet transaction balance",
      ));
      if (!amount.gt(0) || balanceAfter.isNegative()) {
        throw new Error("Wallet transaction amounts must be positive with non-negative balances.");
      }
      const balance = balances.get(`${transaction.exchange}:${transaction.asset}`);
      if (!balance) throw new Error("Wallet transaction has no corresponding balance change.");
      balance.current = transaction.type === "deposit"
        ? balance.current.plus(amount)
        : balance.current.minus(amount);
      if (balance.current.isNegative() || !balance.current.eq(balanceAfter)) {
        throw new Error("Wallet transaction balance does not match its exact Decimal movement.");
      }
    }

    for (const balance of balances.values()) {
      if (!balance.current.eq(balance.after)) {
        throw new Error("Wallet batch final balance does not match its transactions.");
      }
    }
  }

  private validateResolution(progress: PersistExecutionProgress): void {
    if (progress.status !== "resolved") return;
    if (!new Decimal(progress.expectedQuantity).gt(0) ||
        new Set(progress.legs.map(({ side }) => side)).size !== 2) {
      throw new Error("Execution resolution requires both durable legs.");
    }
    if (progress.resolution === "paired-fill") {
      if (progress.legs.some((leg) =>
        leg.status !== "filled" ||
        !new Decimal(leg.filledAmount).eq(progress.expectedQuantity) ||
        !new Decimal(leg.residualExposure).isZero()
      )) {
        throw new Error("Paired execution cannot resolve before both exact fills are persisted.");
      }
      return;
    }
    if (progress.resolution === "zero-fill") {
      if (progress.legs.some((leg) =>
        leg.status !== "zero" ||
        !new Decimal(leg.filledAmount).isZero() ||
        !new Decimal(leg.residualExposure).eq(progress.expectedQuantity)
      )) {
        throw new Error("Zero-fill execution cannot resolve before both zero fills are persisted.");
      }
      return;
    }
    throw new Error("Unsupported resolved execution state.");
  }
}
