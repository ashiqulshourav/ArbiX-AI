import { Decimal } from "decimal.js";

export type MasterBotState = "STOPPED" | "STARTING" | "RUNNING" | "STOPPING" | "ERROR";
export type LegStatus = "pending" | "partial" | "zero" | "filled" | "failed" | "unknown";

export interface PairedLegStatus {
  readonly exchange: string;
  readonly status: LegStatus;
  readonly filledAmount: string;
  readonly residualExposure: string;
}

export interface PairedExecutionCycle {
  readonly id: string;
  readonly symbol: string;
  readonly expectedQuantity: string;
  readonly startedAt: number;
  readonly buyLeg: PairedLegStatus;
  readonly sellLeg: PairedLegStatus;
  readonly status: "active" | "resolved" | "unresolved";
  readonly reason: string | null;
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
}

export interface StopRequestOptions {
  readonly deferCompletion?: boolean;
}

interface ValidatedLegReconciliation {
  readonly status: LegStatus;
  readonly filledAmount: string;
  readonly residualExposure: string;
  readonly filledAmountDecimal: Decimal;
  readonly residualExposureDecimal: Decimal;
}

export class ExecutionTracker {
  private state: MasterBotState = "STOPPED";
  private reason: string | null = null;
  private errorKind: "runtime" | "shutdown-timeout" | "unresolved-execution" | "adapter-shutdown" | null = null;
  private nextCycleId = 1;
  private timeout: NodeJS.Timeout | null = null;
  private readonly cycles = new Map<string, PairedExecutionCycle>();
  private readonly shutdownWaiters = new Set<(status: ExecutionTrackerStatus) => void>();
  private readonly executionWaiters = new Set<(status: ExecutionTrackerStatus) => void>();
  private shutdownCompletionPending = false;
  private readonly timeoutMs: number;

  constructor(timeoutMs = 30_000) {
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

  canAcceptExecution(): boolean {
    return this.state === "RUNNING" && this.getUnresolvedCycles().length === 0;
  }

  beginCycle(
    symbol: string,
    buyExchange: string,
    sellExchange: string,
    expectedQuantity: string,
  ): string | null {
    const expected = this.parseNonNegativeDecimal(expectedQuantity, "expected quantity");
    if (expected.isZero()) {
      throw new Error("Expected quantity must be greater than zero.");
    }
    if (!this.canAcceptExecution()) return null;

    const id = `paired-${this.nextCycleId++}`;
    this.cycles.set(id, {
      id,
      symbol,
      expectedQuantity: expected.toString(),
      startedAt: Date.now(),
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
      reason: null,
    });
    return id;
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
      },
      sellLeg: {
        exchange: cycle.sellLeg.exchange,
        status: validatedSell.status,
        filledAmount: validatedSell.filledAmount,
        residualExposure: validatedSell.residualExposure,
      },
      status: nextStatus,
      reason: resolved
        ? null
        : "Paired execution is incomplete, inconsistent, failed, unknown, or retains residual exposure.",
    };
    this.cycles.set(cycleId, reconciled);
    this.notifyExecutionWaiters();

    const shutdownCanComplete = this.state === "STOPPING" ||
      (this.state === "ERROR" && this.errorKind === "shutdown-timeout");
    if (shutdownCanComplete && !this.shutdownCompletionPending &&
        this.getActiveCycles().length === 0 &&
        this.getUnresolvedCycles().length === 0) {
      this.finishShutdown();
    }
    return this.cloneCycle(reconciled);
  }

  requestStop(options: StopRequestOptions = {}): ExecutionTrackerStatus {
    if (this.state === "STOPPING") {
      if (options.deferCompletion) this.shutdownCompletionPending = true;
      return this.getStatus();
    }
    if (this.state === "STOPPED" || this.state === "ERROR") {
      return this.getStatus();
    }
    this.shutdownCompletionPending = options.deferCompletion ?? false;
    if (this.getUnresolvedCycles().length > 0) {
      this.clearTimeout();
      this.state = "ERROR";
      this.reason = "Shutdown blocked by unresolved paired execution.";
      this.errorKind = "unresolved-execution";
      this.shutdownCompletionPending = false;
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
      this.state = "ERROR";
      this.reason = "Graceful shutdown timed out with unresolved active execution.";
      this.errorKind = "shutdown-timeout";
      this.timeout = null;
      this.notifyShutdownWaiters();
      this.notifyExecutionWaiters();
    }, this.timeoutMs);
    return this.getStatus();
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

  canRestartSafely(): boolean {
    return this.state === "STOPPED" &&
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
    if (this.state === "STOPPING" && this.getActiveCycles().length === 0 &&
        this.getUnresolvedCycles().length === 0) {
      this.finishShutdown();
    } else if (this.state === "ERROR" && this.errorKind === "shutdown-timeout" &&
        this.getActiveCycles().length === 0 && this.getUnresolvedCycles().length === 0) {
      this.finishShutdown();
    } else {
      this.notifyShutdownWaiters();
    }
    return this.getStatus();
  }

  failShutdown(reason: string): ExecutionTrackerStatus {
    this.shutdownCompletionPending = false;
    if (this.state === "STOPPING") {
      this.clearTimeout();
      this.state = "ERROR";
      this.reason = reason;
      this.errorKind = "adapter-shutdown";
    } else if (this.state === "ERROR" && this.errorKind === "shutdown-timeout") {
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
    return {
      status,
      filledAmount: filledAmountDecimal.toString(),
      residualExposure: residualExposureDecimal.toString(),
      filledAmountDecimal,
      residualExposureDecimal,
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

  private matchesReconciliation(
    cycle: PairedExecutionCycle,
    buyLeg: ValidatedLegReconciliation,
    sellLeg: ValidatedLegReconciliation,
  ): boolean {
    return cycle.buyLeg.status === buyLeg.status &&
      cycle.buyLeg.filledAmount === buyLeg.filledAmount &&
      cycle.buyLeg.residualExposure === buyLeg.residualExposure &&
      cycle.sellLeg.status === sellLeg.status &&
      cycle.sellLeg.filledAmount === sellLeg.filledAmount &&
      cycle.sellLeg.residualExposure === sellLeg.residualExposure;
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
    };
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
