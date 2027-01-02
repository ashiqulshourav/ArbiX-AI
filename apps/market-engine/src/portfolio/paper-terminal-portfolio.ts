import { exitSummary } from "../research/experimental-exits.js";
import { Decimal } from "decimal.js";
import { TERMINAL_FILL_MARKER_LIMIT, TERMINAL_PAGE_SIZE, type IndicatorPeriods, type TerminalChart, type TerminalInterval,
  type PaperOperatorSettingsView, type TerminalPaperOverview, type TerminalProduct, type TerminalProjection } from "@arbix/shared-types";
import type { FuturesPaperRuntime, PaperPeerRisk } from "../futures/futures-paper-runtime.js";
import { BinanceChartData } from "../market/binance-chart-data.js";
import { summarizeIndicators } from "../market/technical-indicators.js";
import type { EngineDatabase } from "../persistence/database.js";
import type { SpotPaperRuntime } from "../spot/spot-paper-runtime.js";
import { maximumSpotEntryLoss } from "../spot/spot-paper-pricing.js";
import { PaperOperatorSettings, type PaperSessionDefaults } from "./paper-operator-settings.js";
import { combinePaperExits } from "./paper-performance.js";
import { PaperCohortRisk, type PaperCohortDefinition } from "./paper-cohort-risk.js";

const idle: PaperPeerRisk = { gross: "0", loss: "0", equity: "0", blocked: false, realized: "0" };
const historyLimit = 240;
const historyCadence = 30_000;
type Point = TerminalPaperOverview["equity"][number];

export class PaperTerminalPortfolio {
  private readonly budget: string;
  private peak: Decimal;
  private history: Point[] = [];
  private historyIssue: string | null = null;
  private readonly charts: BinanceChartData;
  marketChartCache() { return this.charts; }
  private readonly profile: string;
  private readonly capitalContributions: NonNullable<TerminalPaperOverview["capitalContributions"]>;
  private readonly productHistory: Record<TerminalProduct, Point[]> = { spot: [], usdm: [] };
  readonly operator?: PaperOperatorSettings;
  private readonly cohort?: PaperCohortRisk;

