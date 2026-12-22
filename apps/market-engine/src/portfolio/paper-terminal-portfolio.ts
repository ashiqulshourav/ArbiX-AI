import { Decimal } from "decimal.js";
import { TERMINAL_FILL_MARKER_LIMIT, TERMINAL_PAGE_SIZE, type IndicatorPeriods, type TerminalChart, type TerminalInterval,
  type TerminalPaperOverview, type TerminalProjection } from "@arbix/shared-types";
import type { FuturesPaperRuntime, PaperPeerRisk } from "../futures/futures-paper-runtime.js";
import { BinanceChartData } from "../market/binance-chart-data.js";
import { summarizeIndicators } from "../market/technical-indicators.js";
import type { EngineDatabase } from "../persistence/database.js";
import type { SpotPaperRuntime } from "../spot/spot-paper-runtime.js";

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
  private readonly profile: string;

  constructor(readonly spot: SpotPaperRuntime | undefined, readonly futures: FuturesPaperRuntime | undefined,
    private readonly storage: EngineDatabase, private readonly ceiling: string, private readonly maxLoss: string,
    spotDatabase: EngineDatabase | undefined, private readonly correlatedLimit = ceiling) {
    this.budget = new Decimal(spot?.journal(Date.now()).budget ?? 0).plus(futures?.ledger.account().budget ?? 0).toFixed();
    if (new Decimal(this.budget).gt(ceiling)) throw new Error("Paper product budgets exceed the combined capital ceiling.");
    this.peak = new Decimal(this.budget);
    this.charts = spot?.marketChartCache() ?? new BinanceChartData();
    this.profile = spotDatabase && futures ? `combined:${spotDatabase.path}` : futures ? "futures" : "spot";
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
    }
  }

  private sides(now: number) {
    return { spot: this.spot?.availableRisk(now) ?? idle, futures: this.futures?.risk(now) ?? idle };
  }

  private drawdown(sides: ReturnType<PaperTerminalPortfolio["sides"]>): Decimal | null {
    if (sides.spot.equity === null || sides.futures.equity === null || this.historyIssue) return null;
    return Decimal.max(0, this.peak.minus(new Decimal(sides.spot.equity).plus(sides.futures.equity)));
  }

  forFutures(now: number) {
    const sides = this.sides(now);
    return { ...sides.spot, drawdown: this.drawdown(sides)?.toFixed() ?? null };
  }

  lossLimitReached(now: number): boolean {
    return this.drawdown(this.sides(now))?.gte(this.maxLoss) ?? false;
  }

  guardSpot(exposure: string, loss: string, now: number): string | null {
    const { risk } = this.snapshotRisk(now);
    if (risk.issue || risk.gross === null || risk.remainingLoss === null) return risk.issue ?? "Combined risk evidence is unavailable.";
    if (new Decimal(risk.gross).plus(exposure).gt(this.correlatedLimit) || new Decimal(risk.remainingLoss).lt(loss)) {
      return "Combined exposure or maximum-loss allowance would be exceeded.";
    }
    return null;
  }

  sessionPreflight(now: number): string | null {
    const { risk } = this.snapshotRisk(now);
    if (risk.issue) return risk.issue;
    if (new Decimal(risk.available).lte(0) || risk.remainingLoss === null || new Decimal(risk.remainingLoss).lte(0) ||
        new Decimal(risk.budget).gt(this.ceiling) || new Decimal(risk.reserved).gt(0)) {
      return "Paper account, reservation or portfolio loss preflight failed.";
    }
    return null;
  }

  private snapshotRisk(now: number) {
    const sides = this.sides(now);
    const { spot, futures } = sides;
    const drawdown = this.drawdown(sides);
    const gross = spot.gross === null || futures.gross === null ? null : new Decimal(spot.gross).plus(futures.gross).toFixed();
    const remaining = drawdown === null || spot.loss === null || futures.loss === null ? null
      : Decimal.max(0, new Decimal(this.maxLoss).minus(drawdown).minus(spot.loss).minus(futures.loss)).toFixed();
    const spotAccount = this.spot?.projection(now).spot;
    const futuresAccount = this.futures?.account(now);
    const risk: NonNullable<TerminalPaperOverview["risk"]> = { budget: this.budget, gross, correlated: gross, correlatedLimit: this.correlatedLimit,
      reserved: new Decimal(spotAccount?.reservedCapital ?? 0).plus(futuresAccount?.reservedCapital ?? 0).toFixed(),
      available: new Decimal(spotAccount?.balance ?? 0).plus(futuresAccount?.availableMargin ?? 0).toFixed(),
      drawdown: drawdown?.toFixed() ?? null, remainingLoss: remaining,
      issue: this.historyIssue ?? (spot.blocked || futures.blocked ? "Recovery or stale risk evidence blocks new entries." : null) };
    return { risk, futuresAccount };
  }

  observe(now: number): void {
    if (this.spot?.status.readOnly || this.historyIssue) return;
    try {
      const { spot, futures } = this.sides(now);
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
          db.prepare("INSERT INTO paper_terminal_equity VALUES(?,?,?)").run(this.profile, now, value.toFixed());
          db.prepare(`DELETE FROM paper_terminal_equity WHERE profile=? AND at IN
            (SELECT at FROM paper_terminal_equity WHERE profile=? ORDER BY at DESC LIMIT -1 OFFSET ?)`)
            .run(this.profile, this.profile, historyLimit);
        }
      }).immediate();
      this.peak = peak;
      if (sample) this.history = [...this.history.slice(-(historyLimit - 1)), { at: now, value: value.toFixed() }];
    } catch {
      this.historyIssue = "Portfolio equity journal failed. New paper entries are blocked.";
    }
  }

  projection(now: number, offset?: number): TerminalProjection {
    const spot = this.spot?.projection(now, offset);
    const { risk, futuresAccount: futures } = this.snapshotRisk(now);
    const a = spot?.spot;
    const combine = (one: string | null | undefined, two: string | null | undefined) =>
      one === null || two === null ? null : new Decimal(one ?? 0).plus(two ?? 0).toFixed();
    const equity = combine(a?.equity, futures?.equity);
    const realizedPnl = combine(a?.realizedPnl, futures?.realizedPnl)!;
    const unrealizedPnl = combine(a?.unrealizedPnl, futures?.unrealizedPnl);
    const futuresRows = this.futures ? [...this.futures.ledger.openPositions()] : [];
    const spotJournal = this.spot?.journal(now);
    const combined = this.futures?.ledger.dailyActivity(now);
    const daily = combined ?? spot?.daily ?? null;
    const total = (spot?.daily?.total ?? 0) + (combined?.total ?? 0);
    const profitable = (spot?.daily?.profitable ?? 0) + (combined?.profitable ?? 0);
    const count = (spotJournal?.count ?? 0) + (this.futures?.ledger.count ?? 0);
    const rows = spot?.positions?.rows ?? [];
    return { source: futures ? "portfolio-paper" : "spot-paper", asOf: now, spot: a ?? null, futures: futures ?? null,
      spotControl: spot?.spotControl, futuresControl: this.futures?.status,
      total: { equity, realizedPnl, unrealizedPnl, freshness: equity === null ? "unavailable" : a?.freshness === "stale" ? "stale" : "fresh" },
      daily: daily && { utcDate: daily.utcDate, total, profitable, losing: (spot?.daily?.losing ?? 0) + (combined?.losing ?? 0),
        realizedNetPnl: combine(spot?.daily?.realizedNetPnl, combined?.realizedNetPnl)!, winRate: total ? new Decimal(profitable).mul(100).div(total).toFixed(2) : null },
      openSummary: { count: (spot?.openSummary?.count ?? 0) + futuresRows.length,
        exitPending: (spot?.openSummary?.exitPending ?? 0) + futuresRows.filter((row) => row.exitReason).length, exposure: risk.gross },
      paperOverview: { risk, equity: this.history,
        open: [...(spotJournal?.open ?? []), ...futuresRows.slice(0, 12).map((row) => this.futures!.value(row, now))].slice(0, 24),
        recent: [...(spotJournal?.recent ?? []), ...(this.futures?.ledger.recent() ?? [])].sort((a, b) => b.at - a.at).slice(0, 12),
        watchlist: [...(spotJournal?.watchlist ?? []), ...(this.futures?.watchlist() ?? [])] },
      positions: offset === undefined ? null : { total: count, offset, nextOffset: offset + TERMINAL_PAGE_SIZE < count ? offset + TERMINAL_PAGE_SIZE : null,
        rows: [...rows, ...(rows.length === TERMINAL_PAGE_SIZE || !this.futures ? [] :
          this.futures.ledger.page(Math.max(0, offset - (spotJournal?.count ?? 0)), TERMINAL_PAGE_SIZE - rows.length)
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
