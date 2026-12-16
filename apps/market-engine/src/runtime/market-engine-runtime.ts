import { Decimal } from "decimal.js";
import {
  discoverMarkets,
  type ExchangeId,
  type MarketDiscoveryResult,
  type SpotMarket,
} from "../market/market-discovery.js";

import {
  mapMarkets,
  type MappedMarket,
  type MarketMappingResult,
} from "../market/market-mapper.js";

import { BinanceOrderBookClient } from "../adapters/binance/binance-orderbook-client.js";
import { BybitOrderBookClient } from "../adapters/bybit/bybit-orderbook-client.js";
import { OkxOrderBookClient } from "../adapters/okx/okx-orderbook-client.js";
import { scanArbitrage } from "../arbitrage/arbitrage-scanner.js";
import { orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import type {
  ExecutionPersistenceRepository,
  PersistedInitialWalletBaseline,
  PersistedRuntimeState,
} from "../persistence/execution-persistence-repository.js";
import {
  CapitalAllocationManager,
  type CapitalAllocationConfig,
  type CapitalAllocationUpdateConfig,
} from "../portfolio/capital-allocation-manager.js";
import { PaperTradeExecutor } from "../portfolio/paper-trade-executor.js";
import { VirtualWallet, type InitialWalletBalances } from "../portfolio/virtual-wallet.js";
import { RiskManager } from "../risk/risk-manager.js";
import { ExecutionTracker } from "./execution-tracker.js";

type Adapter = {
  start(): void;
  stop(): Promise<void>;
};

export interface AdapterShutdownFailure {
  readonly adapter: string;
  readonly reason: string;
}

const DEFAULT_SYMBOLS = [
  "BTC",
  "ETH",
  "BNB",
  "SOL",
  "XRP",
  "ADA",
  "DOGE",
  "TRX",
  "LINK",
  "LTC",
  "AVAX",
  "DOT",
  "BCH",
  "UNI",
  "TON",
];

const DEFAULT_SCAN_QUANTITIES: Record<string, string> = {
  "BTC/USDT": "0.0005",
  "ETH/USDT": "0.005",
  "BNB/USDT": "0.02",
  "LTC/USDT": "0.1",
  "ADA/USDT": "20",
  "XRP/USDT": "20",
  "TRX/USDT": "200",
  "LINK/USDT": "1",
  "DOGE/USDT": "200",
  "BCH/USDT": "0.02",
  "SOL/USDT": "0.1",
  "DOT/USDT": "2",
  "UNI/USDT": "2",
  "AVAX/USDT": "0.5",
};
export interface MarketEngineRuntimeConfig {
  risk?: {
    maxTradeExposure?: string;
    maxDailyLoss?: string;
    minNetProfit?: string;
    maxConsecutiveFailedTrades?: number;
    cooldownMs?: number;
    maxDailyTrades?: number;
  };
  quantities?: Record<string, string>;
  symbols?: string[];
  initialBalances?: InitialWalletBalances;
  capital?: CapitalAllocationConfig;
  gracefulShutdownTimeoutMs?: number;
  executionPersistence?: ExecutionPersistenceRepository;
  persistenceStartupError?: string;
}

export class MarketEngineRuntime {
  private discovery: MarketDiscoveryResult | null = null;
  private mapping: MarketMappingResult | null = null;
  private selectedMarkets: MappedMarket[] = [];
  private adapters: Adapter[] = [];
  private started = false;
  private starting = false;
  private startCancelled = false;
  private startupTask: Promise<void> | null = null;
  private stopTask: Promise<ReturnType<ExecutionTracker["getStatus"]>> | null =
    null;
  private adapterShutdownFailures: AdapterShutdownFailure[] = [];
  private startedAt: string | null = null;
  private startupError: string | null = null;
  private startupRecoveryError: string | null = null;

  readonly wallet: VirtualWallet;
  readonly riskManager: RiskManager;
  readonly paperExecutor: PaperTradeExecutor;
  readonly capitalManager: CapitalAllocationManager;
  readonly executionTracker: ExecutionTracker;

  constructor(private readonly config: MarketEngineRuntimeConfig = {}) {
    this.wallet = new VirtualWallet(
      config.executionPersistence || config.persistenceStartupError !== undefined
        ? {}
        : config.initialBalances,
    );

    this.riskManager = new RiskManager({
      maxTradeExposure: config.risk?.maxTradeExposure ?? "100",
      maxDailyLoss: config.risk?.maxDailyLoss ?? "25",
      minNetProfit: config.risk?.minNetProfit ?? "0.01",
      maxConsecutiveFailedTrades: config.risk?.maxConsecutiveFailedTrades ?? 3,
      cooldownMs: config.risk?.cooldownMs ?? 60_000,
      maxDailyTrades: config.risk?.maxDailyTrades ?? 20,
    });

    this.executionTracker = new ExecutionTracker(
      config.gracefulShutdownTimeoutMs ?? 30_000,
    );
    this.capitalManager = new CapitalAllocationManager(config.capital, () => {
      const executionStatus = this.executionTracker.getStatus();
      return (
        executionStatus.activeExecutionCount > 0 ||
        executionStatus.unresolvedExecutionCount > 0
      );
    });

    try {
      if (config.persistenceStartupError !== undefined) {
        throw new Error(config.persistenceStartupError);
      }
      let persistedState: PersistedRuntimeState | undefined;
      if (config.executionPersistence) {
        const loadedState = config.executionPersistence.initializeSession();
        const baseline =
          config.executionPersistence.reconcileInitialWalletBaseline(
            this.config.initialBalances,
          );
        this.assertLedgerAgreesWithBaseline(loadedState, baseline);
        persistedState = config.executionPersistence.reconcileResolvedReservations();
        const persistedKeys = new Set(
          persistedState.walletBalances.map(
            (item) => `${item.exchange}:${item.asset}`,
          ),
        );
        this.wallet.restorePersistentState(
          [
            ...baseline.filter(
              (item) => !persistedKeys.has(`${item.exchange}:${item.asset}`),
            ),
            ...persistedState.walletBalances,
          ],
          persistedState.walletTransactions.map((transaction) => ({
            id: transaction.id,
            exchange: transaction.exchange,
            asset: transaction.asset,
            type: transaction.type,
            amount: transaction.amount,
            balanceAfter: transaction.balanceAfter,
            timestamp: transaction.timestamp,
          })),
        );
        this.capitalManager.restoreReservations(
          persistedState.executions.flatMap(({ reservation }) =>
            reservation ? [reservation] : [],
          ),
        );
        const latestRiskState =
          persistedState.riskDailyStates[
            persistedState.riskDailyStates.length - 1
          ];
        this.riskManager.restorePersistentState(latestRiskState);
        this.executionTracker.restoreCycles(
          persistedState.executions.map((execution) => ({
            id: execution.cycleId,
            symbol: execution.symbol,
            expectedQuantity: execution.expectedQuantity,
            startedAt: execution.startedAt,
            buyLeg: {
              exchange: execution.legs[0].exchange,
              status: execution.legs[0].status,
              filledAmount: execution.legs[0].filledAmount,
              residualExposure: execution.resolution === "zero-fill" ? "0" : execution.legs[0].residualExposure,
            },
            sellLeg: {
              exchange: execution.legs[1].exchange,
              status: execution.legs[1].status,
              filledAmount: execution.legs[1].filledAmount,
              residualExposure: execution.resolution === "zero-fill" ? "0" : execution.legs[1].residualExposure,
            },
            status: execution.status,
            resolution: execution.resolution,
            recoveryTransactions: execution.recoveries.map((record) => ({
              ...record,
            })),
            reason: execution.reason,
          })),
        );
      }

      this.paperExecutor = new PaperTradeExecutor(
        this.wallet,
        this.riskManager,
        this.capitalManager,
        this.executionTracker,
        config.executionPersistence,
        persistedState,
      );
    } catch (error) {
      this.startupRecoveryError = error instanceof Error ? error.message : String(error);
      this.paperExecutor = new PaperTradeExecutor(
        this.wallet,
        this.riskManager,
        this.capitalManager,
        this.executionTracker,
        undefined,
        undefined,
        `Startup recovery failed: ${this.startupRecoveryError}`,
      );
    }

    // Fully hydrated unresolved cycles can still be reconciled while startup is blocked.
    if (
      this.startupRecoveryError === null &&
      this.executionTracker.getStatus().unresolvedExecutionCount > 0
    ) {
      this.startupRecoveryError =
        "Persisted execution state is unresolved; restart is blocked pending reconciliation.";
    }
    if (this.startupRecoveryError !== null) {
      this.startupError = `Startup recovery failed: ${this.startupRecoveryError}`;
      this.executionTracker.failStartupRecovery(this.startupError);
    }
  }

  start(): Promise<void> {
    if (this.startupRecoveryError !== null) {
      return Promise.reject(
        new Error(this.startupError ?? this.startupRecoveryError),
      );
    }
    if (this.started || this.starting)
      return this.startupTask ?? Promise.resolve();
    if (this.adapterShutdownFailures.length > 0) {
      return Promise.reject(
        new Error("Bot cannot restart after an adapter shutdown failure."),
      );
    }
    if (!this.executionTracker.canRestartSafely()) {
      return Promise.reject(
        new Error("Bot cannot restart until graceful shutdown is safe."),
      );
    }

    try {
      this.executionTracker.setStarting();
    } catch (error) {
      return Promise.reject(error);
    }
    this.starting = true;
    this.startCancelled = false;
    this.stopTask = null;
    this.adapterShutdownFailures = [];
    this.startupError = null;
    this.startupTask = this.startInternal();
    return this.startupTask;
  }

  private async startInternal(): Promise<void> {
    try {
      const discovery = await discoverMarkets();
      if (this.startCancelled) {
        throw new Error("Runtime startup was cancelled by a stop request.");
      }
      const incompleteRefreshes = this.discovery
        ? this.findIncompleteMetadataRefreshes(
            this.discovery.markets,
            discovery.markets,
          )
        : [];
      const failedExchanges = new Set([
        ...discovery.failedExchanges,
        ...incompleteRefreshes,
      ]);
      if (this.discovery && failedExchanges.size > 0) {
        throw new Error(
          `Market metadata refresh failed for ${[...failedExchanges].join(", ")}; retaining the previous complete metadata snapshot.`,
        );
      }
      const mapping = mapMarkets(discovery.markets);

      this.discovery = discovery;
      this.mapping = mapping;

      const allowedSymbols = new Set(this.config.symbols ?? DEFAULT_SYMBOLS);

      // Only selected crypto markets available on at least two exchanges.
      this.selectedMarkets = mapping.markets.filter((market) => {
        const exchangeCount = Object.values(market.exchanges).filter(
          Boolean,
        ).length;

        return (
          allowedSymbols.has(market.baseAsset) &&
          exchangeCount >= 2 &&
          market.quoteAsset === "USDT"
        );
      });

      const adapters: Adapter[] = [];

      const binanceMarkets = this.selectedMarkets.flatMap((market) => {
        const spot = market.exchanges.binance;
        return spot
          ? [{ symbol: market.symbol, exchangeSymbol: spot.exchangeSymbol }]
          : [];
      });

      const bybitMarkets = this.selectedMarkets.flatMap((market) => {
        const spot = market.exchanges.bybit;
        return spot
          ? [{ symbol: market.symbol, exchangeSymbol: spot.exchangeSymbol }]
          : [];
      });

      const okxMarkets = this.selectedMarkets.flatMap((market) => {
        const spot = market.exchanges.okx;
        return spot
          ? [{ symbol: market.symbol, exchangeSymbol: spot.exchangeSymbol }]
          : [];
      });

      if (binanceMarkets.length) {
        adapters.push(new BinanceOrderBookClient(binanceMarkets));
      }

      if (bybitMarkets.length) {
        adapters.push(new BybitOrderBookClient(bybitMarkets));
      }

      if (okxMarkets.length) {
        adapters.push(new OkxOrderBookClient(okxMarkets));
      }

      this.adapters = adapters;

      for (const adapter of this.adapters) {
        adapter.start();
      }

      this.started = true;
      this.startedAt = new Date().toISOString();
      this.executionTracker.setRunning();
    } catch (error) {
      this.startupError =
        error instanceof Error ? error.message : String(error);

      const shutdownFailures = await this.stopAdapters();
      if (shutdownFailures.length > 0) {
        this.adapterShutdownFailures = shutdownFailures;
      }
      if (!this.startCancelled) {
        this.executionTracker.setError(this.startupError);
      }
      throw error;
    } finally {
      this.starting = false;
      this.startupTask = null;
    }
  }

  stop(): Promise<ReturnType<ExecutionTracker["getStatus"]>> {
    if (this.stopTask) return this.stopTask;
    this.stopTask = this.stopInternal();
    return this.stopTask;
  }

  private async stopInternal(): Promise<
    ReturnType<ExecutionTracker["getStatus"]>
  > {
    if (this.starting) this.startCancelled = true;
    this.started = false;
    this.startedAt = null;
    const stopStatus = this.executionTracker.requestStop({
      deferCompletion: true,
    });

    if (stopStatus.state === "STOPPING") {
      await this.executionTracker.waitForExecutions();
    }

    if (this.startupTask) {
      await this.startupTask.catch(() => undefined);
    }

    const shutdownFailures = await this.stopAdapters();
    this.adapterShutdownFailures = shutdownFailures;
    if (shutdownFailures.length > 0) {
      const reason = shutdownFailures
        .map((failure) => `${failure.adapter}: ${failure.reason}`)
        .join("; ");
      this.executionTracker.failShutdown(`Adapter shutdown failed: ${reason}`);
    } else {
      const finalStatus = this.executionTracker.completeShutdown();
      if (finalStatus.state === "STOPPING") {
        await this.executionTracker.waitForShutdown();
      }
    }
    return this.executionTracker.getStatus();
  }

  private async stopAdapters(): Promise<AdapterShutdownFailure[]> {
    const adapters = [...this.adapters];
    const shutdownOrder = [...adapters].reverse();
    const results = await Promise.allSettled(
      shutdownOrder.map(async (adapter) => adapter.stop()),
    );

    const failures: AdapterShutdownFailure[] = [];
    const failedAdapters = new Set<Adapter>();
    results.forEach((result, index) => {
      if (result.status === "fulfilled") return;

      const adapter = shutdownOrder[index];
      if (!adapter) return;
      const reason =
        result.reason instanceof Error
          ? result.reason.message
          : String(result.reason);
      failures.push({
        adapter: adapter.constructor.name || "Unknown adapter",
        reason,
      });
      failedAdapters.add(adapter);
      try {
        console.error(
          "Adapter shutdown failed:",
          adapter.constructor.name,
          result.reason,
        );
      } catch {
        // The failure remains available in adapterShutdownFailures.
      }
    });

    this.adapters = adapters.filter((adapter) => failedAdapters.has(adapter));
    return failures;
  }

  private findIncompleteMetadataRefreshes(
    previousMarkets: readonly SpotMarket[],
    refreshedMarkets: readonly SpotMarket[],
  ): ExchangeId[] {
    const refreshedByNativeSymbol = new Map(
      refreshedMarkets.map((market) => [
        `${market.exchange}:${market.exchangeSymbol}`,
        market,
      ]),
    );
    const failed = new Set<ExchangeId>();
    for (const previous of previousMarkets) {
      if (!hasCompleteMarketRules(previous)) continue;
      const refreshed = refreshedByNativeSymbol.get(
        `${previous.exchange}:${previous.exchangeSymbol}`,
      );
      if (refreshed && !hasCompleteMarketRules(refreshed))
        failed.add(previous.exchange);
    }
    return [...failed];
  }

  private assertLedgerAgreesWithBaseline(
    state: PersistedRuntimeState,
    baseline: readonly PersistedInitialWalletBaseline[],
  ): void {
    const expected = new Map(
      baseline.map((entry) => [
        `${entry.exchange}:${entry.asset}`,
        new Decimal(entry.balance),
      ]),
    );
    const seen = new Set<string>();
    for (const transaction of state.walletTransactions) {
      const key = `${transaction.exchange}:${transaction.asset}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const amount = new Decimal(transaction.amount);
      const initial = expected.get(key) ?? new Decimal(0);
      // Apply the first movement in the wallet's original direction so rounding is reproducible.
      const after =
        transaction.type === "deposit"
          ? initial.plus(amount)
          : initial.minus(amount);
      if (after.isNegative() || !after.eq(transaction.balanceAfter)) {
        throw new Error(
          `Persisted wallet baseline for ${key} does not match ledger history.`,
        );
      }
    }
  }

  getStatus() {
    const exchangeCounts = this.discovery?.exchangeCounts ?? {
      binance: 0,
      bybit: 0,
      okx: 0,
    };

    const trackerStatus = this.executionTracker.getStatus();

    return {
      status: trackerStatus.state.toLowerCase(),
      masterState: trackerStatus.state,
      shutdownReason: trackerStatus.reason,
      activeExecutionCount: trackerStatus.activeExecutionCount,
      activeExecutions: trackerStatus.activeExecutions,
      unresolvedExecutionCount: trackerStatus.unresolvedExecutionCount,
      unresolvedExecutions: trackerStatus.unresolvedExecutions,
      paperExecutions: this.paperExecutor.getExecutionStatus(),
      service: "arbix-market-engine",
      mode: "paper-only",
      executionReady: false,
      startedAt: this.startedAt,
      startupError: this.startupError,
      markets: {
        discovered: this.discovery?.markets.length ?? 0,
        mapped: this.mapping?.totalMarkets ?? 0,
        selected: this.selectedMarkets.length,
        symbols: this.selectedMarkets.map((market) => market.symbol),
        exchangeCounts,
        failedExchanges: this.discovery?.failedExchanges ?? [],
      },
      adapters: {
        configured: this.adapters.length,
      },
      adapterShutdownFailures: this.adapterShutdownFailures.map((failure) => ({
        ...failure,
      })),
      orderBooks: {
        registered: orderBookManager.getCount(),
        status: orderBookManager.getStatus(),
      },
    };
  }

  getMarkets(): MappedMarket[] {
    return this.selectedMarkets;
  }

  getOrderBooks() {
    return orderBookManager.getStatus();
  }

  getRiskStatus() {
    return this.riskManager.getStatus();
  }

  getPortfolio() {
    return this.wallet.getPortfolioSummary();
  }

  getCapitalStatus() {
    return this.capitalManager.getStatus();
  }

  updateCapitalConfig(config: CapitalAllocationUpdateConfig) {
    return this.capitalManager.updateConfig(config);
  }

  getTrades() {
    return this.paperExecutor.getTrades();
  }

  scan() {
    if (!this.mapping) {
      throw new Error("Market discovery has not completed.");
    }

    return scanArbitrage({
      markets: this.selectedMarkets,
      quantities: { ...DEFAULT_SCAN_QUANTITIES, ...this.config.quantities },
      manager: orderBookManager,
    });
  }
}

function hasCompleteMarketRules(market: SpotMarket): boolean {
  const parsePositive = (value: string | undefined): Decimal | null => {
    if (value === undefined || value.trim() === "") return null;
    try {
      const parsed = new Decimal(value);
      return parsed.isFinite() && parsed.gt(0) ? parsed : null;
    } catch {
      return null;
    }
  };
  const tickSize = parsePositive(market.priceTickSize);
  const quantityStep = parsePositive(market.quantityStepSize);
  const minQuantity = parsePositive(market.minQuantity);
  const minNotional = parsePositive(market.minNotional);
  if (!tickSize || !quantityStep || !minQuantity || !minNotional) return false;

  const minPrice = parsePositive(market.minPrice);
  const maxPrice = parsePositive(market.maxPrice);
  const maxQuantity = parsePositive(market.maxQuantity);
  const maxNotional = parsePositive(market.maxNotional);
  const marketQuantityStep = parsePositive(market.marketQuantityStepSize);
  const marketMinQuantity = parsePositive(market.marketMinQuantity);
  const marketMaxQuantity = parsePositive(market.marketMaxQuantity);
  if (
    (market.minPrice !== undefined && !minPrice) ||
    (market.maxPrice !== undefined && !maxPrice) ||
    (market.maxQuantity !== undefined && !maxQuantity) ||
    (market.maxNotional !== undefined && !maxNotional) ||
    (market.marketQuantityStepSize !== undefined && !marketQuantityStep) ||
    (market.marketMinQuantity !== undefined && !marketMinQuantity) ||
    (market.marketMaxQuantity !== undefined && !marketMaxQuantity)
  )
    return false;

  return (
    (!minPrice || !maxPrice || minPrice.lte(maxPrice)) &&
    (!maxQuantity || minQuantity.lte(maxQuantity)) &&
    (!maxNotional || minNotional.lte(maxNotional)) &&
    (!marketMaxQuantity ||
      (marketMinQuantity ?? minQuantity).lte(marketMaxQuantity))
  );
}
