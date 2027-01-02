import { Decimal } from "decimal.js";
import { terminalInstrumentId, type FuturesDataDiagnostic, type PositionConnectivity, type TerminalAccountProjection, type TerminalOpportunity, type TerminalPaperControl,
  type TerminalPosition } from "@arbix/shared-types";
import { FuturesRiskAndLeverageManager, type FuturesRiskPolicy } from "../risk/futures-risk-and-leverage-manager.js";
import { OrderBook } from "../orderbook/order-book.js";
import { researchStrategies, strategyDefinition } from "../research/strategies.js";
import { credibleStructuralReward } from "../research/structure-entry.js";
import { legalEntryLimit, stressedEntryPrice } from "../market/entry-price.js";
import type { ResearchWorkspace } from "../research/research-workspace.js";
import type { FuturesPaperLedger } from "./futures-paper-ledger.js";
import type { PaperAdmissionEvidence } from "../portfolio/paper-admission-journal.js";
import type { PaperDrainReason } from "../sessions/paper-session.js";
import { futuresTakerFee, usableFuturesFee, type FuturesFeeResolver } from "../config/futures-fees.js";
import { FuturesPublicError, futuresDiagnostic } from "../market/futures-public-data.js";
import { binancePublicCooldown } from "../market/binance-public-cooldown.js";
import { closePnl, futuresFill, liquidationPrice, paperAmount, positionCollateral, sideSign,
  type FundingReceipt, type FuturesMarket, type FuturesMarketTerms, type FuturesPlan, type FuturesPosition, type FuturesTerms } from "./futures-paper-model.js";
import { partialProfitReason, profitSlice, profitStop, profitStress, structuralExitReason } from "../portfolio/paper-profit-management.js";

export const futuresMarketAge = 5_000;

function futuresForwardLoss(position: Pick<FuturesPosition, "side" | "quantity" | "entry" | "stop" | "exitReserve" | "terms" |
  "nextFundingAt" | "expiresAt" | "forwardRisk">, market: FuturesMarket): Decimal | null {
  const model = position.forwardRisk;
  if (!model) return null;
  const quantity = paperAmount(position.quantity);
  const mark = paperAmount(market.mark);
  const long = position.side === "LONG";
  const sign = sideSign(position.side);
  const fill = futuresFill(long ? market.bids : market.asks, long ? "sell" : "buy", quantity, position.terms.step);
  if (!fill?.quantity.eq(quantity)) return null;
  const stress = paperAmount(model.stressBps);
  const rate = paperAmount(model.fundingRate);
  if (stress.lte(0) || stress.gt(500) || rate.lt(0) || rate.gt("0.1")) return null;
  const reference = long ? Decimal.min(position.stop, fill.price) : Decimal.max(position.stop, fill.price);
  const stressedExit = reference.mul(new Decimal(1).minus(stress.mul(sign).div(10_000)));
  const markedExitFee = futuresTakerFee(mark.mul(quantity), position.terms.fee);
  const stressedExitFee = Decimal.max(position.exitReserve, futuresTakerFee(stressedExit.mul(quantity), position.terms.fee));
  const remainingEvents = Math.max(1, Math.floor((position.expiresAt - position.nextFundingAt) / position.terms.fundingIntervalMs) + 1);
  const futureFunding = Decimal.max(rate, paperAmount(market.indicativeFundingRate).mul(sign))
    .mul(Decimal.max(position.entry, mark, stressedExit)).mul(quantity).mul(remainingEvents);
  // Equity already includes paid fees/funding and the marked close fee. Reserve only additional downside.
  return Decimal.max(0, mark.minus(stressedExit).mul(sign).mul(quantity).plus(stressedExitFee).minus(markedExitFee).plus(futureFunding));
}
const observationRecoveryMs = 15_000;
const observationResamples = 2;
export interface PaperPeerRisk {
  gross: string | null;
  loss: string | null;
  equity: string | null;
  realized: string;
  blocked: boolean;
}

export interface FuturesData {
  market(symbol: string, signal: AbortSignal): Promise<{ market: FuturesMarket; terms: FuturesMarketTerms }>;
  protect?(symbol: string, signal: AbortSignal): Promise<{ market: FuturesMarket; rules: Pick<FuturesMarketTerms,
    "observedAt" | "minNotional" | "step" | "minQuantity" | "maxQuantity" | "tick"> }>;
  funding(symbol: string, since: number, signal: AbortSignal): Promise<readonly FundingReceipt[]>;
}

interface Options {
  automation: boolean;
  plans: readonly FuturesPlan[];
  fee: FuturesFeeResolver;
  data: FuturesData;
  observation?: { symbol: string; read: (symbol: string, signal: AbortSignal) =>
    Promise<{ market: FuturesMarket; rules: Pick<FuturesMarketTerms, "observedAt"> }> };
  guardedResearch?: { symbol?: string; symbols?: (now: number) => readonly string[]; maxFundingRate: string; signal: (symbol: string, now: number) =>
    import("@arbix/shared-types").ResearchSignal | undefined };
  trailingStop?: (position: TerminalPosition, now: number) => string | null;
  positionStructure?: ResearchWorkspace["positionStructure"];
  policy: FuturesRiskPolicy;
  leverageReview?: (symbol: string, strategy: string, side: FuturesPosition["side"]) =>
    (import("../risk/futures-risk-and-leverage-manager.js").GuardedFuturesLeverageReview & { highApprovalId?: string }) | undefined;
  capacity: () => boolean;
  portfolio: () => PaperPeerRisk & { drawdown: string | null; remaining?: string | null; entryIssue?: string | null; exitForLoss?: boolean };
  now?: () => number;
  intervalMs?: number | null;
  onSample?: (now: number) => void;
  researchDecision?: ResearchWorkspace["paperDecision"];
  operatorGuard?: (input: Parameters<import("../portfolio/paper-operator-settings.js").PaperOperatorSettings["entryGate"]>[0]) => string | null;
  entryGuard?: (exposure: string, loss: string, now: number) => string | null;
  sessionEntry?: (now: number) => string | null;
  decisionSession?: () => number | null;
  decisionSessionId?: () => string | null;
  researchEvidence?: ResearchWorkspace["entryEvidence"];
  experimentalRR?: import("../research/structure-entry.js").ExperimentalRR;
  validateGuardedEntry?: ResearchWorkspace["validateGuardedEntry"];
  invalidateGuardedEntry?: ResearchWorkspace["invalidateGuardedEntry"];
  admissionEvidence?: (item: PaperAdmissionEvidence) => void;
  continuousEligible?: (symbol: string, now: number) => boolean;
  persistentMarketRecovery?: boolean;
  onMarketUnavailable?: (reason: string) => boolean;
  sessionFault?: (reason: string) => void;
  onEntry?: () => void;
}

export class FuturesPaperRuntime {
  private readonly manager;
  private readonly now;
  private readonly plans = new Map<string, FuturesPlan>();
  private readonly quotes = new Map<string, { market: FuturesMarket; marks: Decimal[]; book?: OrderBook }>();
  private readonly reasons = new Map<string, string>();
  private mode: TerminalPaperControl["mode"] = "stopped";
  private issue: string | null = null;
  private controller?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<void>;
  private ending?: Promise<void>;
  private writeFailed = false;
  private cursor = 0;
  private draining?: PaperDrainReason;
  private managing = false;
  private diagnostic?: FuturesDataDiagnostic;
  private lastFreshAt: number | null = null;
  private recoveringUntil = 0;
  private failures = 0;
  private nextRetryAt: number | null = null;
  private protectionUnavailable = new Map<string, { retries: number; nextAt: number }>();
  private candidateRetry = new Map<string, { retries: number; nextAt: number }>();
  private marketRetryAt = 0;
  private lastProtection = new Map<string, number>();
  private samplingSymbol?: string;
  private observationSuspended = false;

  constructor(readonly ledger: FuturesPaperLedger, private readonly options: Options) {
    this.manager = new FuturesRiskAndLeverageManager(options.policy, !!options.guardedResearch);
    this.now = options.now ?? Date.now;
    if (options.observation && (options.automation || options.plans.length || ledger.openCount)) {
      throw new Error("Futures observation requires automation off, no entry plans and a flat ledger.");
    }
    if (options.guardedResearch && (!options.automation || options.observation || options.plans.length)) {
      throw new Error("Guarded Futures research requires its isolated automation profile and exclusive scope.");
    }
    for (const plan of options.plans) {
      if (this.plans.has(plan.symbol)) throw new Error("Use one Futures plan per contract.");
      this.plans.set(plan.symbol, plan);
    }
    if (ledger.account().control === "armed" || ledger.openCount) this.issue = "Explicit Futures reconciliation is required.";
  }

