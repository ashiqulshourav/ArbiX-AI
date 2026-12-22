import { expect, it } from "vitest";
import { loadSpotFeeConfig, SPOT_FEES_ENV } from "./spot-fee-config.js";
import { calculatePaperTakerFee, paperTakerRate } from "./trading-fees.js";
import { createPaper03Profile, selectBidirectionalPaper03Sizes } from "../ops/paper03-profile.js";
import { createMarket } from "../portfolio/paper-execution-fixture.js";
import { VirtualWallet } from "../portfolio/virtual-wallet.js";
import { CapitalAllocationManager } from "../portfolio/capital-allocation-manager.js";

const accountFee = {
  venue: "binance", symbol: "BTC/USDT", status: "account-verified", source: "Fixture commission receipt",
  version: "test-v1", observedAt: "2026-12-20T12:00:00Z",
  buy: { maker: "0.0007", taker: "0.0013", asset: "quote", decimals: 6 },
  sell: { maker: "0.0008", taker: "0.00125", asset: "base", decimals: 8 },
};

it("requires explicit selection of standard estimates and distinguishes venue and pair rates", () => {
  expect(loadSpotFeeConfig({})("binance", "BTC/USDT")).toBeUndefined();
  const standard = loadSpotFeeConfig({ [SPOT_FEES_ENV]: "standard-estimate" });
  expect(standard("bybit", "ETH/USDT")).toMatchObject({ status: "estimated", taker: "0.001",
    paperFeeAsset: { kind: "base" }, paperSellFeeAsset: { kind: "quote" } });
  expect(standard("binance", "SOL/USDT")).toBeUndefined();
  expect(standard("okx", "BTC/USDT")).toBeUndefined();
  const configured = loadSpotFeeConfig({ [SPOT_FEES_ENV]: JSON.stringify([
    accountFee, { ...accountFee, status: "estimated", venue: "bybit" },
    { ...accountFee, symbol: "ETH/USDT", buy: { ...accountFee.buy, taker: "0.00085" } },
  ]) });
  expect(configured("binance", "BTC/USDT")).toMatchObject({ maker: "0.0007", taker: "0.0013", status: "verified" });
  expect(configured("binance", "ETH/USDT")?.taker).toBe("0.00085");
  expect(configured("bybit", "BTC/USDT")?.status).toBe("estimated");
  expect(configured("bybit", "ETH/USDT")).toBeUndefined();
});

it.each([
  [accountFee, accountFee],
  [{ ...accountFee, observedAt: null }],
  [{ ...accountFee, observedAt: "2026-02-31T00:00:00Z" }],
  [{ ...accountFee, version: "" }],
  [{ ...accountFee, sell: { ...accountFee.sell, asset: "BNB" } }],
  [{ ...accountFee, buy: { ...accountFee.buy, taker: -0.01 } }],
  [{ ...accountFee, buy: { ...accountFee.buy, maker: "0.1%" } }],
].map((entries) => [entries]))("rejects invalid or ambiguous fee entries", (entries) => {
  expect(() => loadSpotFeeConfig({ [SPOT_FEES_ENV]: JSON.stringify(entries) })).toThrow(/fee/i);
});

it("rounds each cumulative side in the configured denomination and deducts prior partial fees once", () => {
  const feeInfo = loadSpotFeeConfig({ [SPOT_FEES_ENV]: JSON.stringify([accountFee]) })("binance", "BTC/USDT")!;
  expect(paperTakerRate(feeInfo, "sell")).toBe("0.00125");
  const fee = (side: "buy" | "sell", quantity: string, notional: string,
    previousFill?: { quantity: string; notional: string; feeAsset: string; feeAmount: string }) =>
    calculatePaperTakerFee({ exchange: "binance", side, quantity, notional, averagePrice: "100",
      baseAsset: "BTC", quoteAsset: "USDT", feeInfo, previousFill });
  expect(fee("buy", "0.03333333", "3.333333")).toMatchObject({ asset: "USDT", amount: "0.004334" });
  expect(fee("buy", "0.06666667", "6.666667",
    { quantity: "0.03333333", notional: "3.333333", feeAsset: "USDT", feeAmount: "0.004334" }))
    .toMatchObject({ asset: "USDT", amount: "0.008666" });
  expect(fee("sell", "0.03333333", "3.333333")).toMatchObject({ asset: "BTC", amount: "0.00004167" });
  expect(fee("sell", "0.06666667", "6.666667",
    { quantity: "0.03333333", notional: "3.333333", feeAsset: "BTC", feeAmount: "0.00004167" }))
    .toMatchObject({ asset: "BTC", amount: "0.00008333" });
});

it("sizes both ETH directions against actual quote and base fee debits without reserving", () => {
  const profile = createPaper03Profile("100", "50", "ETH/USDT", "bidirectional");
  const btc = createMarket();
  const market = {
    ...btc, symbol: profile.symbol, baseAsset: "ETH",
    exchanges: Object.fromEntries(Object.values(btc.exchanges).map((rule) => [rule.exchange, {
      ...rule, symbol: profile.symbol, baseAsset: "ETH", exchangeSymbol: "ETHUSDT",
    }])),
  };
  const fee = loadSpotFeeConfig({ [SPOT_FEES_ENV]: JSON.stringify(["binance", "bybit"].map((venue) => ({
    ...accountFee, venue, symbol: profile.symbol,
    buy: { ...accountFee.buy, taker: "0.01" }, sell: { ...accountFee.sell, taker: "0.02" },
  }))) });
  const wallet = new VirtualWallet(profile.initialBalances);
  const capital = new CapitalAllocationManager(profile.capital);
  expect(selectBidirectionalPaper03Sizes(market, profile, wallet, capital, fee)).toEqual(["0.05", "0.073", "0.096"]);
  expect(capital.getReservations()).toEqual([]);
  expect(() => selectBidirectionalPaper03Sizes(market, profile, new VirtualWallet({ binance: { USDT: "10" } }), capital, fee))
    .toThrow(/no shared size funded/);
});
