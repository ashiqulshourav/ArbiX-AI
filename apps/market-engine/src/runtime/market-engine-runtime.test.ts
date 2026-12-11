import { afterEach, describe, expect, it, vi } from "vitest";
import { discoverMarkets } from "../market/market-discovery.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { scanArbitrage } from "../arbitrage/arbitrage-scanner.js";
import { MultiCoinOrderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook } from "../orderbook/order-book.js";
import { MarketEngineRuntime } from "./market-engine-runtime.js";

const adapterStops = vi.hoisted(() => ({
  binance: vi.fn(),
  bybit: vi.fn(),
  okx: vi.fn(),
}));
const adapterStarts = vi.hoisted(() => ({
  binance: vi.fn(),
  bybit: vi.fn(),
  okx: vi.fn(),
}));

vi.mock("../market/market-discovery.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../market/market-discovery.js")>();
  return {
    ...actual,
    discoverMarkets: vi.fn(),
  };
});

vi.mock("../adapters/binance/binance-orderbook-client.js", () => ({
  BinanceOrderBookClient: class BinanceOrderBookClient {
    constructor(_markets: unknown[]) {}
    start(): void { adapterStarts.binance(); }
    async stop(): Promise<void> { await adapterStops.binance(); }
  },
}));

vi.mock("../adapters/bybit/bybit-orderbook-client.js", () => ({
  BybitOrderBookClient: class BybitOrderBookClient {
    constructor(_markets: unknown[]) {}
    start(): void { adapterStarts.bybit(); }
    async stop(): Promise<void> { await adapterStops.bybit(); }
  },
}));

vi.mock("../adapters/okx/okx-orderbook-client.js", () => ({
  OkxOrderBookClient: class OkxOrderBookClient {
    constructor(_markets: unknown[]) {}
    start(): void { adapterStarts.okx(); }
    async stop(): Promise<void> { await adapterStops.okx(); }
  },
}));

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
    failedExchanges: [],
  };
}

function sharedMarketDiscovery() {
  const markets = (["binance", "bybit", "okx"] as const).map((exchange) => ({
    exchange,
    symbol: "BTC/USDT",
    exchangeSymbol: "BTCUSDT",
    baseAsset: "BTC",
    quoteAsset: "USDT",
    priceTickSize: "0.01",
    quantityStepSize: "0.001",
    minQuantity: "0.001",
    minNotional: "5",
  }));
  return {
    markets,
    matchedMarkets: new Map([["BTC/USDT", markets]]),
    exchangeCounts: { binance: 1, bybit: 1, okx: 1 },
    failedExchanges: [],
  };
}