  constructor(readonly spot: SpotPaperRuntime | undefined, readonly futures: FuturesPaperRuntime | undefined,
    private readonly storage: EngineDatabase, private readonly ceiling: string, private readonly maxLoss: string,
    spotDatabase: EngineDatabase | undefined, private readonly correlatedLimit = ceiling, operatorEnabled = false, initial?: PaperSessionDefaults,
    cohort?: PaperCohortDefinition) {
    this.budget = new Decimal(spot?.journal(Date.now()).budget ?? 0).plus(futures?.ledger.account().budget ?? 0).toFixed();
    if (new Decimal(this.budget).gt(ceiling)) throw new Error("Paper product budgets exceed the combined capital ceiling.");
    this.peak = new Decimal(this.budget);
    this.charts = spot?.marketChartCache() ?? new BinanceChartData();
    const spotContribution = spot?.capitalContribution();
    const futuresContribution = futures?.ledger.capitalContribution();
    const relocated = storage.connection.prepare("SELECT 1 FROM sqlite_master WHERE name='paper_portfolio_relocation' AND type='table'").get()
      ? storage.connection.prepare("SELECT original_profile,spot_path,futures_path,migration_id FROM paper_portfolio_relocation WHERE id=1").get() as
        { original_profile: string; spot_path: string; futures_path: string; migration_id: string } | undefined : undefined;
    if (relocated && (relocated.spot_path !== spotDatabase?.path || relocated.futures_path !== futures?.ledger.database.path ||
        relocated.migration_id !== spotContribution?.migrationId || relocated.migration_id !== futuresContribution?.migrationId) ||
        !relocated && (spotContribution || futuresContribution)) throw new Error("Expanded capital requires the verified paired research migration.");
    if (cohort) {
      if (!spot || !spotDatabase || spot.status.readOnly || !futures || relocated || this.budget !== "200") {
        throw new Error("Paper cohort requires its own two funded research ledgers.");
      }
      this.cohort = new PaperCohortRisk(cohort, storage, spotDatabase);
    } else if ([spotDatabase, storage].some((db) => db?.connection.prepare(
      "SELECT 1 FROM sqlite_master WHERE name='paper_cohort_binding'").get())) {
      throw new Error("Reopen these ledgers with their original paper cohort.");
    }
    this.profile = relocated?.original_profile ?? (spotDatabase && futures ? `combined:${spotDatabase.path}` : futures ? "futures" : "spot");
    this.capitalContributions = [...(spotContribution ? [{ product: "spot" as const, ...spotContribution }] : []),
      ...(futuresContribution ? [{ product: "usdm" as const, ...futuresContribution }] : [])];
    if (!spot?.status.readOnly) {
      storage.connection.exec(`
        CREATE TABLE IF NOT EXISTS paper_terminal_equity (
          profile TEXT NOT NULL, at INTEGER NOT NULL, equity TEXT NOT NULL, PRIMARY KEY(profile,at)
        ) STRICT;
        CREATE TABLE IF NOT EXISTS paper_terminal_peak (profile TEXT PRIMARY KEY, equity TEXT NOT NULL) STRICT;
      `);
      if (futures) {
        storage.connection.exec("CREATE TABLE IF NOT EXISTS futures_portfolio_binding (id INTEGER PRIMARY KEY CHECK(id = 1), profile TEXT NOT NULL) STRICT");
        storage.connection.prepare("INSERT OR IGNORE INTO futures_portfolio_binding VALUES(1,?)").run(this.profile);
        const binding = storage.connection.prepare("SELECT profile FROM futures_portfolio_binding WHERE id=1").get() as { profile: string };
        if (binding.profile !== this.profile) throw new Error("Reopen the Futures ledger with its original portfolio configuration.");
      }
    }
    if (storage.connection.prepare("SELECT 1 FROM sqlite_master WHERE name='paper_terminal_equity' AND type='table'").get()) {
      this.history = (storage.connection.prepare("SELECT at,equity AS value FROM paper_terminal_equity WHERE profile=? ORDER BY at DESC LIMIT ?")
        .all(this.profile, historyLimit) as Point[]).reverse();
      const saved = storage.connection.prepare("SELECT equity FROM paper_terminal_peak WHERE profile=?").get(this.profile) as { equity: string } | undefined;
      if (saved) this.peak = Decimal.max(this.peak, saved.equity);
      for (const product of ["spot", "usdm"] as const) {
        this.productHistory[product] = (storage.connection.prepare("SELECT at,equity AS value FROM paper_terminal_equity WHERE profile=? ORDER BY at DESC LIMIT ?")
          .all(this.historyKey(product), historyLimit) as Point[]).reverse();
      }
    }
    if (operatorEnabled && !spot?.status.readOnly) this.operator = new PaperOperatorSettings(storage.connection, this.profile, ceiling, initial);
  }

  private historyKey(product: TerminalProduct) { return `product:${product}:${this.profile}`; }

  paperBalances(now: number): PaperOperatorSettingsView["balances"] {
    return { spot: this.spot?.availableCash() ?? null, usdm: this.futures?.account(now).availableMargin ?? null };
  }

  monthly(now: number): PaperOperatorSettingsView["monthly"] {
    if (!this.operator) return null;
    const utcMonth = new Date(now).toISOString().slice(0, 7);
    if (this.operator.policy.monthlyLoss === null && !this.operator.monthLocked(utcMonth)) return null;
    const { spot, futures } = this.sides(now);
    const spotUnrealized = this.spot ? this.spot.projection(now).spot.unrealizedPnl : "0";
    const unrealized = spotUnrealized === null || spot.equity === null || futures.equity === null ? null :
      new Decimal(spotUnrealized).plus(new Decimal(futures.equity).minus(this.futures?.ledger.account().wallet ?? 0));
    const realized = new Decimal(this.spot?.performance(now).monthlyRealized ?? 0).plus(this.futures?.ledger.performance(now).monthlyRealized ?? 0);
    const netLoss = unrealized === null ? null : Decimal.max(0, realized.plus(Decimal.min(0, unrealized)).neg()).toFixed();
    return { utcMonth, netLoss, tripped: this.operator.monthLocked(utcMonth) };
  }

  monthlyBlock(now: number, waitingForMarket = false): string | null {
    if (!this.operator) return null;
    const monthly = this.monthly(now);
    if (!monthly) return null;
    if (monthly.tripped) return "The UTC monthly paper loss lock is active.";
    if (monthly.netLoss === null) return waitingForMarket ? null : "Fresh portfolio evidence for the monthly loss limit is unavailable.";
    if (this.operator.policy.monthlyLoss !== null && new Decimal(monthly.netLoss).gte(this.operator.policy.monthlyLoss)) {
      this.operator.lockMonth(monthly.utcMonth, now, monthly.netLoss);
      return "The UTC monthly paper loss limit was reached. New entries are closed.";
    }
    return null;
  }

