import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import type { ArbitrageOpportunity, ExecutionBookSnapshot } from "../arbitrage/arbitrage-scanner.js";
import { calculateDepthProfit } from "../arbitrage/depth-profit-calculator.js";
import { calculateBuyVwap, calculateSellVwap } from "../arbitrage/vwap-calculator.js";
import {
  calculatePaperTakerFee,
  CONFIGURED_SPOT_FEE_MODEL,
  getTakerFeeInfo,
  paperFilledBaseFee,
  paperTakerRate,
  RECEIVED_SPOT_FEE_MODEL,
  unmatchedPaperBase,
  type ExchangeFee,
  type FeeCharge,
  type PaperFeeModel,
} from "../config/trading-fees.js";
import { restoreExecutionFees, type ExecutionFeeSnapshot, type SpotFeeLookup } from "../config/spot-fee-config.js";
import type { ExchangeId, SpotMarket } from "../market/market-discovery.js";
import { isPaperWalletBaselineExchange } from "../config/paper-wallet-baseline-config.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import type { RiskManager } from "../risk/risk-manager.js";
import type {
  ExecutionTracker,
  LegStatus,
  PairedExecutionCycle,
  PaperRecoveryRecord,
} from "../runtime/execution-tracker.js";
import {
  CapitalAllocationManager,
  paperCapitalCharge,
  paperReservationAmount,
  type CapitalReservation,
  type CapitalReservationRecord,
  type CapitalReservationStatus,
  type CapitalReservationOwnership,
} from "./capital-allocation-manager.js";
import {
  VirtualWallet,
  type WalletBatchOperation,
  type WalletBatchPlan,
} from "./virtual-wallet.js";
import {
  ExecutionPersistenceRepository,
  type ExecutionPersistenceFlags,
  type PersistExecutionLeg,
  type PersistRecoveryBatch,
  type PersistRecoveryResolution,
  type PersistedRiskAccountingEvent,
  type PersistedRiskDailyState,
  type PersistedExecutionLeg,
  PersistedRuntimeState,
} from "../persistence/execution-persistence-repository.js";

export interface PaperTrade {
  readonly id: string;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly buyExchange: ExchangeId;
  readonly sellExchange: ExchangeId;
  readonly quantity: string;
  readonly buyPrice: string;
  readonly sellPrice: string;
  readonly buyCost: string;
  readonly sellRevenue: string;
  /** Fee values converted to quote for P&L, using the configured paper model. */
  readonly buyFee: string;
  readonly sellFee: string;
  readonly buyFeeAsset: string;
  readonly buyFeeAmount: string;
  readonly sellFeeAsset: string;
  readonly sellFeeAmount: string;
  readonly totalFees: string;
  readonly netProfit: string;
  readonly feeVerification: "estimated" | "verified";
  readonly executedAt: number;
  readonly executionReady: false;
}

export type PaperLegOutcome =
  | { readonly status: "filled" }
  | { readonly status: "partial"; readonly filledQuantity: string }
  | { readonly status: "zero" }
  | { readonly status: "failed"; readonly filledQuantity?: string }
  | { readonly status: "unknown" }
  | { readonly status: "pending"; readonly filledQuantity?: string };

export interface PaperExecutionOutcomes {
  readonly buy?: PaperLegOutcome;
  readonly sell?: PaperLegOutcome;
}

export interface PaperExecutionLegDiagnostic {
  readonly exchange: ExchangeId;
  readonly status: LegStatus;
  readonly filledAmount: string;
  readonly residualBaseExposure: string;
  /** Outstanding quote notional relative to the scan snapshot; signed overrun is retained. */
  readonly residualQuoteExposure: string;
  readonly filledQuoteAmount: string;
  readonly feeAsset: string | null;
  readonly feeAmount: string;
  readonly feeQuoteValue: string;
  readonly reason: string | null;
}

export interface PaperExecutionDiagnostic {
  readonly cycleId: string;
  readonly symbol: string;
  readonly buyExchange: ExchangeId;
  readonly sellExchange: ExchangeId;
  readonly expectedQuantity: string;
  readonly status: "active" | "unresolved" | "resolved";
  readonly reason: string | null;
  readonly resolution: "paired-fill" | "zero-fill" | "recovered" | null;
  readonly buyLeg: PaperExecutionLegDiagnostic;
  readonly sellLeg: PaperExecutionLegDiagnostic;
  readonly recoveryTransactions: PaperRecoveryRecord[];
}

export interface PaperExecutionStatus {
  readonly activeExecutionCount: number;
  readonly activeExecutions: PaperExecutionDiagnostic[];
  readonly unresolvedExecutionCount: number;
  readonly unresolvedExecutions: PaperExecutionDiagnostic[];
  readonly resolvedWithoutTradeExecutions: PaperExecutionDiagnostic[];
  readonly mode: "paper-only";
  readonly executionReady: false;
}

export type PaperTradeExecutionResult =
  | { success: true; trade: PaperTrade }
  | { success: false; reason: string }
  | {
      success: false;
      unresolved: true;
      cycleId: string;
      reason: string;
      execution: PaperExecutionDiagnostic;
    }
  | {
      success: false;
      resolvedWithoutTrade: true;
      cycleId: string;
      reason: string;
      execution: PaperExecutionDiagnostic;
    };

export type PaperRecoveryResult =
  | { success: false; reason: string }
  | {
      success: true;
      resolved: boolean;
      recovery: PaperRecoveryRecord;
      execution: PaperExecutionDiagnostic;
    }
  | {
      success: false;
      unresolved: true;
      cycleId: string;
      reason: string;
      recovery?: PaperRecoveryRecord;
      execution: PaperExecutionDiagnostic;
    };

export interface PaperRecoveryRequest {
  readonly recoveryId: string;
  readonly exchange: ExchangeId;
  readonly symbol: string;
  readonly quantity: string;
  readonly book: ExecutionBookSnapshot;
}

interface InternalLegState {
  status: LegStatus;
  filledAmount: string;
  filledQuoteAmount: string;
  feeAsset: string | null;
  feeAmount: string;
  feeQuoteValue: string;
  reason: string | null;
}

interface ExecutionContext {
  readonly feeModel?: PaperFeeModel;
  readonly feeSnapshot?: ExecutionFeeSnapshot;
  readonly cycleId: string;
  readonly opportunityKey: string;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly buyExchange: ExchangeId;
  readonly sellExchange: ExchangeId;
  readonly expectedQuantity: string;
  readonly expectedBuyCost: string;
  readonly expectedSellRevenue: string;
  readonly buyBook: ExecutionBookSnapshot;
  readonly sellBook: ExecutionBookSnapshot;
  readonly initialOpportunity: ArbitrageOpportunity;
  readonly market: MappedMarket;
  readonly reservationId: string | undefined;
  readonly reservationOwnership: CapitalReservationOwnership | undefined;
  buyLeg: InternalLegState;
  sellLeg: InternalLegState;
  status: "active" | "unresolved" | "resolved";
  reason: string | null;
  riskFailureRecorded: boolean;
  riskSuccessRecorded: boolean;
  realizedPnlRecorded: string;
  recoveryRealizedPnl: string;
  accountedRecoveryIds: Set<string>;
  accountedRiskEventKeys: Set<string>;
  pendingAccountingEvents: PersistedRiskAccountingEvent[];
  accountingEventSequence: number;
  recoveryPersistenceUncertainIds: Set<string>;
  walletChangesCommitted: boolean;
  reservationReleased: boolean;
  resolution: "paired-fill" | "zero-fill" | "recovered" | null;
  recoveryTransactions: PaperRecoveryRecord[];
  trade: PaperTrade | null;
}

interface PlannedLegUpdate {
  readonly status: LegStatus;
  readonly filledAmount: Decimal;
  readonly deltaAmount: Decimal;
  readonly deltaQuote: Decimal;
  readonly deltaFee: FeeCharge | null;
  readonly averagePrice: string;
}

const DEFAULT_MAX_BOOK_AGE_MS = 2_000;
const EXECUTION_MONITOR_LIMIT = 6;

function persistedRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid persisted ${label}.`);
  }
  return value as Record<string, unknown>;
}

function persistedString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`Invalid persisted ${label}.`);
  return value;
}

function persistedNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`Invalid persisted ${label}.`);
  }
  return value;
}

function persistedExchange(value: unknown, label: string): ExchangeId {
  if (value !== "binance" && value !== "bybit" && value !== "okx") {
    throw new Error(`Invalid persisted ${label}.`);
  }
  return value;
}

function persistedBook(
  value: unknown,
  exchange: ExchangeId,
  symbol: string,
): ExecutionBookSnapshot {
  const book = persistedRecord(value, "order-book snapshot");
  if (book.exchange !== exchange || book.symbol !== symbol ||
      typeof book.valid !== "boolean" || typeof book.connected !== "boolean" ||
      !Number.isSafeInteger(book.observedAt) ||
      !Array.isArray(book.asks) || !Array.isArray(book.bids)) {
    throw new Error("Persisted order-book identity is inconsistent with its execution.");
  }
  const levels = (items: unknown[]): Array<{ price: string; quantity: string }> =>
    items.map((item) => {
      const level = persistedRecord(item, "order-book level");
      const price = persistedString(level.price, "order-book price");
      const quantity = persistedString(level.quantity, "order-book quantity");
      if (!new Decimal(price).gt(0) || !new Decimal(quantity).gt(0)) {
        throw new Error("Persisted order-book levels must be positive.");
      }
      return { price, quantity };
    });
  return {
    exchange,
    symbol,
    observedAt: book.observedAt as number,
    valid: book.valid,
    connected: book.connected,
    asks: levels(book.asks),
    bids: levels(book.bids),
  };
}

function persistedSpotMarket(
  value: unknown,
  exchange: ExchangeId,
  symbol: string,
  baseAsset: string,
  quoteAsset: string,
): SpotMarket {
  const market = persistedRecord(value, "spot market");
  if (market.exchange !== exchange || market.symbol !== symbol ||
      market.baseAsset !== baseAsset || market.quoteAsset !== quoteAsset) {
    throw new Error("Persisted exchange market identity is inconsistent with its execution.");
  }
  const exchangeSymbol = persistedString(market.exchangeSymbol, "exchange symbol");
  const result: SpotMarket = { exchange, symbol, exchangeSymbol, baseAsset, quoteAsset };
  for (const key of [
    "minPrice", "maxPrice", "priceTickSize", "quantityStepSize",
    "marketQuantityStepSize", "minQuantity", "marketMinQuantity",
    "maxQuantity", "marketMaxQuantity", "minNotional", "maxNotional",
  ] as const) {
    const item = market[key];
    if (item !== undefined) result[key] = persistedString(item, key);
  }
  return result;
}

function persistedOpportunity(
  value: unknown,
  symbol: string,
  buyExchange: ExchangeId,
  sellExchange: ExchangeId,
  quantity: string,
  buyBook: ExecutionBookSnapshot,
  sellBook: ExecutionBookSnapshot,
): ArbitrageOpportunity {
  const opportunity = persistedRecord(value, "opportunity");
  const result = persistedRecord(opportunity.result, "opportunity result");
  const fields = [
    "quantity", "buyAveragePrice", "sellAveragePrice", "buyCost", "sellRevenue",
    "buyFee", "sellFee", "totalFees", "grossProfit", "netProfit", "netRoi",
    "buyFeeAmount", "sellFeeAmount",
  ] as const;
  const amounts = Object.fromEntries(fields.map((field) => [
    field,
    persistedString(result[field], `opportunity ${field}`),
  ])) as Pick<ArbitrageOpportunity["result"], typeof fields[number]>;
  for (const [field, amount] of Object.entries(amounts)) {
    let decimal: Decimal;
    try {
      decimal = new Decimal(amount);
    } catch {
      throw new Error(`Invalid persisted opportunity ${field}.`);
    }
    if (!decimal.isFinite()) throw new Error(`Invalid persisted opportunity ${field}.`);
  }
  if (!new Decimal(amounts.quantity).gt(0) ||
      !new Decimal(amounts.buyCost).gt(0) ||
      !new Decimal(amounts.sellRevenue).gt(0) ||
      !new Decimal(amounts.buyFee).gte(0) ||
      !new Decimal(amounts.sellFee).gte(0) ||
      !new Decimal(amounts.netProfit).gt(0)) {
    throw new Error("Persisted opportunity financial values are inconsistent.");
  }
  const buyFeeAsset = persistedString(result.buyFeeAsset, "buy fee asset");
  const sellFeeAsset = persistedString(result.sellFeeAsset, "sell fee asset");
  if (opportunity.feeVerification !== "estimated" && opportunity.feeVerification !== "verified") {
    throw new Error("Invalid persisted opportunity fee verification state.");
  }
  if (opportunity.symbol !== symbol || opportunity.buyExchange !== buyExchange ||
      opportunity.sellExchange !== sellExchange || opportunity.quantity !== quantity ||
      opportunity.executionReady !== false || opportunity.tradingRulesComplete !== true ||
      result.profitable !== true || result.fullyFilled !== true) {
    throw new Error("Persisted opportunity identity or paper-only state is invalid.");
  }
  const orderBooks = persistedRecord(opportunity.orderBooks, "opportunity order books");
  const maxAgeMs = orderBooks.maxAgeMs;
  if (typeof maxAgeMs !== "number" || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0 ||
      maxAgeMs > DEFAULT_MAX_BOOK_AGE_MS) {
    throw new Error("Invalid persisted opportunity order-book age.");
  }
  return {
    symbol,
    buyExchange,
    sellExchange,
    quantity,
    buyBookAgeMs: persistedNumber(opportunity.buyBookAgeMs, "buy book age"),
    sellBookAgeMs: persistedNumber(opportunity.sellBookAgeMs, "sell book age"),
    feeVerification: opportunity.feeVerification,
    result: {
      ...amounts,
      buyFeeAsset,
      sellFeeAsset,
      profitable: true,
      fullyFilled: true,
    },
    detectedAt: persistedNumber(opportunity.detectedAt, "opportunity timestamp"),
    executionReady: false,
    tradingRulesComplete: true,
    orderBooks: { buy: buyBook, sell: sellBook, maxAgeMs },
  };
}

export class PaperTradeExecutor {
  private readonly trades: PaperTrade[] = [];
  private readonly executedOpportunityKeys = new Set<string>();
  private readonly executions = new Map<string, ExecutionContext>();
  private readonly recentCycleIds: string[] = [];
  private readonly maxRememberedOpportunities = 1_000;
  private nextTradeId = 1;
  private nextLocalCycleId = 1;
  private persistenceFailure: string | null = null;

  constructor(
    private readonly wallet: VirtualWallet,
    private readonly riskManager?: RiskManager,
    private readonly capitalManager?: CapitalAllocationManager,
    private readonly executionTracker?: ExecutionTracker,
    private readonly executionPersistence?: ExecutionPersistenceRepository,
    hydratedState?: PersistedRuntimeState,
    private readonly startupHydrationError?: string,
    private readonly resolveMarket?: (opportunity: ArbitrageOpportunity, market: MappedMarket) => MappedMarket,
    private readonly paperFeeModel?: PaperFeeModel,
    private readonly spotFees?: SpotFeeLookup,
  ) {
    if (this.startupHydrationError !== undefined) return;

    if (executionPersistence) {
      if (!capitalManager?.usesReservationPersistence(executionPersistence)) {
        throw new Error("Persistent paper execution requires a capital manager bound to the same repository.");
      }
      const state = executionPersistence.initializeSession();
      const persistedRecords = state.walletBalances.length > 0 ||
        state.walletTransactions.length > 0 ||
        state.executions.length > 0 ||
        state.riskDailyStates.length > 0 ||
        state.accountingEvents.length > 0;
      if (persistedRecords && !hydratedState) {
        throw new Error("Persisted runtime state must be hydrated by MarketEngineRuntime before execution.");
      }
      if (hydratedState && state !== hydratedState) {
        throw new Error("Executor hydration snapshot does not match the initialized persistence session.");
      }
    }
    if (hydratedState) this.hydratePersistedState(hydratedState);
  }

  getMutationBlockReason(): string | null {
    return this.startupHydrationError ?? this.persistenceFailure ??
      this.capitalManager?.getMutationBlockReason() ?? this.executionPersistence?.getWriteBlockReason() ?? null;
  }

  interruptActiveExecutions(reason: string): void {
    for (const context of this.executions.values()) {
      if (context.status === "active") {
        context.status = "unresolved";
        context.reason = reason;
      }
    }
  }

  getLocalReservationStatus(reservationId: string, cycleId: string | null): CapitalReservationStatus | null {
    const context = cycleId === null ? undefined : this.executions.get(cycleId);
    if (!context) return null;
    if (context.reservationId !== reservationId) throw new Error("Execution reservation ownership does not match.");
    return this.isResolved(context) ? "RELEASED" : "ACTIVE";
  }

  getTrades(): PaperTrade[] {
    return this.trades.map((trade) => ({ ...trade }));
  }

  hasOpenExecutions(): boolean {
    for (const { status } of this.executions.values()) {
      if (status === "active" || status === "unresolved") return true;
    }
    return false;
  }

  getMonitorExecutions(priorityIds: readonly string[]) {
    const ids = new Set([...priorityIds, ...this.recentCycleIds]);
    const rows = [];
    for (const id of ids) {
      const context = this.executions.get(id);
      if (!context) continue;
      rows.push({ ...this.describeExecution(context), baseAsset: context.baseAsset, quoteAsset: context.quoteAsset });
      if (rows.length === EXECUTION_MONITOR_LIMIT) break;
    }
    return rows;
  }

  private rememberExecution(context: ExecutionContext): void {
    this.executions.set(context.cycleId, context);
    this.recentCycleIds.unshift(context.cycleId);
    if (this.recentCycleIds.length > EXECUTION_MONITOR_LIMIT) this.recentCycleIds.pop();
  }

  getExecutionStatus(): PaperExecutionStatus {
    const diagnostics = [...this.executions.values()].map((execution) =>
      this.toDiagnostic(execution),
    );
    const active = diagnostics.filter(({ status }) => status === "active");
    const unresolved = diagnostics.filter(({ status }) => status === "unresolved");
    const resolvedWithoutTrade = diagnostics.filter(({ status, resolution }) =>
      status === "resolved" && (resolution === "zero-fill" || resolution === "recovered"),
    );
    return {
      activeExecutionCount: active.length,
      activeExecutions: active.map((item) => this.cloneDiagnostic(item)),
      unresolvedExecutionCount: unresolved.length,
      unresolvedExecutions: unresolved.map((item) => this.cloneDiagnostic(item)),
      resolvedWithoutTradeExecutions: resolvedWithoutTrade.map((item) => this.cloneDiagnostic(item)),
      mode: "paper-only",
      executionReady: false,
    };
  }

  private hydratePersistedState(state: PersistedRuntimeState): void {
    for (const persisted of state.executions) {
      const saved = persisted.context;
      const cycleId = persisted.cycleId;
      const symbol = persistedString(saved.symbol, "execution symbol");
      const baseAsset = persistedString(saved.baseAsset, "base asset");
      const quoteAsset = persistedString(saved.quoteAsset, "quote asset");
      const buyExchange = persistedExchange(saved.buyExchange, "buy exchange");
      const sellExchange = persistedExchange(saved.sellExchange, "sell exchange");
      const opportunityKey = persistedString(saved.opportunityKey, "opportunity key");
      const expectedQuantity = persisted.expectedQuantity;
      const buyBook = persistedBook(saved.buyBook, buyExchange, symbol);
      const sellBook = persistedBook(saved.sellBook, sellExchange, symbol);
      const marketValue = persistedRecord(saved.market, "mapped market");
      if (marketValue.symbol !== symbol || marketValue.baseAsset !== baseAsset ||
          marketValue.quoteAsset !== quoteAsset) {
        throw new Error(`Persisted market context does not match execution ${cycleId}.`);
      }
      const exchangeMarkets = persistedRecord(marketValue.exchanges, "exchange markets");
      const market: MappedMarket = {
        symbol,
        baseAsset,
        quoteAsset,
        exchanges: {
          [buyExchange]: persistedSpotMarket(
            exchangeMarkets[buyExchange], buyExchange, symbol, baseAsset, quoteAsset,
          ),
          [sellExchange]: persistedSpotMarket(
            exchangeMarkets[sellExchange], sellExchange, symbol, baseAsset, quoteAsset,
          ),
        },
      };
      const initialOpportunity = persistedOpportunity(
        saved.initialOpportunity,
        symbol,
        buyExchange,
        sellExchange,
        expectedQuantity,
        buyBook,
        sellBook,
      );
      const buyLeg = persisted.legs[0];
      const sellLeg = persisted.legs[1];
      const asInternalLeg = (leg: PersistedExecutionLeg): InternalLegState => ({
        status: leg.status,
        filledAmount: leg.filledAmount,
        filledQuoteAmount: leg.filledQuoteAmount,
        feeAsset: leg.feeAsset,
        feeAmount: leg.feeAmount,
        feeQuoteValue: leg.feeQuoteValue,
        reason: leg.reason,
      });
      const reservationId = persisted.reservation?.id;
      let reservationOwnership: CapitalReservationOwnership | undefined;
      if (persisted.reservation) {
        reservationOwnership = {
          buyExchange: persisted.reservation.buyExchange,
          sellExchange: persisted.reservation.sellExchange,
          executionId: cycleId,
        };
      } else if (saved.reservationOwnership !== undefined && saved.reservationOwnership !== null) {
        throw new Error(`Persisted reservation ownership has no reservation for ${cycleId}.`);
      }
      const accountedRecoveryIds = saved.accountedRecoveryIds;
      const accountedRiskEventKeys = saved.accountedRiskEventKeys;
      if (!Array.isArray(accountedRecoveryIds) ||
          !accountedRecoveryIds.every((item) => typeof item === "string") ||
          !Array.isArray(accountedRiskEventKeys) ||
          !accountedRiskEventKeys.every((item) => typeof item === "string") ||
          saved.pendingAccountingEvents === undefined ||
          !Array.isArray(saved.pendingAccountingEvents) ||
          saved.pendingAccountingEvents.length !== 0 ||
          saved.recoveryPersistenceUncertainIds === undefined ||
          !Array.isArray(saved.recoveryPersistenceUncertainIds) ||
          saved.recoveryPersistenceUncertainIds.length !== 0) {
        throw new Error(`Persisted accounting state is incomplete for execution ${cycleId}.`);
      }
      const status = persisted.status === "active" ? "unresolved" : persisted.status;
      const resolution = persisted.status === "active" ? null : persisted.resolution;
      const trade = persisted.trade ? { ...persisted.trade } : null;
      if (saved.feeModel !== undefined && saved.feeModel !== RECEIVED_SPOT_FEE_MODEL && saved.feeModel !== CONFIGURED_SPOT_FEE_MODEL) {
        throw new Error(`Unknown persisted paper fee model for execution ${cycleId}.`);
      }
      const fees = saved.feeModel === CONFIGURED_SPOT_FEE_MODEL
        ? restoreExecutionFees(saved.feeSnapshot, symbol, buyExchange, sellExchange) : undefined;
      if (!fees && saved.feeSnapshot !== undefined) throw new Error("Unexpected persisted paper fee snapshot.");
      const context: ExecutionContext = {
        feeModel: saved.feeModel,
        feeSnapshot: fees && { buy: fees.buy.record, sell: fees.sell.record },
        cycleId,
        opportunityKey,
        symbol,
        baseAsset,
        quoteAsset,
        buyExchange,
        sellExchange,
        expectedQuantity,
        expectedBuyCost: persistedString(saved.expectedBuyCost, "expected buy cost"),
        expectedSellRevenue: persistedString(saved.expectedSellRevenue, "expected sell revenue"),
        buyBook,
        sellBook,
        initialOpportunity,
        market,
        reservationId,
        reservationOwnership,
        buyLeg: asInternalLeg(buyLeg),
        sellLeg: asInternalLeg(sellLeg),
        status,
        reason: persisted.status === "active"
          ? "Process stopped before execution became terminal; reconciliation is required."
          : persisted.reason,
        riskFailureRecorded: saved.riskFailureRecorded === true,
        riskSuccessRecorded: saved.riskSuccessRecorded === true,
        realizedPnlRecorded: persistedString(saved.realizedPnlRecorded, "realized P&L state"),
        recoveryRealizedPnl: persistedString(saved.recoveryRealizedPnl, "recovery P&L state"),
        accountedRecoveryIds: new Set(accountedRecoveryIds as string[]),
        accountedRiskEventKeys: new Set(accountedRiskEventKeys as string[]),
        pendingAccountingEvents: [],
        accountingEventSequence: persistedNumber(saved.accountingEventSequence, "accounting sequence"),
        recoveryPersistenceUncertainIds: new Set(),
        walletChangesCommitted: saved.walletChangesCommitted === true,
        reservationReleased: saved.reservationReleased === true,
        resolution,
        recoveryTransactions: persisted.recoveries.map((record) => this.cloneRecovery(record)),
        trade,
      };
      if (saved.riskFailureRecorded !== true && saved.riskFailureRecorded !== false ||
          saved.riskSuccessRecorded !== true && saved.riskSuccessRecorded !== false ||
          saved.walletChangesCommitted !== true && saved.walletChangesCommitted !== false ||
          saved.reservationReleased !== true && saved.reservationReleased !== false) {
        throw new Error(`Persisted execution flags are invalid for ${cycleId}.`);
      }
      this.rememberExecution(context);
      this.executedOpportunityKeys.add(opportunityKey);
      if (trade) {
        this.trades.push(trade);
        const tradeSequence = /^paper-(\d+)$/.exec(trade.id);
        if (tradeSequence) this.nextTradeId = Math.max(this.nextTradeId, Number(tradeSequence[1]) + 1);
      }
    }
  }

  checkAdmission(opportunity: ArbitrageOpportunity, market: MappedMarket):
    { allowed: true } | { allowed: false; reason: string } {
    const admission = this.validateAdmission(opportunity, market, "book-pair", true);
    if (!admission.allowed) return admission;
    try {
      const { buyPlan, sellPlan } = this.planOpeningLegs(opportunity, admission.market, admission.validated, {});
      const walletError = this.validateOpeningWallet(opportunity, admission.market, buyPlan, sellPlan);
      if (walletError) return { allowed: false, reason: walletError };
      const capital = this.capitalManager?.checkReservation(this.reservationRequest(opportunity, admission.market), this.wallet);
      if (capital && !capital.allowed) return { allowed: false, reason: `Capital allocation rejected: ${capital.reason}` };
      return { allowed: true };
    } catch (error) {
      return { allowed: false, reason: this.errorMessage(error) };
    }
  }

  private validateAdmission(
    opportunity: ArbitrageOpportunity,
    market: MappedMarket,
    identity: "observation" | "book-pair",
    readOnly: boolean,
  ): { allowed: true; market: MappedMarket; validated: ValidatedOpportunity; opportunityKey: string } |
    { allowed: false; reason: string } {
    const blocked = this.getMutationBlockReason();
    if (blocked) return { allowed: false, reason: blocked };
    if (!isPaperWalletBaselineExchange(opportunity.buyExchange) || !isPaperWalletBaselineExchange(opportunity.sellExchange)) {
      return { allowed: false, reason: "Paper execution is unavailable for public-data-only venues." };
    }
    if (this.executionTracker && !this.executionTracker.isExecutionAdmissionOpen()) {
      return {
        allowed: false,
        reason: "Bot is stopped, stopping, or has unresolved paper execution; no new cycle is accepted.",
      };
    }

    let validated: ValidatedOpportunity;
    try {
      if (this.resolveMarket) market = this.resolveMarket(opportunity, market);
      validated = this.validateOpportunity(opportunity, market, this.paperFeeModel);
    } catch (error) {
      return { allowed: false, reason: this.errorMessage(error) };
    }
    const opportunityKey = this.createOpportunityKey(opportunity, identity);

    if (this.riskManager) {
      const riskCheck = readOnly ? this.riskManager.check(opportunity) : this.riskManager.evaluate(opportunity);
      if (!riskCheck.allowed) {
        return {
          allowed: false,
          reason: `Risk check failed: ${riskCheck.reasons.join(" ")}`,
        };
      }
    }

    if (this.executedOpportunityKeys.has(opportunityKey)) {
      return { allowed: false, reason: "Duplicate opportunity already executed." };
    }

    if (this.executionTracker && !this.executionTracker.canAcceptExecution()) {
      return {
        allowed: false,
        reason: "Bot is stopped, stopping, or has unresolved paper execution; no new cycle is accepted.",
      };
    }

    return { allowed: true, market, validated, opportunityKey };
  }

  private planOpeningLegs(opportunity: ArbitrageOpportunity, market: MappedMarket,
    validated: ValidatedOpportunity, outcomes: PaperExecutionOutcomes) {
    const expected = new Decimal(opportunity.quantity);
    return {
      buyPlan: this.planLegUpdate(
        { status: "pending", filledAmount: "0", filledQuoteAmount: "0", feeAmount: "0", feeQuoteValue: "0", feeAsset: null, reason: null },
        outcomes.buy,
        true,
        expected,
        validated.buyLevels,
        "buy",
        opportunity,
        market,
        validated.buyFee,
      ),
      sellPlan: this.planLegUpdate(
        { status: "pending", filledAmount: "0", filledQuoteAmount: "0", feeAmount: "0", feeQuoteValue: "0", feeAsset: null, reason: null },
        outcomes.sell,
        true,
        expected,
        validated.sellLevels,
        "sell",
        opportunity,
        market,
        validated.sellFee,
      ),
    };
  }

  private validateOpeningWallet(opportunity: ArbitrageOpportunity, market: MappedMarket,
    buyPlan: PlannedLegUpdate, sellPlan: PlannedLegUpdate): string | null {
    return this.validateWalletOperations(this.createWalletOperations("buy", buyPlan, market, opportunity)) ??
      this.validateWalletOperations(this.createWalletOperations("sell", sellPlan, market, opportunity));
  }

  private reservationRequest(opportunity: ArbitrageOpportunity, market: MappedMarket): CapitalReservation {
    const { result } = opportunity;
    return {
      buyExchange: opportunity.buyExchange,
      sellExchange: opportunity.sellExchange,
      amount: paperReservationAmount(result),
      quoteAsset: market.quoteAsset,
      quantityAsset: market.baseAsset,
      quantity: opportunity.quantity,
      buyQuoteRequired: paperCapitalCharge(result.buyCost, result.buyFeeAsset === market.quoteAsset ? result.buyFee : "0").toString(),
      sellBaseRequired: paperCapitalCharge(opportunity.quantity, result.sellFeeAsset === market.baseAsset ? result.sellFeeAmount : "0").toString(),
    };
  }

  execute(
    opportunity: ArbitrageOpportunity,
    market: MappedMarket,
    outcomes: PaperExecutionOutcomes = {},
    identity: "observation" | "book-pair" = "observation",
  ): PaperTradeExecutionResult {
    const admission = this.validateAdmission(opportunity, market, identity, false);
    if (!admission.allowed) return { success: false, reason: admission.reason };
    market = admission.market;
    const { validated, opportunityKey } = admission;
    const expected = new Decimal(opportunity.quantity);
    let buyPlan: PlannedLegUpdate;
    let sellPlan: PlannedLegUpdate;
    try {
      ({ buyPlan, sellPlan } = this.planOpeningLegs(opportunity, market, validated, outcomes));
    } catch (error) {
      return { success: false, reason: this.errorMessage(error) };
    }

    // Preserve the legacy all-or-nothing preflight for the default full-fill simulation.
    // Explicit outcomes model independent exchange legs, so one leg may still commit if
    // the other exchange wallet rejects its own atomic batch.
    if (!outcomes.buy && !outcomes.sell) {
      const walletError = this.validateOpeningWallet(opportunity, market, buyPlan, sellPlan);
      if (walletError) return { success: false, reason: walletError };
    }

    let reservationId: string | undefined;
    let reservationOwnership: CapitalReservationOwnership | undefined;
    if (this.capitalManager) {
      const capitalCheck = this.capitalManager.reserve(this.reservationRequest(opportunity, market), this.wallet);
      if (!capitalCheck.allowed) {
        return { success: false, reason: `Capital allocation rejected: ${capitalCheck.reason}` };
      }
      reservationId = capitalCheck.reservationId;
      reservationOwnership = {
        buyExchange: opportunity.buyExchange,
        sellExchange: opportunity.sellExchange,
      };
    }

    const cycleStartedAt = Date.now();
    let cycleId: string | null;
    try {
      cycleId = this.executionTracker
        ? this.executionTracker.beginCycle(
            market.symbol,
            opportunity.buyExchange,
            opportunity.sellExchange,
            opportunity.quantity,
            this.executionPersistence ? randomUUID() : undefined,
            cycleStartedAt,
          )
        : this.executionPersistence
          ? randomUUID()
          : `paper-cycle-${this.nextLocalCycleId++}`;
    } catch (error) {
      if (reservationId) {
        this.capitalManager?.rollbackReservationCreation(reservationId);
      }
      return { success: false, reason: this.errorMessage(error) };
    }
    if (!cycleId) {
      if (reservationId) this.capitalManager?.rollbackReservationCreation(reservationId);
      return { success: false, reason: "Bot is stopped or stopping; no new paper trade cycle is accepted." };
    }

    if (reservationId) {
      const association = this.capitalManager?.associateExecution(reservationId, cycleId);
      if (!association?.associated) {
        this.rollbackNewExecution(cycleId, reservationId);
        this.reportCleanupFailure(
          "Capital reservation association",
          new Error("Reservation could not be associated with the paper execution cycle."),
        );
        return { success: false, reason: "Capital reservation could not be associated with the execution cycle." };
      }
      reservationOwnership = {
        buyExchange: opportunity.buyExchange,
        sellExchange: opportunity.sellExchange,
        executionId: cycleId,
      };
    }

    const context: ExecutionContext = {
      feeModel: this.paperFeeModel,
      feeSnapshot: validated.feeSnapshot,
      cycleId,
      opportunityKey,
      symbol: market.symbol,
      baseAsset: market.baseAsset,
      quoteAsset: market.quoteAsset,
      buyExchange: opportunity.buyExchange,
      sellExchange: opportunity.sellExchange,
      expectedQuantity: expected.toString(),
      expectedBuyCost: opportunity.result.buyCost,
      expectedSellRevenue: opportunity.result.sellRevenue,
      buyBook: opportunity.orderBooks.buy,
      sellBook: opportunity.orderBooks.sell,
      initialOpportunity: opportunity,
      market,
      reservationId,
      reservationOwnership,
      buyLeg: this.initialLegState(),
      sellLeg: this.initialLegState(),
      status: "active",
      reason: null,
      riskFailureRecorded: false,
      riskSuccessRecorded: false,
      realizedPnlRecorded: "0",
      recoveryRealizedPnl: "0",
      accountedRecoveryIds: new Set(),
      accountedRiskEventKeys: new Set(),
      pendingAccountingEvents: [],
      accountingEventSequence: 0,
      recoveryPersistenceUncertainIds: new Set(),
      walletChangesCommitted: false,
      reservationReleased: false,
      resolution: null,
      recoveryTransactions: [],
      trade: null,
    };
    if (this.executionPersistence) {
      try {
        const reservation = reservationId
          ? this.capitalManager?.getReservations().find(({ id }) => id === reservationId) ?? null
          : null;
        this.executionPersistence.createExecution({
          cycleId,
          symbol: context.symbol,
          expectedQuantity: context.expectedQuantity,
          startedAt: cycleStartedAt,
          opportunityKey,
          contextJson: this.serializeExecutionContext(context),
          buyExchange: context.buyExchange,
          sellExchange: context.sellExchange,
          reservation,
        });
      } catch (error) {
        if (this.rollbackNewExecution(cycleId, reservationId)) {
          this.blockAfterPersistenceFailure(error);
        } else {
          this.rememberExecution(context);
          this.failClosedPersistence(context, error, "Uncertain durable execution creation");
        }
        return {
          success: false,
          reason: `Execution persistence failed before wallet changes: ${this.errorMessage(error)}`,
        };
      }
    }
    this.rememberExecution(context);

    if (!this.applyLegPlans(context, buyPlan, sellPlan)) return this.unresolvedPersistenceResult(context);
    this.updateTracker(context);

    if (this.persistenceFailure) {
      this.rememberExecutedOpportunity(opportunityKey);
      return this.unresolvedPersistenceResult(context);
    }

    const knownFillCommitted =
      new Decimal(context.buyLeg.filledAmount).gt(0) ||
      new Decimal(context.sellLeg.filledAmount).gt(0);
    if (knownFillCommitted || context.buyLeg.status === "unknown" || context.sellLeg.status === "unknown" ||
        context.buyLeg.status === "zero" || context.sellLeg.status === "zero") {
      this.rememberExecutedOpportunity(opportunityKey);
    }

    if (context.resolution === "zero-fill" || context.resolution === "recovered") {
      const released = this.releaseContextReservation(context);
      return {
        success: false,
        resolvedWithoutTrade: true,
        cycleId,
        reason: released
          ? context.reason ?? "Execution resolved without a paired trade."
          : "Execution resolved without a trade, but its capital reservation release failed and remains observable.",
        execution: this.cloneDiagnostic(this.toDiagnostic(context)),
      };
    }

    const completedTrade = this.createCompletedTrade(context);
    if (completedTrade) {
      if (!this.completeSuccessfulTrade(context, completedTrade)) {
        return this.unresolvedPersistenceResult(context);
      }
      if (this.isResolved(context)) {
        this.releaseContextReservation(context);
      }
      if (this.isResolved(context) || !this.executionPersistence) {
        return { success: true, trade: { ...completedTrade } };
      }
      return this.unresolvedPersistenceResult(context);
    }

    this.persistWithRiskAccounting(context, () => {
      this.recordRiskFailure(context);
      this.recordIncompleteRealizedPnl(context);
    }, () => this.persistExecutionProgress(context));
    if (this.isResolved(context)) this.releaseContextReservation(context);
    const diagnostic = this.toDiagnostic(context);
    return {
      success: false,
      unresolved: true,
      cycleId,
      reason: this.primaryExecutionFailure(context) ?? context.reason ?? "Paper execution is incomplete and remains unresolved.",
      execution: this.cloneDiagnostic(diagnostic),
    };
  }

  /**
   * Apply a later paper reconciliation using a fresh scanner snapshot. Filled amounts
   * supplied for partial legs are cumulative; only their increment is applied to wallets.
   */
  reconcileExecution(
    cycleId: string,
    opportunity: ArbitrageOpportunity,
    market: MappedMarket,
    outcomes: PaperExecutionOutcomes,
  ): PaperTradeExecutionResult {
    const blocked = this.getMutationBlockReason();
    if (blocked) return { success: false, reason: blocked };

    const context = this.executions.get(cycleId);
    if (!context) return { success: false, reason: "Paper execution cycle not found." };
    if (
      opportunity.symbol !== context.symbol ||
      opportunity.buyExchange !== context.buyExchange ||
      opportunity.sellExchange !== context.sellExchange ||
      opportunity.quantity !== context.expectedQuantity ||
      market.symbol !== context.symbol ||
      market.baseAsset !== context.baseAsset ||
      market.quoteAsset !== context.quoteAsset
    ) {
      return { success: false, reason: "Reconciliation market does not match the execution cycle." };
    }
    if (this.isResolved(context)) {
      if (context.trade) {
        this.releaseContextReservation(context);
        return { success: true, trade: { ...context.trade } };
      }
      if (context.resolution === "zero-fill" || context.resolution === "recovered") {
        return this.resolvedWithoutTradeResult(context);
      }
      this.releaseContextReservation(context);
      return { success: false, reason: "Execution is already resolved without a profitable trade." };
    }
    let validated: ValidatedOpportunity;
    let buyPlan: PlannedLegUpdate;
    let sellPlan: PlannedLegUpdate;
    try {
      validated = this.validateOpportunity(opportunity, market, context.feeModel, context.feeSnapshot);
      const expected = new Decimal(context.expectedQuantity);
      buyPlan = this.planLegUpdate(
        context.buyLeg,
        outcomes.buy,
        false,
        expected,
        validated.buyLevels,
        "buy",
        opportunity,
        market,
        validated.buyFee,
      );
      sellPlan = this.planLegUpdate(
        context.sellLeg,
        outcomes.sell,
        false,
        expected,
        validated.sellLevels,
        "sell",
        opportunity,
        market,
        validated.sellFee,
      );
      this.validateHeldCapital(context, buyPlan, sellPlan);
    } catch (error) {
      return { success: false, reason: this.errorMessage(error) };
    }

    if (!this.applyLegPlans(context, buyPlan, sellPlan)) return this.unresolvedPersistenceResult(context);
    this.updateTracker(context);
    if (this.persistenceFailure) return this.unresolvedPersistenceResult(context);

    if (context.trade) {
      if (this.isResolved(context)) {
        this.releaseContextReservation(context);
      }
      return { success: true, trade: { ...context.trade } };
    }

    if (
      new Decimal(context.buyLeg.filledAmount).gt(0) ||
      new Decimal(context.sellLeg.filledAmount).gt(0) ||
      context.buyLeg.status === "unknown" || context.sellLeg.status === "unknown" ||
      context.buyLeg.status === "zero" || context.sellLeg.status === "zero"
    ) {
      this.rememberExecutedOpportunity(context.opportunityKey);
    }

    if (context.resolution === "zero-fill" || context.resolution === "recovered") {
      return this.resolvedWithoutTradeResult(context);
    }

    const trade = this.createCompletedTrade(context);
    if (trade) {
      if (!this.completeSuccessfulTrade(context, trade)) {
        return this.unresolvedPersistenceResult(context);
      }
      if (context.status === "resolved") {
        this.releaseContextReservation(context);
      }
      if (context.status === "resolved" || !this.executionPersistence) {
        return { success: true, trade: { ...trade } };
      }
      return this.unresolvedPersistenceResult(context);
    }

    if (context.status === "resolved") {
      this.persistWithRiskAccounting(context, () => this.recordRiskFailure(context),
        () => this.persistExecutionProgress(context));
      if (context.status === "resolved") this.releaseContextReservation(context);
      if (context.status !== "resolved") return this.unresolvedPersistenceResult(context);
      return { success: false, reason: "Paired fills resolved without positive net paper P&L." };
    }

    this.persistWithRiskAccounting(context, () => {
      this.recordIncompleteRealizedPnl(context);
      this.recordRiskFailure(context);
    }, () => this.persistExecutionProgress(context));
    if (context.reason?.startsWith("Execution persistence failed")) {
      return this.unresolvedPersistenceResult(context);
    }
    return {
      success: false,
      unresolved: true,
      cycleId,
      reason: this.primaryExecutionFailure(context) ?? context.reason ?? "Paper execution remains unresolved after reconciliation.",
      execution: this.cloneDiagnostic(this.toDiagnostic(context)),
    };
  }

  recoverExecution(cycleId: string, request: PaperRecoveryRequest): PaperRecoveryResult {
    const blocked = this.getMutationBlockReason();
    if (blocked) return { success: false, reason: blocked };

    const context = this.executions.get(cycleId);
    if (!context) return { success: false, reason: "Paper execution cycle not found." };
    if (!request || typeof request.recoveryId !== "string" || !request.recoveryId.trim()) {
      return this.recoveryFailure(context, "Recovery ID is required.");
    }
    let quantity: Decimal;
    try {
      quantity = this.parsePositive(request.quantity, "recovery quantity");
    } catch (error) {
      return this.recoveryFailure(context, this.errorMessage(error));
    }
    const recoveryId = request.recoveryId.trim();
    if (context.recoveryPersistenceUncertainIds.has(recoveryId)) {
      return this.recoveryFailure(
        context,
        "Recovery commit outcome is uncertain; the same recovery ID will not execute another wallet batch.",
      );
    }
    const previous = context.recoveryTransactions.find((item) => item.recoveryId === recoveryId);
    if (previous) {
      if (!new Decimal(previous.quantity).eq(quantity) || previous.exchange !== request.exchange ||
          request.symbol !== context.symbol) {
        return this.recoveryFailure(context, "Recovery ID was already used for a different recovery request.");
      }
      if (this.isResolved(context)) {
        if (!previous.committed) return this.recoveryFailure(context, previous.reason ?? "Recovery did not commit.");
        this.releaseContextReservation(context);
        return {
          success: true,
          resolved: true,
          recovery: this.cloneRecovery(previous),
          execution: this.cloneDiagnostic(this.toDiagnostic(context)),
        };
      }
      if (!previous.committed && !this.executionPersistence) {
        return {
          success: false,
          unresolved: true,
          cycleId,
          reason: `Paper recovery was not committed: ${previous.reason ?? "wallet transaction failed"}`,
          recovery: this.cloneRecovery(previous),
          execution: this.cloneDiagnostic(this.toDiagnostic(context)),
        };
      }
      if (!this.reconcileRecordedRecovery(context, previous)) {
        return {
          success: false,
          unresolved: true,
          cycleId,
          reason: context.reason ?? "Execution tracker recovery reconciliation is pending.",
          recovery: this.cloneRecovery(previous),
          execution: this.cloneDiagnostic(this.toDiagnostic(context)),
        };
      }
      if (!previous.committed) {
        return {
          success: false,
          unresolved: true,
          cycleId,
          reason: `Paper recovery was not committed: ${previous.reason ?? "wallet transaction failed"}`,
          recovery: this.cloneRecovery(previous),
          execution: this.cloneDiagnostic(this.toDiagnostic(context)),
        };
      }
      if (this.isResolved(context)) this.releaseContextReservation(context);
      return {
        success: true,
        resolved: this.isResolved(context),
        recovery: this.cloneRecovery(previous),
        execution: this.cloneDiagnostic(this.toDiagnostic(context)),
      };
    }
    if (context.status === "resolved" || context.trade) {
      return this.recoveryFailure(context, "Resolved executions cannot accept another recovery action.");
    }
    if ([context.buyLeg.status, context.sellLeg.status].some((status) =>
      status === "pending" || status === "partial" || status === "unknown")) {
      return this.recoveryFailure(context, "Recovery requires terminal, authoritative outcomes for both original execution legs.");
    }

    const imbalance = unmatchedPaperBase(context.buyLeg, context.sellLeg, context.baseAsset, context.feeModel);
    if (imbalance.isZero()) return this.recoveryFailure(context, "No residual base exposure is available for recovery.");
    const side = imbalance.gt(0) ? "sell" : "buy";
    const exchange = side === "sell" ? context.buyExchange : context.sellExchange;
    if (request.exchange !== exchange || request.symbol !== context.symbol) {
      return this.recoveryFailure(context, "Recovery market does not match the exchange holding the residual exposure.");
    }
    const outstanding = context.recoveryTransactions.length > 0
      ? new Decimal(context.recoveryTransactions[context.recoveryTransactions.length - 1]!.residualBaseExposure)
      : imbalance.abs();
    if (outstanding.isZero()) return this.recoveryFailure(context, "Residual base exposure is already recovered.");

    let price: Decimal;
    let quoteAmount: Decimal;
    let fee: FeeCharge;
    try {
      this.validateBookSnapshot(request.book, Date.now(), side, DEFAULT_MAX_BOOK_AGE_MS, exchange, context.symbol);
      const levels = (side === "buy" ? request.book.asks : request.book.bids)
        .map((level) => ({ price: level.price, quantity: level.quantity }));
      const vwap = side === "buy"
        ? calculateBuyVwap(levels, quantity.toString())
        : calculateSellVwap(levels, quantity.toString());
      if (!vwap.fullyFilled) throw new Error(`Insufficient ${side} order-book depth for recovery quantity.`);
      price = new Decimal(vwap.averagePrice);
      quoteAmount = new Decimal(vwap.totalCost);
      const exchangeMarket = context.market.exchanges[exchange];
      if (!exchangeMarket) throw new Error(`Recovery market metadata is missing for ${exchange}.`);
      const rules = validateMarketOrderRules(
        exchangeMarket,
        quantity.toString(),
        quoteAmount.toString(),
        levels.map(({ price }) => price),
      );
      if (!rules.valid || !rules.complete) throw new Error("Recovery trading rules validation failed.");
      const fees = this.resolveFeePair(context.symbol, context.buyExchange, context.sellExchange, context.feeModel, context.feeSnapshot);
      fee = calculatePaperTakerFee({
        exchange,
        feeInfo: exchange === context.buyExchange ? fees.buyFee : fees.sellFee,
        side,
        quantity: quantity.toString(),
        notional: quoteAmount.toString(),
        averagePrice: price.toString(),
        baseAsset: context.baseAsset,
        quoteAsset: context.quoteAsset,
      });
      const reservation = this.getActiveReservation(context);
      if (reservation) {
        let total = paperCapitalCharge(quoteAmount.toString(), fee.quoteValue);
        for (const recovery of context.recoveryTransactions) {
          if (recovery.committed) total = total.plus(paperCapitalCharge(recovery.quoteAmount, recovery.feeQuoteValue));
        }
        if (total.gt(reservation.amount)) throw new Error("Paper recovery exceeds the held capital bound.");
      }
    } catch (error) {
      return this.recoveryFailure(context, this.errorMessage(error));
    }

    const baseFee = fee.asset.toUpperCase() === context.baseAsset.toUpperCase()
      ? new Decimal(fee.amount)
      : new Decimal(0);
    const exposureOffset = side === "sell" ? quantity.plus(baseFee) : quantity.minus(baseFee);
    if (exposureOffset.lte(0) || exposureOffset.gt(outstanding)) {
      return this.recoveryFailure(context, "Recovery quantity and base fee exceed the outstanding exposure.");
    }
    const residual = outstanding.minus(exposureOffset);
    const operations: WalletBatchOperation[] = side === "buy"
      ? [
          { exchange, asset: context.quoteAsset, type: "withdrawal", amount: quoteAmount.toString() },
          { exchange, asset: context.baseAsset, type: "deposit", amount: quantity.toString() },
        ]
      : [
          { exchange, asset: context.baseAsset, type: "withdrawal", amount: quantity.toString() },
          { exchange, asset: context.quoteAsset, type: "deposit", amount: quoteAmount.toString() },
        ];
    if (new Decimal(fee.amount).gt(0)) {
      operations.push({ exchange, asset: fee.asset, type: "withdrawal", amount: fee.amount });
    }

    const before = this.wallet.getExchangeBalances(exchange);
    const expectedAfter = { ...before };
    let balanceValidationError = this.validateWalletOperations(operations, context.reservationId);
    for (const operation of operations) {
      const asset = operation.asset.trim().toUpperCase();
      const current = new Decimal(expectedAfter[asset] ?? "0");
      const amount = new Decimal(operation.amount);
      if (operation.type === "withdrawal" && amount.gt(current)) {
        balanceValidationError ??= `Insufficient ${asset} balance on ${exchange}.`;
      }
      expectedAfter[asset] = (operation.type === "deposit" ? current.plus(amount) : current.minus(amount)).toString();
    }
    const timestamp = Date.now();
    const committedCandidate: PaperRecoveryRecord = Object.freeze({
      recoveryId,
      exchange,
      side,
      baseAsset: context.baseAsset,
      quoteAsset: context.quoteAsset,
      quantity: quantity.toString(),
      price: price.toString(),
      quoteAmount: quoteAmount.toString(),
      feeAsset: fee.asset,
      feeAmount: fee.amount,
      feeQuoteValue: fee.quoteValue,
      residualBaseExposure: residual.toString(),
      walletBalancesBefore: Object.freeze({ ...before }),
      walletBalancesAfter: Object.freeze(expectedAfter),
      committed: true,
      reason: null,
      timestamp,
    });
    const failedCandidate: PaperRecoveryRecord = Object.freeze({
      ...committedCandidate,
      residualBaseExposure: outstanding.toString(),
      walletBalancesAfter: Object.freeze({ ...before }),
      committed: false,
      reason: "Wallet transaction failed.",
    });
    try {
      if (!balanceValidationError) this.executionTracker?.validateRecovery(cycleId, committedCandidate);
      this.executionTracker?.validateRecovery(cycleId, failedCandidate);
    } catch (error) {
      return this.recoveryFailure(context, this.errorMessage(error));
    }

    let commitError = balanceValidationError;
    if (commitError === null) {
      try {
        if (this.executionPersistence) {
          this.wallet.executeBatchWithCommit(operations, (walletBatch) => {
            const transactionIds = this.persistRecoveryBatch(context, committedCandidate, walletBatch);
            if (!transactionIds) {
              throw new Error(context.reason ?? "Recovery persistence failed.");
            }
            return transactionIds;
          });
        } else {
          this.wallet.executeBatch(operations);
        }
        context.walletChangesCommitted = true;
      } catch (error) {
        if (context.recoveryPersistenceUncertainIds.has(recoveryId)) {
          return this.recoveryFailure(
            context,
            context.reason ?? `Recovery ${recoveryId} commit outcome is uncertain; no retry will run the wallet batch.`,
          );
        }
        commitError = this.errorMessage(error);
      }
    }

    let record: PaperRecoveryRecord;
    if (commitError === null) {
      record = committedCandidate;
    } else {
      const failedRecord: PaperRecoveryRecord = Object.freeze({
        ...failedCandidate,
        reason: commitError,
        walletBalancesAfter: Object.freeze(this.wallet.getExchangeBalances(exchange)),
      });
      if (this.executionPersistence &&
          !this.persistRecoveryBatch(context, failedRecord, null)) {
        return {
          success: false,
          unresolved: true,
          cycleId,
          reason: context.reason ?? "Failed recovery record could not be persisted; reconciliation is blocked.",
          execution: this.cloneDiagnostic(this.toDiagnostic(context)),
        };
      }
      record = failedRecord;
    }

    context.recoveryTransactions.push(record);
    if (!this.reconcileRecordedRecovery(context, record)) {
      return {
        success: false,
        unresolved: true,
        cycleId,
        reason: context.reason ?? "Execution tracker recovery reconciliation is pending.",
        recovery: this.cloneRecovery(record),
        execution: this.cloneDiagnostic(this.toDiagnostic(context)),
      };
    }
    if (!record.committed) {
      this.reportCleanupFailure(
        "Paper residual recovery wallet batch",
        new Error(commitError ?? "Wallet transaction failed."),
      );
      return {
        success: false,
        unresolved: true,
        cycleId,
        reason: `Paper recovery was not committed: ${commitError}`,
        recovery: this.cloneRecovery(record),
        execution: this.cloneDiagnostic(this.toDiagnostic(context)),
      };
    }
    if (this.isResolved(context)) this.releaseContextReservation(context);
    return {
      success: true,
      resolved: this.isResolved(context),
      recovery: this.cloneRecovery(record),
      execution: this.cloneDiagnostic(this.toDiagnostic(context)),
    };
  }

  private persistRecoveryBatch(
    context: ExecutionContext,
    record: PaperRecoveryRecord,
    walletBatch: WalletBatchPlan | null,
  ): readonly string[] | null {
    if (!this.executionPersistence) return [];
    context.recoveryPersistenceUncertainIds.add(record.recoveryId);
    const prospectiveContext: ExecutionContext = {
      ...context,
      recoveryTransactions: [...context.recoveryTransactions, record],
      walletChangesCommitted: context.walletChangesCommitted || record.committed,
      status: "unresolved",
      resolution: null,
      reason: record.committed
        ? "Recovery is durably recorded; tracker reconciliation is pending."
        : `Paper recovery was not committed: ${record.reason ?? "wallet transaction failed"}`,
    };
    const update: PersistRecoveryBatch = {
      cycleId: context.cycleId,
      record,
      walletBatch,
      contextJson: this.serializeExecutionContext(prospectiveContext),
      flags: this.persistenceFlags(prospectiveContext),
    };
    try {
      const transactionIds = this.executionPersistence.persistRecoveryBatch(update);
      context.recoveryPersistenceUncertainIds.delete(record.recoveryId);
      return transactionIds;
    } catch (error) {
      this.failClosedPersistence(context, error, "Paper recovery persistence");
      return null;
    }
  }

  private reconcileRecordedRecovery(
    context: ExecutionContext,
    record: PaperRecoveryRecord,
  ): boolean {
    if (this.executionTracker) {
      try {
        const cycle = this.executionTracker.recordRecovery(context.cycleId, record);
        context.status = cycle.status;
        context.resolution = cycle.resolution;
        context.reason = cycle.reason;
      } catch (error) {
        context.status = "unresolved";
        context.resolution = null;
        context.reason = `Execution tracker recovery reconciliation failed: ${this.errorMessage(error)}`;
        if (this.executionPersistence) {
          try {
            this.executionTracker.markUnresolved(context.cycleId, context.reason);
          } catch (trackerError) {
            this.reportCleanupFailure("Execution cycle recovery fail-closed state", trackerError);
          }
        }
        this.reportCleanupFailure("Execution tracker recovery reconciliation", error);
        return false;
      }
    } else {
      context.status = record.committed && new Decimal(record.residualBaseExposure).isZero()
        ? "resolved"
        : "unresolved";
      context.resolution = context.status === "resolved" ? "recovered" : null;
      context.reason = context.status === "resolved"
        ? "Residual base exposure was offset by a recorded paper recovery transaction."
        : record.committed
          ? `Paper recovery committed; ${record.residualBaseExposure} base exposure remains.`
          : `Paper recovery was not committed: ${record.reason ?? "wallet transaction failed"}`;
    }

    return this.persistWithRiskAccounting(context, () => {
      if (record.committed) this.accountCommittedRecovery(context, record);
    }, () => this.persistRecoveryResolution(context, record));
  }

  private persistRecoveryResolution(
    context: ExecutionContext,
    record: PaperRecoveryRecord,
  ): boolean {
    if (!this.executionPersistence) return true;
    const accountingEvents = [...context.pendingAccountingEvents];
    const update: PersistRecoveryResolution = {
      cycleId: context.cycleId,
      recoveryId: record.recoveryId,
      status: context.status === "resolved" ? "resolved" : "unresolved",
      resolution: context.resolution === "recovered" ? "recovered" : null,
      reason: context.reason,
      contextJson: this.serializeExecutionContext(
        context,
        {},
        accountingEvents.map(({ idempotencyKey }) => idempotencyKey),
      ),
      flags: this.persistenceFlags(context),
      riskState: this.persistedRiskState(),
      accountingEvents,
    };
    try {
      this.executionPersistence.persistRecoveryResolution(update);
      this.markAccountingEventsPersisted(accountingEvents);
      return true;
    } catch (error) {
      this.failClosedPersistence(context, error, "Recovery resolution persistence");
      return false;
    }
  }

  private failClosedPersistence(
    context: ExecutionContext,
    error: unknown,
    operation: string,
  ): void {
    context.status = "unresolved";
    context.resolution = null;
    context.reason = `Execution persistence failed: ${this.errorMessage(error)}`;
    this.reportCleanupFailure(operation, error);
    this.blockAfterPersistenceFailure(error, context);
  }

  private blockAfterPersistenceFailure(error: unknown, context?: ExecutionContext): void {
    this.persistenceFailure ??= `Execution persistence failed: ${this.errorMessage(error)}`;
    this.executionPersistence?.blockWritesAfterFailure(error);
    if (!this.executionTracker) return;
    try {
      if (context) this.executionTracker.markUnresolved(context.cycleId, this.persistenceFailure);
    } catch (trackerError) {
      this.reportCleanupFailure("Execution cycle persistence failure state", trackerError);
    }
    const state = this.executionTracker.getStatus().state;
    if (state !== "ERROR" && state !== "STOPPED") {
      try {
        this.executionTracker.setError(this.persistenceFailure);
      } catch (trackerError) {
        this.reportCleanupFailure("Execution tracker persistence failure state", trackerError);
      }
    }
  }

  private resolveFeePair(symbol: string, buy: ExchangeId, sell: ExchangeId, model?: PaperFeeModel,
    snapshot?: ExecutionFeeSnapshot): Pick<ValidatedOpportunity, "buyFee" | "sellFee" | "feeSnapshot"> {
    if (model !== CONFIGURED_SPOT_FEE_MODEL) {
      return { buyFee: getTakerFeeInfo(buy, model), sellFee: getTakerFeeInfo(sell, model) };
    }
    const saved = snapshot && restoreExecutionFees(snapshot, symbol, buy, sell);
    const buyFee = saved?.buy ?? this.spotFees?.(buy, symbol);
    const sellFee = saved?.sell ?? this.spotFees?.(sell, symbol);
    if (!buyFee || !sellFee) throw new Error(`Spot fee configuration is missing for ${symbol} on ${!buyFee ? buy : sell}.`);
    return { buyFee, sellFee, feeSnapshot: snapshot ?? { buy: buyFee.record, sell: sellFee.record } };
  }

  private validateOpportunity(
    opportunity: ArbitrageOpportunity,
    market: MappedMarket,
    feeModel: PaperFeeModel | undefined,
    feeSnapshot?: ExecutionFeeSnapshot,
  ): ValidatedOpportunity {
    if (opportunity.executionReady !== false) {
      throw new Error("Live execution is not supported.");
    }
    if (!opportunity.tradingRulesComplete) {
      throw new Error("Trading rules are incomplete.");
    }
    if (
      opportunity.symbol !== market.symbol || !market.symbol ||
      !market.baseAsset || !market.quoteAsset
    ) {
      throw new Error("Market mismatch.");
    }
    if (
      !market.exchanges[opportunity.buyExchange] ||
      !market.exchanges[opportunity.sellExchange] ||
      opportunity.buyExchange === opportunity.sellExchange
    ) {
      throw new Error("Invalid exchange configuration.");
    }
    const buyMarket = market.exchanges[opportunity.buyExchange];
    const sellMarket = market.exchanges[opportunity.sellExchange];
    if (
      !buyMarket || !sellMarket ||
      buyMarket.exchange !== opportunity.buyExchange ||
      sellMarket.exchange !== opportunity.sellExchange ||
      buyMarket.symbol !== market.symbol || sellMarket.symbol !== market.symbol ||
      buyMarket.baseAsset !== market.baseAsset || sellMarket.baseAsset !== market.baseAsset ||
      buyMarket.quoteAsset !== market.quoteAsset || sellMarket.quoteAsset !== market.quoteAsset
    ) {
      throw new Error("Exchange market metadata mismatch.");
    }

    const quantity = this.parsePositive(opportunity.quantity, "quantity");
    const now = Date.now();
    if (!opportunity.orderBooks) throw new Error("Execution order-book snapshot is missing.");
    const maxAge = opportunity.orderBooks.maxAgeMs;
    if (!Number.isFinite(maxAge) || maxAge <= 0 || maxAge > DEFAULT_MAX_BOOK_AGE_MS) {
      throw new Error("Invalid paper execution order-book age limit.");
    }
    this.validateBookSnapshot(opportunity.orderBooks?.buy, now, "buy", maxAge, opportunity.buyExchange, opportunity.symbol);
    this.validateBookSnapshot(opportunity.orderBooks?.sell, now, "sell", maxAge, opportunity.sellExchange, opportunity.symbol);

    const buyLevels = opportunity.orderBooks.buy.asks.map((level) => ({ ...level }));
    const sellLevels = opportunity.orderBooks.sell.bids.map((level) => ({ ...level }));
    const fees = this.resolveFeePair(market.symbol, opportunity.buyExchange, opportunity.sellExchange, feeModel, feeSnapshot);
    const { buyFee: buyFeeInfo, sellFee: sellFeeInfo } = fees;
    const recomputed = calculateDepthProfit({ quantity: quantity.toString(), buyAsks: buyLevels, sellBids: sellLevels,
      buyFeeRate: paperTakerRate(buyFeeInfo, "buy"), sellFeeRate: paperTakerRate(sellFeeInfo, "sell"), buyFeeInfo, sellFeeInfo,
      buyExchange: opportunity.buyExchange, sellExchange: opportunity.sellExchange,
      baseAsset: market.baseAsset, quoteAsset: market.quoteAsset });
    if (!recomputed) throw new Error("Insufficient order-book depth for the requested paper execution quantity.");
    const result = opportunity.result;
    const numericFields = [
      "quantity", "buyAveragePrice", "sellAveragePrice", "buyCost", "sellRevenue",
      "buyFee", "sellFee", "totalFees", "grossProfit", "netProfit", "netRoi",
      "buyFeeAmount", "sellFeeAmount",
    ] as const;
    for (const field of numericFields) {
      if (!this.parseNonNegative(result[field], `opportunity ${field}`).eq(recomputed[field])) {
        throw new Error("Opportunity calculations are inconsistent with the order-book snapshot.");
      }
    }
    if (
      result.buyFeeAsset !== recomputed.buyFeeAsset ||
      result.sellFeeAsset !== recomputed.sellFeeAsset ||
      result.profitable !== recomputed.profitable ||
      result.fullyFilled !== true || recomputed.fullyFilled !== true ||
      result.profitable !== new Decimal(result.netProfit).gt(0)
    ) {
      throw new Error("Opportunity calculations are inconsistent with the fee model or order-book snapshot.");
    }
    if (!recomputed.profitable) throw new Error("Trade is not profitable after estimated fees.");

    const buyRules = validateMarketOrderRules(
      buyMarket,
      quantity.toString(),
      recomputed.buyCost,
      buyLevels.map(({ price }) => price),
    );
    const sellRules = validateMarketOrderRules(
      sellMarket,
      quantity.toString(),
      recomputed.sellRevenue,
      sellLevels.map(({ price }) => price),
    );
    if (!buyRules.valid || !buyRules.complete || !sellRules.valid || !sellRules.complete) {
      throw new Error("Trading rules validation failed.");
    }

    return { buyLevels, sellLevels, buyMarket, sellMarket, ...fees };
  }

  private validateBookSnapshot(
    snapshot: ExecutionBookSnapshot | undefined,
    now: number,
    side: "buy" | "sell",
    maxAgeMs: number,
    expectedExchange: ExchangeId,
    expectedSymbol: string,
  ): void {
    if (!snapshot || !snapshot.valid || !snapshot.connected) {
      throw new Error(`Invalid or disconnected ${side} order-book snapshot.`);
    }
    if (snapshot.exchange !== expectedExchange || snapshot.symbol !== expectedSymbol) {
      throw new Error(`Mismatched ${side} order-book snapshot market identity.`);
    }
    if (!Number.isFinite(snapshot.observedAt) || snapshot.observedAt <= 0) {
      throw new Error(`Invalid ${side} order-book timestamp.`);
    }
    const age = now - snapshot.observedAt;
    if (age < 0 || age > maxAgeMs) {
      throw new Error(`Stale ${side} order-book snapshot.`);
    }
    const levels = side === "buy" ? snapshot.asks : snapshot.bids;
    if (!Array.isArray(levels) || levels.length === 0) {
      throw new Error(`Missing ${side} order-book depth.`);
    }
    let previousPrice: Decimal | undefined;
    for (const level of levels) {
      const price = this.parsePositive(level.price, `${side} order-book price`);
      const amount = this.parsePositive(level.quantity, `${side} order-book quantity`);
      if (previousPrice) {
        const outOfOrder = side === "buy" ? price.lt(previousPrice) : price.gt(previousPrice);
        if (outOfOrder) throw new Error(`Invalid ${side} order-book price ordering.`);
      }
      previousPrice = price;
      void amount;
    }
  }

  private planLegUpdate(
    current: InternalLegState,
    outcome: PaperLegOutcome | undefined,
    initial: boolean,
    expected: Decimal,
    levels: Array<{ price: string; quantity: string }>,
    side: "buy" | "sell",
    opportunity: ArbitrageOpportunity,
    market: MappedMarket,
    feeInfo: ExchangeFee,
  ): PlannedLegUpdate {
    const currentAmount = new Decimal(current.filledAmount);
    if (!outcome && !initial) {
      return {
        status: current.status,
        filledAmount: currentAmount,
        deltaAmount: new Decimal(0),
        deltaQuote: new Decimal(0),
        deltaFee: null,
        averagePrice: "0",
      };
    }
    let status: LegStatus;
    let target = currentAmount;
    const effectiveOutcome: PaperLegOutcome = outcome ?? { status: "filled" };

    switch (effectiveOutcome.status) {
      case "filled":
        status = "filled";
        target = expected;
        break;
      case "partial":
        status = "partial";
        target = this.parsePositive(effectiveOutcome.filledQuantity, "partial filled quantity");
        if (target.gte(expected)) throw new Error("Partial fill must be less than the expected quantity.");
        break;
      case "zero":
        status = "zero";
        target = new Decimal(0);
        if (!currentAmount.isZero()) throw new Error("A zero-fill update cannot discard previously recorded fills.");
        break;
      case "failed":
        status = "failed";
        target = "filledQuantity" in effectiveOutcome && effectiveOutcome.filledQuantity !== undefined
          ? this.parseNonNegative(effectiveOutcome.filledQuantity, "failed leg cumulative fill")
          : currentAmount;
        if (target.gte(expected)) throw new Error("A failed leg cannot report the complete expected quantity.");
        break;
      case "unknown":
        status = "unknown";
        target = currentAmount;
        break;
      case "pending":
        status = "pending";
        target = "filledQuantity" in effectiveOutcome && effectiveOutcome.filledQuantity !== undefined
          ? this.parseNonNegative(effectiveOutcome.filledQuantity, "pending leg cumulative fill")
          : currentAmount;
        break;
      default:
        throw new Error("Invalid paper leg outcome.");
    }

    if (target.lt(currentAmount) || target.gt(expected)) {
      throw new Error("Cumulative filled quantity cannot decrease or exceed expected quantity.");
    }
    if ((current.status === "filled" || current.status === "failed" || current.status === "zero") &&
        status !== current.status) {
      throw new Error(`Terminal ${current.status} execution leg cannot change outcome.`);
    }
    if (current.status === "filled" && !target.eq(currentAmount)) {
      throw new Error("A filled execution leg cannot receive additional fills.");
    }
    if (current.status !== "pending" && status === "pending") {
      throw new Error(`Execution leg cannot regress from ${current.status} to pending.`);
    }
    const deltaAmount = target.minus(currentAmount);
    let deltaQuote = new Decimal(0);
    let deltaFee: FeeCharge | null = null;
    let averagePrice = "0";
    if (deltaAmount.gt(0)) {
      const vwap = side === "buy"
        ? calculateBuyVwap(levels, deltaAmount.toString())
        : calculateSellVwap(levels, deltaAmount.toString());
      if (!vwap.fullyFilled) throw new Error(`Insufficient ${side} order-book depth for the reported fill.`);
      deltaQuote = new Decimal(vwap.totalCost);
      averagePrice = vwap.averagePrice;
      deltaFee = calculatePaperTakerFee({
        exchange: side === "buy" ? opportunity.buyExchange : opportunity.sellExchange,
        feeInfo,
        side,
        previousFill: { quantity: current.filledAmount, notional: current.filledQuoteAmount,
          feeAsset: current.feeAsset, feeAmount: current.feeAmount },
        quantity: deltaAmount.toString(),
        notional: deltaQuote.toString(),
        averagePrice,
        baseAsset: market.baseAsset,
        quoteAsset: market.quoteAsset,
      });
    }
    return { status, filledAmount: target, deltaAmount, deltaQuote, deltaFee, averagePrice };
  }

  private applyLegPlan(
    context: ExecutionContext,
    side: "buy" | "sell",
    plan: PlannedLegUpdate,
  ): void {
    const current = side === "buy" ? context.buyLeg : context.sellLeg;
    const operations = this.createWalletOperations(
      side,
      plan,
      context.market,
      context.initialOpportunity,
    );
    const next: InternalLegState = {
      status: plan.status,
      filledAmount: plan.filledAmount.toString(),
      filledQuoteAmount: new Decimal(current.filledQuoteAmount).plus(plan.deltaQuote).toString(),
      feeAsset: plan.deltaFee?.asset ?? current.feeAsset,
      feeAmount: new Decimal(current.feeAmount).plus(plan.deltaFee?.amount ?? "0").toString(),
      feeQuoteValue: new Decimal(current.feeQuoteValue).plus(plan.deltaFee?.quoteValue ?? "0").toString(),
      reason: plan.status === "unknown"
        ? "Execution result is unknown; reconciliation is required."
        : plan.status === "partial"
          ? "Execution has a partial fill; reconciliation is required."
          : plan.status === "zero"
            ? "Execution returned zero fills; reconciliation is required."
            : plan.status === "failed"
              ? "Execution leg failed; reconciliation is required."
              : null,
    };
    try {
      if (operations.length > 0) {
        const balanceError = this.validateWalletOperations(operations, context.reservationId);
        if (balanceError) throw new Error(balanceError);
        if (this.executionPersistence) {
          this.wallet.executeBatchWithCommit(operations, (walletBatch) =>
            this.persistLegUpdate(context, side, next, walletBatch));
        } else {
          this.wallet.executeBatch(operations);
        }
        context.walletChangesCommitted = true;
      } else if (this.executionPersistence) {
        this.persistLegUpdate(context, side, next, null);
      }
      if (side === "buy") context.buyLeg = next;
      else context.sellLeg = next;
    } catch (error) {
      if (this.persistenceFailure) return;
      const failed: InternalLegState = {
        ...current,
        status: "failed",
        reason: this.errorMessage(error),
      };
      if (side === "buy") context.buyLeg = failed;
      else context.sellLeg = failed;
      this.reportCleanupFailure(`${side} paper wallet leg`, error);
    }
  }

  private applyLegPlans(context: ExecutionContext, buy: PlannedLegUpdate, sell: PlannedLegUpdate): boolean {
    this.applyLegPlan(context, "buy", buy);
    if (this.persistenceFailure) return false;
    this.applyLegPlan(context, "sell", sell);
    return this.persistenceFailure === null;
  }

  private getActiveReservation(context: ExecutionContext): CapitalReservationRecord | undefined {
    if (!this.capitalManager) return undefined;
    const reservation = this.capitalManager.getReservations().find(({ id }) => id === context.reservationId);
    if (!reservation || reservation.status !== "ACTIVE" || reservation.executionId !== context.cycleId) {
      throw new Error("Paper execution requires its active capital reservation.");
    }
    return reservation;
  }

  private validateHeldCapital(context: ExecutionContext, buy: PlannedLegUpdate, sell: PlannedLegUpdate): void {
    const reservation = this.getActiveReservation(context);
    if (!reservation) return;
    const { result } = context.initialOpportunity;
    for (const [leg, plan, feeAsset] of [
      [context.buyLeg, buy, result.buyFeeAsset], [context.sellLeg, sell, result.sellFeeAsset],
    ] as const) {
      if (plan.deltaFee && plan.deltaFee.asset !== feeAsset) {
        throw new Error("Paper reconciliation cannot change the reserved fee asset.");
      }
      const nextCharge = paperCapitalCharge(leg.filledQuoteAmount, leg.feeQuoteValue)
        .plus(paperCapitalCharge(plan.deltaQuote.toString(), plan.deltaFee?.quoteValue ?? "0"));
      if (nextCharge.gt(reservation.amount)) {
        throw new Error("Reconciled paper fill exceeds the held capital bound.");
      }
    }
    const buyQuote = paperCapitalCharge(context.buyLeg.filledQuoteAmount, buy.deltaQuote.toString())
      .plus(result.buyFeeAsset === context.quoteAsset
        ? paperCapitalCharge(context.buyLeg.feeAmount, buy.deltaFee?.amount ?? "0") : "0");
    const sellBase = paperCapitalCharge(sell.filledAmount.toString(), result.sellFeeAsset === context.baseAsset
      ? paperCapitalCharge(context.sellLeg.feeAmount, sell.deltaFee?.amount ?? "0").toString() : "0");
    if (buyQuote.gt(reservation.buyQuoteRequired ?? reservation.amount) ||
        sellBase.gt(reservation.sellBaseRequired ?? reservation.quantity)) {
      throw new Error("Reconciled paper fill exceeds its reserved wallet inventory.");
    }
  }

  private persistLegUpdate(
    context: ExecutionContext,
    side: "buy" | "sell",
    next: InternalLegState,
    walletBatch: WalletBatchPlan | null,
  ): readonly string[] | undefined {
    if (!this.executionPersistence) return;
    const prospectiveContext = {
      ...context,
      ...(side === "buy" ? { buyLeg: next } : { sellLeg: next }),
      walletChangesCommitted: context.walletChangesCommitted || walletBatch !== null,
    };
    const update: PersistExecutionLeg = {
      cycleId: context.cycleId,
      opportunityKey: context.opportunityKey,
      idempotencyKey: `leg:${context.cycleId}:${side}:${next.filledAmount}`,
      leg: this.persistedLeg(context, side, next),
      contextJson: this.serializeExecutionContext(prospectiveContext),
      walletBatch,
      flags: this.persistenceFlags(prospectiveContext),
    };
    try {
      return this.executionPersistence.persistLegUpdate(update);
    } catch (error) {
      this.failClosedPersistence(context, error, "Paper leg persistence");
      throw error;
    }
  }

  private persistedLeg(
    context: ExecutionContext,
    side: "buy" | "sell",
    state: InternalLegState,
  ): PersistedExecutionLeg {
    return {
      side,
      exchange: side === "buy" ? context.buyExchange : context.sellExchange,
      status: state.status,
      filledAmount: state.filledAmount,
      residualExposure: this.residualExposure(
        state,
        new Decimal(context.expectedQuantity),
      ).toString(),
      filledQuoteAmount: state.filledQuoteAmount,
      feeAsset: state.feeAsset,
      feeAmount: state.feeAmount,
      feeQuoteValue: state.feeQuoteValue,
      reason: state.reason,
    };
  }

  private persistenceFlags(context: ExecutionContext): ExecutionPersistenceFlags {
    return {
      riskFailureRecorded: context.riskFailureRecorded,
      realizedPnlRecorded: context.realizedPnlRecorded,
      recoveryRealizedPnl: context.recoveryRealizedPnl,
      walletChangesCommitted: context.walletChangesCommitted,
      reservationReleased: context.reservationReleased,
    };
  }

  private serializeExecutionContext(
    context: ExecutionContext,
    patch: Partial<ExecutionContext> = {},
    additionalAccountedRiskEventKeys: readonly string[] = [],
  ): string {
    const snapshot = { ...context, ...patch };
    return JSON.stringify({
      ...snapshot,
      accountedRecoveryIds: [...snapshot.accountedRecoveryIds],
      accountedRiskEventKeys: [
        ...snapshot.accountedRiskEventKeys,
        ...additionalAccountedRiskEventKeys,
      ],
      pendingAccountingEvents: [],
      recoveryPersistenceUncertainIds: [],
    });
  }

  private rollbackNewExecution(cycleId: string, reservationId?: string): boolean {
    if (reservationId) {
      const reservation = this.capitalManager?.getReservations().find(({ id }) => id === reservationId);
      try {
        this.capitalManager?.rollbackReservationCreation(reservationId, reservation?.executionId ?? undefined);
      } catch (error) {
        this.reportCleanupFailure("Capital reservation rollback", error);
        if (this.executionPersistence) return false;
      }
    }
    try {
      this.executionTracker?.rollbackCycleCreation(cycleId);
    } catch (error) {
      this.reportCleanupFailure("Execution cycle rollback", error);
    }
    return true;
  }

  private createWalletOperations(
    side: "buy" | "sell",
    plan: PlannedLegUpdate,
    market: MappedMarket,
    opportunity: ArbitrageOpportunity,
  ): WalletBatchOperation[] {
    if (plan.deltaAmount.isZero()) return [];
    const exchange = side === "buy" ? opportunity.buyExchange : opportunity.sellExchange;
    const operations: WalletBatchOperation[] = side === "buy"
      ? [
          { exchange, asset: market.quoteAsset, type: "withdrawal", amount: plan.deltaQuote.toString() },
          { exchange, asset: market.baseAsset, type: "deposit", amount: plan.deltaAmount.toString() },
        ]
      : [
          { exchange, asset: market.baseAsset, type: "withdrawal", amount: plan.deltaAmount.toString() },
          { exchange, asset: market.quoteAsset, type: "deposit", amount: plan.deltaQuote.toString() },
        ];
    if (plan.deltaFee && new Decimal(plan.deltaFee.amount).gt(0)) {
      operations.push({
        exchange,
        asset: plan.deltaFee.asset,
        type: "withdrawal",
        amount: plan.deltaFee.amount,
      });
    }
    return operations;
  }

  private validateWalletOperations(operations: readonly WalletBatchOperation[], reservationId?: string): string | null {
    const changes = new Map<string, { exchange: ExchangeId; asset: string; delta: Decimal }>();
    for (const operation of operations) {
      const key = `${operation.exchange}:${operation.asset.toUpperCase()}`;
      const current = changes.get(key) ?? {
        exchange: operation.exchange,
        asset: operation.asset.toUpperCase(),
        delta: new Decimal(0),
      };
      const amount = new Decimal(operation.amount);
      current.delta = operation.type === "deposit"
        ? current.delta.plus(amount)
        : current.delta.minus(amount);
      changes.set(key, current);
    }
    for (const item of changes.values()) {
      const balance = new Decimal(this.wallet.getBalance(item.exchange, item.asset));
      const heldElsewhere = this.capitalManager?.getReservedWalletBalance(item.exchange, item.asset, reservationId) ?? 0;
      if (item.delta.lt(0) && paperCapitalCharge(heldElsewhere.toString(), item.delta.negated().toString()).gt(balance)) {
        return `Insufficient ${item.asset} balance on ${item.exchange}.`;
      }
    }
    return null;
  }

  private updateTracker(context: ExecutionContext): void {
    const zeroFill = context.buyLeg.status === "zero" && context.sellLeg.status === "zero" &&
      new Decimal(context.buyLeg.filledAmount).isZero() &&
      new Decimal(context.sellLeg.filledAmount).isZero() &&
      !context.walletChangesCommitted;
    let trackerCycle: PairedExecutionCycle | undefined;
    if (this.executionTracker) {
      try {
        trackerCycle = this.executionTracker.reconcile(
          context.cycleId,
          zeroFill
            ? { status: "zero", filledAmount: "0", residualExposure: "0" }
            : this.toTrackerLeg(context.buyLeg, context),
          zeroFill
            ? { status: "zero", filledAmount: "0", residualExposure: "0" }
            : this.toTrackerLeg(context.sellLeg, context),
        );
        if (zeroFill) trackerCycle = this.executionTracker.resolveZeroFillCycle(context.cycleId, false);
      } catch (error) {
        context.status = "unresolved";
        context.reason = `Execution tracker reconciliation failed: ${this.errorMessage(error)}`;
        if (this.executionPersistence) {
          try {
            this.executionTracker.markUnresolved(context.cycleId, context.reason);
          } catch (trackerError) {
            this.reportCleanupFailure("Execution cycle fail-closed reconciliation", trackerError);
          }
        }
        this.reportCleanupFailure("Execution tracker reconciliation", error);
        this.persistExecutionProgress(context);
        return;
      }
      context.status = trackerCycle.status;
      context.resolution = trackerCycle.resolution;
      context.reason = trackerCycle.resolution === "zero-fill" || trackerCycle.resolution === "recovered"
        ? trackerCycle.reason
        : context.buyLeg.reason ?? context.sellLeg.reason ?? trackerCycle.reason;
      if (trackerCycle.resolution !== "paired-fill") {
        this.persistExecutionProgress(context);
      }
      return;
    }

    if (zeroFill) {
      context.status = "resolved";
      context.resolution = "zero-fill";
      context.reason = "Resolved without trade: both legs confirmed zero fills and wallet balances were unchanged.";
      this.persistExecutionProgress(context);
      return;
    }

    const expected = new Decimal(context.expectedQuantity);
    const complete = context.buyLeg.status === "filled" &&
      context.sellLeg.status === "filled" &&
      new Decimal(context.buyLeg.filledAmount).eq(expected) &&
      new Decimal(context.sellLeg.filledAmount).eq(expected) &&
      this.residualExposure(context.buyLeg, expected).isZero() &&
      this.residualExposure(context.sellLeg, expected).isZero();
    if (complete) {
      context.status = "resolved";
      context.resolution = "paired-fill";
      context.reason = null;
    } else if (context.buyLeg.status === "pending" && context.sellLeg.status === "pending") {
      context.status = "active";
      context.reason = "Paired paper execution is awaiting further reconciliation.";
    } else {
      context.status = "unresolved";
      context.reason = "Paired paper execution is incomplete, failed, unknown, or retains residual exposure.";
    }
    if (context.resolution !== "paired-fill") {
      this.persistExecutionProgress(context);
    }
  }

  private persistedRiskState(): PersistedRiskDailyState | undefined {
    if (!this.riskManager) return undefined;
    const status = this.riskManager.getStatus();
    return {
      date: status.date,
      dailyNetProfit: status.dailyNetProfit,
      dailyTradeCount: status.dailyTradeCount,
      consecutiveFailedTrades: status.consecutiveFailedTrades,
      cooldownUntil: status.cooldownUntil,
      updatedAt: Date.now(),
    };
  }

  private markAccountingEventsPersisted(events: readonly PersistedRiskAccountingEvent[]): void {
    for (const context of this.executions.values()) {
      for (const event of events) {
        if (event.executionId !== context.cycleId) continue;
        context.accountedRiskEventKeys.add(event.idempotencyKey);
      }
      context.pendingAccountingEvents = context.pendingAccountingEvents.filter(
        (event) => !events.some(({ idempotencyKey }) => idempotencyKey === event.idempotencyKey),
      );
    }
  }

  private persistExecutionProgress(
    context: ExecutionContext,
    paperTrade?: PaperTrade,
  ): boolean {
    if (!this.executionPersistence) return true;
    const accountingEvents = [...context.pendingAccountingEvents];
    try {
      this.executionPersistence.persistExecutionProgress({
        cycleId: context.cycleId,
        status: context.status,
        resolution: context.resolution,
        reason: context.reason,
        legs: [
          this.persistedLeg(context, "buy", context.buyLeg),
          this.persistedLeg(context, "sell", context.sellLeg),
        ],
        contextJson: this.serializeExecutionContext(
          context,
          paperTrade ? { trade: paperTrade } : {},
          accountingEvents.map(({ idempotencyKey }) => idempotencyKey),
        ),
        expectedQuantity: context.expectedQuantity,
        flags: this.persistenceFlags(context),
        ...(paperTrade ? { paperTrade } : {}),
        riskState: this.persistedRiskState(),
        accountingEvents,
      });
      this.markAccountingEventsPersisted(accountingEvents);
      return true;
    } catch (error) {
      this.failClosedPersistence(context, error, "Execution progress persistence");
      return false;
    }
  }

  private toTrackerLeg(leg: InternalLegState, context: ExecutionContext) {
    return {
      status: leg.status,
      filledAmount: leg.filledAmount,
      residualExposure: this.residualExposure(leg, new Decimal(context.expectedQuantity)).toString(),
      baseFeeAmount: paperFilledBaseFee(leg, context.baseAsset, context.feeModel),
    };
  }

  private residualBaseExposureForLeg(context: ExecutionContext, side: "buy" | "sell"): string {
    if (context.resolution === "zero-fill") return "0";
    const expected = new Decimal(context.expectedQuantity);
    if (context.buyLeg.status === "unknown" || context.sellLeg.status === "unknown") {
      const leg = side === "buy" ? context.buyLeg : context.sellLeg;
      return leg.status === "unknown" ? expected.toString() : "0";
    }
    const imbalance = unmatchedPaperBase(context.buyLeg, context.sellLeg, context.baseAsset, context.feeModel);
    if (imbalance.isZero()) return "0";
    const outstanding = context.recoveryTransactions.length > 0
      ? new Decimal(context.recoveryTransactions[context.recoveryTransactions.length - 1]!.residualBaseExposure)
      : imbalance.abs();
    if (imbalance.gt(0)) return side === "buy" ? outstanding.toString() : "0";
    return side === "sell" ? outstanding.toString() : "0";
  }

  private residualExposure(leg: InternalLegState, expected: Decimal): Decimal {
    if (leg.status === "unknown") return expected;
    return Decimal.max(new Decimal(0), expected.minus(leg.filledAmount));
  }

  private isResolved(context: ExecutionContext): boolean {
    return context.status === "resolved";
  }

  private primaryExecutionFailure(context: ExecutionContext): string | null {
    return context.buyLeg.reason ?? context.sellLeg.reason;
  }

  private createCompletedTrade(context: ExecutionContext): PaperTrade | null {
    const expected = new Decimal(context.expectedQuantity);
    if (
      context.buyLeg.status !== "filled" || context.sellLeg.status !== "filled" ||
      !new Decimal(context.buyLeg.filledAmount).eq(expected) ||
      !new Decimal(context.sellLeg.filledAmount).eq(expected) ||
      !this.residualExposure(context.buyLeg, expected).isZero() ||
      !this.residualExposure(context.sellLeg, expected).isZero()
    ) return null;

    const buyCost = new Decimal(context.buyLeg.filledQuoteAmount);
    const sellRevenue = new Decimal(context.sellLeg.filledQuoteAmount);
    const buyFee = new Decimal(context.buyLeg.feeQuoteValue);
    const sellFee = new Decimal(context.sellLeg.feeQuoteValue);
    const totalFees = buyFee.plus(sellFee);
    const netProfit = sellRevenue.minus(buyCost).minus(totalFees);
    if (!netProfit.gt(0)) return null;

    return Object.freeze({
      id: `paper-${this.nextTradeId}`,
      symbol: context.symbol,
      baseAsset: context.baseAsset,
      quoteAsset: context.quoteAsset,
      buyExchange: context.buyExchange,
      sellExchange: context.sellExchange,
      quantity: expected.toString(),
      buyPrice: buyCost.div(expected).toString(),
      sellPrice: sellRevenue.div(expected).toString(),
      buyCost: buyCost.toString(),
      sellRevenue: sellRevenue.toString(),
      buyFee: buyFee.toString(),
      sellFee: sellFee.toString(),
      buyFeeAsset: context.buyLeg.feeAsset ?? context.quoteAsset,
      buyFeeAmount: context.buyLeg.feeAmount,
      sellFeeAsset: context.sellLeg.feeAsset ?? context.quoteAsset,
      sellFeeAmount: context.sellLeg.feeAmount,
      totalFees: totalFees.toString(),
      netProfit: netProfit.toString(),
      // No account-specific fee asset or rate verification is available here.
      feeVerification: "estimated",
      executedAt: Date.now(),
      executionReady: false,
    });
  }

  private recordTrade(context: ExecutionContext, trade: PaperTrade): void {
    if (!context.trade) context.trade = trade;
    if (!this.trades.some((item) => item.id === trade.id)) {
      this.trades.push(trade);
      this.nextTradeId++;
    }
    this.rememberExecutedOpportunity(context.opportunityKey);
  }

  private completeSuccessfulTrade(
    context: ExecutionContext,
    trade: PaperTrade,
  ): boolean {
    if (this.executionPersistence) {
      if (!this.persistWithRiskAccounting(context, () => this.recordRiskSuccess(context, trade.netProfit),
        () => this.persistExecutionProgress(context, trade))) return false;
      this.recordTrade(context, trade);
      return true;
    }
    this.recordTrade(context, trade);
    this.recordRiskSuccess(context, trade.netProfit);
    return true;
  }

  private persistWithRiskAccounting(context: ExecutionContext, account: () => void, persist: () => boolean): boolean {
    const rollback = this.executionPersistence ? this.riskManager?.createAccountingRollback() : undefined;
    if (!rollback) {
      account();
      return persist();
    }
    const before = {
      riskFailureRecorded: context.riskFailureRecorded,
      riskSuccessRecorded: context.riskSuccessRecorded,
      realizedPnlRecorded: context.realizedPnlRecorded,
      recoveryRealizedPnl: context.recoveryRealizedPnl,
      accountedRecoveryIds: new Set(context.accountedRecoveryIds),
      pendingAccountingEvents: [...context.pendingAccountingEvents],
      accountingEventSequence: context.accountingEventSequence,
    };
    account();
    if (persist()) return true;
    rollback();
    Object.assign(context, before);
    return false;
  }

  private recordRiskSuccess(context: ExecutionContext, netProfit: string): void {
    if (!this.riskManager || context.riskSuccessRecorded) return;
    try {
      const remainingPnl = new Decimal(netProfit).minus(context.realizedPnlRecorded);
      this.riskManager.recordExecution(true, remainingPnl.toString());
      context.realizedPnlRecorded = new Decimal(netProfit).toString();
      context.riskSuccessRecorded = true;
      this.enqueueRiskAccountingEvent(context, "trade_success", remainingPnl.toString(), null);
    } catch (error) {
      this.reportCleanupFailure("Risk success bookkeeping", error);
    }
    context.riskFailureRecorded = false;
  }

  private recordIncompleteRealizedPnl(
    context: ExecutionContext,
    recoveryId: string | null = null,
  ): void {
    if (!this.riskManager) return;
    const buyQuantity = new Decimal(context.buyLeg.filledAmount);
    const sellQuantity = new Decimal(context.sellLeg.filledAmount);
    const matchedQuantity = Decimal.min(buyQuantity, sellQuantity);
    let cumulativeRealized = new Decimal(0);
    if (buyQuantity.gt(0) && sellQuantity.gt(0) && matchedQuantity.gt(0)) {
      const matchedBuyCost = new Decimal(context.buyLeg.filledQuoteAmount)
        .mul(matchedQuantity).div(buyQuantity);
      const matchedSellRevenue = new Decimal(context.sellLeg.filledQuoteAmount)
        .mul(matchedQuantity).div(sellQuantity);
      cumulativeRealized = matchedSellRevenue
        .minus(matchedBuyCost)
        .minus(context.buyLeg.feeQuoteValue)
        .minus(context.sellLeg.feeQuoteValue);
    } else {
      cumulativeRealized = new Decimal(context.buyLeg.feeQuoteValue)
        .plus(context.sellLeg.feeQuoteValue)
        .negated();
    }
    cumulativeRealized = cumulativeRealized.plus(context.recoveryRealizedPnl);
    const delta = cumulativeRealized.minus(context.realizedPnlRecorded);
    if (delta.isZero()) return;
    try {
      this.riskManager.recordRealizedPnl(delta.toString());
      context.realizedPnlRecorded = cumulativeRealized.toString();
      this.enqueueRiskAccountingEvent(context, "realized_pnl", delta.toString(), recoveryId);
    } catch (error) {
      this.reportCleanupFailure("Risk realized P&L bookkeeping", error);
    }
  }

  private recordRiskFailure(context: ExecutionContext): void {
    if (!this.riskManager || context.riskFailureRecorded) return;
    try {
      this.riskManager.recordExecution(false);
      context.riskFailureRecorded = true;
      this.enqueueRiskAccountingEvent(context, "execution_failure", null, null);
    } catch (error) {
      this.reportCleanupFailure("Risk failure bookkeeping", error);
    }
  }

  private enqueueRiskAccountingEvent(
    context: ExecutionContext,
    eventType: PersistedRiskAccountingEvent["eventType"],
    amount: string | null,
    recoveryId: string | null,
  ): void {
    if (!this.executionPersistence) return;
    const sequence = context.accountingEventSequence++;
    context.pendingAccountingEvents.push({
      idempotencyKey: `risk:${context.cycleId}:${sequence}`,
      executionId: context.cycleId,
      recoveryId,
      eventType,
      amount,
      timestamp: Date.now(),
    });
  }

  private releaseContextReservation(context: ExecutionContext): boolean {
    if (context.reservationReleased) return true;
    if (!context.reservationId || !this.capitalManager) return true;
    try {
      const result = this.capitalManager.release(
        context.reservationId,
        context.reservationOwnership,
      );
      if (result.status === "rejected" || result.status === "unknown") {
        throw new Error(
          `Reservation ${result.status}: ${"reason" in result ? result.reason : result.reservationId}`,
        );
      }
      context.reservationReleased = true;
      return true;
    } catch (error) {
      this.reportCleanupFailure("Capital reservation release", error);
      return false;
    }
  }

  private resolvedWithoutTradeResult(context: ExecutionContext): PaperTradeExecutionResult {
    const released = this.releaseContextReservation(context);
    return {
      success: false,
      resolvedWithoutTrade: true,
      cycleId: context.cycleId,
      reason: released
        ? context.reason ?? "Execution is already resolved without a trade."
        : "Execution is safely resolved without a trade, but its capital reservation release failed.",
      execution: this.cloneDiagnostic(this.toDiagnostic(context)),
    };
  }

  private recoveryFailure(context: ExecutionContext, reason: string): PaperRecoveryResult {
    return {
      success: false,
      unresolved: true,
      cycleId: context.cycleId,
      reason,
      execution: this.cloneDiagnostic(this.toDiagnostic(context)),
    };
  }

  private unresolvedPersistenceResult(context: ExecutionContext): PaperTradeExecutionResult {
    return {
      success: false,
      unresolved: true,
      cycleId: context.cycleId,
      reason: context.reason ?? "Execution persistence failed; capital remains reserved.",
      execution: this.cloneDiagnostic(this.toDiagnostic(context)),
    };
  }

  private recoveryRealizedPnl(context: ExecutionContext, recovery: PaperRecoveryRecord): Decimal {
    const buyQuantity = new Decimal(context.buyLeg.filledAmount);
    const sellQuantity = new Decimal(context.sellLeg.filledAmount);
    const baseFee = recovery.feeAsset.toUpperCase() === context.baseAsset.toUpperCase()
      ? new Decimal(recovery.feeAmount)
      : new Decimal(0);
    const exposureOffset = recovery.side === "sell"
      ? new Decimal(recovery.quantity).plus(baseFee)
      : new Decimal(recovery.quantity).minus(baseFee);
    const explicitFee = baseFee.isZero() ? new Decimal(recovery.feeQuoteValue) : new Decimal(0);
    if (recovery.side === "sell" && buyQuantity.gt(0)) {
      const originalBuyBasis = new Decimal(context.buyLeg.filledQuoteAmount).div(buyQuantity).mul(exposureOffset);
      return new Decimal(recovery.quoteAmount).minus(originalBuyBasis).minus(explicitFee);
    }
    if (recovery.side === "buy" && sellQuantity.gt(0)) {
      const originalSellRevenue = new Decimal(context.sellLeg.filledQuoteAmount).div(sellQuantity).mul(exposureOffset);
      return originalSellRevenue.minus(recovery.quoteAmount).minus(explicitFee);
    }
    return new Decimal(0).minus(explicitFee);
  }

  private accountCommittedRecovery(context: ExecutionContext, recovery: PaperRecoveryRecord): void {
    if (!context.accountedRecoveryIds.has(recovery.recoveryId)) {
      context.recoveryRealizedPnl = new Decimal(context.recoveryRealizedPnl)
        .plus(this.recoveryRealizedPnl(context, recovery))
        .toString();
      context.accountedRecoveryIds.add(recovery.recoveryId);
    }
    this.recordIncompleteRealizedPnl(context, recovery.recoveryId);
  }

  private initialLegState(): InternalLegState {
    return {
      status: "pending",
      filledAmount: "0",
      filledQuoteAmount: "0",
      feeAsset: null,
      feeAmount: "0",
      feeQuoteValue: "0",
      reason: null,
    };
  }

  private toDiagnostic(context: ExecutionContext): PaperExecutionDiagnostic {
    return { ...this.describeExecution(context), recoveryTransactions: context.recoveryTransactions.map((item) => this.cloneRecovery(item)) };
  }

  private describeExecution(context: ExecutionContext): Omit<PaperExecutionDiagnostic, "recoveryTransactions"> {
    const createLeg = (leg: InternalLegState, exchange: ExchangeId, expectedQuote: string): PaperExecutionLegDiagnostic => ({
      exchange,
      status: leg.status,
      filledAmount: leg.filledAmount,
      residualBaseExposure: this.residualBaseExposureForLeg(context, exchange === context.buyExchange ? "buy" : "sell"),
      residualQuoteExposure: context.resolution === "zero-fill" || context.resolution === "recovered"
        ? "0"
        : new Decimal(expectedQuote).minus(leg.filledQuoteAmount).toString(),
      filledQuoteAmount: leg.filledQuoteAmount,
      feeAsset: leg.feeAsset,
      feeAmount: leg.feeAmount,
      feeQuoteValue: leg.feeQuoteValue,
      reason: context.resolution === "zero-fill" && leg.status === "zero"
        ? "Confirmed zero fill; no wallet changes were committed."
        : leg.reason,
    });
    return {
      cycleId: context.cycleId,
      symbol: context.symbol,
      buyExchange: context.buyExchange,
      sellExchange: context.sellExchange,
      expectedQuantity: context.expectedQuantity,
      status: context.status,
      reason: context.reason,
      resolution: context.resolution,
      buyLeg: createLeg(context.buyLeg, context.buyExchange, context.expectedBuyCost),
      sellLeg: createLeg(context.sellLeg, context.sellExchange, context.expectedSellRevenue),
    };
  }

  private cloneDiagnostic(diagnostic: PaperExecutionDiagnostic): PaperExecutionDiagnostic {
    return {
      ...diagnostic,
      buyLeg: { ...diagnostic.buyLeg },
      sellLeg: { ...diagnostic.sellLeg },
      recoveryTransactions: diagnostic.recoveryTransactions.map((item) => this.cloneRecovery(item)),
    };
  }

  private cloneRecovery(recovery: PaperRecoveryRecord): PaperRecoveryRecord {
    return {
      ...recovery,
      walletBalancesBefore: { ...recovery.walletBalancesBefore },
      walletBalancesAfter: { ...recovery.walletBalancesAfter },
    };
  }

  private createOpportunityKey(opportunity: ArbitrageOpportunity, identity: "observation" | "book-pair"): string {
    return JSON.stringify([
      identity === "book-pair"
        ? [opportunity.orderBooks.buy.observedAt, opportunity.orderBooks.sell.observedAt]
        : opportunity.detectedAt,
      opportunity.symbol,
      opportunity.buyExchange,
      opportunity.sellExchange,
      opportunity.quantity,
      opportunity.result.buyCost,
      opportunity.result.sellRevenue,
      opportunity.result.buyAveragePrice,
      opportunity.result.sellAveragePrice,
    ]);
  }

  private rememberExecutedOpportunity(key: string): void {
    this.executedOpportunityKeys.add(key);
    // Persistent sessions retain the same fingerprints during operation and hydration.
    if (!this.executionPersistence && this.executedOpportunityKeys.size > this.maxRememberedOpportunities) {
      const oldestKey = this.executedOpportunityKeys.values().next().value;
      if (oldestKey !== undefined) this.executedOpportunityKeys.delete(oldestKey);
    }
  }

  private parsePositive(value: string, name: string): Decimal {
    const decimal = this.parseNonNegative(value, name);
    if (decimal.isZero()) throw new Error(`${name} must be greater than zero.`);
    return decimal;
  }

  private parseNonNegative(value: string, name: string): Decimal {
    if (typeof value !== "string" || value.trim() === "") throw new Error(`Invalid ${name}.`);
    let decimal: Decimal;
    try {
      decimal = new Decimal(value);
    } catch {
      throw new Error(`Invalid ${name}.`);
    }
    if (!decimal.isFinite() || decimal.isNegative()) throw new Error(`Invalid ${name}.`);
    return decimal;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "Unknown paper execution error.";
  }

  private reportCleanupFailure(operation: string, error: unknown): void {
    console.error(`[PaperTradeExecutor] ${operation} failed:`, error);
  }
}

interface ValidatedOpportunity {
  readonly buyFee: ExchangeFee;
  readonly sellFee: ExchangeFee;
  readonly feeSnapshot?: ExecutionFeeSnapshot;
  readonly buyLevels: Array<{ price: string; quantity: string }>;
  readonly sellLevels: Array<{ price: string; quantity: string }>;
  readonly buyMarket: NonNullable<MappedMarket["exchanges"][ExchangeId]>;
  readonly sellMarket: NonNullable<MappedMarket["exchanges"][ExchangeId]>;
}
