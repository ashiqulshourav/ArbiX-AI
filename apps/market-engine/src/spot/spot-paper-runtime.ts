import { experimentNames, type Variant } from "../research/experimental-paper.js";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { Decimal } from "decimal.js";
import { TERMINAL_FILL_MARKER_LIMIT, TERMINAL_PAGE_SIZE, terminalInstrumentId, type TerminalChart, type TerminalPaperControl,
  type PositionConnectivity, type TerminalInterval, type TerminalOpportunity, type TerminalPosition, type TerminalProjection } from "@arbix/shared-types";
import { BinanceOrderBookClient, type BinanceProtectionDepth } from "../adapters/binance/binance-orderbook-client.js";
import type { SpotFeeLookup } from "../config/spot-fee-config.js";
import { restoreBinanceSpotFee } from "../config/spot-fee-config.js";
import { fetchBinanceMarkets, type SpotMarket } from "../market/market-discovery.js";
import { canReplaceMarketRules, MARKET_METADATA_MAX_AGE_MS, MARKET_METADATA_REFRESH_MS } from "../market/market-rule-metadata.js";
import { orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import type { PriceLevel } from "../orderbook/order-book.js";
import { fitSpotPartialExit, maximumSpotEntryLoss as maximumEntryLoss, planSpotEntry, priceSpotFill, spotExitUpperBound, spotFee,
  spotProfitProtection } from "./spot-paper-pricing.js";
import { partialProfitReason, profitSlice, profitStop, structuralExitReason } from "../portfolio/paper-profit-management.js";
import type { PaperAdmissionEvidence } from "../portfolio/paper-admission-journal.js";
import { sharedQuantityGrid } from "../market/quantity-grid.js";
import { type SpotPaperLedger, type SpotPosition } from "./spot-paper-ledger.js";
import { spotRegime, type SpotStrategyRegistry } from "./strategies.js";
import { BinanceChartData } from "../market/binance-chart-data.js";
import { binanceInstrumentId, type BinanceInstrumentId, type IndicatorPeriods } from "@arbix/shared-types";
import { summarizeIndicators } from "../market/technical-indicators.js";
import { marketCandleStart } from "../market/candle-window.js";
import { strategyDefinition } from "../research/strategies.js";
import type { ResearchWorkspace } from "../research/research-workspace.js";
import type { PaperDrainReason } from "../sessions/paper-session.js";
import type { ProfitDecisionSession } from "../portfolio/paper-profit-management.js";

const watchLimit = 2;
const protectedWatchLimit = 10;
const bookAge = 2_000;
const sampleInterval = 1_000;
const sampleWindow = 12;
const minimumSamples = 8;
const protectionInterval = 5_000;

class SpotRulesUnavailable extends Error {}

interface SpotFeed {
  start(): void;
  stop(): Promise<void>;
  reconnectStale?(symbol: string): boolean;
  diagnostic?(symbol: string): string | undefined;
  retryStatus?(symbol: string): { retries: number; nextRetryAt: number | null };
  protectionDepth?(symbol: string, signal: AbortSignal): Promise<BinanceProtectionDepth | undefined>;
}
interface SpotOptions {
  readOnly: boolean;
  automation: boolean;
  symbols: readonly string[];
  fees: SpotFeeLookup;
  strategies: SpotStrategyRegistry;
  manager?: typeof orderBookManager;
  discover?: typeof fetchBinanceMarkets;
  discoverProtectionRules?: typeof fetchBinanceMarkets;
  selectSymbols?: () => readonly string[];
  continuousResearch?: boolean;
  continuousRules?: () => { markets: readonly SpotMarket[]; observedAt: number } | undefined;
  admissionEvidence?: (item: PaperAdmissionEvidence) => void;
  feed?: (markets: readonly SpotMarket[]) => SpotFeed;
  resourceAvailable?: () => boolean;
  chartData?: BinanceChartData;
  entryGuard?: (exposure: string, loss: string, now: number, immediateMarkdown: string) => string | null;
  operatorGuard?: (input: Parameters<import("../portfolio/paper-operator-settings.js").PaperOperatorSettings["entryGate"]>[0]) => string | null;
  exitProtection?: (now: number) => boolean;
  onSample?: (now: number) => void;
  researchEntries?: ResearchWorkspace["approvedSpot"];
  experimentalRR?: import("../research/structure-entry.js").ExperimentalRR;
  validateGuardedEntry?: ResearchWorkspace["validateGuardedEntry"];
  invalidateGuardedEntry?: ResearchWorkspace["invalidateGuardedEntry"];
  guardedResearch?: () => { receipt: string; sha256: string } | undefined;
  integratedResearch?: boolean;
  researchManaged?: ResearchWorkspace["managesSpot"];
  researchDecision?: (key: string, id: BinanceInstrumentId, now: number, interval: TerminalInterval) => ReturnType<ResearchWorkspace["paperDecision"]>;
  sessionEntry?: (now: number) => string | null;
  decisionSession?: () => number | null;
  decisionSessionId?: () => string | null;
  researchEvidence?: ResearchWorkspace["entryEvidence"];
  recordDecision?: (item: import("../portfolio/paper-decision-timeline.js").PaperDecisionCapture) => void;
  sessionFault?: (reason: string) => void;
  onEntry?: () => void;
  trailingStop?: (position: TerminalPosition, now: number) => string | null;
  positionStructure?: ResearchWorkspace["positionStructure"];
}
interface MarketState {
  rules: SpotMarket;
  samples: Decimal[];
  sampled: number;
  processed: number | null;
  sampleCount?: number;
  bid?: { value: Decimal; time: number; fallback?: boolean };
  revision?: number;
  lastExit?: { id: number; revision: number };
  lastContinuation?: { id: number; held: boolean };
  protectionRules?: { market: SpotMarket; at: number };
  retryRulesAt?: number;
  fallback?: PositionConnectivity["fallback"];
  restAt?: number;
}

export class SpotPaperRuntime {
  private readonly manager;
  private readonly charts;
  private readonly states = new Map<string, MarketState>();
  private readonly markets = new Map<string, SpotMarket>();
  private readonly detach: (() => void)[] = [];
  private controller?: AbortController;
  private adapter?: SpotFeed;
  private readonly scopedFeeds = new Map<string, { adapter: SpotFeed; detach?: () => void }>();
  private startup?: Promise<void>;
  private stopping?: Promise<void>;
  private metadataTask?: Promise<void>;
  private protectionTask?: Promise<void>;
  private nextProtectionAt = 0;
  private protectionCursor = 0;
  private recoveryStarting = false;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private rulesAt = 0;
  private sessionId = "";
  private mode: TerminalPaperControl["mode"] = "stopped";
  private issue: string | null = null;
  private writeFailed = false;
  private teardownFailed = false;
  private draining?: PaperDrainReason;
  private managing = false;
  private enrolled: readonly string[] = [];
  private rotating?: Promise<void>;
  private rotationDeadline = 0;
  private readonly nudged = new Set<string>();
  private readonly exitBlocked = new Map<string, string>();
  private readonly quarantined = new Map<number, string>();
  private readonly watch = new Map<string, TerminalOpportunity>();

  constructor(private readonly ledger: SpotPaperLedger, private readonly options: SpotOptions) {
    this.manager = options.manager ?? orderBookManager;
    this.charts = options.chartData ?? new BinanceChartData();
    if (!options.symbols.length || options.symbols.length > watchLimit || new Set(options.symbols).size !== options.symbols.length) {
      throw new Error("Select one or two distinct Binance Spot base symbols.");
    }
    if (ledger.account().control === "armed" || ledger.openCount > 0 && ledger.account().control === "stopped") {
      this.issue = "Interrupted or unattended inventory requires explicit recovery.";
    }
  }

  get status() {
    const control = this.ledger.account().control;
    const stopped = this.mode === "stopped" && !this.stopping;
    return { mode: this.mode, readOnly: this.options.readOnly, automation: !this.options.readOnly && this.options.automation,
      latched: control === "latched" || stopped && control === "armed", issue: this.issue,
      canStart: stopped && !this.options.readOnly && control === "stopped" && this.ledger.openCount === 0 && !this.writeFailed && !this.teardownFailed,
      canRecover: stopped && !this.options.readOnly && this.ledger.openCount > 0 && !this.writeFailed && !this.teardownFailed,
      canReset: stopped && !this.options.readOnly && control !== "stopped" && this.ledger.openCount === 0 && !this.writeFailed && !this.teardownFailed,
      openPositions: this.ledger.openCount,
      ...(this.quarantined.size > 0 && { quarantinedPositions: [...this.ledger.openPositions()].filter(({ id }) => this.quarantined.has(id)).length }),
      ...(this.ledger.openCount && { protectionConnectivity: this.protectionConnectivity(Date.now()) }) };
  }
  researchEvidenceTotals() { return { ...this.ledger.closedResults(), dustBtc: this.ledger.researchDust }; }
  sessionCloses(start: number) { return this.ledger.sessionCloses(start); }
  lastEntryAt() { return this.ledger.lastEntryAt(); }

  resumeMonitoring(): Promise<void> { return this.start("monitor"); }

  /** Confirm a known below-minimum position without changing its inventory, P&L or latch. */
  auditResidualAnalysis(at: number): void {
    this.ledger.recordResidualReview(this.reviewResiduals(at));
  }

  authorizeResidualQuarantine(at: number, preflight: (reviewed: ReturnType<SpotPaperRuntime["availableRisk"]>, retainedBasis: string) => string | null,
    session: () => ProfitDecisionSession): void {
    if (!this.options.automation || this.quarantined.size) throw new Error("Residual quarantine requires a new authorized guarded Spot scope.");
    const reviews = this.reviewResiduals(at, true);
    const ids = new Set(reviews.map(({ position }) => position.id));
    const basis = reviews.reduce((sum, { position }) => sum.plus(position.costBasis), new Decimal(0));
    this.ledger.quarantineResiduals(reviews, () => {
      const risk = this.inventoryRisk(at, ids);
      if (risk.blocked) throw new Error("Fresh synchronized risk evidence is required for every retained position.");
      const deny = preflight(risk, basis.toFixed());
      if (deny) throw new Error(deny);
    }, session);
    for (const { position } of reviews) this.quarantined.set(position.id, position.symbol);
    this.mode = "running";
    this.issue = null;
  }

  private residualMarket(position: SpotPosition, at: number) {
    const { symbol } = position;
    const state = this.states.get(symbol);
    const book = this.manager.get("binance", symbol);
    const bid = book?.getBestBid();
    const ask = book?.getBestAsk();
    const market = state && this.exitRules(symbol, state, at);
    if (!position.exitReason || !market || !bid || !ask || !book || !this.freshBook(symbol, at)) return null;
    const mark = new Decimal(bid.price);
    if (!mark.gt(0) || !mark.lt(ask.price)) return null;
    const fee = restoreBinanceSpotFee(position.fee, symbol);
    const upper = spotExitUpperBound(market, fee, new Decimal(position.quantity), mark);
    return { book, bid, market, mark, upper };
  }

  private reviewResiduals(at: number, quarantine = false) {
    if (!this.options.continuousResearch || !this.options.guardedResearch || this.options.readOnly || this.mode !== "monitoring" ||
        this.writeFailed || this.teardownFailed || this.stopping || this.recoveryStarting || this.draining || !this.status.latched) {
      throw new Error("Residual analysis requires guarded Spot recovery monitoring.");
    }
    return [...this.ledger.openPositions()].map((position) => {
      const { symbol } = position;
      const snapshot = this.residualMarket(position, at);
      if (!snapshot) {
        throw new Error(`${symbol} must have a pending exit, fresh synchronized depth and current rules for residual review.`);
      }
      const { book, bid, market, mark, upper } = snapshot;
      if (!upper?.reason) throw new Error(`${symbol} is not demonstrably below the minimum exit lot or notional.`);
      return { position, decision: { kind: quarantine ? "residual-quarantine" as const : "residual-review" as const, at,
        decisionSession: this.options.decisionSession?.(), decisionSessionId: this.options.decisionSessionId?.(),
        detail: { reason: quarantine ? "Operator authorized quarantined Spot inventory and unrelated paper entries under portfolio guards." :
          "Operator started analysis only with below-minimum Spot inventory retained.",
          blockReason: upper.reason, exitTrigger: position.exitReason, inventory: position.quantity, lot: upper.quantity,
          maximumTicketAtBid: upper.gross, market, bookRevision: book.getUpdateId(), observedAt: book.getLastUpdatedAt(),
          bid: bid.price, exposure: mark.mul(position.quantity).toFixed(), costBasis: position.costBasis,
          fees: position.fees, realized: position.realized, unrealized: this.value(position, at).unrealizedPnl,
          minimumLot: upper.minimumLot, minimumNotional: upper.minimumNotional, newEntriesBlocked: !quarantine } } };
    });
  }

  start(purpose: boolean | "monitor" = false): Promise<void> {
    const recover = purpose !== false;
    const status = this.status;
    if (recover ? !status.canRecover : !status.canStart) return Promise.reject(new Error("Spot paper Start is blocked by lifecycle or recovery state."));
    this.mode = "starting";
    this.draining = undefined;
    this.managing = false;
    this.issue = null;
    const controller = new AbortController();
    this.controller = controller;
    this.nextProtectionAt = 0;
    this.protectionCursor = 0;
    this.recoveryStarting = recover;
    this.startup = this.open(controller, purpose).finally(() => { this.recoveryStarting = false; });
    return this.startup;
  }

  private async open(controller: AbortController, purpose: boolean | "monitor", scope?: readonly string[]): Promise<void> {
    try {
      const recover = purpose !== false;
      const { signal } = controller;
      const snapshot = !recover ? this.options.continuousRules?.() : undefined;
      if (!recover && this.options.continuousRules && (!snapshot || !this.freshRules(Date.now(), snapshot.observedAt))) {
        throw new SpotRulesUnavailable("Binance Spot /api/v3/exchangeInfo catalogue is unavailable or expired.");
      }
      if (this.rotating && this.draining) return;
      this.enrolled = scope ?? this.options.selectSymbols?.() ?? this.options.symbols;
      const wanted = recover ? new Set([...this.ledger.openPositions()].map(({ symbol }) => symbol))
        : new Set(this.enrolled.map((asset) => `${asset}/USDT`));
      const limit = recover && this.options.continuousResearch ? protectedWatchLimit : watchLimit;
      let selected: SpotMarket[];
      let retryDelay = 2_000;
      for (;;) {
        try {
          const catalog = snapshot?.markets ?? (recover && this.options.continuousRules
            ? await this.recoveryRules(wanted, signal) : await (this.options.discover ?? fetchBinanceMarkets)(signal));
          signal.throwIfAborted();
          selected = this.selectMarkets(catalog, wanted, recover);
          if (selected.length && selected.length <= limit && new Set(selected.map(({ symbol }) => symbol)).size === selected.length &&
              (!(recover || this.options.sessionEntry) || selected.length === wanted.size)) break;
          throw new SpotRulesUnavailable("No complete, uniquely scoped Binance Spot rules and fees for the paper watchlist.");
        } catch (error) {
          if (!recover || wanted.size > limit || signal.aborted) throw error;
          this.issue = "Position protection is waiting for current Binance Spot rules.";
          await sleep(retryDelay, undefined, { signal });
          retryDelay = Math.min(30_000, retryDelay * 2);
        }
      }
      if (this.rotating && this.draining) return;
      if (recover) this.enrolled = selected.map(({ baseAsset }) => baseAsset);
      this.issue = null;
      this.rulesAt = snapshot?.observedAt ?? Date.now();
      this.sessionId = randomUUID();
      this.markets.clear(); this.states.clear(); this.watch.clear(); this.exitBlocked.clear(); this.nudged.clear();
      for (const market of selected) {
        this.markets.set(market.symbol, market);
        this.states.set(market.symbol, { rules: market, samples: [], sampled: 0, processed: null });
      }
      this.ledger.saveControl(recover ? "latched" : "armed");
      const feed = this.options.feed ?? ((markets) => new BinanceOrderBookClient([...markets]));
      if (!this.options.continuousResearch) {
        this.adapter = feed(selected);
        for (const { symbol } of selected) this.detach.push(this.connectBook(symbol));
      }
      this.mode = purpose === "monitor" ? "monitoring" : recover ? "recovering" : "running";
      if (this.options.continuousResearch) for (const market of selected) this.startScopedFeed(market, feed);
      else this.adapter!.start();
      if (!snapshot) this.scheduleRefresh(signal);
    } catch (error) {
      if (!controller.signal.aborted) {
        this.issue = error instanceof Error ? error.message : String(error);
        if (this.rotating && error instanceof SpotRulesUnavailable) throw error;
        try { await this.stopFeed(); } catch { this.teardownFailed = true; }
        this.mode = "stopped";
        if (this.ledger.account().control === "armed") this.latch();
      }
      throw error;
    }
  }

  private selectMarkets(catalogue: readonly SpotMarket[], wanted: ReadonlySet<string>, recovering: boolean) {
    return catalogue.filter((market) => wanted.has(market.symbol) && market.exchange === "binance" &&
      market.quoteAsset === "USDT" && market.symbol === `${market.baseAsset}/USDT` && market.exchangeSymbol === `${market.baseAsset}USDT` &&
      market.priceTickSize && market.minNotional && market.minQuantity && market.quantityStepSize && canReplaceMarketRules(market, market) &&
      (recovering ? this.ledger.get(market.symbol) : this.options.fees("binance", market.symbol)));
  }

  private connectBook(symbol: string) {
    const book = this.manager.get("binance", symbol);
    if (!book) throw new Error(`Missing shared Binance order book for ${symbol}.`);
    return book.onUpdate(() => this.onBook(symbol));
  }

  private startScopedFeed(market: SpotMarket, feed = this.options.feed ?? ((markets: readonly SpotMarket[]) => new BinanceOrderBookClient([...markets]))) {
    const scope: { adapter: SpotFeed; detach?: () => void } = { adapter: feed([market]) };
    this.scopedFeeds.set(market.symbol, scope);
    scope.detach = this.connectBook(market.symbol);
    scope.adapter.start();
  }

  private feedFor(symbol: string) { return this.scopedFeeds.get(symbol)?.adapter ?? this.adapter; }

  private scheduleRefresh(signal: AbortSignal): void {
    this.refreshTimer = setTimeout(() => {
      this.metadataTask = this.refreshRules(signal).finally(() => {
        if (!signal.aborted && !this.rotating) this.scheduleRefresh(signal);
      });
    }, MARKET_METADATA_REFRESH_MS);
  }

  private async recoveryRules(symbols: ReadonlySet<string>, signal: AbortSignal): Promise<SpotMarket[]> {
    const discover = this.options.discoverProtectionRules ?? fetchBinanceMarkets;
    const markets: SpotMarket[] = [];
    for (const symbol of symbols) markets.push(...await discover(signal, symbol.replace("/", "")));
    return markets;
  }

  private async refreshRules(signal: AbortSignal): Promise<void> {
    try {
      const catalog = await (this.options.discover ?? fetchBinanceMarkets)(signal);
      if (signal.aborted) return;
      this.replaceRules(catalog, Date.now());
    } catch {
      if (!signal.aborted) this.issue = "Binance Spot /api/v3/exchangeInfo refresh failed. Retained rules still expire.";
    }
  }

  refreshSessionRules(): void {
    const snapshot = this.options.continuousRules?.();
    if (!snapshot || this.mode !== "running" || snapshot.observedAt <= this.rulesAt) return;
    this.replaceRules(snapshot.markets, snapshot.observedAt);
  }

  private replaceRules(catalog: readonly SpotMarket[], observedAt: number): void {
    for (const [symbol, state] of this.states) {
      const market = state.rules;
      const matches = catalog.filter((candidate) => candidate.symbol === symbol);
      const next = matches[0];
      if (matches.length === 1 && next?.exchange === "binance" && next.exchangeSymbol === market.exchangeSymbol &&
          next.baseAsset === market.baseAsset && next.quoteAsset === market.quoteAsset && canReplaceMarketRules(market, next)) {
        this.markets.set(symbol, next);
        state.rules = next;
      } else {
        this.markets.delete(symbol);
        this.issue = `Current trading rules unavailable for ${symbol}.`;
      }
    }
    this.rulesAt = observedAt;
  }

  private onBook(symbol: string): void {
    if (this.mode === "stopped" || this.mode === "starting") return;
    const book = this.manager.get("binance", symbol);
    const state = this.states.get(symbol);
    if (!book?.isValid() || !state || this.manager.getConnectionState("binance", symbol) !== "connected") return;
    const now = Date.now();
    const observed = book.getLastUpdatedAt();
    if (observed > now || now - observed > bookAge) return;
    let position = this.ledger.get(symbol);
    const sample = now - state.sampled >= sampleInterval;
    if (!sample && !position) return;
    const bestBid = book.getBestBid();
    const bestAsk = book.getBestAsk();
    if (!bestBid || !bestAsk) return;
    const bid = new Decimal(bestBid.price);
    const ask = new Decimal(bestAsk.price);
    if (bid.gte(ask)) return;
    const market = this.markets.get(symbol);
    const update = book.getUpdateId();
    if (update < (state.revision ?? 0)) return;
    state.revision = update;
    state.bid = { value: bid, time: observed };
    if (state.processed === update) return;
    const instrumentId = terminalInstrumentId("spot", symbol.replace("/", ""));
    const watch = (side: TerminalOpportunity["side"], price: string | null, strategy: string, evidence: string | null, reason: string,
      stopLoss?: string, takeProfit?: string, signalExpiry?: number) => {
      this.watch.set(symbol, { instrumentId, side,
        entryLevel: price, strategy, evidence, observedAt: observed, reason, stopLoss, takeProfit,
        ...(price !== null && { expiresAt: Math.min(observed + bookAge, signalExpiry ?? Infinity) }) });
    };
    try {
      let features;
      let asks: PriceLevel[] | undefined;
      let bids: PriceLevel[] | undefined;
      const technicalFallback = !this.options.sessionEntry;
      if (sample && this.mode === "running") {
        if (now - state.sampled > bookAge * 2) { state.samples.length = 0; state.sampleCount = 0; }
        state.sampled = now;
        state.sampleCount = Math.min((state.sampleCount ?? 0) + 1, minimumSamples);
        if (technicalFallback) {
          const mid = ask.plus(bid).div(2);
          state.samples.push(mid);
          if (state.samples.length > sampleWindow) state.samples.shift();
          if (state.samples.length >= minimumSamples) {
            asks = book.getAsks(12);
            bids = book.getBids(12);
            const quoteDepth = (levels: readonly PriceLevel[]) =>
              levels.reduce((sum, level) => sum.plus(new Decimal(level.price).mul(level.quantity)), new Decimal(0));
            features = spotRegime(state.samples, ask.minus(bid).div(mid).mul(10_000),
              Decimal.min(quoteDepth(asks), quoteDepth(bids)));
          }
        }
      }
      if (position) {
        if (sample || !this.watch.has(symbol)) watch("SELL", position.stopLoss, position.strategyName, "Persisted stop-loss",
          position.exitReason ?? "Waiting for a protected exit.", position.stopLoss, position.takeProfit);
        const strategy = this.options.strategies.get(position.strategyId, position.strategyVersion);
        let reason = this.protectionReason(position, bid, now);
        const manageProfit = sample && !reason && !this.draining && this.mode === "running" && market && this.freshRules(now);
        const review = manageProfit && position.profit && position.researchInterval &&
          this.options.positionStructure?.(this.value(position, now), position.researchInterval, position.profit.initialStop, now, position.strategyId);
        if (review) {
          position = this.ledger.reviewStructure(position, review, now, { decisionSession: this.options.decisionSession?.(),
            decisionSessionId: this.options.decisionSessionId?.() });
          if (review.exit) reason = structuralExitReason;
        }
        if (!reason && this.mode === "running" && position.researchInterval && position.strategyId.startsWith("research:") &&
            this.options.researchDecision?.(position.strategyId.slice(9), instrumentId, now, position.researchInterval) === "exit") {
          reason = "research strategy invalidated";
        }
        if (features && !reason && strategy) {
          try {
            const held = strategy.hold(Object.freeze(features));
            if (!held) reason = "strategy exit";
            if (this.options.recordDecision && (state.lastContinuation?.id !== position.id || state.lastContinuation.held !== held)) {
              state.lastContinuation = { id: position.id, held };
              this.options.recordDecision({ kind: "continuation", instrument: instrumentId, at: now,
                strategy: `${position.strategyId}@${position.strategyVersion}`,
                summary: held ? "Spot continuation rule passed." : "Spot continuation rule failed.",
                detail: { positionId: position.id, rule: strategy.continuationRule ?? null, features, held, sampleIntervalMs: sampleInterval } });
            }
          } catch { this.issue = "Spot strategy evaluation failed."; }
        }
        if (reason) this.protectExit(position, state, reason, bids ?? book.getBids(12), update, observed, now, "websocket");
        else if (manageProfit && position.profit) this.manageProfit(position, market, bids ?? book.getBids(12), update, observed, now,
          review ? review.trail : null);
        else if (manageProfit) {
          const proposal = this.options.trailingStop?.(this.value(position, now), now);
          if (proposal && bid.gt(proposal) && new Decimal(proposal).mod(market.priceTickSize!).isZero()) this.ledger.tightenStop(position, proposal);
        }
        return;
      }
      if ((state.sampleCount ?? 0) < minimumSamples || !market || this.mode !== "running" || this.rotating || this.managing || this.draining || !this.options.automation ||
          !this.options.resourceAvailable?.() || !this.freshRules(now)) return;
      if ([...this.quarantined.values()].includes(symbol)) return;
      const strategyLabel = this.options.integratedResearch ? "Integrated guarded research" :
        this.options.guardedResearch ? "Breakout v1" : "Spot trend following";
      watch("BUY", null, strategyLabel, null, "No configured strategy accepted this observation.");
      const fee = this.options.fees("binance", symbol);
      if (!fee) {
        watch("BUY", null, strategyLabel, null, "Fee configuration unavailable.");
        return;
      }
      const account = this.ledger.account();
      let exposure = new Decimal(0);
      let committed = new Decimal(0);
      for (const open of this.ledger.openPositions()) {
        const mark = this.states.get(open.symbol)?.bid;
        if (!mark || now - mark.time > bookAge || this.manager.getConnectionState("binance", open.symbol) !== "connected") return;
        exposure = exposure.plus(Decimal.max(open.costBasis, mark.value.mul(open.quantity)));
        committed = committed.plus(open.costBasis);
      }
      const researchEntries = this.options.researchEntries?.(instrumentId, now) ?? [];
      const reviewed = researchEntries.map((item) => {
        const rule = strategyDefinition(item.strategy);
        return { id: `research:${item.strategy}@${rule.version}`, version: rule.version, name: this.options.experimentalRR ? experimentNames[item.strategy as Variant] : rule.label, limit: item.price,
          signalId: item.signalId, researchAt: item.confirmedAt, researchInterval: item.interval, signalEvidence: item.evidence, signalExpiry: item.expiresAt,
          signalReason: item.reason, entryRule: this.options.experimentalRR ? item.reason : rule.entryRule,
          structuralStop: item.structuralStop, structuralTarget: item.structuralTarget, fastEntryLimit: item.fastEntryLimit, strategy: item.strategy,
          risk: { budget: "12", stopBps: rule.stopBps, targetBps: rule.targetBps,
            maxHoldMs: (marketCandleStart(now, item.interval, 1) - marketCandleStart(now, item.interval)) * rule.maxBars } };
      });
      const experimental = !features || !technicalFallback || this.options.researchManaged?.(instrumentId)
        ? [] : this.options.strategies.entries(symbol, sampleInterval, features);
      for (const strategy of [...reviewed, ...experimental]) {
        if ("researchAt" in strategy && this.ledger.consumedResearch(symbol, strategy.id, strategy.researchAt)) continue;
        const evidence = `${strategy.id} v${strategy.version}`;
        const signalExpiry = "signalExpiry" in strategy ? strategy.signalExpiry : undefined;
        watch("BUY", null, strategy.name, evidence, "Waiting for a legal, profitable fill.");
        const available = Decimal.min(account.cash, new Decimal(account.budget).minus(exposure), strategy.risk.budget);
        const asksAtFill = asks ?? book.getAsks(12);
        const levels = "limit" in strategy ? asksAtFill.filter((level) => new Decimal(level.price).lte(strategy.limit)) : asksAtFill;
        const conditional = "limit" in strategy ? strategy.limit : ask.toFixed();
        bids ??= book.getBids(12);
        const { plan, attempts, sizingRejections, reason } = planSpotEntry({ market, fee, asks: levels, bids, available,
          stopBps: strategy.risk.stopBps, targetBps: strategy.risk.targetBps,
          experimentalRR: this.options.continuousResearch && this.options.guardedResearch ? this.options.experimentalRR : undefined,
          structuralStop: "structuralStop" in strategy ? strategy.structuralStop : undefined,
          structuralTarget: "structuralTarget" in strategy ? strategy.structuralTarget : undefined,
          fastEntryLimit: "fastEntryLimit" in strategy ? strategy.fastEntryLimit : undefined,
          adaptive: Boolean(this.options.continuousRules) && "researchAt" in strategy,
          ...(this.options.guardedResearch && { dustAllowed: (remaining, step) => this.ledger.canRetainDust(remaining, step) }),
        });
        const observeAdmission = (outcome: string) => {
          if (this.options.admissionEvidence && "researchAt" in strategy) {
            this.options.admissionEvidence({ product: "spot", instrument: instrumentId, strategy: strategy.id,
              signalId: strategy.signalId, confirmation: strategy.researchAt, at: now, reason: outcome,
              detail: () => ({ interval: strategy.researchInterval, evidence: strategy.signalEvidence.slice(0, 3600), expiresAt: signalExpiry,
                bookAt: observed, update, conditional, available: available.toFixed(), asks: levels, bids, fee: fee.record, sizingRejections,
                attempts: attempts.map((item) => ({ quantity: item.fill.quantity, inventory: item.quantity, average: item.fill.average,
                  entryCost: item.fill.input, stop: item.stop, target: item.target, currentExit: item.currentExit,
                  targetExit: item.targetExit, stressExit: item.stressExit, buyFee: item.fill.fee,
                  net: item.net, stress: item.stress, roundTrip: item.roundTrip, partialCheck: item.partialCheck, reason: item.reason })) }),
            });
          }
        };
        if (!plan) {
          const last = attempts.at(-1);
          const moved = "researchAt" in strategy && strategy.structuralTarget && asksAtFill[0] && levels.length === 0;
          if (moved) this.options.invalidateGuardedEntry?.({ id: instrumentId, strategy: strategy.strategy, confirmedAt: strategy.researchAt,
            at: now, interval: strategy.researchInterval });
          const rejection = moved ? "Executable ask exceeded the limit. Awaiting a fresh independent setup." : reason ?? "No legal Spot size.";
          watch("BUY", !moved && last ? conditional : null, strategy.name, evidence, rejection,
            moved ? undefined : last?.stop.toFixed(), moved ? undefined : last?.target.toFixed(), moved ? undefined : signalExpiry);
          observeAdmission(rejection);
          continue;
        }
        const { fill, quantity, stop, target, stress } = plan;
        const receipt = this.options.guardedResearch?.();
        if (this.options.guardedResearch && (!receipt || !("researchAt" in strategy))) {
          observeAdmission("Guarded catalogue receipt is unavailable.");
          continue;
        }
        const entryCost = fill.input.toFixed();
        const loss = stress!.toFixed();
        const submittedAt = Date.now();
        const gate = (!this.freshBook(symbol, submittedAt) || !this.freshRules(submittedAt) || signalExpiry !== undefined && submittedAt >= signalExpiry
          ? "Spot depth, trading rules or signal expired before submission." : null) ??
          ("researchAt" in strategy && strategy.structuralTarget ? this.options.validateGuardedEntry?.({ id: instrumentId, side: "BUY",
            strategy: strategy.strategy, interval: strategy.researchInterval, confirmedAt: strategy.researchAt, target: strategy.structuralTarget, at: submittedAt,
            observedAt: observed, bids, asks: asksAtFill, quantity: fill.quantity.toFixed(), price: fill.average }) ??
            (this.options.validateGuardedEntry ? null : "Structural entry verification is unavailable.") : null) ??
          this.options.sessionEntry?.(submittedAt) ?? this.options.entryGuard?.(entryCost, loss, submittedAt,
            Decimal.max(0, fill.input.minus(quantity.mul(bid))).toFixed()) ?? this.options.operatorGuard?.({
          product: "spot", id: instrumentId, strategy: strategy.id, now: submittedAt, observedAt: observed,
          committed: committed.plus(entryCost).toFixed(), exposure: Decimal.max(entryCost, quantity.mul(bid)).toFixed(), loss,
        });
        if (gate) {
          watch("BUY", conditional, strategy.name, evidence, gate, stop.toFixed(), target.toFixed(), signalExpiry);
          observeAdmission(gate);
          continue;
        }
        state.processed = update;
        this.ledger.enter({
          symbol, strategyId: strategy.id, strategyName: strategy.name, strategyVersion: strategy.version, fee: fee.record,
          entryPrice: fill.average.toFixed(), quantity: quantity.toFixed(), costBasis: entryCost, entryCost,
          proceeds: "0", realized: "0", fees: fill.fee.quoteValue, stopLoss: stop.toFixed(), takeProfit: target.toFixed(),
          enteredAt: submittedAt, expiresAt: submittedAt + strategy.risk.maxHoldMs, exitedAt: null, exitReason: null,
          ...(this.options.positionStructure && "researchInterval" in strategy && { profit: { initialStop: stop.toFixed(),
            initialQuantity: quantity.toFixed(), entryFee: fill.fee.quoteValue } }),
          ...("researchAt" in strategy && { researchAt: strategy.researchAt, researchInterval: strategy.researchInterval }),
          ...(receipt && "researchAt" in strategy && { guardedResearch: { ...receipt, conditionalPrice: strategy.limit, evidence: strategy.signalEvidence } }),
        }, { side: "buy", quantity: fill.quantity.toFixed(), notional: fill.notional.toFixed(), fee: fill.fee,
          time: submittedAt, update, session: this.sessionId, reason: fill.partial ? "partial entry IOC" : "strategy entry",
          ...((receipt || this.options.decisionSessionId?.()) && { proof: { bookObservedAt: observed, market, levels, partial: fill.partial, source: "websocket",
            decisionSession: this.options.decisionSession?.(), decisionSessionId: this.options.decisionSessionId?.(),
            reason: "signalReason" in strategy ? strategy.signalReason : `${strategy.name} entry rule passed.`,
            entryAudit: { confirmation: "researchAt" in strategy ? strategy.researchAt : null,
              entryRule: strategy.entryRule ?? null,
              timeframe: "researchInterval" in strategy ? strategy.researchInterval : null,
              ...(!("researchInterval" in strategy) && { sampleIntervalMs: sampleInterval }),
              signal: "researchAt" in strategy ? this.options.researchEvidence?.(instrumentId, strategy.researchInterval, submittedAt, strategy.researchAt) ?? null : null,
              legacyFeatures: "researchAt" in strategy ? null : features, rulesAt: this.rulesAt,
              planned: { conditional, stop, target, expiresAt: signalExpiry }, book: { bids, asks: asksAtFill },
              risk: { available, cash: account.cash, budget: account.budget, committed, exposure, loss, entryCost,
                fee: fee.record, sizingRejections, legalQuantity: quantity, net: plan.net, exitCosts: plan.roundTrip,
                currentExit: plan.currentExit, targetExit: plan.targetExit, stressExit: plan.stressExit,
                partialCheck: plan.partialCheck } } } }) },
        exposure.plus(Decimal.max(entryCost, quantity.mul(bid))));
        this.options.onEntry?.();
        observeAdmission("Paper entry settled.");
        watch("BUY", null, strategy.name, evidence, "Paper entry settled. See Positions for protection levels.");
        break;
      }
    } catch (error) {
      this.processingFailure(error);
    } finally {
      if (sample) this.options.onSample?.(now);
    }
  }

  private protectionReason(position: SpotPosition, bid: Decimal, now: number): string | null {
    const deadline = this.draining === "management deadline";
    return position.exitReason ?? (this.mode === "recovering" ? "operator recovery" : deadline ? undefined : this.draining) ??
      (this.options.exitProtection?.(now) ? "portfolio maximum loss" : bid.lte(position.stopLoss) ? "hard stop-loss"
      : bid.gte(position.takeProfit) ? "take-profit" : now >= position.expiresAt ? "maximum holding time" : deadline ? this.draining! : null);
  }

  private manageProfit(position: SpotPosition, market: SpotMarket, bids: PriceLevel[], update: number, observed: number,
    now: number, trail: string | null): void {
    const grid = sharedQuantityGrid([market]);
    if (!grid || !bids.length) return;
    const profit = position.profit!;
    const fee = restoreBinanceSpotFee(position.fee, position.symbol);
    const inventory = new Decimal(position.quantity);
    const basis = new Decimal(position.costBasis);
    const protection = (qty: Decimal, cost: Decimal, stop: string) => spotProfitProtection(market, fee, qty, cost, stop,
      (remainder, step) => this.ledger.canRetainDust(remainder, step));
    const mark = new Decimal(bids[0]!.price);
    const slice = profitSlice(position.entryPrice, position.takeProfit, profit, 1, market.priceTickSize!, grid.step);
    if (slice && mark.gte(slice.trigger) && update > this.ledger.lastExitRevision(position.id)) {
      const eligible = bids.filter(({ price }) => new Decimal(price).gte(slice.trigger));
      const proposed = priceSpotFill("sell", market, fee, eligible, inventory.div(2), true, slice.quantity);
      const fill = proposed && fitSpotPartialExit({ market, fee, bids: eligible, inventory, proposed, anchor: position.stopLoss,
        capImpact: true, remainingIsDust: (remainder, step) => this.ledger.canRetainDust(remainder, step) });
      if (fill) {
        const basisUsed = basis.mul(fill.input).div(inventory);
        const net = fill.notional.minus(fill.fee.asset === "USDT" ? fill.fee.amount : "0").minus(basisUsed);
        const remainder = protection(inventory.minus(fill.input), basis.minus(basisUsed), position.stopLoss);
        if (net.gt(0) && fill.input.lte(inventory.div(2)) && remainder && net.plus(remainder.stressedNet).gte(maximumEntryLoss.neg())) {
          this.ledger.exit(position, { side: "sell", quantity: fill.quantity.toFixed(), notional: fill.notional.toFixed(), fee: fill.fee,
            time: now, update, session: this.sessionId, reason: partialProfitReason, proof: { bookObservedAt: observed, market,
              levels: eligible, partial: fill.partial, source: "websocket", decisionSession: this.options.decisionSession?.(),
              decisionSessionId: this.options.decisionSessionId?.() } }, grid.step,
          { at: now, kind: "partial", detail: { trigger: slice.trigger, requested: slice.quantity, filled: fill.quantity, net, update, observed } });
          return;
        }
      }
    }
    if (!trail && profit.partialAt === undefined) return;
    const breakeven = profit.partialAt === undefined ? null : protection(inventory, basis, position.stopLoss)?.breakeven ?? null;
    const stop = profitStop({ stop: position.stopLoss, target: position.takeProfit, mark, executable: mark,
      sign: 1, tick: market.priceTickSize!, breakeven, trail });
    if (stop && protection(inventory, basis, stop.stop)) this.ledger.tightenStop(position, stop.stop,
      { kind: stop.kind, at: now, decisionSession: this.options.decisionSession?.(), decisionSessionId: this.options.decisionSessionId?.(),
        detail: { from: position.stopLoss, to: stop.stop, breakeven, trail, update, observed } });
  }

  private protectExit(position: SpotPosition, state: MarketState, reason: string, levels: PriceLevel[],
    update: number, observed: number, now: number, source: "websocket" | "rest"): void {
    const symbol = position.symbol;
    const deadline = reason === "management deadline";
    const pending = deadline ? position : this.ledger.requestExit(position, reason);
    const market = this.exitRules(symbol, state, now);
    if (!market) {
      this.exitBlocked.set(symbol, "exit blocked · trading rules unavailable");
      return;
    }
    if (state.lastExit?.id !== position.id) state.lastExit = { id: position.id, revision: this.ledger.lastExitRevision(position.id) };
    if (update <= state.lastExit.revision) return;
    const fee = restoreBinanceSpotFee(pending.fee, symbol);
    const inventory = new Decimal(pending.quantity);
    let rejection: string | undefined;
    let fill = priceSpotFill("sell", market, fee, levels, inventory, false, undefined, (detail) => { rejection = detail; });
    if (!fill) {
      this.exitBlocked.set(symbol, `exit blocked · ${rejection ?? "depth or sellable lot"}`);
      return;
    }
    const grid = sharedQuantityGrid([market])!;
    const remaining = inventory.minus(fill.input);
    const retainsInventory = remaining.gte(grid.step) || fill.partial;
    if (retainsInventory || deadline && remaining.gt(0) && !this.ledger.canRetainDust(remaining, grid.step)) {
      fill = deadline ? null : fitSpotPartialExit({ market, fee, bids: levels, inventory, proposed: fill,
        anchor: Decimal.min(pending.stopLoss, fill.average), capImpact: false,
        remainingIsDust: (remainder, step) => this.ledger.canRetainDust(remainder, step) });
      if (!fill) {
        this.exitBlocked.set(symbol, deadline ? "exit blocked · deadline drain requires a full legal exit" :
          "exit blocked · partial sale would leave a remainder below the stressed exit minimum");
        return;
      }
    }
    this.ledger.exit(deadline ? this.ledger.requestExit(position, reason) : pending, { side: "sell", quantity: fill.quantity.toFixed(), notional: fill.notional.toFixed(),
      fee: fill.fee, time: now, update, session: this.sessionId, reason,
      ...((this.options.guardedResearch || this.options.decisionSessionId?.()) && { proof: { bookObservedAt: observed, market, levels, partial: fill.partial, source,
        decisionSession: this.options.decisionSession?.(), decisionSessionId: this.options.decisionSessionId?.() } }),
    }, this.options.guardedResearch && sharedQuantityGrid([market])?.step);
    state.lastExit.revision = update;
    state.processed = update;
    this.exitBlocked.delete(symbol);
  }

  private exitRules(symbol: string, state: MarketState, now: number): SpotMarket | undefined {
    const reviewed = state.protectionRules;
    if (reviewed && reviewed.at > this.rulesAt && this.freshRules(now, reviewed.at)) return reviewed.market;
    return this.freshRules(now) ? this.markets.get(symbol) : undefined;
  }

  private processingFailure(error: unknown): void {
    this.issue = error instanceof Error ? error.message : "Spot processing failed.";
    this.writeFailed = true;
    // Leave the durable armed marker if the latch cannot be written.
    this.latch();
    void this.stop().catch(() => undefined);
    this.options.sessionFault?.(this.issue);
  }

  private inventoryRisk(now: number, quarantined: { size: number; has(id: number): boolean }) {
    let gross = new Decimal(0);
    let loss = new Decimal(0);
    let marked = new Decimal(0);
    let blocked = this.writeFailed || this.teardownFailed;
    for (const position of this.ledger.openPositions()) {
      const row = this.value(position, now);
      if (row.freshness !== "fresh" || row.exposure === null) return { gross: null, loss: null, equity: null,
        realized: this.ledger.account().realized, blocked: true };
      gross = gross.plus(Decimal.max(position.costBasis, row.exposure));
      marked = marked.plus(row.exposure);
      if (quarantined.has(position.id)) {
        loss = loss.plus(Decimal.max(maximumEntryLoss, row.exposure));
        // A marketable but unsettled residual needs an ordinary recovery exit before new entries resume.
        blocked ||= !this.residualMarket(position, now)?.upper?.reason;
      } else {
        loss = loss.plus(maximumEntryLoss);
        blocked ||= quarantined.size > 0 && position.exitReason !== null;
      }
    }
    const account = this.ledger.account();
    return { gross: gross.toFixed(), loss: loss.toFixed(), equity: marked.plus(account.cash).toFixed(),
      realized: account.realized, blocked };
  }

  availableRisk(now: number) {
    const risk = this.inventoryRisk(now, this.quarantined);
    return { ...risk, blocked: risk.blocked || this.status.latched || this.mode === "recovering" };
  }

  journal(now: number) {
    return { budget: this.ledger.account().budget, count: this.ledger.count, recent: this.ledger.recent(),
      open: [...this.ledger.openPositions()].slice(0, TERMINAL_PAGE_SIZE).map((position) => this.value(position, now)),
      watchlist: [...this.watch.values()].map((item) => {
        const reason = this.mode === "stopped" ? "Spot engine stopped."
          : item.side === "BUY" && (this.draining || this.managing) ? "Spot session closed to new entries."
          : item.side === "BUY" && this.protectingOpenPositions() && !this.sessionReady(now) ? "Spot market connectivity degraded."
          : item.expiresAt !== undefined && now >= item.expiresAt ? "Spot market evidence expired." : null;
        return reason ? { ...item, reason, entryLevel: null, stopLoss: null, takeProfit: null } : item;
      }) };
  }

  sessionInstruments(): BinanceInstrumentId[] {
    const symbols = this.mode === "stopped" ? this.options.symbols : this.enrolled;
    return symbols.map((symbol) => binanceInstrumentId("spot", `${symbol}USDT`));
  }

  sessionReady(now: number): boolean {
    if (this.mode !== "running" && this.mode !== "monitoring" || this.writeFailed || !this.freshRules(now)) return false;
    const ready = (asset: string) => {
      const symbol = `${asset}/USDT`;
      return this.markets.has(symbol) && this.freshBook(symbol, now) &&
        (!this.ledger.get(symbol) || this.valueFresh(symbol, now));
    };
    if (this.options.continuousResearch && this.ledger.openCount) {
      return Array.from(this.ledger.openPositions()).every(({ symbol }) => ready(symbol.split("/")[0]!));
    }
    if (this.options.continuousResearch) return this.enrolled.some(ready);
    return this.enrolled.length > 0 && this.enrolled.every(ready);
  }

  private valueFresh(symbol: string, now: number): boolean {
    const mark = this.states.get(symbol)?.bid;
    return !!mark && !mark.fallback && mark.time <= now && now - mark.time <= bookAge &&
      this.manager.getConnectionState("binance", symbol) === "connected";
  }

  private freshRules(now: number, observedAt = this.rulesAt): boolean {
    return observedAt > 0 && observedAt <= now && now - observedAt < MARKET_METADATA_MAX_AGE_MS;
  }

  private freshBook(symbol: string, now: number): boolean {
    const book = this.manager.get("binance", symbol);
    const observed = book?.getLastUpdatedAt() ?? 0;
    return !!book?.isValid() && this.manager.getConnectionState("binance", symbol) === "connected" &&
      book.getUpdateId() >= (this.states.get(symbol)?.revision ?? 0) &&
      observed > 0 && observed <= now && now - observed <= bookAge;
  }

  marketIssue(now: number): string {
    if (this.mode === "starting") return this.issue ?? "Waiting for rotated Binance Spot rules and synchronized depth.";
    if (!this.freshRules(now)) return "Binance Spot /api/v3/exchangeInfo catalogue unavailable or expired.";
    const held = Array.from(this.ledger.openPositions(), ({ symbol }) => symbol.split("/")[0]!);
    const asset = held.find((base) => this.failedMarket(base, now) || !this.valueFresh(`${base}/USDT`, now)) ??
      this.enrolled.find((base) => this.failedMarket(base, now));
    if (!asset) return this.issue ?? "Spot market data unavailable.";
    const symbol = `${asset}/USDT`;
    if (!this.markets.has(symbol)) return `Binance Spot /api/v3/exchangeInfo no longer supplies complete rules for ${symbol}.`;
    const status = this.manager.getConnectionState("binance", symbol) ?? "unregistered";
    const last = this.manager.get("binance", symbol)?.getLastUpdatedAt() ?? 0;
    return `Binance Spot ${symbol} depth unavailable (WebSocket ${status}, last book ${last > 0 ? new Date(last).toISOString() : "unavailable"}). ${this.feedFor(symbol)?.diagnostic?.(symbol) ?? ""}`.trim();
  }

  failedMarket(asset: string, now: number): boolean {
    const symbol = `${asset}/USDT`;
    return this.enrolled.includes(asset) && (!this.markets.has(symbol) || !this.freshBook(symbol, now));
  }

  protectingOpenPositions(): boolean {
    return this.ledger.openCount > 0 && !this.writeFailed && !this.teardownFailed && !this.stopping &&
      (this.mode === "running" || this.mode === "recovering" || this.mode === "monitoring" || this.recoveryStarting);
  }

  private protectionConnectivity(now: number): PositionConnectivity[] {
    return [...this.ledger.openPositions()].map(({ symbol }) => {
      const state = this.states.get(symbol);
      const synchronized = this.freshBook(symbol, now);
      const fallback = state?.fallback;
      return { symbol, connection: this.manager.getConnectionState("binance", symbol) ?? "disconnected",
        lastFreshAt: state?.bid?.time ?? null, degraded: !synchronized || !state || !this.exitRules(symbol, state, now),
        ...(this.feedFor(symbol)?.retryStatus?.(symbol) ?? { retries: 0, nextRetryAt: null }),
        fallback: this.mode === "stopped" || synchronized ? "inactive" : fallback === "fresh" && now - (state?.restAt ?? 0) > bookAge
          ? "waiting" : fallback ?? "waiting" };
    });
  }

  resyncMarket(now: number): void {
    if (this.mode === "stopped" || this.mode === "starting" || this.teardownFailed || this.writeFailed) return;
    const protectedPositions = this.protectingOpenPositions();
    for (const asset of this.enrolled) {
      const symbol = `${asset}/USDT`;
      if (this.freshBook(symbol, now)) this.nudged.delete(symbol);
      else if ((this.options.continuousResearch || this.ledger.get(symbol) || !this.nudged.has(symbol) && !protectedPositions) &&
          this.feedFor(symbol)?.reconnectStale?.(symbol)) this.nudged.add(symbol);
    }
    if (!protectedPositions) return;
    try {
      for (const position of this.ledger.openPositions()) {
        const reason = this.mode === "recovering" ? "operator recovery" : this.draining;
        if (reason && reason !== "management deadline" && !position.exitReason) this.ledger.requestExit(position, reason);
        // A quiet, fresh book can still service an already requested exit after Stop or rule refresh.
        if (this.freshBook(position.symbol, now)) this.onBook(position.symbol);
      }
    } catch (error) { this.processingFailure(error); return; }
    const signal = this.controller?.signal;
    if (!signal || signal.aborted || this.protectionTask || now < this.nextProtectionAt) return;
    const positions = [...this.ledger.openPositions()].filter(({ symbol }) => {
      const state = this.states.get(symbol);
      return state && (!this.freshBook(symbol, now) && this.feedFor(symbol)?.protectionDepth ||
        !this.exitRules(symbol, state, now) && now >= (state.retryRulesAt ?? 0));
    });
    if (!positions.length) return;
    const position = positions[this.protectionCursor++ % positions.length]!;
    this.nextProtectionAt = now + protectionInterval;
    this.protectionTask = this.sampleProtection(position, this.states.get(position.symbol)!, now, signal)
      .catch((error: unknown) => { if (!signal.aborted) this.processingFailure(error); })
      .finally(() => { this.protectionTask = undefined; });
  }

  private async sampleProtection(position: SpotPosition, state: MarketState, at: number, signal: AbortSignal): Promise<void> {
    const { symbol } = position;
    if (!this.exitRules(symbol, state, at) && at >= (state.retryRulesAt ?? 0)) {
      state.retryRulesAt = at + 30_000;
      try {
        const market = state.rules;
        const discover = this.options.discoverProtectionRules ?? fetchBinanceMarkets;
        const matches = (await discover(signal, market.exchangeSymbol)).filter((row) => row.symbol === symbol && row.exchange === market.exchange &&
          row.exchangeSymbol === market.exchangeSymbol && row.baseAsset === market.baseAsset && row.quoteAsset === market.quoteAsset);
        if (!signal.aborted && matches.length === 1 && canReplaceMarketRules(market, matches[0]!)) {
          state.protectionRules = { market: matches[0]!, at: Date.now() };
        }
      } catch { /* Preserve the pending exit until current trading rules can be verified. */ }
      return;
    }
    const adapter = this.feedFor(symbol);
    if (this.freshBook(symbol, at) || !adapter?.protectionDepth) return;
    state.fallback = "requesting";
    let depth: BinanceProtectionDepth | undefined;
    try { depth = await adapter.protectionDepth(symbol, signal); }
    catch { state.fallback = "unavailable"; return; }
    const now = Date.now();
    const current = this.ledger.get(symbol);
    if (signal.aborted || current?.id !== position.id || this.freshBook(symbol, now)) return;
    if (!depth) { state.fallback = "waiting"; return; }
    const bid = new Decimal(depth.bids[0]?.price ?? 0);
    if (bid.lte(0) || bid.gte(depth.asks[0]?.price ?? 0) || depth.observedAt > now || now - depth.observedAt > bookAge ||
        depth.updateId < (state.revision ?? 0)) { state.fallback = "unavailable"; return; }
    state.fallback = "fresh";
    state.restAt = depth.observedAt;
    state.revision = depth.updateId;
    state.bid = { value: bid, time: depth.observedAt, fallback: true };
    const reason = this.protectionReason(current, bid, now) ?? (this.managing && current.researchInterval && current.strategyId.startsWith("research:") &&
      this.options.researchDecision?.(current.strategyId.slice(9), terminalInstrumentId("spot", symbol.replace("/", "")),
        now, current.researchInterval) === "exit" ? "research strategy invalidated" : null);
    if (reason) this.protectExit(current, state, reason, depth.bids, depth.updateId, depth.observedAt, now, "rest");
    this.options.onSample?.(now);
  }

  sessionDrain(reason: PaperDrainReason = "session drain"): void { this.draining = reason; }
  managePositions(): void { this.managing = true; }

  observationRecovering(now: number): boolean {
    return now < this.rotationDeadline && !this.ledger.openCount && !this.status.latched && !this.teardownFailed;
  }

  rotateCandidates(next: readonly string[]): Promise<void> {
    const signal = this.controller?.signal;
    const snapshot = this.options.continuousRules?.();
    if (!this.options.continuousResearch || !signal || signal.aborted || !snapshot || !this.freshRules(Date.now(), snapshot.observedAt) ||
        this.mode !== "running" || this.managing || this.draining || this.rotating || !next.length) return Promise.resolve();
    const held = new Set(Array.from(this.ledger.openPositions(), ({ symbol }) => symbol));
    const idleLimit = Math.min(watchLimit, protectedWatchLimit - held.size);
    if (idleLimit <= 0) return Promise.resolve();
    const idle = [...new Set(next.map((asset) => `${asset}/USDT`))].filter((symbol) => !held.has(symbol)).slice(0, idleLimit);
    const markets = this.selectMarkets(snapshot.markets, new Set(idle), false);
    if (markets.length !== idle.length || new Set(markets.map(({ symbol }) => symbol)).size !== idle.length) return Promise.resolve();
    const nextScope = new Set([...held, ...idle]);
    const retired = [...this.scopedFeeds.keys()].filter((symbol) => !nextScope.has(symbol));
    const added = markets.filter(({ symbol }) => !this.scopedFeeds.has(symbol));
    if (!retired.length && !added.length) return Promise.resolve();
    this.rotationDeadline = Date.now() + 15_000;
    return this.rotating = Promise.resolve().then(async () => {
      for (const symbol of retired) {
        const current = this.scopedFeeds.get(symbol)!;
        current.detach?.();
        await current.adapter.stop();
        this.scopedFeeds.delete(symbol);
        this.states.delete(symbol);
        this.markets.delete(symbol);
        this.watch.delete(symbol);
        this.nudged.delete(symbol);
        this.enrolled = this.enrolled.filter((asset) => `${asset}/USDT` !== symbol);
      }
      if (signal.aborted || this.managing || this.draining || !this.freshRules(Date.now(), snapshot.observedAt)) return;
      this.refreshSessionRules();
      // A newer catalogue may have arrived during teardown. Only enroll the exact catalogue checked above.
      if (this.rulesAt !== snapshot.observedAt) return;
      for (const market of added) {
        this.markets.set(market.symbol, market);
        this.states.set(market.symbol, { rules: market, samples: [], sampled: 0, processed: null });
        this.startScopedFeed(market);
        this.enrolled = [...this.enrolled, market.baseAsset];
      }
    }).catch((error: unknown) => {
      if (!signal.aborted) this.processingFailure(error);
    }).finally(() => { this.rotating = undefined; });
  }

  rotateFlat(next: readonly string[]): Promise<void> {
    const controller = this.controller;
    if (!controller || controller.signal.aborted || this.mode !== "running" || this.managing || this.draining || this.rotating || this.ledger.openCount ||
        !next.length || next.length > watchLimit || next.join() === this.enrolled.join()) return Promise.resolve();
    this.rotationDeadline = Date.now() + 15_000;
    this.mode = "starting";
    this.issue = null;
    clearTimeout(this.refreshTimer);
    return this.rotating = (async () => {
      await this.metadataTask;
      await this.stopFeed();
      controller.signal.throwIfAborted();
      if (!this.draining) await this.open(controller, false, next);
    })().catch((error) => {
      if (controller.signal.aborted) return;
      this.rotationDeadline = 0;
      if (error instanceof SpotRulesUnavailable) return;
      this.latch();
      this.options.sessionFault?.(error instanceof Error ? error.message : "Spot rotation could not be reconciled.");
    }).finally(() => { this.rotating = undefined; });
  }

  private latch(): void {
    try { this.ledger.saveControl("latched"); } catch { this.writeFailed = true; }
  }

  private async stopFeed(): Promise<void> {
    for (const detach of this.detach.splice(0)) detach();
    if (this.adapter) await this.adapter.stop();
    this.adapter = undefined;
    const stopped = await Promise.allSettled([...this.scopedFeeds].map(async ([symbol, scope]) => {
      scope.detach?.();
      await scope.adapter.stop();
      this.scopedFeeds.delete(symbol);
    }));
    const failure = stopped.find((item) => item.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
  }

  stop(emergency = false): Promise<void> {
    if (this.options.readOnly) return Promise.reject(new Error("Spot paper preview is read-only."));
    if (emergency) this.latch();
    if (this.stopping) return this.stopping;
    this.mode = "stopped";
    this.quarantined.clear();
    this.rotationDeadline = 0;
    this.controller?.abort();
    clearTimeout(this.refreshTimer);
    this.stopping = Promise.resolve().then(async () => {
      await this.charts.drain();
      await this.startup?.catch(() => undefined);
      await this.rotating;
      await this.metadataTask;
      await this.protectionTask;
      try { await this.stopFeed(); } catch (error) {
        this.teardownFailed = true;
        this.latch();
        throw error;
      }
      if (this.ledger.openCount > 0) {
        this.issue = "Open inventory is retained. Explicit recovery is required.";
        this.latch();
      }
      if (!this.writeFailed && !this.teardownFailed && this.ledger.account().control === "armed") this.ledger.saveControl("stopped");
      if (this.writeFailed) throw new Error("Spot ledger writes are blocked.");
    }).finally(() => { this.stopping = undefined; });
    return this.stopping;
  }

  reset(): void {
    if (!this.status.canReset) throw new Error("Reset requires a stopped, healthy Spot ledger without open inventory.");
    this.ledger.saveControl("stopped");
    this.issue = null;
  }

  async stopForProcessExit() {
    if (!this.options.readOnly) await this.stop();
    const status = this.status;
    return { state: status.latched || status.openPositions || this.writeFailed || this.teardownFailed ? "ERROR" : "STOPPED",
      reason: status.issue, unresolvedExecutionCount: status.openPositions };
  }

  projection(now: number, offset?: number, timeZone = "UTC"): TerminalProjection & { spot: NonNullable<TerminalProjection["spot"]> } {
    const account = this.ledger.account();
    let marked = new Decimal(0);
    let estimated = new Decimal(0);
    let missing = false;
    let missingEstimate = false;
    let stale = false;
    let reserved = new Decimal(0);
    let exitPending = 0;
    for (const position of this.ledger.openPositions()) {
      if (position.exitReason) exitPending++;
      const value = this.value(position, now);
      reserved = reserved.plus(position.costBasis);
      if (value.exposure === null) missing = true;
      else {
        marked = marked.plus(value.exposure);
        if (value.unrealizedPnl === null) missingEstimate = true;
        else estimated = estimated.plus(value.unrealizedPnl);
      }
      stale ||= value.freshness === "stale";
    }
    const equity = missing ? null : new Decimal(account.cash).plus(marked).toFixed();
    const unrealizedPnl = missing || missingEstimate ? null : estimated.toFixed();
    const freshness = missing ? "unavailable" : stale ? "stale" : "fresh";
    return {
      source: "spot-paper", asOf: now, spotControl: this.status,
      daily: this.ledger.dailyActivity(now, timeZone),
      openSummary: { count: this.ledger.openCount, exitPending, exposure: missing ? null : marked.toFixed() },
      total: { equity, unrealizedPnl, realizedPnl: account.realized, freshness },
      spot: { equity, unrealizedPnl, realizedPnl: account.realized, balance: account.cash, tradingFees: account.fees,
        fundingPnl: "0", availableMargin: null, freshness, reservedCapital: reserved.toFixed() },
      futures: null,
      positions: offset === undefined ? null : {
        total: this.ledger.count, offset, nextOffset: offset + TERMINAL_PAGE_SIZE < this.ledger.count ? offset + TERMINAL_PAGE_SIZE : null,
        rows: this.ledger.page(offset, TERMINAL_PAGE_SIZE).map((position) => this.value(position, now)),
      },
    };
  }

  availableCash() { return this.ledger.account().cash; }
  capitalContribution() { return this.ledger.capitalContribution(); }
  performance(now: number, timeZone = "UTC") { return this.ledger.performance(now, timeZone); }
  fills(offset: number) { return this.ledger.fills(offset); }

  async chart(id: string, interval: TerminalInterval, periods?: IndicatorPeriods): Promise<TerminalChart | null> {
    const signal = !this.options.readOnly && (this.mode === "running" || this.mode === "recovering" || this.mode === "monitoring")
      ? this.controller?.signal : undefined;
    if (id.startsWith("usdm-")) {
      const symbol = id.slice(5);
      const previous = this.charts.peek(symbol, interval, "usdm");
      const series = await this.charts.get(symbol, interval, Date.now(), signal, "usdm");
      return { positionId: id, instrumentId: terminalInstrumentId("usdm", symbol), interval, overlays: [],
        source: series ? "binance" : "unavailable", observedAt: series?.observedAt ?? null,
        candles: series?.candles ?? [], marketMark: series?.marketMark ?? null,
        indicators: summarizeIndicators(series?.candles ?? [], interval, Date.now(), series?.observedAt ?? null,
          series?.candles === previous?.candles ? "cached" : "live", periods) };
    }
    const position = this.ledger.position(Number(id.slice(5)));
    if (!position) return null;
    const symbol = position.symbol.replace("/", "");
    const instrumentId = terminalInstrumentId("spot", symbol);
    const overlays: TerminalChart["overlays"] = [
      { kind: "entry", price: position.entryPrice, time: position.enteredAt },
      { kind: "sl", price: position.stopLoss, time: position.enteredAt },
      { kind: "tp", price: position.takeProfit, time: position.enteredAt },
      ...this.ledger.exitMarkers(position.id, TERMINAL_FILL_MARKER_LIMIT),
    ];
    const previous = this.charts.peek(symbol, interval, "spot");
    const series = await this.charts.get(symbol, interval, Date.now(), this.markets.has(position.symbol) ? signal : undefined);
    return { positionId: id, instrumentId, interval, overlays, source: series ? "binance" : "unavailable",
      observedAt: series?.observedAt ?? null, candles: series?.candles ?? [],
      indicators: summarizeIndicators(series?.candles ?? [], interval, Date.now(), series?.observedAt ?? null,
        series?.candles === previous?.candles ? "cached" : "live", periods) };
  }

  marketChartCache(): BinanceChartData { return this.charts; }

  marketWatchPositions(): BinanceInstrumentId[] {
    return Array.from(this.ledger.openPositions(), ({ symbol }) => binanceInstrumentId("spot", symbol.replace("/", "")));
  }

  marketBook(symbol: string) {
    return (this.mode === "running" || this.mode === "recovering" || this.mode === "monitoring") && this.markets.has(symbol) &&
      this.manager.getConnectionState("binance", symbol) === "connected"
      ? this.manager.get("binance", symbol) : undefined;
  }

  private value(position: SpotPosition, now: number): TerminalPosition {
    const closed = position.exitedAt !== null;
    const mark = closed ? undefined : this.states.get(position.symbol)?.bid;
    const freshness = !mark ? "unavailable" : this.mode !== "stopped" && this.valueFresh(position.symbol, now) ? "fresh" : "stale";
    const value = mark?.value.mul(position.quantity);
    const market = this.markets.get(position.symbol);
    let estimated: string | null = null;
    if (market && value) {
      try {
        const fee = spotFee("sell", market, restoreBinanceSpotFee(position.fee, position.symbol),
          new Decimal(position.quantity), value);
        estimated = value.minus(position.costBasis).minus(fee.quoteValue).toFixed();
      } catch { /* A rounded fee can prevent a meaningful estimate for dust. */ }
    }
    return {
      id: `spot-${position.id}`, instrumentId: terminalInstrumentId("spot", position.symbol.replace("/", "")),
      product: "spot", symbol: position.symbol.replace("/", ""), side: "LONG", entry: position.entryPrice, mark: mark?.value.toFixed() ?? null,
      quantity: position.quantity, exposure: value?.toFixed() ?? null,
      unrealizedPnl: estimated,
      stopLoss: position.stopLoss, takeProfit: position.takeProfit, liquidationPrice: null, freshness,
      paper: { costBasis: position.costBasis, realizedPnl: position.realized, fees: position.fees, strategy: position.strategyName,
        state: closed ? "closed" : position.exitReason ? "exit pending" : "open", enteredAt: position.enteredAt, exitedAt: position.exitedAt,
        detail: closed ? position.exitReason : this.quarantined.has(position.id)
          ? `Residual quarantined · ${this.exitBlocked.get(position.symbol) ?? position.exitReason ?? "protected inventory"}`
          : this.exitBlocked.get(position.symbol) ?? position.exitReason },
    };
  }
}
