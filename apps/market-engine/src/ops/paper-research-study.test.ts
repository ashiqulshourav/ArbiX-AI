import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import { afterEach, expect, it, vi } from "vitest";
import { createMarket } from "../portfolio/paper-execution-fixture.js";
import { withBtcCapture } from "./paper-capture-lock.js";
import { researchSizes } from "./paper-research-sizes.js";
import {
  claimResearchWindow, loadResearchPlan, planResearchStudy, researchStudyReport, saveResearchPlan, saveResearchReceipt,
} from "./paper-research-study.js";
import { runPaperWindow } from "./paper-validation-runner.js";
import { fetchSpotFixture } from "./spot-rest-fixture.js";

const fixture = vi.hoisted(() => ({ sleep: vi.fn(), clients: [] as string[] }));
vi.mock("node:timers/promises", () => ({ setTimeout: fixture.sleep }));

vi.mock("../adapters/binance/binance-orderbook-client.js", async () => {
  const { OrderBook } = await import("../orderbook/order-book.js");
  const { orderBookManager } = await import("../orderbook/multi-coin-orderbook-manager.js");
  return { BinanceOrderBookClient: class {
    start() {
      fixture.clients.push("binance");
      const book = new OrderBook();
      book.loadSnapshot({ updateId: 1, bids: [{ price: "99", quantity: "1" }], asks: [{ price: "100", quantity: "1" }] });
      orderBookManager.register("binance", "BTC/USDT", book);
      orderBookManager.setConnectionState("binance", "BTC/USDT", "connected");
    }
    async stop() { orderBookManager.remove("binance", "BTC/USDT"); }
  } };
});

vi.mock("../adapters/bybit/bybit-orderbook-client.js", async () => {
  const { OrderBook } = await import("../orderbook/order-book.js");
  const { orderBookManager } = await import("../orderbook/multi-coin-orderbook-manager.js");
  return { BybitOrderBookClient: class {
    start() {
      fixture.clients.push("bybit");
      const book = new OrderBook();
      book.loadSnapshot({ updateId: 1, bids: [{ price: "103", quantity: "1" }], asks: [{ price: "104", quantity: "1" }] });
      orderBookManager.register("bybit", "BTC/USDT", book);
      orderBookManager.setConnectionState("bybit", "BTC/USDT", "connected");
    }
    async stop() { orderBookManager.remove("bybit", "BTC/USDT"); }
  } };
});

const day = Date.UTC(2026, 11, 21);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fixture.clients.length = 0;
});

it("sizes all targets to the common venue grid and records sizes below the minimum", () => {
  const market = createMarket();
  market.exchanges.binance!.quantityStepSize = "0.003";
  market.exchanges.bybit!.marketQuantityStepSize = "0.002";
  const rules = [market.exchanges.binance, market.exchanges.bybit];
  expect(researchSizes(rules, new Decimal(100))).toEqual([
    { targetUsdt: 10, quantity: "0.096" }, { targetUsdt: 15, quantity: "0.15" }, { targetUsdt: 20, quantity: "0.198" },
  ]);
  market.exchanges.bybit!.marketMinQuantity = "0.101";
  expect(researchSizes(rules, new Decimal(100))[0]).toEqual({ targetUsdt: 10, reason: "belowMinimumQuantity" });
});

