import { describe, expect, it } from "vitest";
import { calculatePaperTakerFee, findTakerFeeInfo, getTakerFeeInfo, TRADING_FEES } from "../config/trading-fees.js";
import { normalizeOkxSpotInstrument, type OkxSpotRuleEvidence } from "./okx-spot-rules.js";
import { validateMarketOrderRules } from "./trading-rules.js";

const row = { instId: "BTC-USDT", instType: "SPOT", state: "live", baseCcy: "BTC", quoteCcy: "USDT",
  minSz: "0.002", lotSz: "0.002", tickSz: "0.05", maxMktSz: "12.5" };
const evidence = (): OkxSpotRuleEvidence => ({
  instrument: row.instId, source: "test fixture", version: "1", observedAt: Date.now(),
  minimumMarketNotional: { asset: "USDT", amount: "5.05" }, maximumMarketSizeAsset: "USDT",
});

describe("Phase 3 OKX normalized rules", () => {
  it("validates fee-independent market notional, base quantity and price precision", () => {
    const market = normalizeOkxSpotInstrument(row, evidence())!;
    expect(market).toMatchObject({
      minQuantity: "0.002", quantityStepSize: "0.002", priceTickSize: "0.05", minNotional: "5.05", maxNotional: "12.5",
      okxRuleEvidence: { source: "test fixture", version: "1" },
    });
    expect(market.marketMaxQuantity).toBeUndefined();
    expect(validateMarketOrderRules(market, "0.006", "5.05", ["999.95"]).complete).toBe(true);
    for (const [quantity, notional, price] of [
      ["0.001", "6", "1000"], ["0.003", "6", "1000"], ["0.006", "5.049", "999.95"],
      ["0.006", "12.501", "999.95"], ["0.006", "6", "999.99"],
    ]) expect(validateMarketOrderRules(market, quantity!, notional!, [price!]).complete).toBe(false);
    const baseMaximum = normalizeOkxSpotInstrument({ ...row, maxMktSz: "0.008" },
      { ...evidence(), maximumMarketSizeAsset: "BTC" })!;
    expect(baseMaximum.marketMaxQuantity).toBe("0.008");
    expect(validateMarketOrderRules(baseMaximum, "0.010", "10", ["1000"]).complete).toBe(false);
  });

  it("leaves missing, malformed, expired or ambiguous supplied rules ineligible", () => {
    expect(normalizeOkxSpotInstrument({ ...row, state: "suspend" }, evidence())).toBeUndefined();
    expect(normalizeOkxSpotInstrument({ ...row, instType: "SWAP" }, evidence())).toBeUndefined();
    expect(normalizeOkxSpotInstrument({ ...row, instId: "ETH-USDT" }, evidence())).toBeUndefined();
    expect(normalizeOkxSpotInstrument(null)).toBeUndefined();
    for (const rule of [
      normalizeOkxSpotInstrument({ ...row, minNotional: "5.05" }),
      normalizeOkxSpotInstrument({ ...row, minSz: "0" }, evidence()),
      normalizeOkxSpotInstrument({ ...row, lotSz: "invalid" }, evidence()),
      normalizeOkxSpotInstrument({ ...row, tickSz: 0.05 }, evidence()),
      normalizeOkxSpotInstrument({ ...row, maxMktSz: "NaN" }, evidence()),
      normalizeOkxSpotInstrument({ ...row, maxMktSz: undefined }, evidence()),
      normalizeOkxSpotInstrument(row, { ...evidence(), maximumMarketSizeAsset: "USD" }),
      normalizeOkxSpotInstrument(row, { ...evidence(), minimumMarketNotional: { asset: "BTC", amount: "5.05" } }),
      normalizeOkxSpotInstrument(row, { ...evidence(), minimumMarketNotional: { asset: "USDT", amount: "NaN" } }),
      normalizeOkxSpotInstrument(row, { ...evidence(), observedAt: Date.now() + 1_000 }),
      normalizeOkxSpotInstrument(row, { ...evidence(), observedAt: Date.now() - 300_000 }),
    ]) {
      expect(rule?.minNotional).toBeUndefined();
      expect(validateMarketOrderRules(rule!, "0.006", "6", ["1000"]).complete).toBe(false);
    }
  });

  it("validates the distinct versioned OKX paper fee and refuses invalid evidence", () => {
    const fee = getTakerFeeInfo("okx");
    expect(fee).toMatchObject({ venue: "okx", status: "estimated", paperFeeAsset: { kind: "quote" }, version: "okx-spot-paper-v1" });
    const input = { exchange: "okx", quantity: "0.006", notional: "6.123", averagePrice: "1020.5",
      baseAsset: "BTC", quoteAsset: "USDT" };
    expect(calculatePaperTakerFee(input)).toEqual({ asset: "USDT", amount: "0.006123", quoteValue: "0.006123" });
    for (const feeInfo of [
      { ...fee, venue: "bybit" }, { ...fee, taker: NaN }, { ...fee, taker: -0.01 }, { ...fee, taker: 1 },
      { ...fee, version: "" }, { ...fee, source: "" }, { ...fee, paperFeeAsset: undefined },
      { ...fee, paperSellFeeAsset: { kind: "base" } as const },
    ]) expect(() => calculatePaperTakerFee({ ...input, feeInfo })).toThrow(/fee configuration/);
    const saved = TRADING_FEES.okx!;
    try {
      delete TRADING_FEES.okx;
      expect(findTakerFeeInfo("okx")).toBeUndefined();
      expect(() => calculatePaperTakerFee(input)).toThrow(/not configured or invalid/);
      expect(findTakerFeeInfo("binance")).toBeDefined();
    } finally {
      TRADING_FEES.okx = saved;
    }
  });
});
