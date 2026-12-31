import { randomUUID } from "node:crypto";
import type { DecisionSessionIdentity, TerminalPaperControl, TradingSessionView } from "@arbix/shared-types";
import { Decimal } from "decimal.js";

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
  settled?: (from: number) => Iterable<string>;
  refresh: (signal: AbortSignal) => Promise<void>;
  select: (now: number) => { spot: boolean; futures: boolean; issue?: string };
  failoverSpot?: (now: number) => boolean;
  diagnostics?: (now: number) => string[];
  connectivity?: (at: number, reason: string, issue?: string) => void;
  protect?: (signal: AbortSignal) => Promise<void>;
  lifecycle?: (at: number, summary: string, detail: Record<string, unknown>) => void;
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
  private activeProducts: readonly Product[];
  private marketRecovery?: { until: number; failedOver: boolean; reason: string };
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

  get publicSignal() { return this.phase === "RUNNING" && !this.continuousRun?.signal.aborted ? this.continuousRun?.signal : undefined; }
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
    return { state, openPositions, issue: (advisory || this.issue) ?? (state === "RECOVERY_REQUIRED" ? detected?.status.issue ?? "Explicit reconciliation is required." : null),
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
    this.phase = "PREFLIGHT";
    this.activeProducts = this.products;
    this.deadline = now + (this.continuous ? continuousPreflightMs : preflightMs);
    this.begin(this.products, "entry");
    this.schedule(minutes ?? limits?.maxMinutes ?? null);
    return this.snapshot();
  }

  private begin(products: readonly Product[], purpose: SessionPurpose): void {
    this.startup = (async () => {
      if (this.continuous && purpose === "entry") {
        const controller = this.continuousRun = new AbortController();
        try {
          await this.continuous.refresh(controller.signal);
          controller.signal.throwIfAborted();
          const at = this.clock();
          const blocker = this.capacity?.() ?? this.preflight(at);
          if (blocker) throw new Error(blocker);
          const selected = this.continuous.select(at);
          products = products.filter((product) => product.status.canStart && (product === this.spot ? selected.spot : selected.futures));
          if (!products.length) throw new Error(selected.issue ?? "No eligible approved paper product is ready.");
          this.issue = selected.issue ?? null;
          this.activeProducts = products;
        } catch (error) {
          if (!controller.signal.aborted) {
            this.issue = error instanceof Error ? error.message : "Continuous paper preflight failed.";
            this.phase = "STOPPED";
            controller.abort();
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

  private schedule(minutes: number | null = null): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.advance(this.clock(), minutes)) this.schedule(minutes);
    }, cadence);
    this.timer.unref();
  }

  private advance(at: number, minutes: number | null): boolean {
    switch (this.phase) {
      case "PREFLIGHT":
        const capacityIssue = this.capacity?.();
        if (capacityIssue) { this.drain(capacityIssue); return false; }
        if (at >= this.deadline) {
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
  admitEntry(at: number): string | null {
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
    if (this.phase === "RUNNING" || this.phase === "DRAINING" || this.phase === "MONITORING" || this.phase === "MANAGING_POSITIONS") this.trip(reason);
  }

  futuresUnavailable(reason: string): boolean {
    const futures = this.futures;
    if (!this.continuous || !this.spot || !futures || !["PREFLIGHT", "RUNNING"].includes(this.phase) ||
        !this.activeProducts.includes(this.spot) || !this.activeProducts.includes(futures) ||
        futures.status.openPositions || futures.status.latched) return false;
    this.activeProducts = this.activeProducts.filter((product) => product !== futures);
    this.issue = `Flat Futures parked. ${reason}`;
    void futures.stop(false).catch(() => this.trip("Futures could not confirm safe teardown."));
    return true;
  }

  private trip(reason: string): void { void this.halt(true, reason); }

  halt(emergency: boolean, reason?: string): Promise<void> {
    clearTimeout(this.timer);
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
