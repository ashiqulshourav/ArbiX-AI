import { expect, it } from "vitest";
import type { MarketBook, MarketTicker } from "@arbix/shared-types";
import { MarketActivity } from "./market-activity.js";

it("ranks gainers and losers from bounded same-product windows and removes observed thin markets", () => {
  const activity = new MarketActivity();
  const start = Date.UTC(2026, 11, 1);
  const ticker = (price: number, at: number, volume24hQuote = "20000000"): MarketTicker => ({ price: String(price), observedAt: at,
    freshness: "fresh", source: "live", change24hPercent: "0", volume24hQuote, spreadBps: "3" });
  let at = start;
  let batch = new Map<string, MarketTicker>();
  let futures = new Map<string, MarketTicker>();
  for (let i = 0; i <= 16; i++) {
    at = start + i * 60_000;
    batch = new Map([["UPUSDT", ticker(100 + i, at)], ["DOWNUSDT", ticker(100 - i, at)],
      ["FLATUSDT", ticker(100, at)], ["THINUSDT", ticker(100 + 5 * i, at, "9999999")]]);
    futures = new Map([["UPUSDT", ticker(100 - i, at)], ["DOWNUSDT", ticker(100 + i, at)]]);
    activity.sample("spot", batch, at);
    activity.sample("usdm", futures, at);
  }
  const ranked = activity.rank("spot", batch, at, () => true);
  expect(activity.rank("spot", batch, at, () => true, () => null)).toEqual([]);
  expect(activity.rank("spot", batch, at, () => true, () => 2000)).toEqual([]);
  expect(ranked).toMatchObject([{ id: "binance:spot:UPUSDT", side: "gainer", rank: 1, minutes: 1, source: "ticker-samples" },
    { id: "binance:spot:DOWNUSDT", side: "loser", rank: 1, minutes: 1, source: "ticker-samples" }]);
  expect(ranked[0]!.movePercent).toBeCloseTo((116 / 115 - 1) * 100);
  expect(ranked[1]!.movePercent).toBeCloseTo((84 / 85 - 1) * 100);
  expect(activity.rank("usdm", futures, at, () => true).map(({ id }) => id)).toEqual(["binance:usdm:DOWNUSDT", "binance:usdm:UPUSDT"]);
  expect(activity.rank("spot", batch, at, (id) => !id.includes("UP")).map(({ id }) => id)).toEqual(["binance:spot:DOWNUSDT"]);
  const thin: MarketBook = { source: "live", observedAt: at, freshness: "fresh", bestBid: "116", bestAsk: "117",
    bidDepth: "0.01", askDepth: "0.01", spread: "1", spreadBps: "3", imbalance: "0", sampleQuantity: "0.1",
    buySlippageBps: null, sellSlippageBps: null, liquidity: "insufficient" };
  activity.detail("binance:spot:UPUSDT", undefined, thin, at);
  expect(activity.rank("spot", batch, at, () => true).map(({ id }) => id)).toEqual(["binance:spot:DOWNUSDT"]);
  expect(activity.rank("usdm", futures, at, () => true).map(({ id }) => id)).toEqual(["binance:usdm:DOWNUSDT", "binance:usdm:UPUSDT"]);
  expect(activity.rank("spot", batch, at + 90_000, () => true)).toEqual([]);
});
