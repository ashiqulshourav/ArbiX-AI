import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { buildApiApp } from "./app.js";

describe("Market Engine API", () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.restoreAllMocks();
  });

  it("returns API health status", async () => {
    app = buildApiApp();

    const response = await app.inject({
      method: "GET",
      url: "/health",
    });

    expect(response.statusCode).toBe(200);

    const body = response.json();

    expect(body.status).toBe("ok");
    expect(body.service).toBe("arbix-market-engine");
    expect(body.mode).toBe("paper-only");
    expect(body.executionReady).toBe(false);
    expect(typeof body.timestamp).toBe("string");
    expect(typeof body.uptimeSeconds).toBe("number");
  });

  it("does not expose live execution as ready", async () => {
    app = buildApiApp();

    const response = await app.inject("/health");
    const body = response.json();

    expect(body.executionReady).toBe(false);
  });

  it("exposes active and unresolved execution details in status", async () => {
    const runtime = new MarketEngineRuntime({ symbols: [] });
    runtime.executionTracker.setStarting();
    runtime.executionTracker.setRunning();
    const activeId = runtime.executionTracker.beginCycle(
      "BTC/USDT",
      "binance",
      "bybit",
      "0.1",
    );
    const unresolvedId = runtime.executionTracker.beginCycle(
      "ETH/USDT",
      "okx",
      "bybit",
      "2",
    );
    if (!activeId || !unresolvedId) throw new Error("Expected test cycles to start.");
    runtime.executionTracker.reconcile(
      unresolvedId,
      { status: "unknown", filledAmount: "0.5", residualExposure: "1.5" },
      { status: "pending", filledAmount: "0", residualExposure: "0" },
    );
    app = buildApiApp(runtime);

    const response = await app.inject("/status");
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body).toMatchObject({
      activeExecutionCount: 1,
      unresolvedExecutionCount: 1,
      mode: "paper-only",
      executionReady: false,
      activeExecutions: [{
        id: activeId,
        symbol: "BTC/USDT",
        buyLeg: { exchange: "binance", status: "pending" },
        sellLeg: { exchange: "bybit", status: "pending" },
        expectedQuantity: "0.1",
        status: "active",
      }],
      unresolvedExecutions: [{
        id: unresolvedId,
        symbol: "ETH/USDT",
        buyLeg: { exchange: "okx", status: "unknown", filledAmount: "0.5", residualExposure: "1.5" },
        expectedQuantity: "2",
        status: "unresolved",
      }],
    });
  });

  it("returns 404 for unknown routes", async () => {
    app = buildApiApp();

    const response = await app.inject("/unknown");

    expect(response.statusCode).toBe(404);
  });

  it("exposes the paper-only master control and capital route", async () => {
    app = buildApiApp();

    const capital = await app.inject({
      method: "POST",
      url: "/capital",
      payload: {
        globalMaxCapitalAllocation: "50",
        exchangeAllocations: { binance: "20", bybit: "20" },
      },
    });
    expect(capital.statusCode).toBe(503);

    const stop = await app.inject({
      method: "POST",
      url: "/control/stop",
    });
    expect(stop.statusCode).toBe(200);
    expect(stop.json().executionReady).toBe(false);
  });

  it("keeps a lower startup ceiling protected while allowing safe active limit updates", async () => {
    const runtime = new MarketEngineRuntime({
      symbols: [],
      capital: { maximumSafetyCapitalLimit: "40" },
    });
    app = buildApiApp(runtime);

    const update = await app.inject({
      method: "POST",
      url: "/capital",
      payload: {
        globalMaxCapitalAllocation: "40",
        exchangeAllocations: { binance: "20", bybit: "20" },
      },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json().capital).toMatchObject({
      activeGlobalCapitalLimit: "40",
      globalMaxCapitalAllocation: "40",
      executionReady: false,
    });
    expect(update.json().capital).not.toHaveProperty("maximumSafetyCapitalLimit");

    const beforeRejectedUpdates = runtime.getCapitalStatus();
    for (const limit of ["40.0001", "50.0001", "100", "1e100000"]) {
      const overSafetyLimit = await app.inject({
        method: "POST",
        url: "/capital",
        payload: { globalMaxCapitalAllocation: limit, exchangeAllocations: { okx: "5" } },
      });
      expect(overSafetyLimit.statusCode).toBe(400);
      expect(runtime.getCapitalStatus()).toEqual(beforeRejectedUpdates);
    }

    const protectedUpdate = await app.inject({
      method: "POST",
      url: "/capital",
      payload: { maximumSafetyCapitalLimit: "1000" },
    });
    expect(protectedUpdate.statusCode).toBe(400);
    expect(protectedUpdate.json().error).toContain("protected startup configuration");
    expect(runtime.getCapitalStatus()).toEqual(beforeRejectedUpdates);

    const combinedOverLimit = await app.inject({
      method: "POST",
      url: "/capital",
      payload: { exchangeAllocations: { okx: "0.0001" } },
    });
    expect(combinedOverLimit.statusCode).toBe(400);
    expect(combinedOverLimit.json().error).toContain("Combined exchange allocations exceed");
    expect(runtime.getCapitalStatus()).toEqual(beforeRejectedUpdates);

    const statusResponse = await app.inject("/capital");
    expect(statusResponse.statusCode).toBe(200);
    expect(statusResponse.json().capital).not.toHaveProperty("maximumSafetyCapitalLimit");
  });

  it("rejects malformed or unsafe capital update bodies without changing limits", async () => {
    const runtime = new MarketEngineRuntime({ symbols: [] });
    app = buildApiApp(runtime);
    const before = runtime.getCapitalStatus();
    const payloads: Array<string | Record<string, unknown> | unknown[]> = [
      "null",
      [],
      { globalMaxCapitalAllocation: "-1" },
      { globalMaxCapitalAllocation: "Infinity" },
      { exchangeAllocations: { unknown: "1" } },
      { globalMaxCapitalAllocation: "10", unexpected: true },
    ];

    for (const payload of payloads) {
      const response = await app.inject({
        method: "POST",
        url: "/capital",
        payload,
        ...(payload === "null" ? { headers: { "content-type": "application/json" } } : {}),
      });
      expect(response.statusCode).toBe(400);
      expect(runtime.getCapitalStatus()).toEqual(before);
    }
  });

  it("rejects capital reductions below active venue reservations", async () => {
    const runtime = new MarketEngineRuntime({
      symbols: [],
      initialBalances: {
        binance: { USDT: "1000" },
        bybit: { BTC: "1" },
        okx: {},
      },
      capital: {
        globalMaxCapitalAllocation: "50",
        exchangeAllocations: { binance: "40", bybit: "10" },
      },
    });
    const reservation = runtime.capitalManager.reserve({
      buyExchange: "binance",
      sellExchange: "bybit",
      amount: "5",
      quoteAsset: "USDT",
      quantityAsset: "BTC",
      quantity: "0.1",
    }, runtime.wallet);
    if (!reservation.allowed) throw new Error("Expected test capital reservation.");
    app = buildApiApp(runtime);
    const before = runtime.getCapitalStatus();

    const response = await app.inject({
      method: "POST",
      url: "/capital",
      payload: {
        globalMaxCapitalAllocation: "10",
        exchangeAllocations: { binance: "4", bybit: "6" },
      },
    });

    expect(response.statusCode).toBe(400);
    expect(runtime.getCapitalStatus()).toEqual(before);
  });

  it("returns a non-2xx response with final status when runtime shutdown is in ERROR", async () => {
    const runtime = new MarketEngineRuntime();
    runtime.executionTracker.setStarting();
    runtime.executionTracker.setRunning();
    runtime.executionTracker.setError("Adapter shutdown failed: test adapter refused to stop.");
    vi.spyOn(runtime, "stop").mockResolvedValue(runtime.executionTracker.getStatus());
    app = buildApiApp(runtime);

    const response = await app.inject({ method: "POST", url: "/control/stop" });
    const body = response.json();

    expect(response.statusCode).toBe(503);
    expect(body.failureReason).toBe("Adapter shutdown failed: test adapter refused to stop.");
    expect(body.status).toMatchObject({
      masterState: "ERROR",
      shutdownReason: "Adapter shutdown failed: test adapter refused to stop.",
      executionReady: false,
    });
  });

  it("reports lifecycle conflicts when startup is rejected", async () => {
    const runtime = new MarketEngineRuntime({ symbols: [] });
    vi.spyOn(runtime, "start").mockRejectedValue(new Error("Bot cannot restart while shutdown is pending."));
    app = buildApiApp(runtime);

    const response = await app.inject({ method: "POST", url: "/control/start" });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: "Bot cannot restart while shutdown is pending.",
      status: { masterState: "STOPPED", executionReady: false },
    });
  });

  it("preserves the successful stop response when shutdown reaches STOPPED", async () => {
    const runtime = new MarketEngineRuntime();
    app = buildApiApp(runtime);

    const response = await app.inject({ method: "POST", url: "/control/stop" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      masterState: "STOPPED",
      status: "stopped",
      executionReady: false,
    });
  });
});
