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

import { orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { BinanceOrderBookClient } from "../adapters/binance/binance-orderbook-client.js";
import { BybitOrderBookClient } from "../adapters/bybit/bybit-orderbook-client.js";
import { OkxOrderBookClient } from "../adapters/okx/okx-orderbook-client.js";
import { VirtualWallet } from "../portfolio/virtual-wallet.js";
import { PaperTradeExecutor } from "../portfolio/paper-trade-executor.js";
import { RiskManager } from "../risk/risk-manager.js";
import { scanArbitrage } from "../arbitrage/arbitrage-scanner.js";
import {
  CapitalAllocationManager,
  type CapitalAllocationConfig,
  type CapitalAllocationUpdateConfig,
} from "../portfolio/capital-allocation-manager.js";
import { ExecutionTracker } from "./execution-tracker.js";
import type { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import type { PersistedRuntimeState } from "../persistence/execution-persistence-repository.js";

type Adapter = {
  start(): void;
  stop(): Promise<void>;
};

export interface AdapterShutdownFailure {
  readonly adapter: string;
  readonly reason: string;
}

const DEFAULT_SYMBOLS = [
  "BTC", "ETH", "BNB", "SOL", "XRP",
  "ADA", "DOGE", "TRX", "LINK", "LTC",
  "AVAX", "DOT", "BCH", "UNI", "TON",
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
  initialBalances?: Partial<Record<ExchangeId, Record<string, string>>>;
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
  private stopTask: Promise<ReturnType<ExecutionTracker["getStatus"]>> | null = null;
  private adapterShutdownFailures: AdapterShutdownFailure[] = [];
  private startedAt: string | null = null;
  private startupError: string | null = null;
  private startupRecoveryError: string | null = null;

  readonly wallet: VirtualWallet;
  readonly riskManager: RiskManager;
  readonly paperExecutor: PaperTradeExecutor;
  readonly capitalManager: CapitalAllocationManager;
  readonly executionTracker: ExecutionTracker;

  constructor(
    private readonly config: MarketEngineRuntimeConfig = {},
  ) {
    this.wallet = new VirtualWallet(config.initialBalances ?? {});

    this.riskManager = new RiskManager({
      maxTradeExposure: config.risk?.maxTradeExposure ?? "100",
      maxDailyLoss: config.risk?.maxDailyLoss ?? "25",
      minNetProfit: config.risk?.minNetProfit ?? "0.01",
      maxConsecutiveFailedTrades:
        config.risk?.maxConsecutiveFailedTrades ?? 3,
      cooldownMs: config.risk?.cooldownMs ?? 60_000,
      maxDailyTrades: config.risk?.maxDailyTrades ?? 20,
    });

    this.executionTracker = new ExecutionTracker(
      config.gracefulShutdownTimeoutMs ?? 30_000,
    );
    this.capitalManager = new CapitalAllocationManager(config.capital, () => {
      const executionStatus = this.executionTracker.getStatus();
      return executionStatus.activeExecutionCount > 0 ||
        executionStatus.unresolvedExecutionCount > 0;
    });

    let persistedState: PersistedRuntimeState | undefined;
    let recoveryError = config.persistenceStartupError ?? null;
    if (!recoveryError && config.executionPersistence) {
      try {
        persistedState = config.executionPersistence.initializeSession();
        this.validateConfiguredInitialBalances(persistedState);
        this.wallet.restorePersistentState(
          persistedState.walletBalances,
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
        const latestRiskState = persistedState.riskDailyStates[
          persistedState.riskDailyStates.length - 1
        ];
        this.riskManager.restorePersistentState(latestRiskState);
        this.executionTracker.restoreCycles(persistedState.executions.map((execution) => ({
          id: execution.cycleId,
          symbol: execution.symbol,
          expectedQuantity: execution.expectedQuantity,
          startedAt: execution.startedAt,
          buyLeg: {
            exchange: execution.legs[0].exchange,
            status: execution.legs[0].status,
            filledAmount: execution.legs[0].filledAmount,
            residualExposure: execution.legs[0].residualExposure,
          },
          sellLeg: {
            exchange: execution.legs[1].exchange,
            status: execution.legs[1].status,
            filledAmount: execution.legs[1].filledAmount,
            residualExposure: execution.legs[1].residualExposure,
          },
          status: execution.status,
          resolution: execution.resolution,
          recoveryTransactions: execution.recoveries.map((record) => ({ ...record })),
          reason: execution.reason,
        })));
        if (this.executionTracker.getStatus().unresolvedExecutionCount > 0) {
          recoveryError = "Persisted execution state is unresolved; restart is blocked pending reconciliation.";
        }
      } catch (error) {
        recoveryError = error instanceof Error ? error.message : String(error);
      }
    }
    if (recoveryError) {
      this.startupError = `Startup recovery failed: ${recoveryError}`;
      this.executionTracker.failStartupRecovery(this.startupError);
    }
    this.startupRecoveryError = recoveryError;

    let executor: PaperTradeExecutor;
    try {
      executor = new PaperTradeExecutor(
        this.wallet,
        this.riskManager,
        this.capitalManager,
        this.executionTracker,
        config.executionPersistence,
        persistedState,
        Boolean(recoveryError && !persistedState),
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      if (!this.startupRecoveryError) {
        this.startupRecoveryError = detail;
        this.executionTracker.failStartupRecovery(`Startup recovery failed: ${detail}`);
      } else {
        this.startupRecoveryError = `${this.startupRecoveryError}; execution hydration failed: ${detail}`;
      }
      this.startupError = `Startup recovery failed: ${this.startupRecoveryError}`;
      executor = new PaperTradeExecutor(
        this.wallet,
        this.riskManager,
        this.capitalManager,
        this.executionTracker,
        config.executionPersistence,
        undefined,
        true,
      );
    }
    this.paperExecutor = executor;
  }

  start(): Promise<void> {
    if (this.startupRecoveryError) {
      return Promise.reject(new Error(this.startupError ?? this.startupRecoveryError));
    }
    if (this.started || this.starting) return this.startupTask ?? Promise.resolve();
    if (this.adapterShutdownFailures.length > 0) {
      return Promise.reject(new Error("Bot cannot restart after an adapter shutdown failure."));
    }
    if (!this.executionTracker.canRestartSafely()) {
      return Promise.reject(new Error("Bot cannot restart until graceful shutdown is safe."));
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
        ? this.findIncompleteMetadataRefreshes(this.discovery.markets, discovery.markets)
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

      const allowedSymbols = new Set(
        this.config.symbols ?? DEFAULT_SYMBOLS,
      );

      // Only selected crypto markets available on at least two exchanges.
      this.selectedMarkets = mapping.markets.filter((market) => {
        const exchangeCount = Object.values(market.exchanges)
          .filter(Boolean).length;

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

  private async stopInternal(): Promise<ReturnType<ExecutionTracker["getStatus"]>> {
    if (this.starting) this.startCancelled = true;
    this.started = false;
    this.startedAt = null;
    const stopStatus = this.executionTracker.requestStop({ deferCompletion: true });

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
      const reason = result.reason instanceof Error
        ? result.reason.message
        : String(result.reason);
      failures.push({
        adapter: adapter.constructor.name || "Unknown adapter",
        reason,
      });
      failedAdapters.add(adapter);
      try {
        console.error("Adapter shutdown failed:", adapter.constructor.name, result.reason);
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
      refreshedMarkets.map((market) => [`${market.exchange}:${market.exchangeSymbol}`, market]),
    );
    const failed = new Set<ExchangeId>();
    for (const previous of previousMarkets) {
      if (!hasCompleteMarketRules(previous)) continue;
      const refreshed = refreshedByNativeSymbol.get(`${previous.exchange}:${previous.exchangeSymbol}`);
      if (refreshed && !hasCompleteMarketRules(refreshed)) failed.add(previous.exchange);
    }
    return [...failed];
  }

  private validateConfiguredInitialBalances(state: PersistedRuntimeState): void {
    if (state.executions.length === 0 || !this.config.initialBalances) return;
    for (const [exchange, assets] of Object.entries(this.config.initialBalances)) {
      if (!assets) continue;
      for (const [assetName, configuredAmount] of Object.entries(assets)) {
        const asset = assetName.trim().toUpperCase();
        const matching = state.walletTransactions.filter((transaction) =>
          transaction.exchange === exchange && transaction.asset === asset);
        if (matching.length === 0) continue;
        let configured: Decimal;
        try {
          configured = new Decimal(configuredAmount);
        } catch {
          throw new Error(`Invalid configured initial balance for ${exchange}:${asset}.`);
        }
        if (!configured.isFinite() || configured.isNegative()) {
          throw new Error(`Invalid configured initial balance for ${exchange}:${asset}.`);
        }
        const first = matching[0]!;
        const after = new Decimal(first.balanceAfter);
        const initial = first.type === "deposit"
          ? after.minus(first.amount)
          : after.plus(first.amount);
        if (!initial.eq(configured)) {
          throw new Error(
            `Configured initial balance for ${exchange}:${asset} does not match persisted ledger history.`,
          );
        }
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
      adapterShutdownFailures: this.adapterShutdownFailures.map((failure) => ({ ...failure })),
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
  if ((market.minPrice !== undefined && !minPrice) ||
      (market.maxPrice !== undefined && !maxPrice) ||
      (market.maxQuantity !== undefined && !maxQuantity) ||
      (market.maxNotional !== undefined && !maxNotional) ||
      (market.marketQuantityStepSize !== undefined && !marketQuantityStep) ||
      (market.marketMinQuantity !== undefined && !marketMinQuantity) ||
      (market.marketMaxQuantity !== undefined && !marketMaxQuantity)) return false;

  return (!minPrice || !maxPrice || minPrice.lte(maxPrice)) &&
    (!maxQuantity || minQuantity.lte(maxQuantity)) &&
    (!maxNotional || minNotional.lte(maxNotional)) &&
    (!marketMaxQuantity || (marketMinQuantity ?? minQuantity).lte(marketMaxQuantity));
}

