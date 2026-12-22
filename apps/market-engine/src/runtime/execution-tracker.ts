import { Decimal } from "decimal.js";
import { unmatchedBaseAfterFees } from "../config/trading-fees.js";

export type MasterBotState = "STOPPED" | "STARTING" | "RUNNING" | "STOPPING" | "ERROR";
export type LegStatus = "pending" | "partial" | "zero" | "filled" | "failed" | "unknown";

export interface PairedLegStatus {
  readonly exchange: string;
  readonly status: LegStatus;
  readonly filledAmount: string;
  readonly residualExposure: string;
  readonly baseFeeAmount?: string;
}

export interface PairedExecutionCycle {
  readonly id: string;
  readonly symbol: string;
  readonly expectedQuantity: string;
  readonly startedAt: number;
  readonly buyLeg: PairedLegStatus;
  readonly sellLeg: PairedLegStatus;
  readonly status: "active" | "resolved" | "unresolved";
  readonly resolution: "paired-fill" | "zero-fill" | "recovered" | null;
  readonly recoveryTransactions: PaperRecoveryRecord[];
  readonly reason: string | null;
}

export interface PaperRecoveryRecord {
  readonly recoveryId: string;
  readonly exchange: string;
  readonly side: "buy" | "sell";
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly quantity: string;
  readonly price: string;
  readonly quoteAmount: string;
  readonly feeAsset: string;
  readonly feeAmount: string;
  readonly feeQuoteValue: string;
  readonly residualBaseExposure: string;
  readonly walletBalancesBefore: Readonly<Record<string, string>>;
  readonly walletBalancesAfter: Readonly<Record<string, string>>;
  readonly committed: boolean;
  readonly reason: string | null;
  readonly timestamp: number;
}

export interface ExecutionTrackerStatus {
  readonly state: MasterBotState;
  readonly reason: string | null;
  readonly activeExecutionCount: number;
  readonly activeExecutions: PairedExecutionCycle[];
  readonly unresolvedExecutionCount: number;
  readonly unresolvedExecutions: PairedExecutionCycle[];
  readonly mode: "paper-only";
  readonly executionReady: false;
}

export interface LegReconciliation {
  readonly status: LegStatus;
  readonly filledAmount: string;
  readonly residualExposure: string;
  readonly baseFeeAmount?: string;
}

export interface StopRequestOptions {
  readonly deferCompletion?: boolean;
  readonly onTimeout?: () => void;
}

interface ValidatedLegReconciliation {
  readonly status: LegStatus;
  readonly filledAmount: string;
  readonly residualExposure: string;
  readonly baseFeeAmount?: string;
  readonly filledAmountDecimal: Decimal;
  readonly residualExposureDecimal: Decimal;
}

export class ExecutionTracker {
  private state: MasterBotState = "STOPPED";
  private reason: string | null = null;
  private errorKind: "runtime" | "shutdown-timeout" | "unresolved-execution" | "adapter-shutdown" | "emergency-stop" | null = null;
  private nextCycleId = 1;
  private timeout: NodeJS.Timeout | null = null;
  private readonly cycles = new Map<string, PairedExecutionCycle>();
  private readonly shutdownWaiters = new Set<(status: ExecutionTrackerStatus) => void>();
  private readonly executionWaiters = new Set<(status: ExecutionTrackerStatus) => void>();
  private shutdownCompletionPending = false;
  private readonly timeoutMs: number;

