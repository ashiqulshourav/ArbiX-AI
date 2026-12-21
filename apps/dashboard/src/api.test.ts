import { describe, expect, it, vi } from "vitest";
import {
  decodeArbitrage,
  decodeHealthResponse,
  decodeMarkets,
  getApiJson,
  loadOverview,
  postEngineControl,
} from "./api";
import { scannerOpportunityFixture, scannerPayloadFixture } from "./test/arbitrage-fixtures";
import { buildApiApp } from "../../market-engine/src/api/app.js";
import { orderBookManager } from "../../market-engine/src/orderbook/multi-coin-orderbook-manager.js";
import { OrderBook } from "../../market-engine/src/orderbook/order-book.js";
import { fetchSpotFixture } from "../../market-engine/src/ops/spot-rest-fixture.js";
import { MarketEngineRuntime } from "../../market-engine/src/runtime/market-engine-runtime.js";

function marketMetadata(exchange: string, rules: Record<string, unknown> = {}) {
  const exchangeSymbols: Record<string, string> = {
    binance: "BTCUSDT",
    bybit: "BTCUSDT",
    okx: "BTC-USDT",
  };
  return {
    exchange,
    symbol: "BTC/USDT",
    exchangeSymbol: exchangeSymbols[exchange] ?? "BTCUSDT",
    baseAsset: "BTC",
    quoteAsset: "USDT",
    ...rules,
  };
}

function marketsResponse(
  exchanges: Record<string, unknown> = {
    binance: marketMetadata("binance", { priceTickSize: "0.01" }),
    bybit: marketMetadata("bybit", { quantityStepSize: "0.0001" }),
  },
) {
  return {
    total: 1,
    markets: [{
      symbol: "BTC/USDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
      exchanges,
    }],
  };
}

const freshMetadata = { state: "fresh", lastSuccessfulAt: "2026-12-20T20:17:13.000Z", unavailableSelectedMarkets: 0 };

function lifecycleMetadataResponse(venues: Record<string, unknown>, configuredVenues?: string[], symbol = "ETH/USDT") {
  return Response.json({
    status: "running", masterState: "RUNNING", mode: "paper-only", executionReady: false,
    markets: {
      discovered: 2, mapped: 1, selected: 1, symbols: [symbol],
      exchangeCounts: { binance: 1, bybit: 1, okx: 0 }, failedExchanges: [],
      metadata: { configuredVenues, venues },
    },
  });
}

