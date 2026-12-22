import { Decimal } from "decimal.js";
import {
  CORE_MARKET_VENUES,
  discoverMarkets,
  type ExchangeId,
  type MarketDiscoveryResult,
  type MarketExchangeId,
  type SpotMarket,
} from "../market/market-discovery.js";

import {
  mapMarkets,
  type MappedMarket,
  type MarketMappingResult,
} from "../market/market-mapper.js";
import {
  canReplaceMarketRules,
  MARKET_METADATA_MAX_AGE_MS,
  MARKET_METADATA_REFRESH_MS,
  MarketRuleMetadata,
} from "../market/market-rule-metadata.js";

import { BinanceOrderBookClient } from "../adapters/binance/binance-orderbook-client.js";
import { BybitOrderBookClient } from "../adapters/bybit/bybit-orderbook-client.js";
import { OkxOrderBookClient } from "../adapters/okx/okx-orderbook-client.js";
import { GateOrderBookClient } from "../adapters/gate/gate-orderbook-client.js";
import type { OpenWebSocket } from "../adapters/websocket-shutdown.js";
import { combineArbitrageScans, DEFAULT_SCANNER_BOOK_AGE_MS, emptyArbitrageScan, scanArbitrage, scanArbitrageBatch, type ScannedQuote } from "../arbitrage/arbitrage-scanner.js";
import type { OpportunityRecorder } from "../arbitrage/opportunity-recorder.js";
import { isPaperWalletBaselineExchange } from "../config/paper-wallet-baseline-config.js";
import { CONFIGURED_SPOT_FEE_MODEL, paperFilledBaseFee, RECEIVED_SPOT_FEE_MODEL, type PaperFeeModel } from "../config/trading-fees.js";
import type { SpotFeeLookup } from "../config/spot-fee-config.js";
import { orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { createOfflinePaper03Profile, createPaper03Profile, describePaper03BidirectionalFunding, OFFLINE_PAPER03_VENUES,
  PAPER03_SUBMISSION_LIMIT, PAPER03_VENUES, PAPER03_WINDOW_MS, selectBidirectionalPaper03Sizes, selectPaper03Quantity, sizeOfflinePaper03Routes,
  type Paper03Profile } from "../ops/paper03-profile.js";
import { verifyInitialWalletBaselineLedger } from "../persistence/execution-persistence-repository.js";
import type {
  ExecutionPersistenceRepository,
  PaperEmergencyTrigger,
  PersistedRuntimeState,
} from "../persistence/execution-persistence-repository.js";
import {
  CapitalAllocationManager,
  type CapitalAllocationConfig,
  type CapitalAllocationUpdateConfig,
  type CapitalConfigurationSnapshot,
} from "../portfolio/capital-allocation-manager.js";
import { PaperTradeExecutor } from "../portfolio/paper-trade-executor.js";
import { VirtualWallet, type InitialWalletBalances } from "../portfolio/virtual-wallet.js";
import { RiskManager } from "../risk/risk-manager.js";
import { ExecutionTracker, type ExecutionTrackerStatus } from "./execution-tracker.js";
import { PaperExecutionCoordinator, type PaperAutomationStatus, type PaperMarketWatch } from "./paper-execution-coordinator.js";
import { PaperMarketEconomics } from "./paper-market-economics.js";

type Adapter = {
  start(): void;
  stop(): Promise<void>;
};

export interface AdapterShutdownFailure {
  readonly adapter: string;
  readonly reason: string;
}

const emergencyReasons: Record<PaperEmergencyTrigger, string> = {
  operator: "Paper emergency stop activated by the operator.",
  "drain-timeout": "Graceful shutdown timed out. Paper emergency stop is active.",
  interrupted: "A previous paper run ended without confirmed shutdown. Paper emergency stop is active.",
};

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
  adapterShutdownTimeoutMs?: number;
  executionPersistence?: ExecutionPersistenceRepository;
  opportunityRecorder?: OpportunityRecorder;
  enablePaperAutomation?: boolean;
  readOnlyPreview?: boolean;
  paper03?: Paper03Profile;
  /** In-process fixture providers only. API startup never supplies these. */
  offlinePaper03?: {
    discover: typeof discoverMarkets;
    createAdapters: (markets: readonly MappedMarket[]) => Adapter[];
  };
  persistenceStartupError?: string;
  connectPublicFeed?: OpenWebSocket;
  spotFees?: SpotFeeLookup;
  enableGatePublicSpot?: boolean;
  coreMarketVenues?: readonly ExchangeId[];
}

function resolveStartupCapital(
  startup: CapitalAllocationConfig | undefined,
  persisted: CapitalConfigurationSnapshot | undefined,
): CapitalAllocationConfig | undefined {
  if (!persisted) return startup;
  const configured = new CapitalAllocationManager(startup).getConfiguration();
  if (startup?.globalMaxCapitalAllocation !== undefined &&
      configured.globalMaxCapitalAllocation !== persisted.globalMaxCapitalAllocation) {
    throw new Error("The configured active global capital limit conflicts with the persisted capital configuration.");
  }
  if (startup?.exchangeAllocations !== undefined &&
      (["binance", "bybit", "okx"] as const).some((exchange) =>
        configured.exchangeAllocations[exchange] !== persisted.exchangeAllocations[exchange])) {
    throw new Error("The configured exchange allocations conflict with the persisted capital configuration.");
  }
  return {
    maximumSafetyCapitalLimit: configured.maximumSafetyCapitalLimit,
    globalMaxCapitalAllocation: persisted.globalMaxCapitalAllocation,
    exchangeAllocations: persisted.exchangeAllocations,
  };
}

