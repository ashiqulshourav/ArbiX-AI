import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchBinanceMarkets,
} from "./market-discovery.js";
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
});
