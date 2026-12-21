import { expect, it, vi } from "vitest";
import type { ScannedQuote } from "../arbitrage/arbitrage-scanner.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { PAPER03_VENUES } from "../ops/paper03-profile.js";
import { PaperMarketEconomics } from "./paper-market-economics.js";

it("PAPER-03 Phase 2 retains only two scoped quotes and a best funded estimate", () => {
  const funding = vi.fn().mockReturnValueOnce("funded").mockReturnValue("unfunded");
  const market: MappedMarket = { symbol: "ETH/USDT", baseAsset: "ETH", quoteAsset: "USDT", exchanges: {} };
  const economics = new PaperMarketEconomics(market.symbol, PAPER03_VENUES, "0.01", { getFundingStatus: funding },
    { getBalance: () => "0" });
  const quote: ScannedQuote = { buyExchange: "binance", sellExchange: "bybit", bestAsk: "100", bestBid: "100.1",
    quantity: "0.1", buyCost: "10", sellRevenue: "10.01", buyFee: "0.01", sellFee: "0.01001", fees: "0.02001",
    grossProfit: "0.01", netProfit: "-0.01001" };
  const snapshot = (time: number, bybitFresh = true) => economics.getSnapshot(time, (venue) => venue !== "bybit" || bybitFresh);
  expect(economics.observeScan({ ...market, symbol: "BTC/USDT" }, PAPER03_VENUES, 100)).toBeUndefined();
  expect(economics.observeScan(market, ["binance", "okx"], 100)).toBeUndefined();
  const first = economics.observeScan(market, PAPER03_VENUES, 100)!;
  first(quote, 200, "BTC/USDT");
  first({ ...quote, sellExchange: "gate" }, 200, market.symbol);
  first(quote, 99, market.symbol);
  expect(funding).not.toHaveBeenCalled();
  expect(snapshot(100).directions.map(({ freshness }) => freshness)).toEqual(["unavailable", "unavailable"]);

  first(quote, 200, market.symbol);
  first({ ...quote, buyExchange: "bybit", sellExchange: "binance" }, 175, market.symbol);
  expect(snapshot(150).directions.map(({ freshness, quote }) => [freshness, quote?.funding]))
    .toEqual([["fresh", "funded"], ["fresh", "unfunded"]]);
  expect(snapshot(180).directions.map(({ freshness }) => freshness)).toEqual(["fresh", "stale"]);
  expect(snapshot(150, false).directions.map(({ freshness }) => freshness)).toEqual(["stale", "stale"]);

  const next = economics.observeScan(market, PAPER03_VENUES, 170)!;
  first(quote, 300, market.symbol);
  next(quote, 300, market.symbol);
  const latest = snapshot(190);
  expect(latest.directions).toEqual([
    expect.objectContaining({ symbol: market.symbol, freshness: "fresh", lastEvaluatedAt: 170, quote: expect.objectContaining({ funding: "unfunded" }) }),
    expect.objectContaining({ symbol: market.symbol, freshness: "unavailable", lastEvaluatedAt: 170, quote: null }),
  ]);
  expect(latest.bestFundedQuote).toMatchObject({ symbol: market.symbol, evaluatedAt: 100, funding: "funded" });
  expect(funding).toHaveBeenCalledTimes(3);
  economics.reset();
  next(quote, 300, market.symbol);
  expect(snapshot(190).bestFundedQuote).toBeNull();
  expect(snapshot(190).directions.map(({ freshness }) => freshness)).toEqual(["unavailable", "unavailable"]);
});
