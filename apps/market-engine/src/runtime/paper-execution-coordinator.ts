import { Decimal } from "decimal.js";
import { describeScannerObservation, type ArbitrageOpportunity, type ArbitrageScanResult,
  type ScanQuoteObserver } from "../arbitrage/arbitrage-scanner.js";
import type { ExchangeId } from "../market/market-discovery.js";
import type { MappedMarket } from "../market/market-mapper.js";
import type { OrderBook } from "../orderbook/order-book.js";
import type { PaperTradeExecutor, PaperTradeExecutionResult } from "../portfolio/paper-trade-executor.js";
import type { PaperMarketEconomics } from "./paper-market-economics.js";

const DISCOVERY_INTERVAL_MS = 1_000;
const RECHECK_DELAY_MS = 250;
const RECHECK_DEADLINE_MS = 1_000;

export interface PaperMarketWatch {
  market: MappedMarket;
  venues: readonly ExchangeId[];
  books: readonly OrderBook[];
}

interface PendingCandidate {
  watch: PaperMarketWatch;
  buyExchange: ExchangeId;
  sellExchange: ExchangeId;
  quantity: string;
  buyObservedAt: number;
  sellObservedAt: number;
  queuedAt: number;
  signalGross: string;
}

interface CandidateTelemetry {
  symbol: string;
  buyExchange: ExchangeId;
  sellExchange: ExchangeId;
  quantity: string;
  detectedAt: number;
  estimatedNetProfit: string;
  estimatedFees: string;
  recheckedAt: number | null;
  recheckedNetProfit: string | null;
  recheckedFees: string | null;
  delayedSlippage: string | null;
}

export interface PaperAutomationStatus {
  state: "disabled" | "idle" | "watching" | "rechecking" | "paused";
  submissions: number;
  lastEstimatedNetProfit: string | null;
  lastOutcome: string | null;
}

interface CoordinatorDependencies {
  minNetProfit: string;
  submissionLimit?: number;
  canObserve: () => boolean;
  canSubmit: () => boolean;
  checkAdmission: PaperTradeExecutor["checkAdmission"];
  economics: PaperMarketEconomics;
  scan: (market: MappedMarket, venues: readonly ExchangeId[], onQuote?: ScanQuoteObserver, quantity?: string) => ArbitrageScanResult;
  execute: (candidate: ArbitrageOpportunity, market: MappedMarket) => PaperTradeExecutionResult;
}

function routeKey({ buyExchange, sellExchange, quantity }: ArbitrageOpportunity): string {
  return `${buyExchange}:${sellExchange}:${quantity}`;
}

export class PaperExecutionCoordinator {
  private readonly minimumNet: Decimal;
  private readonly dirty = new Set<PaperMarketWatch>();
  private readonly consumed = new Map<PaperMarketWatch, Set<string>>();
  private readonly detach: Array<() => void> = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: PendingCandidate | undefined;
  private nextDiscoveryAt = 0;
  private lastObservation: (ReturnType<typeof describeScannerObservation> & { stage: "discovery" | "recheck" }) | null = null;
  private lastCandidate: CandidateTelemetry | null = null;
  private status: PaperAutomationStatus = {
    state: "idle", submissions: 0, lastEstimatedNetProfit: null, lastOutcome: null,
  };

  constructor(private readonly dependencies: CoordinatorDependencies) {
    this.minimumNet = new Decimal(dependencies.minNetProfit);
  }

