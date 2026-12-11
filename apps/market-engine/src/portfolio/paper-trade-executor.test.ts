import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArbitrageOpportunity } from "../arbitrage/arbitrage-scanner.js";
import { scanArbitrage } from "../arbitrage/arbitrage-scanner.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { MultiCoinOrderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook } from "../orderbook/order-book.js";
import type { RiskManagerConfig } from "../risk/risk-manager.js";
import { RiskManager } from "../risk/risk-manager.js";
import { PaperTradeExecutor } from "./paper-trade-executor.js";
import { VirtualWallet } from "./virtual-wallet.js";
import { CapitalAllocationManager } from "./capital-allocation-manager.js";
import { ExecutionTracker } from "../runtime/execution-tracker.js";

const SYMBOL = "BTC/USDT";

function createMarket(): MappedMarket {
  return {
    symbol: SYMBOL,
    baseAsset: "BTC",
    quoteAsset: "USDT",
    exchanges: {
      binance: {
        exchange: "binance",
        symbol: SYMBOL,
        exchangeSymbol: "BTCUSDT",
        baseAsset: "BTC",
        quoteAsset: "USDT",
        priceTickSize: "0.01",
        quantityStepSize: "0.001",
        minQuantity: "0.001",
        minNotional: "5",
      },
      bybit: {
        exchange: "bybit",
        symbol: SYMBOL,
        exchangeSymbol: "BTCUSDT",
        baseAsset: "BTC",
        quoteAsset: "USDT",
        priceTickSize: "0.01",
        quantityStepSize: "0.001",
        minQuantity: "0.001",
        minNotional: "5",
      },
    },
  };
}

function createBook(bid: string, ask: string): OrderBook {
  const book = new OrderBook();

  book.loadSnapshot({
    updateId: 1,
    bids: [{ price: bid, quantity: "2" }],
    asks: [{ price: ask, quantity: "2" }],
  });

  return book;
}

function createOpportunity(market: MappedMarket, quantity = "1"): ArbitrageOpportunity {
  const manager = new MultiCoinOrderBookManager();

  manager.register("binance", SYMBOL, createBook("98", "99"));

  manager.register("bybit", SYMBOL, createBook("102", "103"));

  manager.setConnectionState("binance", SYMBOL, "connected");
  manager.setConnectionState("bybit", SYMBOL, "connected");

  const result = scanArbitrage({
    markets: [market],
    quantities: {
      [SYMBOL]: quantity,
    },
    manager,
    now: Date.now() + 1000,
  });

  const opportunity = result.opportunities.find(
    (item) => item.buyExchange === "binance" && item.sellExchange === "bybit",
  );

  if (!opportunity) {
    throw new Error("Test opportunity could not be created.");
  }

  return opportunity;
}

function createWallet(): VirtualWallet {
  return new VirtualWallet({
    binance: {
      USDT: "1000",
    },
    bybit: {
      BTC: "2",
    },
  });
}

function createRiskManager(
  overrides: Partial<RiskManagerConfig> = {},
): RiskManager {
  return new RiskManager({
    maxTradeExposure: "500",
    maxDailyLoss: "100",
    minNetProfit: "1",
    maxConsecutiveFailedTrades: 3,
    ...overrides,
  });
}