  guardOperator(input: Parameters<PaperOperatorSettings["entryGate"]>[0]): string | null {
    const symbol = input.id.split(":")[2];
    if (input.product === "usdm" && this.spot?.marketWatchPositions().some((id) => id.split(":")[2] === symbol)) {
      return "The same instrument already has open Spot exposure.";
    }
    if (input.product === "spot" && this.futures && [...this.futures.ledger.openPositions()].some((position) => position.symbol === symbol)) {
      return "The same instrument already has open Futures exposure.";
    }
    if (!this.operator) return null;
    const { spot, futures } = this.sides(input.now);
    if (spot.gross === null || futures.gross === null) return "Combined risk evidence is unavailable.";
    const exposure = new Decimal(spot.gross).plus(futures.gross).plus(input.exposure).toFixed();
    return this.operator.entryGate({ ...input, exposure });
  }

  fills(product: TerminalProduct, offset: number) {
    return product === "spot" ? this.spot?.fills(offset) : this.futures?.ledger.fills(offset);
  }

  private sides(now: number, reviewedSpot?: PaperPeerRisk) {
    return { spot: reviewedSpot ?? this.spot?.availableRisk(now) ?? idle, futures: this.futures?.risk(now) ?? idle };
  }

  private drawdown(sides: ReturnType<PaperTerminalPortfolio["sides"]>): Decimal | null {
    if (sides.spot.equity === null || sides.futures.equity === null || this.historyIssue) return null;
    if (this.cohort) {
      const value = this.cohort.view(sides).combined.drawdown;
      return value === null ? null : new Decimal(value);
    }
    return Decimal.max(0, this.peak.minus(new Decimal(sides.spot.equity).plus(sides.futures.equity)));
  }

  forFutures(now: number) {
    const sides = this.sides(now);
    this.cohort?.observe(sides, now);
    const view = this.cohort?.view(sides);
    const remaining = view && (view.combined.remaining === null || view.usdm.remaining === null ? null
      : Decimal.min(view.combined.remaining, view.usdm.remaining).toFixed());
    return { ...sides.spot, drawdown: view && !this.historyIssue ? view.combined.drawdown : this.drawdown(sides)?.toFixed() ?? null,
      ...(this.cohort && view && { remaining, entryIssue: this.cohort.blocker(view, "combined") ?? this.cohort.blocker(view, "usdm"),
        exitForLoss: this.cohort.exits("combined") || this.cohort.exits("usdm") }) };
  }

  lossLimitReached(now: number): boolean {
    const sides = this.sides(now);
    if (this.cohort) {
      this.cohort.observe(sides, now);
      return this.cohort.exits("combined") || this.cohort.exits("spot");
    }
    return this.drawdown(sides)?.gte(this.maxLoss) ?? false;
  }

  guardSpot(exposure: string, loss: string, now: number, immediateMarkdown = "0"): string | null {
    const proposed = this.cohort ? Decimal.max(loss, new Decimal(maximumSpotEntryLoss).plus(immediateMarkdown)).toFixed() : loss;
    return this.guardProduct("spot", exposure, proposed, now);
  }

  guardProduct(product: TerminalProduct, exposure: string, loss: string, now: number): string | null {
    if (this.cohort) {
      const sides = this.sides(now);
      this.cohort.observe(sides, now);
      const { spot, futures } = sides;
      if (this.historyIssue) return this.historyIssue;
      if (spot.blocked || futures.blocked || spot.gross === null || futures.gross === null) {
        return "Recovery or stale risk evidence blocks new entries.";
      }
      const view = this.cohort.view(sides);
      const blocked = this.cohort.blocker(view, "combined", loss) ?? this.cohort.blocker(view, product, loss);
      if (blocked) return blocked;
      const gross = new Decimal(spot.gross).plus(futures.gross).plus(exposure);
      return gross.gt(Decimal.min(this.ceiling, this.correlatedLimit))
        ? "Combined exposure cap would be exceeded." : null;
    }
    const { risk } = this.snapshotRisk(now);
    if (risk.issue || risk.gross === null || risk.remainingLoss === null) return risk.issue ?? "Combined risk evidence is unavailable.";
    if (new Decimal(risk.gross).plus(exposure).gt(Decimal.min(this.ceiling, this.correlatedLimit)) || new Decimal(risk.remainingLoss).lt(loss)) {
      return "Combined exposure or maximum-loss allowance would be exceeded.";
    }
    return null;
  }

