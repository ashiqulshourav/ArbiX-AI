import { expect, it } from "vitest";
import { loadSpotFeeConfig, SPOT_FEES_ENV } from "./spot-fee-config.js";
import { calculatePaperTakerFee, paperTakerRate } from "./trading-fees.js";

const accountFee = {
  venue: "binance", symbol: "BTC/USDT", status: "account-verified", source: "Fixture commission receipt",
  version: "test-v1", observedAt: "2026-12-20T12:00:00Z",
  buy: { maker: "0.0007", taker: "0.0013", asset: "quote", decimals: 6 },
  sell: { maker: "0.0008", taker: "0.00125", asset: "base", decimals: 8 },
};

it("requires explicit selection of standard estimates and distinguishes Binance pair rates", () => {
  expect(loadSpotFeeConfig({})("binance", "BTC/USDT")).toBeUndefined();
  const standard = loadSpotFeeConfig({ [SPOT_FEES_ENV]: "standard-estimate" });
  expect(standard("binance", "ETH/USDT")).toMatchObject({ status: "estimated", taker: "0.001",
    paperFeeAsset: { kind: "base" }, paperSellFeeAsset: { kind: "quote" } });
  expect(standard("binance", "SOL/USDT")).toBeUndefined();
  expect(standard("unsupported-exchange", "BTC/USDT")).toBeUndefined();
  const configured = loadSpotFeeConfig({ [SPOT_FEES_ENV]: JSON.stringify([
    accountFee,
    { ...accountFee, symbol: "ETH/USDT", buy: { ...accountFee.buy, taker: "0.00085" } },
  ]) });
  expect(configured("binance", "BTC/USDT")).toMatchObject({ maker: "0.0007", taker: "0.0013", status: "verified" });
  expect(configured("binance", "ETH/USDT")?.taker).toBe("0.00085");
});

it("uses scoped regular Spot research estimates with explicit exceptions and reviewed overrides", () => {
  const fees = loadSpotFeeConfig({ [SPOT_FEES_ENV]: JSON.stringify({ version: 1, standardEstimate: true,
    exclude: ["XRP/USDT"], overrides: [{ ...accountFee, symbol: "PAXG/USDT" }] }) }, true);
  expect(fees("binance", "SOL/USDT")).toMatchObject({ record: { status: "estimated", symbol: "SOL/USDT" }, taker: "0.001" });
  expect(fees("binance", "PAXG/USDT")).toMatchObject({ status: "verified", taker: "0.0013" });
  expect(fees("binance", "XRP/USDT")).toBeUndefined();
  expect(fees("binance", "EUR/USDT")).toBeUndefined();
  expect(fees("binance", "USDC/USDT")).toBeUndefined();
  expect(fees("binance", "BTCUP/USDT")).toBeUndefined();
  expect(fees("binance", "SOL/USDC")).toBeUndefined();
});

it.each([
  [accountFee, accountFee],
  [{ ...accountFee, venue: "unsupported-exchange" }],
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
