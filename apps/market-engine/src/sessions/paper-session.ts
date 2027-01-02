import { randomUUID } from "node:crypto";
import type { DecisionSessionIdentity, TerminalPaperControl, TerminalProduct, TradingSessionView } from "@arbix/shared-types";
import { Decimal } from "decimal.js";
import type { ProfitDecisionSession } from "../portfolio/paper-profit-management.js";

interface Product {
  readonly status: TerminalPaperControl;
  start(recovery?: boolean): void | Promise<void>;
  resumeMonitoring?(): void | Promise<void>;
  stop(emergency?: boolean): Promise<void>;
  reset(): void;
  sessionDrain(reason?: PaperDrainReason): void;
  managePositions?(): void;
  sessionReady(now: number): boolean;
  observationRecovering?(now: number): boolean;
  marketIssue?(now: number): string;
  resyncMarket?(now: number): void;
  protectingOpenPositions?(): boolean;
  lastEntryAt?(): number;
}

export type PaperDrainReason = "session drain" | "management deadline" | "operator recovery" | "resource protection" | "portfolio maximum loss";
type SessionPurpose = "entry" | "drain" | "monitor";

const preflightMs = 30_000;
const continuousPreflightMs = 60_000;
const drainMs = 60_000;
const cadence = 1_000;
const screenCadence = 5_000;
const marketRecoveryMs = 40_000;
const marketFailoverMs = 30_000;

interface ResearchSessionOptions {
  maxMinutes: number;
  maxEntries: number;
  prepare: (signal: AbortSignal) => Promise<void>;
  evidenceTotals: () => { closed: number; net: string; dustBtc: string };
  integrated?: boolean;
}

interface ContinuousSessionOptions {
  experimental?: boolean;
  persistentRecovery?: boolean;
  settled?: (from: number) => Iterable<string>;
  refresh: (signal: AbortSignal) => Promise<void>;
  select: (now: number) => { spot: boolean; futures: boolean; issue?: string };
  futuresActivationBlocker?: (now: number) => string | null;
  failoverSpot?: (now: number) => boolean;
  diagnostics?: (now: number) => string[];
  connectivity?: (at: number, reason: string, issue?: string) => void;
  protect?: (signal: AbortSignal) => Promise<void>;
  lifecycle?: (at: number, summary: string, detail: Record<string, unknown>) => void;
  auditResidualAnalysis?: (at: number) => void;
  authorizeResidualQuarantine?: (at: number, session: () => ProfitDecisionSession) => void;
}

function limit(value: unknown, name: string, maximum: number): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`Invalid ${name}. Enter a whole number from 1 to ${maximum}.`);
  }
  return value;
}

export class PaperSession {
  private readonly products: readonly Product[];
  private phase: TradingSessionView["state"] = "STOPPED";
  private startedAt: number | null = null;
  private decisionSession: number | null = null;
  private identity: DecisionSessionIdentity | null = null;
  private endsAt: number | null = null;
  private maxTrades: number | null = null;
  private entries = 0;
  private entriesPaused = false;
  private issue: string | null = null;
  private deadline = 0;
  private nextScreen = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private startup?: Promise<void>;
  private stopping?: Promise<void>;
  private screening?: Promise<void>;
  private marketReady = false;
  private preparing?: AbortController;
  private continuousRun?: AbortController;
  private residualRun?: AbortController;
  private activeProducts: readonly Product[];
  private marketRecovery?: { until: number; failedOver: boolean; reason: string };
  private nextRecoveryAt = 0;
  private recoveryAttempts = 0;
  private futuresWarmupUntil?: number;
  private nextFuturesActivation = 0;
  private futuresParkedIssue?: string;
  private spotOnlyRecoverySession = false;
  private managementMinutes: number | null = null;
  private entryCutoffAt?: number;
  private managementEndsAt?: number;
  private managementRun?: AbortController;
  private boundedDrain = false;
  private lastEntryAt = 0;
  private settledCache?: { entries: number; open: number; stats: NonNullable<TradingSessionView["settled"]> };

  constructor(private readonly spot: Product | undefined, private readonly futures: Product | undefined, private readonly preflight: (at: number) => string | null,
    private readonly screen: () => Promise<void>, private readonly clock = Date.now, private readonly research?: ResearchSessionOptions,
    private readonly operator?: { limits: () => NonNullable<TradingSessionView["limits"]>; risk: (at: number, waitingForMarket: boolean) => string | null;
      entryPacing?: () => { maxOpen: number; cooldownMs: number } },
    private readonly capacity?: () => string | null, private readonly continuous?: ContinuousSessionOptions,
    private readonly audit?: (session: DecisionSessionIdentity) => void) {
    this.products = [spot, futures].filter((product): product is Product => product !== undefined);
    this.activeProducts = this.products;
  }

  get publicSignal() {
    const signal = this.phase === "MONITORING" ? this.residualRun?.signal : this.phase === "RUNNING" ? this.continuousRun?.signal : undefined;
    return signal?.aborted ? undefined : signal;
  }
  get auditSession() { return this.decisionSession; }
  get auditId() { return this.identity?.id ?? null; }

