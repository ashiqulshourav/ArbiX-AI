import { expect, it, vi } from "vitest";
import { loadFuturesFees } from "../config/futures-fees.js";
import { loadSpotFeeConfig } from "../config/spot-fee-config.js";
import { createContinuousCatalogue } from "./continuous-catalogue.js";

const time = Date.UTC(2026, 11, 25, 12);
const symbol = "SOLUSDT", spotId = `binance:spot:${symbol}`, futuresId = `binance:usdm:${symbol}`;
const rule = { symbol, baseAsset: "SOL", quoteAsset: "USDT", status: "TRADING", isSpotTradingAllowed: true, orderTypes: ["MARKET"], filters: [
  { filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "100000", tickSize: "0.01" },
  ...["LOT_SIZE", "MARKET_LOT_SIZE"].map((filterType) => ({ filterType, minQty: "0.001", maxQty: "100", stepSize: "0.001" })),
] };

it("refreshes independent Binance product evidence before expiry, coalesces reads and refuses expired rules or unapproved enrollment", async () => {
  let now = time;
  let failed: "usdm" | "all" | undefined = "usdm";
  const fee = loadSpotFeeConfig({ ARBIX_SPOT_FEES: JSON.stringify([{ venue: "binance", symbol: "SOL/USDT", status: "estimated", version: "fixture-1",
    source: "Test fee schedule", observedAt: null, buy: { maker: "0.001", taker: "0.001", asset: "base", decimals: 8 },
    sell: { maker: "0.001", taker: "0.001", asset: "quote", decimals: 8 } }]) });
  const request = vi.fn<typeof fetch>(async (url) => {
    const endpoint = new URL(String(url)).pathname;
    const futures = endpoint.startsWith("/fapi/");
    if (failed === "all" || failed === "usdm" && futures) return Response.json({}, { status: 503 });
    if (endpoint.endsWith("exchangeInfo")) return Response.json({ symbols: [{ ...rule,
      ...(futures && { marginAsset: "USDT", contractType: "PERPETUAL" }),
      filters: [...rule.filters, { filterType: "MIN_NOTIONAL", minNotional: "5", notional: "5", applyToMarket: true }],
    }] });
    if (endpoint.endsWith("ticker/24hr")) return Response.json([{ symbol, closeTime: now, quoteVolume: "20000000", highPrice: "102", lowPrice: "98" }]);
    if (endpoint.endsWith("ticker/bookTicker")) return Response.json([{ symbol, time: now, bidPrice: "100", askPrice: "100.01", bidQty: "2", askQty: "2" }]);
    if (endpoint.endsWith("premiumIndex")) return Response.json([{ symbol, time: now, markPrice: "100", lastFundingRate: "0.00005", nextFundingTime: now + 3_600_000 }]);
    throw new Error("Unexpected endpoint.");
  });
  const result = createContinuousCatalogue(["spot", "usdm"], fee, loadFuturesFees("standard-estimate"), request, () => now);
  const { signal } = new AbortController();
  expect(request).not.toHaveBeenCalled();
  const first = result.refresh(signal);
  expect(result.refresh(signal)).toBe(first);
  expect(await first).toBe(true);
  expect(result.catalogue.isEligible(spotId, now)).toBe(true);
  expect(result.catalogue.isEligible(futuresId, now)).toBe(false);
  expect(result.diagnostics(now)).toEqual([expect.stringMatching(/Futures exchangeInfo: upstream \(HTTP 503\)/)]);
  expect(result.spotRules()?.observedAt).toBe(time);
  expect(result.spotSymbols([], "20", now)).toEqual([]);
  expect(result.spotSymbols([spotId], "4", now)).toEqual([]);
  expect(result.spotSymbols([spotId], "20", now)).toEqual(["SOL"]);
  failed = undefined;
  now += 30_000;
  expect(await result.refresh(signal)).toBe(true);
  expect(result.catalogue.find(futuresId, now)?.capital?.state).toBe("compatible");
  expect(result.diagnostics(now)).toEqual([]);
  expect(await result.refresh(signal)).toBe(false);
  expect(request).toHaveBeenCalledTimes(8);
  now = time + 240_000;
  expect(await result.refresh(signal)).toBe(true);
  expect(result.catalogue.isEligible(spotId, time + 300_000)).toBe(true);
  failed = "all";
  now += 300_000;
  expect(await result.refresh(signal)).toBe(false);
  expect(result.catalogue.isEligible(spotId, now)).toBe(false);
  expect(result.catalogue.isEligible(futuresId, now)).toBe(false);
  expect(result.spotRules()?.observedAt).toBe(time + 240_000);
  expect(result.diagnostics(now)).toContainEqual(expect.stringMatching(/spot catalogue expired.*exchangeInfo: upstream \(HTTP 503\)/));
});
