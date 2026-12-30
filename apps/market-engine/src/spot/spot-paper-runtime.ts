import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import { TERMINAL_FILL_MARKER_LIMIT, TERMINAL_PAGE_SIZE, terminalInstrumentId, type TerminalChart,
  type TerminalInterval, type TerminalOpportunity, type TerminalPosition, type TerminalProjection } from "@arbix/shared-types";
import { BinanceOrderBookClient } from "../adapters/binance/binance-orderbook-client.js";
import type { SpotFeeLookup } from "../config/spot-fee-config.js";
import { restoreBinanceSpotFee } from "../config/spot-fee-config.js";
import { fetchBinanceMarkets, type SpotMarket } from "../market/market-discovery.js";
import { canReplaceMarketRules, MARKET_METADATA_MAX_AGE_MS, MARKET_METADATA_REFRESH_MS } from "../market/market-rule-metadata.js";
import { orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import type { PriceLevel } from "../orderbook/order-book.js";
import { maximumSpotEntryLoss as maximumEntryLoss, planSpotEntry, priceSpotFill, spotFee } from "./spot-paper-pricing.js";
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

const watchLimit = 2;
const bookAge = 2_000;
const sampleInterval = 1_000;
const sampleWindow = 12;
const minimumSamples = 8;

class SpotRulesUnavailable extends Error {}

interface SpotFeed {
  start(): void;
  stop(): Promise<void>;
  reconnectStale?(symbol: string): boolean;
  diagnostic?(symbol: string): string | undefined;
}
interface SpotOptions {
  readOnly: boolean;
  automation: boolean;
  symbols: readonly string[];
  fees: SpotFeeLookup;
  strategies: SpotStrategyRegistry;
  manager?: typeof orderBookManager;
  discover?: typeof fetchBinanceMarkets;
  selectSymbols?: () => readonly string[];
  continuousRules?: () => { markets: readonly SpotMarket[]; observedAt: number } | undefined;
  admissionEvidence?: (item: PaperAdmissionEvidence) => void;
  feed?: (markets: readonly SpotMarket[]) => SpotFeed;
  resourceAvailable?: () => boolean;
  chartData?: BinanceChartData;
  entryGuard?: (exposure: string, loss: string, now: number) => string | null;
  operatorGuard?: (input: Parameters<import("../portfolio/paper-operator-settings.js").PaperOperatorSettings["entryGate"]>[0]) => string | null;
  exitProtection?: (now: number) => boolean;
  onSample?: (now: number) => void;
  researchEntries?: ResearchWorkspace["approvedSpot"];
  guardedResearch?: () => { receipt: string; sha256: string } | undefined;
  integratedResearch?: boolean;
  researchManaged?: ResearchWorkspace["managesSpot"];
  researchDecision?: (key: string, id: BinanceInstrumentId, now: number, interval: TerminalInterval) => ReturnType<ResearchWorkspace["paperDecision"]>;
  sessionEntry?: (now: number) => string | null;
  sessionFault?: (reason: string) => void;
  onEntry?: () => void;
  trailingStop?: (position: TerminalPosition, now: number) => string | null;
}
interface MarketState {
  rules: SpotMarket;
  samples: Decimal[];
  sampled: number;
  processed: number | null;
  sampleCount?: number;
  bid?: { value: Decimal; time: number };
}

export class SpotPaperRuntime {
  private readonly manager;
  private readonly charts;
  private readonly states = new Map<string, MarketState>();
  private readonly markets = new Map<string, SpotMarket>();
  private readonly detach: (() => void)[] = [];
  private controller?: AbortController;
  private adapter?: SpotFeed;
  private startup?: Promise<void>;
  private stopping?: Promise<void>;
  private metadataTask?: Promise<void>;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private rulesAt = 0;
  private sessionId = "";
  private mode: "stopped" | "starting" | "running" | "recovering" = "stopped";
  private issue: string | null = null;
  private writeFailed = false;
  private teardownFailed = false;
  private draining = false;
  private enrolled: readonly string[] = [];
  private rotating?: Promise<void>;
  private rotationDeadline = 0;
  private readonly nudged = new Set<string>();
  private readonly exitBlocked = new Map<string, string>();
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
      canRecover: stopped && !this.options.readOnly && control !== "stopped" && this.ledger.openCount > 0 && !this.writeFailed && !this.teardownFailed,
      canReset: stopped && !this.options.readOnly && control !== "stopped" && this.ledger.openCount === 0 && !this.writeFailed && !this.teardownFailed,
      openPositions: this.ledger.openCount };
  }
  researchEvidenceTotals() { return { ...this.ledger.closedResults(), dustBtc: this.ledger.researchDust }; }
  sessionCloses(start: number) { return this.ledger.sessionCloses(start); }

  start(recover = false): Promise<void> {
    const status = this.status;
    if (recover ? !status.canRecover : !status.canStart) return Promise.reject(new Error("Spot paper Start is blocked by lifecycle or recovery state."));
    this.mode = "starting";
    this.draining = false;
    this.issue = null;
    const controller = new AbortController();
    this.controller = controller;
    this.startup = this.open(controller, recover);
    return this.startup;
  }

  private async open(controller: AbortController, recover: boolean, scope?: readonly string[]): Promise<void> {
    try {
      const { signal } = controller;
      const snapshot = !recover ? this.options.continuousRules?.() : undefined;
      if (!recover && this.options.continuousRules && (!snapshot || !this.freshRules(Date.now(), snapshot.observedAt))) {
        throw new SpotRulesUnavailable("Binance Spot /api/v3/exchangeInfo catalogue is unavailable or expired.");
      }
      const catalog = snapshot?.markets ?? await (this.options.discover ?? fetchBinanceMarkets)(signal);
      signal.throwIfAborted();
      if (this.rotating && this.draining) return;
      this.enrolled = scope ?? this.options.selectSymbols?.() ?? this.options.symbols;
      const wanted = recover ? new Set([...this.ledger.openPositions()].map(({ symbol }) => symbol))
        : new Set(this.enrolled.map((asset) => `${asset}/USDT`));
      const selected = catalog.filter((market) => wanted.has(market.symbol) && market.exchange === "binance" &&
        market.quoteAsset === "USDT" && market.symbol === `${market.baseAsset}/USDT` && market.exchangeSymbol === `${market.baseAsset}USDT` &&
        market.priceTickSize && market.minNotional && market.minQuantity && market.quantityStepSize && canReplaceMarketRules(market, market) &&
        (recover ? this.ledger.get(market.symbol) : this.options.fees("binance", market.symbol)));
      if (!selected.length || selected.length > watchLimit || new Set(selected.map(({ symbol }) => symbol)).size !== selected.length ||
          (recover || this.options.sessionEntry) && selected.length !== wanted.size) {
        throw new SpotRulesUnavailable("No complete, uniquely scoped Binance Spot rules and fees for the paper watchlist.");
      }
      this.rulesAt = snapshot?.observedAt ?? Date.now();
      this.sessionId = randomUUID();
      this.markets.clear(); this.states.clear(); this.watch.clear(); this.exitBlocked.clear(); this.nudged.clear();
      for (const market of selected) {
        this.markets.set(market.symbol, market);
        this.states.set(market.symbol, { rules: market, samples: [], sampled: 0, processed: null });
      }
      this.ledger.saveControl(recover ? "latched" : "armed");
      const feed = this.options.feed ?? ((markets) => new BinanceOrderBookClient([...markets]));
      this.adapter = feed(selected);
      for (const { symbol } of selected) {
        const book = this.manager.get("binance", symbol);
        if (!book) throw new Error(`Missing shared Binance order book for ${symbol}.`);
        this.detach.push(book.onUpdate(() => this.onBook(symbol)));
        if (this.options.sessionFault && !this.options.continuousRules) this.detach.push(this.manager.onConnectionLost("binance", symbol,
          () => this.options.sessionFault?.(`Binance Spot ${symbol} lost synchronized depth.`)));
      }
      this.mode = recover ? "recovering" : "running";
      this.adapter.start();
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

  private scheduleRefresh(signal: AbortSignal): void {
    this.refreshTimer = setTimeout(() => {
      this.metadataTask = this.refreshRules(signal).finally(() => {
        if (!signal.aborted && !this.rotating) this.scheduleRefresh(signal);
      });
    }, MARKET_METADATA_REFRESH_MS);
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
    if (this.mode !== "running" && this.mode !== "recovering") return;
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
    state.bid = { value: bid, time: observed };
    const market = this.markets.get(symbol);
    const update = book.getUpdateId();
    if (state.processed === update) return;
    const watch = (side: TerminalOpportunity["side"], price: string | null, strategy: string, evidence: string | null, reason: string,
      stopLoss?: string, takeProfit?: string, signalExpiry?: number) => {
      this.watch.set(symbol, { instrumentId: terminalInstrumentId("spot", symbol.replace("/", "")), side,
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
        if (sample && !position.exitReason && !this.draining && this.mode === "running" && market &&
            this.freshRules(now)) {
          const proposal = this.options.trailingStop?.(this.value(position, now), now);
          if (proposal && bid.gt(proposal) && new Decimal(proposal).mod(market.priceTickSize!).isZero()) {
            position = this.ledger.tightenStop(position, proposal);
          }
        }
        if (sample || !this.watch.has(symbol)) watch("SELL", position.stopLoss, position.strategyName, "Persisted stop-loss",
          position.exitReason ?? "Waiting for a protected exit.", position.stopLoss, position.takeProfit);
        const strategy = this.options.strategies.get(position.strategyId, position.strategyVersion);
        let reason = position.exitReason;
        if (this.mode === "recovering") reason ??= "operator recovery";
        if (this.draining) reason ??= "session drain";
        if (this.options.exitProtection?.(now)) reason ??= "portfolio maximum loss";
        if (bid.lte(position.stopLoss)) reason ??= "hard stop-loss";
        if (bid.gte(position.takeProfit)) reason ??= "take-profit";
        if (now >= position.expiresAt) reason ??= "maximum holding time";
        if (!reason && position.researchInterval && position.strategyId.startsWith("research:") &&
            this.options.researchDecision?.(position.strategyId.slice(9), terminalInstrumentId("spot", symbol.replace("/", "")),
              now, position.researchInterval) === "exit") {
          reason = "research strategy invalidated";
        }
        if (features && !reason && strategy) {
          try { if (!strategy.hold(Object.freeze(features))) reason = "strategy exit"; } catch { this.issue = "Spot strategy evaluation failed."; }
        }
        if (reason) {
          state.processed = update;
          const protectedPosition = this.ledger.requestExit(position, reason);
          if (!market || !this.freshRules(now)) {
            this.exitBlocked.set(symbol, "exit blocked · trading rules unavailable");
            return;
          }
          const fee = restoreBinanceSpotFee(protectedPosition.fee, symbol);
          const levels = bids ?? book.getBids(12);
          const fill = priceSpotFill("sell", market, fee, levels, new Decimal(protectedPosition.quantity));
          if (!fill) {
            this.exitBlocked.set(symbol, "exit blocked · depth or sellable lot");
            return;
          }
          this.ledger.exit(protectedPosition, { side: "sell", quantity: fill.quantity.toFixed(), notional: fill.notional.toFixed(),
            fee: fill.fee, time: now, update, session: this.sessionId, reason,
            ...(this.options.guardedResearch && { proof: { bookObservedAt: observed, market, levels, partial: fill.partial } }),
          }, this.options.guardedResearch && sharedQuantityGrid([market])?.step);
          this.exitBlocked.delete(symbol);
        }
        return;
      }
      if ((state.sampleCount ?? 0) < minimumSamples || !market || this.mode !== "running" || this.draining || !this.options.automation ||
          !this.options.resourceAvailable?.() || !this.freshRules(now)) return;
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
      const instrumentId = terminalInstrumentId("spot", symbol.replace("/", ""));
      const researchEntries = this.options.researchEntries?.(instrumentId, now) ?? [];
      const reviewed = researchEntries.map((item) => {
        const rule = strategyDefinition(item.strategy);
        return { id: `research:${item.strategy}@${rule.version}`, version: rule.version, name: rule.label, limit: item.price,
          researchAt: item.confirmedAt, researchInterval: item.interval, signalEvidence: item.evidence, signalExpiry: item.expiresAt,
          structuralStop: item.structuralStop,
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
          structuralStop: "structuralStop" in strategy ? strategy.structuralStop : undefined,
          adaptive: Boolean(this.options.continuousRules) && "researchAt" in strategy,
          ...(this.options.guardedResearch && { dustAllowed: (remaining, step) => this.ledger.canRetainDust(remaining, step) }),
        });
        const observeAdmission = (outcome: string) => {
          if (this.options.admissionEvidence && "researchAt" in strategy) {
            this.options.admissionEvidence({ product: "spot", instrument: instrumentId, strategy: strategy.id,
              confirmation: strategy.researchAt, at: now, reason: outcome,
              detail: () => ({ interval: strategy.researchInterval, evidence: strategy.signalEvidence.slice(0, 3600), expiresAt: signalExpiry,
                bookAt: observed, update, conditional, available: available.toFixed(), asks: levels, bids, fee: fee.record, sizingRejections,
                attempts: attempts.map((item) => ({ quantity: item.fill.quantity, inventory: item.quantity, average: item.fill.average,
                  entryCost: item.fill.input, stop: item.stop, target: item.target, currentExit: item.currentExit,
                  targetExit: item.targetExit, stressExit: item.stressExit, buyFee: item.fill.fee,
                  net: item.net, stress: item.stress, roundTrip: item.roundTrip, reason: item.reason })) }),
            });
          }
        };
        if (!plan) {
          const last = attempts.at(-1);
          const rejection = reason ?? "No legal Spot size.";
          watch("BUY", last ? conditional : null, strategy.name, evidence, rejection, last?.stop.toFixed(), last?.target.toFixed(), signalExpiry);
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
        const gate = this.options.sessionEntry?.(now) ?? this.options.entryGuard?.(entryCost, loss, now) ?? this.options.operatorGuard?.({
          product: "spot", id: instrumentId, strategy: strategy.id, now, observedAt: observed,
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
          enteredAt: now, expiresAt: now + strategy.risk.maxHoldMs, exitedAt: null, exitReason: null,
          ...("researchAt" in strategy && { researchAt: strategy.researchAt, researchInterval: strategy.researchInterval }),
          ...(receipt && "researchAt" in strategy && { guardedResearch: { ...receipt, conditionalPrice: strategy.limit, evidence: strategy.signalEvidence } }),
        }, { side: "buy", quantity: fill.quantity.toFixed(), notional: fill.notional.toFixed(), fee: fill.fee,
          time: now, update, session: this.sessionId, reason: fill.partial ? "partial entry IOC" : "strategy entry",
          ...(receipt && { proof: { bookObservedAt: observed, market, levels, partial: fill.partial } }) },
        exposure.plus(Decimal.max(entryCost, quantity.mul(bid))));
        this.options.onEntry?.();
        observeAdmission("Paper entry settled.");
        watch("BUY", null, strategy.name, evidence, "Paper entry settled. See Positions for protection levels.");
        break;
      }
    } catch (error) {
      this.issue = error instanceof Error ? error.message : "Spot processing failed.";
      this.writeFailed = true;
      // Leave the durable armed marker if the latch cannot be written.
      this.latch();
      void this.stop().catch(() => undefined);
      this.options.sessionFault?.(this.issue);
    } finally {
      if (sample) this.options.onSample?.(now);
    }
  }

  availableRisk(now: number) {
    let gross = new Decimal(0);
    let loss = new Decimal(0);
    let marked = new Decimal(0);
    for (const position of this.ledger.openPositions()) {
      const row = this.value(position, now);
      if (row.freshness !== "fresh" || row.exposure === null) return { gross: null, loss: null, equity: null,
        realized: this.ledger.account().realized, blocked: true };
      gross = gross.plus(Decimal.max(position.costBasis, row.exposure));
      marked = marked.plus(row.exposure);
      loss = loss.plus(maximumEntryLoss);
    }
    const account = this.ledger.account();
    return { gross: gross.toFixed(), loss: loss.toFixed(), equity: marked.plus(account.cash).toFixed(),
      realized: account.realized, blocked: this.status.latched || this.mode === "recovering" };
  }

  journal(now: number) {
    return { budget: this.ledger.account().budget, count: this.ledger.count, recent: this.ledger.recent(),
      open: [...this.ledger.openPositions()].slice(0, TERMINAL_PAGE_SIZE).map((position) => this.value(position, now)),
      watchlist: [...this.watch.values()].map((item) => {
        const reason = this.mode === "stopped" ? "Spot engine stopped."
          : item.side === "BUY" && this.draining ? "Spot session closed to new entries."
          : item.expiresAt !== undefined && now >= item.expiresAt ? "Spot market evidence expired." : null;
        return reason ? { ...item, reason, entryLevel: null, stopLoss: null, takeProfit: null } : item;
      }) };
  }

  sessionInstruments(): BinanceInstrumentId[] {
    const symbols = this.mode === "stopped" ? this.options.symbols : this.enrolled;
    return symbols.map((symbol) => binanceInstrumentId("spot", `${symbol}USDT`));
  }

  sessionReady(now: number): boolean {
    if (this.mode !== "running" || this.writeFailed || !this.freshRules(now)) return false;
    return this.enrolled.length > 0 && this.enrolled.every((asset) => this.markets.has(`${asset}/USDT`) && this.freshBook(`${asset}/USDT`, now));
  }

  private freshRules(now: number, observedAt = this.rulesAt): boolean {
    return observedAt > 0 && observedAt <= now && now - observedAt < MARKET_METADATA_MAX_AGE_MS;
  }

  private freshBook(symbol: string, now: number): boolean {
    const book = this.manager.get("binance", symbol);
    const observed = book?.getLastUpdatedAt() ?? 0;
    return !!book?.isValid() && this.manager.getConnectionState("binance", symbol) === "connected" &&
      observed > 0 && observed <= now && now - observed <= bookAge;
  }

  marketIssue(now: number): string {
    if (this.mode === "starting") return this.issue ?? "Waiting for rotated Binance Spot rules and synchronized depth.";
    if (!this.freshRules(now)) return "Binance Spot /api/v3/exchangeInfo catalogue unavailable or expired.";
    const asset = this.enrolled.find((base) => this.failedMarket(base, now));
    if (!asset) return this.issue ?? "Spot market data unavailable.";
    const symbol = `${asset}/USDT`;
    if (!this.markets.has(symbol)) return `Binance Spot /api/v3/exchangeInfo no longer supplies complete rules for ${symbol}.`;
    const status = this.manager.getConnectionState("binance", symbol) ?? "unregistered";
    const last = this.manager.get("binance", symbol)?.getLastUpdatedAt() ?? 0;
    return `Binance Spot ${symbol} depth unavailable (WebSocket ${status}, last book ${last > 0 ? new Date(last).toISOString() : "unavailable"}). ${this.adapter?.diagnostic?.(symbol) ?? ""}`.trim();
  }

  failedMarket(asset: string, now: number): boolean {
    const symbol = `${asset}/USDT`;
    return this.enrolled.includes(asset) && (!this.markets.has(symbol) || !this.freshBook(symbol, now));
  }

  resyncMarket(now: number): void {
    if (this.mode !== "running" || this.status.latched || this.teardownFailed || this.writeFailed) return;
    for (const asset of this.enrolled) {
      const symbol = `${asset}/USDT`;
      if (this.freshBook(symbol, now)) this.nudged.delete(symbol);
      else if (!this.nudged.has(symbol) && this.adapter?.reconnectStale?.(symbol)) this.nudged.add(symbol);
    }
  }

  sessionDrain(): void { this.draining = true; }

  observationRecovering(now: number): boolean {
    return now < this.rotationDeadline && !this.ledger.openCount && !this.status.latched && !this.teardownFailed;
  }

  rotateFlat(next: readonly string[]): Promise<void> {
    const controller = this.controller;
    if (!controller || controller.signal.aborted || this.mode !== "running" || this.draining || this.rotating || this.ledger.openCount ||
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
  }

  stop(emergency = false): Promise<void> {
    if (this.options.readOnly) return Promise.reject(new Error("Spot paper preview is read-only."));
    if (emergency) this.latch();
    if (this.stopping) return this.stopping;
    this.mode = "stopped";
    this.rotationDeadline = 0;
    this.controller?.abort();
    clearTimeout(this.refreshTimer);
    this.stopping = Promise.resolve().then(async () => {
      await this.charts.drain();
      await this.startup?.catch(() => undefined);
      await this.rotating;
      await this.metadataTask;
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

  projection(now: number, offset?: number): TerminalProjection & { spot: NonNullable<TerminalProjection["spot"]> } {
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
      daily: this.ledger.dailyActivity(now),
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
  performance(now: number) { return this.ledger.performance(now); }
  fills(offset: number) { return this.ledger.fills(offset); }

  async chart(id: string, interval: TerminalInterval, periods?: IndicatorPeriods): Promise<TerminalChart | null> {
    const signal = !this.options.readOnly && (this.mode === "running" || this.mode === "recovering")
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
    return (this.mode === "running" || this.mode === "recovering") && this.markets.has(symbol) &&
      this.manager.getConnectionState("binance", symbol) === "connected"
      ? this.manager.get("binance", symbol) : undefined;
  }

  private value(position: SpotPosition, now: number): TerminalPosition {
    const closed = position.exitedAt !== null;
    const mark = closed ? undefined : this.states.get(position.symbol)?.bid;
    const freshness = !mark ? "unavailable" : this.mode === "stopped" || now - mark.time > bookAge ||
      this.manager.getConnectionState("binance", position.symbol) !== "connected" ? "stale" : "fresh";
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
        detail: this.exitBlocked.get(position.symbol) ?? position.exitReason },
    };
  }
}