  private registerSession(startedAt: number, mode: DecisionSessionIdentity["mode"]) {
    const identity = { id: randomUUID(), startedAt, mode };
    try { this.audit?.(identity); }
    catch (error) {
      if (mode !== "recovery") throw error;
      console.warn("Paper recovery session identity could not be recorded in the timeline index.");
    }
    this.identity = identity;
    this.decisionSession = startedAt;
  }
  get entryMarketReady() {
    const at = this.clock();
    return this.phase === "RUNNING" && (this.endsAt === null || at < this.endsAt) && this.marketReady && !this.marketRecovery &&
      this.activeProducts.every((product) => product.sessionReady(at));
  }

  snapshot(): TradingSessionView {
    const openPositions = this.products.reduce((count, product) => count + product.status.openPositions, 0);
    const detected = this.products.find((product) => product.status.latched || product.status.openPositions > 0);
    const state = (this.phase === "STOPPED" || this.phase === "SAFE_TO_EXIT") && detected ? "RECOVERY_REQUIRED" : this.phase;
    const recovery = state === "RECOVERY_REQUIRED" && !this.stopping && !this.startup;
    const monitorOnly = state === "MONITORING" && !this.startup && !this.stopping;
    const exposed = this.products.filter((product) => product.status.openPositions > 0);
    const residualReviewReady = monitorOnly && exposed.length === 1 && exposed[0] === this.spot &&
      this.spot?.status.latched === true && this.spot.sessionReady(this.clock());
    const flatFutures = !this.futures || (this.futures.status.mode === "stopped" &&
      !this.futures.status.openPositions && !this.futures.status.latched);
    if (this.startedAt !== null && this.continuous?.settled &&
        (this.settledCache?.entries !== this.entries || this.settledCache.open !== openPositions)) {
      const stats = { completed: 0, wins: 0, losses: 0, net: "0" };
      let net = new Decimal(0);
      for (const value of this.continuous.settled(this.startedAt)) {
        const pnl = new Decimal(value);
        net = net.plus(pnl);
        stats.completed++;
        if (pnl.gt(0)) stats.wins++;
        if (pnl.lt(0)) stats.losses++;
      }
      stats.net = net.toFixed();
      this.settledCache = { entries: this.entries, open: openPositions, stats };
    }
    const catalogueIssues = state === "RUNNING" ? this.continuous?.diagnostics?.(this.clock()) : undefined;
    const advisory = state === "RUNNING" || state === "MANAGING_POSITIONS" ? (state === "RUNNING" ? this.marketRecovery?.reason : undefined) ??
      this.activeProducts.find((product) => product.protectingOpenPositions?.() && !product.sessionReady(this.clock()))?.status.issue ??
      catalogueIssues?.join(" ") : null;
    const marketState = this.continuous?.persistentRecovery && (state === "PREFLIGHT" || state === "RUNNING") ?
      state === "PREFLIGHT" ? "WAITING_FOR_MARKET_DATA" : this.entryMarketReady ? "RUNNING" : "RECONNECTING" : undefined;
    return { state, ...(marketState && { marketState }), openPositions, issue: (advisory || this.issue) ??
      (state === "RUNNING" ? this.futuresParkedIssue ?? null : state === "RECOVERY_REQUIRED" ? detected?.status.issue ?? "Explicit reconciliation is required." : null),
      startedAt: this.startedAt, endsAt: this.endsAt, maxTrades: this.maxTrades, entries: this.entries,
      entriesPaused: state === "RUNNING" && this.entriesPaused,
      ...(this.entryCutoffAt !== undefined && { entryCutoffAt: this.entryCutoffAt }),
      ...(this.managementEndsAt !== undefined && { managementEndsAt: this.managementEndsAt }),
      liveEnabled: false, marketReady: state === "MONITORING" || state === "MANAGING_POSITIONS" ? !this.startup && exposed.length > 0 &&
        exposed.every((product) => product.sessionReady(this.clock())) : this.entryMarketReady,
      ...(this.continuous && { continuous: true, ...(this.continuous.experimental && { experimental: true }) }),
      ...(this.settledCache && { settled: this.settledCache.stats }),
      ...(this.operator && { limits: this.operator.limits() }),
      ...(this.research && { research: { maxMinutes: this.research.maxMinutes, maxEntries: this.research.maxEntries,
        ...this.research.evidenceTotals(), ...(this.research.integrated && { integrated: true }) } }),
      canResumeMonitoring: recovery && exposed.length > 0 && exposed.every((product) => product.status.canRecover && !!product.resumeMonitoring),
      ...(this.continuous?.auditResidualAnalysis && { residualAnalysis: this.residualRun !== undefined,
        canStartResidualAnalysis: residualReviewReady && !this.residualRun }),
      ...(this.continuous?.authorizeResidualQuarantine && { canAuthorizeResidualQuarantine: residualReviewReady && flatFutures &&
        this.spot?.status.automation === true, quarantinedPositions: this.spot?.status.quarantinedPositions ?? 0 }),
      canRecover: exposed.length > 0 && (recovery && exposed.every((product) => product.status.canRecover) ||
        monitorOnly && exposed.every((product) => product.status.mode === "monitoring")),
      canReset: recovery && openPositions === 0 && this.products.every(({ status }) => status.canStart || status.canReset ||
        !!this.continuous && status.mode === "stopped" && !status.latched) };
  }