  sessionPreflight(now: number): string | null {
    this.cohort?.observe(this.sides(now), now);
    const { risk } = this.snapshotRisk(now);
    if (risk.issue) return risk.issue;
    if (this.cohort) {
      const view = this.cohort.view(this.sides(now));
      const combined = this.cohort.blocker(view, "combined");
      if (combined) return combined;
      const spot = this.productLossBlock("spot", now);
      const futures = this.productLossBlock("usdm", now);
      if (spot && futures) return `${spot} ${futures}`;
    }
    if (new Decimal(risk.available).lte(0) || risk.remainingLoss === null || new Decimal(risk.remainingLoss).lte(0) ||
        new Decimal(risk.budget).gt(this.ceiling) || new Decimal(risk.reserved).gt(0)) {
      return "Paper account, reservation or portfolio loss preflight failed.";
    }
    return null;
  }

  productLossBlock(product: TerminalProduct, now: number): string | null {
    if (!this.cohort) return null;
    return this.cohort.blocker(this.cohort.view(this.sides(now)), product);
  }

  combinedCohortStop(now: number): string | null {
    if (!this.cohort) return null;
    const sides = this.sides(now);
    this.cohort.observe(sides, now);
    return this.cohort.exits("combined") ? this.cohort.blocker(this.cohort.view(sides), "combined") : null;
  }

  residualQuarantinePreflight(now: number, reviewedSpot: PaperPeerRisk, retainedBasis: string): string | null {
    const { risk, futuresAccount } = this.snapshotRisk(now, reviewedSpot);
    if (risk.issue) return risk.issue;
    if (!new Decimal(risk.reserved).eq(retainedBasis) || new Decimal(futuresAccount?.reservedCapital ?? 0).gt(0) ||
        !this.spot || new Decimal(this.spot.availableCash()).lte(0) || new Decimal(risk.budget).gt(this.ceiling)) {
      return "Residual quarantine requires reconciled paper allocations and only the verified Spot inventory reservation.";
    }
    const exposureCap = Decimal.min(this.ceiling, this.correlatedLimit, this.operator?.policy.maxExposure ?? this.ceiling);
    if (risk.gross === null || new Decimal(risk.gross).gte(exposureCap) || risk.remainingLoss === null || new Decimal(risk.remainingLoss).lte(0)) {
      return "Portfolio exposure or loss budget cannot cover the quarantined inventory and another paper entry.";
    }
    if (this.cohort) {
      const view = this.cohort.view(this.sides(now, reviewedSpot));
      const blocker = this.cohort.blocker(view, "combined") ?? this.cohort.blocker(view, "spot");
      if (blocker) return blocker;
    }
    return this.monthlyBlock(now);
  }

  private snapshotRisk(now: number, reviewedSpot?: PaperPeerRisk) {
    const sides = this.sides(now, reviewedSpot);
    const { spot, futures } = sides;
    const drawdown = this.drawdown(sides);
    const gross = spot.gross === null || futures.gross === null ? null : new Decimal(spot.gross).plus(futures.gross).toFixed();
    const remaining = this.cohort ? this.cohort.view(sides).combined.remaining : drawdown === null || spot.loss === null || futures.loss === null ? null
      : Decimal.max(0, new Decimal(this.maxLoss).minus(drawdown).minus(spot.loss).minus(futures.loss)).toFixed();
    const spotAccount = this.spot?.projection(now).spot;
    const futuresAccount = this.futures?.account(now);
    const risk: NonNullable<TerminalPaperOverview["risk"]> = { budget: this.budget, gross, correlated: gross, correlatedLimit: this.correlatedLimit,
      reserved: new Decimal(spotAccount?.reservedCapital ?? 0).plus(futuresAccount?.reservedCapital ?? 0).toFixed(),
      available: new Decimal(spotAccount?.balance ?? 0).plus(futuresAccount?.availableMargin ?? 0).toFixed(),
      drawdown: drawdown?.toFixed() ?? null, remainingLoss: remaining,
      issue: this.historyIssue ?? this.cohort?.issue ?? (spot.blocked || futures.blocked ? "Recovery or stale risk evidence blocks new entries." : null) };
    return { risk, futuresAccount };
  }

