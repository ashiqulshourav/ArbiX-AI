import { afterEach, describe, expect, it, vi } from "vitest";
import { discoverMarkets } from "../market/market-discovery.js";
import { MarketEngineRuntime } from "./market-engine-runtime.js";

vi.mock("../market/market-discovery.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../market/market-discovery.js")>();
  return {
    ...actual,
    discoverMarkets: vi.fn(),
  };
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function emptyDiscovery() {
  return {
    markets: [],
    matchedMarkets: new Map(),
    exchangeCounts: { binance: 0, bybit: 0, okx: 0 },
  };
}

describe("MarketEngineRuntime lifecycle", () => {
  afterEach(() => {
    vi.mocked(discoverMarkets).mockReset();
  });

  it("cancels startup safely when stop races with asynchronous discovery", async () => {
    const discovery = deferred<Awaited<ReturnType<typeof discoverMarkets>>>();
    vi.mocked(discoverMarkets).mockReturnValue(discovery.promise);
    const runtime = new MarketEngineRuntime({ symbols: [] });

    const startPromise = runtime.start();
    const stopPromise = runtime.stop();
    expect(runtime.getStatus().masterState).toBe("STOPPED");

    discovery.resolve(emptyDiscovery());
    await expect(startPromise).rejects.toThrow("Runtime startup was cancelled by a stop request.");
    const status = await stopPromise;

    expect(status.state).toBe("STOPPED");
    expect(runtime.getStatus()).toMatchObject({
      masterState: "STOPPED",
      startedAt: null,
      adapters: { configured: 0 },
      executionReady: false,
    });
  });

  it("waits for active cycles before completing runtime shutdown", async () => {
    const runtime = new MarketEngineRuntime({ symbols: [] });
    const tracker = runtime.executionTracker;
    tracker.setStarting();
    tracker.setRunning();
    const cycleId = tracker.beginCycle("BTC/USDT", "binance", "bybit", "0.1");
    if (!cycleId) throw new Error("Expected execution cycle to start.");

    const stopPromise = runtime.stop();
    expect(runtime.getStatus().masterState).toBe("STOPPING");
    let stopCompleted = false;
    void stopPromise.then(() => { stopCompleted = true; });
    await Promise.resolve();
    expect(stopCompleted).toBe(false);

    tracker.reconcile(
      cycleId,
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
    );
    const status = await stopPromise;

    expect(status.state).toBe("STOPPED");
    expect(runtime.getStatus().activeExecutions).toEqual([]);
  });

  it("returns ERROR instead of success when runtime shutdown times out", async () => {
    vi.useFakeTimers();
    try {
      const runtime = new MarketEngineRuntime({
        symbols: [],
        gracefulShutdownTimeoutMs: 100,
      });
      runtime.executionTracker.setStarting();
      runtime.executionTracker.setRunning();
      const cycleId = runtime.executionTracker.beginCycle(
        "BTC/USDT",
        "binance",
        "bybit",
        "0.1",
      );
      if (!cycleId) throw new Error("Expected execution cycle to start.");

      const stopPromise = runtime.stop();
      runtime.executionTracker.reconcile(
        cycleId,
        { status: "failed", filledAmount: "0", residualExposure: "0.1" },
        { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      );
      await vi.advanceTimersByTimeAsync(101);
      const status = await stopPromise;

      expect(status.state).toBe("ERROR");
      expect(status.unresolvedExecutionCount).toBe(1);
      expect(runtime.getStatus()).toMatchObject({
        masterState: "ERROR",
        unresolvedExecutionCount: 1,
        executionReady: false,
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
