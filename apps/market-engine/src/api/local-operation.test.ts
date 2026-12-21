import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BinanceOrderBookClient } from "../adapters/binance/binance-orderbook-client.js";
import { BybitOrderBookClient } from "../adapters/bybit/bybit-orderbook-client.js";
import { GateOrderBookClient } from "../adapters/gate/gate-orderbook-client.js";
import { OkxOrderBookClient } from "../adapters/okx/okx-orderbook-client.js";
import { OpportunityRecorder } from "../arbitrage/opportunity-recorder.js";
import { fetchSpotFixture } from "../ops/spot-rest-fixture.js";
import { EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { PaperExecutionCoordinator } from "../runtime/paper-execution-coordinator.js";
import { buildApiApp } from "./app.js";
import { acquireLocalSession } from "./local-session-lock.js";
import { createApiRuntime } from "./server-runtime.js";

let directory: string;

beforeEach(() => { directory = mkdtempSync(join(tmpdir(), "arbix-local-operation-")); });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rmSync(directory, { recursive: true, force: true });
});

it("serves the local dashboard and keeps market work idle until explicit Start", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-20T12:00:00Z"));
  mkdirSync(join(directory, "assets"));
  writeFileSync(join(directory, "index.html"), '<div id="root"></div>');
  writeFileSync(join(directory, "assets", "index-fixture.js"), "export {};");
  const fetcher = vi.fn(fetchSpotFixture);
  vi.stubGlobal("fetch", fetcher);
  const database = new EngineDatabase({ path: join(directory, "session-paper.sqlite") });
  const runtime = new MarketEngineRuntime({ symbols: [], opportunityRecorder: new OpportunityRecorder(database) });
  const getMarkets = vi.spyOn(runtime, "getMarkets");
  const app = buildApiApp(runtime, directory);
  try {
    expect((await app.inject("/")).body).toContain('id="root"');
    expect((await app.inject("/order-books")).headers["content-type"]).toMatch(/^text\/html/);
    expect((await app.inject("/paper-execution")).body).toContain('id="root"');
    expect((await app.inject("/assets/index-fixture.js")).body).toBe("export {};");
    expect((await app.inject("/assets/..%2Findex.html")).statusCode).toBe(404);
    expect((await app.inject("/api/unknown")).statusCode).toBe(404);
    expect((await app.inject("/api/status")).json()).toMatchObject({ masterState: "STOPPED", canStart: true,
      mode: "paper-only", orderBooks: { registered: 0 } });
    expect((await app.inject("/api/arbitrage")).json()).toMatchObject({ evaluatedDirections: 0, opportunities: [] });
    expect((await app.inject("/api/arbitrage?summary=1")).json().opportunitySummary)
      .toMatchObject({ recording: false, hours: [], sessions: [] });
    expect(fetcher).not.toHaveBeenCalled();
    expect(getMarkets).not.toHaveBeenCalled();

    const idleMonitor = (await app.inject("/api/status?view=paper-execution")).json();
    expect(idleMonitor).toMatchObject({ masterState: "STOPPED", paperMonitor: {
      executions: [], automation: null, lastReport: null, system: { storage: "unavailable" },
    } });
    expect(idleMonitor).not.toHaveProperty("paperExecutions");

    expect((await app.inject({ method: "POST", url: "/api/control/start" })).json().masterState).toBe("RUNNING");
    expect(fetcher).toHaveBeenCalledTimes(3);
    await app.inject("/api/status?view=paper-execution");
    expect(getMarkets).not.toHaveBeenCalled();
    await app.inject("/api/arbitrage");
    expect((await app.inject("/api/arbitrage?summary=1")).json().opportunitySummary)
      .toMatchObject({ recording: true, hours: [{ scans: 2 }], sessions: [{ scans: 2, freshScans: 0, settledPaper: null }] });
    expect(getMarkets).toHaveBeenCalledTimes(2);
    expect((await app.inject({ method: "POST", url: "/api/control/stop" })).json().masterState).toBe("STOPPED");
    expect((await app.inject("/api/arbitrage?summary=1")).json().opportunitySummary)
      .toMatchObject({ recording: false, hours: [{ scans: 2 }], sessions: [{ scans: 2, stopConfirmed: true,
        settledPaper: { cycles: 0, netProfit: "0" } }] });
    expect(getMarkets).toHaveBeenCalledTimes(2);
    expect(database.connection.prepare("SELECT COUNT(*) FROM scanner_hourly_statistics").pluck().get()).toBe(1);
  } finally {
    await runtime.stopForProcessExit();
    await app.close();
    database.close();
  }
});