  observe(now: number): void {
    if (this.spot?.status.readOnly || this.historyIssue) return;
    try {
      const { spot, futures } = this.sides(now);
      this.cohort?.observe({ spot, futures }, now);
      if (spot.equity === null || futures.equity === null) return;
      const value = new Decimal(spot.equity).plus(futures.equity);
      const peak = Decimal.max(this.peak, value);
      const last = this.history.at(-1);
      const sample = last === undefined || now - last.at >= historyCadence;
      // Persist new peaks even between visible chart samples so restart cannot release loss capacity.
      if (!sample && !peak.gt(this.peak)) return;
      const db = this.storage.connection;
      db.transaction(() => {
        if (peak.gt(this.peak)) db.prepare(`INSERT INTO paper_terminal_peak VALUES(?,?)
          ON CONFLICT(profile) DO UPDATE SET equity=excluded.equity`).run(this.profile, peak.toFixed());
        if (sample) {
          const insert = db.prepare("INSERT INTO paper_terminal_equity VALUES(?,?,?)");
          const trim = db.prepare(`DELETE FROM paper_terminal_equity WHERE profile=? AND at IN
            (SELECT at FROM paper_terminal_equity WHERE profile=? ORDER BY at DESC LIMIT -1 OFFSET ?)`);
          const save = (key: string, equity: string) => { insert.run(key, now, equity); trim.run(key, key, historyLimit); };
          save(this.profile, value.toFixed());
          if (this.spot) save(this.historyKey("spot"), spot.equity!);
          if (this.futures) save(this.historyKey("usdm"), futures.equity!);
        }
      }).immediate();
      this.peak = peak;
      if (sample) {
        const updated = (points: Point[], value: string) => [...points.slice(-(historyLimit - 1)), { at: now, value }];
        this.history = updated(this.history, value.toFixed());
        if (this.spot) this.productHistory.spot = updated(this.productHistory.spot, spot.equity);
        if (this.futures) this.productHistory.usdm = updated(this.productHistory.usdm, futures.equity);
      }
    } catch {
      this.historyIssue = "Portfolio equity journal failed. New paper entries are blocked.";
    }
  }

  projection(now: number, offset?: number, product?: TerminalProduct, timeZone = "UTC"): TerminalProjection {
    const spot = this.spot?.projection(now, product === "usdm" ? undefined : offset, timeZone);
    const { risk, futuresAccount: futures } = this.snapshotRisk(now);
    const a = spot?.spot;
    const combine = (one: string | null | undefined, two: string | null | undefined) =>
      one === null || two === null ? null : new Decimal(one ?? 0).plus(two ?? 0).toFixed();
    const equity = combine(a?.equity, futures?.equity);
    const realizedPnl = combine(a?.realizedPnl, futures?.realizedPnl)!;
    const unrealizedPnl = combine(a?.unrealizedPnl, futures?.unrealizedPnl);
    const futuresRows = this.futures ? [...this.futures.ledger.openPositions()] : [];
    const spotJournal = this.spot?.journal(now);
    const combined = this.futures?.ledger.dailyActivity(now, timeZone);
    const daily = combined ?? spot?.daily ?? null;
    const total = (spot?.daily?.total ?? 0) + (combined?.total ?? 0);
    const profitable = (spot?.daily?.profitable ?? 0) + (combined?.profitable ?? 0);
    const spotCount = product === "usdm" ? 0 : (spotJournal?.count ?? 0);
    const count = spotCount + (product === "spot" ? 0 : (this.futures?.ledger.count ?? 0));
    const rows = spot?.positions?.rows ?? [];
    const activity = product === "spot" ? this.spot?.performance(now, timeZone) :
      product === "usdm" ? this.futures?.ledger.performance(now, timeZone) : undefined;
    const cohort = this.cohort;
    const scopes = cohort?.view(this.sides(now));
    const cohortBlocker = (scope: TerminalProduct) => risk.issue ??
      cohort!.blocker(scopes!, "combined") ?? cohort!.blocker(scopes!, scope);
    return { source: futures ? "portfolio-paper" : "spot-paper", asOf: now, spot: a ?? null, futures: futures ?? null,
      spotControl: spot?.spotControl, futuresControl: this.futures?.status,
      total: { equity, realizedPnl, unrealizedPnl, freshness: equity === null ? "unavailable" : a?.freshness === "stale" ? "stale" : "fresh" },
      ...(product && { workspace: activity ? { product, days: activity.days, monthlyRealized: activity.monthlyRealized,
        equity: this.productHistory[product] } : null }),
      daily: daily && { ...daily, total, profitable, losing: (spot?.daily?.losing ?? 0) + (combined?.losing ?? 0),
        realizedNetPnl: combine(spot?.daily?.realizedNetPnl, combined?.realizedNetPnl)!, winRate: total ? new Decimal(profitable).mul(100).div(total).toFixed(2) : null,
        exits: combinePaperExits(spot?.daily?.exits, combined?.exits) },
      openSummary: { count: (spot?.openSummary?.count ?? 0) + futuresRows.length,
        exitPending: (spot?.openSummary?.exitPending ?? 0) + futuresRows.filter((row) => row.exitReason).length, exposure: risk.gross },
      paperOverview: { risk, equity: this.history, ...(this.capitalContributions.length && { capitalContributions: this.capitalContributions }),
        ...(cohort && scopes && { cohort: { id: cohort.definition.id, experimentalRR: cohort.definition.experiment, exitSummary: exitSummary(cohort.definition.exits), createdAt: cohort.definition.createdAt, scopes,
          blockers: { spot: cohortBlocker("spot"), usdm: cohortBlocker("usdm") } } }),
        open: [...(spotJournal?.open ?? []), ...futuresRows.slice(0, 12).map((row) => this.futures!.value(row, now))].slice(0, 24),
        recent: [...(spotJournal?.recent ?? []), ...(this.futures?.ledger.recent() ?? [])].sort((a, b) => b.at - a.at).slice(0, 12),
        watchlist: [...(spotJournal?.watchlist ?? []), ...(this.futures?.watchlist() ?? [])] },
      positions: offset === undefined ? null : { total: count, offset, ...(product && { product }), nextOffset: offset + TERMINAL_PAGE_SIZE < count ? offset + TERMINAL_PAGE_SIZE : null,
        rows: [...rows, ...(rows.length === TERMINAL_PAGE_SIZE || !this.futures || product === "spot" ? [] :
          this.futures.ledger.page(Math.max(0, offset - spotCount), TERMINAL_PAGE_SIZE - rows.length)
            .map((row) => this.futures!.value(row, now)))] } };
  }

