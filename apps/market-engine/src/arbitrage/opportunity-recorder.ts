import { Decimal } from "decimal.js";
import type { MarketExchangeId } from "../market/market-discovery.js";
import type { EngineDatabase } from "../persistence/database.js";
import { emptyArbitrageScan, type ArbitrageScanResult, type ScannerDiagnostics } from "./arbitrage-scanner.js";

const HOUR_MS = 3_600_000;
const RETENTION_HOURS = 168;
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

type ScannerSample = Pick<ArbitrageScanResult<MarketExchangeId>, "diagnostics"> & {
  opportunities: readonly (Pick<ArbitrageScanResult<MarketExchangeId>["opportunities"][number],
    "symbol" | "buyExchange" | "sellExchange" | "quantity"> & { result: { netProfit: string } })[];
};

function utcHour(now: number): number {
  return Math.floor(now / HOUR_MS) * HOUR_MS;
}

function oldestHour(hour: number): number {
  return hour - (RETENTION_HOURS - 1) * HOUR_MS;
}

export class OpportunityRecorder {
  private readonly hours = new Map<number, OpportunityHour>();
  private readonly dirty = new Set<number>();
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
      this.restored = true;
    } catch (error) {
      this.hours.clear();
      this.persistenceError = `Could not load opportunity history: ${String(error)}`;
    }
  }

  record(scan: ScannerSample, now: number): void {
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
      }
    }
    this.activeRoutes.clear();
    const previousRoutes = this.activeRoutes;
    this.activeRoutes = this.sampleRoutes;
    this.sampleRoutes = previousRoutes;
    this.previousScanAt = now;

    const elapsed = performance.now();
    this.nextFlushAt ??= elapsed + FLUSH_INTERVAL_MS;
    if (elapsed >= this.nextFlushAt) this.flush();
  }

  endSession(): void {
    this.activeRoutes.clear();
    this.previousScanAt = null;
    this.flush();
  }

  getSummary(recording: boolean, now = Date.now()) {
    const hour = utcHour(now);
    const cutoff = oldestHour(hour);
    return {
      recording,
      retentionHours: RETENTION_HOURS,
      persistenceError: this.persistenceError,
      hours: [...this.hours.values()].filter(({ hourStart }) => hourStart >= cutoff && hourStart <= hour)
        .sort((a, b) => b.hourStart - a.hourStart),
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
    if (!this.restored || this.dirty.size === 0) return;
    try {
      this.database.transaction((connection) => {
        const save = connection.prepare(`
          INSERT INTO scanner_hourly_statistics (hour_start, statistics_json) VALUES (?, ?)
          ON CONFLICT (hour_start) DO UPDATE SET statistics_json = excluded.statistics_json
        `);
        for (const hour of this.dirty) save.run(hour, JSON.stringify(this.hours.get(hour)));
        connection.prepare("DELETE FROM scanner_hourly_statistics WHERE hour_start NOT BETWEEN ? AND ?")
          .run(oldestHour(this.currentHour), this.currentHour);
      });
      this.dirty.clear();
      this.persistenceError = null;
    } catch (error) {
      this.persistenceError = `Could not save opportunity history: ${String(error)}`;
    }
  }
}
