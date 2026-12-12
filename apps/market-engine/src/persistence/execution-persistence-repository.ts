import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import type { CapitalReservationRecord } from "../portfolio/capital-allocation-manager.js";
import type {
  WalletBatchPlan,
  WalletTransaction,
} from "../portfolio/virtual-wallet.js";
import type { ExchangeId } from "../market/market-discovery.js";
import type { EngineDatabase } from "./database.js";

export type PersistedLegStatus =
  | "pending"
  | "partial"
  | "zero"
  | "filled"
  | "failed"
  | "unknown";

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
}

interface WalletTransactionRow {
  readonly exchange: string;
  readonly asset: string;
  readonly type: string;
  readonly amount: string;
  readonly balance_after: string;
  readonly timestamp: number;
}

function canonicalDecimal(value: string, label: string): string {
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
  private transactionFailed = false;
  private transactionFailure: unknown;

  constructor(private readonly database: EngineDatabase) {}

  initializeSession(): void {
    this.assertUsable();
    if (this.sessionInitialized) return;
    const hasPersistedState = this.database.connection.prepare(`
      SELECT
        EXISTS(SELECT 1 FROM execution_cycles) OR
        EXISTS(SELECT 1 FROM wallet_balances) OR
        EXISTS(SELECT 1 FROM wallet_transactions) OR
        EXISTS(SELECT 1 FROM capital_reservations)
      AS present
    `).get() as { present: number };
    if (hasPersistedState.present) {
      throw new Error(
        "Persisted execution state exists; startup hydration and recovery are not implemented.",
      );
    }
    this.sessionInitialized = true;
  }

  createExecution(execution: CreatePersistedExecution): void {
    canonicalDecimal(execution.expectedQuantity, "expected quantity");
    const contextJson = canonicalContextJson(execution.contextJson);
    if (execution.reservation &&
        (execution.reservation.executionId !== execution.cycleId ||
         execution.reservation.status !== "ACTIVE")) {
      throw new Error("Initial capital reservation does not match the execution cycle.");
    }

    this.transaction((database) => {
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
        residualExposure: "0",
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
        residualExposure: "0",
        filledQuoteAmount: "0",
        feeAsset: null,
        feeAmount: "0",
        feeQuoteValue: "0",
        reason: null,
      });
      if (execution.reservation) {
        canonicalDecimal(execution.reservation.amount, "reservation amount");
        canonicalDecimal(execution.reservation.quantity, "reservation quantity");
        database.prepare(`
          INSERT INTO capital_reservations (
            id, execution_id, buy_exchange, sell_exchange, amount,
            quote_asset, quantity_asset, quantity, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
        `).run(
          execution.reservation.id,
          execution.cycleId,
          execution.reservation.buyExchange,
          execution.reservation.sellExchange,
          execution.reservation.amount,
          execution.reservation.quoteAsset,
          execution.reservation.quantityAsset,
          execution.reservation.quantity,
          execution.startedAt,
        );
      }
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

  persistLegUpdate(update: PersistExecutionLeg): void {
    validateLeg(update.leg);
    const contextJson = canonicalContextJson(update.contextJson);
    const batch = update.walletBatch;
    if (batch) this.validateWalletBatch(update.leg, batch);

    this.transaction((database) => {
      const current = database.prepare(
        "SELECT filled_amount FROM execution_legs WHERE cycle_id = ? AND leg = ?",
      ).get(update.cycleId, update.leg.side) as { filled_amount: string } | undefined;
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
          this.assertIdempotentReplay(database, update, batch);
          return;
        }

        for (const change of batch.balanceChanges) {
          const currentBalance = database.prepare(`
            SELECT balance FROM wallet_balances WHERE exchange = ? AND asset = ?
          `).get(change.exchange, change.asset) as { balance: string } | undefined;
          if (currentBalance && currentBalance.balance !== change.balanceBefore) {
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
            execution_id, exchange, asset, type, amount, balance_after, timestamp
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const batchId = update.idempotencyKey;
        batch.transactions.forEach((transaction, index) => {
          insertTransaction.run(
            randomUUID(),
            batchId,
            index,
            index === 0 ? update.idempotencyKey : null,
            `${update.idempotencyKey}:${index}`,
            update.cycleId,
            transaction.exchange,
            transaction.asset,
            transaction.type,
            transaction.amount,
            transaction.balanceAfter,
            transaction.timestamp,
          );
        });
      }

      insertLeg(database, update.cycleId, update.leg);
      database.prepare(`
        UPDATE execution_context
        SET context_json = ?, risk_failure_recorded = ?, realized_pnl_recorded = ?,
          recovery_realized_pnl = ?, wallet_changes_committed = ?,
          reservation_released = ?, updated_at = ?
        WHERE cycle_id = ?
      `).run(
        contextJson,
        update.flags.riskFailureRecorded ? 1 : 0,
        canonicalDecimal(update.flags.realizedPnlRecorded, "realized P&L"),
        canonicalDecimal(update.flags.recoveryRealizedPnl, "recovery realized P&L"),
        update.flags.walletChangesCommitted ? 1 : 0,
        update.flags.reservationReleased ? 1 : 0,
        Date.now(),
        update.cycleId,
      );
    });
  }

  persistExecutionProgress(progress: PersistExecutionProgress): void {
    canonicalDecimal(progress.expectedQuantity, "expected quantity");
    const contextJson = canonicalContextJson(progress.contextJson);
    for (const leg of progress.legs) validateLeg(leg);
    if (progress.status !== "resolved" && progress.resolution !== null) {
      throw new Error("Unresolved execution progress cannot carry a resolution.");
    }
    this.validateResolution(progress);

    this.transaction((database) => {
      const result = database.prepare(`
        UPDATE execution_cycles
        SET status = ?, resolution = ?, reason = ?
        WHERE id = ?
      `).run(progress.status, progress.resolution, progress.reason, progress.cycleId);
      if (result.changes !== 1) throw new Error("Execution cycle was not created before progress persistence.");
      for (const leg of progress.legs) insertLeg(database, progress.cycleId, leg);
      const contextResult = database.prepare(`
        UPDATE execution_context
        SET context_json = ?, risk_failure_recorded = ?, realized_pnl_recorded = ?,
          recovery_realized_pnl = ?, wallet_changes_committed = ?,
          reservation_released = ?, updated_at = ?
        WHERE cycle_id = ?
      `).run(
        contextJson,
        progress.flags.riskFailureRecorded ? 1 : 0,
        canonicalDecimal(progress.flags.realizedPnlRecorded, "realized P&L"),
        canonicalDecimal(progress.flags.recoveryRealizedPnl, "recovery realized P&L"),
        progress.flags.walletChangesCommitted ? 1 : 0,
        progress.flags.reservationReleased ? 1 : 0,
        Date.now(),
        progress.cycleId,
      );
      if (contextResult.changes !== 1) {
        throw new Error("Execution context was not created before progress persistence.");
      }
    });
  }

  releaseReservation(cycleId: string, reservationId: string): void {
    this.transaction((database) => {
      const cycle = database.prepare(`
        SELECT status, resolution FROM execution_cycles WHERE id = ?
      `).get(cycleId) as { status: string; resolution: string | null } | undefined;
      if (!cycle || cycle.status !== "resolved" ||
          (cycle.resolution !== "paired-fill" && cycle.resolution !== "zero-fill")) {
        throw new Error("Capital reservation cannot be released before a supported cycle resolution.");
      }

      const reservation = database.prepare(`
        SELECT status FROM capital_reservations WHERE id = ? AND execution_id = ?
      `).get(reservationId, cycleId) as { status: string } | undefined;
      if (!reservation) throw new Error("Persisted capital reservation ownership does not match.");
      if (reservation.status === "RELEASED") return;
      const released = database.prepare(`
        UPDATE capital_reservations SET status = 'RELEASED', released_at = ?
        WHERE id = ? AND execution_id = ? AND status = 'ACTIVE'
      `).run(Date.now(), reservationId, cycleId);
      if (released.changes !== 1) {
        throw new Error("Persisted capital reservation could not be released atomically.");
      }

      const context = database.prepare(`
        SELECT context_json FROM execution_context WHERE cycle_id = ?
      `).get(cycleId) as { context_json: string } | undefined;
      if (!context) throw new Error("Persisted execution context is missing.");
      const parsed = JSON.parse(context.context_json) as Record<string, unknown>;
      parsed.reservationReleased = true;
      database.prepare(`
        UPDATE execution_context SET reservation_released = 1, context_json = ?, updated_at = ?
        WHERE cycle_id = ?
      `).run(canonicalContextJson(JSON.stringify(parsed)), Date.now(), cycleId);
    });
  }

  private assertIdempotentReplay(
    database: EngineDatabase["connection"],
    update: PersistExecutionLeg,
    batch: WalletBatchPlan,
  ): void {
    const rows = database.prepare(`
      SELECT exchange, asset, type, amount, balance_after, timestamp
      FROM wallet_transactions WHERE batch_id = ? ORDER BY batch_index
    `).all(update.idempotencyKey) as WalletTransactionRow[];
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
  }

  private transaction<T>(work: (database: EngineDatabase["connection"]) => T): T {
    this.assertUsable();
    try {
      return this.database.transaction(work);
    } catch (error) {
      this.transactionFailed = true;
      this.transactionFailure = error;
      throw error;
    }
  }

  private assertUsable(): void {
    if (this.transactionFailed) {
      const detail = this.transactionFailure instanceof Error
        ? this.transactionFailure.message
        : "unknown transaction failure";
      throw new Error(`Execution persistence is fail-closed after a transaction error: ${detail}`);
    }
  }

  private validateWalletBatch(leg: PersistedExecutionLeg, batch: WalletBatchPlan): void {
    if (batch.transactions.length === 0 || batch.balanceChanges.length === 0) {
      throw new Error("Persisted wallet batch must contain transactions and balance changes.");
    }
    const balances = new Map<string, { before: Decimal; current: Decimal; after: Decimal }>();
    for (const change of batch.balanceChanges) {
      if (change.exchange !== leg.exchange) {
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
      if (transaction.exchange !== leg.exchange ||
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
        !new Decimal(leg.residualExposure).isZero()
      )) {
        throw new Error("Zero-fill execution cannot resolve before both zero fills are persisted.");
      }
      return;
    }
    throw new Error("Unsupported resolved execution state.");
  }
}