it("preselects UTC slots and excludes another capture while the cross-study lock is held", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-prof-02-"));
  try {
    const plan = planResearchStudy("2026-12-21", 10, "45", day - 1);
    expect(plan.windows.map(({ id, opensAt }) => [id, new Date(opensAt).getUTCHours()]))
      .toEqual([["asia", 2], ["europe", 8], ["us", 14], ["quiet", 22]]);
    expect(() => planResearchStudy("2026-12-21", 10, "45", plan.windows[0]!.opensAt)).toThrow(/Preselect/);
    const root = join(directory, "study");
    saveResearchPlan(root, plan);
    expect(loadResearchPlan(root)).toEqual(plan);
    expect((await researchStudyReport(root, plan)).totals).toBeNull();
    expect(() => claimResearchWindow(root, plan, "asia", day)).toThrow(/between/);
    claimResearchWindow(root, plan, "asia", plan.windows[0]!.opensAt);
    expect(() => claimResearchWindow(root, plan, "asia", plan.windows[0]!.opensAt)).toThrow(/already exists/);
    expect(() => claimResearchWindow(root, plan, "europe", plan.windows[1]!.opensAt)).toThrow(/unfinished/);
    const lock = join(directory, "guard.sqlite");
    await withBtcCapture(async () => {
      await expect(withBtcCapture(async () => {}, lock)).rejects.toThrow(/already running/);
    }, lock);
    await expect(withBtcCapture(async () => "released", lock)).resolves.toBe("released");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("carries one guarded ledger across sequential fixture windows and reconstructs a hash-checked report", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-prof-02-"));
  const root = join(directory, "study");
  const plan = planResearchStudy("2026-12-21", 10, "48", day - 1);
  vi.useFakeTimers({ toFake: ["Date"] });
  fixture.sleep.mockImplementation(async (ms: number) => vi.setSystemTime(Date.now() + ms));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => new URL(String(input)).pathname.endsWith("ticker/price")
    ? Response.json({ symbol: "BTCUSDT", price: "100" }) : fetchSpotFixture(input));
  try {
    saveResearchPlan(root, plan);
    for (const window of plan.windows.slice(0, 2)) {
      vi.setSystemTime(window.opensAt);
      const { output, scope } = claimResearchWindow(root, plan, window.id);
      const result = await runPaperWindow(output, plan.seconds, new AbortController().signal, scope);
      expect(result.cleanShutdown).toBe(true);
      const receipt = await saveResearchReceipt(output, window.id, result);
      expect(receipt.captureSha256).toMatch(/^[\da-f]{64}$/);
    }
    const report = await researchStudyReport(root, loadResearchPlan(root));
    expect(await researchStudyReport(root, plan)).toEqual(report);
    expect(fixture.clients).toEqual(["binance", "bybit", "binance", "bybit"]);
    expect(report.totals).toEqual({ settled: 1, netProfitUsdt: "0.5594", feesUsdt: "0.0406" });
    expect(report.windows).toMatchObject([
      { status: "complete", utcHour: "2026-12-21T02:00:00.000Z", result: {
        initialInventory: { binance: { USDT: "24" }, bybit: { BTC: "0.24" } },
        directions: { "binance->bybit": { episodes: 1, attempts: 1, settled: 1 } },
        hourly: { sizes: [
          { targetUsdt: 10, quantity: "0.1", episodes: 1, settled: 0 },
          { targetUsdt: 15, quantity: "0.15", episodes: 1, settled: 0 },
          { targetUsdt: 20, quantity: "0.2", episodes: 1, settled: 1 },
        ] }, activeHolds: 0,
      } },
      { status: "complete", utcHour: "2026-12-21T08:00:00.000Z", result: {
        initialInventory: { binance: { USDT: "3.98", BTC: "0.2" }, bybit: { BTC: "0.04", USDT: "20.5794" } },
        settled: [], walletMovements: 0,
        hourly: { sizes: [{ rejections: { quoteBlockedSamples: 1 } }, {}, {}] },
      } },
      { status: "unrecorded" }, { status: "unrecorded" },
    ]);
    const raw = join(root, "asia", "capture.jsonl");
    const events = readFileSync(raw, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(events.filter(({ kind }) => kind === "decision").map(({ outcome }) => outcome))
      .toEqual(["rechecked", "rechecked", "rechecked", "settled"]);
    expect(events.slice(1).map(({ at }) => at)).toEqual(events.slice(1).map(({ at }) => at).sort((a, b) => a - b));
    appendFileSync(raw, "\n");
    await expect(researchStudyReport(root, plan)).rejects.toThrow(/does not match/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