  get status(): TerminalPaperControl {
    const control = this.ledger.account().control;
    const openPositions = this.ledger.openCount;
    const stopped = this.mode === "stopped" && !this.ending && !this.writeFailed;
    return { mode: this.mode, readOnly: false, automation: this.options.automation, issue: this.issue,
      ...(this.options.observation && { observationSymbol: this.options.observation.symbol }),
      ...((this.options.observation || this.options.continuousEligible) && { marketDataRecovering: this.observationRecovering(this.now()) }),
      ...(this.diagnostic && { marketDataIssue: this.diagnostic }),
      ...(openPositions && { protectionConnectivity: this.protectionConnectivity(this.now()) }),
      latched: control === "latched" || this.mode === "stopped" && control === "armed" || this.writeFailed,
      canStart: stopped && control === "stopped" && !openPositions &&
        (this.plans.size > 0 || !!this.options.observation || this.guardedSymbols(this.now()).length > 0),
      canRecover: stopped && openPositions > 0, canReset: stopped && control !== "stopped" && !openPositions, openPositions };
  }

  resumeMonitoring(): void { this.start("monitor"); }

  start(purpose: boolean | "monitor" = false) {
    const recover = purpose !== false;
    if (!(recover ? this.status.canRecover : this.status.canStart)) throw new Error("Futures Start is blocked by lifecycle or recovery state.");
    this.ledger.saveControl(recover ? "latched" : "armed");
    this.controller = new AbortController();
    this.quotes.clear();
    this.reasons.clear();
    this.cursor = 0;
    this.draining = undefined;
    this.managing = false;
    this.issue = null;
    this.diagnostic = undefined;
    this.lastFreshAt = null;
    this.recoveringUntil = 0;
    this.failures = 0;
    this.nextRetryAt = null;
    this.protectionUnavailable.clear();
    this.candidateRetry.clear();
    this.lastProtection.clear();
    this.observationSuspended = false;
    this.mode = purpose === "monitor" ? "monitoring" : recover ? "recovering" : "running";
    this.schedule();
  }

  private schedule() {
    if (this.mode === "stopped" || this.observationSuspended || this.options.intervalMs === null) return;
    const delay = this.options.intervalMs ?? 2_000;
    let retryAt = this.now();
    if (this.protectingOpenPositions() && this.protectionUnavailable.size) {
      retryAt = Math.min(...[...this.ledger.openPositions()].map(({ symbol }) => this.protectionUnavailable.get(symbol)?.nextAt ?? retryAt));
    }
    if (this.options.persistentMarketRecovery) retryAt = Math.max(retryAt, this.marketRetryAt, binancePublicCooldown(fetch, "usdm")?.until ?? 0);
    this.nextRetryAt = retryAt > this.now() ? retryAt : null;
    this.timer = setTimeout(() => {
      void this.refresh().finally(() => this.schedule());
    }, Math.max(this.failures === 2 ? delay * 2 : delay, retryAt - this.now()));
  }

  private dataFailure(symbol: string, error: unknown, fallback: FuturesDataDiagnostic["endpoint"]): void {
    this.quotes.delete(symbol);
    const now = this.now();
    if (error instanceof FuturesPublicError) {
      const endpoint = error.endpoint === "ticker/24hr" || error.endpoint === "ticker/bookTicker" ? fallback : error.endpoint;
      this.diagnostic = futuresDiagnostic(error, endpoint, symbol, now);
      this.issue = error.message;
      if (this.options.persistentMarketRecovery && (error.status === 418 || error.status === 429)) {
        this.marketRetryAt = Math.max(this.marketRetryAt, now + (error.status === 418 ? 900_000 : 300_000),
          binancePublicCooldown(fetch, "usdm")?.until ?? 0);
      }
      if (endpoint !== "fundingRate" && this.protectingOpenPositions()) {
        const tries = Math.min((this.protectionUnavailable.get(symbol)?.retries ?? 0) + 1, Number.MAX_SAFE_INTEGER);
        const maximum = Math.min(30_000, 2_000 * 2 ** Math.min(tries - 1, 4));
        const cooldown = error.status === 418 ? 900_000 : error.status === 429 ? 300_000 : 0;
        this.protectionUnavailable.set(symbol, { retries: tries, nextAt: now + Math.max(cooldown, Math.round(maximum * (0.5 + Math.random() * 0.5))) });
        this.reasons.set(symbol, this.issue);
        return;
      }
      if ((this.options.observation || this.options.continuousEligible) && error.recoverable &&
          (this.options.observation || endpoint !== "fundingRate")) {
        if (++this.failures === 1) this.recoveringUntil = Math.min(now + observationRecoveryMs,
          (this.lastFreshAt ?? now) + futuresMarketAge + observationRecoveryMs);
        if (this.failures <= observationResamples && this.observationRecovering(now)) return;
      }
    } else this.issue = "Reviewed Futures terms or public market data are unavailable.";
    if (this.options.persistentMarketRecovery && symbol !== "Futures") {
      const retries = Math.min((this.candidateRetry.get(symbol)?.retries ?? 0) + 1, 5);
      this.candidateRetry.delete(symbol);
      this.candidateRetry.set(symbol, { retries, nextAt: now + Math.min(30_000, 2_000 * 2 ** (retries - 1)) });
      if (this.candidateRetry.size > 24) this.candidateRetry.delete(this.candidateRetry.keys().next().value!);
      this.reasons.set(symbol, this.issue);
      return;
    }
    this.recoveringUntil = 0;
    if (this.options.observation) this.observationSuspended = true;
    this.reasons.set(symbol, this.issue);
    if (!this.options.persistentMarketRecovery && !this.options.onMarketUnavailable?.(this.issue)) this.options.sessionFault?.(this.issue);
  }

  refresh(): Promise<void> {
    if (!this.controller || this.controller.signal.aborted || this.mode === "stopped" || this.observationSuspended) return Promise.resolve();
    const signal = this.controller.signal;
    return this.pending ??= this.sample(signal).finally(() => { this.pending = undefined; });
  }