  canEditPolicy(): boolean {
    return !this.startup && !this.stopping && !this.screening && ["STOPPED", "SAFE_TO_EXIT"].includes(this.snapshot().state) &&
        this.products.every(({ status }) => (status.canStart || !!this.continuous && status.mode === "stopped" && !status.latched) && status.openPositions === 0);
  }

  start(body: unknown): TradingSessionView {
    if (!this.products.length || this.startup || this.stopping ||
        !["STOPPED", "SAFE_TO_EXIT"].includes(this.snapshot().state) || !this.continuous && this.products.some((product) => !product.status.canStart)) {
      throw new Error("Session Start requires healthy, stopped, flat paper ledgers.");
    }
    if (typeof body !== "object" || !body || Array.isArray(body)) throw new Error("Supply a session configuration object.");
    const data = body as Record<string, unknown>;
    if (Object.keys(data).some((key) => key !== "durationMinutes" && key !== "maxTrades" && key !== "managementMinutes")) throw new Error("Unknown paper session option.");
    const limits = this.operator?.limits();
    const minutes = limit(data.durationMinutes, "session duration in minutes", Math.min(this.research?.maxMinutes ?? 480, limits?.maxMinutes ?? 480));
    const trades = limit(data.maxTrades, "maximum entry count", Math.min(this.research?.maxEntries ?? 1000, limits?.maxEntries ?? 1000));
    if (this.continuous && minutes !== null && ![30, 60, 120].includes(minutes)) {
      throw new Error("Choose 30, 60, 120 minutes or manual Stop.");
    }
    if (this.research && (minutes === null || trades === null)) throw new Error("Guarded research requires an explicit duration and entry limit.");
    const managementMinutes = limit(data.managementMinutes, "position management duration in minutes", 15);
    if (managementMinutes !== null && (!this.continuous?.experimental || (minutes ?? limits?.maxMinutes ?? trades ?? limits?.maxEntries) == null)) {
      throw new Error("Position management requires continuous guarded paper research with a timed or entry-count cutoff.");
    }
    const now = this.clock();
    const blocker = this.capacity?.() ?? this.preflight(now);
    if (blocker) { this.issue = blocker; throw new Error(blocker); }
    this.registerSession(now, this.research || this.continuous?.experimental ? "guarded-research" : "paper");
    this.maxTrades = trades ?? limits?.maxEntries ?? null;
    this.lastEntryAt = Math.max(this.lastEntryAt, ...this.products.map((product) => product.lastEntryAt?.() ?? 0));
    this.entries = 0;
    this.entriesPaused = false;
    this.settledCache = undefined;
    this.startedAt = null;
    this.endsAt = null;
    this.managementMinutes = managementMinutes;
    this.entryCutoffAt = undefined;
    this.managementEndsAt = undefined;
    this.boundedDrain = false;
    this.issue = null;
    this.marketReady = false;
    this.marketRecovery = undefined;
    this.nextRecoveryAt = now;
    this.recoveryAttempts = 0;
    this.futuresWarmupUntil = undefined;
    this.nextFuturesActivation = now;
    this.futuresParkedIssue = undefined;
    this.spotOnlyRecoverySession = false;
    this.phase = "PREFLIGHT";
    this.activeProducts = this.continuous?.persistentRecovery ? [] : this.products;
    this.deadline = now + (this.continuous ? continuousPreflightMs : preflightMs);
    this.begin(this.products, "entry");
    this.schedule(minutes ?? limits?.maxMinutes ?? null);
    return this.snapshot();
  }

  private begin(products: readonly Product[], purpose: SessionPurpose): void {
    this.startup = (async () => {
      if (this.continuous && purpose === "entry") {
        const controller = this.continuousRun = this.continuous?.persistentRecovery && this.continuousRun && !this.continuousRun.signal.aborted
          ? this.continuousRun : new AbortController();
        try {
          await this.continuous.refresh(controller.signal);
          controller.signal.throwIfAborted();
          const at = this.clock();
          const blocker = this.capacity?.() ?? this.preflight(at);
          if (blocker && this.continuous.persistentRecovery) { this.drain(blocker); return; }
          if (blocker) throw new Error(blocker);
          const selected = this.continuous.select(at);
          products = products.filter((product) => product.status.canStart && (product === this.spot ? selected.spot : selected.futures));
          if (!products.length) throw new Error(selected.issue ?? "No eligible approved paper product is ready.");
          this.issue = selected.issue ?? null;
          if (this.continuous.futuresActivationBlocker && this.futures && !products.includes(this.futures)) {
            this.futuresParkedIssue = selected.issue;
          }
          this.activeProducts = products;
          if (this.continuous.persistentRecovery) this.nextRecoveryAt = at + 15_000;
        } catch (error) {
          if (!controller.signal.aborted) {
            this.issue = error instanceof Error ? error.message : "Continuous paper preflight failed.";
            if (this.continuous.persistentRecovery) {
              this.retryMarket(this.clock());
              this.continuous.connectivity?.(this.clock(), "Waiting for initial market data.", this.issue);
            } else {
              this.phase = "STOPPED";
              controller.abort();
            }
          }
          return;
        }
      }
      if (this.research && purpose === "entry") {
        const controller = new AbortController();
        this.preparing = controller;
        try { await this.research.prepare(controller.signal); controller.signal.throwIfAborted(); }
        catch (error) {
          // No product was armed or started during catalogue preparation.
          if (!controller.signal.aborted) {
            this.issue = error instanceof Error ? error.message : "Research catalogue preflight failed.";
            this.phase = "STOPPED";
          }
          return;
        } finally { this.preparing = undefined; }
        const blocker = this.capacity?.() ?? (this.research.integrated ? this.preflight(this.clock()) : null);
        if (blocker) { this.issue = blocker; this.phase = "STOPPED"; return; }
      }
      const settled = await Promise.allSettled(products.map(async (product) => purpose === "monitor"
        ? product.resumeMonitoring!() : product.start(purpose === "drain")));
      const failed = settled.find((result) => result.status === "rejected");
      if (failed && !this.stopping) this.trip(failed.reason instanceof Error ? failed.reason.message : "Paper preflight failed.");
    })().finally(() => { this.startup = undefined; });
  }

