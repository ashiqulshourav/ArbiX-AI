import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EngineDatabase } from "../persistence/database.js";
import { emptyArbitrageScan } from "./arbitrage-scanner.js";
import { OpportunityRecorder } from "./opportunity-recorder.js";

const HOUR_MS = 3_600_000;
const noon = Date.parse("2026-12-20T12:00:00Z");
const positive = { symbol: "BTC/USDT", buyExchange: "binance", sellExchange: "bybit", quantity: "0.0005",
  result: { netProfit: "0.12" } } as const;
const empty = emptyArbitrageScan();
let directory: string;
let database: EngineDatabase;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "arbix-opportunity-history-"));
  database = new EngineDatabase({ path: join(directory, "paper.sqlite") });
});

afterEach(() => {
  vi.useRealTimers();
  database.close();
  rmSync(directory, { recursive: true, force: true });
});

function rowCount() {
  return database.connection.prepare("SELECT COUNT(*) FROM scanner_hourly_statistics").pluck().get();
}

it("deduplicates ordered routes and splits sampled durations at UTC hour and session boundaries", () => {
  const recorder = new OpportunityRecorder(database, noon - 2_000);
  const higher = { ...positive, result: { netProfit: "0.18" } };
  const reverse = { ...positive, buyExchange: "bybit", sellExchange: "binance" } as const;
  recorder.record({ ...empty, opportunities: [positive, reverse] }, noon - 2_000);
  recorder.record({ ...empty, opportunities: [higher, reverse] }, noon + 1_000);
  recorder.record({ ...empty, diagnostics: { ...empty.diagnostics, nonProfitable: 2 } }, noon + 2_000);
  recorder.record({ ...empty, opportunities: [higher] }, noon + 3_000);
  recorder.record({ ...empty, opportunities: [higher] }, noon + 35_000);
  expect(rowCount()).toBe(0);
  recorder.endSession();
  expect(rowCount()).toBe(2);

  const path = database.path;
  database.close();
  database = new EngineDatabase({ path });
  const reopened = new OpportunityRecorder(database, noon + 36_000);
  expect(reopened.getSummary(false, noon + 36_000)).toMatchObject({ recording: false, persistenceError: null, hours: [
    { hourStart: noon, scans: 4, distinctOpportunities: 2, estimatedNetProfit: "0.36",
      peakEstimatedNetProfit: "0.18", observedDurationMs: 2_000, diagnostics: { nonProfitable: 2 } },
    { hourStart: noon - HOUR_MS, scans: 1, distinctOpportunities: 2, estimatedNetProfit: "0.24",
      peakEstimatedNetProfit: "0.12", observedDurationMs: 4_000, diagnostics: {} },
  ] });
  reopened.record({ ...empty, opportunities: [higher] }, noon + 36_000);
  reopened.endSession();
  expect(reopened.getSummary(false, noon + 36_000).hours[0]).toMatchObject({
    scans: 5, distinctOpportunities: 3, estimatedNetProfit: "0.54", observedDurationMs: 2_000,
  });
});

it("batches writes on observed scans and retains only the latest 168 UTC buckets", () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  const recorder = new OpportunityRecorder(database, noon);
  recorder.record(empty, noon);
  vi.advanceTimersByTime(59_999);
  recorder.record(empty, noon + 59_999);
  expect(rowCount()).toBe(0);
  vi.advanceTimersByTime(1);
  expect(rowCount()).toBe(0);
  recorder.record(empty, noon + 60_000);
  expect(rowCount()).toBe(1);

  for (let hour = 1; hour <= 170; hour++) recorder.record(empty, noon + hour * HOUR_MS);
  recorder.endSession();
  expect(rowCount()).toBe(168);
  const summary = recorder.getSummary(false, noon + 170 * HOUR_MS);
  expect(summary.hours).toHaveLength(168);
  expect(summary.hours.at(-1)?.hourStart).toBe(noon + 3 * HOUR_MS);
});

it("retains a failed batch for retry without partial or duplicate saves", () => {
  const recorder = new OpportunityRecorder(database, noon);
  recorder.record(empty, noon);
  recorder.record(empty, noon + HOUR_MS);
  database.connection.exec(`
    CREATE TRIGGER reject_second_hour BEFORE INSERT ON scanner_hourly_statistics
    WHEN new.hour_start = ${noon + HOUR_MS}
    BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END;
  `);
  recorder.endSession();
  expect(rowCount()).toBe(0);
  expect(recorder.getSummary(false, noon + HOUR_MS).persistenceError).toContain("fixture write failure");
  database.connection.exec("DROP TRIGGER reject_second_hour");
  recorder.endSession();
  recorder.endSession();
  expect(rowCount()).toBe(2);
  expect(recorder.getSummary(false, noon + HOUR_MS).persistenceError).toBeNull();
  expect(new OpportunityRecorder(database, noon + HOUR_MS).getSummary(false, noon + HOUR_MS)
    .hours.map(({ scans }) => scans)).toEqual([1, 1]);
});