  private async sample(signal: AbortSignal): Promise<void> {
    const nowAtSelection = this.now();
    if (this.options.persistentMarketRecovery && (nowAtSelection < this.marketRetryAt || binancePublicCooldown(fetch, "usdm"))) return;
    const open = [...this.ledger.openPositions()];
    if (this.mode !== "running" && !open.length) return;
    const watched = new Set(open.map(({ symbol }) => symbol));
    for (const symbol of this.protectionUnavailable.keys()) if (!watched.has(symbol)) this.protectionUnavailable.delete(symbol);
    for (const symbol of this.lastProtection.keys()) if (!watched.has(symbol)) this.lastProtection.delete(symbol);
    const due = open.filter(({ symbol }) => (this.protectionUnavailable.get(symbol)?.nextAt ?? 0) <= nowAtSelection);
    if (open.length && !due.length) return;
    const oldest = due.reduce<FuturesPosition | undefined>((prior, next) => !prior ||
      (this.quotes.get(next.symbol)?.market.observedAt ?? 0) < (this.quotes.get(prior.symbol)?.market.observedAt ?? 0) ? next : prior, undefined);
    const observation = this.options.observation;
    const singleScope = observation?.symbol;
    const eligible = this.mode === "running" && !this.managing && !this.draining ? singleScope ? [singleScope] :
      this.options.guardedResearch ? this.guardedSymbols(nowAtSelection).filter((symbol) => !watched.has(symbol)) : [...this.plans.values()].filter((plan) =>
      !watched.has(plan.symbol) && (!this.options.sessionEntry || !this.options.automation || this.reviewed(plan, nowAtSelection)) &&
      (!this.options.continuousEligible || this.options.continuousEligible(plan.symbol, nowAtSelection)))
      .map((plan) => plan.symbol) : [];
    const freshCandidates = eligible.filter((symbol) => (this.candidateRetry.get(symbol)?.nextAt ?? 0) <= nowAtSelection);
    const candidates = this.options.guardedResearch ? freshCandidates.slice(0, 1) : freshCandidates;
    if (this.options.guardedResearch?.symbols && !watched.size && !eligible.length && !this.managing && !this.draining) {
      this.dataFailure(this.options.persistentMarketRecovery ? "Futures" : this.quotes.keys().next().value ?? "Futures",
        new Error("Reviewed terms unavailable."), "exchangeInfo");
      return;
    }
    const symbols = candidates.length && !this.protectionUnavailable.size ? candidates : watched.size ? due.map(({ symbol }) => symbol) : this.options.continuousEligible && !this.managing && !this.draining
      ? [...this.plans.keys()].slice(0, 1) : [];
    if (!symbols.length) return;
    const symbol = oldest && nowAtSelection - (this.quotes.get(oldest.symbol)?.market.observedAt ?? 0) >= 3_000
      ? oldest.symbol : symbols[this.cursor++ % symbols.length]!;
    let position = open.find((item) => item.symbol === symbol);
    let input: Awaited<ReturnType<FuturesData["market"] | NonNullable<FuturesData["protect"]> | NonNullable<Options["observation"]>["read"]>>;
    let protectionRules: Awaited<ReturnType<NonNullable<FuturesData["protect"]>>>["rules"] | undefined;
    try {
      this.samplingSymbol = symbol;
      if (position && this.options.data.protect) {
        const protectedInput = await this.options.data.protect(symbol, signal);
        input = protectedInput;
        protectionRules = protectedInput.rules;
      } else input = observation ? await observation.read(symbol, signal) : await this.options.data.market(symbol, signal);
      signal.throwIfAborted();
    } catch (error) {
      if (!signal.aborted) this.dataFailure(symbol, error, "exchangeInfo");
      return;
    } finally { this.samplingSymbol = undefined; }
    try {
      const { market } = input;
      const rulesAt = "terms" in input ? input.terms.observedAt : input.rules.observedAt;
      let now = this.now();
      const before = this.quotes.get(symbol);
      const bid = paperAmount(market.bids[0]?.price);
      const ask = paperAmount(market.asks[0]?.price);
      const publicError = market.symbol !== symbol || paperAmount(market.mark).lte(0) ? new FuturesPublicError("premiumIndex", "invalid") :
        !market.revision || bid.lte(0) || ask.lte(bid) ? new FuturesPublicError("depth", "invalid") :
          !this.freshTimestamp(market.observedAt, now) ? new FuturesPublicError("depth", "stale") :
            !this.freshTimestamp(market.markAt, now) ? new FuturesPublicError("premiumIndex", "stale") :
              rulesAt > now || now - rulesAt > this.options.policy.maxRulesAgeMs ? new FuturesPublicError("exchangeInfo", "stale") : null;
      if (publicError) { this.dataFailure(symbol, publicError, "depth"); return; }
      const marks = before && market.observedAt - before.market.observedAt <= 20_000 && before.market.markAt < market.markAt
        ? [...before.marks.slice(-7), paperAmount(market.mark)] : [paperAmount(market.mark)];
      if (position && now >= position.nextFundingAt) {
        let receipts: readonly FundingReceipt[];
        try {
          receipts = await this.options.data.funding(symbol, position.nextFundingAt, signal);
          signal.throwIfAborted();
        } catch (error) {
          if (!signal.aborted) {
            this.issue = "Unresolved Futures funding. Position and margin are retained.";
            this.dataFailure(symbol, error instanceof FuturesPublicError ? error : new FuturesPublicError("fundingRate", "invalid"), "fundingRate");
          }
          return;
        }
        now = this.now();
        for (const receipt of receipts) {
          if (receipt.time > now) break;
          if (receipt.time !== position.nextFundingAt || paperAmount(receipt.mark).lte(0) || paperAmount(receipt.rate).abs().gte(1)) break;
          position = this.ledger.fund(position.id, receipt, { decisionSession: this.options.decisionSession?.(),
            decisionSessionId: this.options.decisionSessionId?.() });
        }
      }
      this.quotes.set(symbol, { market, marks });
      if (this.options.continuousEligible && this.quotes.size > Math.max(8, watched.size + 1)) {
        for (const cached of this.quotes.keys()) {
          if (cached !== symbol && !watched.has(cached)) { this.quotes.delete(cached); this.reasons.delete(cached); break; }
        }
      }
      this.issue = null;
      if (position) this.lastProtection.set(symbol, now);
      this.protectionUnavailable.delete(symbol);
      this.candidateRetry.delete(symbol);
      this.lastFreshAt = now;
      this.recoveringUntil = 0;
      this.failures = 0;
      if (position) {
        if (now >= position.nextFundingAt) this.diagnostic = futuresDiagnostic(new FuturesPublicError("fundingRate", "stale"), "fundingRate", symbol, now);
        const rules = "terms" in input ? input.terms : protectionRules;
        if (!rules) throw new Error("Current reduce-only Futures rules are missing.");
        this.manage(position, market, rules, now);
      } else if ("terms" in input && !this.managing) {
        const candidate = this.options.guardedResearch ? this.guardedPlan(symbol, input.terms, now) : this.entryPlan(symbol, now);
        if (candidate) this.enter(candidate, market, input.terms, marks, now);
        else if (this.options.guardedResearch) this.reasons.set(symbol, "No fresh positive guarded Futures setup.");
      }
      this.options.onSample?.(now);
    } catch (error) {
      this.issue = error instanceof Error ? error.message : "Futures paper processing failed.";
      this.writeFailed = true;
      // Stop synchronously, then drain the current sample from outside its own call stack.
      this.mode = "stopped";
      this.controller?.abort();
      try { this.ledger.saveControl("latched"); } catch { /* The armed marker still blocks restart. */ }
      this.options.sessionFault?.(this.issue);
    }
  }

  private fresh(market: FuturesMarket, now: number) {
    return this.freshTimestamp(market.observedAt, now) && this.freshTimestamp(market.markAt, now);
  }

  private freshTimestamp(at: number, now: number) {
    return Number.isSafeInteger(at) && at > 0 && at <= now && now - at <= futuresMarketAge;
  }

  private guardedPlan(symbol: string, terms: FuturesMarketTerms, now: number): FuturesPlan | null {
    const scope = this.options.guardedResearch!;
    const signal = scope.signal(symbol, now);
    const economics = signal?.analysis?.economics;
    const interval = scope.symbols && this.options.experimentalRR && signal?.entryPolicy?.version === "fast-volume-v1" &&
      (signal.interval === "1m" || signal.interval === "3m" || signal.interval === "5m") ? signal.interval :
      scope.symbols && signal?.strategyId === "momentum-surge" && signal.entryPolicy?.version === "fast-volume-v1"
      ? "1m" : scope.symbols ? "15m" : "1m";
    if (scope.symbol && symbol !== scope.symbol || !signal || (signal.side !== "LONG" && signal.side !== "SHORT") || signal.version !== "1" ||
        signal.instrumentId !== terminalInstrumentId("usdm", symbol) || signal.interval !== interval || signal.decision !== "conditional" ||
        !signal.entry || !signal.stop || !signal.target || !signal.expiresAt || signal.expiresAt <= now || !signal.confirmedAt ||
        signal.analysis?.source !== "recorded" || !economics?.futuresFee || !new Decimal(economics.targetNet).gt(0)) return null;
    const rule = strategyDefinition(signal.strategyId);
    const sign = sideSign(signal.side);
    const tick = paperAmount(terms.tick);
    const snap = (price: string, mode: Decimal.Rounding) => paperAmount(price).div(tick).toDecimalPlaces(0, mode).mul(tick).toFixed();
    const entry = legalEntryLimit(paperAmount(signal.entry), tick, sign).toFixed();
    const stop = snap(signal.stop, sign === 1 ? Decimal.ROUND_CEIL : Decimal.ROUND_FLOOR);
    const takeProfit = snap(signal.target, sign === 1 ? Decimal.ROUND_CEIL : Decimal.ROUND_FLOOR);
    return { id: `guarded:${symbol}:${signal.strategyId}:${signal.confirmedAt}`, symbol, side: signal.side,
      strategy: `research:${signal.strategyId}@1`, entry, stop, takeProfit, requestedTier: "NORMAL", notional: "20",
      stressBps: "100", maxFundingRate: scope.maxFundingRate, maxHoldingMs: rule.maxBars * 60_000 * Number.parseInt(interval, 10),
      research: { kind: "guarded-paper-research", version: "guarded-paper-research-v1", confirmedAt: signal.confirmedAt,
        signalId: signal.signalId, observedAt: signal.at, expiresAt: signal.expiresAt, quantityLimit: economics.quantity,
        takerFee: economics.futuresFee.taker, targetNet: economics.targetNet, interval, context: signal.analysis.structure } };
  }

