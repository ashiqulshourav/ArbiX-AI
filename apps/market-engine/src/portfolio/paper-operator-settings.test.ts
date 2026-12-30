import { mkdtempSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { buildApiApp } from "../api/app.js";
import { openSpotPaperDatabase } from "../spot/spot-paper-ledger.js";
import { PaperOperatorSettings } from "./paper-operator-settings.js";
import { paperPerformance } from "./paper-performance.js";

const at = Date.UTC(2026, 11, 23);
const balances = { spot: "20", usdm: "18" };

it("persists revisioned operator policy and month locks and validates available paper funds and deterministic scope", () => {
  const folder = mkdtempSync(join(tmpdir(), "arbix-policy-"));
  const path = join(folder, "policy.sqlite");
  let database = openSpotPaperDatabase(path);
  try {
    const store = new PaperOperatorSettings(database.connection, "fixture", "50");
    const initial = store.view(null, balances, [], null);
    expect(() => store.save({ revision: 0, policy: { ...initial.policy, futuresBudget: "19" } }, at, balances, [])).toThrow(/margin/);
    expect(() => store.save({ revision: 0, policy: { ...initial.policy, allowOnly: true } }, at, balances, [])).toThrow(/Allowlist/);
    expect(() => store.save({ revision: 0, policy: { ...initial.policy, entryCooldownSeconds: 0 } }, at, balances, [])).toThrow(/entryCooldownSeconds/);
    const policy = { ...initial.policy, allowOnly: true, allow: ["BTC", "ETH"], block: ["binance:usdm:BTCUSDT"],
      disabledStrategies: ["smc"], spotBudget: "10", futuresBudget: "15", maxBookAgeMs: 500, maxMinutes: 20, maxTier: "NORMAL",
      maxPositionLoss: "0.5", maxExposure: "25", maxLeverage: 2, maxOpenPositions: 6, entryCooldownSeconds: 9 };
    store.save({ revision: 0, policy }, at, balances, []);
    expect(() => store.save({ revision: 0, policy }, at, balances, [])).toThrow(/Reload/);
    store.lockMonth("2026-12", at, "0.5");
    database.close();
    database = openSpotPaperDatabase(path);
    const restored = new PaperOperatorSettings(database.connection, "fixture", "50");
    expect(restored.view(null, balances, [], null)).toMatchObject({ revision: 1, audit: [{ revision: 1 }],
      policy: { spotBudget: "10", maxOpenPositions: 6, entryCooldownSeconds: 9 } });
    expect(restored.permits("binance:spot:BTCUSDT")).toBe(true);
    expect(restored.permits("binance:usdm:BTCUSDT")).toBe(false);
    expect(restored.permits("binance:spot:SOLUSDT")).toBe(false);
    expect(restored.monthLocked("2026-12")).toBe(true);
    expect(restored.monthLocked("2027-01")).toBe(false);
    const order = { product: "spot", id: "binance:spot:BTCUSDT", strategy: "research:breakout@1", now: at, observedAt: at,
      committed: "10", exposure: "10", loss: "0.1" } as const;
    expect(restored.entryGate(order)).toBeNull();
    expect(restored.entryGate({ ...order, strategy: "research:smc@1" })).toMatch(/strategy/);
    expect(restored.entryGate({ ...order, committed: "10.00001" })).toMatch(/budget/);
    expect(restored.entryGate({ ...order, exposure: "25.01" })).toMatch(/exposure/);
    expect(restored.entryGate({ ...order, loss: "0.6" })).toMatch(/Stressed/);
    expect(restored.entryGate({ ...order, observedAt: at - 500 })).toMatch(/freshness/);
    expect(restored.entryGate({ ...order, product: "usdm", id: "binance:usdm:ETHUSDT", leverage: 3 })).toMatch(/leverage/);
  } finally { database.close(); unlinkSync(path); rmdirSync(folder); }
});

it("preserves UTC reporting across month rollover and preview denies paper policy edits and fake fills", async () => {
  const now = Date.UTC(2027, 0, 1, 1);
  const result = paperPerformance(now, (_start, _end, record) => {
    record(Date.UTC(2026, 11, 31, 23), "-1.25");
    record(now, "-0.25");
    record(now, "-0.02", "-0.55");
  });
  expect(result.monthlyRealized).toBe("-0.27");
  expect(result.days).toMatchObject([{ utcDate: "2027-01-01", realizedNetPnl: "-0.27", losing: 1 }, { utcDate: "2026-12-31", realizedNetPnl: "-1.25" }]);
  const app = buildApiApp();
  try {
    const headers = { host: "127.0.0.1:5173", origin: "http://127.0.0.1:5173", "content-type": "application/json" };
    expect((await app.inject({ method: "PUT", url: "/terminal/settings", headers, payload: {} })).statusCode).toBe(409);
    expect((await app.inject({ method: "PUT", url: "/terminal/settings", headers: { ...headers, origin: "https://example.com" }, payload: {} })).statusCode).toBe(403);
    expect((await app.inject("/terminal/fills?product=spot")).json()).toBeNull();
    const spot = (await app.inject("/terminal?product=spot&offset=0")).json();
    expect(spot.positions.rows.length).toBeGreaterThan(0);
    expect(spot.positions.rows.every((row: { product: string }) => row.product === "spot")).toBe(true);
    expect(spot.daily).toBeNull();
    const local = await app.inject({ url: "/terminal?product=spot", headers: { "x-arbix-reporting-timezone": "Asia/Dhaka" } });
    expect(local.statusCode).toBe(200);
    expect(local.json().daily).toBeNull();
    expect((await app.inject({ url: "/terminal", headers: { "x-arbix-reporting-timezone": "Mars/Trading" } })).statusCode).toBe(400);
  } finally { await app.close(); }
});

it("groups actual receipts and closes by reporting day and month while the default risk calendar stays UTC", () => {
  const boundary = Date.UTC(2026, 11, 31, 18);
  const now = boundary + 1_800_000;
  const read: Parameters<typeof paperPerformance>[1] = (start, end, record) => {
    for (const [at, amount, closed, reason] of [
      [boundary - 1, "-0.2"],
      [boundary, "-0.3", "-0.5", "hard stop-loss"],
      [now, "0.1"],
    ] as const) {
      if (start <= at && at < end) record(at, amount, closed, reason);
    }
  };
  const local = paperPerformance(now, read, "Asia/Dhaka");
  expect(local.monthlyRealized).toBe("-0.2");
  expect(local.days).toMatchObject([
    { calendarDate: "2027-01-01", timeZone: "Asia/Dhaka", realizedNetPnl: "-0.2", losing: 1,
      exits: [{ category: "stop-loss", closed: 1, net: "-0.5" }] },
    { calendarDate: "2026-12-31", realizedNetPnl: "-0.2", total: 0 },
  ]);
  expect(paperPerformance(now, read)).toMatchObject({ monthlyRealized: "-0.4",
    days: [{ utcDate: "2026-12-31", realizedNetPnl: "-0.4", losing: 1 }] });
  const afterDst = Date.UTC(2026, 2, 9, 4);
  expect(paperPerformance(afterDst, (_start, _end, record) => {
    record(afterDst - 1, "-0.1");
    record(afterDst, "0.2");
  }, "America/New_York").days).toMatchObject([
    { calendarDate: "2026-03-09", realizedNetPnl: "0.2" }, { calendarDate: "2026-03-08", realizedNetPnl: "-0.1" },
  ]);
});

it("requires verified available Binance USDT for new planning allocations and keeps paper caps and prior revisions separate", () => {
  const folder = mkdtempSync(join(tmpdir(), "arbix-account-allocation-"));
  const path = join(folder, "policy.sqlite");
  const database = openSpotPaperDatabase(path);
  try {
    const init = new PaperOperatorSettings(database.connection, "test", "50");
    const { binanceSpotAllocation, binanceFuturesAllocation, maxOpenPositions, entryCooldownSeconds, ...legacy } = init.policy;
    database.connection.prepare("INSERT INTO paper_operator_policy VALUES(?,?,?,?,?)").run("test", 1, at, JSON.stringify(legacy), "[]");
    const store = new PaperOperatorSettings(database.connection, "test", "50");
    expect(store.policy).toMatchObject({ binanceSpotAllocation, binanceFuturesAllocation, maxOpenPositions, entryCooldownSeconds });
    const input = { revision: 1, policy: { ...legacy, spotBudget: "20", futuresBudget: "18", binanceSpotAllocation: "12.01", binanceFuturesAllocation: "1" } };
    expect(() => store.save(input, at + 1, balances, [])).toThrow(/Refresh and verify available Binance Spot/);
    expect(() => store.save(input, at + 1, balances, [], { spot: "12", usdm: null })).toThrow(/exceeds fresh available USDT/);
    expect(() => store.save(input, at + 1, balances, [], { spot: "13", usdm: null })).toThrow(/Futures USDT margin/);
    store.save(input, at + 1, balances, [], { spot: "13", usdm: "2" });
    const stored = store.view(null, balances, [], null);
    expect(stored).toMatchObject({ revision: 2, balances, policy: { spotBudget: "20", futuresBudget: "18", binanceSpotAllocation: "12.01", binanceFuturesAllocation: "1" },
      audit: [{ changed: expect.arrayContaining(["binanceSpotAllocation", "binanceFuturesAllocation"]) }, { revision: 1 }] });
    store.save({ revision: 2, policy: { ...legacy, spotBudget: "10" } }, at + 2, balances, []);
    expect(store.policy.binanceSpotAllocation).toBe("12.01");
    expect(() => store.save({ revision: 3, policy: { ...legacy, spotBudget: "51" } }, at + 3, balances, [])).toThrow(/50 USDT paper ceiling/);
  } finally { database.close(); unlinkSync(path); rmdirSync(folder); }
});