export class MarketEngineRuntime {
  private discovery: MarketDiscoveryResult | null = null;
  private mapping: MarketMappingResult | null = null;
  private selectedMarkets: MappedMarket[] = [];
  private metadata = new MarketRuleMetadata();
  private metadataTimer: ReturnType<typeof setTimeout> | null = null;
  private metadataController: AbortController | null = null;
  private metadataTask: Promise<void> | null = null;
  private readonly marketVenues: readonly MarketExchangeId[];
  private readonly paper03?: Paper03Profile;
  private readonly paperFeeModel?: PaperFeeModel;
  private readonly offlinePaper03?: MarketEngineRuntimeConfig["offlinePaper03"];
  private readonly scanQuantities: Record<string, string>;
  private paper03Sizes: readonly string[] = [];
  private readonly readOnlyPreview: boolean;
  private readonly paperAutomation?: PaperExecutionCoordinator;
  private paper03Window?: { deadline: number; endsAt: number; timer: ReturnType<typeof setTimeout> };
  private paper03TimedOut = false;
  private paper03Funding: ReturnType<typeof describePaper03BidirectionalFunding> = null;
  private minimumRouteFunding: ReturnType<typeof sizeOfflinePaper03Routes>["minimumRouteFunding"] | null = null;
  private adapters: Adapter[] = [];
  private started = false;
  private starting = false;
  private startupController: AbortController | null = null;
  private startupTask: Promise<void> | null = null;
  private stopTask: Promise<ReturnType<ExecutionTracker["getStatus"]>> | null =
    null;
  private shutdownPending = false;
  private stoppedWhileExposed = false;
  private processExiting = false;
  private adapterStopTask: Promise<AdapterShutdownFailure[]> | null = null;
  private readonly adapterShutdownTimeoutMs: number;
  private emergencyStopState: { trigger: PaperEmergencyTrigger; activatedAt: number; persisted: boolean } | null = null;
  private controlWriteError: string | null = null;
  private adapterShutdownFailures: AdapterShutdownFailure[] = [];
  private startedAt: string | null = null;
  private startupError: string | null = null;
  private startupRecoveryError: string | null = null;
  private readonly startupReconciledReservations: string[] = [];

  readonly wallet: Pick<VirtualWallet, "getBalance" | "getExchangeBalances" | "getPortfolioSummary" | "getTransactions">;
  readonly riskManager: Pick<RiskManager, "getStatus">;
  readonly paperExecutor: PaperTradeExecutor;
  readonly capitalManager: CapitalAllocationManager;
  readonly executionTracker: ExecutionTracker;
  readonly startupHydrationError: string | null;