  private enter(plan: FuturesPlan, market: FuturesMarket, marketTerms: FuturesMarketTerms, marks: readonly Decimal[], now: number) {
    const instrumentId = terminalInstrumentId("usdm", plan.symbol);
    const review = plan.research;
    const diagnostic: Record<string, unknown> | undefined = review && this.options.admissionEvidence ? {} : undefined;
    const deny = (reason: string) => {
      this.reasons.set(plan.symbol, reason);
      if (diagnostic && review) this.options.admissionEvidence?.({ product: "usdm", instrument: instrumentId,
        strategy: plan.strategy, signalId: review.signalId, confirmation: review.confirmedAt, at: now, reason,
        detail: () => ({ ...diagnostic, interval: review.interval ?? (this.options.guardedResearch?.symbols ? "15m" : "1m"),
          side: plan.side, entry: plan.entry, stop: plan.stop, target: plan.takeProfit, evidence: review,
          mark: market.mark, bookAt: market.observedAt, revision: market.revision, fundingRate: market.indicativeFundingRate,
          bids: market.bids.slice(0, 12), asks: market.asks.slice(0, 12) }) });
    };
    if (!this.options.automation) return deny("Futures paper automation is off.");
    if (this.mode !== "running" || this.managing || this.draining) return deny("Futures paper entries are closed.");
    if (this.ledger.consumed(plan.id)) return deny("This configured paper intent has already filled.");
    const feeEvidence = this.options.fee(plan.symbol, now);
    if (diagnostic) diagnostic.fee = feeEvidence;
    if (!usableFuturesFee(feeEvidence, plan.symbol, now)) return deny("Verified account rates or an explicit Futures fee estimate are required.");
    if ((plan.research?.takerFee ?? plan.evidence?.takerFee) !== feeEvidence.taker) return deny("Futures strategy evidence must use the selected taker fee.");
    if (!plan.research && this.options.sessionEntry && !this.reviewed(plan, now)) return deny("Session requires an eligible reviewed Futures strategy.");
    const terms: FuturesTerms = { ...marketTerms, fee: feeEvidence.taker, feeEvidence };
    const evidence = plan.research ?? plan.evidence;
    if (!evidence || marks.length < 3) return deny("Strategy evidence or fresh mark samples are unavailable.");
    if (!Number.isSafeInteger(market.nextFundingAt) || market.nextFundingAt <= now || !this.options.capacity()) {
      return deny("Funding schedule or processing capacity is unavailable.");
    }
    const peer = this.options.portfolio();
    const own = this.risk(now);
    if (peer.blocked || peer.gross === null || peer.loss === null || own.gross === null || own.loss === null || peer.drawdown === null) {
      return deny("Combined portfolio risk evidence or recovery clearance is unavailable.");
    }
    const gross = new Decimal(own.gross).plus(peer.gross);
    const loss = new Decimal(own.loss).plus(peer.loss);
    const sign = sideSign(plan.side);
    const limit = paperAmount(plan.entry);
    const stop = paperAmount(plan.stop);
    const target = paperAmount(plan.takeProfit);
    const mark = paperAmount(market.mark);
    if (mark.minus(stop).mul(sign).lte(0) || target.minus(mark).mul(sign).lte(0)) return deny("Mark is outside the configured protected range.");
    if (![limit, stop, target].every((price) => price.mod(terms.tick).isZero())) return deny("Entry or protection price is off the exchange tick.");
    const side = sign === 1 ? "buy" : "sell";
    const levels = sign === 1 ? market.asks : market.bids;
    if (plan.research && paperAmount(levels[0]!.price).minus(limit).mul(sign).gt(0)) {
      const expired = this.options.guardedResearch?.signal(plan.symbol, now);
      if (expired?.entryPolicy && expired.confirmedAt === plan.research.confirmedAt && expired.side === plan.side) {
        this.options.invalidateGuardedEntry?.({ id: instrumentId, strategy: expired.strategyId, confirmedAt: expired.confirmedAt,
          at: now, interval: expired.interval });
        return deny("Executable Futures price exceeded the limit. Awaiting a fresh independent setup.");
      }
    }
    const price = Decimal.max(limit, levels[0]!.price);
    const available = paperAmount(own.available);
    const reviewedLeverage = plan.research && this.options.policy.expandedPaper ? this.options.leverageReview?.(plan.symbol, plan.strategy, plan.side) : undefined;
    const leverageReview = reviewedLeverage?.takerFee === terms.fee && reviewedLeverage.expiresAt > now ? reviewedLeverage : undefined;
    const requestedTier = leverageReview?.maximumLeverage === 5 ? "HIGH" : leverageReview?.maximumLeverage === 3 ? "MEDIUM" : plan.requestedTier;
    const maximumLeverage = Math.min(terms.maxLeverage, plan.research ? leverageReview?.maximumLeverage ?? 1 :
      this.options.policy.tiers[requestedTier ?? "NORMAL"].maxLeverage);
    const leverageOptions = this.options.policy.expandedPaper ? [1, 2, 3, 5].filter((value) => value <= maximumLeverage) :
      Array.from({ length: maximumLeverage }, (_, index) => index + 1);
    const feeRate = paperAmount(terms.fee);
    const maxBudget = available.div(new Decimal(1).div(leverageOptions.at(-1)!).plus(feeRate.mul(2)));
    const maxNotional = Decimal.min(plan.notional, terms.maxNotional, maxBudget,
      new Decimal(this.options.policy.correlatedExposureLimit).minus(gross));
    if (maxNotional.lte(0)) return deny("No remaining Futures notional or collateral budget.");
    const requested = Decimal.min(maxNotional.div(price), terms.maxQuantity, plan.research?.quantityLimit ?? terms.maxQuantity)
      .div(terms.step).floor().mul(terms.step);
    const fill = futuresFill(levels, side, requested, terms.step, limit);
    if (diagnostic) Object.assign(diagnostic, { requested, fill, available, maxNotional, minNotional: terms.minNotional });
    if (!fill || fill.quantity.lt(terms.minQuantity) || Decimal.min(mark.mul(fill.quantity), fill.notional).lt(terms.minNotional)) {
      return deny("Conditional entry or executable minimum quantity/notional was not met.");
    }
    if (target.minus(fill.price).mul(sign).lte(0)) return deny("The executable entry does not leave a valid take-profit.");
    let entrySignal: import("@arbix/shared-types").ResearchSignal | undefined;
    if (plan.strategy.startsWith("research:")) {
      const decision = plan.research ? this.options.guardedResearch?.signal(plan.symbol, now) :
        this.options.researchDecision?.(plan.strategy.slice(9), instrumentId, plan.side, now);
      if (!decision || typeof decision === "string" || decision.side !== plan.side || !decision.entry ||
          (plan.research && (decision.confirmedAt !== plan.research.confirmedAt || !decision.expiresAt || decision.expiresAt <= now)) ||
          fill.price.minus(decision.entry).mul(sign).gt(0)) return deny("Fresh reviewed research entry conditions are unavailable or invalidated.");
      const rule = strategyDefinition(decision.strategyId);
      const interval = plan.research?.interval ?? (this.options.guardedResearch?.symbols ? "15m" : "1m");
      const riskPrice = decision.entryPolicy?.version === "fast-volume-v1" ? limit : fill.price;
      if (riskPrice.minus(stop).mul(sign).div(riskPrice).mul(10_000).gt(rule.stopBps) ||
          (decision.entryPolicy ? !target.eq(decision.target!) : target.minus(fill.price).mul(sign).div(fill.price).mul(10_000).lt(rule.targetBps)) ||
          decision.interval !== interval || plan.research?.interval === "1m" && this.options.guardedResearch?.symbols &&
            decision.entryPolicy?.version !== "fast-volume-v1" ||
          plan.maxHoldingMs > rule.maxBars * 60_000 * Number.parseInt(interval, 10)) {
        return deny("Configured protection or holding time exceeds the research rule envelope.");
      }
      entrySignal = decision;
    }
    const fast = entrySignal?.entryPolicy?.version === "fast-volume-v1";
    if (fast && (!entrySignal?.entryPolicy?.quote || stressedEntryPrice(fill.price, sign).minus(limit).mul(sign).gt(0))) {
      return deny("Stressed executable VWAP exceeds the fast entry limit.");
    }
    const riskPrice = fast ? limit : fill.price;
    const stressed = stop.mul(new Decimal(1).minus(paperAmount(plan.stressBps).mul(sign).div(10_000)));
    const fee = futuresTakerFee(fill.notional, feeRate);
    const riskNotional = Decimal.max(fill.notional, riskPrice.mul(fill.quantity));
    const riskFee = fast ? futuresTakerFee(riskNotional, feeRate) : fee;
    const reserve = futuresTakerFee(Decimal.max(stressed, target, riskPrice, fill.price).mul(fill.quantity), feeRate);
    const quotedFunding = paperAmount(market.indicativeFundingRate).mul(sign);
    const fundingLimit = paperAmount(plan.maxFundingRate);
    if (quotedFunding.gt(fundingLimit)) return deny("Indicative funding exceeds the reviewed loss allowance.");
    const funding = riskNotional.mul(fundingLimit).mul(Math.ceil(plan.maxHoldingMs / terms.fundingIntervalMs) + 1);
    if (diagnostic) Object.assign(diagnostic, { fee, exitFeeReserve: reserve, adverseFunding: funding, stressedPrice: stressed });
    const netTarget = target.mul(new Decimal(1).minus(new Decimal(sign).mul("0.0003"))).minus(riskPrice)
      .mul(sign).mul(fill.quantity).minus(riskFee).minus(reserve).minus(funding);
    const stressedLoss = riskPrice.minus(stressed).mul(sign).mul(fill.quantity).plus(riskFee).plus(reserve).plus(funding);
    if (fast && (stressedLoss.gt(this.options.policy.positionLossLimit) || riskNotional.gt(maxNotional) ||
        riskPrice.mul(fill.quantity).lt(terms.minNotional))) {
      return deny("Fast entry limit exceeds stressed-loss or notional limits.");
    }
    if (entrySignal?.entryPolicy && !credibleStructuralReward(netTarget, stressedLoss, this.options.guardedResearch?.symbols ? this.options.experimentalRR : undefined)) {
      return deny("Structural Futures reward-to-risk is too low after stress, fees and funding.");
    }
    if (plan.research && netTarget.lte(0)) {
      return deny("Guarded Futures target is non-positive after execution stress, fees and funding.");
    }
    if (peer.entryIssue) return deny(peer.entryIssue);
    const maximumLoss = peer.remaining === undefined ? new Decimal(this.options.policy.drawdownLimit).minus(peer.drawdown).minus(loss)
      : new Decimal(peer.remaining ?? 0);
    if (maximumLoss.lte(0)) return deny("Combined maximum-loss allowance is exhausted.");
    if (peer.remaining !== undefined && stressedLoss.gt(maximumLoss)) {
      return deny(`Futures stressed loss of ${stressedLoss.toFixed()} USDT exceeds effective cohort headroom of ${maximumLoss.toFixed()} USDT.`);
    }
    const volatility = Decimal.max(...marks).minus(Decimal.min(...marks)).div(mark).mul(10_000);
    const context = entrySignal && this.options.policy.expandedPaper ? this.options.researchEvidence?.(instrumentId,
      entrySignal.interval, now, entrySignal.confirmedAt ?? undefined) : undefined;
    const derivatives = context?.derivatives;
    const derivativesEvidence = derivatives && derivatives.basisBps !== undefined && derivatives.nextFundingAt === market.nextFundingAt
      ? { observedAt: derivatives.observedAt, openInterestNotional: paperAmount(derivatives.openInterest).mul(derivatives.markPrice).toFixed(),
        basisBps: derivatives.basisBps } : undefined;
    const scenarios = leverageOptions.map((leverage) => {
      const initial = fill.notional.div(leverage).toDecimalPlaces(12, Decimal.ROUND_UP);
      return { leverage, initialMargin: initial.toFixed(), maintenanceMargin: fill.notional.mul(terms.maintenance).toFixed(),
        liquidationPrice: liquidationPrice(plan.side, fill.price, fill.quantity, initial, terms.maintenance, terms.fee)?.toFixed() ?? null };
    });
    const decision = this.manager.evaluate({ requestedTier, instrumentId, strategyId: plan.strategy, side: plan.side,
      quantity: fill.quantity.toFixed(), entryPrice: fill.price.toFixed(), stopPrice: plan.stop, stressedExitPrice: stressed.toFixed(),
      stopProtectionId: plan.id, roundTripFees: fee.plus(reserve).toFixed(), adverseFundingCost: funding.toFixed(), now,
      evidence, leverageReview, highApproval: leverageReview?.highApprovalId ? { id: leverageReview.highApprovalId,
        policyVersion: this.options.policy.version, strategyId: plan.strategy, instrumentId, expiresAt: leverageReview.expiresAt } : plan.highApproval,
      market: { revision: market.revision, observedAt: market.observedAt, synchronized: true,
        regime: context?.technical.regime === "HIGH_VOLATILITY" || volatility.gt(this.options.policy.tiers.MEDIUM.maxVolatilityBps) ? "elevated" : "normal",
        volatilityBps: volatility.toFixed(), derivatives: derivativesEvidence,
        spreadBps: new Decimal(market.asks[0]!.price).minus(market.bids[0]!.price).div(mark).mul(10_000).toFixed(),
        signalScore: "1", executableDepth: fill.notional.toFixed() },
      instrument: { rulesVersion: terms.revision, observedAt: terms.observedAt, maxLeverage: maximumLeverage,
        minNotional: terms.minNotional, maxNotional: terms.maxNotional, quantityStep: terms.step,
        minQuantity: terms.minQuantity, maxQuantity: terms.maxQuantity, scenarios },
      portfolio: { revision: `paper:${now}`, observedAt: now, availableMargin: available.toFixed(), correlatedExposure: gross.toFixed(),
        grossExposure: gross.toFixed(), remainingLossBudget: maximumLoss.toFixed(), drawdown: peer.drawdown, hasProcessingCapacity: true } });
    if (diagnostic) diagnostic.risk = decision;
    if (!decision.allowed) return deny(decision.reason);
    if (fast && riskNotional.div(decision.leverage).plus(riskFee).plus(reserve).gt(available)) {
      return deny("Fast entry limit exceeds available margin after fees.");
    }
    const submittedAt = this.now();
    if (!this.fresh(market, submittedAt) || submittedAt - terms.observedAt > this.options.policy.maxRulesAgeMs ||
        feeEvidence.expiresAt != null && submittedAt >= feeEvidence.expiresAt || submittedAt >= market.nextFundingAt ||
        this.options.policy.expandedPaper && (!derivativesEvidence || submittedAt - derivativesEvidence.observedAt > 60_000) ||
        decision.leverage > 1 && leverageReview && submittedAt >= leverageReview.expiresAt) {
      return deny("Futures depth, funding, fees or rules expired before submission.");
    }
    if (entrySignal?.entryPolicy) {
      if (!this.options.validateGuardedEntry) return deny("Structural entry verification is unavailable.");
      const invalid = this.options.validateGuardedEntry({ id: instrumentId, strategy: entrySignal.strategyId, side: plan.side, interval: entrySignal.interval,
        confirmedAt: entrySignal.confirmedAt!, target: plan.takeProfit, at: submittedAt, observedAt: market.observedAt,
        bids: [...market.bids], asks: [...market.asks], quantity: fill.quantity.toFixed(), price: fill.price });
      if (invalid) return deny(invalid);
    }
    const exposure = Decimal.max(riskNotional, mark.mul(fill.quantity)).toFixed();
    const forwardRisk = { stressBps: plan.stressBps, fundingRate: plan.maxFundingRate };
    const expiresAt = submittedAt + plan.maxHoldingMs;
    let proposedLoss = Decimal.max(decision.audit.stressedLoss, stressedLoss).toFixed();
    if (this.options.entryGuard) {
      const forward = futuresForwardLoss({ side: plan.side, entry: fill.price.toFixed(), quantity: fill.quantity.toFixed(),
        stop: plan.stop, exitReserve: reserve.toFixed(), terms, nextFundingAt: market.nextFundingAt, expiresAt, forwardRisk }, market);
      if (forward === null) return deny("Futures cohort requires executable exit depth for the proposed size.");
      const immediateMarkdown = fee.plus(futuresTakerFee(mark.mul(fill.quantity), feeRate))
        .minus(closePnl(plan.side, fill.price.toFixed(), mark, fill.quantity));
      proposedLoss = Decimal.max(proposedLoss, Decimal.max(0, immediateMarkdown).plus(forward)).toFixed();
      if (diagnostic) Object.assign(diagnostic, { immediateMarkdown, forwardReserve: forward, proposedLoss });
    }
    const gate = this.options.sessionEntry?.(submittedAt) ??
      this.options.entryGuard?.(exposure, proposedLoss, submittedAt) ??
      this.options.operatorGuard?.({ product: "usdm", id: instrumentId,
      strategy: plan.strategy, now: submittedAt, observedAt: market.observedAt, leverage: decision.leverage, tier: decision.tier,
      committed: new Decimal(own.reserved).plus(decision.audit.initialMargin).plus(reserve).plus(fee).toFixed(),
      exposure, loss: decision.audit.stressedLoss });
    if (gate) return deny(gate);
    const sessionId = this.options.decisionSessionId?.();
    const timeframe = entrySignal?.interval;
    const entryAudit = sessionId && { signal: entrySignal ?? null,
      entryRule: entrySignal ? strategyDefinition(entrySignal.strategyId).entryRule : null,
      marketContext: timeframe ? this.options.researchEvidence?.(instrumentId, timeframe, submittedAt, entrySignal?.confirmedAt ?? undefined) ?? null : null,
      plan: { side: plan.side, entry: plan.entry, stop: plan.stop, target: plan.takeProfit, maxHoldingMs: plan.maxHoldingMs },
      book: { bids: market.bids.slice(0, 20), asks: market.asks.slice(0, 20), mark: market.mark, index: market.indexPrice },
      risk: { capital: available, requested, maxNotional, feeEvidence, fee, exitFeeReserve: reserve, adverseFunding: funding,
        fundingRate: market.indicativeFundingRate, stressedPrice: stressed, portfolio: peer, decision } };
    this.ledger.enter({ planId: plan.id, instrumentId, symbol: plan.symbol, side: plan.side, strategy: plan.strategy,
      quantity: fill.quantity.toFixed(), entry: fill.price.toFixed(), stop: plan.stop, takeProfit: plan.takeProfit,
      initialMargin: decision.audit.initialMargin, exitReserve: reserve.toFixed(), terms, decision, fees: fee.toFixed(),
      funding: "0", realized: fee.neg().toFixed(), enteredAt: submittedAt, expiresAt,
      closedAt: null, nextFundingAt: market.nextFundingAt, exitReason: null,
      forwardRisk,
      ...(plan.research && { research: plan.research }),
      ...(this.options.positionStructure && plan.research && timeframe && { profit: { initialStop: plan.stop,
        initialQuantity: fill.quantity.toFixed(), entryFee: fee.toFixed() } }),
      ...(timeframe && { researchInterval: timeframe }), ...(entryAudit && { entryAudit }) }, fill, fee,
    plan.research || sessionId ? JSON.stringify({ depthAt: market.observedAt, revision: market.revision, mark: market.mark, limit: plan.entry, levels,
      decisionSession: this.options.decisionSession?.(), decisionSessionId: sessionId, timeframe,
      reason: entrySignal?.reason ?? "Reviewed Futures plan reached its executable entry." }) : undefined);
    this.options.onEntry?.();
    deny(fill.quantity.lt(requested) ? "Partial IOC filled. The remainder was canceled." : "Paper entry settled.");
  }