  async chart(id: string, interval: TerminalInterval, periods?: IndicatorPeriods): Promise<TerminalChart | null> {
    if (id.startsWith("spot-") || id.startsWith("usdm-") && !this.futures) return this.spot?.chart(id, interval, periods) ?? null;
    const position = id.startsWith("future-") ? this.futures?.ledger.position(Number(id.slice(7))) : undefined;
    if (id.startsWith("future-") && !position) return null;
    const symbol = position?.symbol ?? id.slice(5);
    const series = await this.charts.get(symbol, interval, Date.now(), this.futures?.chartSignal, "usdm", false);
    const overlays: TerminalChart["overlays"] = position ? [
      { kind: "entry", price: position.entry, time: position.enteredAt },
      { kind: "sl", price: position.stop, time: position.enteredAt },
      { kind: "tp", price: position.takeProfit, time: position.enteredAt },
      ...this.futures!.ledger.exitMarkers(position.id, TERMINAL_FILL_MARKER_LIMIT),
    ] : [];
    return { positionId: id, instrumentId: `binance:usdm:${symbol}`, interval, overlays, source: series ? "binance" : "unavailable",
      observedAt: series?.observedAt ?? null, candles: series?.candles ?? [], marketMark: this.futures?.chartMark(symbol) ?? null,
      indicators: summarizeIndicators(series?.candles ?? [], interval, Date.now(), series?.observedAt ?? null, series ? "cached" : "unavailable", periods) };
  }

  async stop(emergency = false) {
    const results = await Promise.allSettled([this.spot?.status.readOnly ? undefined : this.spot?.stop(emergency), this.futures?.stop(emergency)]);
    const rejected = results.find((result) => result.status === "rejected");
    if (rejected?.status === "rejected") throw rejected.reason;
  }

  async close() {
    // Abort product-owned reads first, then drain the chart cache shared by the terminal.
    try { await this.stop(); } finally { await this.charts.drain(); }
    const unresolved = (this.spot?.status.openPositions ?? 0) + (this.futures?.status.openPositions ?? 0);
    return { state: unresolved || this.spot?.status.latched || this.futures?.status.latched ? "ERROR" : "STOPPED",
      reason: this.spot?.status.issue ?? this.futures?.status.issue, unresolvedExecutionCount: unresolved };
  }
}
