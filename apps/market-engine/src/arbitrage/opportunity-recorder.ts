import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import type { MarketExchangeId } from "../market/market-discovery.js";
import type { EngineDatabase } from "../persistence/database.js";
import { readPaperCycleCursor, readSettledSessionPnl } from "../persistence/session-paper-pnl.js";
import { describeScannerObservation, emptyArbitrageScan, type ArbitrageScanResult, type ScannerDiagnostics } from "./arbitrage-scanner.js";

const HOUR_MS = 3_600_000;
const RETENTION_HOURS = 168;
const RETAINED_SESSIONS = 12;
const FLUSH_INTERVAL_MS = 60_000;
const MAX_SAMPLE_GAP_MS = 30_000;
const diagnosticKeys = Object.keys(emptyArbitrageScan().diagnostics) as Array<keyof ScannerDiagnostics>;

interface OpportunityHour {
  hourStart: number;
  scans: number;
  distinctOpportunities: number;
  estimatedNetProfit: string;
  peakEstimatedNetProfit: string;
  observedDurationMs: number;
  diagnostics: Partial<ScannerDiagnostics>;
}

type ScannerSample = Pick<ArbitrageScanResult<MarketExchangeId>, "diagnostics" | "evaluatedDirections" | "rejectedDirections" | "skippedMarkets"> & {
  opportunities: readonly (Pick<ArbitrageScanResult<MarketExchangeId>["opportunities"][number],
    "symbol" | "buyExchange" | "sellExchange" | "quantity"> & { result: { netProfit: string } })[];
};

interface OpportunitySession {
  id: string;
  startedAt: number;
  endedAt: number | null;
  runningMs: number;
  observedMs: number;
  scans: number;
  freshScans: number;
  distinctOpportunities: number;
  estimatedNetProfit: string;
  stopConfirmed: boolean | null;
  settledPaper: ReturnType<typeof readSettledSessionPnl> | null;
  settlementError: string | null;
}

function utcHour(now: number): number {
  return Math.floor(now / HOUR_MS) * HOUR_MS;
}

function oldestHour(hour: number): number {
  return hour - (RETENTION_HOURS - 1) * HOUR_MS;
}

export class OpportunityRecorder {
  private lastObservation: ReturnType<typeof describeScannerObservation> | null = null;
  private readonly hours = new Map<number, OpportunityHour>();
  private readonly dirty = new Set<number>();
  private readonly recentSessions: Array<{ report: OpportunitySession; dirty: boolean }> = [];
  private session: {
    report: OpportunitySession;
    startedMonotonic: number;
    previousObservation: number | null;
    cursor: bigint | null;
  } | null = null;
  private activeRoutes = new Set<string>();
  private sampleRoutes = new Set<string>();
  private previousScanAt: number | null = null;
  private nextFlushAt: number | null = null;
  private currentHour: number;
  private restored = false;
  private persistenceError: string | null = null;

  constructor(private readonly database: EngineDatabase, now = Date.now()) {
    this.currentHour = utcHour(now);
    try {
      const rows = database.connection.prepare(`
        SELECT statistics_json FROM scanner_hourly_statistics WHERE hour_start BETWEEN ? AND ?
      `).pluck().all(oldestHour(this.currentHour), this.currentHour) as string[];
      for (const row of rows) {
        const hour = JSON.parse(row) as OpportunityHour;
        this.hours.set(hour.hourStart, hour);
      }
      const sessions = database.connection.prepare(`
        SELECT statistics_json FROM scanner_session_statistics ORDER BY rowid DESC LIMIT ?
      `).pluck().all(RETAINED_SESSIONS) as string[];
      for (const row of sessions) {
        this.recentSessions.push({ report: JSON.parse(row) as OpportunitySession, dirty: false });
      }
      this.restored = true;
    } catch (error) {
      this.hours.clear();
      this.recentSessions.length = 0;
      this.persistenceError = `Could not load opportunity history: ${String(error)}`;
    }
  }