  private manage(position: FuturesPosition, market: FuturesMarket, terms: Pick<FuturesMarketTerms,
    "tick" | "step" | "maxQuantity" | "minQuantity" | "minNotional">, now: number) {
    const mark = paperAmount(market.mark);
    const quantity = paperAmount(position.quantity);
    const sign = sideSign(position.side);
    const collateral = positionCollateral(position);
    const liquidation = collateral.plus(closePnl(position.side, position.entry, mark, quantity))
      .lte(mark.mul(quantity).mul(paperAmount(position.terms.maintenance).plus(position.terms.fee)));
    const portfolio = this.options.portfolio();
    const drawdown = portfolio.drawdown;
    const exitForLoss = portfolio.exitForLoss ?? (drawdown !== null && paperAmount(drawdown).gte(this.options.policy.drawdownLimit));
    const deadline = this.draining === "management deadline";
    let reason = liquidation ? "isolated liquidation" : position.exitReason ??
      (this.mode === "recovering" ? "operator recovery" : deadline ? undefined : this.draining) ?? (exitForLoss
        ? "portfolio maximum loss" : mark.minus(position.stop).mul(sign).lte(0) ? "hard stop-loss"
        : mark.minus(position.takeProfit).mul(sign).gte(0) ? "take-profit" : now >= position.expiresAt ? "maximum holding time" : null);
    const profitReady = !reason && position.profit && !this.draining && this.mode === "running" && this.fresh(market, now) &&
      now < position.nextFundingAt && position.nextFundingAt === market.nextFundingAt && terms.step === position.terms.step;
    const review = profitReady && position.researchInterval &&
      this.options.positionStructure?.(this.value(position, now), position.researchInterval, position.profit!.initialStop, now, position.strategy);
    if (review) {
      position = this.ledger.reviewStructure(position, review, now, { decisionSession: this.options.decisionSession?.(),
        decisionSessionId: this.options.decisionSessionId?.() });
      if (review.exit) reason = structuralExitReason;
    }
    if (!reason && this.mode === "running" && position.strategy.startsWith("research:") && this.options.researchDecision?.(position.strategy.slice(9),
      position.instrumentId, position.side, now, true, position.researchInterval) === "exit") reason = "research strategy invalidated";
    if (!reason && deadline) reason = this.draining!;
    if (!reason) {
      if (position.nextFundingAt !== market.nextFundingAt) this.issue = "Futures funding schedule differs from the durable position.";
      else if (profitReady) this.manageProfit(position, market, terms, now, review ? review.trail : null);
      else if (!position.profit && position.research && this.mode === "running" && !this.draining && this.options.trailingStop) {
        const stop = this.options.trailingStop(this.value(position, now), now);
        const executable = paperAmount((sign === 1 ? market.bids : market.asks)[0]?.price);
        if (stop && paperAmount(stop).mod(terms.tick).isZero() && mark.minus(stop).mul(sign).gt(0) &&
            executable.minus(stop).mul(sign).gt(0)) this.ledger.tightenStop(position, stop, now);
      }
      return;
    }
    if (reason !== "management deadline") position = this.ledger.requestExit(position, reason);
    this.reasons.set(position.symbol, reason);
    if (now >= position.nextFundingAt || position.nextFundingAt !== market.nextFundingAt || !this.fresh(market, now)) {
      this.issue = "Exit pending verified funding and a fresh executable book.";
      return;
    }
    if (terms.step !== position.terms.step || !quantity.mod(terms.step).isZero()) {
      this.issue = "Exit pending compatible contract quantity rules.";
      return;
    }
    if (this.ledger.reduced(position.id, market.revision)) return;
    const fill = futuresFill(sign === 1 ? market.bids : market.asks, sign === 1 ? "sell" : "buy",
      Decimal.min(quantity, terms.maxQuantity).div(terms.step).floor().mul(terms.step), terms.step);
    if (!fill || fill.quantity.lt(terms.minQuantity) || reason === "management deadline" && !fill.quantity.eq(quantity)) {
      this.issue = "Reduce-only exit has insufficient executable depth.";
      return;
    }
    if (reason === "management deadline") this.ledger.requestExit(position, reason);
    this.ledger.reduce(position.id, fill, now, market.revision, liquidation || reason === "isolated liquidation",
      position.research || this.options.decisionSessionId?.() ? JSON.stringify({ reason, depthAt: market.observedAt, mark: market.mark,
        levels: sign === 1 ? market.bids : market.asks, decisionSession: this.options.decisionSession?.(),
        decisionSessionId: this.options.decisionSessionId?.(), timeframe: position.researchInterval ??
          (position.research ? this.options.guardedResearch?.symbols ? "15m" : "1m" : undefined) }) : undefined);
  }

