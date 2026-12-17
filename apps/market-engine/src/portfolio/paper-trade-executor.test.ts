import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Decimal } from "decimal.js";
import Database from "better-sqlite3";
import { buildApiApp } from "../api/app.js";
import { createApiRuntime } from "../api/server-runtime.js";
import { CAPITAL_ALLOCATIONS_ENV } from "../config/capital-allocation-config.js";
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
import { DATABASE_PATH_ENV, EngineDatabase, ENGINE_DATABASE_MIGRATIONS, runMigrations } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import { onboardLegacyWalletBaseline } from "../persistence/legacy-wallet-baseline-onboarding.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { PAPER_WALLET_BASELINE_ENV } from "../config/paper-wallet-baseline-config.js";
import { TRADING_FEES, type PaperFeeAsset } from "../config/trading-fees.js";

const SYMBOL = "BTC/USDT";
const RESTART_INITIAL_BALANCES = {
  binance: { USDT: "1000" },
  bybit: { BTC: "2" },
  okx: { ETH: "1.234567890123456789" },
};
const RESTART_CAPITAL = {
  globalMaxCapitalAllocation: "50",
  exchangeAllocations: { binance: "39", bybit: "11" },
};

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

function createOpportunity(market: MappedMarket, quantity = "1", sellBid = "102"): ArbitrageOpportunity {
  const manager = new MultiCoinOrderBookManager();

  manager.register("binance", SYMBOL, createBook("98", "99"));

  manager.register("bybit", SYMBOL, createBook(sellBid, new Decimal(sellBid).plus(1).toString()));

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

function refreshOpportunity(opportunity: ArbitrageOpportunity): ArbitrageOpportunity {
  const now = Date.now();
  return {
    ...opportunity,
    detectedAt: now,
    orderBooks: {
      maxAgeMs: opportunity.orderBooks.maxAgeMs,
      buy: { ...opportunity.orderBooks.buy, observedAt: now },
      sell: { ...opportunity.orderBooks.sell, observedAt: now },
    },
  };
}

function createRecoveryRequest(
  opportunity: ArbitrageOpportunity,
  recoveryId: string,
  quantity: string,
  exchange: "binance" | "bybit",
) {
  const book = exchange === opportunity.buyExchange
    ? opportunity.orderBooks.buy
    : opportunity.orderBooks.sell;
  return {
    recoveryId,
    exchange,
    symbol: opportunity.symbol,
    quantity,
    book: { ...book, observedAt: Date.now() },
  };
}

function setPaperFeeAsset(exchange: "binance" | "bybit" | "okx", asset: PaperFeeAsset | undefined): () => void {
  const original = TRADING_FEES[exchange].paperFeeAsset;
  TRADING_FEES[exchange].paperFeeAsset = asset;
  return () => {
    TRADING_FEES[exchange].paperFeeAsset = original;
  };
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

function createPersistedCapitalManager(
  repository: ExecutionPersistenceRepository,
  config = RESTART_CAPITAL,
): CapitalAllocationManager {
  const manager = new CapitalAllocationManager(config, undefined, undefined, undefined, repository);
  repository.initializeCapitalConfiguration(manager.getConfiguration());
  return manager;
}

function persistExecutionInDatabase(directory: string, unresolved = false): EngineDatabase {
  const database = new EngineDatabase({ path: join(directory, "state.sqlite") });
  const market = createMarket();
  const opportunity = createOpportunity(market, "0.1");
  const tracker = new ExecutionTracker();
  tracker.setStarting();
  tracker.setRunning();
  const repository = new ExecutionPersistenceRepository(database);
  repository.reconcileInitialWalletBaseline(RESTART_INITIAL_BALANCES);
  const capital = createPersistedCapitalManager(repository);
  const executor = new PaperTradeExecutor(
    new VirtualWallet(RESTART_INITIAL_BALANCES),
    createRiskManager({ minNetProfit: "0.01" }),
    capital,
    tracker,
    repository,
  );
  const result = executor.execute(
    opportunity,
    market,
    unresolved
      ? {
          buy: { status: "partial", filledQuantity: "0.04" },
          sell: { status: "filled" },
        }
      : {},
  );
  if (unresolved ? !("unresolved" in result) : !result.success) {
    database.close();
    throw new Error("Could not create the persisted execution fixture.");
  }
  database.connection.exec("DELETE FROM capital_configuration");
  return database;
}

function createResolutionFixture(
  database: EngineDatabase,
  resolution: "paired-fill" | "zero-fill" | "recovered",
) {
  const repository = new ExecutionPersistenceRepository(database);
  repository.reconcileInitialWalletBaseline(RESTART_INITIAL_BALANCES);
  const capital = createPersistedCapitalManager(repository);
  const tracker = new ExecutionTracker();
  tracker.setStarting();
  tracker.setRunning();
  const wallet = new VirtualWallet(RESTART_INITIAL_BALANCES);
  const risk = createRiskManager({ minNetProfit: "0.01" });
  const executor = new PaperTradeExecutor(
    wallet,
    risk,
    capital,
    tracker,
    repository,
  );
  const market = createMarket();
  const opportunity = createOpportunity(market, "0.1");
  const recovery = createRecoveryRequest(opportunity, "atomic-recovery", "0.1", "binance");
  const resolve = () => {
    if (resolution === "zero-fill") {
      return executor.execute(opportunity, market, { buy: { status: "zero" }, sell: { status: "zero" } });
    }
    if (resolution === "recovered") {
      const opened = executor.execute(opportunity, market, { buy: { status: "filled" }, sell: { status: "zero" } });
      if (!("unresolved" in opened)) throw new Error("Expected unmatched paper fill.");
      return executor.recoverExecution(opened.cycleId, recovery);
    }
    return executor.execute(opportunity, market);
  };
  return { capital, repository, market, opportunity, recovery, resolve, wallet, risk, executor };
}

function readResolution(database: EngineDatabase) {
  return database.connection.prepare(`
    SELECT c.id AS cycleId, c.status, c.resolution, r.id AS reservationId,
      r.status AS reservationStatus, r.released_at AS releasedAt,
      x.reservation_released AS releasedFlag,
      json_extract(x.context_json, '$.reservationReleased') AS contextReleasedFlag
    FROM execution_cycles c JOIN capital_reservations r ON r.execution_id = c.id
    JOIN execution_context x ON x.cycle_id = c.id
  `).get() as {
    cycleId: string;
    status: string;
    resolution: string | null;
    reservationId: string;
    reservationStatus: string;
    releasedAt: number | null;
    releasedFlag: number;
    contextReleasedFlag: number;
  };
}

describe("ACC-01 durable capital boundaries", () => {
  it("requires a repository-bound manager and keeps runtime accounting behind the executor", () => {
    const database = new EngineDatabase({ path: ":memory:" });
    try {
      const repository = new ExecutionPersistenceRepository(database);
      const before = database.connection.serialize();
      const wallet = createWallet();
      expect(() => new PaperTradeExecutor(wallet, undefined, undefined, undefined, repository))
        .toThrow(/requires a capital manager bound to the same repository/);
      expect(() => new PaperTradeExecutor(wallet, undefined, new CapitalAllocationManager(RESTART_CAPITAL), undefined, repository))
        .toThrow(/bound to the same repository/);
      expect(database.connection.serialize()).toEqual(before);
      const runtime = new MarketEngineRuntime({ initialBalances: RESTART_INITIAL_BALANCES, executionPersistence: repository });
      runtime.executionTracker.setStarting();
      runtime.executionTracker.setRunning();
      expect(runtime.wallet).not.toHaveProperty("executeBatch");
      expect(runtime.riskManager).not.toHaveProperty("recordExecution");
      const configured = database.connection.serialize();
      const market = createMarket();
      expect(runtime.paperExecutor.execute(createOpportunity(market, "0.1"), market)).toMatchObject({
        success: false, reason: expect.stringContaining("allocation is missing"),
      });
      expect(database.connection.serialize()).toEqual(configured);
    } finally {
      database.close();
    }
  });

  it("commits the hold before wallet writes and rejects direct release or rollback before settlement", () => {
    const database = new EngineDatabase({ path: ":memory:" });
    try {
      const fixture = createResolutionFixture(database, "paired-fill");
      const commitBatch = fixture.wallet.executeBatchWithCommit.bind(fixture.wallet);
      const writes = vi.spyOn(fixture.wallet, "executeBatchWithCommit").mockImplementation((operations, commit) => {
        expect(readResolution(database)).toMatchObject({ reservationStatus: "ACTIVE", releasedFlag: 0 });
        expect(fixture.capital.getStatus().activeGlobalExposure).toBe("20.4204");
        commitBatch(operations, commit);
      });
      const opened = fixture.executor.execute(fixture.opportunity, fixture.market, { sell: { status: "pending" } });
      expect(opened).toMatchObject({ success: false, unresolved: true });
      expect(writes).toHaveBeenCalledOnce();
      const { reservationId, cycleId } = readResolution(database);
      const owner = { executionId: cycleId, buyExchange: "binance", sellExchange: "bybit" } as const;
      const before = database.connection.serialize();
      expect(fixture.capital.release(reservationId)).toMatchObject({ status: "rejected" });
      expect(fixture.capital.release(reservationId, owner)).toMatchObject({ status: "rejected" });
      expect(() => fixture.capital.rollbackReservationCreation(reservationId, cycleId)).toThrow(/durably recorded/);
      expect(database.connection.serialize()).toEqual(before);
      expect(fixture.executor.reconcileExecution(cycleId, refreshOpportunity(fixture.opportunity), fixture.market,
        { sell: { status: "filled" } })).toMatchObject({ success: true });
      expect(writes).toHaveBeenCalledTimes(2);
      expect(fixture.capital.release(reservationId, owner)).toMatchObject({ status: "already_released" });
      expect(fixture.capital.getStatus().activeGlobalExposure).toBe("0");
    } finally {
      database.close();
    }
  });

  it("retains the cycle and hold when creation commits but its acknowledgement fails", () => {
    const database = new EngineDatabase({ path: ":memory:" });
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const fixture = createResolutionFixture(database, "paired-fill");
      const create = fixture.repository.createExecution.bind(fixture.repository);
      vi.spyOn(fixture.repository, "createExecution").mockImplementationOnce((execution) => {
        create(execution);
        throw new Error("Lost creation acknowledgement.");
      });
      expect(fixture.resolve()).toMatchObject({ success: false, reason: expect.stringContaining("Lost creation acknowledgement") });
      expect(readResolution(database)).toMatchObject({ reservationStatus: "ACTIVE", releasedFlag: 0 });
      expect(fixture.capital.getStatus().activeGlobalExposure).toBe("20.4204");
      expect(fixture.executor.getExecutionStatus().unresolvedExecutionCount).toBe(1);
      expect(fixture.wallet.getTransactions()).toEqual([]);
    } finally {
      report.mockRestore();
      database.close();
    }
  });

  it.each(["execution_legs", "risk_accounting_events"] as const)(
    "blocks subsequent mutations and rolls back speculative accounting after a %s write failure",
    async (table) => {
      const database = new EngineDatabase({ path: ":memory:" });
      const report = vi.spyOn(console, "error").mockImplementation(() => {});
      const runtime = new MarketEngineRuntime({
        initialBalances: RESTART_INITIAL_BALANCES, capital: RESTART_CAPITAL,
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      const app = buildApiApp(runtime);
      try {
        runtime.executionTracker.setStarting();
        runtime.executionTracker.setRunning();
        const market = createMarket();
        const opportunity = createOpportunity(market, "0.1");
        const riskBefore = runtime.getRiskStatus();
        database.connection.exec(`
          CREATE TEMP TRIGGER fail_write BEFORE INSERT ON ${table}
          ${table === "execution_legs" ? "WHEN NEW.filled_amount != '0'" : ""}
          BEGIN SELECT RAISE(ABORT, 'injected durable write failure'); END
        `);
        expect(runtime.paperExecutor.execute(opportunity, market)).toMatchObject({ success: false, unresolved: true });
        const { cycleId } = readResolution(database);
        const before = database.connection.serialize();
        const wallet = runtime.getPortfolio();
        const held = runtime.getCapitalStatus();
        const blocked = { success: false, reason: expect.stringContaining("injected durable write failure") };
        expect(runtime.getRiskStatus()).toEqual(riskBefore);
        expect(runtime.wallet.getTransactions()).toHaveLength(table === "execution_legs" ? 0 : 6);
        expect(runtime.paperExecutor.execute(opportunity, market)).toEqual(blocked);
        expect(runtime.paperExecutor.reconcileExecution(cycleId, opportunity, market, {})).toEqual(blocked);
        expect(runtime.paperExecutor.recoverExecution(cycleId,
          createRecoveryRequest(opportunity, "failed-session", "0.1", "binance"))).toEqual(blocked);
        const update = await app.inject({ method: "POST", url: "/capital", payload: { exchangeAllocations: { binance: "38" } } });
        expect(update.statusCode).toBe(400);
        expect(update.json().error).toContain("injected durable write failure");
        expect(runtime.getPortfolio()).toEqual(wallet);
        expect(runtime.getCapitalStatus()).toEqual(held);
        expect(database.connection.serialize()).toEqual(before);
      } finally {
        report.mockRestore();
        await app.close();
        database.close();
      }
    },
  );

  it("rejects a repriced sell above the held amount before either venue wallet changes", () => {
    const database = new EngineDatabase({ path: ":memory:" });
    try {
      const fixture = createResolutionFixture(database, "paired-fill");
      const pending = { status: "pending" } as const;
      fixture.executor.execute(fixture.opportunity, fixture.market, { buy: pending, sell: pending });
      const { cycleId } = readResolution(database);
      const before = database.connection.serialize();
      const filled = { status: "filled" } as const;
      const highBid = createOpportunity(fixture.market, "0.1", "115");
      expect(fixture.executor.reconcileExecution(cycleId, highBid, fixture.market, { buy: filled, sell: filled }))
        .toMatchObject({ success: false, reason: expect.stringContaining("exceeds the held capital bound") });
      expect(fixture.wallet.getTransactions()).toEqual([]);
      expect(database.connection.serialize()).toEqual(before);
      expect(fixture.executor.reconcileExecution(cycleId, refreshOpportunity(fixture.opportunity), fixture.market,
        { buy: filled, sell: filled })).toMatchObject({ success: true });
    } finally {
      database.close();
    }
  });

  it("holds the sell fee in base inventory and separates the buy quote debit from the paired bound", () => {
    const database = new EngineDatabase({ path: ":memory:" });
    const restoreFee = setPaperFeeAsset("bybit", { kind: "base" });
    try {
      const market = createMarket();
      const opportunity = createOpportunity(market, "0.1");
      const repository = new ExecutionPersistenceRepository(database);
      const wallet = new VirtualWallet({ binance: { USDT: "9.9099" }, bybit: { BTC: "0.1" } });
      const capital = createPersistedCapitalManager(repository);
      const executor = new PaperTradeExecutor(wallet, undefined, capital, undefined, repository);
      expect(executor.execute(opportunity, market)).toMatchObject({ success: false, reason: expect.stringContaining("BTC balance") });
      expect(capital.getReservations()).toEqual([]);
      wallet.deposit("bybit", "BTC", "0.0001");
      const capped = new CapitalAllocationManager({
        globalMaxCapitalAllocation: "21", exchangeAllocations: { binance: "11", bybit: "10" },
      });
      expect(new PaperTradeExecutor(wallet, undefined, capped).execute(opportunity, market))
        .toMatchObject({ success: false, reason: expect.stringContaining("Effective usable capital") });
      expect(executor.execute(opportunity, market, { buy: { status: "pending" }, sell: { status: "pending" } }))
        .toMatchObject({ success: false, unresolved: true });
      expect(capital.getStatus()).toMatchObject({
        activeExchangeExposure: { binance: "10.2102", bybit: "10.2102" },
        reservations: [{ buyQuoteRequired: "9.9099", sellBaseRequired: "0.1001" }],
      });
    } finally {
      restoreFee();
      database.close();
    }
  });

  it.each(["pending", "partial", "unknown"] as const)(
    "reports %s exposure in the stop API and restores the legacy hold without rewriting it",
    async (status) => {
      const directory = mkdtempSync(join(tmpdir(), "arbix-capital-shutdown-"));
      const path = join(directory, "state.sqlite");
      let database = new EngineDatabase({ path });
      const runtime = new MarketEngineRuntime({
        initialBalances: RESTART_INITIAL_BALANCES, capital: RESTART_CAPITAL, gracefulShutdownTimeoutMs: 20,
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      const app = buildApiApp(runtime);
      try {
        runtime.executionTracker.setStarting();
        runtime.executionTracker.setRunning();
        const market = createMarket();
        const opportunity = createOpportunity(market, "0.1");
        const buy = status === "partial" ? { status, filledQuantity: "0.04" } as const : { status };
        const result = runtime.paperExecutor.execute(opportunity, market, { buy, sell: { status: "pending" } });
        expect(result).toMatchObject({ success: false, unresolved: true });
        const stop = await app.inject({ method: "POST", url: "/control/stop" });
        expect(stop.statusCode).toBe(503);
        expect(stop.json().status).toMatchObject({ masterState: "ERROR" });
        expect(runtime.paperExecutor.execute(createOpportunity(market, "0.09"), market)).toMatchObject({ success: false });
        const held = readResolution(database);
        expect(held).toMatchObject({ reservationStatus: "ACTIVE", releasedFlag: 0 });
        database.connection.prepare("UPDATE capital_reservations SET amount = ?").run("9.9099");
        database.close();
        database = new EngineDatabase({ path });
        const restarted = new MarketEngineRuntime({ executionPersistence: new ExecutionPersistenceRepository(database) });
        expect(restarted.startupHydrationError).toBeNull();
        expect(restarted.executionTracker.getStatus().unresolvedExecutionCount).toBe(1);
        expect(restarted.getCapitalStatus().activeGlobalExposure).toBe("20.4204");
        expect(readResolution(database)).toEqual(held);
        expect(database.connection.prepare("SELECT amount FROM capital_reservations").get()).toEqual({ amount: "9.9099" });
      } finally {
        await app.close();
        database.close();
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it("rolls back new legacy settings when startup cannot durably release a resolved hold", async () => {
    const database = new EngineDatabase({ path: ":memory:" });
    try {
      const fixture = createResolutionFixture(database, "zero-fill");
      expect(fixture.resolve()).toMatchObject({ resolvedWithoutTrade: true });
      database.connection.exec(`
        DELETE FROM capital_configuration;
        UPDATE capital_reservations SET status = 'ACTIVE', released_at = NULL;
        UPDATE execution_context SET reservation_released = 0,
          context_json = json_set(context_json, '$.reservationReleased', json('false'));
        CREATE TEMP TRIGGER fail_legacy_release BEFORE UPDATE ON capital_reservations
        BEGIN SELECT RAISE(ABORT, 'injected legacy release failure'); END;
      `);
      const before = database.connection.serialize();
      const blocked = new MarketEngineRuntime({
        capital: RESTART_CAPITAL, executionPersistence: new ExecutionPersistenceRepository(database),
      });
      await expect(blocked.start()).rejects.toThrow(/injected legacy release failure/);
      expect(database.connection.serialize()).toEqual(before);
      expect(readResolution(database)).toMatchObject({ reservationStatus: "ACTIVE", releasedFlag: 0 });
      expect(database.connection.prepare("SELECT * FROM capital_configuration").get()).toBeUndefined();
    } finally {
      database.close();
    }
  });
});

describe.each(["paired-fill", "zero-fill", "recovered"] as const)("%s capital settlement", (resolution) => {
  it("commits the resolution and release flags before memory release and survives restart and retry", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-atomic-resolution-"));
    const path = join(directory, "state.sqlite");
    let database = new EngineDatabase({ path });
    try {
      const fixture = createResolutionFixture(database, resolution);
      const progress = vi.spyOn(fixture.repository, "persistExecutionProgress");
      const recoveryProgress = vi.spyOn(fixture.repository, "persistRecoveryResolution");
      const releaseInMemory = fixture.capital.release.bind(fixture.capital);
      const release = vi.spyOn(fixture.capital, "release").mockImplementation((...args) => {
        expect(fixture.capital.getStatus().activeGlobalExposure).not.toBe("0");
        expect(readResolution(database)).toMatchObject({
          status: "resolved", resolution, reservationStatus: "RELEASED",
          releasedFlag: 1, contextReleasedFlag: 1,
        });
        return releaseInMemory(...args);
      });
      expect(fixture.resolve()).toMatchObject(resolution === "zero-fill"
        ? { success: false, resolvedWithoutTrade: true }
        : { success: true });
      expect(release).toHaveBeenCalledOnce();
      expect(fixture.capital.getStatus().activeGlobalExposure).toBe("0");
      const settled = readResolution(database);
      database.close();
      database = new EngineDatabase({ path });

      const repository = new ExecutionPersistenceRepository(database);
      const runtime = new MarketEngineRuntime({
        initialBalances: RESTART_INITIAL_BALANCES,
        capital: RESTART_CAPITAL,
        executionPersistence: repository,
      });
      expect(runtime.getStatus()).toMatchObject({ masterState: "STOPPED", unresolvedExecutionCount: 0 });
      expect(runtime.getCapitalStatus()).toMatchObject({
        activeGlobalExposure: "0",
        reservations: [{ id: settled.reservationId, status: "RELEASED" }],
      });
      const beforeRetry = database.connection.serialize();
      repository.releaseReservation(settled.cycleId, settled.reservationId);
      if (resolution === "recovered") {
        repository.persistRecoveryResolution(recoveryProgress.mock.lastCall![0]);
        expect(runtime.paperExecutor.recoverExecution(settled.cycleId, fixture.recovery))
          .toMatchObject({ success: true, resolved: true });
      } else {
        repository.persistExecutionProgress(progress.mock.lastCall![0]);
        expect(runtime.paperExecutor.reconcileExecution(
          settled.cycleId,
          fixture.opportunity,
          fixture.market,
          {},
        )).toMatchObject(resolution === "zero-fill"
          ? { success: false, resolvedWithoutTrade: true }
          : { success: true });
      }
      expect(readResolution(database)).toEqual(settled);
      expect(runtime.getCapitalStatus().activeGlobalExposure).toBe("0");
      expect(database.connection.serialize().equals(beforeRetry)).toBe(true);
    } finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rolls back resolution and release when the final context flag write fails", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-resolution-rollback-"));
    const database = new EngineDatabase({ path: join(directory, "state.sqlite") });
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const fixture = createResolutionFixture(database, resolution);
      const release = vi.spyOn(fixture.capital, "release");
      database.connection.exec(`
        CREATE TEMP TRIGGER interrupt_release BEFORE UPDATE OF reservation_released ON execution_context
        WHEN NEW.reservation_released = 1 BEGIN
          SELECT RAISE(ABORT, 'injected release flag write failure');
        END;
      `);
      expect(fixture.resolve()).toMatchObject({ success: false, unresolved: true });
      expect(release).not.toHaveBeenCalled();
      expect(readResolution(database)).toMatchObject({
        status: resolution === "recovered" ? "unresolved" : "active",
        resolution: null, reservationStatus: "ACTIVE", releasedAt: null,
        releasedFlag: 0, contextReleasedFlag: 0,
      });
      expect(fixture.capital.getStatus().activeGlobalExposure).not.toBe("0");
      expect(database.connection.prepare("SELECT COUNT(*) AS count FROM paper_trades").get()).toEqual({ count: 0 });
    } finally {
      report.mockRestore();
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("completes a legacy release only after validating its durable resolution", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-legacy-release-"));
    const path = join(directory, "state.sqlite");
    let database = new EngineDatabase({ path });
    try {
      const fixture = createResolutionFixture(database, resolution);
      fixture.resolve();
      database.connection.exec(`
        UPDATE capital_reservations SET status = 'ACTIVE', released_at = NULL;
        UPDATE execution_context SET reservation_released = 0,
          context_json = json_set(context_json, '$.reservationReleased', json('false'));
      `);
      expect(readResolution(database)).toMatchObject({ status: "resolved", resolution, reservationStatus: "ACTIVE" });
      database.close();
      database = new EngineDatabase({ path });
      const runtime = new MarketEngineRuntime({
        initialBalances: RESTART_INITIAL_BALANCES,
        capital: RESTART_CAPITAL,
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      expect(runtime.getStatus()).toMatchObject({ masterState: "STOPPED", startupError: null });
      expect(readResolution(database)).toMatchObject({
        status: "resolved", resolution, reservationStatus: "RELEASED", releasedFlag: 1, contextReleasedFlag: 1,
      });
      expect(runtime.getCapitalStatus().activeGlobalExposure).toBe("0");
    } finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

it("restores the durable release if memory still holds the reservation when the process stops", () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-commit-before-memory-"));
  const path = join(directory, "state.sqlite");
  let database = new EngineDatabase({ path });
  const report = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const fixture = createResolutionFixture(database, "paired-fill");
    vi.spyOn(fixture.capital, "release").mockImplementationOnce(() => {
      throw new Error("Simulated interruption after durable commitment.");
    });
    expect(fixture.resolve()).toMatchObject({ success: true });
    expect(fixture.capital.getStatus().activeGlobalExposure).not.toBe("0");
    expect(readResolution(database)).toMatchObject({ status: "resolved", reservationStatus: "RELEASED" });
    database.close();
    database = new EngineDatabase({ path });
    const runtime = new MarketEngineRuntime({
      initialBalances: RESTART_INITIAL_BALANCES,
      capital: RESTART_CAPITAL,
      executionPersistence: new ExecutionPersistenceRepository(database),
    });
    expect(runtime.getCapitalStatus().activeGlobalExposure).toBe("0");
    expect(runtime.getStatus().startupError).toBeNull();
  } finally {
    report.mockRestore();
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("keeps a partial reservation and fails closed when its persisted resolution claims exact fills", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-contradictory-resolution-"));
  const path = join(directory, "state.sqlite");
  let database: EngineDatabase | undefined;
  try {
    database = persistExecutionInDatabase(directory, true);
    const partial = readResolution(database);
    createPersistedCapitalManager(new ExecutionPersistenceRepository(database!));
    expect(() => new ExecutionPersistenceRepository(database!)
      .releaseReservation(partial.cycleId, partial.reservationId)).toThrow(/before execution .* is resolved/);
    expect(readResolution(database)).toEqual(partial);

    database.connection.exec(`
      UPDATE execution_cycles SET status = 'resolved', resolution = 'paired-fill';
      UPDATE execution_context SET context_json = json_set(
        context_json, '$.status', 'resolved', '$.resolution', 'paired-fill'
      );
    `);
    database.close();
    database = new EngineDatabase({ path });
    const persistedBefore = database.connection.serialize();
    const runtime = new MarketEngineRuntime({
      initialBalances: RESTART_INITIAL_BALANCES,
      capital: RESTART_CAPITAL,
      executionPersistence: new ExecutionPersistenceRepository(database),
    });
    await expect(runtime.start()).rejects.toThrow(/has incomplete fills/);
    expect(readResolution(database)).toMatchObject({ reservationStatus: "ACTIVE", releasedFlag: 0 });
    expect(database.connection.serialize().equals(persistedBefore)).toBe(true);
  } finally {
    database?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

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
      exchangeAllocations: { binance: "39", bybit: "11" },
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

  it("persists paired fills and releases the reservation only after durable resolution", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-paper-execution-"));
    const database = new EngineDatabase({ path: join(directory, "state.sqlite") });
    try {
      const smallOpportunity = createOpportunity(market, "0.1");
      const tracker = new ExecutionTracker(100);
      tracker.setStarting();
      tracker.setRunning();
      const repository = new ExecutionPersistenceRepository(database);
      const capital = createPersistedCapitalManager(repository, {
        globalMaxCapitalAllocation: "50",
        exchangeAllocations: { binance: "25", bybit: "25" },
      });
      const riskManager = createRiskManager({ minNetProfit: "0.01" });
      executor = new PaperTradeExecutor(
        wallet,
        riskManager,
        capital,
        tracker,
        repository,
      );

      const result = executor.execute(smallOpportunity, market);
      expect(result.success).toBe(true);
      if (!result.success) return;

      const cycle = database.connection.prepare(`
        SELECT status, resolution FROM execution_cycles
      `).get();
      expect(cycle).toEqual({ status: "resolved", resolution: "paired-fill" });
      expect(database.connection.prepare(`
        SELECT status FROM capital_reservations
      `).get()).toEqual({ status: "RELEASED" });
      expect(database.connection.prepare(`
        SELECT COUNT(*) AS count FROM wallet_transactions
      `).get()).toEqual({ count: 6 });
      expect(database.connection.prepare(`
        SELECT COUNT(*) AS count FROM execution_legs
        WHERE status = 'filled' AND filled_amount = '0.1'
      `).get()).toEqual({ count: 2 });
      expect(database.connection.prepare(
        "SELECT quantity, net_profit, execution_ready FROM paper_trades",
      ).get()).toEqual({
        quantity: "0.1",
        net_profit: result.trade.netProfit,
        execution_ready: 0,
      });
      expect(database.connection.prepare(
        "SELECT daily_net_profit, daily_trade_count FROM risk_daily_state",
      ).get()).toEqual({
        daily_net_profit: result.trade.netProfit,
        daily_trade_count: 1,
      });
      expect(database.connection.prepare(
        "SELECT event_type, amount FROM risk_accounting_events",
      ).get()).toEqual({ event_type: "trade_success", amount: result.trade.netProfit });
      const cycleId = (database.connection.prepare(
        "SELECT id FROM execution_cycles",
      ).get() as { id: string }).id;
      expect(executor.reconcileExecution(cycleId, smallOpportunity, market, {}).success).toBe(true);
      expect(riskManager.getStatus().dailyTradeCount).toBe(1);
      expect(database.connection.prepare(
        "SELECT COUNT(*) AS count FROM paper_trades",
      ).get()).toEqual({ count: 1 });
      expect(result.trade.executionReady).toBe(false);
    } finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("persists recovery once and retries tracker reconciliation without another wallet batch or P&L", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-paper-recovery-"));
    const database = new EngineDatabase({ path: join(directory, "state.sqlite") });
    try {
      opportunity = createOpportunity(market, "0.1");
      const tracker = new ExecutionTracker(100);
      tracker.setStarting();
      tracker.setRunning();
      const repository = new ExecutionPersistenceRepository(database);
      const capital = createPersistedCapitalManager(repository, {
        globalMaxCapitalAllocation: "50",
        exchangeAllocations: { binance: "25", bybit: "25" },
      });
      const riskManager = createRiskManager({ minNetProfit: "0.01" });
      executor = new PaperTradeExecutor(
        wallet,
        riskManager,
        capital,
        tracker,
        repository,
      );
      const execution = executor.execute(opportunity, market, {
        buy: { status: "filled" },
        sell: { status: "failed" },
      });
      expect(execution).toMatchObject({ success: false, unresolved: true });
      if (execution.success || !("cycleId" in execution)) return;

      const request = createRecoveryRequest(opportunity, "durable-recovery-1", "0.1", "binance");
      vi.spyOn(tracker, "recordRecovery").mockImplementationOnce(() => {
        throw new Error("temporary tracker reconciliation failure");
      });
      const first = executor.recoverExecution(execution.cycleId, request);
      expect(first).toMatchObject({ success: false, unresolved: true });
      expect(database.connection.prepare(`
        SELECT committed, residual_base_exposure FROM paper_recoveries
        WHERE recovery_id = 'durable-recovery-1'
      `).get()).toEqual({ committed: 1, residual_base_exposure: "0" });
      expect(database.connection.prepare(`
        SELECT status, resolution FROM execution_cycles
      `).get()).toEqual({ status: "unresolved", resolution: null });
      expect(capital.getStatus().reservations[0]?.status).toBe("ACTIVE");

      const transactionCount = (database.connection.prepare(
        "SELECT COUNT(*) AS count FROM wallet_transactions",
      ).get() as { count: number }).count;
      const pnlBeforeRetry = riskManager.getStatus().dailyNetProfit;
      const retry = executor.recoverExecution(execution.cycleId, request);
      expect(retry).toMatchObject({ success: true, resolved: true });
      expect(database.connection.prepare(`
        SELECT status, resolution FROM execution_cycles
      `).get()).toEqual({ status: "resolved", resolution: "recovered" });
      expect(database.connection.prepare(`
        SELECT status FROM capital_reservations
      `).get()).toEqual({ status: "RELEASED" });
      expect(database.connection.prepare(
        "SELECT COUNT(*) AS count FROM wallet_transactions",
      ).get()).toEqual({ count: transactionCount });

      const pnlAfterRetry = riskManager.getStatus().dailyNetProfit;
      expect(pnlAfterRetry).not.toBe(pnlBeforeRetry);
      const duplicate = executor.recoverExecution(execution.cycleId, request);
      expect(duplicate).toMatchObject({ success: true, resolved: true });
      expect(riskManager.getStatus().dailyNetProfit).toBe(pnlAfterRetry);
      expect(database.connection.prepare(
        "SELECT COUNT(*) AS count FROM paper_recoveries",
      ).get()).toEqual({ count: 1 });
      expect(database.connection.prepare(`
        SELECT COUNT(*) AS count FROM wallet_transactions
        WHERE recovery_id = 'durable-recovery-1'
      `).get()).toEqual({ count: 3 });
      expect(database.connection.prepare(`
        SELECT event_type, recovery_id FROM risk_accounting_events
        WHERE recovery_id = 'durable-recovery-1'
      `).get()).toEqual({ event_type: "realized_pnl", recovery_id: "durable-recovery-1" });
      expect(database.connection.prepare(`
        SELECT event_type, COUNT(*) AS count FROM risk_accounting_events
        GROUP BY event_type ORDER BY event_type
      `).all()).toEqual([
        { event_type: "execution_failure", count: 1 },
        { event_type: "realized_pnl", count: 2 },
      ]);
    } finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("durably records a failed recovery without wallet changes or repeat attempts", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-paper-failed-recovery-"));
    const database = new EngineDatabase({ path: join(directory, "state.sqlite") });
    try {
      opportunity = createOpportunity(market, "0.1");
      const tracker = new ExecutionTracker(100);
      tracker.setStarting();
      tracker.setRunning();
      const repository = new ExecutionPersistenceRepository(database);
      const capital = createPersistedCapitalManager(repository, {
        globalMaxCapitalAllocation: "50",
        exchangeAllocations: { binance: "25", bybit: "25" },
      });
      executor = new PaperTradeExecutor(
        wallet,
        createRiskManager({ minNetProfit: "0.01" }),
        capital,
        tracker,
        repository,
      );
      const execution = executor.execute(opportunity, market, {
        buy: { status: "filled" },
        sell: { status: "failed" },
      });
      expect(execution).toMatchObject({ success: false, unresolved: true });
      if (execution.success || !("cycleId" in execution)) return;

      const balancesBefore = wallet.getPortfolioSummary();
      const failBatch = vi.fn(() => {
        throw new Error("simulated wallet failure");
      });
      wallet.executeBatchWithCommit = failBatch;
      const request = createRecoveryRequest(opportunity, "durable-failed-1", "0.1", "binance");
      const failed = executor.recoverExecution(execution.cycleId, request);
      expect(failed).toMatchObject({ success: false, unresolved: true });
      expect(wallet.getPortfolioSummary()).toEqual(balancesBefore);
      expect(database.connection.prepare(`
        SELECT committed, reason, wallet_balances_before_json, wallet_balances_after_json
        FROM paper_recoveries WHERE recovery_id = 'durable-failed-1'
      `).get()).toMatchObject({
        committed: 0,
        reason: "simulated wallet failure",
      });
      expect(database.connection.prepare(`
        SELECT COUNT(*) AS count FROM wallet_transactions
        WHERE recovery_id = 'durable-failed-1'
      `).get()).toEqual({ count: 0 });

      const retry = executor.recoverExecution(execution.cycleId, request);
      expect(retry).toMatchObject({ success: false, unresolved: true });
      expect(failBatch).toHaveBeenCalledTimes(1);
      expect(database.connection.prepare(
        "SELECT COUNT(*) AS count FROM paper_recoveries",
      ).get()).toEqual({ count: 1 });
      expect(capital.getStatus().reservations[0]?.status).toBe("ACTIVE");
    } finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rolls back a newly reserved cycle when its database creation transaction fails", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-paper-rollback-"));
    const database = new EngineDatabase({ path: join(directory, "state.sqlite") });
    try {
      database.connection.exec(`
        CREATE TRIGGER reject_test_reservation
        BEFORE INSERT ON capital_reservations
        BEGIN SELECT RAISE(ABORT, 'reservation write rejected'); END;
      `);
      const tracker = new ExecutionTracker(100);
      tracker.setStarting();
      tracker.setRunning();
      const repository = new ExecutionPersistenceRepository(database);
      const capital = createPersistedCapitalManager(repository, {
        globalMaxCapitalAllocation: "50",
        exchangeAllocations: { binance: "25", bybit: "25" },
      });
      executor = new PaperTradeExecutor(
        wallet,
        undefined,
        capital,
        tracker,
        repository,
      );

      const result = executor.execute(createOpportunity(market, "0.1"), market);
      expect(result.success).toBe(false);
      expect(wallet.getBalance("binance", "USDT")).toBe("1000");
      expect(capital.getReservations()).toHaveLength(0);
      expect(tracker.getStatus().activeExecutionCount).toBe(0);
      expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
      expect(database.connection.prepare("SELECT COUNT(*) AS count FROM execution_cycles").get())
        .toEqual({ count: 0 });
    } finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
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
      exchangeAllocations: { binance: "39", bybit: "11" },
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

    expect(result).toMatchObject({ success: false, unresolved: true, reason: "Original wallet batch failure." });
    expect(reconcile).toHaveBeenCalledOnce();
    expect(release).not.toHaveBeenCalled();
    expect(capital.getStatus().activeGlobalExposure).not.toBe("0");
    expect(riskRecord).toHaveBeenCalledWith(false);
    expect(tracker.getStatus().activeExecutionCount).toBe(1);
    expect(executor.getTrades()).toHaveLength(0);
    expect(diagnostic).toHaveBeenCalledWith(
      expect.stringContaining("Execution tracker reconciliation failed"),
      expect.any(Error),
    );
  });

  it("keeps capital reserved while a failed execution remains unresolved", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    const release = vi.spyOn(capital, "release");
    const reconcile = vi.spyOn(tracker, "reconcile");
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    const riskRecord = vi.spyOn(riskManager, "recordExecution");
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);
    wallet.executeBatch = () => {
      throw new Error("Original wallet batch failure.");
    };

    const result = executor.execute(opportunity, market);

    expect(result).toMatchObject({ success: false, unresolved: true, reason: "Original wallet batch failure." });
    expect(reconcile).toHaveBeenCalledOnce();
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(release).not.toHaveBeenCalled();
    expect(riskRecord).toHaveBeenCalledWith(false);
    expect(executor.getTrades()).toHaveLength(0);
    expect(capital.getStatus().activeGlobalExposure).not.toBe("0");
  });

  it("continues tracker and capital cleanup when risk failure bookkeeping fails", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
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

    expect(result).toMatchObject({ success: false, unresolved: true, reason: "Original wallet batch failure." });
    expect(reconcile).toHaveBeenCalledOnce();
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(release).not.toHaveBeenCalled();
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
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);
    const release = vi.spyOn(capital, "release");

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

  it("retains only its own reservation after its execution becomes unresolved", () => {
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

    expect(result).toMatchObject({ success: false, unresolved: true, reason: "Injected pre-commit batch failure." });
    expect(release).not.toHaveBeenCalled();
    const records = capital.getStatus().reservations;
    expect(records.find(({ id }) => id === other.reservationId)?.status).toBe("ACTIVE");
    expect(records.filter(({ status }) => status === "ACTIVE")).toHaveLength(2);
    expect(capital.getStatus().activeGlobalExposure).not.toBe("0");
  });

  it("preserves a committed trade and reservation when tracker reconciliation fails", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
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
    expect(release).not.toHaveBeenCalled();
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
      expect.stringContaining("Execution tracker reconciliation failed"),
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
      exchangeAllocations: { binance: "39", bybit: "11" },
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
    expect(release).not.toHaveBeenCalled();
    expect(capital.getStatus().activeGlobalExposure).not.toBe("0");
    expect(tracker.getStatus()).toMatchObject({
      state: "RUNNING",
      activeExecutionCount: 1,
      unresolvedExecutionCount: 0,
    });
    expect(riskRecord).toHaveBeenCalledWith(true, opportunity.result.netProfit);
    expect(riskManager.getStatus().dailyTradeCount).toBe(1);
    expect(diagnostic).toHaveBeenCalledWith(
      expect.stringContaining("Execution tracker reconciliation failed"),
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

  it("records a buy partial fill and a full sell as an unresolved paired cycle", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);

    const result = executor.execute(opportunity, market, {
      buy: { status: "partial", filledQuantity: "0.04" },
      sell: { status: "filled" },
    });

    expect(result).toMatchObject({ success: false, unresolved: true, cycleId: "paired-1" });
    expect(riskManager.getStatus()).toMatchObject({
      dailyNetProfit: "0.10584",
      dailyTradeCount: 0,
      consecutiveFailedTrades: 1,
    });
    expect(wallet.getBalance("binance", "BTC")).toBe("0.04");
    expect(wallet.getBalance("bybit", "BTC")).toBe("1.9");
    expect(executor.getTrades()).toHaveLength(0);
    expect(tracker.getStatus().unresolvedExecutions[0]).toMatchObject({
      buyLeg: { status: "partial", filledAmount: "0.04", residualExposure: "0.06" },
      sellLeg: { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      status: "unresolved",
    });
    expect(capital.getStatus().reservations[0]?.status).toBe("ACTIVE");
  });

  it("records a full buy and partial sell without netting exchange wallets", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    executor = new PaperTradeExecutor(wallet, undefined, undefined, tracker);

    const result = executor.execute(opportunity, market, {
      buy: { status: "filled" },
      sell: { status: "partial", filledQuantity: "0.04" },
    });

    expect(result).toMatchObject({ success: false, unresolved: true });
    expect(wallet.getBalance("binance", "BTC")).toBe("0.1");
    expect(wallet.getBalance("bybit", "BTC")).toBe("1.96");
    expect(wallet.getBalance("binance", "USDT")).toBe("990.0901");
    expect(wallet.getBalance("bybit", "USDT")).toBe("4.07592");
    expect(executor.getTrades()).toHaveLength(0);
    expect(tracker.getStatus().unresolvedExecutions[0]?.sellLeg.filledAmount).toBe("0.04");
  });

  it("retains independent amounts when both legs partially fill", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    executor = new PaperTradeExecutor(wallet, undefined, undefined, tracker);

    const result = executor.execute(opportunity, market, {
      buy: { status: "partial", filledQuantity: "0.03" },
      sell: { status: "partial", filledQuantity: "0.07" },
    });

    expect(result).toMatchObject({ success: false, unresolved: true });
    expect(wallet.getBalance("binance", "BTC")).toBe("0.03");
    expect(wallet.getBalance("bybit", "BTC")).toBe("1.93");
    expect(tracker.getStatus().unresolvedExecutions[0]).toMatchObject({
      buyLeg: { filledAmount: "0.03", residualExposure: "0.07" },
      sellLeg: { filledAmount: "0.07", residualExposure: "0.03" },
    });
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("preserves one committed leg when the other leg fails", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    executor = new PaperTradeExecutor(wallet, undefined, undefined, tracker);

    const result = executor.execute(opportunity, market, {
      buy: { status: "filled" },
      sell: { status: "failed" },
    });

    expect(result).toMatchObject({ success: false, unresolved: true });
    expect(wallet.getBalance("binance", "BTC")).toBe("0.1");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(wallet.getBalance("bybit", "USDT")).toBe("0");
    expect(tracker.getStatus().unresolvedExecutions[0]).toMatchObject({
      buyLeg: { status: "filled", filledAmount: "0.1" },
      sellLeg: { status: "failed", filledAmount: "0" },
    });
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("keeps an unknown exchange outcome visible and blocks duplicate execution", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    executor = new PaperTradeExecutor(wallet, undefined, undefined, tracker);

    const result = executor.execute(opportunity, market, {
      buy: { status: "unknown" },
      sell: { status: "filled" },
    });

    expect(result).toMatchObject({ success: false, unresolved: true });
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "BTC")).toBe("1.9");
    expect(tracker.getStatus().unresolvedExecutions[0]?.buyLeg).toMatchObject({
      status: "unknown",
      filledAmount: "0",
      residualExposure: "0.1",
    });
    expect(executor.execute(opportunity, market)).toEqual({
      success: false,
      reason: "Duplicate opportunity already executed.",
    });
  });

  it("resolves two zero fills without a trade, risk result or retained reservation", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);
    const walletBefore = wallet.getPortfolioSummary();
    const transactionsBefore = wallet.getTransactions();

    const result = executor.execute(opportunity, market, {
      buy: { status: "zero" },
      sell: { status: "zero" },
    });

    expect(result).toMatchObject({ success: false, resolvedWithoutTrade: true, cycleId: "paired-1" });
    expect(wallet.getPortfolioSummary()).toEqual(walletBefore);
    expect(wallet.getTransactions()).toEqual(transactionsBefore);
    expect(executor.getTrades()).toHaveLength(0);
    expect(riskManager.getStatus()).toMatchObject({ dailyNetProfit: "0", dailyTradeCount: 0, consecutiveFailedTrades: 0 });
    expect(capital.getStatus().activeGlobalExposure).toBe("0");
    expect(capital.getStatus().reservations[0]?.status).toBe("RELEASED");
    expect(tracker.getStatus()).toMatchObject({ activeExecutionCount: 0, unresolvedExecutionCount: 0 });
    expect(tracker.getStatus().unresolvedExecutions).toHaveLength(0);
    expect(executor.getExecutionStatus().resolvedWithoutTradeExecutions[0]).toMatchObject({
      cycleId: "paired-1",
      resolution: "zero-fill",
      buyLeg: { status: "zero", filledAmount: "0", residualBaseExposure: "0" },
      sellLeg: { status: "zero", filledAmount: "0", residualBaseExposure: "0" },
    });

    const nextCycle = tracker.beginCycle(SYMBOL, "binance", "bybit", "0.1");
    expect(nextCycle).not.toBeNull();
    if (!nextCycle) return;
    tracker.reconcile(
      nextCycle,
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
    );
    expect(tracker.requestStop().state).toBe("STOPPED");
    expect(tracker.canRestartSafely()).toBe(true);
  });

  it("repeats zero-fill resolution without duplicate wallet, risk or release effects", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);
    const release = vi.spyOn(capital, "release");
    const first = executor.execute(opportunity, market, {
      buy: { status: "zero" },
      sell: { status: "zero" },
    });
    const transactions = wallet.getTransactions();
    const repeated = executor.reconcileExecution("paired-1", refreshOpportunity(opportunity), market, {
      buy: { status: "zero" },
      sell: { status: "zero" },
    });
    const zeroRecovery = executor.recoverExecution("paired-1", createRecoveryRequest(
      opportunity, "invalid-zero-recovery", "0.1", "binance",
    ));

    expect(repeated).toEqual(first);
    expect(zeroRecovery).toMatchObject({ success: false, reason: "Resolved executions cannot accept another recovery action." });
    expect(wallet.getTransactions()).toEqual(transactions);
    expect(executor.getTrades()).toHaveLength(0);
    expect(capital.getStatus().reservations).toHaveLength(1);
    expect(capital.getStatus().reservations[0]?.status).toBe("RELEASED");
    expect(release).toHaveBeenCalledOnce();
    expect(riskManager.getStatus()).toMatchObject({ dailyNetProfit: "0", dailyTradeCount: 0, consecutiveFailedTrades: 0 });
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
  });

  it("recovers a filled buy against a zero sell on the buy exchange only", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    executor = new PaperTradeExecutor(wallet, undefined, capital, tracker);
    const initial = executor.execute(opportunity, market, {
      buy: { status: "filled" },
      sell: { status: "zero" },
    });
    expect(initial).toMatchObject({ success: false, unresolved: true });
    expect(capital.getStatus().reservations[0]?.status).toBe("ACTIVE");
    const afterOriginalFill = wallet.getPortfolioSummary();
    const wrongSnapshotRecovery = executor.recoverExecution("paired-1", {
      recoveryId: "wrong-snapshot-source",
      exchange: "binance",
      symbol: SYMBOL,
      quantity: "0.1",
      book: { ...opportunity.orderBooks.sell, observedAt: Date.now() },
    });
    expect(wrongSnapshotRecovery).toMatchObject({
      success: false,
      reason: "Mismatched sell order-book snapshot market identity.",
    });
    const wrongVenueRecovery = executor.recoverExecution("paired-1", createRecoveryRequest(
      opportunity, "wrong-venue", "0.1", "bybit",
    ));
    expect(wrongVenueRecovery).toMatchObject({
      success: false,
      reason: "Recovery market does not match the exchange holding the residual exposure.",
    });
    expect(wallet.getPortfolioSummary()).toEqual(afterOriginalFill);

    const recovery = executor.recoverExecution("paired-1", createRecoveryRequest(
      opportunity, "recover-buy-surplus", "0.1", "binance",
    ));

    expect(recovery).toMatchObject({ success: true, resolved: true });
    if (!recovery.success) return;
    expect(recovery.recovery).toMatchObject({
      exchange: "binance",
      side: "sell",
      quantity: "0.1",
      price: "98",
      committed: true,
      residualBaseExposure: "0",
      walletBalancesBefore: { BTC: "0.1" },
      walletBalancesAfter: { BTC: "0" },
    });
    expect(new Decimal(recovery.recovery.feeAmount).gt(0)).toBe(true);
    expect(recovery.recovery.walletBalancesAfter.USDT).toBeDefined();
    expect(executor.getTrades()).toHaveLength(0);
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
    expect(tracker.getStatus().state).toBe("RUNNING");
    expect(executor.getExecutionStatus().resolvedWithoutTradeExecutions[0]?.resolution).toBe("recovered");
    expect(recovery.execution.buyLeg.residualBaseExposure).toBe("0");
    expect(recovery.execution.sellLeg.residualBaseExposure).toBe("0");
    const detached = executor.getExecutionStatus().resolvedWithoutTradeExecutions[0]!;
    Object.assign(detached.recoveryTransactions[0]!.walletBalancesAfter, { BTC: "999" });
    expect(executor.getExecutionStatus().resolvedWithoutTradeExecutions[0]?.recoveryTransactions[0]?.walletBalancesAfter.BTC).toBe("0");
    expect(capital.getStatus().reservations[0]?.status).toBe("RELEASED");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
  });

  it("recovers a zero buy and filled sell using only the sell exchange wallet", () => {
    opportunity = createOpportunity(market, "0.1");
    wallet = new VirtualWallet({
      binance: { USDT: "1000" },
      bybit: { BTC: "2", USDT: "1" },
    });
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    executor = new PaperTradeExecutor(wallet, undefined, capital, tracker);
    executor.execute(opportunity, market, {
      buy: { status: "zero" },
      sell: { status: "filled" },
    });
    const binanceBefore = wallet.getExchangeBalances("binance");

    const request = createRecoveryRequest(
      opportunity, "buy-back-on-sell-venue", "0.1", "bybit",
    );
    expect(executor.recoverExecution("paired-1", request)).toMatchObject({
      success: false, reason: "Paper recovery exceeds the held capital bound.",
    });
    const result = executor.recoverExecution("paired-1", {
      ...request, book: { ...request.book, asks: [{ price: "102", quantity: "1" }] },
    });

    expect(result).toMatchObject({ success: true, resolved: true });
    if (!result.success) return;
    expect(result.recovery).toMatchObject({ exchange: "bybit", side: "buy", price: "102", committed: true });
    expect(wallet.getExchangeBalances("binance")).toEqual(binanceBefore);
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
    expect(wallet.getBalance("bybit", "USDT")).toBe("0.9796");
    expect(capital.getStatus().reservations[0]?.status).toBe("RELEASED");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("keeps partial residual exposure and capital reserved until repeated recovery completes", () => {
    market.exchanges.binance!.minNotional = "1";
    market.exchanges.bybit!.minNotional = "1";
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    executor = new PaperTradeExecutor(wallet, undefined, capital, tracker);
    const initial = executor.execute(opportunity, market, {
      buy: { status: "partial", filledQuantity: "0.06" },
      sell: { status: "zero" },
    });
    expect(initial).toMatchObject({ success: false, unresolved: true });

    const terminal = executor.reconcileExecution("paired-1", refreshOpportunity(opportunity), market, {
      buy: { status: "failed", filledQuantity: "0.06" },
    });
    expect(terminal).toMatchObject({ success: false, unresolved: true });
    const partialRecovery = executor.recoverExecution("paired-1", createRecoveryRequest(
      opportunity, "recover-part-1", "0.02", "binance",
    ));
    expect(partialRecovery).toMatchObject({ success: true, resolved: false });
    if (!partialRecovery.success) return;
    expect(partialRecovery.recovery.residualBaseExposure).toBe("0.04");
    expect(partialRecovery.execution.buyLeg.filledAmount).toBe("0.06");
    expect(partialRecovery.execution.sellLeg.filledAmount).toBe("0");
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(capital.getStatus().reservations[0]?.status).toBe("ACTIVE");

    const finalRecovery = executor.recoverExecution("paired-1", createRecoveryRequest(
      opportunity, "recover-part-2", "0.04", "binance",
    ));
    expect(finalRecovery).toMatchObject({ success: true, resolved: true });
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
    expect(capital.getStatus().reservations[0]?.status).toBe("RELEASED");
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("records a failed recovery without changing balances or releasing the reservation", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    executor = new PaperTradeExecutor(wallet, undefined, capital, tracker);
    executor.execute(opportunity, market, {
      buy: { status: "filled" },
      sell: { status: "zero" },
    });
    wallet.withdraw("binance", "BTC", "0.1");
    const beforeRecovery = wallet.getExchangeBalances("binance");
    const transactionCount = wallet.getTransactions().length;

    const failed = executor.recoverExecution("paired-1", createRecoveryRequest(
      opportunity, "insufficient-btc", "0.1", "binance",
    ));
    expect(failed).toMatchObject({ success: false, unresolved: true, reason: expect.stringContaining("Insufficient BTC balance") });
    if (failed.success || !("recovery" in failed) || !failed.recovery) return;
    expect(failed.recovery).toMatchObject({ committed: false, residualBaseExposure: "0.1" });
    expect(failed.recovery.walletBalancesBefore).toEqual(failed.recovery.walletBalancesAfter);
    expect(wallet.getExchangeBalances("binance")).toEqual(beforeRecovery);
    expect(wallet.getTransactions()).toHaveLength(transactionCount);
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(capital.getStatus().reservations[0]?.status).toBe("ACTIVE");

    const duplicate = executor.recoverExecution("paired-1", createRecoveryRequest(
      opportunity, "insufficient-btc", "0.1", "binance",
    ));
    expect(duplicate).toEqual(failed);
    const contradictory = executor.recoverExecution("paired-1", createRecoveryRequest(
      opportunity, "insufficient-btc", "0.05", "binance",
    ));
    expect(contradictory).toMatchObject({ success: false, unresolved: true, reason: "Recovery ID was already used for a different recovery request." });
    expect(wallet.getTransactions()).toHaveLength(transactionCount);
    expect(capital.getStatus().reservations[0]?.status).toBe("ACTIVE");
  });

  it("rejects recovery for unknown outcomes and leaves exposure unresolved", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    executor = new PaperTradeExecutor(wallet, undefined, undefined, tracker);
    executor.execute(opportunity, market, {
      buy: { status: "unknown" },
      sell: { status: "zero" },
    });
    const before = wallet.getPortfolioSummary();

    const result = executor.recoverExecution("paired-1", createRecoveryRequest(
      opportunity, "cannot-resolve-unknown", "0.1", "binance",
    ));

    expect(result).toMatchObject({ success: false, unresolved: true, reason: expect.stringContaining("terminal, authoritative") });
    expect(wallet.getPortfolioSummary()).toEqual(before);
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
  });

  it("does not duplicate a successful recovery or let a later recovery reverse it", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);
    const release = vi.spyOn(capital, "release");
    executor.execute(opportunity, market, {
      buy: { status: "filled" },
      sell: { status: "zero" },
    });
    const request = createRecoveryRequest(opportunity, "unique-recovery", "0.1", "binance");
    const first = executor.recoverExecution("paired-1", request);
    const balances = wallet.getPortfolioSummary();
    const transactions = wallet.getTransactions();
    const riskAfterFirstRecovery = riskManager.getStatus();
    const repeated = executor.recoverExecution("paired-1", request);
    const contradictory = executor.recoverExecution("paired-1", {
      ...request,
      recoveryId: "another-recovery-after-resolution",
      quantity: "0.01",
    });

    expect(repeated).toEqual(first);
    expect(contradictory).toMatchObject({ success: false, unresolved: true, reason: "Resolved executions cannot accept another recovery action." });
    expect(wallet.getPortfolioSummary()).toEqual(balances);
    expect(wallet.getTransactions()).toEqual(transactions);
    expect(riskManager.getStatus()).toEqual(riskAfterFirstRecovery);
    expect(riskManager.getStatus().dailyTradeCount).toBe(0);
    expect(capital.getStatus().reservations[0]?.status).toBe("RELEASED");
    expect(release).toHaveBeenCalledOnce();
    expect(executor.getTrades()).toHaveLength(0);
  });

  it("retries tracker reconciliation for a committed recovery without repeating wallet or P&L effects", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);
    executor.execute(opportunity, market, {
      buy: { status: "filled" },
      sell: { status: "zero" },
    });
    const release = vi.spyOn(capital, "release");
    const walletBatch = vi.spyOn(wallet, "executeBatch");
    const recordRecovery = vi.spyOn(tracker, "recordRecovery").mockImplementationOnce(() => {
      throw new Error("Injected tracker recording failure.");
    });
    const pnlBeforeRecovery = riskManager.getStatus().dailyNetProfit;
    const transactionsBeforeRecovery = wallet.getTransactions().length;
    const request = createRecoveryRequest(opportunity, "retry-tracker-recording", "0.1", "binance");

    const first = executor.recoverExecution("paired-1", request);

    expect(first).toMatchObject({ success: false, unresolved: true });
    expect(walletBatch).toHaveBeenCalledOnce();
    expect(wallet.getTransactions()).toHaveLength(transactionsBeforeRecovery + 3);
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(executor.getExecutionStatus().unresolvedExecutionCount).toBe(1);
    expect(capital.getStatus().reservations[0]?.status).toBe("ACTIVE");
    expect(release).not.toHaveBeenCalled();
    expect(riskManager.getStatus().dailyNetProfit).toBe(pnlBeforeRecovery);

    const retry = executor.recoverExecution("paired-1", request);

    expect(retry).toMatchObject({ success: true, resolved: true });
    expect(recordRecovery).toHaveBeenCalledTimes(2);
    expect(walletBatch).toHaveBeenCalledOnce();
    expect(wallet.getTransactions()).toHaveLength(transactionsBeforeRecovery + 3);
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
    expect(capital.getStatus().reservations[0]?.status).toBe("RELEASED");
    expect(release).toHaveBeenCalledOnce();
    const pnlAfterRetry = riskManager.getStatus().dailyNetProfit;
    expect(pnlAfterRetry).not.toBe(pnlBeforeRecovery);

    const duplicate = executor.recoverExecution("paired-1", request);
    expect(duplicate).toEqual(retry);
    expect(walletBatch).toHaveBeenCalledOnce();
    expect(wallet.getTransactions()).toHaveLength(transactionsBeforeRecovery + 3);
    expect(riskManager.getStatus().dailyNetProfit).toBe(pnlAfterRetry);
    expect(release).toHaveBeenCalledOnce();
    report.mockRestore();
  });

  it("does not release reservation when a leg is failed without a completed recovery", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    executor = new PaperTradeExecutor(wallet, undefined, capital, tracker);
    const result = executor.execute(opportunity, market, {
      buy: { status: "filled" },
      sell: { status: "failed" },
    });

    expect(result).toMatchObject({ success: false, unresolved: true });
    expect(capital.getStatus().reservations[0]?.status).toBe("ACTIVE");
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(1);
  });

  it("deducts base-denominated fees from each exchange's own wallet", () => {
    const restoreBuy = setPaperFeeAsset("binance", { kind: "base" });
    const restoreSell = setPaperFeeAsset("bybit", { kind: "base" });
    try {
      opportunity = createOpportunity(market, "0.1");
      executor = new PaperTradeExecutor(wallet);
      const result = executor.execute(opportunity, market);

      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(wallet.getBalance("binance", "BTC")).toBe("0.0999");
      expect(wallet.getBalance("bybit", "BTC")).toBe("1.8999");
      expect(result.trade.buyFeeAsset).toBe("BTC");
      expect(result.trade.sellFeeAsset).toBe("BTC");
      expect(result.trade.buyFeeAmount).toBe("0.0001");
      expect(result.trade.sellFeeAmount).toBe("0.0001");
      expect(result.trade.netProfit).toBe("0.2799");
    } finally {
      restoreBuy();
      restoreSell();
    }
  });

  it("rejects fee accounting when its paper fee asset is not configured", () => {
    opportunity = createOpportunity(market, "0.1");
    const restore = setPaperFeeAsset("binance", undefined);
    try {
      const result = executor.execute(opportunity, market);
      expect(result).toMatchObject({
        success: false,
        reason: "Paper fee asset is not configured for binance.",
      });
      expect(wallet.getBalance("binance", "USDT")).toBe("1000");
      expect(wallet.getBalance("bybit", "BTC")).toBe("2");
      expect(executor.getTrades()).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it("rounds third-asset fees conservatively when quote conversion repeats", () => {
    const restore = setPaperFeeAsset("binance", {
      kind: "third",
      asset: "BNB",
      quotePerUnit: "7",
    });
    try {
      opportunity = createOpportunity(market, "0.1");
      wallet = new VirtualWallet({
        binance: { USDT: "1000", BNB: "1" },
        bybit: { BTC: "2" },
      });
      executor = new PaperTradeExecutor(wallet);
      const result = executor.execute(opportunity, market);
      expect(result.success).toBe(true);
      expect(new Decimal("1").minus(wallet.getBalance("binance", "BNB")).mul("7").gte("0.0099")).toBe(true);
      expect(executor.getTrades()).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it("charges an explicitly configured third-asset fee and converts it with Decimal", () => {
    const restore = setPaperFeeAsset("binance", {
      kind: "third",
      asset: "BNB",
      quotePerUnit: "300",
    });
    try {
      opportunity = createOpportunity(market, "0.1");
      wallet = new VirtualWallet({
        binance: { USDT: "1000", BNB: "1" },
        bybit: { BTC: "2" },
      });
      executor = new PaperTradeExecutor(wallet);
      const result = executor.execute(opportunity, market);

      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(wallet.getBalance("binance", "BNB")).toBe("0.999967");
      expect(result.trade.buyFeeAsset).toBe("BNB");
      expect(result.trade.buyFeeAmount).toBe("0.000033");
      expect(result.trade.buyFee).toBe("0.0099");
      expect(result.trade.feeVerification).toBe("estimated");
    } finally {
      restore();
    }
  });

  it("restores exact modified and untouched balances without duplicating wallet, trade, or risk state", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-clean-restart-"));
    let database: EngineDatabase | undefined;
    try {
      database = persistExecutionInDatabase(directory);
      const expectedTransactions = database.connection.prepare(
        "SELECT COUNT(*) AS count FROM wallet_transactions",
      ).get() as { count: number };
      expect(database.connection.prepare(
        "SELECT balance FROM wallet_balances WHERE exchange = 'okx' AND asset = 'ETH'",
      ).get()).toBeUndefined();
      database.close();
      database = undefined;

      for (const initialBalances of [RESTART_INITIAL_BALANCES, undefined]) {
        database = new EngineDatabase({ path: join(directory, "state.sqlite") });
        const runtime = new MarketEngineRuntime({
          symbols: [],
          initialBalances,
          capital: RESTART_CAPITAL,
          executionPersistence: new ExecutionPersistenceRepository(database),
        });
        expect(runtime.wallet.getExchangeBalances("binance")).toEqual({ BTC: "0.1", USDT: "990.0901" });
        expect(runtime.wallet.getExchangeBalances("bybit")).toEqual({ BTC: "1.9", USDT: "10.1898" });
        expect(runtime.wallet.getExchangeBalances("okx")).toEqual(RESTART_INITIAL_BALANCES.okx);
        expect(runtime.paperExecutor.getTrades()).toHaveLength(1);
        expect(runtime.paperExecutor.getTrades()[0]?.netProfit).toBe("0.2799");
        expect(runtime.wallet.getTransactions()).toHaveLength(expectedTransactions.count);
        expect(runtime.riskManager.getStatus()).toMatchObject({
          dailyNetProfit: "0.2799",
          dailyTradeCount: 1,
        });
        expect(runtime.executionTracker.canRestartSafely()).toBe(true);
        expect(runtime.getStatus()).toMatchObject({
          masterState: "STOPPED",
          unresolvedExecutionCount: 0,
          executionReady: false,
        });
        database.close();
        database = undefined;
      }
    } finally {
      database?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("keeps fully hydrated unresolved cycles reconcilable and reserves capital until they resolve", async () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-unresolved-restart-"));
    let database: EngineDatabase | undefined;
    try {
      database = persistExecutionInDatabase(directory, true);
      database.close();
      database = new EngineDatabase({ path: join(directory, "state.sqlite") });
      const runtime = new MarketEngineRuntime({
        symbols: [],
        initialBalances: RESTART_INITIAL_BALANCES,
        capital: RESTART_CAPITAL,
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      expect(runtime.getStatus()).toMatchObject({
        masterState: "ERROR",
        unresolvedExecutionCount: 1,
        executionReady: false,
      });
      expect(runtime.paperExecutor.getExecutionStatus().unresolvedExecutionCount).toBe(1);
      expect(runtime.capitalManager.getStatus().reservations[0]?.status).toBe("ACTIVE");
      await expect(runtime.start()).rejects.toThrow(/unresolved; restart is blocked/);
      expect(database.connection.prepare(
        "SELECT status FROM capital_reservations",
      ).get()).toEqual({ status: "ACTIVE" });

      const [cycle] = runtime.executionTracker.getStatus().unresolvedExecutions;
      const reconciled = runtime.paperExecutor.reconcileExecution(
        cycle!.id,
        createOpportunity(market, "0.1"),
        market,
        { buy: { status: "filled" } },
      );
      expect(reconciled).toMatchObject({ success: true, trade: { netProfit: "0.2799" } });
      expect(runtime.executionTracker.getStatus().unresolvedExecutionCount).toBe(0);
      expect(runtime.capitalManager.getStatus().activeGlobalExposure).toBe("0");
      expect(database.connection.prepare(
        "SELECT status, resolution FROM execution_cycles WHERE id = ?",
      ).get(cycle!.id)).toEqual({ status: "resolved", resolution: "paired-fill" });
      expect(database.connection.prepare(
        "SELECT status FROM capital_reservations WHERE execution_id = ?",
      ).get(cycle!.id)).toEqual({ status: "RELEASED" });
    } finally {
      database?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("restores an API-seeded wallet whose first fill rounded a high-precision baseline balance", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-precise-api-wallet-"));
    const path = join(directory, "state.sqlite");
    let database: EngineDatabase | undefined;
    try {
      const startup = createApiRuntime({
        [DATABASE_PATH_ENV]: path,
        [PAPER_WALLET_BASELINE_ENV]: JSON.stringify([
          { exchange: "binance", asset: "USDT", balance: "1000.12345678901234567890123" },
          { exchange: "bybit", asset: "BTC", balance: "2" },
          { exchange: "okx", asset: "ETH", balance: "1.2345678901234567890123456789" },
        ]),
      });
      database = startup.engineDatabase;
      const { runtime } = startup;
      expect(runtime.wallet.getBalance("binance", "USDT")).toBe("1000.12345678901234567890123");
      runtime.updateCapitalConfig(RESTART_CAPITAL);
      runtime.executionTracker.setStarting();
      runtime.executionTracker.setRunning();
      expect(runtime.paperExecutor.execute(createOpportunity(market, "0.1"), market).success).toBe(true);
      expect(runtime.wallet.getBalance("binance", "USDT")).toBe("990.21355678901234568");
      database?.close();

      const restart = createApiRuntime({ [DATABASE_PATH_ENV]: path });
      database = restart.engineDatabase;
      expect(restart.runtime.getStatus()).toMatchObject({ masterState: "STOPPED", startupError: null });
      expect(restart.runtime.wallet.getBalance("binance", "USDT")).toBe("990.21355678901234568");
      expect(restart.runtime.wallet.getBalance("okx", "ETH")).toBe("1.2345678901234567890123456789");
      expect(restart.runtime.getTrades()).toHaveLength(1);
    } finally {
      database?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("blocks every paper mutation on invalid API configuration and leaves the financial database unopened", async () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-invalid-wallet-config-"));
    const path = join(directory, "state.sqlite");
    let database: EngineDatabase | undefined;
    try {
      database = persistExecutionInDatabase(directory, true);
      const { cycleId } = readResolution(database);
      const persisted = database.connection.serialize();
      database.close();
      database = undefined;

      const startup = createApiRuntime({
        [DATABASE_PATH_ENV]: path,
        [PAPER_WALLET_BASELINE_ENV]: '[{"exchange":"binance","asset":"USDT","balance":"-1"}]',
      });
      database = startup.engineDatabase;
      expect(database).toBeUndefined();
      const { runtime } = startup;
      await expect(runtime.start()).rejects.toThrow(/Initial balance for binance:USDT/);
      const existing = createOpportunity(market, "0.1");
      const blocked = { success: false, reason: expect.stringContaining(`Invalid ${PAPER_WALLET_BASELINE_ENV}`) };
      expect(runtime.paperExecutor.execute(createOpportunity(market, "0.11"), market)).toEqual(blocked);
      expect(runtime.paperExecutor.reconcileExecution(cycleId, existing, market, { buy: { status: "filled" } })).toEqual(blocked);
      expect(runtime.paperExecutor.recoverExecution(
        cycleId,
        createRecoveryRequest(existing, "blocked-invalid-config", "0.06", "bybit"),
      )).toEqual(blocked);
      expect(runtime.getPortfolio()).toEqual({ exchanges: {}, totalBalances: {} });
      expect(runtime.getCapitalStatus().reservations).toEqual([]);

      database = new EngineDatabase({ path });
      expect(database.connection.serialize().equals(persisted)).toBe(true);
    } finally {
      database?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("persists safe increases during execution and restores the saved limits before interrupted reservations", async () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-durable-active-capital-"));
    const path = join(directory, "state.sqlite");
    let database = new EngineDatabase({ path });
    try {
      const runtime = new MarketEngineRuntime({
        initialBalances: RESTART_INITIAL_BALANCES,
        capital: { globalMaxCapitalAllocation: "40", exchangeAllocations: { binance: "25", bybit: "15" } },
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      runtime.executionTracker.setStarting();
      runtime.executionTracker.setRunning();
      const pending = runtime.paperExecutor.execute(createOpportunity(market, "0.1"), market, {
        buy: { status: "pending" }, sell: { status: "pending" },
      });
      expect(pending).toMatchObject({ success: false, unresolved: true });
      expect(runtime.executionTracker.getStatus().activeExecutionCount).toBe(1);
      const before = database.connection.serialize();
      expect(() => runtime.capitalManager.updateConfig({
        globalMaxCapitalAllocation: "39", exchangeAllocations: { binance: "24" },
      })).toThrow(/cannot be reduced while executions are active or unresolved/);
      expect(database.connection.serialize().equals(before)).toBe(true);
      const updated = runtime.capitalManager.updateConfig({
        globalMaxCapitalAllocation: "45", exchangeAllocations: { binance: "26", bybit: "18" },
      });
      expect(updated.activeGlobalExposure).toBe("20.4204");
      database.close();
      database = new EngineDatabase({ path });

      const restarted = new MarketEngineRuntime({ executionPersistence: new ExecutionPersistenceRepository(database) });
      expect(restarted.startupHydrationError).toBeNull();
      expect(restarted.getCapitalStatus()).toEqual(updated);
      expect(restarted.executionTracker.getStatus().unresolvedExecutionCount).toBe(1);
      await expect(restarted.start()).rejects.toThrow(/restart is blocked pending reconciliation/);
      expect(() => restarted.updateCapitalConfig({ exchangeAllocations: { bybit: "17" } }))
        .toThrow(/cannot be reduced while executions are active or unresolved/);
      expect(database.connection.prepare("SELECT active_global_capital_limit, bybit_allocation FROM capital_configuration").get())
        .toEqual({ active_global_capital_limit: "45", bybit_allocation: "18" });
    } finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each([
    {
      failure: "persisted aggregate exposure exceeds the effective startup ceiling",
      capital: { maximumSafetyCapitalLimit: "18", globalMaxCapitalAllocation: "18", exchangeAllocations: { binance: "9", bybit: "9" } },
      initialBalances: RESTART_INITIAL_BALANCES,
      error: "Persisted reservations exceed the active global capital limit.",
    },
    {
      failure: "a persisted reservation exceeds its configured allocation",
      capital: { ...RESTART_CAPITAL, exchangeAllocations: { binance: "9", bybit: "10" } },
      initialBalances: RESTART_INITIAL_BALANCES,
      error: "Persisted reservations exceed the binance capital allocation.",
    },
    {
      failure: "legacy reservations have no durable or explicit startup allocation",
      capital: undefined,
      initialBalances: RESTART_INITIAL_BALANCES,
      error: "Existing reservations require explicit startup capital limits and exchange allocations when no persisted capital configuration exists.",
    },
    {
      failure: "a persisted allocation omits an exchange holding exposure",
      capital: undefined,
      initialBalances: RESTART_INITIAL_BALANCES,
      missingExchangeAllocation: true,
      error: "Persisted reservations require an explicit bybit capital allocation.",
    },
    {
      failure: "the configured baseline differs from the persisted baseline",
      capital: RESTART_CAPITAL,
      initialBalances: { ...RESTART_INITIAL_BALANCES, binance: { USDT: "999" } },
      error: "Configured initial balance for binance:USDT does not match the persisted wallet baseline.",
    },
    {
      failure: "the persisted baseline contradicts the ledger with configuration omitted",
      capital: RESTART_CAPITAL,
      initialBalances: undefined,
      contradictoryBalance: "999",
      error: "Persisted wallet baseline for binance:USDT does not match ledger history.",
    },
  ])("blocks startup and all paper writes when $failure", async ({ capital, initialBalances, contradictoryBalance, missingExchangeAllocation, error }) => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-blocked-hydration-"));
    let database: EngineDatabase | undefined;
    try {
      database = persistExecutionInDatabase(directory, true);
      const { id: cycleId } = database.connection.prepare(
        "SELECT id FROM execution_cycles WHERE status = 'unresolved'",
      ).get() as { id: string };
      database.close();
      database = new EngineDatabase({ path: join(directory, "state.sqlite") });
      if (missingExchangeAllocation) {
        database.connection.prepare("INSERT INTO capital_configuration VALUES (1, '50', '50', '40', NULL, NULL, ?)")
          .run(Date.now());
      }
      if (contradictoryBalance !== undefined) {
        database.connection.prepare(`
          UPDATE wallet_initial_baseline_balances SET balance = ? WHERE exchange = 'binance' AND asset = 'USDT'
        `).run(contradictoryBalance);
      }
      const persistedBefore = database.connection.serialize();
      const runtime = new MarketEngineRuntime({
        initialBalances,
        capital,
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      const now = Date.now();
      const getMemoryState = () => ({
        portfolio: runtime.getPortfolio(),
        walletHistory: runtime.wallet.getTransactions(),
        risk: runtime.riskManager.getStatus(now),
        capital: runtime.getCapitalStatus(),
        executions: runtime.paperExecutor.getExecutionStatus(),
        tracker: runtime.executionTracker.getStatus(),
        trades: runtime.getTrades(),
      });
      const memoryBefore = getMemoryState();

      expect(runtime.getStatus()).toMatchObject({
        masterState: "ERROR",
        startupError: expect.stringContaining(error),
        executionReady: false,
      });
      await expect(runtime.start()).rejects.toThrow(error);
      expect(() => runtime.capitalManager.updateConfig({ globalMaxCapitalAllocation: "20" })).toThrow(error);

      const existingOpportunity = createOpportunity(market, "0.1");
      const rejected = { success: false, reason: `Startup recovery failed: ${error}` };
      expect(runtime.paperExecutor.execute(createOpportunity(market, "0.11"), market)).toEqual(rejected);
      expect(runtime.paperExecutor.reconcileExecution(cycleId, existingOpportunity, market, {
        buy: { status: "filled" },
      })).toEqual(rejected);
      expect(runtime.paperExecutor.recoverExecution(
        cycleId,
        createRecoveryRequest(existingOpportunity, "blocked-recovery", "0.06", "bybit"),
      )).toEqual(rejected);

      expect(getMemoryState()).toEqual(memoryBefore);
      expect(database.connection.serialize().equals(persistedBefore)).toBe(true);
    } finally {
      database?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("preserves legacy resolved reservations until explicit startup allocations validate exposure", async () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-legacy-capital-guard-"));
    let database: EngineDatabase | undefined;
    try {
      database = persistExecutionInDatabase(directory);
      database.connection.exec(`
        UPDATE capital_reservations SET status = 'ACTIVE', released_at = NULL;
        UPDATE execution_context SET reservation_released = 0,
          context_json = json_set(context_json, '$.reservationReleased', json('false'));
      `);
      database.close();
      database = new EngineDatabase({ path: join(directory, "state.sqlite") });
      const before = database.connection.serialize();
      const guarded = new MarketEngineRuntime({ executionPersistence: new ExecutionPersistenceRepository(database) });
      await expect(guarded.start()).rejects.toThrow(/Existing reservations require explicit startup capital limits/);
      expect(readResolution(database)).toMatchObject({ reservationStatus: "ACTIVE", releasedFlag: 0 });
      expect(database.connection.serialize().equals(before)).toBe(true);

      const recovered = new MarketEngineRuntime({
        executionPersistence: new ExecutionPersistenceRepository(database),
        capital: RESTART_CAPITAL,
      });
      expect(recovered.startupHydrationError).toBeNull();
      expect(readResolution(database)).toMatchObject({ reservationStatus: "RELEASED", releasedFlag: 1 });
      expect(recovered.getStatus().startupReconciledReservations).toEqual([readResolution(database).reservationId]);
      expect(recovered.getCapitalStatus().exchangeAllocations).toEqual(RESTART_CAPITAL.exchangeAllocations);
    } finally {
      database?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("retries a committed recovery after restart without repeating its wallet batch", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-recovery-restart-"));
    let database: EngineDatabase | undefined;
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      database = new EngineDatabase({ path: join(directory, "state.sqlite") });
      const localMarket = createMarket();
      const localOpportunity = createOpportunity(localMarket, "0.1");
      const localWallet = createWallet();
      const localRisk = createRiskManager({ minNetProfit: "0.01" });

      const localTracker = new ExecutionTracker();
      localTracker.setStarting();
      localTracker.setRunning();
      const localRepository = new ExecutionPersistenceRepository(database);
      localRepository.reconcileInitialWalletBaseline({
        binance: { USDT: "1000" },
        bybit: { BTC: "2" },
      });
      const localCapital = createPersistedCapitalManager(localRepository);
      const localExecutor = new PaperTradeExecutor(
        localWallet,
        localRisk,
        localCapital,
        localTracker,
        localRepository,
      );
      localExecutor.execute(localOpportunity, localMarket, {
        buy: { status: "filled" },
        sell: { status: "zero" },
      });
      const cycleId = localTracker.getStatus().unresolvedExecutions[0]?.id;
      expect(cycleId).toBeDefined();
      const recordRecovery = vi.spyOn(localTracker, "recordRecovery").mockImplementationOnce(() => {
        throw new Error("Injected tracker reconciliation failure.");
      });
      const request = createRecoveryRequest(localOpportunity, "restart-recovery-1", "0.1", "binance");
      const failedAttempt = localExecutor.recoverExecution(cycleId!, request);
      expect(failedAttempt).toMatchObject({ success: false, unresolved: true });
      const durableTransactionCount = database.connection.prepare(
        "SELECT COUNT(*) AS count FROM wallet_transactions",
      ).get() as { count: number };
      expect(recordRecovery).toHaveBeenCalledOnce();
      database.close();
      database = new EngineDatabase({ path: join(directory, "state.sqlite") });

      const runtime = new MarketEngineRuntime({
        symbols: [],
        initialBalances: { binance: { USDT: "1000" }, bybit: { BTC: "2" } },
        capital: {
          globalMaxCapitalAllocation: "50",
          exchangeAllocations: { binance: "39", bybit: "11" },
        },
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      expect(runtime.executionTracker.getStatus().unresolvedExecutionCount).toBe(1);
      expect(runtime.capitalManager.getStatus().reservations[0]?.status).toBe("ACTIVE");
      const balancesBeforeRetry = runtime.wallet.getPortfolioSummary();
      const pnlBeforeRetry = runtime.riskManager.getStatus().dailyNetProfit;

      const retried = runtime.paperExecutor.recoverExecution(cycleId!, request);

      expect(retried).toMatchObject({ success: true, resolved: true });
      expect(runtime.wallet.getPortfolioSummary()).toEqual(balancesBeforeRetry);
      expect(runtime.riskManager.getStatus().dailyNetProfit).not.toBe(pnlBeforeRetry);
      expect(runtime.executionTracker.getStatus().unresolvedExecutionCount).toBe(0);
      expect(runtime.capitalManager.getStatus().reservations[0]?.status).toBe("RELEASED");
      expect(database.connection.prepare(
        "SELECT COUNT(*) AS count FROM wallet_transactions",
      ).get()).toEqual(durableTransactionCount);
      expect(database.connection.prepare(
        "SELECT COUNT(*) AS count FROM paper_recoveries WHERE recovery_id = 'restart-recovery-1'",
      ).get()).toEqual({ count: 1 });
    } finally {
      database?.close();
      report.mockRestore();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("fails closed without repairing a persisted wallet ledger mismatch", async () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-corrupt-ledger-"));
    let database: EngineDatabase | undefined;
    try {
      database = persistExecutionInDatabase(directory);
      database.connection.prepare(`
        UPDATE wallet_balances SET balance = '999'
        WHERE exchange = 'binance' AND asset = 'USDT'
      `).run();
      database.close();
      database = new EngineDatabase({ path: join(directory, "state.sqlite") });
      const runtime = new MarketEngineRuntime({
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      expect(runtime.getStatus()).toMatchObject({
        masterState: "ERROR",
        startupError: expect.stringContaining("wallet balance does not match its ledger"),
        executionReady: false,
      });
      expect(database.connection.prepare(`
        SELECT balance FROM wallet_balances WHERE exchange = 'binance' AND asset = 'USDT'
      `).get()).toEqual({ balance: "999" });
      await expect(runtime.start()).rejects.toThrow(/wallet balance does not match its ledger/);
    } finally {
      database?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("fails closed when a persisted reservation no longer matches its execution", () => {
    const directory = mkdtempSync(join(tmpdir(), "arbix-reservation-mismatch-"));
    let database: EngineDatabase | undefined;
    try {
      database = persistExecutionInDatabase(directory);
      database.connection.prepare(`
        UPDATE capital_reservations SET buy_exchange = 'okx'
      `).run();
      database.close();
      database = new EngineDatabase({ path: join(directory, "state.sqlite") });
      const runtime = new MarketEngineRuntime({
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      expect(runtime.getStatus()).toMatchObject({
        masterState: "ERROR",
        startupError: expect.stringContaining("reservation ownership/status mismatch"),
        executionReady: false,
      });
      expect(database.connection.prepare(
        "SELECT buy_exchange, status FROM capital_reservations",
      ).get()).toEqual({ buy_exchange: "okx", status: "RELEASED" });
    } finally {
      database?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("keeps a sell fill visible when the buy exchange lacks its configured fee asset", () => {
    const restore = setPaperFeeAsset("binance", {
      kind: "third",
      asset: "BNB",
      quotePerUnit: "300",
    });
    try {
      opportunity = createOpportunity(market, "0.1");
      const tracker = new ExecutionTracker();
      tracker.setStarting();
      tracker.setRunning();
      executor = new PaperTradeExecutor(wallet, undefined, undefined, tracker);
      const result = executor.execute(opportunity, market, {
        buy: { status: "filled" },
        sell: { status: "filled" },
      });

      expect(result).toMatchObject({ success: false, unresolved: true });
      expect(wallet.getBalance("binance", "USDT")).toBe("1000");
      expect(wallet.getBalance("binance", "BNB")).toBe("0");
      expect(wallet.getBalance("bybit", "BTC")).toBe("1.9");
      expect(wallet.getBalance("bybit", "USDT")).toBe("10.1898");
      expect(tracker.getStatus().unresolvedExecutions[0]).toMatchObject({
        buyLeg: { status: "failed", filledAmount: "0" },
        sellLeg: { status: "filled", filledAmount: "0.1" },
      });
      expect(executor.getTrades()).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it("safely reconciles cumulative partial fills once and releases capital only after resolution", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    const riskManager = createRiskManager({ minNetProfit: "0.01" });
    executor = new PaperTradeExecutor(wallet, riskManager, capital, tracker);

    const first = executor.execute(opportunity, market, {
      buy: { status: "partial", filledQuantity: "0.04" },
      sell: { status: "filled" },
    });
    expect(first).toMatchObject({ success: false, unresolved: true });
    expect(capital.getStatus().activeGlobalExposure).not.toBe("0");

    const cycleId = "paired-1";
    const recoveredOpportunity = refreshOpportunity(opportunity);
    const recovered = executor.reconcileExecution(
      cycleId,
      recoveredOpportunity,
      market,
      { buy: { status: "filled" } },
    );

    expect(recovered.success).toBe(true);
    if (!recovered.success) return;
    expect(recovered.trade.quantity).toBe("0.1");
    expect(recovered.trade.netProfit).toBe("0.2799");
    expect(wallet.getBalance("binance", "BTC")).toBe("0.1");
    expect(wallet.getBalance("bybit", "BTC")).toBe("1.9");
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
    expect(riskManager.getStatus()).toMatchObject({ dailyNetProfit: "0.2799", dailyTradeCount: 1 });
    expect(capital.getStatus().activeGlobalExposure).toBe("0");
    expect(capital.getStatus().reservations[0]?.status).toBe("RELEASED");
    expect(executor.getTrades()).toHaveLength(1);

    const balancesAfterRecovery = wallet.getPortfolioSummary();
    const repeated = executor.reconcileExecution(cycleId, recoveredOpportunity, market, {});
    expect(repeated).toEqual(recovered);
    expect(wallet.getPortfolioSummary()).toEqual(balancesAfterRecovery);
    expect(executor.getTrades()).toHaveLength(1);
  });

  it("recovers an unknown leg from a later authoritative paper fill", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    executor = new PaperTradeExecutor(wallet, undefined, undefined, tracker);
    const initial = executor.execute(opportunity, market, {
      buy: { status: "unknown" },
      sell: { status: "filled" },
    });
    expect(initial).toMatchObject({ success: false, unresolved: true });

    const result = executor.reconcileExecution(
      "paired-1",
      refreshOpportunity(opportunity),
      market,
      { buy: { status: "filled" } },
    );
    expect(result.success).toBe(true);
    expect(wallet.getBalance("binance", "BTC")).toBe("0.1");
    expect(tracker.getStatus().unresolvedExecutionCount).toBe(0);
    expect(executor.getTrades()).toHaveLength(1);
  });

  it("rejects stale, invalid and insufficient order-book snapshots before wallet mutation", () => {
    const stale = {
      ...opportunity,
      orderBooks: {
        ...opportunity.orderBooks,
        buy: { ...opportunity.orderBooks.buy, observedAt: Date.now() - 3_000 },
      },
    };
    expect(executor.execute(stale, market)).toMatchObject({ success: false, reason: "Stale buy order-book snapshot." });

    const disconnected = {
      ...opportunity,
      orderBooks: {
        ...opportunity.orderBooks,
        buy: { ...opportunity.orderBooks.buy, connected: false },
      },
    };
    expect(executor.execute(disconnected, market)).toMatchObject({ success: false, reason: "Invalid or disconnected buy order-book snapshot." });

    const insufficient = {
      ...opportunity,
      orderBooks: {
        ...opportunity.orderBooks,
        buy: {
          ...opportunity.orderBooks.buy,
          asks: [{ price: "99", quantity: "0.05" }],
        },
      },
    };
    expect(executor.execute(insufficient, market)).toMatchObject({
      success: false,
      reason: "Insufficient order-book depth for the requested paper execution quantity.",
    });
    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "BTC")).toBe("2");
  });

  it("preserves Decimal precision for fractional partial fills", () => {
    market.exchanges.binance!.quantityStepSize = "0.000000001";
    market.exchanges.binance!.minQuantity = "0.000000001";
    market.exchanges.bybit!.quantityStepSize = "0.000000001";
    market.exchanges.bybit!.minQuantity = "0.000000001";
    market.exchanges.binance!.minNotional = "0.000001";
    market.exchanges.bybit!.minNotional = "0.000001";
    opportunity = createOpportunity(market, "0.123456789");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    executor = new PaperTradeExecutor(wallet, undefined, undefined, tracker);

    const result = executor.execute(opportunity, market, {
      buy: { status: "partial", filledQuantity: "0.000000123" },
      sell: { status: "partial", filledQuantity: "0.000000124" },
    });

    expect(result).toMatchObject({ success: false, unresolved: true });
    const execution = tracker.getStatus().unresolvedExecutions[0];
    expect(execution).toBeDefined();
    expect(new Decimal(execution!.buyLeg.filledAmount).eq("0.000000123")).toBe(true);
    expect(new Decimal(execution!.sellLeg.filledAmount).eq("0.000000124")).toBe(true);
  });

  it("blocks safe shutdown while a paper cycle remains incomplete", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker(100);
    tracker.setStarting();
    tracker.setRunning();
    executor = new PaperTradeExecutor(wallet, undefined, undefined, tracker);
    const result = executor.execute(opportunity, market, {
      buy: { status: "partial", filledQuantity: "0.04" },
      sell: { status: "filled" },
    });
    expect(result).toMatchObject({ success: false, unresolved: true });

    const stopped = tracker.requestStop();
    expect(stopped.state).toBe("ERROR");
    expect(stopped.unresolvedExecutionCount).toBe(1);
    expect(stopped.executionReady).toBe(false);
  });

  it("returns detached per-leg residual diagnostics for active executions", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    executor = new PaperTradeExecutor(wallet, undefined, undefined, tracker);
    executor.execute(opportunity, market, {
      buy: { status: "partial", filledQuantity: "0.04" },
      sell: { status: "filled" },
    });

    const status = executor.getExecutionStatus();
    expect(status.unresolvedExecutions[0]).toMatchObject({
      cycleId: "paired-1",
      symbol: SYMBOL,
      expectedQuantity: "0.1",
      buyLeg: { residualBaseExposure: "0", residualQuoteExposure: "5.94" },
      sellLeg: { residualBaseExposure: "0.06", residualQuoteExposure: "0" },
    });
    (status.unresolvedExecutions[0]!.buyLeg as { filledAmount: string }).filledAmount = "999";
    expect(executor.getExecutionStatus().unresolvedExecutions[0]?.buyLeg.filledAmount).toBe("0.04");
  });

  it("keeps a reservation active when capital release fails and retries only after safe resolution", () => {
    opportunity = createOpportunity(market, "0.1");
    const tracker = new ExecutionTracker();
    tracker.setStarting();
    tracker.setRunning();
    const capital = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "39", bybit: "11" },
    });
    const release = vi.spyOn(capital, "release").mockImplementation(() => {
      throw new Error("Injected capital release failure.");
    });
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    executor = new PaperTradeExecutor(wallet, undefined, capital, tracker);

    const result = executor.execute(opportunity, market);
    expect(result.success).toBe(true);
    expect(release).toHaveBeenCalledOnce();
    expect(capital.getStatus().activeGlobalExposure).not.toBe("0");
    expect(capital.getStatus().reservations[0]?.status).toBe("ACTIVE");
    expect(diagnostic).toHaveBeenCalledWith(
      expect.stringContaining("Capital reservation release failed"),
      expect.any(Error),
    );

    release.mockRestore();
    const retry = executor.reconcileExecution("paired-1", refreshOpportunity(opportunity), market, {});
    expect(retry.success).toBe(true);
    expect(capital.getStatus().activeGlobalExposure).toBe("0");
    expect(capital.getStatus().reservations[0]?.status).toBe("RELEASED");
  });
});

describe("verified legacy wallet baseline onboarding", () => {
  const original = {
    binance: { BTC: "0", USDT: "1000" },
    bybit: { BTC: "2", USDT: "0" },
    okx: RESTART_INITIAL_BALANCES.okx,
  };
  let directory: string;
  let databasePath: string;
  let backupPath: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "arbix-legacy-onboarding-"));
    databasePath = join(directory, "legacy.sqlite");
    backupPath = join(directory, "before-onboarding.sqlite");
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  function createLegacyHistory(version = 2) {
    const connection = new Database(databasePath);
    try {
      connection.pragma("foreign_keys = ON");
      if (version === 2) connection.pragma("journal_mode = WAL");
      runMigrations(connection, ENGINE_DATABASE_MIGRATIONS.slice(0, version));
      const repository = new ExecutionPersistenceRepository({
        connection,
        transaction: (work) => connection.transaction(() => work(connection))(),
      });
      const market = createMarket();
      const wallet = new VirtualWallet(RESTART_INITIAL_BALANCES);
      const tracker = new ExecutionTracker();
      tracker.setStarting();
      tracker.setRunning();
      const capital = createPersistedCapitalManager(repository);
      const risk = createRiskManager({ minNetProfit: "0.01", maxDailyTrades: 20 });
      const executor = new PaperTradeExecutor(wallet, risk, capital, tracker, repository);
      expect(executor.execute(createOpportunity(market, "0.1"), market).success).toBe(true);
      const recoveryOpportunity = createOpportunity(market, "0.09");
      const unmatched = executor.execute(recoveryOpportunity, market, {
        buy: { status: "filled" }, sell: { status: "zero" },
      });
      if (!("unresolved" in unmatched)) throw new Error("Expected an unmatched fill in the legacy fixture.");
      expect(executor.recoverExecution(
        unmatched.cycleId,
        createRecoveryRequest(recoveryOpportunity, "legacy-recovery", "0.09", "binance"),
      )).toMatchObject({ success: true, resolved: true });
      const partial = executor.execute(createOpportunity(market, "0.095"), market, {
        buy: { status: "partial", filledQuantity: "0.04" }, sell: { status: "filled" },
      });
      if (!("unresolved" in partial)) throw new Error("Expected a partial fill in the legacy fixture.");
      connection.exec("DELETE FROM capital_configuration");
      return { wallet, tracker, capital, risk, executor, cycleId: partial.cycleId };
    } finally {
      connection.close();
    }
  }

  function review() {
    const result = onboardLegacyWalletBaseline({ databasePath, initialBalances: original, capital: RESTART_CAPITAL });
    if (result.outcome !== "dry-run") throw new Error("Expected a legacy database without a baseline.");
    return result;
  }

  function apply(token: string, initialBalances = original) {
    return onboardLegacyWalletBaseline({
      databasePath, initialBalances, capital: RESTART_CAPITAL, approval: { token, backupPath },
    });
  }

  it.each([1, 2])("reviews and onboards populated v%i data with a verified pre-migration backup", async (version) => {
    const expected = createLegacyHistory(version);
    const originalBytes = readFileSync(databasePath);
    const originalFiles = readdirSync(directory);
    const inspected = review();
    expect(inspected).toMatchObject({ sourceSchemaVersion: version, unresolvedExecutionCount: 1 });
    expect(inspected.ledgerVerified).toEqual([
      { exchange: "binance", asset: "BTC", balance: "0" },
      { exchange: "binance", asset: "USDT", balance: "1000" },
      { exchange: "bybit", asset: "BTC", balance: "2" },
      { exchange: "bybit", asset: "USDT", balance: "0" },
    ]);
    expect(inspected.operatorSuppliedWithoutLedgerEvidence).toEqual([
      { exchange: "okx", asset: "ETH", balance: original.okx.ETH },
    ]);
    expect(readdirSync(directory)).toEqual(originalFiles);
    expect(readFileSync(databasePath).equals(originalBytes)).toBe(true);
    expect(review().approvalToken).toBe(inspected.approvalToken);

    expect(apply(inspected.approvalToken)).toMatchObject({ outcome: "applied", backupPath });
    expect(readFileSync(backupPath).equals(originalBytes)).toBe(true);
    const updated = readFileSync(databasePath);
    expect(apply(inspected.approvalToken).outcome).toBe("already-onboarded");
    expect(() => apply(inspected.approvalToken, { ...original, okx: { ETH: "0" } })).toThrow(/does not match/);
    expect(readFileSync(databasePath).equals(updated)).toBe(true);

    const database = new EngineDatabase({ path: databasePath });
    try {
      const runtime = new MarketEngineRuntime({
        capital: RESTART_CAPITAL,
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      const now = Date.now();
      expect(runtime.startupHydrationError).toBeNull();
      expect(runtime.getPortfolio()).toEqual(expected.wallet.getPortfolioSummary());
      expect(runtime.getTrades()).toEqual(expected.executor.getTrades());
      expect(runtime.getCapitalStatus()).toEqual(expected.capital.getStatus());
      expect(runtime.riskManager.getStatus(now)).toEqual(expected.risk.getStatus(now));
      const [priorCycle] = expected.tracker.getStatus().unresolvedExecutions;
      const [priorExecution] = expected.executor.getExecutionStatus().unresolvedExecutions;
      expect(runtime.executionTracker.getStatus().unresolvedExecutions)
        .toEqual([{ ...priorCycle, reason: priorExecution!.reason }]);
      expect(runtime.paperExecutor.getExecutionStatus()).toEqual(expected.executor.getExecutionStatus());
      await expect(runtime.start()).rejects.toThrow(/unresolved; restart is blocked/);
    } finally {
      database.close();
    }
  });

  it("requires explicit matching ledger assets and approval of the exact reviewed baseline", () => {
    createLegacyHistory();
    const before = readFileSync(databasePath);
    expect(() => onboardLegacyWalletBaseline({
      databasePath, initialBalances: { ...original, binance: { USDT: "1000" } },
    })).toThrow(/Supply an explicit original balance for ledger asset binance:BTC/);
    expect(() => onboardLegacyWalletBaseline({
      databasePath, initialBalances: { ...original, binance: { BTC: "0", USDT: "999" } },
    })).toThrow(/does not match ledger history/);
    expect(() => onboardLegacyWalletBaseline({
      databasePath, initialBalances: { ...original, okx: { ETH: "-1" } },
    })).toThrow(/finite nonnegative decimal string/);
    const checked = review();
    expect(() => apply(checked.approvalToken, { ...original, okx: { ETH: "3" } })).toThrow(/Approval does not match/);
    expect(existsSync(backupPath)).toBe(false);
    expect(readFileSync(databasePath).equals(before)).toBe(true);
  });

  it.each([
    ["wallet balance", "UPDATE wallet_balances SET balance = '999' WHERE exchange = 'binance' AND asset = 'USDT'", /balance does not match its ledger/],
    ["execution context", "UPDATE execution_context SET context_json = json_set(context_json, '$.buyBook', null)", /order book|order-book|snapshot/i],
    ["recovery record", "UPDATE paper_recoveries SET residual_base_exposure = '1'", /recovery context mismatch/],
    ["reservation ownership", "UPDATE capital_reservations SET buy_exchange = 'okx'", /reservation ownership\/status mismatch/],
    ["risk totals", "UPDATE risk_daily_state SET daily_net_profit = '999'", /daily totals do not reconcile/],
    ["capital ceiling", "INSERT INTO capital_configuration VALUES (1, '100', '50', NULL, NULL, NULL, 1)", /USD 50 hard maximum/],
    ["partial stored baseline", "INSERT INTO wallet_initial_baseline_balances VALUES ('okx', 'ETH', '1')", /baseline is incomplete/],
  ])("rejects contradictory %s without modifying the source", (_case, sql, error) => {
    createLegacyHistory();
    const database = new Database(databasePath, { fileMustExist: true });
    try {
      database.exec(sql);
    } finally {
      database.close();
    }
    const before = readFileSync(databasePath);
    expect(review).toThrow(error);
    expect(readFileSync(databasePath).equals(before)).toBe(true);
    expect(existsSync(backupPath)).toBe(false);
  });

  it("keeps a pre-existing backup and prevents onboarding while the engine owns the writer lock", () => {
    createLegacyHistory();
    const inspected = review();
    const database = new EngineDatabase({ path: databasePath });
    try {
      expect(review).toThrow(/writer lock/);
      expect(() => apply(inspected.approvalToken)).toThrow(/writer lock/);
      expect(existsSync(backupPath)).toBe(false);
    } finally {
      database.close();
    }
    const ownBackup = new Database(backupPath);
    ownBackup.close();
    const originalBackup = readFileSync(backupPath);
    const before = readFileSync(databasePath);
    expect(() => apply(review().approvalToken)).toThrow(/EEXIST/);
    expect(readFileSync(backupPath).equals(originalBackup)).toBe(true);
    expect(readFileSync(databasePath).equals(before)).toBe(true);
  });

  it("rolls back partial baseline insertion and leaves paper execution blocked after failure", async () => {
    const { cycleId } = createLegacyHistory();
    const raw = new Database(databasePath, { fileMustExist: true });
    try {
      raw.exec(`
        CREATE TRIGGER block_legacy_baseline BEFORE INSERT ON wallet_initial_baseline_balances
        WHEN NEW.exchange = 'bybit' BEGIN SELECT RAISE(ABORT, 'injected baseline insertion failure'); END;
      `);
    } finally {
      raw.close();
    }
    const before = readFileSync(databasePath);
    expect(() => apply(review().approvalToken)).toThrow(/injected baseline insertion failure/);
    expect(readFileSync(backupPath).equals(before)).toBe(true);
    expect(readFileSync(databasePath).equals(before)).toBe(true);
    const database = new EngineDatabase({ path: databasePath });
    try {
      expect(database.connection.prepare("SELECT count(*) AS count FROM wallet_initial_baseline").get()).toEqual({ count: 0 });
      expect(database.connection.prepare("SELECT count(*) AS count FROM wallet_initial_baseline_balances").get()).toEqual({ count: 0 });
      const runtime = new MarketEngineRuntime({
        initialBalances: original,
        capital: RESTART_CAPITAL,
        executionPersistence: new ExecutionPersistenceRepository(database),
      });
      await expect(runtime.start()).rejects.toThrow(/baseline is missing/);
      const rejected = { success: false, reason: expect.stringContaining("baseline is missing") };
      const market = createMarket();
      const opportunity = createOpportunity(market, "0.095");
      expect(runtime.paperExecutor.execute(opportunity, market)).toEqual(rejected);
      expect(runtime.paperExecutor.reconcileExecution(cycleId, opportunity, market, {})).toEqual(rejected);
      expect(runtime.paperExecutor.recoverExecution(
        cycleId, createRecoveryRequest(opportunity, "after-failed-onboarding", "0.07", "bybit"),
      )).toEqual(rejected);
      expect(database.connection.prepare("SELECT count(*) AS count FROM execution_cycles").get()).toEqual({ count: 3 });
    } finally {
      database.close();
    }
  });

  it("rejects a stale review and rolls back a trigger that would change financial history", () => {
    createLegacyHistory();
    const inspected = review();
    const database = new Database(databasePath, { fileMustExist: true });
    try {
      database.exec(`
        CREATE TRIGGER alter_legacy_wallet AFTER INSERT ON wallet_initial_baseline_balances BEGIN
          UPDATE wallet_balances SET balance = '0' WHERE exchange = 'binance' AND asset = 'USDT';
        END;
      `);
    } finally {
      database.close();
    }
    const before = readFileSync(databasePath);
    expect(() => apply(inspected.approvalToken)).toThrow(/Approval does not match/);
    expect(existsSync(backupPath)).toBe(false);
    expect(() => apply(review().approvalToken)).toThrow(/did not preserve the reviewed inventory and financial records/);
    expect(readFileSync(databasePath).equals(before)).toBe(true);
    expect(readFileSync(backupPath).equals(before)).toBe(true);
  });

  it("accepts an explicit dry-run and approval through the CLI", () => {
    createLegacyHistory(1);
    const baselinePath = join(directory, "original-baseline.json");
    writeFileSync(baselinePath, JSON.stringify(Object.entries(original).flatMap(([exchange, assets]) =>
      Object.entries(assets).map(([asset, balance]) => ({ exchange, asset, balance })))));
    const cwd = fileURLToPath(new URL("../../", import.meta.url));
    const cli = fileURLToPath(new URL("../persistence/onboard-wallet-baseline-cli.ts", import.meta.url));
    const call = (...action: string[]) => spawnSync(process.execPath, [
      "--import", "tsx", cli, "--db", databasePath, "--baseline", baselinePath, ...action,
    ], { cwd, encoding: "utf8", timeout: 20_000, env: {
      ...process.env, MAX_SAFETY_CAPITAL_LIMIT: "50", [CAPITAL_ALLOCATIONS_ENV]: JSON.stringify(RESTART_CAPITAL),
    } });

    const dryRun = call("--dry-run");
    expect(dryRun.status, dryRun.stderr).toBe(0);
    const review = JSON.parse(dryRun.stdout) as { outcome: string; approvalToken: string };
    expect(review.outcome).toBe("dry-run");
    const withoutApproval = call("--apply", "--backup", backupPath);
    expect(withoutApproval.status).toBe(1);
    expect(existsSync(backupPath)).toBe(false);
    const approved = call("--apply", "--approve", review.approvalToken, "--backup", backupPath);
    expect(approved.status, approved.stderr).toBe(0);
    expect(JSON.parse(approved.stdout)).toMatchObject({ outcome: "applied", backupPath });
  }, 30_000);
});
