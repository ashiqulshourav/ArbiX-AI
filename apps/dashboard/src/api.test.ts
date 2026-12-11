import { describe, expect, it } from "vitest";
import { decodeHealthResponse, getApiJson } from "./api";

describe("dashboard API client", () => {
  it("uses the same-origin API proxy and accepts only paper-only health data", async () => {
    let requestedUrl = "";
    const fetcher: typeof fetch = async (input) => {
      requestedUrl = String(input);
      return new Response(JSON.stringify({
        status: "ok",
        service: "arbix-market-engine",
        timestamp: "2026-12-11T00:00:00.000Z",
        uptimeSeconds: 30,
        mode: "paper-only",
        executionReady: false,
      }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const health = await getApiJson("/health", decodeHealthResponse, undefined, fetcher);

    expect(requestedUrl).toBe("/api/health");
    expect(health.mode).toBe("paper-only");
    expect(health.executionReady).toBe(false);
  });

  it("rejects a response that claims execution is ready", async () => {
    const fetcher: typeof fetch = async () => new Response(JSON.stringify({
      status: "ok",
      service: "arbix-market-engine",
      timestamp: "2026-12-11T00:00:00.000Z",
      uptimeSeconds: 30,
      mode: "paper-only",
      executionReady: true,
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

    await expect(
      getApiJson("/health", decodeHealthResponse, undefined, fetcher),
    ).rejects.toThrow("did not confirm paper-only mode with execution disabled");
  });

  it("surfaces API errors instead of turning failed requests into data", async () => {
    const fetcher: typeof fetch = async () => new Response(
      JSON.stringify({ error: "Runtime is not initialized." }),
      {
        status: 503,
        headers: { "content-type": "application/json" },
      },
    );

    await expect(
      getApiJson("/arbitrage", (value) => value, undefined, fetcher),
    ).rejects.toThrow("/arbitrage: Runtime is not initialized.");
  });
});