  private retryMarket(at: number) {
    this.nextRecoveryAt = at + Math.min(30_000, 5_000 * 2 ** this.recoveryAttempts);
    this.recoveryAttempts = Math.min(3, this.recoveryAttempts + 1);
  }

  private async activateParkedFutures(at: number, signal: AbortSignal): Promise<void> {
    const futures = this.futures;
    const recheck = this.continuous?.futuresActivationBlocker;
    if (!recheck || !futures || this.spotOnlyRecoverySession || !futures.status.automation || this.activeProducts.includes(futures) ||
        this.phase !== "RUNNING" || signal.aborted) return;
    const status = futures.status;
    if (status.latched || status.openPositions) {
      this.trip(status.issue ?? "Parked Futures requires explicit reconciliation.");
      return;
    }
    if (this.futuresWarmupUntil !== undefined) {
      if (!recheck(at) && futures.sessionReady(at)) {
        this.activeProducts = [...this.activeProducts, futures];
        this.futuresWarmupUntil = undefined;
        this.futuresParkedIssue = undefined;
        this.continuous?.lifecycle?.(at, "Futures joined the running paper session after synchronization.", {});
      } else if (at >= this.futuresWarmupUntil) {
        this.futuresWarmupUntil = undefined;
        this.nextFuturesActivation = at + marketFailoverMs;
        this.futuresParkedIssue = status.issue ?? "Futures parked after market synchronization timed out.";
        try { await futures.stop(false); }
        catch { this.trip("Futures could not confirm safe teardown."); }
      }
      return;
    }
    if (at < this.nextFuturesActivation || this.entriesPaused || status.mode !== "stopped") return;
    this.nextFuturesActivation = at + marketFailoverMs;
    const blocker = recheck(at);
    if (blocker || !status.canStart) {
      this.futuresParkedIssue = blocker ?? "Futures parked. The runtime is not ready to start.";
      return;
    }
    this.futuresWarmupUntil = at + continuousPreflightMs;
    this.futuresParkedIssue = "Futures synchronizing. Futures entries are paused.";
    try { await futures.start(); }
    catch {
      this.futuresWarmupUntil = undefined;
      this.futuresParkedIssue = "Futures could not arm for market synchronization.";
      if (futures.status.latched || futures.status.mode !== "stopped") this.trip(this.futuresParkedIssue);
    }
  }

  private maintainMarket(at: number, ready: boolean) {
    if (!this.continuous || this.startup || this.screening) return;
    if (at < (ready ? this.nextScreen : this.nextRecoveryAt)) return;
    if (ready) this.nextScreen = at + screenCadence;
    else this.retryMarket(at);
    const signal = this.continuousRun!.signal;
    this.screening = Promise.resolve().then(async () => {
      if (signal.aborted) return;
      await this.continuous!.refresh(signal);
      if (signal.aborted) return;
      if (!ready || this.spot && this.activeProducts.includes(this.spot) && this.spot.marketIssue &&
          this.spot.sessionReady(this.clock())) this.continuous!.failoverSpot?.(this.clock());
      if (this.phase !== "RUNNING") return;
      if (!this.blockEntry(this.clock())) {
        await this.activateParkedFutures(this.clock(), signal);
        if (!signal.aborted && this.phase === "RUNNING") await this.screen();
      }
      else if (this.phase === "RUNNING" && this.products.some((product) => product.protectingOpenPositions?.())) {
        await this.continuous!.protect?.(signal);
      }
    }).catch(() => { if (!signal.aborted && this.phase === "RUNNING") this.issue = "Market screening unavailable. Entries still require fresh reviewed evidence."; })
      .finally(() => { this.screening = undefined; });
  }