  constructor(private readonly config: MarketEngineRuntimeConfig = {}) {
    this.readOnlyPreview = config.readOnlyPreview === true;
    const offline = config.offlinePaper03;
    const profile = config.paper03;
    if (offline && (!profile || config.connectPublicFeed || this.readOnlyPreview ||
        typeof offline.discover !== "function" || typeof offline.createAdapters !== "function")) {
      throw new Error("Three-venue PAPER-03 requires an explicit offline profile and fixture-only discovery and adapters.");
    }
    if (profile) {
      if ((profile.symbol !== "BTC/USDT" && profile.symbol !== "ETH/USDT") || `${profile.baseAsset}/USDT` !== profile.symbol) {
        throw new Error("PAPER-03 requires exactly one supported BTC/USDT or ETH/USDT pair.");
      }
      const venues = offline ? OFFLINE_PAPER03_VENUES : PAPER03_VENUES;
      const venueLists = [profile.venues, config.coreMarketVenues ?? profile.venues];
      if (venueLists.some((requested) => requested.length !== venues.length ||
        !venues.every((venue) => requested.includes(venue)))) {
        throw new Error(offline ? "Offline PAPER-03 requires Binance, Bybit and OKX only." : "PAPER-03 requires Binance and Bybit only.");
      }
      if (offline) {
        this.paper03 = createOfflinePaper03Profile(profile.referenceMark.toFixed(), profile.symbol,
          profile.initialBalances, profile.capital.exchangeAllocations, profile.capital.maximumSafetyCapitalLimit);
        this.offlinePaper03 = Object.freeze({ ...offline });
        this.config = config = { ...config, initialBalances: this.paper03.initialBalances, capital: this.paper03.capital };
      } else if (profile.funding === "bidirectional") {
        this.paper03 = createPaper03Profile(profile.referenceMark.toFixed(), profile.capital.maximumSafetyCapitalLimit,
          profile.symbol, profile.funding);
        this.config = config = { ...config, initialBalances: this.paper03.initialBalances, capital: this.paper03.capital };
      } else {
        this.paper03 = Object.freeze({ ...profile, venues: PAPER03_VENUES,
          fundedDirection: Object.freeze({ buyExchange: PAPER03_VENUES[0], sellExchange: PAPER03_VENUES[1] }) });
      }
    }
    const core = this.paper03?.venues ?? config.coreMarketVenues ?? CORE_MARKET_VENUES;
    if (core.length < 2 || new Set(core).size !== core.length || !core.every((venue) => CORE_MARKET_VENUES.includes(venue))) {
      throw new Error("Choose at least two distinct core public market venues.");
    }
    this.marketVenues = this.paper03?.venues ?? (config.enableGatePublicSpot ? [...core, "gate"] : [...core]);
    this.scanQuantities = this.paper03 ? {} : { ...DEFAULT_SCAN_QUANTITIES, ...config.quantities };
    this.adapterShutdownTimeoutMs = config.adapterShutdownTimeoutMs ?? 8_000;
    if (!Number.isInteger(this.adapterShutdownTimeoutMs) || this.adapterShutdownTimeoutMs <= 0) {
      throw new Error("Invalid adapter shutdown timeout.");
    }
    const wallet = new VirtualWallet(
      config.executionPersistence || config.persistenceStartupError !== undefined
        ? {}
        : config.initialBalances,
    );

    const configuredMinNet = config.risk?.minNetProfit ?? "0.01";
    const minNetProfit = this.paper03 && new Decimal(configuredMinNet).lt("0.01") ? "0.01" : configuredMinNet;
    const paperFeeModel: PaperFeeModel | undefined = config.spotFees ? CONFIGURED_SPOT_FEE_MODEL
      : this.paper03?.funding === "bidirectional" ? RECEIVED_SPOT_FEE_MODEL : undefined;
    this.paperFeeModel = paperFeeModel;
    const riskManager = new RiskManager({
      maxTradeExposure: config.risk?.maxTradeExposure ?? "100",
      maxDailyLoss: config.risk?.maxDailyLoss ?? "25",
      minNetProfit,
      maxConsecutiveFailedTrades: config.risk?.maxConsecutiveFailedTrades ?? 3,
      cooldownMs: config.risk?.cooldownMs ?? 60_000,
      maxDailyTrades: config.risk?.maxDailyTrades ?? 20,
    });
    this.wallet = Object.freeze({
      getBalance: wallet.getBalance.bind(wallet),
      getExchangeBalances: wallet.getExchangeBalances.bind(wallet),
      getPortfolioSummary: wallet.getPortfolioSummary.bind(wallet),
      getTransactions: wallet.getTransactions.bind(wallet),
    });
    this.riskManager = Object.freeze({ getStatus: riskManager.getStatus.bind(riskManager) });

    this.executionTracker = new ExecutionTracker(
      config.gracefulShutdownTimeoutMs ?? 30_000,
      () => this.emergencyStopState !== null || this.processExiting,
    );
    const hasOngoingExecutions = () => {
      const executionStatus = this.executionTracker.getStatus();
      return (
        executionStatus.activeExecutionCount > 0 ||
        executionStatus.unresolvedExecutionCount > 0
      );
    };
    let capitalWritesEnabled = false;
    const commitCapitalConfiguration = (next: CapitalConfigurationSnapshot, current: CapitalConfigurationSnapshot) => {
      if (!capitalWritesEnabled) throw new Error(this.startupError ?? "Capital configuration requires completed startup hydration.");
      if (this.emergencyStopState) throw new Error("Capital configuration is blocked by the paper emergency stop.");
      config.executionPersistence?.updateCapitalConfiguration(next, current);
    };
    const mutationBlockedReason = () => this.startupHydrationError === undefined || this.startupHydrationError === null
      ? null
      : this.startupError ?? this.startupHydrationError;
    let capitalManager: CapitalAllocationManager | undefined;

    try {
      if (config.persistenceStartupError !== undefined) {
        throw new Error(config.persistenceStartupError);
      }
      const repository = config.executionPersistence;
      const savedControl = repository?.loadPaperControlState();
      if (savedControl && savedControl.kind !== "stopped") {
        this.emergencyStopState = {
          trigger: savedControl.kind === "armed" ? "interrupted" : savedControl.kind,
          activatedAt: savedControl.updatedAt,
          persisted: repository?.hasDurableControlStorage() ?? false,
        };
      }
      const loadedState = config.executionPersistence?.initializeSession();
      const persistedCapital = config.executionPersistence?.loadCapitalConfiguration();
      capitalManager = new CapitalAllocationManager(
        resolveStartupCapital(config.capital, persistedCapital),
        hasOngoingExecutions,
        commitCapitalConfiguration,
        mutationBlockedReason,
        config.executionPersistence ?? {
          getWriteBlockReason: () => null,
          getCommittedReservationStatus: (id, cycleId) => this.paperExecutor.getLocalReservationStatus(id, cycleId),
        },
      );
      const active = new Set<string>();
      if (config.executionPersistence && loadedState) {
        const reservations = loadedState.executions.flatMap(({ reservation }) => reservation ? [reservation] : []);
        for (const reservation of reservations) {
          if (reservation.status === "ACTIVE") active.add(reservation.id);
        }
        if (!persistedCapital && active.size > 0 && config.capital?.globalMaxCapitalAllocation === undefined) {
          throw new Error("Existing reservations require explicit startup capital limits and exchange allocations when no persisted capital configuration exists.");
        }
        capitalManager.restoreReservations(reservations);
        const baseline =
          config.executionPersistence.reconcileInitialWalletBaseline(
            this.config.initialBalances,
          );
        verifyInitialWalletBaselineLedger(baseline, loadedState.walletTransactions);
        const persistedKeys = new Set(
          loadedState.walletBalances.map(
            (item) => `${item.exchange}:${item.asset}`,
          ),
        );
        wallet.restorePersistentState(
          [
            ...baseline.filter(
              (item) => !persistedKeys.has(`${item.exchange}:${item.asset}`),
            ),
            ...loadedState.walletBalances,
          ],
          loadedState.walletTransactions.map((transaction) => ({
            id: transaction.id,
            exchange: transaction.exchange,
            asset: transaction.asset,
            type: transaction.type,
            amount: transaction.amount,
            balanceAfter: transaction.balanceAfter,
            timestamp: transaction.timestamp,
          })),
        );
        const latestRiskState =
          loadedState.riskDailyStates[
            loadedState.riskDailyStates.length - 1
          ];
        riskManager.restorePersistentState(latestRiskState);
        this.executionTracker.restoreCycles(
          loadedState.executions.map((execution) => ({
            id: execution.cycleId,
            symbol: execution.symbol,
            expectedQuantity: execution.expectedQuantity,
            startedAt: execution.startedAt,
            buyLeg: {
              exchange: execution.legs[0].exchange,
              status: execution.legs[0].status,
              filledAmount: execution.legs[0].filledAmount,
              residualExposure: execution.resolution === "zero-fill" ? "0" : execution.legs[0].residualExposure,
              baseFeeAmount: paperFilledBaseFee(execution.legs[0], execution.context.baseAsset, execution.context.feeModel),
            },
            sellLeg: {
              exchange: execution.legs[1].exchange,
              status: execution.legs[1].status,
              filledAmount: execution.legs[1].filledAmount,
              residualExposure: execution.resolution === "zero-fill" ? "0" : execution.legs[1].residualExposure,
              baseFeeAmount: paperFilledBaseFee(execution.legs[1], execution.context.baseAsset, execution.context.feeModel),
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

      const createPaperExecutor = (state: PersistedRuntimeState | undefined) => new PaperTradeExecutor(
        wallet,
        riskManager,
        capitalManager,
        this.executionTracker,
        config.executionPersistence,
        state,
        undefined,
        (opportunity, market) => this.resolveExecutionMarket(opportunity, market),
        paperFeeModel,
        config.spotFees,
      );
      let paperExecutor = createPaperExecutor(loadedState);
      const reconciled = config.executionPersistence?.reconcileResolvedReservations(
        persistedCapital ? undefined : capitalManager.getConfiguration(),
      );
      if (reconciled && reconciled !== loadedState) {
        for (const { reservation } of reconciled.executions) {
          if (reservation?.status === "RELEASED" && active.has(reservation.id)) {
            const release = capitalManager.release(reservation.id);
            if (release.status !== "released") {
              throw new Error(`Could not restore the committed release for reservation ${reservation.id}.`);
            }
            this.startupReconciledReservations.push(reservation.id);
          }
        }
        paperExecutor = createPaperExecutor(reconciled);
      }
      this.paperExecutor = paperExecutor;
      capitalWritesEnabled = true;
    } catch (error) {
      this.startupRecoveryError = error instanceof Error ? error.message : String(error);
      capitalManager ??= new CapitalAllocationManager(undefined, hasOngoingExecutions, commitCapitalConfiguration, mutationBlockedReason);
      this.paperExecutor = new PaperTradeExecutor(
        wallet,
        riskManager,
        capitalManager,
        this.executionTracker,
        undefined,
        undefined,
        `Startup recovery failed: ${this.startupRecoveryError}`,
      );
    }
    this.capitalManager = capitalManager;

    this.startupHydrationError = this.startupRecoveryError;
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
      this.executionTracker.failStartupRecovery(this.startupError, this.startupHydrationError === null);
    }
    if (this.emergencyStopState) {
      this.executionTracker.engageEmergencyStop(emergencyReasons[this.emergencyStopState.trigger]);
    }
    if (!this.readOnlyPreview && config.enablePaperAutomation &&
        config.executionPersistence?.hasDurableControlStorage() && !this.startupHydrationError) {
      this.paperAutomation = new PaperExecutionCoordinator({
        minNetProfit,
        submissionLimit: this.paper03 ? PAPER03_SUBMISSION_LIMIT : undefined,
        canObserve: () => this.canScan(),
        canSubmit: () => this.canSubmitAutomatedPaper(),
        checkAdmission: (candidate, market) => this.paperExecutor.checkAdmission(candidate, market),
        economics: new PaperMarketEconomics(this.paper03?.symbol ?? "BTC/USDT", this.paper03?.venues ?? PAPER03_VENUES,
          minNetProfit, this.capitalManager, this.wallet),
        scan: (market, venues, onQuote, quantity) => {
          const scan = { markets: [this.currentMarket(market, venues)], manager: orderBookManager, exchanges: venues,
            marketMetadataIssue: this.scannerMetadataIssue, paperFeeModel, spotFees: config.spotFees };
          if (this.paper03?.funding === "bidirectional" && !quantity) return combineArbitrageScans(scanArbitrageBatch(scan,
            this.paper03Sizes.map((size) => ({ quantities: { [market.symbol]: size }, onQuote }))));
          return scanArbitrage({ ...scan, quantities: quantity ? { [market.symbol]: quantity } : this.scanQuantities, onQuote });
        },
        execute: (candidate, market) => this.paperExecutor.execute(candidate, market, undefined, "book-pair"),
      });
    }
  }

  start(): Promise<void> {
    const mutationBlocked = this.paperExecutor.getMutationBlockReason();
    if (mutationBlocked) return Promise.reject(new Error(mutationBlocked));
    if (this.starting && !this.shutdownPending && !this.emergencyStopState && !this.processExiting) {
      return this.startupTask ?? Promise.resolve();
    }
    if (this.started && this.executionTracker.getStatus().state === "RUNNING" &&
        !this.emergencyStopState && !this.processExiting) return Promise.resolve();
    const blocked = this.getStartBlockReason();
    if (blocked) return Promise.reject(new Error(blocked));

    try {
      this.executionTracker.setStarting();
      const repository = this.config.executionPersistence;
      if (this.stopTask && repository?.loadPaperControlState()?.kind === "armed") {
        // A graceful stop can finish resolving exposure after its original response.
        repository.savePaperControlState({ kind: "stopped", updatedAt: Date.now() });
      }
      repository?.savePaperControlState({ kind: "armed", updatedAt: Date.now() });
    } catch (error) {
      if (this.executionTracker.getStatus().state === "STARTING") {
        this.startupError = error instanceof Error ? error.message : String(error);
        this.executionTracker.setError(this.startupError);
      }
      return Promise.reject(error);
    }
    this.starting = true;
    const controller = new AbortController();
    this.startupController = controller;
    this.stopTask = null;
    this.adapterStopTask = null;
    this.adapterShutdownFailures = [];
    this.startupError = null;
    if (this.paper03) this.armPaper03Window(this.paper03.symbol);
    this.startupTask = this.startInternal(controller.signal);
    return this.startupTask;
  }

  private getStartBlockReason(): string | null {
    if (this.readOnlyPreview) return "Start is disabled in read-only preview mode.";
    if (this.adapterShutdownFailures.length > 0) return "Bot cannot restart after an adapter shutdown failure.";
    if (this.emergencyStopState) return "Reset the paper emergency stop before starting.";
    if (this.shutdownPending || this.processExiting) return "Paper shutdown is in progress.";
    const blocked = this.paperExecutor.getMutationBlockReason();
    if (blocked) return blocked;
    if (this.hasExposure()) return this.startupRecoveryError ?? "Bot cannot restart until all executions are safely resolved.";
    if (this.paper03 && this.config.spotFees) {
      const { symbol, venues } = this.paper03;
      const missing = venues.filter((venue) => !this.config.spotFees?.(venue, symbol));
      if (missing.length) return `Spot fee configuration is missing for ${symbol} on ${missing.join(", ")}.`;
    }
    return this.executionTracker.canRestartSafely() ? null : "Bot cannot restart until graceful shutdown is safe.";
  }

  private hasExposure(): boolean {
    const { activeExecutionCount, unresolvedExecutionCount } = this.executionTracker.getOpenCycleSummary();
    return activeExecutionCount > 0 || unresolvedExecutionCount > 0 ||
      this.paperExecutor.hasOpenExecutions() || this.capitalManager.hasActiveReservations();
  }

  private async startInternal(signal: AbortSignal): Promise<void> {
    try {
      const paper03 = this.paper03;
      const discovery = paper03 ? await this.discoverPaper03Markets(paper03, signal)
        : this.config.coreMarketVenues
        ? await discoverMarkets(signal, { includeGate: this.config.enableGatePublicSpot, venues: this.marketVenues })
        : this.config.enableGatePublicSpot
        ? await discoverMarkets(signal, { includeGate: true })
        : await discoverMarkets(signal);
      signal.throwIfAborted();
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
      const metadata = new MarketRuleMetadata();
      metadata.accept(discovery, paper03?.venues);
      const mapping = mapMarkets(discovery.markets.filter(({ exchange, symbol }) => !metadata.issue(exchange, symbol)));

      this.discovery = discovery;
      this.mapping = mapping;
      this.metadata = metadata;

      const allowedSymbols = new Set(paper03 ? [paper03.baseAsset] : this.config.symbols ?? DEFAULT_SYMBOLS);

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

      if (paper03 && this.offlinePaper03) {
        const market = this.selectedMarkets[0];
        if (!market) throw new Error("Offline PAPER-03 has fewer than two usable rule catalogues.");
        const { quantity, venues, minimumRouteFunding } = sizeOfflinePaper03Routes(market, paper03, this.wallet, this.capitalManager);
        this.scanQuantities[paper03.symbol] = quantity;
        this.minimumRouteFunding = minimumRouteFunding;
        this.selectedMarkets = [{ ...market, exchanges: Object.fromEntries(venues.map((venue) => [venue, market.exchanges[venue]])) }];
      } else if (paper03) {
        const market = this.selectedMarkets.find(({ symbol }) => symbol === paper03.symbol);
        if (paper03.funding === "bidirectional") {
          this.paper03Sizes = selectBidirectionalPaper03Sizes(market, paper03, this.wallet, this.capitalManager, this.config.spotFees);
          this.scanQuantities[paper03.symbol] = this.paper03Sizes[0]!;
        } else {
          const quantity = selectPaper03Quantity(market, paper03, this.wallet, this.capitalManager.getConfiguration(),
            this.config.spotFees, this.capitalManager);
          this.scanQuantities[paper03.symbol] = quantity;
          if (market) this.paper03Funding = describePaper03BidirectionalFunding(market, paper03, quantity, this.config.spotFees);
        }
      }

      this.adapters = this.offlinePaper03 ? this.offlinePaper03.createAdapters(this.selectedMarkets) : this.createPublicAdapters();

      for (const adapter of this.adapters) adapter.start();

      this.executionTracker.setRunning();
      this.started = true;
      this.startedAt = new Date().toISOString();
      this.config.opportunityRecorder?.beginSession();
      this.paperAutomation?.start(this.paperMarketWatches());
      this.scheduleMetadataRefresh();
    } catch (error) {
      this.paperAutomation?.stop();
      this.clearPaper03Window();
      if (signal.aborted) throw signal.reason;
      this.startupError =
        error instanceof Error ? error.message : String(error);

      const shutdownFailures = await this.stopAdapters();
      if (shutdownFailures.length > 0) {
        this.adapterShutdownFailures = shutdownFailures;
      }
      if (!signal.aborted) {
        this.executionTracker.setError(this.startupError);
      }
      throw error;
    } finally {
      this.starting = false;
      this.startupTask = null;
      this.startupController = null;
    }
  }

  private createPublicAdapters(): Adapter[] {
    const adapters: Adapter[] = [];
    const binanceMarkets = this.selectedMarkets.flatMap((market) => {
      const spot = market.exchanges.binance;
      return spot ? [{ symbol: market.symbol, exchangeSymbol: spot.exchangeSymbol }] : [];
    });
    const bybitMarkets = this.selectedMarkets.flatMap((market) => {
      const spot = market.exchanges.bybit;
      return spot ? [{ symbol: market.symbol, exchangeSymbol: spot.exchangeSymbol }] : [];
    });
    const okxMarkets = this.selectedMarkets.flatMap((market) => {
      const spot = market.exchanges.okx;
      return spot ? [{ symbol: market.symbol, exchangeSymbol: spot.exchangeSymbol }] : [];
    });
    const gateMarkets = this.selectedMarkets.flatMap((market) => {
      const spot = market.exchanges.gate;
      return spot ? [{ symbol: market.symbol, exchangeSymbol: spot.exchangeSymbol }] : [];
    });
    if (binanceMarkets.length) adapters.push(new BinanceOrderBookClient(binanceMarkets, this.config.connectPublicFeed));
    if (bybitMarkets.length) adapters.push(new BybitOrderBookClient(bybitMarkets, this.config.connectPublicFeed));
    if (okxMarkets.length) adapters.push(new OkxOrderBookClient(okxMarkets, this.config.connectPublicFeed));
    if (this.config.enableGatePublicSpot && gateMarkets.length) {
      adapters.push(new GateOrderBookClient(gateMarkets, this.config.connectPublicFeed));
    }
    return adapters;
  }

  stop(): Promise<ReturnType<ExecutionTracker["getStatus"]>> {
    if (this.stopTask && (this.shutdownPending || !this.stoppedWhileExposed ||
        this.executionTracker.getStatus().state !== "STOPPED")) {
      if (!this.shutdownPending) this.config.opportunityRecorder?.endSession();
      return this.stopTask;
    }
    this.shutdownPending = true;
    this.stopTask = this.stopInternal().then((status) => {
      this.stoppedWhileExposed = status.state !== "STOPPED" && this.hasExposure();
      return status;
    }).finally(() => { this.shutdownPending = false; });
    return this.stopTask;
  }

  stopForProcessExit(): ReturnType<MarketEngineRuntime["stop"]> {
    this.processExiting = true;
    return this.stop();
  }

  async emergencyStop(): Promise<void> {
    // A diagnostic session without the database cannot act as its writer.
    if (this.config.persistenceStartupError !== undefined) {
      throw new Error(this.startupError ?? this.config.persistenceStartupError);
    }
    this.latchEmergencyStop("operator");
    await this.stop();
  }

  private latchEmergencyStop(trigger: PaperEmergencyTrigger): void {
    if (this.emergencyStopState) return;
    const activatedAt = Date.now();
    this.emergencyStopState = { trigger, activatedAt, persisted: false };
    if (!this.shutdownPending) this.stopTask = null;
    this.executionTracker.engageEmergencyStop(emergencyReasons[trigger]);
    this.paperAutomation?.stop();
    this.paperExecutor.interruptActiveExecutions(emergencyReasons[trigger]);
    if (this.config.executionPersistence && this.startupHydrationError === null) {
      try {
        this.config.executionPersistence.savePaperControlState({ kind: trigger, updatedAt: activatedAt });
        this.emergencyStopState.persisted = this.config.executionPersistence.hasDurableControlStorage();
      } catch (error) {
        this.controlWriteError = error instanceof Error ? error.message : String(error);
      }
    } else if (this.startupHydrationError !== null) {
      this.controlWriteError = this.startupHydrationError;
    }
  }

  private getResetBlockReason(): string | null {
    if (this.shutdownPending || this.processExiting || this.starting) return "Paper shutdown must finish before reset.";
    if (this.adapterShutdownFailures.length > 0 || this.adapters.length > 0) return "Adapter shutdown is not confirmed.";
    const blocked = this.paperExecutor.getMutationBlockReason();
    if (blocked) return blocked;
    if (this.hasExposure()) return "Resolve outstanding paper executions and reservations before reset.";
    return null;
  }

  resetEmergencyStop(): void {
    if (!this.emergencyStopState) {
      if (this.startupHydrationError !== null) {
        throw new Error(this.startupError ?? this.startupHydrationError);
      }
      return;
    }
    const blocked = this.getResetBlockReason();
    if (blocked) throw new Error(blocked);
    this.config.executionPersistence?.savePaperControlState({ kind: "stopped", updatedAt: Date.now() });
    this.emergencyStopState = null;
    this.controlWriteError = null;
    this.executionTracker.clearEmergencyStop();
    this.startupError = null;
    this.startupRecoveryError = null;
    this.stopTask = null;
  }

  private async stopInternal(): Promise<
    ReturnType<ExecutionTracker["getStatus"]>
  > {
    this.startupController?.abort(new Error("Runtime startup was cancelled by a stop request."));
    this.clearPaper03Window();
    this.started = false;
    this.paperAutomation?.stop();
    this.startedAt = null;
    if (this.metadataTimer !== null) clearTimeout(this.metadataTimer);
    this.metadataTimer = null;
    this.metadataController?.abort();
    const stopStatus = this.executionTracker.requestStop({
      deferCompletion: true,
      onTimeout: () => this.latchEmergencyStop("drain-timeout"),
    });
    this.config.opportunityRecorder?.finishObserving();

    if (stopStatus.state === "STOPPING") {
      await this.executionTracker.waitForExecutions();
    }

    if (this.startupTask) {
      await this.startupTask.catch(() => undefined);
    }
    if (this.metadataTask) await this.metadataTask;

    const shutdownFailures = await this.stopAdapters();
    this.adapterShutdownFailures = shutdownFailures;
    if (shutdownFailures.length > 0) {
      const reason = shutdownFailures
        .map((failure) => `${failure.adapter}: ${failure.reason}`)
        .join("; ");
      this.executionTracker.failShutdown(`Adapter shutdown failed: ${reason}`);
    } else {
      this.executionTracker.completeShutdown();
      if (this.executionTracker.getStatus().state === "STOPPED" && !this.emergencyStopState) {
        try {
          if (this.hasExposure()) throw new Error("Paper shutdown cannot be confirmed while exposure remains.");
          this.config.executionPersistence?.savePaperControlState({ kind: "stopped", updatedAt: Date.now() });
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          this.executionTracker.failShutdown(detail);
        }
      }
    }
    const status = this.executionTracker.getStatus();
    this.config.opportunityRecorder?.endSession(status.state === "STOPPED" && !this.emergencyStopState &&
      status.activeExecutionCount === 0 && status.unresolvedExecutionCount === 0);
    return status;
  }

  private stopAdapters(): Promise<AdapterShutdownFailure[]> {
    this.adapterStopTask ??= this.closeAdapters();
    return this.adapterStopTask;
  }

  private async closeAdapters(): Promise<AdapterShutdownFailure[]> {
    const adapters = [...this.adapters];
    const shutdownOrder = [...adapters].reverse();
    const results = await Promise.allSettled(
      shutdownOrder.map((adapter) => this.closeAdapter(adapter)),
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

  private async closeAdapter(adapter: Adapter): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`No shutdown confirmation within ${this.adapterShutdownTimeoutMs}ms.`)),
        this.adapterShutdownTimeoutMs);
    });
    try {
      await Promise.race([adapter.stop(), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private findIncompleteMetadataRefreshes(
    previousMarkets: readonly SpotMarket[],
    refreshedMarkets: readonly SpotMarket[],
  ): MarketExchangeId[] {
    const refreshedByNativeSymbol = new Map(
      refreshedMarkets.map((market) => [
        `${market.exchange}:${market.exchangeSymbol}`,
        market,
      ]),
    );
    const failed = new Set<MarketExchangeId>();
    for (const previous of previousMarkets) {
      const refreshed = refreshedByNativeSymbol.get(
        `${previous.exchange}:${previous.exchangeSymbol}`,
      );
      const lastKnown = this.metadata.lastKnown(previous.exchange, previous.symbol);
      if (refreshed && lastKnown && !canReplaceMarketRules(lastKnown, refreshed)) {
        failed.add(previous.exchange);
      }
    }
    return [...failed];
  }

  private scheduleMetadataRefresh(): void {
    if (!this.started || this.selectedMarkets.length === 0 || this.metadataTimer !== null) return;
    this.metadataTimer = setTimeout(() => {
      this.metadataTimer = null;
      const controller = new AbortController();
      this.metadataController = controller;
      this.metadataTask = this.refreshMetadata(controller.signal).finally(() => {
        this.metadataController = null;
        this.metadataTask = null;
        this.scheduleMetadataRefresh();
      });
    }, MARKET_METADATA_REFRESH_MS).unref();
  }

  private async refreshMetadata(signal: AbortSignal): Promise<void> {
    try {
      const discovery = this.paper03 ? await this.discoverPaper03Markets(this.paper03, signal, false)
        : await discoverMarkets(signal, {
          logSummary: false, ...(this.config.enableGatePublicSpot && { includeGate: true }),
          ...(this.config.coreMarketVenues && { venues: this.marketVenues }),
        });
      if (!signal.aborted) this.metadata.accept(discovery, this.paper03?.venues);
    } catch (error) {
      if (!signal.aborted) this.metadata.failed(error instanceof Error ? error.message : String(error));
    }
  }

  private async discoverPaper03Markets(scope: Paper03Profile, signal: AbortSignal, logSummary?: boolean): Promise<MarketDiscoveryResult> {
    const discover = this.offlinePaper03?.discover ?? discoverMarkets;
    const discovery = await discover(signal, { venues: scope.venues, symbol: scope.symbol, ...(logSummary === false && { logSummary }) });
    const markets = discovery.markets.filter(({ exchange, symbol, okxRuleEvidence }) =>
      this.inScope(exchange, symbol) && (exchange !== "okx" || !!okxRuleEvidence));
    const exchangeCounts = { binance: 0, bybit: 0, okx: 0 };
    for (const { exchange } of markets) {
      if (isPaperWalletBaselineExchange(exchange)) exchangeCounts[exchange]++;
    }
    const matchedMarkets = new Map<string, SpotMarket[]>();
    if (scope.venues.filter((venue) => exchangeCounts[venue] > 0).length >= 2) matchedMarkets.set(scope.symbol, markets);
    return { markets, matchedMarkets, exchangeCounts,
      failedExchanges: discovery.failedExchanges.filter((exchange) => this.inScope(exchange, scope.symbol)) };
  }

  private inScope(exchange: MarketExchangeId, symbol: string): boolean {
    return !this.paper03 || (symbol === this.paper03.symbol && this.paper03.venues.some((venue) => venue === exchange));
  }

  private resolveExecutionMarket(
    { buyExchange, sellExchange, symbol, quantity }: { buyExchange: ExchangeId; sellExchange: ExchangeId; symbol: string; quantity: string },
    requested: MappedMarket,
  ): MappedMarket {
    const exchanges: MappedMarket["exchanges"] = {};
    if (this.paper03?.funding === "bidirectional" && !this.paper03Sizes.includes(quantity)) {
      throw new Error("Paper opportunity quantity is outside the approved bidirectional sizes.");
    }
    for (const exchange of [buyExchange, sellExchange]) {
      if (!this.inScope(exchange, symbol)) throw new Error("Opportunity is outside the PAPER-03 session scope.");
      if (this.offlinePaper03 && !this.selectedMarkets[0]?.exchanges[exchange]) {
        throw new Error("Venue is not enrolled for execution in this offline PAPER-03 session.");
      }
      const issue = this.metadata.issue(exchange, symbol);
      if (issue) {
        throw new Error(`Market metadata is ${issue === "staleMarketMetadata" ? "stale" : "unavailable"} for ${exchange} ${symbol}.`);
      }
      const current = this.metadata.lastKnown(exchange, symbol);
      if (!current || requested.exchanges[exchange]?.exchangeSymbol !== current.exchangeSymbol) {
        throw new Error(`Exchange market metadata mismatch for ${exchange} ${symbol}.`);
      }
      exchanges[exchange] = current;
    }
    return { ...requested, exchanges };
  }

  private getControlStatus(trackerStatus: Pick<ExecutionTrackerStatus, "state" | "reason" | "activeExecutionCount" | "unresolvedExecutionCount">) {
    const resetBlockReason = this.emergencyStopState ? this.getResetBlockReason() : null;

    return {
      status: trackerStatus.state.toLowerCase(),
      masterState: trackerStatus.state,
      shutdownReason: trackerStatus.reason === this.startupError ? null : trackerStatus.reason,
      shutdownInProgress: this.shutdownPending,
      emergencyStop: this.emergencyStopState ? { ...this.emergencyStopState } : null,
      controlWriteError: this.controlWriteError,
      ...(this.readOnlyPreview && { readOnlyPreview: true }),
      canStart: this.getStartBlockReason() === null,
      canEmergencyStop: this.config.persistenceStartupError === undefined,
      canResetEmergencyStop: this.emergencyStopState !== null && resetBlockReason === null,
      emergencyResetBlockReason: resetBlockReason,
      activeExecutionCount: trackerStatus.activeExecutionCount,
      unresolvedExecutionCount: trackerStatus.unresolvedExecutionCount,
      service: "arbix-market-engine",
      mode: "paper-only",
      executionReady: false,
      ...(this.config.enablePaperAutomation !== undefined && { paperAutomation: this.getPaperAutomationStatus() }),
      startedAt: this.startedAt,
      startupError: this.startupError,
      startupHydrationError: this.startupHydrationError,
      adapters: { configured: this.adapters.length },
    };
  }

  getStatus() {
    const exchangeCounts = this.discovery?.exchangeCounts ?? {
      binance: 0,
      bybit: 0,
      okx: 0,
      ...(!this.paper03 && this.config.enableGatePublicSpot && { gate: 0 }),
    };
    const trackerStatus = this.executionTracker.getStatus();
    const books = this.getOrderBooks();
    return {
      ...this.getControlStatus(trackerStatus),
      activeExecutions: trackerStatus.activeExecutions,
      unresolvedExecutions: trackerStatus.unresolvedExecutions,
      paperExecutions: this.paperExecutor.getExecutionStatus(),
      startupReconciledReservations: [...this.startupReconciledReservations],
      markets: {
        discovered: this.discovery?.markets.length ?? 0,
        mapped: this.mapping?.totalMarkets ?? 0,
        selected: this.selectedMarkets.length,
        symbols: this.selectedMarkets.map((market) => market.symbol),
        exchangeCounts,
        failedExchanges: this.discovery?.failedExchanges ?? [],
        metadata: {
          refreshIntervalMs: MARKET_METADATA_REFRESH_MS,
          maxAgeMs: MARKET_METADATA_MAX_AGE_MS,
          configuredVenues: this.marketVenues,
          venues: Object.fromEntries(this.marketVenues.map((exchange) => [exchange, {
            ...this.metadata.status(exchange),
            unavailableSelectedMarkets: this.selectedMarkets.filter((market) =>
              market.exchanges[exchange] && this.metadata.issue(exchange, market.symbol) === "unavailableMarketMetadata").length,
          }])),
        },
      },
      adapterShutdownFailures: this.adapterShutdownFailures.map((failure) => ({
        ...failure,
      })),
      orderBooks: {
        registered: books.length,
        status: books,
      },
    };
  }

  getPaperExecutionMonitor() {
    const tracker = this.executionTracker.getOpenCycleSummary(6);
    const priorityIds = [...tracker.unresolvedIds, ...tracker.activeIds];
    const now = Date.now();
    const paper03 = this.paper03;
    const symbol = paper03?.symbol ?? "BTC/USDT";
    const books = (paper03?.venues ?? PAPER03_VENUES).map((exchange) => {
      const book = orderBookManager.get(exchange, symbol);
      const connection = orderBookManager.getConnectionState(exchange, symbol) ?? null;
      const updatedAt = book?.getLastUpdatedAt() || null;
      const ageMs = updatedAt === null || updatedAt > now ? null : now - updatedAt;
      const freshness = !book || connection !== "connected" ? "unavailable"
        : !book.isValid() || ageMs === null ? "invalid"
          : ageMs > DEFAULT_SCANNER_BOOK_AGE_MS ? "stale" : "fresh";
      return { exchange, symbol, connection, updatedAt, ageMs, freshness };
    });
    const persistence = this.config.executionPersistence;
    const storageError = this.config.persistenceStartupError ?? this.startupHydrationError ?? this.controlWriteError ??
      persistence?.getWriteBlockReason() ?? null;
    const storage = storageError ? "blocked" : !persistence ? "unavailable"
      : persistence.hasDurableControlStorage() ? "file-backed" : "in-memory";
    const research = this.config.opportunityRecorder?.getMonitorSummary();
    return {
      ...this.getControlStatus(tracker),
      paperAutomation: this.getPaperAutomationStatus(),
      paperMonitor: {
        sampledAt: now,
        ...(paper03 && { trial: {
          symbol,
          venues: paper03.venues,
          fundedDirection: paper03.fundedDirection,
          fundingProfile: paper03.funding,
          referenceMark: paper03.referenceMark.toFixed(),
          quantity: this.scanQuantities[symbol] ?? null,
          ...(paper03.funding === "bidirectional" && { quantities: this.paper03Sizes,
            feeModel: this.paperFeeModel,
            walletBalances: Object.fromEntries(paper03.venues.map((venue) => [venue, this.wallet.getExchangeBalances(venue)])) }),
          windowSeconds: PAPER03_WINDOW_MS / 1_000,
          submissionLimit: PAPER03_SUBMISSION_LIMIT,
          endsAt: this.paper03Window?.endsAt ?? null,
          timedOut: this.paper03TimedOut,
          bidirectionalFunding: this.paper03Funding,
          ...(this.offlinePaper03 && { minimumRouteFunding: this.minimumRouteFunding }),
        } }),
        books,
        ...(this.config.spotFees && { spotFees: PAPER03_VENUES.map((venue) => ({
          venue, configuration: this.config.spotFees?.(venue, symbol)?.record ?? null,
        })) }),
        marketEconomics: this.paperAutomation?.getMarketEconomics(now, (venue) => this.started &&
          books.some(({ exchange, freshness }) => exchange === venue && freshness === "fresh") &&
          !this.scannerMetadataIssue(venue, symbol)) ?? null,
        automation: this.paperAutomation?.getTelemetry() ?? null,
        diagnosticObservation: research?.lastObservation ?? null,
        diagnosticEstimate: research?.diagnosticEstimate ?? null,
        executions: this.paperExecutor.getMonitorExecutions(priorityIds),
        capital: this.startupHydrationError === null ? this.capitalManager.getStatus(6) : null,
        lastReport: research?.lastReport ?? null,
        reportError: research?.persistenceError ?? null,
        system: {
          cpuMicros: process.cpuUsage(), rssBytes: process.memoryUsage.rss(), uptimeSeconds: Math.floor(process.uptime()),
          storage, storageError,
        },
      },
    };
  }

  getMarkets(): MappedMarket[] {
    return this.selectedMarkets.map((market) => this.currentMarket(market, this.marketVenues));
  }

  private currentMarket(market: MappedMarket, venues: readonly MarketExchangeId[]): MappedMarket {
    return {
      ...market,
      exchanges: Object.fromEntries(venues.flatMap((exchange) => {
        const current = market.exchanges[exchange] && this.metadata.lastKnown(exchange, market.symbol);
        return current ? [[exchange, current]] : [];
      })),
    };
  }

  private paperMarketWatches(): PaperMarketWatch[] {
    const approvedVenues = this.marketVenues.filter(isPaperWalletBaselineExchange);
    const watches: PaperMarketWatch[] = [];
    for (const market of this.selectedMarkets) {
      if (!this.scanQuantities[market.symbol]) continue;
      const venues = approvedVenues.filter((venue) => market.exchanges[venue] && orderBookManager.get(venue, market.symbol));
      if (venues.length < 2) continue;
      watches.push({ market, venues, books: venues.map((venue) => orderBookManager.get(venue, market.symbol)!) });
    }
    return watches;
  }

  private getPaperAutomationStatus(): PaperAutomationStatus {
    return this.paperAutomation?.getStatus() ?? {
      state: "disabled", submissions: 0, lastEstimatedNetProfit: null,
      lastOutcome: !this.readOnlyPreview && this.config.enablePaperAutomation ? "Paper automation requires healthy file-backed SQLite." : null,
    };
  }

  private canSubmitAutomatedPaper(): boolean {
    if (!this.canScan() || this.paperExecutor.getMutationBlockReason()) return false;
    if (this.paper03 && (!this.paper03Window || performance.now() >= this.paper03Window.deadline)) return false;
    const status = this.executionTracker.getStatus();
    return status.activeExecutionCount === 0 && status.unresolvedExecutionCount === 0;
  }

  private armPaper03Window(symbol: Paper03Profile["symbol"]): void {
    delete this.scanQuantities[symbol];
    this.paper03Sizes = [];
    this.paper03Funding = null;
    this.minimumRouteFunding = null;
    this.paper03TimedOut = false;
    const deadline = performance.now() + PAPER03_WINDOW_MS;
    const endsAt = Date.now() + PAPER03_WINDOW_MS;
    const timer = setTimeout(() => {
      this.paper03TimedOut = true;
      void this.stop().catch((error: unknown) => console.error("PAPER-03 timed Stop failed:", error));
    }, PAPER03_WINDOW_MS);
    timer.unref();
    this.paper03Window = { deadline, endsAt, timer };
  }

  private clearPaper03Window(): void {
    clearTimeout(this.paper03Window?.timer);
    this.paper03Window = undefined;
  }

  getOrderBooks() {
    const books = orderBookManager.getStatus();
    return this.paper03 ? books.filter(({ exchange, symbol }) => this.inScope(exchange, symbol)) : books;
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

  scan(onQuote?: (quote: ScannedQuote) => void) {
    if (!this.canScan()) return emptyArbitrageScan<MarketExchangeId>();
    const config = this.scannerConfig();
    const recorder = this.config.opportunityRecorder;
    const now = recorder && Date.now();
    const result = this.paper03?.funding === "bidirectional"
      ? combineArbitrageScans(scanArbitrageBatch({ ...config, now },
          this.paper03Sizes.map((quantity) => ({ quantities: { [this.paper03!.symbol]: quantity }, onQuote }))))
      : scanArbitrage({ ...config, quantities: this.scanQuantities, onQuote, now });
    if (recorder && now !== undefined && this.canScan()) recorder.record(result, now);
    return result;
  }

  getOpportunitySummary() {
    return this.config.opportunityRecorder?.getSummary(this.canScan()) ?? null;
  }

  scanSizes(symbol: string, variants: readonly { quantity: string; onQuote?: (quote: ScannedQuote) => void }[]) {
    if (!this.canScan() || (this.paper03 && symbol !== this.paper03.symbol)) {
      return variants.map(() => emptyArbitrageScan<MarketExchangeId>());
    }
    return scanArbitrageBatch(this.scannerConfig(), variants.map(({ quantity, onQuote }) => ({
      quantities: { [symbol]: quantity }, onQuote,
    })));
  }

  private canScan(): boolean {
    return this.started && this.executionTracker.isExecutionAdmissionOpen();
  }

  private scannerConfig() {
    if (!this.mapping) {
      throw new Error("Market discovery has not completed.");
    }

    return {
      markets: this.getMarkets(),
      manager: orderBookManager,
      exchanges: this.marketVenues,
      marketMetadataIssue: this.scannerMetadataIssue,
      paperFeeModel: this.paperFeeModel,
      spotFees: this.config.spotFees,
    };
  }

  private readonly scannerMetadataIssue = (exchange: MarketExchangeId, symbol: string) => this.metadata.issue(exchange, symbol);
}
