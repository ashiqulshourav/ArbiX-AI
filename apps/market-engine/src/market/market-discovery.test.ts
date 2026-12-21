import { afterEach, describe, expect, it, vi } from "vitest";
import {
  discoverMarkets,
  fetchBinanceMarkets,
  fetchBybitMarkets,
  fetchOkxMarkets,
} from "./market-discovery.js";
import { PAPER03_VENUES } from "../ops/paper03-profile.js";
import { fetchSpotFixture } from "../ops/spot-rest-fixture.js";
import { validateMarketOrderRules } from "./trading-rules.js";

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("exchange market metadata discovery", () => {
  it("requests the compact Binance catalogue and still validates returned trading and spot flags", async () => {
    const row = {
      symbol: "BTCUSDT", status: "TRADING", isSpotTradingAllowed: true,
      baseAsset: "BTC", quoteAsset: "USDT", permissionSets: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ symbols: [
      row,
      { ...row, symbol: "ETHUSDT", baseAsset: "ETH", status: "HALT" },
      { ...row, symbol: "SOLUSDT", baseAsset: "SOL", isSpotTradingAllowed: false },
    ] }));
    vi.stubGlobal("fetch", fetchMock);

    const markets = await fetchBinanceMarkets();

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.pathname).toBe("/api/v3/exchangeInfo");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      symbolStatus: "TRADING", showPermissionSets: "false",
    });
    expect(markets.map(({ exchangeSymbol }) => exchangeSymbol)).toEqual(["BTCUSDT"]);
  });

  it.each([true, "true"])("maps Binance market-order filters with applicability flag %s", async (applies) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
      symbols: [{
        symbol: "BTCUSDT",
        status: "TRADING",
        isSpotTradingAllowed: true,
        baseAsset: "BTC",
        quoteAsset: "USDT",
        filters: [
          { filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "999999", tickSize: "0.01" },
          { filterType: "LOT_SIZE", minQty: "0.01", maxQty: "20", stepSize: "0.01" },
          { filterType: "MARKET_LOT_SIZE", minQty: "0.001", maxQty: "10", stepSize: "0.001" },
          { filterType: "NOTIONAL", minNotional: "5", maxNotional: "100000", applyMinToMarket: applies, applyMaxToMarket: applies },
        ],
      }],
    })));

    await expect(fetchBinanceMarkets()).resolves.toMatchObject([{
      priceTickSize: "0.01",
      minPrice: "0.01",
      maxPrice: "999999",
      quantityStepSize: "0.01",
      marketQuantityStepSize: "0.001",
      minQuantity: "0.01",
      marketMinQuantity: "0.001",
      maxQuantity: "20",
      marketMaxQuantity: "10",
      minNotional: "5",
      maxNotional: "100000",
    }]);
  });

  it("keeps a disabled Binance notional cap out of market-order rules", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ symbols: [{
      symbol: "BTCUSDT", status: "TRADING", isSpotTradingAllowed: true, baseAsset: "BTC", quoteAsset: "USDT",
      filters: [{ filterType: "NOTIONAL", minNotional: "5", maxNotional: "100000", applyMinToMarket: true, applyMaxToMarket: false }],
    }] })));
    const [market] = await fetchBinanceMarkets();
    expect(market?.minNotional).toBe("5");
    expect(market?.maxNotional).toBeUndefined();
  });

  it("does not pass unsupported pagination parameters to Bybit spot discovery", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      retCode: 0,
      retMsg: "OK",
      result: {
        list: [{
          symbol: "BTCUSDT",
          status: "Trading",
          baseCoin: "BTC",
          quoteCoin: "USDT",
          priceFilter: { minPrice: "0.01", maxPrice: "999999", tickSize: "0.01" },
          lotSizeFilter: {
            qtyStep: "0.001",
            minOrderQty: "0.001",
            maxOrderQty: "10",
            minOrderAmt: "5",
            maxOrderAmt: "100000",
          },
        }],
      },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const markets = await fetchBybitMarkets();

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://api.bybit.com/v5/market/instruments-info?category=spot",
    );
    expect(markets[0]).toMatchObject({
      minQuantity: "0.001",
      maxQuantity: "10",
      minNotional: "5",
      maxNotional: "100000",
    });
  });

  it("uses Bybit's published base precision and market quantity cap for spot", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ retCode: 0, result: { list: [{
      symbol: "BTCUSDT", status: "Trading", baseCoin: "BTC", quoteCoin: "USDT", priceFilter: { tickSize: "0.1" },
      lotSizeFilter: { basePrecision: "0.000001", minOrderQty: "0.000001", maxOrderQty: "210", maxMarketOrderQty: "70", minOrderAmt: "5" },
    }] } })));
    const [market] = await fetchBybitMarkets();
    expect(validateMarketOrderRules(market!, "0.00021", "9.7", ["46379.9"]).complete).toBe(true);
    expect(validateMarketOrderRules(market!, "0.0002101", "9.7", ["46379.9"]).valid).toBe(false);
    expect(validateMarketOrderRules(market!, "71", "3300000", ["46379.9"]).valid).toBe(false);
  });

  it("keeps OKX minSz as base quantity and leaves absent quote notional incomplete", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
      code: "0",
      msg: "",
      data: [{
        instId: "BTC-USDT",
        baseCcy: "BTC",
        quoteCcy: "USDT",
        state: "live",
        tickSz: "0.01",
        lotSz: "0.001",
        minSz: "0.01",
      }],
    })));

    const [market] = await fetchOkxMarkets();

    expect(market).toMatchObject({ minQuantity: "0.01", quantityStepSize: "0.001" });
    expect(market).not.toHaveProperty("minNotional");
    const rules = validateMarketOrderRules(market!, "0.1", "10", ["99.99"]);
    expect(rules.valid).toBe(true);
    expect(rules.complete).toBe(false);
    expect(rules.checks).toContainEqual(expect.objectContaining({
      rule: "minNotional",
      status: "unavailable",
    }));
  });

  it("rejects malformed rule metadata as incomplete or invalid", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
      symbols: [{
        symbol: "BTCUSDT",
        status: "TRADING",
        isSpotTradingAllowed: true,
        baseAsset: "BTC",
        quoteAsset: "USDT",
        filters: [
          { filterType: "PRICE_FILTER", tickSize: "invalid" },
          { filterType: "LOT_SIZE", stepSize: "0", minQty: "-1" },
          { filterType: "MIN_NOTIONAL", minNotional: "NaN", applyToMarket: "true" },
        ],
      }],
    })));

    const [market] = await fetchBinanceMarkets();
    const result = validateMarketOrderRules(market!, "0.1", "10", ["99.99"]);

    expect(result.valid).toBe(false);
    expect(result.complete).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("reports failed exchanges rather than presenting them as refreshed metadata", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("bybit.com")) return new Response("", { status: 503 });
      if (url.includes("binance.com")) {
        return jsonResponse({
          symbols: [{
            symbol: "BTCUSDT",
            status: "TRADING",
            isSpotTradingAllowed: true,
            baseAsset: "BTC",
            quoteAsset: "USDT",
            filters: [],
          }],
        });
      }
      return jsonResponse({
        code: "0",
        msg: "",
        data: [{
          instId: "BTC-USDT",
          baseCcy: "BTC",
          quoteCcy: "USDT",
          state: "live",
        }],
      });
    }));

    const result = await discoverMarkets();

    expect(result.failedExchanges).toEqual(["bybit"]);
    expect(result.markets.map(({ exchange }) => exchange)).toEqual(["binance", "okx"]);
  });

  it("PAPER-03 discovery excludes a failing OKX catalogue transport", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (new URL(String(input)).hostname.endsWith("okx.com")) return new Response("", { status: 503 });
      const fixture = await (await fetchSpotFixture(input)).text();
      const btc = JSON.parse(fixture);
      const eth = JSON.parse(fixture.replaceAll("BTC", "ETH"));
      return Response.json(btc.symbols ? { symbols: [...btc.symbols, ...eth.symbols] }
        : { ...btc, result: { list: [...btc.result.list, ...eth.result.list] } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await discoverMarkets(undefined, { logSummary: false, venues: PAPER03_VENUES, symbol: "ETH/USDT" });

    expect(result.markets.map(({ exchange }) => exchange)).toEqual(["binance", "bybit"]);
    expect(result.markets.map(({ symbol }) => symbol)).toEqual(["ETH/USDT", "ETH/USDT"]);
    expect([...result.matchedMarkets.keys()]).toEqual(["ETH/USDT"]);
    expect(result.failedExchanges).toEqual([]);
    expect(fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname))
      .toEqual(["/api/v3/exchangeInfo", "/v5/market/instruments-info"]);
  });

  it("PAPER-03 Phase 2 distinguishes a successful empty scoped catalogue from a transport failure", async () => {
    vi.stubGlobal("fetch", vi.fn(fetchSpotFixture));
    const result = await discoverMarkets(undefined, { logSummary: false, venues: PAPER03_VENUES, symbol: "ETH/USDT" });
    expect(result.markets).toEqual([]);
    expect(result.failedExchanges).toEqual([]);
  });
});