it("read-only preview rejects direct Start without discovery, adapters or paper automation", async () => {
  const fetcher = vi.fn(fetchSpotFixture);
  vi.stubGlobal("fetch", fetcher);
  const adapterStarts = [BinanceOrderBookClient, BybitOrderBookClient, OkxOrderBookClient, GateOrderBookClient]
    .map(({ prototype }) => vi.spyOn(prototype, "start").mockImplementation(() => {}));
  const coordinatorStart = vi.spyOn(PaperExecutionCoordinator.prototype, "start").mockImplementation(() => {});
  const { runtime, engineDatabase } = createApiRuntime({
    ARBIX_DATABASE_PATH: join(directory, "preview.sqlite"),
    ARBIX_READ_ONLY_PREVIEW: "1",
    ARBIX_ENABLE_PAPER_AUTOMATION: "1",
    ARBIX_ENABLE_GATE_PUBLIC_SPOT: "1",
  });
  const app = buildApiApp(runtime, directory);
  try {
    const stopped = { readOnlyPreview: true, masterState: "STOPPED", canStart: false,
      adapters: { configured: 0 }, paperAutomation: { state: "disabled", submissions: 0 } };
    expect((await app.inject("/api/status")).json()).toMatchObject(stopped);
    expect((await app.inject("/api/status?view=paper-execution")).json()).toMatchObject({
      ...stopped, paperMonitor: { automation: null, marketEconomics: null, executions: [] },
    });
    const sendControl = (action: string) => app.inject({ method: "POST", url: `/api/control/${action}` });
    const rejected = await sendControl("start");
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json()).toMatchObject({ error: "Start is disabled in read-only preview mode.", status: stopped });
    expect((await sendControl("stop")).json()).toMatchObject(stopped);

    const emergency = await sendControl("emergency-stop");
    expect(emergency.statusCode).toBe(200);
    expect(emergency.json()).toMatchObject({ canStart: false, emergencyStop: { trigger: "operator", persisted: true } });
    expect((await sendControl("reset-emergency-stop")).json()).toMatchObject(stopped);
    expect((await sendControl("start")).statusCode).toBe(409);
    expect((await app.inject("/api/arbitrage")).json()).toMatchObject({ evaluatedDirections: 0, opportunities: [] });
    expect(runtime.getStatus()).toMatchObject(stopped);

    expect(fetcher).not.toHaveBeenCalled();
    for (const start of adapterStarts) expect(start).not.toHaveBeenCalled();
    expect(coordinatorStart).not.toHaveBeenCalled();
  } finally {
    await runtime.stopForProcessExit();
    await app.close();
    engineDatabase?.close();
  }
});

it("rejects another checkout session while its owner holds the OS lock and allows a fresh session after close", () => {
  const path = join(directory, "session.sqlite");
  const owner = acquireLocalSession(path);
  try {
    expect(() => acquireLocalSession(path)).toThrow(/already running in this checkout/);
  } finally {
    owner.close();
  }
  expect(existsSync(path)).toBe(true);
  acquireLocalSession(path).close();
});

it("leaves a writer lock owned by another API intact and blocks an interrupted ledger until explicit reset", async () => {
  const path = join(directory, "paper.sqlite");
  const database = new EngineDatabase({ path });
  try {
    new ExecutionPersistenceRepository(database).savePaperControlState({ kind: "armed", updatedAt: Date.now() });
    const blocked = createApiRuntime({ ARBIX_DATABASE_PATH: path });
    expect(blocked.engineDatabase).toBeUndefined();
    expect(blocked.runtime.getStatus()).toMatchObject({
      masterState: "ERROR", canStart: false, startupError: expect.stringContaining("writer lock"),
    });
    await expect(blocked.runtime.start()).rejects.toThrow(/writer lock/);
    expect(existsSync(`${path}.writer.lock`)).toBe(true);
  } finally {
    database.close();
  }

  const reopened = createApiRuntime({ ARBIX_DATABASE_PATH: path });
  writeFileSync(join(directory, "index.html"), '<div id="root"></div>');
  const app = buildApiApp(reopened.runtime, directory);
  try {
    expect((await app.inject("/api/status")).json()).toMatchObject({
      masterState: "ERROR", canStart: false, emergencyStop: { trigger: "interrupted", persisted: true },
    });
    expect((await app.inject({ method: "POST", url: "/api/control/start" })).statusCode).toBe(409);
    const reset = await app.inject({ method: "POST", url: "/api/control/reset-emergency-stop" });
    expect(reset.json()).toMatchObject({ masterState: "STOPPED", canStart: true, adapters: { configured: 0 } });
    expect((await app.inject("/api/arbitrage?summary=1")).json().opportunitySummary)
      .toMatchObject({ recording: false, hours: [] });
  } finally {
    await reopened.runtime.stopForProcessExit();
    await app.close();
    reopened.engineDatabase?.close();
  }
});
