import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import { createMarket, createOpportunity } from "../portfolio/paper-execution-fixture.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { createPaperValidation } from "./paper-validation.js";
import { fetchSpotFixture } from "./spot-rest-fixture.js";

it("waits for delayed quotes, measures settled slippage and carries local inventory forward", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-btc-paper-validation-"));
  const path = join(directory, "paper.sqlite");
  const database = new EngineDatabase({ path });
  let now = Date.UTC(2026, 11, 19, 12);
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  const fetcher = vi.fn(fetchSpotFixture);
  vi.stubGlobal("fetch", fetcher);
  const runtime = new MarketEngineRuntime({
    symbols: [], coreMarketVenues: ["binance", "bybit"],
    initialBalances: { binance: { USDT: "11" }, bybit: { BTC: "0.1" } },
    capital: { maximumSafetyCapitalLimit: "50", exchangeAllocations: { binance: "25", bybit: "25" } },
    executionPersistence: new ExecutionPersistenceRepository(database),
  });
  try {
    await runtime.start();
    expect(fetcher.mock.calls.map(([url]) => new URL(String(url)).hostname)).toEqual(["api.binance.com", "api.bybit.com"]);
    const market = createMarket();
    const validation = createPaperValidation(runtime, market, ["binance", "bybit"], 250);
    validation.observe(now, [createOpportunity(market, "0.1", "103")]);
    now += 125;
    validation.observe(now, []);
    expect(runtime.getTrades()).toHaveLength(0);

    now += 125;
    validation.observe(now, [createOpportunity(market, "0.1", "103")]);
    now += 249;
    validation.observe(now, [createOpportunity(market, "0.1")]);
    expect(runtime.getTrades()).toHaveLength(0);
    now++;
    validation.observe(now, [createOpportunity(market, "0.1")]);
    now += 250;
    validation.observe(now, [createOpportunity(market, "0.1")]);
    expect(runtime.wallet.getBalance("bybit", "BTC")).toBe("0");
    expect((await runtime.stop()).state).toBe("STOPPED");
    database.close();

    const reopened = new EngineDatabase({ path });
    try {
      const reader = new ExecutionPersistenceRepository(reopened);
      const result = validation.report(reader.initializeSession());
      expect(result).toMatchObject({
        netProfitUsdt: "0.2799", feesUsdt: "0.0201", delayedSlippageUsdt: "0.1", fillDepthImpactUsdt: "0",
        durableCycles: 1, activeHolds: 0, walletMovements: 6,
        directions: { "binance->bybit": { episodes: 2, fundedEpisodes: 2, lostBeforeAttempt: 1,
          quoteBlockedSamples: 1, attempts: 1, settled: 1 } },
      });
      expect(reader.loadPaperControlState()?.kind).toBe("stopped");
    } finally {
      reopened.close();
    }
  } finally {
    try {
      await runtime.stop();
    } finally {
      database.close();
      clock.mockRestore();
      vi.unstubAllGlobals();
      rmSync(directory, { recursive: true, force: true });
    }
  }
});
