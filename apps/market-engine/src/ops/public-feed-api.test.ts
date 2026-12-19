import { expect, it, vi } from "vitest";
import { buildApiApp } from "../api/app.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { createPublicFeedApiClient } from "./public-feed-api.js";

it("polls the same serialized API through loopback and checks lifecycle HTTP status", async () => {
  const runtime = new MarketEngineRuntime({ symbols: [] });
  vi.spyOn(runtime, "start").mockRejectedValue(new Error("Reset the paper emergency stop before starting."));
  const app = buildApiApp(runtime);
  const injected = createPublicFeedApiClient(app);
  const loopback = createPublicFeedApiClient(app);
  try {
    loopback.useLoopback(await app.listen({ host: "127.0.0.1", port: 0 }));
    const paths = ["/status", "/orderbooks", "/portfolio", "/risk", "/capital", "/markets"];
    const expected = await Promise.all(paths.map((path) => injected.json(path)));
    await expect(Promise.all(paths.map((path) => loopback.json(path)))).resolves.toEqual(expected);
    await expect(loopback.json("/health")).resolves.toMatchObject({ mode: "paper-only", executionReady: false });
    await expect(loopback.json("/arbitrage")).rejects.toThrow("/arbitrage HTTP 503");
    await expect(loopback.json("/arbitrage", 503)).resolves.toEqual(await injected.json("/arbitrage", 503));
    await expect(loopback.json("/control/start", 409, "POST")).resolves.toMatchObject({
      error: "Reset the paper emergency stop before starting.",
      status: { executionReady: false },
    });
  } finally {
    loopback.close();
    injected.close();
    await app.close();
  }
});
