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

function saveLedgerFixture(id: string, resolution: "paired-fill" | "recovered" | "zero-fill" | null,
  net: string, released = resolution !== null, pairedSellRevenue = "10.062") {
  database.connection.prepare("INSERT INTO execution_cycles VALUES (?, 'BTC/USDT', '0.0005', ?, ?, ?, NULL)")
    .run(id, noon, resolution === null ? "unresolved" : "resolved", resolution);
  database.connection.prepare(`
    INSERT INTO execution_context VALUES (?, ?, '{}', 0, ?, '0', 1, ?, ?)
  `).run(id, id, net, Number(released), noon);
  database.connection.prepare(`
    INSERT INTO capital_reservations VALUES (?, ?, 'binance', 'bybit', '20', 'USDT', 'BTC', '0.0005', ?, ?, ?)
  `).run(id, id, released ? "RELEASED" : "ACTIVE", noon, released ? noon + 1 : null);
  if (resolution === "paired-fill") {
    const leg = database.connection.prepare(`
      INSERT INTO execution_legs VALUES (?, ?, ?, 'filled', '0.0005', '0', ?, 'USDT', '0.01', '0.01', NULL)
    `);
    leg.run(id, "buy", "binance", "10");
    leg.run(id, "sell", "bybit", pairedSellRevenue);
  }
}

it("measures arbitrary session coverage and stores only durably settled session P&L at stop", () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  const start = noon + 123_456;
  saveLedgerFixture("before-session", "paired-fill", "0.99");
  const recorder = new OpportunityRecorder(database, start);
  recorder.beginSession(start);
  const fresh = { ...empty, evaluatedDirections: 1, opportunities: [positive] };
  vi.advanceTimersByTime(5_000);
  recorder.record(fresh, start + 5_000);
  vi.advanceTimersByTime(10_000);
  recorder.record(empty, start + 15_000);
  vi.advanceTimersByTime(40_000);
  recorder.record(fresh, start + 55_000);
  vi.advanceTimersByTime(4_000);
  recorder.record(fresh, start + 59_000);

  saveLedgerFixture("paired", "paired-fill", "0.042");
  saveLedgerFixture("paired-loss", "paired-fill", "0", true, "9.92");
  saveLedgerFixture("unresolved", null, "0.51");
  saveLedgerFixture("held", "recovered", "0.62", false);
  saveLedgerFixture("zero-fill", "zero-fill", "0");
  expect(recorder.getSummary(true, start + 59_000).sessions[0]).toMatchObject({
    startedAt: start, endedAt: null, runningMs: 59_000, observedMs: 14_000,
    scans: 4, freshScans: 3, distinctOpportunities: 2, estimatedNetProfit: "0.24", settledPaper: null,
  });
  expect(database.connection.prepare("SELECT count(*) FROM scanner_session_statistics").pluck().get()).toBe(0);
  recorder.finishObserving(start + 59_000);
  vi.advanceTimersByTime(5_000);
  saveLedgerFixture("drained-recovery", "recovered", "-0.087");
  recorder.endSession(false);

  const path = database.path;
  database.close();
  database = new EngineDatabase({ path });
  const reopened = new OpportunityRecorder(database, start + 64_000);
  expect(reopened.getSummary(false, start + 64_000).sessions).toMatchObject([{
    endedAt: start + 59_000, runningMs: 59_000, observedMs: 14_000, stopConfirmed: false,
    settledPaper: { cycles: 3, netProfit: "-0.145" }, settlementError: null,
  }]);
  reopened.beginSession(start + 64_000);
  expect(reopened.getSummary(true, start + 64_000).sessions[0]).toMatchObject({ scans: 0, freshScans: 0, observedMs: 0 });
});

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

  for (let index = 0; index < 13; index++) {
    const start = noon + 170 * HOUR_MS + index * 1_000;
    recorder.beginSession(start);
    recorder.finishObserving(start + 100);
    recorder.endSession(true);
  }
  const recent = new OpportunityRecorder(database, noon + 170 * HOUR_MS).getSummary(false, noon + 170 * HOUR_MS).sessions;
  expect(recent).toHaveLength(12);
  expect(recent.at(-1)?.startedAt).toBe(noon + 170 * HOUR_MS + 1_000);
});

it("retains a failed batch for retry without partial or duplicate saves", () => {
  const recorder = new OpportunityRecorder(database, noon);
  recorder.beginSession(noon);
  recorder.record(empty, noon);
  recorder.record(empty, noon + HOUR_MS);
  database.connection.exec(`
    CREATE TRIGGER reject_second_hour BEFORE INSERT ON scanner_hourly_statistics
    WHEN new.hour_start = ${noon + HOUR_MS}
    BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END;
  `);
  recorder.finishObserving(noon + HOUR_MS);
  recorder.endSession(true);
  expect(rowCount()).toBe(0);
  expect(database.connection.prepare("SELECT count(*) FROM scanner_session_statistics").pluck().get()).toBe(0);
  expect(recorder.getSummary(false, noon + HOUR_MS).persistenceError).toContain("fixture write failure");
  database.connection.exec("DROP TRIGGER reject_second_hour");
  recorder.endSession();
  recorder.endSession();
  expect(rowCount()).toBe(2);
  expect(recorder.getSummary(false, noon + HOUR_MS).persistenceError).toBeNull();
  const reopened = new OpportunityRecorder(database, noon + HOUR_MS).getSummary(false, noon + HOUR_MS);
  expect(reopened.hours.map(({ scans }) => scans)).toEqual([1, 1]);
  expect(reopened.sessions).toMatchObject([{ scans: 2, stopConfirmed: true, settledPaper: { cycles: 0, netProfit: "0" } }]);
});