describe("PaperTradeExecutor", () => {
  let market: MappedMarket;
  let opportunity: ArbitrageOpportunity;
  let wallet: VirtualWallet;
  let executor: PaperTradeExecutor;

  beforeEach(() => {
    market = createMarket();
    opportunity = createOpportunity(market);
    wallet = createWallet();
    executor = new PaperTradeExecutor(wallet);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects paper execution when capital or master state would be exceeded", () => {
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "40", bybit: "10" },
    });
    const tracker = new ExecutionTracker(100);
    tracker.setStarting();
    tracker.setRunning();
    executor = new PaperTradeExecutor(wallet, undefined, capital, tracker);

    const result = executor.execute(opportunity, market);
    expect(result.success).toBe(false);
    expect(executor.getTrades()).toHaveLength(0);

    tracker.requestStop();
    const stoppedResult = executor.execute(opportunity, market);
    expect(stoppedResult.success).toBe(false);
  });

  it("executes a profitable paper trade", () => {
    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(true);

    if (!result.success) return;

    expect(result.trade.symbol).toBe(SYMBOL);
    expect(result.trade.buyExchange).toBe("binance");
    expect(result.trade.sellExchange).toBe("bybit");
    expect(result.trade.quantity).toBe("1");
    expect(result.trade.netProfit).toBe("2.799");
    expect(result.trade.executionReady).toBe(false);
  });

  it("updates both exchange balances correctly", () => {
    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(true);

    expect(wallet.getBalance("binance", "USDT")).toBe("900.901");
    expect(wallet.getBalance("binance", "BTC")).toBe("1");

    expect(wallet.getBalance("bybit", "BTC")).toBe("1");
    expect(wallet.getBalance("bybit", "USDT")).toBe("101.898");
  });

  it("calculates buy and sell fees correctly", () => {
    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(true);

    if (!result.success) return;

    expect(result.trade.buyFee).toBe("0.099");
    expect(result.trade.sellFee).toBe("0.102");
    expect(result.trade.totalFees).toBe("0.201");
    expect(result.trade.netProfit).toBe("2.799");
  });

  it("records estimated fee verification status", () => {
    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(true);

    if (!result.success) return;

    expect(result.trade.feeVerification).toBe("estimated");
  });

  it("rejects insufficient buy exchange quote balance", () => {
    wallet = new VirtualWallet({
      binance: {
        USDT: "99.098",
      },
      bybit: {
        BTC: "2",
      },
    });

    executor = new PaperTradeExecutor(wallet);

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(false);

    expect(wallet.getBalance("binance", "USDT")).toBe("99.098");
    expect(wallet.getBalance("binance", "BTC")).toBe("0");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(wallet.getBalance("bybit", "USDT")).toBe("0");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("rejects insufficient sell exchange base balance", () => {
    wallet = new VirtualWallet({
      binance: {
        USDT: "1000",
      },
      bybit: {
        BTC: "0.999",
      },
    });

    executor = new PaperTradeExecutor(wallet);

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(false);

    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("binance", "BTC")).toBe("0");
    expect(wallet.getBalance("bybit", "BTC")).toBe("0.999");
    expect(wallet.getBalance("bybit", "USDT")).toBe("0");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("rejects invalid market trading rules", () => {
    market.exchanges.binance!.quantityStepSize = "2";

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(false);
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("rejects a market mismatch", () => {
    const wrongMarket = {
      ...market,
      symbol: "ETH/USDT",
    };

    const result = executor.execute(opportunity, wrongMarket);

    expect(result.success).toBe(false);
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
  });

  it("rejects a trade that is unprofitable after fees", () => {
    const unprofitableOpportunity: ArbitrageOpportunity = {
      ...opportunity,
      result: {
        ...opportunity.result,
        sellRevenue: "99",
      },
    };

    const result = executor.execute(unprofitableOpportunity, market);

    expect(result.success).toBe(false);
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("stores successful trades in history", () => {
    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(true);

    const trades = executor.getTrades();

    expect(trades).toHaveLength(1);
    expect(trades[0].id).toBe("paper-1");
    expect(trades[0].symbol).toBe(SYMBOL);
  });

  it("rejects the same opportunity when executed more than once", () => {
    const firstResult = executor.execute(opportunity, market);

    expect(firstResult.success).toBe(true);
    expect(executor.getTrades()).toHaveLength(1);

    const balancesAfterFirstExecution = {
      binanceUSDT: wallet.getBalance("binance", "USDT"),
      binanceBTC: wallet.getBalance("binance", "BTC"),
      bybitBTC: wallet.getBalance("bybit", "BTC"),
      bybitUSDT: wallet.getBalance("bybit", "USDT"),
    };

    // Replay the exact same opportunity.
    const duplicateResult = executor.execute(opportunity, market);

    expect(duplicateResult.success).toBe(false);

    if (!duplicateResult.success) {
      expect(duplicateResult.reason).toBe(
        "Duplicate opportunity already executed.",
      );
    }

    // Duplicate execution must not change wallet balances.
    expect(wallet.getBalance("binance", "USDT")).toBe(
      balancesAfterFirstExecution.binanceUSDT,
    );
    expect(wallet.getBalance("binance", "BTC")).toBe(
      balancesAfterFirstExecution.binanceBTC,
    );
    expect(wallet.getBalance("bybit", "BTC")).toBe(
      balancesAfterFirstExecution.bybitBTC,
    );
    expect(wallet.getBalance("bybit", "USDT")).toBe(
      balancesAfterFirstExecution.bybitUSDT,
    );

    // Only the first execution should be recorded.
    expect(executor.getTrades()).toHaveLength(1);
  });

  it("evicts the oldest duplicate fingerprint after reaching the memory limit", () => {
    const maxRememberedOpportunities = 1_000;

    // Execute 1,001 distinct opportunities.
    for (let index = 0; index <= maxRememberedOpportunities; index += 1) {
      // Replenish inventory for every paper execution.
      wallet.deposit("binance", "USDT", "100");
      wallet.deposit("bybit", "BTC", "1");

      const currentOpportunity: ArbitrageOpportunity =
        index === 0
          ? opportunity
          : {
              ...opportunity,
              detectedAt: opportunity.detectedAt + index,
            };

      const result = executor.execute(currentOpportunity, market);

      expect(
        result.success,
        `Opportunity ${index + 1} should execute successfully.`,
      ).toBe(true);
    }

    expect(executor.getTrades()).toHaveLength(1_001);

    // The oldest fingerprint should have been evicted.
    // Replenish inventory before replaying it.
    wallet.deposit("binance", "USDT", "100");
    wallet.deposit("bybit", "BTC", "1");

    const replayResult = executor.execute(opportunity, market);

    // The old opportunity is no longer remembered after FIFO eviction.
    expect(replayResult.success).toBe(true);

    expect(executor.getTrades()).toHaveLength(1_002);
  });

  it("does not expose internal trade history for mutation", () => {
    executor.execute(opportunity, market);

    const trades = executor.getTrades();

    expect(() => {
      (trades[0] as { netProfit: string }).netProfit = "999";
    }).not.toThrow();

    expect(executor.getTrades()[0].netProfit).toBe("2.799");
  });

  it("does not record failed trades", () => {
    wallet = new VirtualWallet();
    executor = new PaperTradeExecutor(wallet);

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(false);
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("rejects a modified net profit calculation", () => {
    const modifiedOpportunity: ArbitrageOpportunity = {
      ...opportunity,
      result: {
        ...opportunity.result,
        netProfit: "999",
      },
    };

    const result = executor.execute(modifiedOpportunity, market);

    expect(result.success).toBe(false);
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("rejects a modified fee calculation", () => {
    const modifiedOpportunity: ArbitrageOpportunity = {
      ...opportunity,
      result: {
        ...opportunity.result,
        buyFee: "0",
      },
    };

    const result = executor.execute(modifiedOpportunity, market);

    expect(result.success).toBe(false);
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("rejects a modified ROI calculation", () => {
    const modifiedOpportunity: ArbitrageOpportunity = {
      ...opportunity,
      result: {
        ...opportunity.result,
        netRoi: "999",
      },
    };

    const result = executor.execute(modifiedOpportunity, market);

    expect(result.success).toBe(false);
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("rejects incorrect exchange metadata", () => {
    market.exchanges.binance!.exchange = "bybit";

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(false);
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("rejects mismatched base and quote assets", () => {
    market.exchanges.binance!.baseAsset = "ETH";

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(false);
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("rejects a trade when risk limits are exceeded without changing wallet balances", () => {
    const riskManager = createRiskManager({
      maxTradeExposure: "50",
    });

    executor = new PaperTradeExecutor(wallet, riskManager);

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.reason).toContain("Maximum trade exposure exceeded.");
    }

    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("binance", "BTC")).toBe("0");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(wallet.getBalance("bybit", "USDT")).toBe("0");

    expect(executor.getTrades()).toHaveLength(0);
    expect(riskManager.getStatus().consecutiveFailedTrades).toBe(0);
  });

  it("preserves successful execution when post-commit risk bookkeeping fails", () => {
    const riskManager = createRiskManager();
    const executionTracker = new ExecutionTracker();
    executionTracker.setStarting();
    executionTracker.setRunning();

    executor = new PaperTradeExecutor(wallet, riskManager, undefined, executionTracker);

    // Simulate an unexpected failure after the wallet has committed.
    riskManager.recordExecution = () => {
      throw new Error("Simulated post-commit risk bookkeeping failure.");
    };

    const result = executor.execute(opportunity, market);

    // A committed wallet transaction must never be reported as failed.
    expect(result.success).toBe(true);

    if (!result.success) return;

    expect(result.trade.id).toBe("paper-1");
    expect(result.trade.netProfit).toBe("2.799");

    // Wallet changes must remain committed.
    expect(wallet.getBalance("binance", "USDT")).toBe("900.901");
    expect(wallet.getBalance("binance", "BTC")).toBe("1");
    expect(wallet.getBalance("bybit", "BTC")).toBe("1");
    expect(wallet.getBalance("bybit", "USDT")).toBe("101.898");

    // Trade history must contain the committed trade.
    expect(executor.getTrades()).toHaveLength(1);
    expect(executor.getTrades()[0].id).toBe("paper-1");

    expect(() => executionTracker.reconcile(
      "paired-1",
      { status: "filled", filledAmount: opportunity.quantity, residualExposure: "0" },
      { status: "filled", filledAmount: opportunity.quantity, residualExposure: "0" },
    )).not.toThrow();
    expect(executionTracker.getStatus().unresolvedExecutionCount).toBe(0);

    // The same opportunity must not execute again.
    const duplicateResult = executor.execute(opportunity, market);

    expect(duplicateResult.success).toBe(false);
    expect(executor.getTrades()).toHaveLength(1);
  });

  it("continues capital and risk cleanup when tracker cleanup fails before commit", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "40", bybit: "10" },
    });
    const release = vi.spyOn(capital, "release");
    const reconcile = vi.spyOn(tracker, "reconcile").mockImplementation(() => {
      throw new Error("Injected tracker cleanup failure.");
    });
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    const riskRecord = vi.spyOn(riskManager, "recordExecution");
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);
    wallet.executeBatch = () => {
      throw new Error("Original wallet batch failure.");
    };

    const result = executor.execute(opportunity, market);

    expect(result).toEqual({ success: false, reason: "Original wallet batch failure." });
    expect(reconcile).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(riskRecord).toHaveBeenCalledWith(false);
    expect(tracker.getStatus().activeExecutionCount).toBe(1);
    expect(executor.getTrades()).toHaveLength(0);
    expect(diagnostic).toHaveBeenCalledWith(
      expect.stringContaining("Execution tracker cleanup failed"),
      expect.any(Error),
    );
  });

  it("continues tracker and risk cleanup when capital release fails before commit", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "40", bybit: "10" },
    });
    const release = vi.spyOn(capital, "release").mockImplementation(() => {
      throw new Error("Injected capital release failure.");
    });
    const reconcile = vi.spyOn(tracker, "reconcile");
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    const riskRecord = vi.spyOn(riskManager, "recordExecution");
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);
    wallet.executeBatch = () => {
      throw new Error("Original wallet batch failure.");
    };

    const result = executor.execute(opportunity, market);

    expect(result).toEqual({ success: false, reason: "Original wallet batch failure." });
    expect(reconcile).toHaveBeenCalledOnce();
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(release).toHaveBeenCalledOnce();
    expect(riskRecord).toHaveBeenCalledWith(false);
    expect(executor.getTrades()).toHaveLength(0);
    expect(diagnostic).toHaveBeenCalledWith(
      expect.stringContaining("Capital reservation release failed"),
      expect.any(Error),
    );
  });

  it("continues tracker and capital cleanup when risk failure bookkeeping fails", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "40", bybit: "10" },
    });
    const release = vi.spyOn(capital, "release");
    const reconcile = vi.spyOn(tracker, "reconcile");
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    const riskRecord = vi.spyOn(riskManager, "recordExecution").mockImplementation(() => {
      throw new Error("Injected risk failure bookkeeping error.");
    });
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);
    wallet.executeBatch = () => {
      throw new Error("Original wallet batch failure.");
    };

    const result = executor.execute(opportunity, market);

    expect(result).toEqual({ success: false, reason: "Original wallet batch failure." });
    expect(reconcile).toHaveBeenCalledOnce();
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(release).toHaveBeenCalledOnce();
    expect(riskRecord).toHaveBeenCalledWith(false);
    expect(riskManager.getStatus().consecutiveFailedTrades).toBe(0);
    expect(executor.getTrades()).toHaveLength(0);
    expect(diagnostic).toHaveBeenCalledWith(
      expect.stringContaining("Risk failure bookkeeping failed"),
      expect.any(Error),
    );
  });

  it("associates a released reservation with its tracker cycle on success", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "40", bybit: "10" },
    });
    executor = new PaperTradeExecutor(wallet, undefined, capital, tracker);

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(true);
    const [record] = capital.getStatus().reservations;
    expect(record).toMatchObject({
      id: expect.any(String),
      buyExchange: "binance",
      sellExchange: "bybit",
      quoteAsset: "USDT",
      quantityAsset: "BTC",
      executionId: "paired-1",
      status: "RELEASED",
    });
    expect(capital.getStatus().activeGlobalExposure).toBe("0");
  });

  it("failed pre-commit cleanup releases only its own reservation", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "30", bybit: "20" },
    });
    const other = capital.reserve({
      buyExchange: "binance",
      sellExchange: "bybit",
      amount: "5",
      quoteAsset: "USDT",
      quantityAsset: "BTC",
      quantity: "0.5",
      executionId: "other-execution",
    }, wallet);
    expect(other.allowed).toBe(true);
    if (!other.allowed) return;
    const release = vi.spyOn(capital, "release");
    executor = new PaperTradeExecutor(wallet, undefined, capital, tracker);
    wallet.executeBatch = () => {
      throw new Error("Injected pre-commit batch failure.");
    };

    const result = executor.execute(opportunity, market);

    expect(result).toEqual({ success: false, reason: "Injected pre-commit batch failure." });
    expect(release).toHaveBeenCalledOnce();
    const [releasedId, owner] = release.mock.calls[0] ?? [];
    expect(releasedId).not.toBe(other.reservationId);
    expect(owner).toMatchObject({
      buyExchange: "binance",
      sellExchange: "bybit",
      executionId: "paired-1",
    });
    const records = capital.getStatus().reservations;
    expect(records.find(({ id }) => id === other.reservationId)?.status).toBe("ACTIVE");
    expect(records.find(({ id }) => id === releasedId)?.status).toBe("RELEASED");
    expect(capital.getStatus().activeGlobalExposure).toBe("10");
  });

  it("preserves a committed trade when tracker reconciliation and capital release fail", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "40", bybit: "10" },
    });
    const reserve = vi.spyOn(capital, "reserve");
    const release = vi.spyOn(capital, "release").mockImplementation(() => {
      throw new Error("Injected post-commit capital release failure.");
    });
    const reconcile = vi.spyOn(tracker, "reconcile").mockImplementation(() => {
      throw new Error("Injected post-commit tracker failure.");
    });
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    const riskRecord = vi.spyOn(riskManager, "recordExecution");
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.trade.id).toBe("paper-1");
    expect(wallet.getBalance("binance", "USDT")).toBe("990.0901");
    expect(wallet.getBalance("binance", "BTC")).toBe("0.1");
    expect(wallet.getBalance("bybit", "BTC")).toBe("1.9");
    expect(wallet.getBalance("bybit", "USDT")).toBe("10.1898");
    expect(executor.getTrades()).toHaveLength(1);
    expect(executor.getTrades()[0].id).toBe("paper-1");
    expect(reserve).toHaveBeenCalledOnce();
    expect(reconcile).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(capital.getStatus().activeGlobalExposure).not.toBe("0");
    expect(capital.getStatus().reservations).toMatchObject([
      { id: expect.any(String), executionId: "paired-1", status: "ACTIVE" },
    ]);
    expect(tracker.getStatus()).toMatchObject({
      state: "RUNNING",
      activeExecutionCount: 1,
      unresolvedExecutionCount: 0,
    });
    expect(riskRecord).toHaveBeenCalledWith(true, opportunity.result.netProfit);
    expect(riskManager.getStatus().dailyTradeCount).toBe(1);
    expect(diagnostic).toHaveBeenCalledWith(
      expect.stringContaining("Capital reservation release failed"),
      expect.any(Error),
    );

    const duplicate = executor.execute(opportunity, market);
    expect(duplicate).toEqual({ success: false, reason: "Duplicate opportunity already executed." });
    expect(executor.getTrades()).toHaveLength(1);
  });

  it("preserves a committed trade when tracker reconciliation fails after wallet commit", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "40", bybit: "10" },
    });
    const reserve = vi.spyOn(capital, "reserve");
    const release = vi.spyOn(capital, "release");
    vi.spyOn(tracker, "reconcile").mockImplementation(() => {
      throw new Error("Injected post-commit tracker failure.");
    });
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    const riskRecord = vi.spyOn(riskManager, "recordExecution");
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.trade.id).toBe("paper-1");
    expect(wallet.getBalance("binance", "USDT")).toBe("990.0901");
    expect(wallet.getBalance("binance", "BTC")).toBe("0.1");
    expect(wallet.getBalance("bybit", "BTC")).toBe("1.9");
    expect(wallet.getBalance("bybit", "USDT")).toBe("10.1898");
    expect(executor.getTrades()).toHaveLength(1);
    expect(reserve).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(capital.getStatus().activeGlobalExposure).toBe("0");
    expect(tracker.getStatus()).toMatchObject({
      state: "RUNNING",
      activeExecutionCount: 1,
      unresolvedExecutionCount: 0,
    });
    expect(riskRecord).toHaveBeenCalledWith(true, opportunity.result.netProfit);
    expect(riskManager.getStatus().dailyTradeCount).toBe(1);
    expect(diagnostic).toHaveBeenCalledWith(
      expect.stringContaining("Post-commit bookkeeping failed"),
      expect.any(Error),
    );

    const duplicate = executor.execute(opportunity, market);
    expect(duplicate).toEqual({ success: false, reason: "Duplicate opportunity already executed." });
    expect(executor.getTrades()).toHaveLength(1);

  });

  it("updates daily P&L after a successful risk-checked paper trade", () => {
    const riskManager = createRiskManager();

    executor = new PaperTradeExecutor(wallet, riskManager);

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(true);

    expect(riskManager.getStatus().dailyNetProfit).toBe("2.799");
    expect(riskManager.getStatus().consecutiveFailedTrades).toBe(0);
    expect(riskManager.getStatus().paused).toBe(false);

    expect(executor.getTrades()).toHaveLength(1);
  });

  it("rejects execution during cooldown without changing wallet or failure count", () => {
    const riskManager = createRiskManager({
      maxConsecutiveFailedTrades: 1,
      cooldownMs: 60_000,
    });

    const start = Date.now();

    riskManager.recordExecution(false, undefined, start);

    executor = new PaperTradeExecutor(wallet, riskManager);

    const balancesBefore = {
      binanceUSDT: wallet.getBalance("binance", "USDT"),
      binanceBTC: wallet.getBalance("binance", "BTC"),
      bybitBTC: wallet.getBalance("bybit", "BTC"),
      bybitUSDT: wallet.getBalance("bybit", "USDT"),
    };

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.reason).toContain("Trade cooldown active.");
    }

    expect(wallet.getBalance("binance", "USDT")).toBe(
      balancesBefore.binanceUSDT,
    );
    expect(wallet.getBalance("binance", "BTC")).toBe(balancesBefore.binanceBTC);
    expect(wallet.getBalance("bybit", "BTC")).toBe(balancesBefore.bybitBTC);
    expect(wallet.getBalance("bybit", "USDT")).toBe(balancesBefore.bybitUSDT);

    expect(executor.getTrades()).toHaveLength(0);

    expect(riskManager.getStatus()).toMatchObject({
      paused: true,
      coolingDown: true,
      consecutiveFailedTrades: 1,
    });
  });

  it("records a failed execution when wallet batch execution fails", () => {
    const riskManager = createRiskManager();

    executor = new PaperTradeExecutor(wallet, riskManager);

    wallet.executeBatch = () => {
      throw new Error("Simulated wallet batch failure.");
    };

    const result = executor.execute(opportunity, market);

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.reason).toBe("Simulated wallet batch failure.");
    }

    expect(riskManager.getStatus().consecutiveFailedTrades).toBe(1);
    expect(riskManager.getStatus().dailyNetProfit).toBe("0");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("allows retrying the same opportunity after wallet batch failure", () => {
    const riskManager = createRiskManager();

    executor = new PaperTradeExecutor(wallet, riskManager);

    // Keep the original atomic wallet operation for retry.
    const originalExecuteBatch = wallet.executeBatch.bind(wallet);

    // Simulate a temporary wallet execution failure.
    wallet.executeBatch = () => {
      throw new Error("Temporary wallet failure.");
    };

    const firstResult = executor.execute(opportunity, market);

    expect(firstResult.success).toBe(false);

    if (!firstResult.success) {
      expect(firstResult.reason).toBe("Temporary wallet failure.");
    }

    // Failed execution must not consume the opportunity fingerprint.
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("binance", "BTC")).toBe("0");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(wallet.getBalance("bybit", "USDT")).toBe("0");

    expect(executor.getTrades()).toHaveLength(0);
    expect(riskManager.getStatus().consecutiveFailedTrades).toBe(1);
    expect(riskManager.getStatus().dailyTradeCount).toBe(0);

    // Restore wallet execution and retry the exact same opportunity.
    wallet.executeBatch = originalExecuteBatch;

    const retryResult = executor.execute(opportunity, market);

    expect(retryResult.success).toBe(true);

    if (retryResult.success) {
      expect(retryResult.trade.id).toBe("paper-1");
      expect(retryResult.trade.netProfit).toBe("2.799");
    }

    // Retry should commit exactly one trade.
    expect(wallet.getBalance("binance", "USDT")).toBe("900.901");
    expect(wallet.getBalance("binance", "BTC")).toBe("1");
    expect(wallet.getBalance("bybit", "BTC")).toBe("1");
    expect(wallet.getBalance("bybit", "USDT")).toBe("101.898");

    expect(executor.getTrades()).toHaveLength(1);

    expect(riskManager.getStatus()).toMatchObject({
      consecutiveFailedTrades: 0,
      dailyTradeCount: 1,
      dailyNetProfit: "2.799",
    });
  });

  it("increments daily trade count after a successful paper trade", () => {
    const riskManager = createRiskManager({
      maxDailyTrades: 2,
    });

    executor = new PaperTradeExecutor(wallet, riskManager);

    const firstResult = executor.execute(opportunity, market);

    expect(firstResult.success).toBe(true);

    expect(riskManager.getStatus()).toMatchObject({
      dailyTradeCount: 1,
      maxDailyTrades: 2,
    });

    // A second successful trade reaches the configured limit.
    // Replenish the sell-side inventory for the second paper trade.
    wallet.deposit("bybit", "BTC", "1");

    const secondOpportunity: ArbitrageOpportunity = {
      ...opportunity,
      detectedAt: opportunity.detectedAt + 1,
    };

    const secondResult = executor.execute(secondOpportunity, market);

    expect(secondResult.success).toBe(true);

    expect(riskManager.getStatus()).toMatchObject({
      dailyTradeCount: 2,
      maxDailyTrades: 2,
    });

    expect(executor.getTrades()).toHaveLength(2);
  });

  it("rejects paper trade at daily limit without changing wallet or trade history", () => {
    const riskManager = createRiskManager({
      maxDailyTrades: 1,
    });

    executor = new PaperTradeExecutor(wallet, riskManager);

    // First trade consumes the daily allowance.
    const firstResult = executor.execute(opportunity, market);

    expect(firstResult.success).toBe(true);

    const balancesBefore = {
      binanceUSDT: wallet.getBalance("binance", "USDT"),
      binanceBTC: wallet.getBalance("binance", "BTC"),
      bybitBTC: wallet.getBalance("bybit", "BTC"),
      bybitUSDT: wallet.getBalance("bybit", "USDT"),
    };

    const secondResult = executor.execute(opportunity, market);

    expect(secondResult.success).toBe(false);

    if (!secondResult.success) {
      expect(secondResult.reason).toContain(
        "Maximum daily trade limit reached.",
      );
    }

    expect(wallet.getBalance("binance", "USDT")).toBe(
      balancesBefore.binanceUSDT,
    );
    expect(wallet.getBalance("binance", "BTC")).toBe(balancesBefore.binanceBTC);
    expect(wallet.getBalance("bybit", "BTC")).toBe(balancesBefore.bybitBTC);
    expect(wallet.getBalance("bybit", "USDT")).toBe(balancesBefore.bybitUSDT);

    expect(executor.getTrades()).toHaveLength(1);

    expect(riskManager.getStatus()).toMatchObject({
      dailyTradeCount: 1,
      maxDailyTrades: 1,
      consecutiveFailedTrades: 0,
    });
  });
});
