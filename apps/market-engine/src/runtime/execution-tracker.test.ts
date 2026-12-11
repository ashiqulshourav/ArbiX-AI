import { describe, expect, it, vi } from "vitest";
import { ExecutionTracker, type LegStatus } from "./execution-tracker.js";

const EXPECTED = "1.25";

function runningTracker(timeoutMs = 100): ExecutionTracker {
  const tracker = new ExecutionTracker(timeoutMs);
  tracker.setStarting();
  tracker.setRunning();
  return tracker;
}

function begin(tracker: ExecutionTracker, quantity = EXPECTED): string {
  const id = tracker.beginCycle("BTC/USDT", "binance", "bybit", quantity);
  if (!id) throw new Error("Expected tracker to accept a cycle.");
  return id;
}

function leg(
  status: LegStatus,
  filledAmount = EXPECTED,
  residualExposure = "0",
) {
  return { status, filledAmount, residualExposure };
}

describe("ExecutionTracker", () => {
  it("rejects STOPPED directly to RUNNING", () => {
    const tracker = new ExecutionTracker();
    expect(() => tracker.setRunning()).toThrow("Bot can only enter RUNNING from STARTING.");
    expect(tracker.getStatus().state).toBe("STOPPED");
  });

  it("rejects setStopped unless an initiated shutdown has no unsafe cycles", () => {
    const running = runningTracker();
    expect(() => running.setStopped()).toThrow("Bot can only enter STOPPED from STOPPING.");
    expect(running.getStatus().state).toBe("RUNNING");

    const stopping = runningTracker();
    begin(stopping);
    stopping.requestStop();
    expect(() => stopping.setStopped()).toThrow("Shutdown cannot complete while executions are active or unresolved.");
    expect(stopping.getStatus().state).toBe("STOPPING");

    const error = runningTracker();
    error.setError("runtime failure");
    expect(() => error.setStopped()).toThrow("Bot can only enter STOPPED from STOPPING.");
    expect(error.getStatus().state).toBe("ERROR");
  });

  it("does not complete a deferred shutdown before the external shutdown barrier", () => {
    const tracker = runningTracker();
    expect(tracker.requestStop({ deferCompletion: true }).state).toBe("STOPPING");
    expect(() => tracker.setStopped()).toThrow("Adapter shutdown completion has not been confirmed.");
    expect(tracker.getStatus().state).toBe("STOPPING");
    expect(tracker.completeShutdown().state).toBe("STOPPED");
  });

  it("rejects a generic error transition from STOPPED", () => {
    const tracker = new ExecutionTracker();
    expect(() => tracker.setError("unexpected")).toThrow("Bot cannot enter ERROR from STOPPED.");
    expect(tracker.getStatus().state).toBe("STOPPED");
  });

  it("accepts STARTING to RUNNING", () => {
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    expect(tracker.getStatus().state).toBe("RUNNING");
  });

  it("rejects STARTING from RUNNING and STOPPING", () => {
    const running = runningTracker();
    expect(() => running.setStarting()).toThrow();
    expect(running.getStatus().state).toBe("RUNNING");

    const stopping = runningTracker();
    begin(stopping);
    stopping.requestStop();
    expect(() => stopping.setStarting()).toThrow();
    expect(stopping.getStatus().state).toBe("STOPPING");
  });

  it.each(["RUNNING", "STOPPING", "ERROR"] as const)(
    "rejects %s directly to RUNNING",
    (state) => {
      const tracker = runningTracker();
      if (state === "STOPPING") {
        begin(tracker);
        tracker.requestStop();
      } else if (state === "ERROR") {
        tracker.setError("test failure");
      }
      expect(tracker.getStatus().state).toBe(state);
      expect(() => tracker.setRunning()).toThrow("Bot can only enter RUNNING from STARTING.");
      expect(tracker.getStatus().state).toBe(state);
    },
  );

  it("accepts a valid paired execution with exact quantities and zero residuals", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker, "1.250");

    const cycle = tracker.reconcile(cycleId, leg("filled"), leg("filled"));

    expect(cycle.expectedQuantity).toBe("1.25");
    expect(cycle.status).toBe("resolved");
    expect(cycle.reason).toBeNull();
    expect(tracker.getStatus()).toMatchObject({
      state: "RUNNING",
      activeExecutionCount: 0,
      unresolvedExecutionCount: 0,
      mode: "paper-only",
      executionReady: false,
    });
  });

  it("resolves confirmed zero fills idempotently and permits new work and safe shutdown", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(
      cycleId,
      { status: "zero", filledAmount: "0", residualExposure: "0" },
      { status: "zero", filledAmount: "0", residualExposure: "0" },
    );

    const resolved = tracker.resolveZeroFillCycle(cycleId, false);
    expect(resolved).toMatchObject({ status: "resolved", resolution: "zero-fill" });
    expect(tracker.resolveZeroFillCycle(cycleId, false)).toEqual(resolved);
    expect(tracker.getStatus()).toMatchObject({ activeExecutionCount: 0, unresolvedExecutionCount: 0 });
    expect(tracker.canAcceptExecution()).toBe(true);

    const nextCycle = begin(tracker, "1");
    tracker.reconcile(nextCycle, leg("filled", "1"), leg("filled", "1"));
    expect(tracker.requestStop().state).toBe("STOPPED");
    expect(tracker.canRestartSafely()).toBe(true);
  });

  it("does not resolve zero fills when wallet changes were committed", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(
      cycleId,
      { status: "zero", filledAmount: "0", residualExposure: "0" },
      { status: "zero", filledAmount: "0", residualExposure: "0" },
    );

    expect(() => tracker.resolveZeroFillCycle(cycleId, true)).toThrow(
      "Zero-fill resolution requires two confirmed zero fills and no wallet changes.",
    );
    expect(tracker.getStatus().unresolvedExecutions[0]?.status).toBe("unresolved");
  });

  it("validates recovery wallet changes and records a recovery exactly once", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker, "0.1");
    tracker.reconcile(
      cycleId,
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      { status: "zero", filledAmount: "0", residualExposure: "0.1" },
    );
    const recovery = {
      recoveryId: "tracker-recovery-1",
      exchange: "binance",
      side: "sell" as const,
      baseAsset: "BTC",
      quoteAsset: "USDT",
      quantity: "0.1",
      price: "98",
      quoteAmount: "9.8",
      feeAsset: "USDT",
      feeAmount: "0.0098",
      feeQuoteValue: "0.0098",
      residualBaseExposure: "0",
      walletBalancesBefore: { BTC: "0.1", USDT: "990.1" },
      walletBalancesAfter: { BTC: "0", USDT: "999.8902" },
      committed: true,
      reason: null,
      timestamp: Date.now(),
    };

    expect(() => tracker.recordRecovery(cycleId, {
      ...recovery,
      walletBalancesAfter: { BTC: "0.01", USDT: "999.8902" },
    })).toThrow("Recovery wallet balances do not match the committed paper transaction.");
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);

    const resolved = tracker.recordRecovery(cycleId, recovery);
    expect(resolved).toMatchObject({ status: "resolved", resolution: "recovered" });
    expect(resolved.recoveryTransactions).toHaveLength(1);
    expect(tracker.recordRecovery(cycleId, recovery).recoveryTransactions).toHaveLength(1);
  });

  it.each([
    ["both filled with residual exposure", leg("filled", EXPECTED, "0.01"), leg("filled")],
    ["mismatched fills", leg("filled", "1.2"), leg("filled")],
    ["filled amount above expected", leg("filled", "1.26"), leg("filled")],
    ["partial fill reported as filled", leg("filled", "0.5"), leg("filled")],
    ["failed leg", leg("filled"), leg("failed", "0", "0.25")],
    ["unknown leg", leg("unknown", "0.5", "0.75"), leg("filled")],
  ] as const)("keeps %s unresolved", (_name, buy, sell) => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);

    const cycle = tracker.reconcile(cycleId, buy, sell);

    expect(cycle.status).toBe("unresolved");
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(tracker.canRestartSafely()).toBe(false);
  });

  it("keeps pending legs active while reconciliation is still in progress", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);

    const cycle = tracker.reconcile(
      cycleId,
      leg("pending", "0.5", "0.75"),
      leg("pending", "0", "0"),
    );

    expect(cycle.status).toBe("active");
    expect(tracker.getStatus().activeExecutionCount).toBe(1);
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
  });

  it("keeps partial fills unresolved and accepts only monotonic partial recovery", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    const first = tracker.reconcile(
      cycleId,
      { status: "partial", filledAmount: "0.4", residualExposure: "0.85" },
      leg("pending", "0", EXPECTED),
    );
    expect(first.status).toBe("unresolved");
    expect(tracker.beginCycle("ETH/USDT", "binance", "okx", "1")).toBeNull();

    const recovered = tracker.reconcile(
      cycleId,
      { status: "partial", filledAmount: "0.8", residualExposure: "0.45" },
      leg("pending", "0", EXPECTED),
    );
    expect(recovered.buyLeg.filledAmount).toBe("0.8");
    expect(recovered.status).toBe("unresolved");
  });

  it("does not allow a zero-fill leg to become filled later", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(
      cycleId,
      { status: "zero", filledAmount: "0", residualExposure: EXPECTED },
      leg("pending", "0", EXPECTED),
    );
    const before = tracker.getStatus();

    expect(() => tracker.reconcile(cycleId, leg("filled"), leg("filled"))).toThrow();
    expect(tracker.getStatus()).toEqual(before);
  });

  it.each([
    ["negative filled amount", leg("filled", "-1"), leg("filled")],
    ["negative residual exposure", leg("filled", EXPECTED, "-0.1"), leg("filled")],
    ["NaN filled amount", leg("filled", "NaN"), leg("filled")],
    ["Infinity residual exposure", leg("filled", EXPECTED, "Infinity"), leg("filled")],
    ["malformed decimal", leg("filled", "1.2.3"), leg("filled")],
    ["missing filled amount", { status: "filled", residualExposure: "0" }, leg("filled")],
    ["missing residual exposure", { status: "filled", filledAmount: EXPECTED }, leg("filled")],
    ["missing status", { filledAmount: EXPECTED, residualExposure: "0" }, leg("filled")],
    ["invalid status", { status: "complete", filledAmount: EXPECTED, residualExposure: "0" }, leg("filled")],
    ["numeric instead of decimal string", { status: "filled", filledAmount: 1, residualExposure: "0" }, leg("filled")],
  ] as const)("rejects %s without changing cycle state", (_name, buy, sell) => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    const before = tracker.getStatus();

    expect(() => tracker.reconcile(cycleId, buy, sell)).toThrow();
    expect(tracker.getStatus()).toEqual(before);
    expect(tracker.getStatus().activeExecutionCount).toBe(1);
  });

  it("rejects an invalid expected quantity", () => {
    const tracker = runningTracker();
    for (const quantity of ["0", "-1", "NaN", "Infinity", "bad", ""]) {
      expect(() => tracker.beginCycle("BTC/USDT", "binance", "bybit", quantity)).toThrow();
    }
    expect(tracker.getStatus().activeExecutionCount).toBe(0);
  });

  it("allows identical reconciliation to be repeated safely", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    const first = tracker.reconcile(cycleId, leg("filled"), leg("filled"));

    expect(tracker.reconcile(cycleId, leg("filled"), leg("filled"))).toEqual(first);
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
  });

  it("does not allow contradictory reconciliation to overwrite a resolved cycle", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    const resolved = tracker.reconcile(cycleId, leg("filled"), leg("filled"));

    expect(() => tracker.reconcile(cycleId, leg("filled"), leg("failed", "0", "1"))).toThrow(
      "Resolved execution cannot be overwritten by contradictory reconciliation.",
    );
    expect(tracker.reconcile(cycleId, leg("filled"), leg("filled"))).toEqual(resolved);
  });

  it("does not corrupt a prior unresolved result when later input is invalid", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    const unresolved = tracker.reconcile(cycleId, leg("filled", "0.5"), leg("failed", "0"));

    expect(() => tracker.reconcile(cycleId, leg("filled", "NaN"), leg("filled"))).toThrow();
    expect(tracker.getStatus().unresolvedExecutions[0]).toEqual(unresolved);
  });

  it("allows unresolved execution to become resolved only with a complete valid result", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(cycleId, leg("unknown", "0.5", "0.75"), leg("pending", "0", "0"));

    expect(tracker.reconcile(cycleId, leg("filled"), leg("filled")).status).toBe("resolved");
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
  });

  it.each([
    ["filled to pending", leg("pending")],
    ["filled to failed", leg("failed", EXPECTED)],
  ] as const)("rejects %s leg transitions", (_name, incomingBuy) => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(cycleId, leg("filled"), leg("pending", "0", "0"));
    const before = tracker.getStatus();

    expect(() => tracker.reconcile(cycleId, incomingBuy, leg("pending", "0", "0"))).toThrow();
    expect(tracker.getStatus()).toEqual(before);
  });

  it("rejects failed to filled and preserves unresolved leg results", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(cycleId, leg("failed", "0", "0.5"), leg("pending", "0", "0"));
    const before = tracker.getStatus();

    expect(() => tracker.reconcile(cycleId, leg("filled"), leg("pending", "0", "0"))).toThrow();
    expect(tracker.getStatus()).toEqual(before);
  });

  it("recovers an unknown leg through valid reconciliation", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(cycleId, leg("unknown", "0", EXPECTED), leg("pending", "0", "0"));
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);

    const recovered = tracker.reconcile(cycleId, leg("filled"), leg("filled"));
    expect(recovered.status).toBe("resolved");
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
  });

  it("validates both leg transitions before mutating either leg", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(cycleId, leg("pending", "0.5", "0.75"), leg("failed", "0", "1"));
    const before = tracker.getStatus();

    expect(() => tracker.reconcile(cycleId, leg("filled"), leg("filled"))).toThrow();
    expect(tracker.getStatus()).toEqual(before);
  });

  it("rejects decreasing cumulative fills without changing either leg", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(cycleId, leg("pending", "0.6", "0.65"), leg("pending", "0.4", "0.85"));
    const before = tracker.getStatus();

    expect(() => tracker.reconcile(
      cycleId,
      leg("pending", "0.5", "0.75"),
      leg("pending", "0.8", "0.45"),
    )).toThrow("Cumulative filled amount cannot decrease during reconciliation.");
    expect(tracker.getStatus()).toEqual(before);
  });

  it("rejects decreasing fills while recovering an unknown leg", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(cycleId, leg("unknown", "0.8", "0.45"), leg("pending", "0", "0"));
    const before = tracker.getStatus();

    expect(() => tracker.reconcile(cycleId, leg("filled", "0.7", "0"), leg("filled"))).toThrow();
    expect(tracker.getStatus()).toEqual(before);
  });

  it("keeps overfill on a pending leg unresolved and visible", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);

    const cycle = tracker.reconcile(cycleId, leg("pending", "1.3", "0"), leg("pending", "0", "0"));
    expect(cycle.status).toBe("unresolved");
    expect(cycle.buyLeg.filledAmount).toBe("1.3");
    expect(tracker.getStatus().unresolvedExecutions[0].buyLeg.filledAmount).toBe("1.3");
  });

  it("keeps an overfilled terminal leg unresolved with its amount preserved", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);

    const cycle = tracker.reconcile(cycleId, leg("filled", "1.3"), leg("filled"));
    expect(cycle.status).toBe("unresolved");
    expect(cycle.buyLeg.filledAmount).toBe("1.3");
  });

  it("allows exact quantity recovery from unknown when cumulative fills do not decrease", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(cycleId, leg("unknown", "0.7", "0.55"), leg("pending", "0", "0"));

    const cycle = tracker.reconcile(cycleId, leg("filled", EXPECTED, "0"), leg("filled"));
    expect(cycle.status).toBe("resolved");
    expect(cycle.buyLeg.filledAmount).toBe(EXPECTED);
  });

  it("blocks new cycles after STOPPING and STOPPED", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    expect(tracker.requestStop().state).toBe("STOPPING");
    expect(tracker.beginCycle("ETH/USDT", "binance", "okx", "1")).toBeNull();
    tracker.reconcile(cycleId, leg("filled"), leg("filled"));
    expect(tracker.getStatus().state).toBe("STOPPED");
    expect(tracker.beginCycle("ETH/USDT", "binance", "okx", "1")).toBeNull();
  });

  it("keeps active cycles visible and blocks shutdown until they reconcile", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);

    const stopping = tracker.requestStop();
    expect(stopping.state).toBe("STOPPING");
    expect(stopping.activeExecutionCount).toBe(1);
    expect(stopping.unresolvedExecutionCount).toBe(0);
    expect(tracker.canRestartSafely()).toBe(false);

    const after = tracker.reconcile(cycleId, leg("filled"), leg("filled"));
    expect(after.status).toBe("resolved");
    expect(tracker.getStatus().state).toBe("STOPPED");
    expect(tracker.canRestartSafely()).toBe(true);
  });

  it("blocks safe restart while a cycle remains unresolved", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.reconcile(cycleId, leg("filled", "0.5"), leg("failed", "0"));

    expect(tracker.requestStop().state).toBe("ERROR");
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(tracker.canRestartSafely()).toBe(false);
    expect(() => tracker.setStarting()).toThrow();
  });

  it("enters ERROR on timeout and retains active execution details", () => {
    vi.useFakeTimers();
    try {
      const tracker = runningTracker(100);
      begin(tracker);
      tracker.requestStop();
      vi.advanceTimersByTime(101);

      expect(tracker.getStatus()).toMatchObject({
        state: "ERROR",
        reason: "Graceful shutdown timed out with unresolved active execution.",
        activeExecutionCount: 1,
        unresolvedExecutionCount: 0,
      });
      expect(tracker.canRestartSafely()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not hide unsafe late reconciliation after timeout", () => {
    vi.useFakeTimers();
    try {
      const tracker = runningTracker(100);
      const cycleId = begin(tracker);
      tracker.requestStop();
      vi.advanceTimersByTime(101);

      tracker.reconcile(cycleId, leg("filled", "0.5"), leg("failed", "0", "0.75"));
      expect(tracker.getStatus()).toMatchObject({
        state: "ERROR",
        activeExecutionCount: 0,
        unresolvedExecutionCount: 1,
      });
      expect(tracker.canRestartSafely()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps ERROR after repeated stop requests following a timeout", () => {
    vi.useFakeTimers();
    try {
      const tracker = runningTracker(100);
      begin(tracker);
      tracker.requestStop();
      vi.advanceTimersByTime(101);
      const timedOut = tracker.getStatus();

      expect(tracker.requestStop()).toEqual(timedOut);
      expect(tracker.getStatus().state).toBe("ERROR");
      expect(tracker.canRestartSafely()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not clear a generic runtime error when stop is requested or cycles reconcile", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    tracker.setError("Unexpected runtime failure.");
    const errorStatus = tracker.getStatus();

    expect(tracker.requestStop()).toEqual(errorStatus);
    tracker.reconcile(cycleId, leg("filled"), leg("filled"));
    expect(tracker.getStatus().state).toBe("ERROR");
    expect(tracker.getStatus().reason).toBe("Unexpected runtime failure.");
    expect(tracker.canRestartSafely()).toBe(false);
    expect(() => tracker.setStarting()).toThrow();
  });

  it("allows late reconciliation to stop only after both legs are safely resolved", () => {
    vi.useFakeTimers();
    try {
      const tracker = runningTracker(100);
      const cycleId = begin(tracker);
      tracker.requestStop();
      vi.advanceTimersByTime(101);

      tracker.reconcile(cycleId, leg("filled"), leg("filled"));
      expect(tracker.getStatus().state).toBe("STOPPED");
      expect(tracker.canRestartSafely()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not recover a shutdown timeout until every affected cycle is resolved", () => {
    vi.useFakeTimers();
    try {
      const tracker = runningTracker(100);
      const firstId = begin(tracker, "1");
      const secondId = tracker.beginCycle("ETH/USDT", "okx", "bybit", "2");
      if (!secondId) throw new Error("Expected second cycle to start.");
      tracker.requestStop();
      vi.advanceTimersByTime(101);

      tracker.reconcile(firstId, leg("filled", "1"), leg("filled", "1"));
      expect(tracker.getStatus().state).toBe("ERROR");
      expect(tracker.getStatus().activeExecutionCount).toBe(1);

      tracker.reconcile(secondId, leg("filled", "2"), leg("filled", "2"));
      expect(tracker.getStatus().state).toBe("STOPPED");
      expect(tracker.canRestartSafely()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tracks and reconciles multiple simultaneous cycles independently", () => {
    const tracker = runningTracker();
    const firstId = begin(tracker, "1");
    const secondId = tracker.beginCycle("ETH/USDT", "okx", "bybit", "2");
    if (!secondId) throw new Error("Expected second cycle to start.");

    tracker.requestStop();
    expect(tracker.getStatus().activeExecutionCount).toBe(2);
    tracker.reconcile(firstId, leg("filled", "1"), leg("filled", "1"));
    expect(tracker.getStatus().activeExecutionCount).toBe(1);
    expect(tracker.getStatus().state).toBe("STOPPING");
    tracker.reconcile(secondId, leg("filled", "2"), leg("filled", "2"));
    expect(tracker.getStatus()).toMatchObject({
      state: "STOPPED",
      activeExecutionCount: 0,
      unresolvedExecutionCount: 0,
    });
  });

  it("exposes detached details for every active cycle", () => {
    const tracker = runningTracker();
    const firstId = begin(tracker, "1");
    const secondId = tracker.beginCycle("ETH/USDT", "okx", "binance", "2");
    if (!secondId) throw new Error("Expected second cycle to start.");
    tracker.reconcile(firstId, leg("pending", "0.4", "0.6"), leg("pending", "0.2", "0.8"));

    const status = tracker.getStatus();
    expect(status.activeExecutions).toHaveLength(2);
    expect(status.activeExecutions[0]).toMatchObject({
      id: firstId,
      symbol: "BTC/USDT",
      expectedQuantity: "1",
      buyLeg: { exchange: "binance", status: "pending", filledAmount: "0.4", residualExposure: "0.6" },
      sellLeg: { exchange: "bybit", status: "pending", filledAmount: "0.2", residualExposure: "0.8" },
      status: "active",
    });
    expect(status.activeExecutions[1]).toMatchObject({
      id: secondId,
      symbol: "ETH/USDT",
      expectedQuantity: "2",
      status: "active",
    });

    Object.assign(status.activeExecutions[0].buyLeg, { filledAmount: "999" });
    expect(tracker.getStatus().activeExecutions[0].buyLeg.filledAmount).toBe("0.4");
  });

  it("returns detached status and reconciliation objects", () => {
    const tracker = runningTracker();
    const cycleId = begin(tracker);
    const result = tracker.reconcile(cycleId, leg("filled", "0.5"), leg("failed", "0"));
    Object.assign(result.buyLeg, { filledAmount: "999" });

    const status = tracker.getStatus();
    Object.assign(status.unresolvedExecutions[0].sellLeg, { residualExposure: "999" });
    expect(tracker.getStatus().unresolvedExecutions[0]).toMatchObject({
      buyLeg: { filledAmount: "0.5" },
      sellLeg: { residualExposure: "0" },
    });
  });

  it("reports paper-only status and keeps executionReady false", () => {
    const tracker = runningTracker();
    expect(tracker.getStatus()).toMatchObject({
      state: "RUNNING",
      reason: null,
      activeExecutionCount: 0,
      unresolvedExecutionCount: 0,
      unresolvedExecutions: [],
      mode: "paper-only",
      executionReady: false,
    });
  });
});