describe("MarketEngineRuntime lifecycle", () => {
  afterEach(() => {
    vi.mocked(discoverMarkets).mockReset();
    adapterStops.binance.mockReset();
    adapterStops.bybit.mockReset();
    adapterStops.okx.mockReset();
    adapterStarts.binance.mockReset();
    adapterStarts.bybit.mockReset();
    adapterStarts.okx.mockReset();
    vi.restoreAllMocks();
  });

  it("cancels startup safely when stop races with asynchronous discovery", async () => {
    const discovery = deferred<Awaited<ReturnType<typeof discoverMarkets>>>();
    vi.mocked(discoverMarkets).mockReturnValue(discovery.promise);
    const runtime = new MarketEngineRuntime({ symbols: [] });

    const startPromise = runtime.start();
    const stopPromise = runtime.stop();
    expect(runtime.getStatus().masterState).toBe("STOPPING");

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

  it("retains the previous metadata snapshot when restart discovery is partial", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();
    const previousMarkets = runtime.getMarkets();
    await runtime.stop();

    vi.mocked(discoverMarkets).mockResolvedValue({
      ...sharedMarketDiscovery(),
      markets: sharedMarketDiscovery().markets.filter(({ exchange }) => exchange !== "okx"),
      failedExchanges: ["okx"],
    });
    await expect(runtime.start()).rejects.toThrow(
      "Market metadata refresh failed for okx; retaining the previous complete metadata snapshot.",
    );
    expect(runtime.getMarkets()).toEqual(previousMarkets);
    expect(runtime.getStatus()).toMatchObject({
      masterState: "ERROR",
      startupError: expect.stringContaining("retaining the previous complete metadata snapshot"),
    });
  });

  it("does not replace complete metadata with a malformed refresh result", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();
    const previousMarkets = runtime.getMarkets();
    await runtime.stop();
    const incompleteDiscovery = sharedMarketDiscovery();
    incompleteDiscovery.markets = incompleteDiscovery.markets.map((market) =>
      market.exchange === "binance" ? { ...market, minNotional: "not-a-number" } : market,
    );
    vi.mocked(discoverMarkets).mockResolvedValue(incompleteDiscovery);

    await expect(runtime.start()).rejects.toThrow(
      "Market metadata refresh failed for binance; retaining the previous complete metadata snapshot.",
    );
    expect(runtime.getMarkets()).toEqual(previousMarkets);
    expect(runtime.getStatus().masterState).toBe("ERROR");
  });

  it("stops every adapter if one adapter fails during startup", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    adapterStarts.binance.mockImplementation(() => {
      throw new Error("binance startup failed");
    });
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });

    await expect(runtime.start()).rejects.toThrow("binance startup failed");

    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
    expect(runtime.getStatus()).toMatchObject({
      masterState: "ERROR",
      startupError: "binance startup failed",
      adapterShutdownFailures: [],
    });
    expect(runtime.getStatus().executionReady).toBe(false);
    expect(diagnostic).not.toHaveBeenCalled();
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

  it("includes per-leg paper residual exposure in runtime status", () => {
    const market: MappedMarket = {
      symbol: "BTC/USDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
      exchanges: {
        binance: {
          exchange: "binance", symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT",
          baseAsset: "BTC", quoteAsset: "USDT", priceTickSize: "0.01",
          quantityStepSize: "0.001", minQuantity: "0.001", minNotional: "5",
        },
        bybit: {
          exchange: "bybit", symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT",
          baseAsset: "BTC", quoteAsset: "USDT", priceTickSize: "0.01",
          quantityStepSize: "0.001", minQuantity: "0.001", minNotional: "5",
        },
      },
    };
    const manager = new MultiCoinOrderBookManager();
    const buyBook = new OrderBook();
    buyBook.loadSnapshot({ updateId: 1, bids: [{ price: "98", quantity: "2" }], asks: [{ price: "99", quantity: "2" }] });
    const sellBook = new OrderBook();
    sellBook.loadSnapshot({ updateId: 1, bids: [{ price: "102", quantity: "2" }], asks: [{ price: "103", quantity: "2" }] });
    manager.register("binance", market.symbol, buyBook);
    manager.register("bybit", market.symbol, sellBook);
    manager.setConnectionState("binance", market.symbol, "connected");
    manager.setConnectionState("bybit", market.symbol, "connected");
    const opportunity = scanArbitrage({
      markets: [market],
      quantities: { "BTC/USDT": "0.1" },
      manager,
      now: Date.now(),
    }).opportunities.find((item) => item.buyExchange === "binance" && item.sellExchange === "bybit");
    if (!opportunity) throw new Error("Expected a test opportunity.");

    const runtime = new MarketEngineRuntime({
      initialBalances: { binance: { USDT: "1000" }, bybit: { BTC: "2" }, okx: {} },
      capital: { globalMaxCapitalAllocation: "50", exchangeAllocations: { binance: "40", bybit: "10" } },
    });
    runtime.executionTracker.setStarting();
    runtime.executionTracker.setRunning();
    runtime.paperExecutor.execute(opportunity, market, {
      buy: { status: "partial", filledQuantity: "0.04" },
      sell: { status: "filled" },
    });

    expect(runtime.getStatus()).toMatchObject({
      mode: "paper-only",
      executionReady: false,
      paperExecutions: {
        unresolvedExecutionCount: 1,
        unresolvedExecutions: [{
          cycleId: "paired-1",
          buyLeg: { residualBaseExposure: "0", residualQuoteExposure: "5.94" },
          sellLeg: { residualBaseExposure: "0.06", residualQuoteExposure: "0" },
        }],
      },
    });
  });

  it("rejects capital limit reductions while executions are active or unresolved", () => {
    const runtime = new MarketEngineRuntime({ symbols: [] });
    runtime.executionTracker.setStarting();
    runtime.executionTracker.setRunning();
    const cycleId = runtime.executionTracker.beginCycle(
      "BTC/USDT",
      "binance",
      "bybit",
      "0.1",
    );
    if (!cycleId) throw new Error("Expected execution cycle to start.");
    const before = runtime.getCapitalStatus();

    expect(() => runtime.updateCapitalConfig({ globalMaxCapitalAllocation: "40" })).toThrow(
      "Capital limits cannot be reduced while executions are active or unresolved.",
    );
    expect(() => runtime.capitalManager.updateConfig({ globalMaxCapitalAllocation: "40" })).toThrow(
      "Capital limits cannot be reduced while executions are active or unresolved.",
    );
    expect(runtime.getCapitalStatus()).toEqual(before);

    runtime.executionTracker.reconcile(
      cycleId,
      { status: "unknown", filledAmount: "0.05", residualExposure: "0.05" },
      { status: "pending", filledAmount: "0", residualExposure: "0" },
    );
    expect(runtime.executionTracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(() => runtime.updateCapitalConfig({ globalMaxCapitalAllocation: "40" })).toThrow(
      "Capital limits cannot be reduced while executions are active or unresolved.",
    );
    expect(runtime.getCapitalStatus()).toEqual(before);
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

  it("stops every adapter and reports a failure when one adapter throws", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    adapterStops.binance.mockImplementation(() => { throw new Error("binance stop failed"); });
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();

    const status = await runtime.stop();

    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
    expect(status.state).toBe("ERROR");
    expect(runtime.getStatus()).toMatchObject({
      masterState: "ERROR",
      shutdownReason: "Adapter shutdown failed: BinanceOrderBookClient: binance stop failed",
      adapterShutdownFailures: [{
        adapter: "BinanceOrderBookClient",
        reason: "binance stop failed",
      }],
    });
    expect(runtime.getStatus().executionReady).toBe(false);
    expect(diagnostic).toHaveBeenCalledOnce();
    await expect(runtime.start()).rejects.toThrow("Bot cannot restart after an adapter shutdown failure.");
  });

  it("captures all adapter shutdown failures", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    adapterStops.bybit.mockImplementation(() => { throw new Error("bybit stop failed"); });
    adapterStops.okx.mockImplementation(() => { throw new Error("okx stop failed"); });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();

    const status = await runtime.stop();

    expect(status.state).toBe("ERROR");
    expect(runtime.getStatus().adapterShutdownFailures).toEqual([
      { adapter: "OkxOrderBookClient", reason: "okx stop failed" },
      { adapter: "BybitOrderBookClient", reason: "bybit stop failed" },
    ]);
    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
  });

  it("preserves an existing generic error when adapter shutdown also fails", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    adapterStops.bybit.mockImplementation(() => { throw new Error("bybit stop failed"); });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();
    runtime.executionTracker.setError("Original runtime failure.");

    const first = runtime.stop();
    const second = runtime.stop();
    expect(second).toBe(first);
    const status = await first;
    const repeated = await runtime.stop();

    expect(status.state).toBe("ERROR");
    expect(runtime.getStatus().shutdownReason).toBe("Original runtime failure.");
    expect(runtime.getStatus().adapterShutdownFailures).toEqual([
      { adapter: "BybitOrderBookClient", reason: "bybit stop failed" },
    ]);
    expect(repeated).toEqual(status);
    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
    await expect(runtime.start()).rejects.toThrow("Bot cannot restart after an adapter shutdown failure.");
  });

  it("shares one adapter shutdown across concurrent callers while cycles reconcile", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();
    const cycleId = runtime.executionTracker.beginCycle("BTC/USDT", "binance", "bybit", "0.1");
    if (!cycleId) throw new Error("Expected execution cycle to start.");

    const first = runtime.stop();
    const second = runtime.stop();
    expect(second).toBe(first);
    expect(adapterStops.binance).not.toHaveBeenCalled();
    expect(runtime.getStatus().masterState).toBe("STOPPING");

    runtime.executionTracker.reconcile(
      cycleId,
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
    );
    const results = await Promise.all([first, second]);

    expect(results[0].state).toBe("STOPPED");
    expect(results[1]).toEqual(results[0]);
    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
  });

  it("does not report STOPPED until every asynchronous adapter shutdown completes", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    const bybitClose = deferred<void>();
    adapterStops.bybit.mockReturnValue(bybitClose.promise);
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();

    const stopPromise = runtime.stop();
    await Promise.resolve();
    await Promise.resolve();

    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
    expect(runtime.getStatus().masterState).toBe("STOPPING");

    bybitClose.resolve();
    const status = await stopPromise;
    expect(status.state).toBe("STOPPED");
  });

  it("does not recover a timeout after adapter shutdown failure and late reconciliation", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
      adapterStops.binance.mockImplementation(() => { throw new Error("adapter remains open"); });
      vi.spyOn(console, "error").mockImplementation(() => {});
      const runtime = new MarketEngineRuntime({
        symbols: ["BTC"],
        gracefulShutdownTimeoutMs: 100,
      });
      await runtime.start();
      const cycleId = runtime.executionTracker.beginCycle("BTC/USDT", "binance", "bybit", "0.1");
      if (!cycleId) throw new Error("Expected execution cycle to start.");

      const stopPromise = runtime.stop();
      await vi.advanceTimersByTimeAsync(101);
      const stopped = await stopPromise;
      expect(stopped.state).toBe("ERROR");
      expect(runtime.getStatus().adapterShutdownFailures).toHaveLength(1);

      runtime.executionTracker.reconcile(
        cycleId,
        { status: "filled", filledAmount: "0.1", residualExposure: "0" },
        { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      );
      expect(runtime.getStatus().masterState).toBe("ERROR");
      await expect(runtime.start()).rejects.toThrow("Bot cannot restart after an adapter shutdown failure.");
    } finally {
      vi.useRealTimers();
    }
  });
});
