import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApiApp } from "./app.js";

describe("Market Engine API", () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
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
});