  beginSession(now = Date.now()): void {
    this.lastObservation = null;
    const startedMonotonic = performance.now();
    const report: OpportunitySession = { id: randomUUID(), startedAt: now, endedAt: null,
      runningMs: 0, observedMs: 0, scans: 0, freshScans: 0, distinctOpportunities: 0,
      estimatedNetProfit: "0", stopConfirmed: null, settledPaper: null, settlementError: null };
    let cursor: bigint | null = null;
    try {
      cursor = readPaperCycleCursor(this.database.connection);
    } catch (error) {
      report.settlementError = `Could not establish the paper ledger start: ${String(error)}`;
    }
    this.session = { report, startedMonotonic, previousObservation: null, cursor };
  }

  record(scan: ScannerSample, now: number): void {
    this.lastObservation = describeScannerObservation(scan, now, null);
    const elapsed = performance.now();
    const session = this.session;
    if (session) {
      session.report.scans++;
      if (scan.evaluatedDirections > 0) session.report.freshScans++;
      if (session.previousObservation !== null && elapsed - session.previousObservation <= MAX_SAMPLE_GAP_MS) {
        session.report.observedMs += elapsed - session.previousObservation;
      }
      session.previousObservation = elapsed;
    }
    const hour = utcHour(now);
    if (hour !== this.currentHour) {
      const cutoff = oldestHour(hour);
      for (const key of this.hours.keys()) {
        if (key < cutoff || key > hour) {
          this.hours.delete(key);
          this.dirty.delete(key);
        }
      }
      this.currentHour = hour;
    }

    const bucket = this.getBucket(hour);
    bucket.scans++;
    for (const key of diagnosticKeys) {
      const count = scan.diagnostics[key];
      if (count) bucket.diagnostics[key] = (bucket.diagnostics[key] ?? 0) + count;
    }

    const prior = this.previousScanAt;
    const adjacent = prior !== null && now >= prior && now - prior <= MAX_SAMPLE_GAP_MS;
    for (const { symbol, buyExchange, sellExchange, quantity, result } of scan.opportunities) {
      const route = `${symbol}:${buyExchange}:${sellExchange}:${quantity}`;
      this.sampleRoutes.add(route);
      const net = new Decimal(result.netProfit);
      if (net.gt(bucket.peakEstimatedNetProfit)) bucket.peakEstimatedNetProfit = result.netProfit;
      if (adjacent && this.activeRoutes.has(route)) {
        const elapsed = now - Math.max(hour, prior);
        bucket.observedDurationMs += elapsed;
        if (prior < hour) this.getBucket(hour - HOUR_MS).observedDurationMs += hour - prior;
      } else {
        bucket.distinctOpportunities++;
        bucket.estimatedNetProfit = net.plus(bucket.estimatedNetProfit).toString();
        if (session) {
          session.report.distinctOpportunities++;
          session.report.estimatedNetProfit = net.plus(session.report.estimatedNetProfit).toString();
        }
      }
    }
    this.activeRoutes.clear();
    const previousRoutes = this.activeRoutes;
    this.activeRoutes = this.sampleRoutes;
    this.sampleRoutes = previousRoutes;
    this.previousScanAt = now;

    this.nextFlushAt ??= elapsed + FLUSH_INTERVAL_MS;
    if (elapsed >= this.nextFlushAt) this.flush();
  }

  finishObserving(now = Date.now()): void {
    if (this.session && this.session.report.endedAt === null) {
      this.session.report.endedAt = now;
      this.session.report.runningMs = performance.now() - this.session.startedMonotonic;
    }
  }

  endSession(stopConfirmed = false): void {
    this.activeRoutes.clear();
    this.previousScanAt = null;
    if (this.session) {
      this.finishObserving();
      const { report, cursor } = this.session;
      report.stopConfirmed = stopConfirmed;
      if (cursor !== null) {
        try {
          report.settledPaper = readSettledSessionPnl(this.database.connection, cursor);
        } catch (error) {
          report.settlementError = `Could not read settled paper P&L: ${String(error)}`;
        }
      }
      this.recentSessions.unshift({ report, dirty: true });
      this.recentSessions.length = Math.min(this.recentSessions.length, RETAINED_SESSIONS);
      this.session = null;
    }
    this.flush();
  }