  private manageProfit(position: FuturesPosition, market: FuturesMarket, terms: Pick<FuturesMarketTerms,
    "tick" | "step" | "maxQuantity" | "minQuantity" | "minNotional">, now: number, trail: string | null) {
    const profit = position.profit!;
    const sign = sideSign(position.side);
    const quantity = paperAmount(position.quantity);
    const mark = paperAmount(market.mark);
    const levels = sign === 1 ? market.bids : market.asks;
    if (!levels[0] || !quantity.mod(terms.step).isZero()) return;
    const executable = paperAmount(levels[0].price);
    const legal = (qty: Decimal, price: Decimal) => qty.gte(terms.minQuantity) && qty.lte(terms.maxQuantity) &&
      qty.mod(terms.step).isZero() && qty.mul(price).gte(terms.minNotional);
    const slice = profitSlice(position.entry, position.takeProfit, profit, sign, terms.tick, terms.step);
    const rate = paperAmount(position.terms.fee);
    const allocatedCosts = paperAmount(profit.entryFee).div(profit.initialQuantity).plus(Decimal.max(0, paperAmount(position.funding).neg()).div(quantity));
    if (slice && mark.minus(slice.trigger).mul(sign).gte(0) && !this.ledger.reduced(position.id, market.revision)) {
      const fill = futuresFill(levels, sign === 1 ? "sell" : "buy", Decimal.min(slice.quantity, terms.maxQuantity), terms.step, slice.trigger);
      const stressed = paperAmount(position.stop).mul(new Decimal(1).minus(profitStress.mul(sign)));
      if (fill && legal(fill.quantity, Decimal.min(fill.price, mark)) && legal(quantity.minus(fill.quantity), Decimal.min(executable, stressed))) {
        const net = closePnl(position.side, position.entry, fill.price, fill.quantity).toDecimalPlaces(12, Decimal.ROUND_DOWN)
          .minus(futuresTakerFee(fill.notional, rate)).minus(allocatedCosts.mul(fill.quantity));
        if (net.gt(0)) {
          this.ledger.reduce(position.id, fill, now, market.revision, false, JSON.stringify({ reason: partialProfitReason,
            depthAt: market.observedAt, revision: market.revision, mark: market.mark, levels,
            decisionSession: this.options.decisionSession?.(), decisionSessionId: this.options.decisionSessionId?.(),
            timeframe: position.researchInterval }), { at: now, kind: "partial", detail: { trigger: slice.trigger,
            requested: slice.quantity, filled: fill.quantity, net, revision: market.revision, observed: market.observedAt } });
          return;
        }
      }
    }
    if (!trail && profit.partialAt === undefined) return;
    const feeRounding = new Decimal("0.000000000002").div(quantity);
    const breakeven = profit.partialAt === undefined ? null : paperAmount(position.entry).plus(allocatedCosts.plus(feeRounding).mul(sign))
      .div(new Decimal(1).minus(rate.mul(sign)));
    const stop = profitStop({ stop: position.stop, target: position.takeProfit, mark, executable, sign, tick: terms.tick, breakeven, trail });
    if (!stop) return;
    const liquidation = liquidationPrice(position.side, paperAmount(position.entry), quantity, positionCollateral(position), position.terms.maintenance, position.terms.fee);
    if (liquidation && paperAmount(stop.stop).minus(liquidation).mul(sign).lte(0)) return;
    this.ledger.tightenStop(position, stop.stop, now, { at: now, kind: stop.kind,
      decisionSession: this.options.decisionSession?.(), decisionSessionId: this.options.decisionSessionId?.(),
      detail: { from: position.stop, to: stop.stop, breakeven, trail, revision: market.revision, observed: market.observedAt } });
  }

