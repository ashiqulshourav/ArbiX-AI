export type MasterBotState = "STOPPED" | "STARTING" | "RUNNING" | "STOPPING" | "ERROR";
export type LegStatus = "pending" | "filled" | "failed" | "unknown";

export interface PairedLegStatus {
  readonly exchange: string;
  readonly status: LegStatus;
  readonly filledAmount: string;
  readonly residualExposure: string;
}

export interface PairedExecutionCycle {
  readonly id: string;
  readonly symbol: string;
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
  readonly unresolvedExecutionCount: number;
  readonly unresolvedExecutions: PairedExecutionCycle[];
  readonly mode: "paper-only";
  readonly executionReady: false;
}

export class ExecutionTracker {
  private state: MasterBotState = "STOPPED";
  private reason: string | null = null;
  private nextCycleId = 1;
  private timeout: NodeJS.Timeout | null = null;
  private readonly cycles = new Map<string, PairedExecutionCycle>();
  private readonly timeoutMs: number;

  constructor(timeoutMs = 30_000) {
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
      throw new Error("Invalid graceful shutdown timeout.");
    }
    this.timeoutMs = timeoutMs;
  }

  setStarting(): void {
    this.state = "STARTING";
    this.reason = null;
  }

  setRunning(): void {
    this.state = "RUNNING";
    this.reason = null;
  }

  setStopped(): void {
    if (this.getUnresolvedCycles().length > 0) {
      this.state = "ERROR";
      this.reason = "Shutdown blocked by unresolved paired execution.";
      return;
    }
    this.clearTimeout();
    this.state = "STOPPED";
    this.reason = null;
  }

  setError(reason: string): void {
    this.clearTimeout();
    this.state = "ERROR";
    this.reason = reason;
  }

  canAcceptExecution(): boolean {
    return this.state === "RUNNING";
  }

  beginCycle(symbol: string, buyExchange: string, sellExchange: string): string | null {
    if (!this.canAcceptExecution()) return null;
    const id = `paired-${this.nextCycleId++}`;
    this.cycles.set(id, {
      id,
      symbol,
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
    buyLeg: { status: LegStatus; filledAmount: string; residualExposure: string },
    sellLeg: { status: LegStatus; filledAmount: string; residualExposure: string },
  ): PairedExecutionCycle {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error("Paired execution cycle not found.");

    const buyFilled = buyLeg.status === "filled";
    const sellFilled = sellLeg.status === "filled";
    const resolved = buyFilled && sellFilled;
    const reason = resolved
      ? null
      : "Paired execution incomplete, failed, unknown, or retaining residual exposure.";

    const reconciled: PairedExecutionCycle = {
      ...cycle,
      buyLeg: { ...cycle.buyLeg, ...buyLeg },
      sellLeg: { ...cycle.sellLeg, ...sellLeg },
      status: resolved ? "resolved" : "unresolved",
      reason,
    };
    this.cycles.set(cycleId, reconciled);

    if ((this.state === "STOPPING" || this.state === "ERROR") &&
        this.getActiveCycles().length === 0 &&
        this.getUnresolvedCycles().length === 0) {
      this.setStopped();
    }
    return reconciled;
  }

  requestStop(): ExecutionTrackerStatus {
    if (this.state === "STOPPING") return this.getStatus();
    if (this.state === "STOPPED") return this.getStatus();
    if (this.getUnresolvedCycles().length > 0) {
      this.state = "ERROR";
      this.reason = "Shutdown blocked by unresolved paired execution.";
      return this.getStatus();
    }
    if (this.getActiveCycles().length === 0) {
      this.clearTimeout();
      this.state = "STOPPED";
      this.reason = null;
      return this.getStatus();
    }

    this.state = "STOPPING";
    this.reason = "Waiting for active paired execution cycles to reconcile.";
    this.timeout = setTimeout(() => {
      if (this.state !== "STOPPING") return;
      this.state = "ERROR";
      this.reason = "Graceful shutdown timed out with unresolved active execution.";
    }, this.timeoutMs);
    return this.getStatus();
  }

  getStatus(): ExecutionTrackerStatus {
    const unresolved = this.getUnresolvedCycles();
    return {
      state: this.state,
      reason: this.reason,
      activeExecutionCount: this.getActiveCycles().length,
      unresolvedExecutionCount: unresolved.length,
      unresolvedExecutions: unresolved.map((cycle) => ({
        ...cycle,
        buyLeg: { ...cycle.buyLeg },
        sellLeg: { ...cycle.sellLeg },
      })),
      mode: "paper-only",
      executionReady: false,
    };
  }

  canRestartSafely(): boolean {
    return this.state === "STOPPED" && this.getUnresolvedCycles().length === 0;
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