  getSummary(recording: boolean, now = Date.now()) {
    const hour = utcHour(now);
    const cutoff = oldestHour(hour);
    const sessions = this.recentSessions.map(({ report }) => report);
    if (this.session) {
      const { report, startedMonotonic } = this.session;
      sessions.unshift(report.endedAt === null ? { ...report, runningMs: performance.now() - startedMonotonic } : report);
    }
    return {
      recording,
      retentionHours: RETENTION_HOURS,
      persistenceError: this.persistenceError,
      sessions,
      hours: [...this.hours.values()].filter(({ hourStart }) => hourStart >= cutoff && hourStart <= hour)
        .sort((a, b) => b.hourStart - a.hourStart),
    };
  }

  getMonitorSummary() {
    const lastReport = this.recentSessions[0]?.report;
    const sample = this.session?.report ?? lastReport;
    return {
      lastObservation: this.lastObservation,
      diagnosticEstimate: sample && sample.scans > 0 ? sample.estimatedNetProfit : null,
      lastReport: lastReport ? {
        endedAt: lastReport.endedAt,
        stopConfirmed: lastReport.stopConfirmed,
        settledPaper: lastReport.settledPaper,
        settlementError: lastReport.settlementError,
      } : null,
      persistenceError: this.persistenceError,
    };
  }

  private getBucket(hourStart: number): OpportunityHour {
    this.dirty.add(hourStart);
    let bucket = this.hours.get(hourStart);
    if (!bucket) {
      bucket = { hourStart, scans: 0, distinctOpportunities: 0, estimatedNetProfit: "0",
        peakEstimatedNetProfit: "0", observedDurationMs: 0, diagnostics: {} };
      this.hours.set(hourStart, bucket);
    }
    return bucket;
  }

  private flush(): void {
    this.nextFlushAt = performance.now() + FLUSH_INTERVAL_MS;
    const sessionsDirty = this.recentSessions.some(({ dirty }) => dirty);
    if (!this.restored || (this.dirty.size === 0 && !sessionsDirty)) return;
    try {
      this.database.transaction((connection) => {
        if (this.dirty.size > 0) {
          const save = connection.prepare(`
            INSERT INTO scanner_hourly_statistics (hour_start, statistics_json) VALUES (?, ?)
            ON CONFLICT (hour_start) DO UPDATE SET statistics_json = excluded.statistics_json
          `);
          for (const hour of this.dirty) save.run(hour, JSON.stringify(this.hours.get(hour)));
          connection.prepare("DELETE FROM scanner_hourly_statistics WHERE hour_start NOT BETWEEN ? AND ?")
            .run(oldestHour(this.currentHour), this.currentHour);
        }
        if (sessionsDirty) {
          const saveSession = connection.prepare(`
            INSERT INTO scanner_session_statistics (id, statistics_json) VALUES (?, ?)
            ON CONFLICT (id) DO NOTHING
          `);
          // Older reports get lower rowids when several queued writes are retried together.
          for (let index = this.recentSessions.length - 1; index >= 0; index--) {
            const { report, dirty } = this.recentSessions[index]!;
            if (dirty) saveSession.run(report.id, JSON.stringify(report));
          }
          connection.prepare(`
            DELETE FROM scanner_session_statistics WHERE rowid IN (
              SELECT rowid FROM scanner_session_statistics ORDER BY rowid DESC LIMIT -1 OFFSET ?
            )
          `).run(RETAINED_SESSIONS);
        }
      });
      this.dirty.clear();
      for (const session of this.recentSessions) session.dirty = false;
      this.persistenceError = null;
    } catch (error) {
      this.persistenceError = `Could not save opportunity history: ${String(error)}`;
    }
  }
}