  constructor(timeoutMs = 30_000, private readonly admissionBlocked = () => false) {
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
      throw new Error("Invalid graceful shutdown timeout.");
    }
    this.timeoutMs = timeoutMs;
  }

  setStarting(): void {
    if (!this.canRestartSafely()) {
      throw new Error("Bot cannot start until all executions are safely resolved.");
    }
    this.state = "STARTING";
    this.reason = null;
    this.errorKind = null;
  }

  setRunning(): void {
    if (this.state !== "STARTING") {
      throw new Error("Bot can only enter RUNNING from STARTING.");
    }
    this.state = "RUNNING";
    this.reason = null;
    this.errorKind = null;
  }

  setStopped(): void {
    if (this.state !== "STOPPING") {
      throw new Error("Bot can only enter STOPPED from STOPPING.");
    }
    if (this.shutdownCompletionPending) {
      throw new Error("Adapter shutdown completion has not been confirmed.");
    }
    this.finishShutdown();
  }

  setError(reason: string): void {
    if (this.state === "STOPPED") {
      throw new Error("Bot cannot enter ERROR from STOPPED.");
    }
    if (this.state === "ERROR") {
      throw new Error("Bot is already in ERROR.");
    }
    this.clearTimeout();
    this.state = "ERROR";
    this.reason = reason;
    this.errorKind = "runtime";
    this.notifyShutdownWaiters();
    this.notifyExecutionWaiters();
  }

  restoreCycles(cycles: readonly PairedExecutionCycle[]): void {
    if (this.state !== "STOPPED" || this.cycles.size > 0) {
      throw new Error("Execution tracker can only hydrate before runtime activity.");
    }
    for (const persisted of cycles) {
      if (!persisted.id.trim() || this.cycles.has(persisted.id)) {
        throw new Error(`Invalid or duplicate persisted execution ${persisted.id}.`);
      }
      const expected = this.parseNonNegativeDecimal(persisted.expectedQuantity, "expected quantity");
      if (expected.isZero()) throw new Error(`Invalid persisted expected quantity for ${persisted.id}.`);
      for (const leg of [persisted.buyLeg, persisted.sellLeg]) {
        const filled = this.parseNonNegativeDecimal(leg.filledAmount, "filled amount");
        const residual = this.parseNonNegativeDecimal(leg.residualExposure, "residual exposure");
        if (leg.baseFeeAmount !== undefined && this.parseNonNegativeDecimal(leg.baseFeeAmount, "base fee").gte(filled)) {
          throw new Error(`Persisted base fee consumes the entire fill for ${persisted.id}.`);
        }
        if (filled.gt(expected) || residual.gt(expected)) {
          throw new Error(`Persisted execution amounts exceed expected quantity for ${persisted.id}.`);
        }
      }
      const interrupted = persisted.status === "active";
      const restored: PairedExecutionCycle = {
        ...persisted,
        expectedQuantity: expected.toString(),
        status: interrupted ? "unresolved" : persisted.status,
        resolution: interrupted ? null : persisted.resolution,
        reason: interrupted
          ? "Process stopped before execution became terminal; reconciliation is required."
          : persisted.reason,
        recoveryTransactions: persisted.recoveryTransactions.map((record) => ({
          ...record,
          walletBalancesBefore: { ...record.walletBalancesBefore },
          walletBalancesAfter: { ...record.walletBalancesAfter },
        })),
      };
      this.cycles.set(restored.id, restored);
      const localCycleId = /^paired-(\d+)$/.exec(restored.id);
      if (localCycleId) this.nextCycleId = Math.max(this.nextCycleId, Number(localCycleId[1]) + 1);
    }
    this.notifyExecutionWaiters();
  }

  failStartupRecovery(reason: string, unresolved = false): void {
    if (this.state !== "STOPPED" || !reason.trim()) {
      throw new Error("Startup recovery can only fail from STOPPED.");
    }
    this.state = "ERROR";
    this.reason = reason;
    this.errorKind = unresolved ? "unresolved-execution" : "runtime";
  }

  isExecutionAdmissionOpen(): boolean {
    return !this.admissionBlocked() && this.state === "RUNNING";
  }

  canAcceptExecution(): boolean {
    return this.isExecutionAdmissionOpen() && this.getUnresolvedCycles().length === 0;
  }

  beginCycle(
    symbol: string,
    buyExchange: string,
    sellExchange: string,
    expectedQuantity: string,
    requestedId?: string,
    startedAt = Date.now(),
  ): string | null {
    const expected = this.parseNonNegativeDecimal(expectedQuantity, "expected quantity");
    if (expected.isZero()) {
      throw new Error("Expected quantity must be greater than zero.");
    }
    if (!Number.isSafeInteger(startedAt) || startedAt < 0) throw new Error("Invalid execution start timestamp.");
    if (!this.canAcceptExecution()) return null;

    const id = requestedId ?? `paired-${this.nextCycleId++}`;
    if (typeof id !== "string" || !id.trim() || this.cycles.has(id)) {
      throw new Error("Execution cycle ID is invalid or already in use.");
    }
    this.cycles.set(id, {
      id,
      symbol,
      expectedQuantity: expected.toString(),
      startedAt,
      buyLeg: {
        exchange: buyExchange,
        status: "pending",
        filledAmount: "0",
        residualExposure: "0",
      },
      sellLeg: {
        exchange: sellExchange,
        status: "pending",
        filledAmount: "0",
        residualExposure: "0",
      },
      status: "active",
      resolution: null,
      recoveryTransactions: [],
      reason: null,
    });
    return id;
  }

  rollbackCycleCreation(cycleId: string): void {
    const cycle = this.cycles.get(cycleId);
    if (!cycle || cycle.status !== "active" ||
        cycle.buyLeg.status !== "pending" || cycle.sellLeg.status !== "pending" ||
        cycle.recoveryTransactions.length > 0) {
      throw new Error("Only a new, untouched execution cycle can be rolled back.");
    }
    this.cycles.delete(cycleId);
  }

  markUnresolved(cycleId: string, reason: string): void {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error("Paired execution cycle not found.");
    this.cycles.set(cycleId, {
      ...cycle,
      status: "unresolved",
      resolution: null,
      reason,
    });
    this.notifyExecutionWaiters();
  }

  reconcile(
    cycleId: string,
    buyLeg: unknown,
    sellLeg: unknown,
  ): PairedExecutionCycle {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error("Paired execution cycle not found.");

    // Validate both inputs before changing any state, so malformed input is atomic.
    const validatedBuy = this.validateLegReconciliation(buyLeg);
    const validatedSell = this.validateLegReconciliation(sellLeg);

    if (cycle.status === "resolved") {
      if (this.matchesReconciliation(cycle, validatedBuy, validatedSell)) {
        return this.cloneCycle(cycle);
      }
      throw new Error("Resolved execution cannot be overwritten by contradictory reconciliation.");
    }

    this.validateLegTransition(cycle.buyLeg, validatedBuy);
    this.validateLegTransition(cycle.sellLeg, validatedSell);
    this.validateMonotonicFill(cycle.buyLeg, validatedBuy);
    this.validateMonotonicFill(cycle.sellLeg, validatedSell);

    const expected = new Decimal(cycle.expectedQuantity);
    const bothFilled = validatedBuy.status === "filled" && validatedSell.status === "filled";
    const exactFills = validatedBuy.filledAmountDecimal.eq(expected) &&
      validatedSell.filledAmountDecimal.eq(expected);
    const noResidualExposure = validatedBuy.residualExposureDecimal.isZero() &&
      validatedSell.residualExposureDecimal.isZero();
    const resolved = bothFilled && exactFills && noResidualExposure;

    // A failure/unknown result or a terminal filled leg with an incorrect amount or
    // residual is unresolved. Pending legs remain active while reconciliation continues.
    const invalidTerminalResult = [validatedBuy, validatedSell].some((leg) =>
      leg.status === "partial" || leg.status === "zero" ||
      leg.status === "failed" || leg.status === "unknown" ||
      leg.filledAmountDecimal.gt(expected) ||
      (leg.status === "filled" &&
        (!leg.filledAmountDecimal.eq(expected) || !leg.residualExposureDecimal.isZero())),
    );
    const hasPendingLeg = validatedBuy.status === "pending" || validatedSell.status === "pending";
    const nextStatus = resolved
      ? "resolved"
      : cycle.status === "unresolved" || invalidTerminalResult || !hasPendingLeg
        ? "unresolved"
        : "active";

    const reconciled: PairedExecutionCycle = {
      ...cycle,
      buyLeg: {
        exchange: cycle.buyLeg.exchange,
        status: validatedBuy.status,
        filledAmount: validatedBuy.filledAmount,
        residualExposure: validatedBuy.residualExposure,
        ...(validatedBuy.baseFeeAmount !== undefined && { baseFeeAmount: validatedBuy.baseFeeAmount }),
      },
      sellLeg: {
        exchange: cycle.sellLeg.exchange,
        status: validatedSell.status,
        filledAmount: validatedSell.filledAmount,
        residualExposure: validatedSell.residualExposure,
        ...(validatedSell.baseFeeAmount !== undefined && { baseFeeAmount: validatedSell.baseFeeAmount }),
      },
      status: nextStatus,
      resolution: resolved ? "paired-fill" : cycle.resolution,
      reason: resolved
        ? null
        : "Paired execution is incomplete, inconsistent, failed, unknown, or retains residual exposure.",
    };
    this.cycles.set(cycleId, reconciled);
    this.notifyExecutionWaiters();

    this.tryFinishShutdownAfterReconciliation();
    return this.cloneCycle(reconciled);
  }

  resolveZeroFillCycle(cycleId: string, walletChangesCommitted: boolean): PairedExecutionCycle {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error("Paired execution cycle not found.");
    const isConfirmedZeroFill = cycle.buyLeg.status === "zero" &&
      cycle.sellLeg.status === "zero" &&
      new Decimal(cycle.buyLeg.filledAmount).isZero() &&
      new Decimal(cycle.sellLeg.filledAmount).isZero() &&
      new Decimal(cycle.buyLeg.residualExposure).isZero() &&
      new Decimal(cycle.sellLeg.residualExposure).isZero();
    if (walletChangesCommitted || !isConfirmedZeroFill) {
      throw new Error("Zero-fill resolution requires two confirmed zero fills and no wallet changes.");
    }
    if (cycle.status === "resolved") {
      if (cycle.resolution === "zero-fill") return this.cloneCycle(cycle);
      throw new Error("Execution cycle was resolved through a different outcome.");
    }

    const resolved: PairedExecutionCycle = {
      ...cycle,
      status: "resolved",
      resolution: "zero-fill",
      reason: "Resolved without trade: both legs confirmed zero fills and wallet balances were unchanged.",
    };
    this.cycles.set(cycleId, resolved);
    this.notifyExecutionWaiters();
    this.tryFinishShutdownAfterReconciliation();
    return this.cloneCycle(resolved);
  }

  recordRecovery(cycleId: string, recovery: PaperRecoveryRecord): PairedExecutionCycle {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error("Paired execution cycle not found.");
    const validated = this.validateRecoveryRecord(cycle, recovery);
    const existing = cycle.recoveryTransactions.find(({ recoveryId }) => recoveryId === validated.recoveryId);
    if (existing) {
      if (!this.sameRecovery(existing, validated)) {
        throw new Error("Recovery ID was already used for a different recovery request.");
      }
      const latest = cycle.recoveryTransactions[cycle.recoveryTransactions.length - 1];
      if (latest?.recoveryId !== validated.recoveryId) return this.cloneCycle(cycle);
      const resolved = latest.committed &&
        new Decimal(latest.residualBaseExposure).isZero();
      const reconciled: PairedExecutionCycle = {
        ...cycle,
        status: resolved ? "resolved" : "unresolved",
        resolution: resolved ? "recovered" : null,
        reason: resolved
          ? "Residual base exposure was offset by a recorded paper recovery transaction."
          : latest.committed
            ? `Paper recovery committed; ${latest.residualBaseExposure} base exposure remains.`
            : `Paper recovery was not committed: ${latest.reason ?? "wallet transaction failed"}`,
      };
      this.cycles.set(cycleId, reconciled);
      this.notifyExecutionWaiters();
      this.tryFinishShutdownAfterReconciliation();
      return this.cloneCycle(reconciled);
    }
    const expectedResidual = this.validateRecoveryDetails(cycle, validated);

    const transactions = [...cycle.recoveryTransactions, validated];
    const resolved = validated.committed && expectedResidual.isZero();
    const updated: PairedExecutionCycle = {
      ...cycle,
      recoveryTransactions: transactions,
      status: resolved ? "resolved" : "unresolved",
      resolution: resolved ? "recovered" : cycle.resolution,
      reason: resolved
        ? "Residual base exposure was offset by a recorded paper recovery transaction."
        : validated.committed
          ? `Paper recovery committed; ${expectedResidual.toString()} base exposure remains.`
          : `Paper recovery was not committed: ${validated.reason ?? "wallet transaction failed"}`,
    };
    this.cycles.set(cycleId, updated);
    this.notifyExecutionWaiters();
    this.tryFinishShutdownAfterReconciliation();
    return this.cloneCycle(updated);
  }

  validateRecovery(cycleId: string, recovery: PaperRecoveryRecord): void {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error("Paired execution cycle not found.");
    const validated = this.validateRecoveryRecord(cycle, recovery);
    const existing = cycle.recoveryTransactions.find(({ recoveryId }) => recoveryId === validated.recoveryId);
    if (existing) {
      if (this.sameRecovery(existing, validated)) return;
      throw new Error("Recovery ID was already used for a different recovery request.");
    }
    this.validateRecoveryDetails(cycle, validated);
  }

  private validateRecoveryDetails(cycle: PairedExecutionCycle, validated: PaperRecoveryRecord): Decimal {
    this.validateRecoveryWalletEffect(validated);
    if (cycle.status === "resolved") {
      throw new Error("Resolved execution cannot accept another recovery transaction.");
    }
    if ([cycle.buyLeg.status, cycle.sellLeg.status].some((status) =>
      status === "pending" || status === "partial" || status === "unknown")) {
      throw new Error("Recovery requires terminal, authoritative outcomes for both original execution legs.");
    }

    const originalImbalance = unmatchedBaseAfterFees(cycle.buyLeg, cycle.sellLeg);
    if (originalImbalance.isZero()) {
      throw new Error("No residual base exposure is available for recovery.");
    }
    const requiredSide = originalImbalance.gt(0) ? "sell" : "buy";
    const requiredExchange = originalImbalance.gt(0) ? cycle.buyLeg.exchange : cycle.sellLeg.exchange;
    if (validated.side !== requiredSide || validated.exchange !== requiredExchange) {
      throw new Error("Recovery must offset the residual on the exchange holding the imbalanced leg.");
    }

    let outstanding = originalImbalance.abs();
    for (const previous of cycle.recoveryTransactions) {
      if (previous.committed) outstanding = new Decimal(previous.residualBaseExposure);
    }
    const feeInBase = validated.feeAsset.trim().toUpperCase() === validated.baseAsset
      ? new Decimal(validated.feeAmount)
      : new Decimal(0);
    const exposureOffset = validated.side === "sell"
      ? new Decimal(validated.quantity).plus(feeInBase)
      : new Decimal(validated.quantity).minus(feeInBase);
    if (exposureOffset.lte(0) || exposureOffset.gt(outstanding)) {
      throw new Error("Recovery quantity exceeds or cannot safely offset the outstanding base exposure.");
    }
    const expectedResidual = outstanding.minus(exposureOffset);
    if (!validated.committed) {
      if (!new Decimal(validated.residualBaseExposure).eq(outstanding)) {
        throw new Error("Failed recovery must preserve the existing residual base exposure.");
      }
    } else if (!new Decimal(validated.residualBaseExposure).eq(expectedResidual)) {
      throw new Error("Recovery residual does not match the committed recovery quantity and fee.");
    }
    return expectedResidual;
  }

  requestStop(options: StopRequestOptions = {}): ExecutionTrackerStatus {
    if (this.state === "STOPPING") {
      if (options.deferCompletion) this.shutdownCompletionPending = true;
      return this.getStatus();
    }
    if (this.state === "STOPPED" || this.state === "ERROR") {
      if (this.errorKind === "unresolved-execution" && options.deferCompletion) this.shutdownCompletionPending = true;
      return this.getStatus();
    }
    this.shutdownCompletionPending = options.deferCompletion ?? false;
    if (this.getUnresolvedCycles().length > 0) {
      this.clearTimeout();
      this.state = "ERROR";
      this.reason = "Shutdown blocked by unresolved paired execution.";
      this.errorKind = "unresolved-execution";
      this.notifyShutdownWaiters();
      this.notifyExecutionWaiters();
      return this.getStatus();
    }
    if (this.getActiveCycles().length === 0) {
      if (this.shutdownCompletionPending) {
        this.state = "STOPPING";
        this.reason = "Waiting for adapters to stop.";
      } else {
        this.finishShutdown();
      }
      this.notifyExecutionWaiters();
      return this.getStatus();
    }

    this.state = "STOPPING";
    this.reason = "Waiting for active paired execution cycles to reconcile.";
    this.timeout = setTimeout(() => {
      if (this.state !== "STOPPING") return;
      if (options.onTimeout) {
        options.onTimeout();
        return;
      }
      this.state = "ERROR";
      this.reason = "Graceful shutdown timed out with unresolved active execution.";
      this.errorKind = "shutdown-timeout";
      this.timeout = null;
      this.notifyShutdownWaiters();
      this.notifyExecutionWaiters();
    }, this.timeoutMs);
    return this.getStatus();
  }

  engageEmergencyStop(reason: string): void {
    this.clearTimeout();
    this.shutdownCompletionPending = false;
    this.state = "ERROR";
    this.reason = reason;
    this.errorKind = "emergency-stop";
    for (const cycle of this.getActiveCycles()) {
      this.cycles.set(cycle.id, { ...cycle, status: "unresolved", reason });
    }
    this.notifyExecutionWaiters();
    this.notifyShutdownWaiters();
  }

  clearEmergencyStop(): void {
    if (this.errorKind !== "emergency-stop" || this.admissionBlocked()) {
      throw new Error("The paper emergency stop is still active.");
    }
    this.finishShutdown();
  }

  getStatus(): ExecutionTrackerStatus {
    const active = this.getActiveCycles();
    const unresolved = this.getUnresolvedCycles();
    return {
      state: this.state,
      reason: this.reason,
      activeExecutionCount: active.length,
      activeExecutions: active.map((cycle) => this.cloneCycle(cycle)),
      unresolvedExecutionCount: unresolved.length,
      unresolvedExecutions: unresolved.map((cycle) => this.cloneCycle(cycle)),
      mode: "paper-only",
      executionReady: false,
    };
  }

  getOpenCycleSummary(limit = 0) {
    let activeExecutionCount = 0;
    let unresolvedExecutionCount = 0;
    const activeIds: string[] = [];
    const unresolvedIds: string[] = [];
    for (const { id, status } of this.cycles.values()) {
      if (status === "active") {
        activeExecutionCount++;
        if (activeIds.length < limit) activeIds.push(id);
      } else if (status === "unresolved") {
        unresolvedExecutionCount++;
        if (unresolvedIds.length < limit) unresolvedIds.push(id);
      }
    }
    return { state: this.state, reason: this.reason, activeExecutionCount, unresolvedExecutionCount, activeIds, unresolvedIds };
  }

  canRestartSafely(): boolean {
    return !this.admissionBlocked() && this.state === "STOPPED" &&
      this.getUnresolvedCycles().length === 0 &&
      this.getActiveCycles().length === 0;
  }

  waitForShutdown(): Promise<ExecutionTrackerStatus> {
    if (this.state !== "STOPPING") return Promise.resolve(this.getStatus());
    return new Promise((resolve) => {
      this.shutdownWaiters.add(resolve);
    });
  }

  waitForExecutions(): Promise<ExecutionTrackerStatus> {
    if (this.getActiveCycles().length === 0 || this.state === "ERROR") {
      return Promise.resolve(this.getStatus());
    }
    return new Promise((resolve) => {
      this.executionWaiters.add(resolve);
    });
  }

  completeShutdown(): ExecutionTrackerStatus {
    if (!this.shutdownCompletionPending) return this.getStatus();
    this.shutdownCompletionPending = false;
    this.tryFinishShutdownAfterReconciliation();
    if (this.state === "STOPPING" && this.getActiveCycles().length === 0 && this.getUnresolvedCycles().length > 0) {
      this.clearTimeout();
      this.state = "ERROR";
      this.reason = "Shutdown blocked by unresolved paired execution.";
      this.errorKind = "unresolved-execution";
    }
    this.notifyShutdownWaiters();
    return this.getStatus();
  }

  failShutdown(reason: string): ExecutionTrackerStatus {
    this.shutdownCompletionPending = false;
    if (this.state === "STOPPING" || this.state === "STOPPED") {
      this.clearTimeout();
      this.state = "ERROR";
      this.reason = reason;
      this.errorKind = "adapter-shutdown";
    } else if (this.state === "ERROR" &&
        (this.errorKind === "shutdown-timeout" || this.errorKind === "unresolved-execution")) {
      // Retain the timeout reason, but prevent timeout recovery from making an
      // adapter-shutdown failure look safe after a late execution reconciliation.
      this.errorKind = "adapter-shutdown";
    }
    this.notifyShutdownWaiters();
    this.notifyExecutionWaiters();
    return this.getStatus();
  }

  private validateLegReconciliation(value: unknown): ValidatedLegReconciliation {
    if (!value || typeof value !== "object" ||
        !("status" in value) || !("filledAmount" in value) ||
        !("residualExposure" in value)) {
      throw new Error("Invalid execution leg status.");
    }
    const status = value.status;
    if (status !== "pending" && status !== "partial" && status !== "zero" && status !== "filled" &&
        status !== "failed" && status !== "unknown") {
      throw new Error("Invalid execution leg status.");
    }
    const filledAmountDecimal = this.parseNonNegativeDecimal(value.filledAmount, "filled amount");
    const residualExposureDecimal = this.parseNonNegativeDecimal(value.residualExposure, "residual exposure");
    const baseFee = "baseFeeAmount" in value && value.baseFeeAmount !== undefined
      ? this.parseNonNegativeDecimal(value.baseFeeAmount, "base fee") : undefined;
    if (baseFee?.gte(filledAmountDecimal)) throw new Error("Base fee consumes the entire fill.");
    return {
      status,
      filledAmount: filledAmountDecimal.toString(),
      residualExposure: residualExposureDecimal.toString(),
      filledAmountDecimal,
      residualExposureDecimal,
      ...(baseFee && { baseFeeAmount: baseFee.toString() }),
    };
  }

  private parseNonNegativeDecimal(value: unknown, name: string): Decimal {
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`Invalid ${name}.`);
    }
    let decimal: Decimal;
    try {
      decimal = new Decimal(value);
    } catch {
      throw new Error(`Invalid ${name}.`);
    }
    if (!decimal.isFinite() || decimal.isNegative()) {
      throw new Error(`Invalid ${name}.`);
    }
    return decimal;
  }

  private validateRecoveryRecord(cycle: PairedExecutionCycle, value: PaperRecoveryRecord): PaperRecoveryRecord {
    if (!value || typeof value !== "object" || typeof value.recoveryId !== "string" ||
        !value.recoveryId.trim() || typeof value.exchange !== "string" || !value.exchange.trim() ||
        typeof value.baseAsset !== "string" || !value.baseAsset.trim() ||
        typeof value.quoteAsset !== "string" || !value.quoteAsset.trim() ||
        (value.side !== "buy" && value.side !== "sell") || typeof value.feeAsset !== "string" ||
        !value.feeAsset.trim() || typeof value.committed !== "boolean" ||
        !Number.isFinite(value.timestamp) || value.timestamp <= 0 ||
        !(value.reason === null || typeof value.reason === "string")) {
      throw new Error("Invalid paper recovery record.");
    }
    const quantity = this.parseNonNegativeDecimal(value.quantity, "recovery quantity");
    const price = this.parseNonNegativeDecimal(value.price, "recovery price");
    const quoteAmount = this.parseNonNegativeDecimal(value.quoteAmount, "recovery quote amount");
    const feeAmount = this.parseNonNegativeDecimal(value.feeAmount, "recovery fee amount");
    const feeQuoteValue = this.parseNonNegativeDecimal(value.feeQuoteValue, "recovery fee quote value");
    const residualBaseExposure = this.parseNonNegativeDecimal(value.residualBaseExposure, "recovery residual exposure");
    if (quantity.isZero() || price.isZero() || quoteAmount.isZero()) {
      throw new Error("Recovery quantity, price and quote amount must be positive.");
    }
    const cloneBalances = (balances: Readonly<Record<string, string>>, name: string): Readonly<Record<string, string>> => {
      if (!balances || typeof balances !== "object" || Array.isArray(balances)) {
        throw new Error(`Invalid ${name} recovery balances.`);
      }
      const result: Record<string, string> = {};
      for (const [asset, amount] of Object.entries(balances)) {
        if (!asset.trim()) throw new Error(`Invalid ${name} recovery balance asset.`);
        result[asset] = this.parseNonNegativeDecimal(amount, `${name} recovery balance`).toString();
      }
      return Object.freeze(result);
    };
    const baseAsset = value.baseAsset.trim().toUpperCase();
    const quoteAsset = value.quoteAsset.trim().toUpperCase();
    const symbolBaseAsset = this.baseAssetFromSymbol(cycle.symbol);
    const symbolQuoteAsset = this.quoteAssetFromSymbol(cycle.symbol);
    if (!baseAsset || (symbolBaseAsset && baseAsset !== symbolBaseAsset) ||
        !quoteAsset || (symbolQuoteAsset && quoteAsset !== symbolQuoteAsset)) {
      throw new Error("Recovery market assets do not match the execution cycle.");
    }
    return Object.freeze({
      ...value,
      recoveryId: value.recoveryId.trim(),
      exchange: value.exchange.trim(),
      baseAsset,
      quoteAsset,
      quantity: quantity.toString(),
      price: price.toString(),
      quoteAmount: quoteAmount.toString(),
      feeAsset: value.feeAsset.trim().toUpperCase(),
      feeAmount: feeAmount.toString(),
      feeQuoteValue: feeQuoteValue.toString(),
      residualBaseExposure: residualBaseExposure.toString(),
      walletBalancesBefore: cloneBalances(value.walletBalancesBefore, "before"),
      walletBalancesAfter: cloneBalances(value.walletBalancesAfter, "after"),
    });
  }

  private sameRecovery(left: PaperRecoveryRecord, right: PaperRecoveryRecord): boolean {
    const sameBalances = (first: Readonly<Record<string, string>>, second: Readonly<Record<string, string>>): boolean => {
      const firstKeys = Object.keys(first).sort();
      const secondKeys = Object.keys(second).sort();
      return firstKeys.length === secondKeys.length && firstKeys.every((key, index) =>
        key === secondKeys[index] && first[key] === second[key],
      );
    };
    return left.recoveryId === right.recoveryId &&
      left.exchange === right.exchange &&
      left.side === right.side &&
      left.baseAsset === right.baseAsset &&
      left.quoteAsset === right.quoteAsset &&
      left.quantity === right.quantity &&
      left.price === right.price &&
      left.quoteAmount === right.quoteAmount &&
      left.feeAsset === right.feeAsset &&
      left.feeAmount === right.feeAmount &&
      left.feeQuoteValue === right.feeQuoteValue &&
      left.residualBaseExposure === right.residualBaseExposure &&
      left.committed === right.committed &&
      left.reason === right.reason &&
      left.timestamp === right.timestamp &&
      sameBalances(left.walletBalancesBefore, right.walletBalancesBefore) &&
      sameBalances(left.walletBalancesAfter, right.walletBalancesAfter);
  }

  private validateRecoveryWalletEffect(recovery: PaperRecoveryRecord): void {
    const normalizeBalances = (balances: Readonly<Record<string, string>>): Map<string, Decimal> =>
      new Map(Object.entries(balances).map(([asset, amount]) => [asset.trim().toUpperCase(), new Decimal(amount)]));
    const before = normalizeBalances(recovery.walletBalancesBefore);
    const after = normalizeBalances(recovery.walletBalancesAfter);
    const assetDeltas = new Map<string, Decimal>();
    const addDelta = (asset: string, amount: Decimal): void => {
      const key = asset.trim().toUpperCase();
      assetDeltas.set(key, (assetDeltas.get(key) ?? new Decimal(0)).plus(amount));
    };
    const baseAsset = recovery.baseAsset.toUpperCase();
    const quoteAsset = recovery.quoteAsset.toUpperCase();
    const feeAsset = recovery.feeAsset.toUpperCase();
    const quantity = new Decimal(recovery.quantity);
    const quoteAmount = new Decimal(recovery.quoteAmount);
    const feeAmount = new Decimal(recovery.feeAmount);
    const baseFee = feeAsset === baseAsset ? feeAmount : new Decimal(0);
    if (recovery.side === "buy") {
      addDelta(baseAsset, quantity.minus(baseFee));
      addDelta(quoteAsset, quoteAmount.negated());
    } else {
      addDelta(baseAsset, quantity.plus(baseFee).negated());
      addDelta(quoteAsset, quoteAmount);
    }
    if (feeAsset === quoteAsset) addDelta(quoteAsset, feeAmount.negated());
    else if (feeAsset !== baseAsset) addDelta(feeAsset, feeAmount.negated());

    const allAssets = new Set([...before.keys(), ...after.keys(), ...assetDeltas.keys()]);
    for (const asset of allAssets) {
      const beforeBalance = before.get(asset) ?? new Decimal(0);
      const afterBalance = after.get(asset) ?? new Decimal(0);
      if (recovery.committed) {
        if (!beforeBalance.plus(assetDeltas.get(asset) ?? new Decimal(0)).eq(afterBalance)) {
          throw new Error("Recovery wallet balances do not match the committed paper transaction.");
        }
      } else if (!beforeBalance.eq(afterBalance)) {
        throw new Error("Failed recovery must not change wallet balances.");
      }
    }
  }

  private quoteAssetFromSymbol(symbol: string): string {
    return symbol.split("/")[1]?.trim().toUpperCase() ?? "";
  }

  private baseAssetFromSymbol(symbol: string): string {
    return symbol.split("/")[0]?.trim().toUpperCase() ?? "";
  }

  private matchesReconciliation(
    cycle: PairedExecutionCycle,
    buyLeg: ValidatedLegReconciliation,
    sellLeg: ValidatedLegReconciliation,
  ): boolean {
    return cycle.buyLeg.status === buyLeg.status &&
      cycle.buyLeg.filledAmount === buyLeg.filledAmount &&
      cycle.buyLeg.residualExposure === buyLeg.residualExposure &&
      cycle.buyLeg.baseFeeAmount === buyLeg.baseFeeAmount &&
      cycle.sellLeg.status === sellLeg.status &&
      cycle.sellLeg.filledAmount === sellLeg.filledAmount &&
      cycle.sellLeg.residualExposure === sellLeg.residualExposure &&
      cycle.sellLeg.baseFeeAmount === sellLeg.baseFeeAmount;
  }

  private validateLegTransition(
    existing: PairedLegStatus,
    incoming: ValidatedLegReconciliation,
  ): void {
    const sameResult = existing.status === incoming.status &&
      existing.filledAmount === incoming.filledAmount &&
      existing.residualExposure === incoming.residualExposure;
    const allowed = existing.status === "pending" ||
      (existing.status === "partial" &&
        (incoming.status === "partial" || incoming.status === "filled" || incoming.status === "failed" || incoming.status === "unknown")) ||
      (existing.status === "unknown" &&
        (incoming.status === "unknown" || incoming.status === "partial" || incoming.status === "zero" || incoming.status === "filled" || incoming.status === "failed")) ||
      (existing.status === "zero" && sameResult) ||
      ((existing.status === "filled" || existing.status === "failed") && sameResult);

    if (!allowed) {
      throw new Error(`Invalid execution leg transition: ${existing.status} -> ${incoming.status}.`);
    }
  }

  private validateMonotonicFill(
    existing: PairedLegStatus,
    incoming: ValidatedLegReconciliation,
  ): void {
    if (incoming.filledAmountDecimal.lt(existing.filledAmount)) {
      throw new Error("Cumulative filled amount cannot decrease during reconciliation.");
    }
  }

  private cloneCycle(cycle: PairedExecutionCycle): PairedExecutionCycle {
    return {
      ...cycle,
      buyLeg: { ...cycle.buyLeg },
      sellLeg: { ...cycle.sellLeg },
      recoveryTransactions: cycle.recoveryTransactions.map((item) => ({
        ...item,
        walletBalancesBefore: { ...item.walletBalancesBefore },
        walletBalancesAfter: { ...item.walletBalancesAfter },
      })),
    };
  }

  private tryFinishShutdownAfterReconciliation(): void {
    const shutdownCanComplete = this.state === "STOPPING" ||
      (this.state === "ERROR" && (this.errorKind === "shutdown-timeout" || this.errorKind === "unresolved-execution"));
    if (shutdownCanComplete && !this.shutdownCompletionPending &&
        this.getActiveCycles().length === 0 &&
        this.getUnresolvedCycles().length === 0) {
      this.finishShutdown();
    }
  }

  private finishShutdown(): void {
    if (this.getActiveCycles().length > 0 || this.getUnresolvedCycles().length > 0) {
      throw new Error("Shutdown cannot complete while executions are active or unresolved.");
    }
    this.clearTimeout();
    this.state = "STOPPED";
    this.reason = null;
    this.errorKind = null;
    this.notifyShutdownWaiters();
  }

  private notifyShutdownWaiters(): void {
    if (this.state === "STOPPING") return;
    const status = this.getStatus();
    for (const resolve of this.shutdownWaiters) resolve(status);
    this.shutdownWaiters.clear();
  }

  private notifyExecutionWaiters(): void {
    if (this.getActiveCycles().length > 0 && this.state !== "ERROR") return;
    if (this.state === "STOPPING") this.clearTimeout();
    const status = this.getStatus();
    for (const resolve of this.executionWaiters) resolve(status);
    this.executionWaiters.clear();
  }

  private getActiveCycles(): PairedExecutionCycle[] {
    return [...this.cycles.values()].filter((cycle) => cycle.status === "active");
  }

  private getUnresolvedCycles(): PairedExecutionCycle[] {
    return [...this.cycles.values()].filter((cycle) => cycle.status === "unresolved");
  }

  private clearTimeout(): void {
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }
  }
}