  private schedule(minutes: number | null = null): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.advance(this.clock(), minutes)) this.schedule(minutes);
    }, cadence);
    this.timer.unref();
  }

  startResidualAnalysis(): void {
    if (!this.snapshot().canStartResidualAnalysis || !this.continuous?.auditResidualAnalysis) {
      throw new Error("Residual analysis requires synchronized Spot-only recovery monitoring.");
    }
    const issue = this.capacity?.();
    if (issue) throw new Error(issue);
    const at = this.clock();
    this.continuous.auditResidualAnalysis(at);
    this.residualRun = new AbortController();
    this.nextScreen = at;
    this.issue = "Below-minimum inventory retained. Research analysis only. New paper entries remain blocked.";
  }

  startResidualQuarantine(): void {
    const view = this.snapshot();
    if (!view.canAuthorizeResidualQuarantine || !this.continuous?.experimental || !this.continuous.authorizeResidualQuarantine || !this.spot) {
      throw new Error("Residual quarantine requires synchronized guarded Spot monitoring and a healthy flat Futures ledger.");
    }
    const pacing = this.operator?.entryPacing?.() ?? { maxOpen: 10, cooldownMs: 5_000 };
    const at = this.clock();
    const blocker = this.capacity?.();
    if (blocker) throw new Error(blocker);
    if (view.openPositions >= pacing.maxOpen) throw new Error("The open-position limit leaves no capacity beyond the retained inventory.");
    const limits = this.operator?.limits();
    this.continuous.authorizeResidualQuarantine(at, () => {
      this.registerSession(at, "guarded-research");
      return { decisionSession: this.auditSession, decisionSessionId: this.auditId };
    });
    this.stopResidualAnalysis();
    this.spotOnlyRecoverySession = true;
    this.activeProducts = [this.spot];
    this.continuousRun = new AbortController();
    this.phase = "RUNNING";
    this.startedAt = at;
    this.endsAt = limits?.maxMinutes != null ? at + limits.maxMinutes * 60_000 : null;
    this.maxTrades = limits?.maxEntries ?? null;
    this.entries = 0;
    this.entriesPaused = false;
    this.settledCache = undefined;
    this.managementMinutes = null;
    this.entryCutoffAt = undefined;
    this.managementEndsAt = undefined;
    this.boundedDrain = false;
    this.marketReady = true;
    this.marketRecovery = undefined;
    this.nextScreen = at;
    this.nextRecoveryAt = at;
    this.recoveryAttempts = 0;
    this.lastEntryAt = Math.max(this.lastEntryAt, ...this.products.map((product) => product.lastEntryAt?.() ?? 0));
    this.issue = null;
    this.schedule();
  }

  stopResidualAnalysis(reason = "Residual analysis stopped. Position monitoring continues."): void {
    if (!this.residualRun) return;
    this.residualRun.abort();
    this.residualRun = undefined;
    this.issue = reason;
    this.continuous?.lifecycle?.(this.clock(), reason, { residualAnalysis: false });
  }

  private screenResidual(at: number): void {
    const signal = this.residualRun?.signal;
    if (!signal || this.screening || at < this.nextScreen) return;
    const issue = this.capacity?.();
    if (issue) { this.stopResidualAnalysis(issue); return; }
    this.nextScreen = at + screenCadence;
    this.screening = Promise.resolve().then(async () => {
      if (signal.aborted) return;
      await this.continuous!.refresh(signal);
      if (!signal.aborted && this.phase === "MONITORING") await this.screen();
    }).catch(() => {
      if (!signal.aborted) this.issue = "Residual analysis data unavailable. Position monitoring continues and entries remain blocked.";
    }).finally(() => { this.screening = undefined; });
  }

  private advance(at: number, minutes: number | null): boolean {
    switch (this.phase) {
      case "PREFLIGHT":
        const capacityIssue = this.capacity?.();
        if (capacityIssue) { this.drain(capacityIssue); return false; }
        if (this.continuous?.persistentRecovery && !this.startup) {
          if (!this.activeProducts.length) {
            if (at >= this.nextRecoveryAt) this.begin(this.products, "entry");
            return true;
          }
          if (this.activeProducts.some((product) => product.status.latched || product.status.mode === "stopped")) {
            this.trip("A paper runtime stopped or latched during market preflight.");
            return false;
          }
          if (this.activeProducts.includes(this.spot!)) this.spot?.resyncMarket?.(at);
          const unready = this.activeProducts.find((product) => !product.sessionReady(at));
          if (unready) {
            this.issue = unready.marketIssue?.(at) ?? unready.status.issue ?? "Waiting for fresh synchronized market data.";
            if (at >= this.nextRecoveryAt && !this.screening) this.continuous.connectivity?.(at, "Retrying initial market synchronization.", this.issue);
            this.maintainMarket(at, false);
            return true;
          }
          const blocker = this.preflight(at);
          if (blocker) { this.drain(blocker); return false; }
          this.issue = null;
          this.recoveryAttempts = 0;
        }
        if (!this.continuous?.persistentRecovery && at >= this.deadline) {
          const reason = "Paper preflight timed out waiting for fresh market data.";
          if (this.continuous && this.products.every(({ status }) => !status.latched && !status.openPositions)) void this.halt(false, reason);
          else this.trip(reason);
          return false;
        }
        if (this.startup || !this.activeProducts.every((product) => product.sessionReady(at))) return true;
        this.marketReady = true;
        this.phase = "RUNNING";
        this.startedAt = at;
        this.endsAt = minutes === null ? null : at + minutes * 60_000;
        this.nextScreen = at;
        return true;
      case "RUNNING": {
        const blocked = this.blockEntry(at);
        if (this.phase !== "RUNNING") return true;
        if (this.marketRecovery || this.spot?.protectingOpenPositions?.()) this.spot?.resyncMarket?.(at);
        if (this.continuous?.persistentRecovery) {
          this.maintainMarket(at, !blocked);
          return true;
        }
        if (blocked && !this.marketRecovery) return true;
        if (!this.screening && at >= this.nextScreen) {
          this.nextScreen = at + screenCadence;
          this.screening = Promise.resolve().then(async () => {
            const signal = this.continuousRun?.signal;
            if (this.continuous && signal) await this.continuous.refresh(signal);
            if (!signal?.aborted && !this.blockEntry(this.clock())) await this.screen();
          }).catch(() => {
            if (this.phase === "RUNNING") this.issue = "Market screening unavailable. Entries still require fresh reviewed evidence.";
          }).finally(() => { this.screening = undefined; });
        }
        return true;
      }
      case "MANAGING_POSITIONS": {
        const exposed = this.products.filter(({ status }) => status.openPositions > 0);
        if (!exposed.length) { void this.halt(false); return false; }
        const capacity = this.capacity?.();
        const loss = this.operator?.risk(at, exposed.some((product) => !product.sessionReady(at) && !!product.protectingOpenPositions?.()));
        if (capacity || loss) {
          this.drain((capacity ?? loss)!, capacity ? "resource protection" : "portfolio maximum loss");
        } else if (at >= this.managementEndsAt!) {
          this.drain("Position management deadline reached. Waiting for a safe executable exit.", "management deadline");
        } else if (this.continuous?.protect && !this.screening && at >= this.nextScreen) {
          const signal = this.managementRun!.signal;
          this.nextScreen = at + screenCadence;
          this.screening = this.continuous.protect(signal).catch(() => {
            if (!signal.aborted) this.issue = "Continuation data unavailable. Durable position protection remains active.";
          }).finally(() => { this.screening = undefined; });
        }
        if (this.spot?.protectingOpenPositions?.()) this.spot.resyncMarket?.(at);
        return true;
      }
      case "MONITORING":
      case "DRAINING":
        if (!this.startup && this.products.every((product) => product.status.openPositions === 0)) {
          void this.halt(false);
          return false;
        }
        if (this.phase === "DRAINING" && at >= this.deadline && (this.boundedDrain ||
            this.products.some((product) => product.status.openPositions && !product.protectingOpenPositions?.()))) {
          this.trip("Drain timed out. Unresolved positions require explicit recovery."); return false;
        }
        if (this.spot?.protectingOpenPositions?.()) this.spot.resyncMarket?.(at);
        if (this.phase === "MONITORING") this.screenResidual(at);
        return true;
      default: return false;
    }
  }

  blockEntry(at: number): string | null {
    if (this.phase !== "RUNNING") return "Session is closed to new entries.";
    const unready = this.activeProducts.filter((product) => !product.sessionReady(at));
    const waitingForMarket = unready.some((product) => product.protectingOpenPositions?.());
    const capacity = this.capacity?.();
    if (capacity) { this.drain(capacity, "resource protection"); return capacity; }
    const loss = this.operator?.risk(at, waitingForMarket);
    if (loss) { this.drain(loss, "portfolio maximum loss"); return loss; }
    if (this.endsAt !== null && at >= this.endsAt) {
      this.closeEntries(this.endsAt, "Session duration reached.");
      return "Session duration reached.";
    }
    if (this.maxTrades !== null && this.entries >= this.maxTrades) {
      this.closeEntries(at, "Session entry limit reached.");
      return "Session entry limit reached.";
    }
    if (this.continuous?.persistentRecovery) {
      const unsafe = this.activeProducts.find((product) => product.status.latched || product.status.mode === "stopped");
      if (unsafe) {
        this.trip(unsafe.status.issue ?? "Paper runtime requires explicit reconciliation.");
        return "Paper runtime requires explicit reconciliation.";
      }
      if (unready.length) {
        const product = unready[0]!;
        const reason = product.marketIssue?.(at) ?? product.status.issue ?? "Waiting for fresh synchronized market data.";
        if (!this.marketRecovery) {
          this.nextRecoveryAt = at + 5_000;
          this.continuous.connectivity?.(at, "Market-data recovery paused new entries.", reason);
        }
        this.marketRecovery = { until: 0, failedOver: false, reason };
        return reason;
      }
      if (this.marketRecovery) {
        this.continuous.connectivity?.(at, "Market data synchronized. Entry risk checks resumed.", this.marketRecovery.reason);
        this.marketRecovery = undefined;
        this.recoveryAttempts = 0;
        this.issue = null;
      }
      return null;
    }
    if (this.futures && unready.includes(this.futures) && !this.futures.observationRecovering?.(at) &&
        this.futuresUnavailable(this.futures.status.issue ?? "Current Futures market evidence is unavailable.")) {
      unready.splice(unready.indexOf(this.futures), 1);
    }
    const protecting = this.activeProducts.some((product) => product.protectingOpenPositions?.());
    const failed = unready.find((product) => !(protecting && product.status.mode === "running" && !product.status.latched) &&
      !product.protectingOpenPositions?.() &&
      (product !== this.spot || !this.continuous || !product.marketIssue ? !product.observationRecovering?.(at)
        : product.status.latched || product.status.mode === "stopped"));
    if (failed) {
      this.trip(failed.marketIssue?.(at) ?? "Fresh session market data lost. Reconcile before starting again.");
      return "Session market data is unavailable.";
    }
    if (this.spot?.marketIssue && unready.includes(this.spot) && (this.continuous || protecting)) {
      if (this.spot.observationRecovering?.(at) && !this.marketRecovery) return "Spot subscription rotation awaiting fresh synchronized depth.";
      const detail = this.spot.marketIssue(at);
      const reason = `Spot market-data recovery. New entries paused. ${detail}`;
      if (!this.marketRecovery) {
        console.warn(`[PAPER SESSION] ${reason}`);
        this.marketRecovery = { until: at + marketRecoveryMs, failedOver: false, reason };
        this.continuous?.connectivity?.(at, "Market-data recovery paused new entries.", detail);
      } else if (at >= this.marketRecovery.until) {
        const terminal = `Spot market-data recovery exhausted. ${detail}`;
        if (protecting) {
          this.marketRecovery.until = at + marketRecoveryMs;
          this.marketRecovery.reason = reason;
          return reason;
        }
        if (this.spot.status.openPositions) this.trip(terminal);
        else if (!this.marketRecovery.failedOver && this.continuous?.failoverSpot?.(at)) {
          this.marketRecovery = { until: at + marketFailoverMs, failedOver: true, reason: `${reason} Trying one eligible replacement scope.` };
          this.continuous?.connectivity?.(at, "Trying an eligible replacement Spot scope.", detail);
          console.warn(`[PAPER SESSION] ${this.marketRecovery.reason}`);
        } else this.drain(terminal);
        return terminal;
      } else if (!this.marketRecovery.failedOver) this.marketRecovery.reason = reason;
      return this.marketRecovery.reason;
    }
    if (this.marketRecovery) {
      console.info("[PAPER SESSION] Spot market data synchronized. Normal risk and entry checks resumed.");
      this.spot?.resyncMarket?.(at);
      this.continuous?.connectivity?.(at, "Spot market data synchronized.", this.marketRecovery.reason);
      this.marketRecovery = undefined;
    }
    if (unready.length) return "Session market observation is recovering.";
    return null;
  }

  /** Called directly before the synchronous product ledger transaction. Market screening does not use this gate. */
  admitEntry(at: number, product?: TerminalProduct): string | null {
    if (product && !this.activeProducts.some((active) => active === (product === "spot" ? this.spot : this.futures))) {
      return product === "spot" ? "Spot is outside the active paper session scope."
        : "Futures is parked or awaiting synchronization.";
    }
    const blocked = this.blockEntry(at);
    if (blocked) return blocked;
    if (this.entriesPaused) return "Operator paused new entries. Position protection remains active.";
    const pacing = this.operator?.entryPacing?.() ?? { maxOpen: 10, cooldownMs: 5_000 };
    if (this.products.reduce((count, product) => count + product.status.openPositions, 0) >= pacing.maxOpen) {
      return "Combined open position limit reached. Pending exits still count.";
    }
    if (this.lastEntryAt && at - this.lastEntryAt < pacing.cooldownMs) return "Combined paper entry cooldown is active.";
    return null;
  }

  setEntriesPaused(paused: boolean): void {
    if (this.phase !== "RUNNING") throw new Error("Entry pause controls require a running paper session.");
    if (this.entriesPaused === paused) return;
    const at = this.clock();
    if (!paused) {
      const blocked = this.blockEntry(at);
      if (blocked) throw new Error(blocked);
    }
    this.entriesPaused = paused;
    this.continuous?.lifecycle?.(at, paused ? "Operator paused new entries." : "Operator resumed new entry admission.", { entriesPaused: paused });
  }

  entryCommitted(): void {
    this.lastEntryAt = Math.max(this.lastEntryAt, this.clock());
    this.entries++;
    if (this.maxTrades !== null && this.entries >= this.maxTrades) this.closeEntries(this.clock(), "Session entry limit reached.");
  }

  private closeEntries(at: number, reason: string): void {
    if (this.phase !== "RUNNING") return;
    if (this.managementMinutes === null) { this.drain(reason); return; }
    this.entryCutoffAt = at;
    const openPositions = this.products.reduce((count, product) => count + product.status.openPositions, 0);
    this.continuous?.lifecycle?.(at, reason, { entryCutoffAt: at, openPositions });
    if (!openPositions) { void this.halt(false, reason); return; }
    this.managementEndsAt = at + this.managementMinutes * 60_000;
    this.phase = "MANAGING_POSITIONS";
    this.issue = "Entry admission closed. Managing existing positions.";
    this.marketReady = false;
    this.marketRecovery = undefined;
    this.continuousRun?.abort();
    this.managementRun = new AbortController();
    this.nextScreen = this.clock();
    for (const product of this.activeProducts) product.managePositions?.();
    this.continuous?.lifecycle?.(this.clock(), this.issue, { managementEndsAt: this.managementEndsAt, openPositions });
  }

  drain(reason = "Operator stopped new entries.", exitReason: PaperDrainReason = "session drain"): void {
    if (this.phase === "PREFLIGHT") { void this.halt(false, reason); return; }
    if (this.phase !== "RUNNING" && this.phase !== "MANAGING_POSITIONS") return;
    this.boundedDrain = exitReason === "management deadline";
    this.phase = "DRAINING";
    this.issue = reason;
    this.continuousRun?.abort();
    this.managementRun?.abort();
    this.deadline = this.clock() + drainMs;
    for (const product of this.products) product.sessionDrain(exitReason);
    if (this.entryCutoffAt !== undefined) this.continuous?.lifecycle?.(this.clock(), reason, { exitReason, drainEndsAt: this.deadline });
  }

  disconnected(reason: string): void {
    if (this.phase === "RUNNING" || this.phase === "DRAINING" || this.phase === "MONITORING" || this.phase === "MANAGING_POSITIONS" ||
        this.phase === "PREFLIGHT" && this.continuous?.persistentRecovery) this.trip(reason);
  }

  futuresUnavailable(reason: string): boolean {
    const futures = this.futures;
    if (!this.continuous || !this.spot || !futures || !["PREFLIGHT", "RUNNING"].includes(this.phase) ||
        !this.activeProducts.includes(this.spot) || !this.activeProducts.includes(futures) ||
        futures.status.openPositions || futures.status.latched) return false;
    this.activeProducts = this.activeProducts.filter((product) => product !== futures);
    if (this.continuous.futuresActivationBlocker) {
      this.futuresParkedIssue = `Flat Futures parked. ${reason}`;
      this.nextFuturesActivation = this.clock() + marketFailoverMs;
    } else this.issue = `Flat Futures parked. ${reason}`;
    void futures.stop(false).catch(() => this.trip("Futures could not confirm safe teardown."));
    return true;
  }

  private trip(reason: string): void { void this.halt(true, reason); }

  halt(emergency: boolean, reason?: string): Promise<void> {
    clearTimeout(this.timer);
    this.stopResidualAnalysis();
    this.preparing?.abort();
    this.continuousRun?.abort();
    this.managementRun?.abort();
    if (emergency) this.phase = "RECOVERY_REQUIRED";
    else if (this.phase !== "RECOVERY_REQUIRED") this.phase = "DRAINING";
    this.marketReady = false;
    if (reason) this.issue = reason;
    if (this.stopping) {
      if (emergency) return Promise.allSettled([this.stopping, ...this.products.map(async (product) => product.stop(true))]).then(() => {});
      return this.stopping;
    }
    return this.stopping = Promise.allSettled(this.products.map(async (product) => product.stop(emergency))).then(async (results) => {
      await this.startup;
      if (this.continuous) await this.screening;
      if (results.some((result) => result.status === "rejected")) {
        this.phase = "RECOVERY_REQUIRED";
        this.issue = "A paper runtime could not confirm safe teardown.";
      }
      if (this.phase !== "RECOVERY_REQUIRED") this.phase = this.products.some((product) => product.status.latched || product.status.openPositions)
        ? "RECOVERY_REQUIRED" : "SAFE_TO_EXIT";
      if (this.entryCutoffAt !== undefined) this.continuous?.lifecycle?.(this.clock(),
        this.phase === "SAFE_TO_EXIT" ? "Position management and reconciliation completed." : "Unresolved exposure retained for reconciliation.",
        { state: this.phase, reason: this.issue, openPositions: this.products.reduce((count, product) => count + product.status.openPositions, 0) });
    }).finally(() => { this.stopping = undefined; });
  }

  recover(): void {
    if (!this.snapshot().canRecover) throw new Error("The paper ledgers cannot start reduce-only reconciliation.");
    const monitoring = this.phase === "MONITORING";
    this.stopResidualAnalysis();
    if (this.decisionSession === null) this.registerSession(this.clock(), "recovery");
    this.phase = "DRAINING";
    this.boundedDrain = false;
    this.issue = "Explicit reduce-only reconciliation in progress.";
    this.deadline = this.clock() + drainMs;
    const exposed = this.products.filter((product) => product.status.openPositions > 0);
    if (monitoring) {
      for (const product of exposed) product.sessionDrain("operator recovery");
    } else this.begin(exposed, "drain");
    this.schedule();
  }

  resumeMonitoring(): void {
    if (!this.snapshot().canResumeMonitoring) throw new Error("The paper ledgers cannot resume position monitoring.");
    this.phase = "MONITORING";
    if (this.decisionSession === null) this.registerSession(this.clock(), "recovery");
    this.marketReady = false;
    this.issue = "Position monitoring only. New entries remain blocked until flat and explicitly reset.";
    this.begin(this.products.filter((product) => product.status.openPositions > 0), "monitor");
    this.schedule();
  }

  reset(): void {
    if (!this.snapshot().canReset) throw new Error("Reset requires reconciled, flat and stopped ledgers.");
    for (const product of this.products) if (product.status.canReset) product.reset();
    this.phase = "STOPPED";
    this.decisionSession = null;
    this.identity = null;
    this.issue = null;
  }
}