  get chartSignal() { return this.mode !== "stopped" ? this.controller?.signal : undefined; }

  private reviewed(plan: FuturesPlan, now: number): boolean {
    const { evidence } = plan;
    const fee = this.options.fee(plan.symbol, now);
    if (!evidence || !usableFuturesFee(fee, plan.symbol, now) || evidence.takerFee !== fee.taker ||
        evidence.observedAt > now || now - evidence.observedAt > this.options.policy.maxEvidenceAgeMs ||
        !researchStrategies.some((rule) => plan.strategy === `research:${rule.id}@${rule.version}`)) return false;
    const minimum = this.options.policy.tiers.NORMAL;
    const samples = [[evidence.backtest, minimum.minBacktestSamples], [evidence.outOfSample, minimum.minOutOfSampleSamples],
      [evidence.paper, minimum.minPaperSamples]] as const;
    return samples.every(([sample, count]) => sample.samples >= count && paperAmount(sample.netAfterCosts).gt(0));
  }

  private entryPlan(symbol: string, now: number): FuturesPlan | undefined {
    const plan = this.plans.get(symbol);
    if (!this.options.continuousEligible) return plan;
    if (!plan || !this.options.continuousEligible(symbol, now) || !this.reviewed(plan, now) || this.ledger.consumed(plan.id)) return undefined;
    const signal = this.options.researchDecision?.(plan.strategy.slice(9), terminalInstrumentId("usdm", symbol), plan.side, now);
    if (!signal || typeof signal === "string" || signal.side !== plan.side || signal.confirmedAt === null) return undefined;
    return { ...plan, id: `continuous:${plan.id}:${signal.confirmedAt}` };
  }

  sessionInstruments(now: number) {
    if (this.options.observation) return [terminalInstrumentId("usdm", this.options.observation.symbol)];
    if (this.options.guardedResearch) return this.guardedSymbols(now).map((symbol) => terminalInstrumentId("usdm", symbol));
    return [...this.plans.values()].filter((plan) => !this.options.automation || this.reviewed(plan, now) &&
      !this.ledger.consumed(plan.id) && (!this.options.continuousEligible || this.options.continuousEligible(plan.symbol, now)))
      .map((plan) => terminalInstrumentId("usdm", plan.symbol));
  }

  private guardedSymbols(now: number): readonly string[] {
    const scope = this.options.guardedResearch;
    return scope?.symbols?.(now) ?? (scope?.symbol ? [scope.symbol] : []);
  }

  sessionReady(now: number): boolean {
    if (this.mode !== "running" && this.mode !== "monitoring" || this.writeFailed || this.failures || this.protectionUnavailable.size) return false;
    if (this.ledger.openCount) {
      for (const position of this.ledger.openPositions()) {
        const quote = this.quotes.get(position.symbol);
        if (!quote || !this.fresh(quote.market, now) || now >= position.nextFundingAt || quote.market.nextFundingAt !== position.nextFundingAt) return false;
      }
      return true;
    }
    const candidates = this.options.persistentMarketRecovery && this.options.guardedResearch ? this.guardedSymbols(now) : undefined;
    return [...this.quotes.values()].some(({ market }) => (!candidates || candidates.includes(market.symbol)) && this.fresh(market, now));
  }

  observationRecovering(now: number): boolean {
    if (!(this.options.observation || this.options.continuousEligible) || this.mode !== "running" || this.writeFailed ||
        this.draining && !this.options.continuousEligible || this.ledger.account().control === "latched") return false;
    if (this.failures > 0) return this.failures <= observationResamples && now < this.recoveringUntil;
    return this.lastFreshAt !== null && now < this.lastFreshAt + futuresMarketAge + observationRecoveryMs && !this.sessionReady(now);
  }

  protectingOpenPositions(): boolean {
    return this.mode !== "stopped" && !this.writeFailed && !this.ending && this.ledger.openCount > 0;
  }