  start(watches: readonly PaperMarketWatch[]): void {
    this.stop();
    this.status = { state: "watching", submissions: 0, lastEstimatedNetProfit: null, lastOutcome: null };
    this.lastObservation = null;
    this.lastCandidate = null;
    this.dependencies.economics.reset();
    if (watches.length === 0) {
      this.pause("No enrolled USDT market has a scan size and two approved paper venues.");
      return;
    }
    this.nextDiscoveryAt = 0;
    for (const watch of watches) {
      const markDirty = () => {
        this.dirty.add(watch);
        this.schedule();
      };
      for (const book of watch.books) this.detach.push(book.onUpdate(markDirty));
      if (watch.books.every((book) => book.isValid())) markDirty();
    }
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.pending) this.status.lastOutcome = "Candidate canceled before the delayed recheck.";
    this.pending = undefined;
    this.dirty.clear();
    this.consumed.clear();
    for (const detach of this.detach.splice(0)) detach();
    this.status.state = "idle";
  }

  getStatus(): PaperAutomationStatus {
    return { ...this.status };
  }

  getTelemetry() {
    return { lastObservation: this.lastObservation, lastCandidate: this.lastCandidate };
  }

  getMarketEconomics(now: number, isVenueFresh: (exchange: ExchangeId) => boolean) {
    return this.dependencies.economics.getSnapshot(now, isVenueFresh);
  }

  private schedule(): void {
    if (this.timer || (!this.pending && this.dirty.size === 0)) return;
    const due = this.pending ? this.pending.queuedAt + RECHECK_DELAY_MS : this.nextDiscoveryAt;
    this.timer = setTimeout(() => this.tick(), Math.max(0, Math.ceil(due - performance.now())));
    this.timer.unref();
  }

  private tick(): void {
    this.timer = undefined;
    try {
      if (!this.dependencies.canObserve()) {
        this.pause("Paper admission is closed.");
        return;
      }
      const now = performance.now();
      if (this.pending) {
        if (now - this.pending.queuedAt >= RECHECK_DELAY_MS) this.recheck(this.pending, now);
      } else if (now >= this.nextDiscoveryAt) {
        const watch = this.dirty.values().next().value;
        if (watch) this.discover(watch, now);
      }
      this.schedule();
    } catch (error) {
      this.pause(`Paper coordinator failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private discover(watch: PaperMarketWatch, now: number): void {
    this.dirty.delete(watch);
    this.nextDiscoveryAt = now + DISCOVERY_INTERVAL_MS;
    const scan = this.scan(watch.market, watch.venues, "discovery");
    const candidates = scan.opportunities.filter((candidate) => this.eligible(watch, candidate));
    let used = this.consumed.get(watch);
    if (used) {
      for (const route of used) {
        if (!candidates.some((candidate) => routeKey(candidate) === route)) used.delete(route);
      }
    }
    let candidate: ArbitrageOpportunity | undefined;
    let bestNet: Decimal | undefined;
    let rejection: string | undefined;
    for (const item of candidates) {
      if (used?.has(routeKey(item))) continue;
      const admission = this.dependencies.checkAdmission(item, watch.market);
      if (!admission.allowed) {
        rejection ??= admission.reason;
        continue;
      }
      const net = new Decimal(item.result.netProfit);
      if (!candidate || !bestNet || net.gt(bestNet) || (net.eq(bestNet) && routeKey(item) < routeKey(candidate))) {
        candidate = item;
        bestNet = net;
      }
    }
    if (!candidate && rejection) this.status.lastOutcome = `Candidate rejected before recheck: ${rejection}`;
    if (!candidate) return;
    if (!used) {
      used = new Set();
      this.consumed.set(watch, used);
    }
    used.add(routeKey(candidate));
    this.status.state = "rechecking";
    this.status.lastEstimatedNetProfit = candidate.result.netProfit;
    this.status.lastOutcome = null;
    this.lastCandidate = { symbol: candidate.symbol, buyExchange: candidate.buyExchange, sellExchange: candidate.sellExchange,
      quantity: candidate.quantity, detectedAt: candidate.detectedAt, estimatedNetProfit: candidate.result.netProfit,
      estimatedFees: candidate.result.totalFees, recheckedAt: null, recheckedNetProfit: null, recheckedFees: null,
      delayedSlippage: null };
    this.pending = { watch, buyExchange: candidate.buyExchange, sellExchange: candidate.sellExchange,
      quantity: candidate.quantity, buyObservedAt: candidate.orderBooks.buy.observedAt,
      sellObservedAt: candidate.orderBooks.sell.observedAt, queuedAt: performance.now(), signalGross: candidate.result.grossProfit };
  }

  private recheck(pending: PendingCandidate, now: number): void {
    this.pending = undefined;
    this.status.state = "watching";
    if (now - pending.queuedAt > RECHECK_DEADLINE_MS) {
      this.status.lastOutcome = "Candidate expired before the delayed recheck.";
      return;
    }
    const { watch, buyExchange, sellExchange, quantity } = pending;
    const scan = this.scan(watch.market, [buyExchange, sellExchange], "recheck", quantity);
    const telemetry = this.lastCandidate;
    if (telemetry) telemetry.recheckedAt = this.lastObservation?.observedAt ?? null;
    const candidate = scan.opportunities.find((item) =>
      item.buyExchange === buyExchange && item.sellExchange === sellExchange && item.quantity === quantity && this.eligible(watch, item));
    if (!candidate) {
      this.status.lastOutcome = "Candidate lost profitability, fresh depth, or valid rules on recheck.";
      return;
    }
    const { buy, sell } = candidate.orderBooks;
    if (buy.observedAt < pending.buyObservedAt || sell.observedAt < pending.sellObservedAt ||
        (buy.observedAt === pending.buyObservedAt && sell.observedAt === pending.sellObservedAt)) {
      this.status.lastOutcome = "Recheck requires newer public book evidence.";
      return;
    }
    this.status.lastEstimatedNetProfit = candidate.result.netProfit;
    if (telemetry) {
      telemetry.recheckedNetProfit = candidate.result.netProfit;
      telemetry.recheckedFees = candidate.result.totalFees;
      telemetry.delayedSlippage = new Decimal(pending.signalGross).minus(candidate.result.grossProfit).toString();
    }
    if (!this.dependencies.canSubmit()) {
      this.pause("Paper admission is blocked. Review the engine and any existing exposure.");
      return;
    }
    const admission = this.dependencies.checkAdmission(candidate, watch.market);
    if (!admission.allowed) {
      this.status.lastOutcome = `Candidate rejected on recheck: ${admission.reason}`;
      return;
    }
    if (performance.now() - pending.queuedAt > RECHECK_DEADLINE_MS) {
      this.status.lastOutcome = "Candidate expired before submission.";
      return;
    }
    this.status.submissions++;
    const result = this.dependencies.execute(candidate, watch.market);
    if (result.success) {
      this.status.lastOutcome = "Guarded executor completed a paired paper fill.";
    } else if (!this.dependencies.canObserve() || ("unresolved" in result && result.unresolved)) {
      this.pause(result.reason);
      return;
    } else {
      this.status.lastOutcome = result.reason;
    }
    if (this.dependencies.submissionLimit !== undefined && this.status.submissions >= this.dependencies.submissionLimit) {
      this.pause(`Trial submission limit reached. ${this.status.lastOutcome}`);
    }
  }

  private scan(market: MappedMarket, venues: readonly ExchangeId[], stage: "discovery" | "recheck", quantity?: string) {
    const observedAt = Date.now();
    const onQuote = this.dependencies.economics.observeScan(market, venues, observedAt);
    const result = this.dependencies.scan(market, venues, onQuote, quantity);
    this.lastObservation = { ...describeScannerObservation(result, observedAt, market.symbol), stage };
    return result;
  }

  private eligible(watch: PaperMarketWatch, candidate: ArbitrageOpportunity): boolean {
    return candidate.symbol === watch.market.symbol && candidate.buyExchange !== candidate.sellExchange &&
      watch.venues.includes(candidate.buyExchange) && watch.venues.includes(candidate.sellExchange) &&
      candidate.executionReady === false && candidate.tradingRulesComplete && candidate.result.profitable &&
      new Decimal(candidate.result.netProfit).gte(this.minimumNet);
  }

  private pause(reason: string): void {
    this.stop();
    this.status.state = "paused";
    this.status.lastOutcome = reason;
  }
}