describe("dashboard API client", () => {
  it("polls only statuses and the active page's data when a route is supplied", async () => {
    const fetcher = vi.fn(async (_path: string) => new Response("Unavailable", { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    try {
      const books = await loadOverview(undefined, "/order-books");
      expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/status", "/api/markets", "/api/orderbooks"]);
      expect(books.arbitrage).toEqual({ data: null, error: null });
      fetcher.mockClear();
      await loadOverview(undefined, "/scanner");
      expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/status", "/api/markets", "/api/orderbooks", "/api/arbitrage?summary=1"]);
      fetcher.mockClear();
      await loadOverview();
      expect(fetcher).toHaveBeenCalledTimes(8);
      expect(fetcher).toHaveBeenCalledWith("/api/arbitrage", expect.anything());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("decodes the actual engine API across running, degraded, latched and recovered states", async () => {
    const runtime = new MarketEngineRuntime({ symbols: [] });
    const app = buildApiApp(runtime);
    const book = new OrderBook();
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (!input.startsWith("/api/")) return fetchSpotFixture(input);
      const response = await app.inject({ method: init?.method === "POST" ? "POST" : "GET", url: input.slice(4) });
      return new Response(response.body, { status: response.statusCode });
    });
    try {
      expect((await loadOverview()).status.data?.masterState).toBe("STOPPED");
      expect(await postEngineControl("start")).toMatchObject({ masterState: "RUNNING", executionReady: false });
      orderBookManager.register("binance", "BTC/USDT", book);
      const degraded = await loadOverview();
      expect(degraded.status.data?.masterState).toBe("RUNNING");
      expect(degraded.status.data?.markets?.metadata?.venues.binance).toMatchObject({
        state: "fresh", lastSuccessfulAt: expect.any(String), unavailableSelectedMarkets: 0,
      });
      expect(degraded.orderbooks.data?.orderBooks).toMatchObject([{ valid: false, ageMs: null }]);

      book.loadSnapshot({ updateId: 1, bids: [{ price: "98", quantity: "1" }], asks: [{ price: "99", quantity: "1" }] });
      orderBookManager.setConnectionState("binance", "BTC/USDT", "connected");
      expect((await loadOverview()).orderbooks.data?.orderBooks).toMatchObject([{ valid: true }]);
      orderBookManager.remove("binance", "BTC/USDT");
      const stopped = await postEngineControl("emergency-stop");
      expect(stopped).toMatchObject({
        masterState: "ERROR", canStart: false, canResetEmergencyStop: true,
        emergencyStop: { trigger: "operator", persisted: false },
      });
      expect((await loadOverview()).status.data).toEqual(stopped);
      await expect(postEngineControl("start")).rejects.toMatchObject({ status: stopped });
      const reset = await postEngineControl("reset-emergency-stop");
      expect(reset).toMatchObject({ masterState: "STOPPED", canStart: true, emergencyStop: null });
      const recovered = await loadOverview();
      expect(recovered.status.data).toEqual(reset);
      expect(recovered.orderbooks.data?.orderBooks).toEqual([]);
      expect(recovered.portfolio.data?.trades).toEqual([]);
    } finally {
      orderBookManager.clear();
      await runtime.stop();
      await app.close();
      vi.unstubAllGlobals();
    }
  }, 15_000);

  it("preserves market metadata rejections as separate scanner diagnostics", () => {
    const diagnostics = { ...scannerPayloadFixture.diagnostics, staleMarketMetadata: 4, unavailableMarketMetadata: 2 };
    expect(decodeArbitrage({ ...scannerPayloadFixture, diagnostics }).diagnostics).toMatchObject({
      staleMarketMetadata: 4, unavailableMarketMetadata: 2,
    });
    expect(decodeArbitrage(scannerPayloadFixture).diagnostics).toMatchObject({
      staleMarketMetadata: undefined, unavailableMarketMetadata: undefined,
    });
  });

  it("decodes the complete arbitrage result without converting financial strings", () => {
    const result = decodeArbitrage(scannerPayloadFixture);
    const opportunity = result.opportunities[0];

    expect(opportunity.result).toMatchObject({
      buyAveragePrice: "100",
      sellAveragePrice: "102",
      buyCost: "0.1",
      sellRevenue: "0.102",
      buyFee: "0.0001",
      sellFee: "0.0001",
      buyFeeAmount: "0.0001",
      buyFeeAsset: "USDT",
      sellFeeAmount: "0.0001",
      sellFeeAsset: "USDT",
      totalFees: "0.0002",
      grossProfit: "0.002",
      netProfit: "0.0018",
      netRoi: "1.8",
      profitable: true,
      fullyFilled: true,
    });
    expect(opportunity.orderBooks.buy.asks).toEqual([
      { price: "100", quantity: "0.001" },
    ]);
    expect(result.diagnostics.tradingRulesRejected).toBe(1);
    expect(result.ruleFailures[0].buyFailures[0].message).toContain("at least 5 USDT");
  });

  it("preserves absent optional rule failure thresholds", () => {
    const ruleFailure = { ...scannerPayloadFixture.ruleFailures[0] };
    delete ruleFailure.buyMinNotional;
    const decoded = decodeArbitrage({
      ...scannerPayloadFixture,
      ruleFailures: [ruleFailure],
    });

    expect(decoded.ruleFailures[0]).not.toHaveProperty("buyMinNotional");
    expect(decoded.ruleFailures[0]).not.toHaveProperty("sellMinNotional");
  });

  it("rejects malformed opportunities, exchange IDs, numeric values and ages", () => {
    expect(() =>
      decodeArbitrage({
        ...scannerPayloadFixture,
        opportunities: [{ ...scannerOpportunityFixture, buyExchange: "gateio" }],
      }),
    ).toThrow("exchange identifier");

    expect(() =>
      decodeArbitrage({
        ...scannerPayloadFixture,
        opportunities: [{
          ...scannerOpportunityFixture,
          result: { ...scannerOpportunityFixture.result, netProfit: "NaN" },
        }],
      }),
    ).toThrow("opportunity P&L");

    expect(() =>
      decodeArbitrage({
        ...scannerPayloadFixture,
        opportunities: [{
          ...scannerOpportunityFixture,
          result: { ...scannerOpportunityFixture.result, buyCost: 0.1 },
        }],
      }),
    ).toThrow("buy cost");

    expect(() =>
      decodeArbitrage({
        ...scannerPayloadFixture,
        opportunities: [{ ...scannerOpportunityFixture, detectedAt: Infinity }],
      }),
    ).toThrow("opportunity timestamp");

    expect(() =>
      decodeArbitrage({
        ...scannerPayloadFixture,
        opportunities: [{ ...scannerOpportunityFixture, buyBookAgeMs: -1 }],
      }),
    ).toThrow("buy order-book age");

    expect(() =>
      decodeArbitrage({
        ...scannerPayloadFixture,
        ruleFailures: [{
          ...scannerPayloadFixture.ruleFailures[0],
          buyFailures: [{
            rule: "minNotional",
            status: "passed",
            message: "Invalid failure entry.",
          }],
        }],
      }),
    ).toThrow("buy rule checks status");
  });

  it("decodes selected markets and nested exchange-specific rules", () => {
    const result = decodeMarkets(marketsResponse({
      binance: marketMetadata("binance", {
        priceTickSize: "0.01",
        minNotional: "5",
      }),
      bybit: marketMetadata("bybit", { quantityStepSize: "0.0001" }),
      okx: marketMetadata("okx"),
    }));

    expect(result.total).toBe(1);
    expect(result.markets[0].exchanges.binance?.priceTickSize).toBe("0.01");
    expect(result.markets[0].exchanges.binance?.minNotional).toBe("5");
    expect(result.markets[0].exchanges.okx?.exchangeSymbol).toBe("BTC-USDT");
  });

  it("accepts missing optional rule metadata without inventing values", () => {
    const result = decodeMarkets(marketsResponse());

    expect(result.markets[0].exchanges.binance?.priceTickSize).toBe("0.01");
    expect(result.markets[0].exchanges.binance?.minNotional).toBeUndefined();
    expect(result.markets[0].exchanges.bybit?.minPrice).toBeUndefined();
  });

  it("decodes Gate.io public market rules and diagnostic opportunities", () => {
    const selected = decodeMarkets(marketsResponse({
      binance: marketMetadata("binance"),
      gate: marketMetadata("gate", { exchangeSymbol: "BTC_USDT", minNotional: "3" }),
    }));
    expect(selected.markets[0].exchanges.gate).toMatchObject({ exchangeSymbol: "BTC_USDT", minNotional: "3" });
    const opportunity = {
      ...scannerOpportunityFixture,
      sellExchange: "gate",
      orderBooks: {
        ...scannerOpportunityFixture.orderBooks,
        sell: { ...scannerOpportunityFixture.orderBooks.sell, exchange: "gate" },
      },
    };
    expect(decodeArbitrage({ ...scannerPayloadFixture, opportunities: [opportunity] }).opportunities[0]).toMatchObject({
      sellExchange: "gate", executionReady: false, orderBooks: { sell: { exchange: "gate" } },
    });
  });

  it("rejects malformed or inconsistent nested exchange metadata", () => {
    expect(() =>
      decodeMarkets(marketsResponse({
        binance: marketMetadata("binance", { priceTickSize: 0.01 }),
        bybit: marketMetadata("bybit"),
      })),
    ).toThrow("Invalid priceTickSize");

    expect(() =>
      decodeMarkets(marketsResponse({
        binance: marketMetadata("binance", { minNotional: "NaN" }),
        bybit: marketMetadata("bybit"),
      })),
    ).toThrow("Invalid minNotional");

    expect(() =>
      decodeMarkets(marketsResponse({
        binance: {
          ...marketMetadata("binance"),
          exchangeSymbol: "",
        },
        bybit: marketMetadata("bybit"),
      })),
    ).toThrow("exchange symbol");

    expect(() =>
      decodeMarkets(marketsResponse({
        binance: marketMetadata("binance"),
        bybit: marketMetadata("bybit", { baseAsset: "ETH" }),
      })),
    ).toThrow("Inconsistent bybit market metadata");
  });

  it("rejects invalid exchange IDs and markets not selected on two exchanges", () => {
    expect(() =>
      decodeMarkets(marketsResponse({
        binance: marketMetadata("binance"),
        gateio: marketMetadata("gateio"),
      })),
    ).toThrow("exchange identifier");

    expect(() =>
      decodeMarkets(marketsResponse({
        binance: marketMetadata("binance"),
      })),
    ).toThrow("at least two exchanges");
  });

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

  it("posts lifecycle commands and decodes the paper-only engine status", async () => {
    let request: RequestInit | undefined;
    let requestedUrl = "";
    const fetcher: typeof fetch = async (input, init) => {
      requestedUrl = String(input);
      request = init;
      return new Response(JSON.stringify({
        status: "running",
        masterState: "RUNNING",
        mode: "paper-only",
        executionReady: false,
        activeExecutionCount: 0,
        unresolvedExecutionCount: 0,
      }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const result = await postEngineControl("start", fetcher);

    expect(requestedUrl).toBe("/api/control/start");
    expect(request?.method).toBe("POST");
    expect(result.masterState).toBe("RUNNING");
    expect(result.executionReady).toBe(false);
  });

  it.each(["BTC/USDT", "ETH/USDT"])("decodes a PAPER-03 metadata scope on the %s Start response", async (symbol) => {
    const fetcher: typeof fetch = async () => lifecycleMetadataResponse(
      { binance: freshMetadata, bybit: freshMetadata }, ["binance", "bybit"], symbol,
    );
    const status = await postEngineControl("start", fetcher);
    expect(status).toMatchObject({ masterState: "RUNNING", markets: { symbols: [symbol] } });
    expect(status.markets?.metadata?.venues).toEqual({ binance: freshMetadata, bybit: freshMetadata });
  });

  it("rejects missing or malformed metadata within the PAPER-03 venue scope", async () => {
    const scope = ["binance", "bybit"];
    await expect(postEngineControl("start", async () => lifecycleMetadataResponse({ bybit: freshMetadata }, scope)))
      .rejects.toThrow("Unexpected binance market metadata status response shape.");
    await expect(postEngineControl("start", async () => lifecycleMetadataResponse({ binance: freshMetadata,
      bybit: { ...freshMetadata, state: "invalid" } }, scope))).rejects.toThrow("Invalid bybit market metadata state.");
  });

  it("rejects inconsistent configured market metadata venue scopes", async () => {
    await expect(postEngineControl("start", async () => lifecycleMetadataResponse({ binance: freshMetadata }, ["binance", "binance"])))
      .rejects.toThrow("Invalid configured market metadata venue scope.");
    await expect(postEngineControl("start", async () => lifecycleMetadataResponse({ binance: freshMetadata,
      bybit: freshMetadata, okx: null }, ["binance", "bybit"]))).rejects.toThrow("Invalid configured market metadata venue scope.");
  });

  it("retains strict OKX metadata validation in the ordinary and legacy scopes", async () => {
    const binanceAndBybit = { binance: freshMetadata, bybit: freshMetadata };
    const scope = ["binance", "bybit", "okx"];
    const okx = { state: "unavailable", lastSuccessfulAt: null, unavailableSelectedMarkets: 1 };
    await expect(postEngineControl("start", async () => lifecycleMetadataResponse({ ...binanceAndBybit, okx }, scope)))
      .resolves.toMatchObject({ markets: { metadata: { venues: { okx } } } });
    await expect(postEngineControl("start", async () => lifecycleMetadataResponse({ ...binanceAndBybit, okx: null }, scope)))
      .rejects.toThrow("Unexpected okx market metadata status response shape.");
    await expect(postEngineControl("start", async () => lifecycleMetadataResponse(binanceAndBybit)))
      .rejects.toThrow("Unexpected okx market metadata status response shape.");
  });

  it("preserves shutdown failure details and HTTP status from lifecycle errors", async () => {
    const fetcher: typeof fetch = async () => new Response(JSON.stringify({
      error: "Runtime shutdown failed.",
      failureReason: "BinanceOrderBookClient: stop timed out.",
      status: {
        status: "error",
        masterState: "ERROR",
        mode: "paper-only",
        executionReady: false,
        activeExecutionCount: 1,
        unresolvedExecutionCount: 1,
        shutdownReason: "Runtime shutdown failed.",
      },
    }), {
      status: 503,
      headers: { "content-type": "application/json" },
    });

    await expect(postEngineControl("stop", fetcher)).rejects.toThrow(
      "POST /control/stop: Runtime shutdown failed.; BinanceOrderBookClient: stop timed out. (HTTP 503).",
    );
  });

  it("decodes the emergency latch and sends both emergency commands explicitly", async () => {
    const emergencyStop = { trigger: "drain-timeout", activatedAt: 10, persisted: true } as const;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const reset = String(input).endsWith("/reset-emergency-stop");
      return new Response(JSON.stringify({
        status: reset ? "stopped" : "error",
        masterState: reset ? "STOPPED" : "ERROR",
        mode: "paper-only", executionReady: false,
        emergencyStop: reset ? null : emergencyStop,
        canStart: reset, canResetEmergencyStop: !reset,
      }));
    });
    await expect(postEngineControl("emergency-stop", fetcher)).resolves.toMatchObject({
      emergencyStop, canStart: false, canResetEmergencyStop: true,
    });
    await expect(postEngineControl("reset-emergency-stop", fetcher)).resolves.toMatchObject({
      emergencyStop: null, canStart: true, masterState: "STOPPED",
    });
    expect(fetcher.mock.calls.map(([path, request]) => [path, request?.method])).toEqual([
      ["/api/control/emergency-stop", "POST"], ["/api/control/reset-emergency-stop", "POST"],
    ]);
  });
});