  private protectionConnectivity(now: number): PositionConnectivity[] {
    return [...this.ledger.openPositions()].map(({ symbol }) => {
      const quote = this.quotes.get(symbol)?.market;
      const retry = this.protectionUnavailable.get(symbol);
      const fresh = !!quote && this.mode !== "stopped" && this.fresh(quote, now);
      return { symbol, connection: this.mode === "stopped" ? "disconnected" : "rest", retries: retry?.retries ?? 0,
        lastFreshAt: this.lastProtection.get(symbol) ?? quote?.observedAt ?? null,
        nextRetryAt: this.mode === "stopped" ? null : retry?.nextAt ?? this.nextRetryAt, degraded: !fresh,
        fallback: this.mode === "stopped" ? "inactive" : this.samplingSymbol === symbol ? "requesting" : fresh ? "fresh" : retry ? "unavailable" : "waiting" };
    });
  }

  sessionDrain(reason: PaperDrainReason = "session drain"): void { this.draining = reason; }
  managePositions(): void { this.managing = true; }
  lastEntryAt() { return this.ledger.lastEntryAt(); }

  acceptsContract(symbol: string): boolean {
    return this.options.observation?.symbol === symbol || this.guardedSymbols(this.now()).includes(symbol) || this.plans.has(symbol) ||
      [...this.ledger.openPositions()].some((row) => row.symbol === symbol);
  }

  chartMark(symbol: string) {
    const market = this.quotes.get(symbol)?.market;
    return market ? { price: market.mark, time: market.markAt } : null;
  }

  marketFunding(symbol: string) {
    const sample = this.quotes.get(symbol)?.market;
    return this.mode === "stopped" || !sample ? undefined : {
      markPrice: sample.mark, fundingRate: sample.indicativeFundingRate,
      indexPrice: sample.indexPrice,
      nextFundingAt: sample.nextFundingAt, observedAt: sample.markAt,
    };
  }

  marketBook(symbol: string): OrderBook | undefined {
    const quote = this.quotes.get(symbol);
    if (!quote || this.mode === "stopped") return undefined;
    if (!quote.book) {
      const book = new OrderBook();
      const { market } = quote;
      book.loadSnapshot({ bids: [...market.bids], asks: [...market.asks], updateId: Number(market.revision) }, market.observedAt);
      quote.book = book;
    }
    return quote.book;
  }

  async stop(emergency = false): Promise<void> {
    if (this.ending) {
      if (emergency) this.ledger.saveControl("latched");
      return this.ending;
    }
    this.mode = "stopped";
    this.controller?.abort();
    clearTimeout(this.timer);
    this.ending = Promise.resolve().then(async () => {
      await this.pending;
      if (emergency || this.ledger.openCount > 0 || this.writeFailed) {
        this.ledger.saveControl("latched");
        this.issue = "Futures stopped with a durable recovery latch.";
      } else if (this.ledger.account().control === "armed") this.ledger.saveControl("stopped");
      if (this.writeFailed) throw new Error("Futures ledger requires reconciliation.");
    }).finally(() => { this.ending = undefined; });
    return this.ending;
  }

  reset(): void {
    if (!this.status.canReset) throw new Error("Futures reset requires a healthy, stopped and flat ledger.");
    this.ledger.saveControl("stopped");
    this.issue = null;
  }

  value(position: FuturesPosition, now: number): TerminalPosition {
    const market = this.quotes.get(position.symbol)?.market;
    const open = position.closedAt === null;
    const quantity = paperAmount(position.quantity);
    const mark = open && market ? paperAmount(market.mark) : null;
    const collateral = positionCollateral(position);
    return { id: `future-${position.id}`, instrumentId: position.instrumentId, product: "usdm", symbol: position.symbol, side: position.side,
      entry: position.entry, mark: mark?.toFixed() ?? null, quantity: position.quantity,
      exposure: open ? mark?.mul(quantity).toFixed() ?? null : "0",
      unrealizedPnl: mark ? closePnl(position.side, position.entry, mark, quantity)
        .minus(futuresTakerFee(mark.mul(quantity), position.terms.fee)).toFixed() : null,
      stopLoss: position.stop, takeProfit: position.takeProfit, liquidationPrice: open && now < position.nextFundingAt &&
        market?.nextFundingAt === position.nextFundingAt
        ? liquidationPrice(position.side, paperAmount(position.entry), quantity, collateral, position.terms.maintenance, position.terms.fee)?.toFixed() ?? null : null,
      freshness: mark && market ? this.fresh(market, now) && this.mode !== "stopped" ? "fresh" : "stale" : "unavailable",
      details: { strategy: position.strategy, enteredAt: position.enteredAt, leverage: String(position.decision.leverage),
        leverageTier: position.decision.tier, margin: collateral.toFixed(),
        executablePrice: open && market ? (position.side === "LONG" ? market.bids[0]?.price : market.asks[0]?.price) ?? null : null },
      paper: { costBasis: position.initialMargin, realizedPnl: position.realized, fees: position.fees, strategy: position.strategy,
        state: !open ? "closed" : position.exitReason ? "exit pending" : "open", enteredAt: position.enteredAt,
        exitedAt: position.closedAt, detail: position.exitReason } };
  }

  risk(now: number): PaperPeerRisk & { reserved: string; available: string } {
    let gross = new Decimal(0), loss = new Decimal(0), unrealized = new Decimal(0), reserved = new Decimal(0);
    let fresh = true;
    let riskAvailable = true;
    for (const position of this.ledger.openPositions()) {
      const row = this.value(position, now);
      const market = this.quotes.get(position.symbol)?.market;
      reserved = reserved.plus(positionCollateral(position)).plus(position.exitReserve);
      fresh &&= row.freshness === "fresh" && now < position.nextFundingAt &&
        market?.nextFundingAt === position.nextFundingAt;
      gross = gross.plus(Decimal.max(row.exposure ?? 0, new Decimal(position.quantity).mul(position.entry)));
      const reserve = position.forwardRisk ? market && fresh ? futuresForwardLoss(position, market) : null
        : new Decimal(position.decision.audit.stressedLoss).mul(position.quantity).mul(position.entry).div(position.decision.audit.notional);
      riskAvailable &&= reserve !== null;
      loss = loss.plus(reserve ?? 0);
      unrealized = unrealized.plus(row.unrealizedPnl ?? 0);
    }
    const account = this.ledger.account();
    return { gross: fresh ? gross.toFixed() : null, loss: fresh && riskAvailable ? loss.toFixed() : null,
      equity: fresh ? new Decimal(account.wallet).plus(unrealized).toFixed() : null, realized: account.realized,
      available: Decimal.max(0, Decimal.min(account.budget, account.wallet).minus(reserved)).toFixed(), reserved: reserved.toFixed(),
      blocked: !fresh || !riskAvailable || this.status.latched || this.mode === "recovering" };
  }

  account(now: number): TerminalAccountProjection {
    const ledger = this.ledger.account();
    const risk = this.risk(now);
    return { balance: ledger.wallet, equity: risk.equity, realizedPnl: ledger.realized,
      unrealizedPnl: risk.equity === null ? null : new Decimal(risk.equity).minus(ledger.wallet).toFixed(),
      tradingFees: ledger.fees, fundingPnl: ledger.funding, reservedCapital: risk.reserved, availableMargin: risk.available,
      freshness: risk.equity === null ? "unavailable" : "fresh" };
  }

  watchlist(): TerminalOpportunity[] {
    const scope = this.options.guardedResearch;
    if (scope) {
      const symbol = this.guardedSymbols(this.now())[0];
      const signal = symbol && this.mode === "running" && !this.managing && !this.draining ? scope.signal(symbol, this.now()) : undefined;
      if (!signal?.side) return [];
      return [{ instrumentId: signal.instrumentId, side: signal.side,
        entryLevel: signal.entry, stopLoss: signal.stop, takeProfit: signal.target,
        strategy: `research:${signal.strategyId}@${signal.version}`, evidence: signal.reason, observedAt: signal.at,
        reason: this.reasons.get(symbol!) ?? "Waiting for guarded admission." }];
    }
    return [...this.plans.values()].slice(0, 24).map((plan) => ({ instrumentId: terminalInstrumentId("usdm", plan.symbol),
      side: plan.side, entryLevel: plan.entry, stopLoss: plan.stop, takeProfit: plan.takeProfit, strategy: plan.strategy, evidence: plan.evidence?.version ?? null,
      observedAt: this.quotes.get(plan.symbol)?.market.observedAt ?? null,
      reason: this.reasons.get(plan.symbol) ?? (this.mode === "stopped" ? "Futures engine stopped." : "Waiting for fresh market evidence.") }));
  }
}
