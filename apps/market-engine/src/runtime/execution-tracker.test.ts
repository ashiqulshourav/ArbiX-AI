import { describe, expect, it, vi } from "vitest";
import { ExecutionTracker } from "./execution-tracker.js";

describe("ExecutionTracker", () => {
  it("stops immediately with no active execution", () => {
    const tracker = new ExecutionTracker(100);
    tracker.setRunning();
    const status = tracker.requestStop();
    expect(status.state).toBe("STOPPED");
  });

  it("accepts no new cycle after stop and reconciles successful paired execution", () => {
    const tracker = new ExecutionTracker(100);
    tracker.setRunning();
    const cycleId = tracker.beginCycle("BTC/USDT", "binance", "bybit")!;
    tracker.requestStop();
    expect(tracker.beginCycle("ETH/USDT", "binance", "okx")).toBeNull();

    const result = tracker.reconcile(
      cycleId,
      { status: "filled", filledAmount: "1", residualExposure: "0" },
      { status: "filled", filledAmount: "1", residualExposure: "0" },
    );
    expect(result.status).toBe("resolved");
    expect(tracker.getStatus().state).toBe("STOPPED");
  });

  it("reports partial, failed, and residual execution", () => {
    const tracker = new ExecutionTracker(100);
    tracker.setRunning();
    const cycleId = tracker.beginCycle("BTC/USDT", "binance", "bybit")!;
    tracker.requestStop();
    tracker.reconcile(
      cycleId,
      { status: "filled", filledAmount: "1", residualExposure: "0" },
      { status: "failed", filledAmount: "0", residualExposure: "10" },
    );
    const status = tracker.getStatus();
    expect(status.state).toBe("STOPPING");
    expect(status.unresolvedExecutionCount).toBe(1);
    expect(status.unresolvedExecutions[0].sellLeg.residualExposure).toBe("10");
  });

  it("enters error on timeout and repeated stop remains idempotent", () => {
    vi.useFakeTimers();
    const tracker = new ExecutionTracker(100);
    tracker.setRunning();
    tracker.beginCycle("BTC/USDT", "binance", "bybit");
    const first = tracker.requestStop();
    const repeated = tracker.requestStop();
    expect(repeated.state).toBe(first.state);
    vi.advanceTimersByTime(101);
    expect(tracker.getStatus().state).toBe("ERROR");
    vi.useRealTimers();
  });

  it("allows restart only after safe shutdown", () => {
    const tracker = new ExecutionTracker(100);
    tracker.setRunning();
    tracker.requestStop();
    expect(tracker.canRestartSafely()).toBe(true);
    tracker.setStarting();
    tracker.setRunning();
    expect(tracker.canAcceptExecution()).toBe(true);
  });
});
