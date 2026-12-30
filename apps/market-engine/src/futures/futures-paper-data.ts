import { Decimal } from "decimal.js";
import { setTimeout as delay } from "node:timers/promises";
import { createBinanceCatalogue } from "../market/binance-catalogue.js";
import { FuturesPublicError, readFuturesPublic, validateFuturesData } from "../market/futures-public-data.js";
import type { PriceLevel } from "../orderbook/order-book.js";
import type { FuturesData } from "./futures-paper-runtime.js";
import { paperAmount, type FuturesMarket, type FuturesMarketTerms } from "./futures-paper-model.js";

export interface ReviewedFuturesTerms {
  symbol: string;
  source: string;
  observedAt: number;
  maxNotional: string;
  maintenance: string;
  maxLeverage: number;
  fundingIntervalMs: number;
}

const evidenceAge = 86_400_000;
interface ObservedContract {
  market: FuturesMarket;
  rules: Pick<FuturesMarketTerms, "observedAt" | "minNotional" | "step" | "minQuantity" | "maxQuantity" | "tick">;
}
function row(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Binance Futures response.");
  return value as Record<string, unknown>;
}
function epoch(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new Error("Invalid Futures timestamp.");
  return value;
}
function levels(value: unknown): PriceLevel[] {
  if (!Array.isArray(value) || !value.length || value.length > 20) throw new Error("Invalid bounded Futures depth.");
  return value.map((level: unknown) => {
    if (!Array.isArray(level) || level.length !== 2) throw new Error("Invalid Futures price level.");
    const price = paperAmount(level[0]);
    const quantity = paperAmount(level[1]);
    if (price.lte(0) || quantity.lte(0)) throw new Error("Invalid Futures price or depth size.");
    return { price: price.toFixed(), quantity: quantity.toFixed() };
  });
}

export function binanceFuturesPaperData(assumptions: ReadonlyMap<string, ReviewedFuturesTerms>, request = fetch):
  FuturesData & { observe(symbol: string, signal: AbortSignal): Promise<ObservedContract> } {
  let catalogue: ReturnType<typeof createBinanceCatalogue> | undefined;
  let rulesAt = 0;
  async function observe(symbol: string, signal: AbortSignal): Promise<ObservedContract> {
    const now = Date.now();
    if (!catalogue || now - rulesAt >= 120_000) {
      const exchangeInfo = await readFuturesPublic(request, "exchangeInfo", {}, signal);
      const snapshot = createBinanceCatalogue({ source: "cached", snapshot: { usdm: { observedAt: now, exchangeInfo } } });
      if (snapshot.source !== "cached") throw new FuturesPublicError("exchangeInfo", "invalid");
      catalogue = snapshot;
      rulesAt = now;
    }
    const instrument = catalogue.find(`binance:usdm:${symbol}`);
    const rules = instrument?.rules;
    if (!instrument || instrument.contractType !== "PERPETUAL" || instrument.marginAsset !== "USDT" || instrument.quoteAsset !== "USDT" ||
        instrument.reasons.some((reason) => !["fee-unavailable", "liquidity-unavailable", "resource-budget-unavailable"].includes(reason)) ||
        !rules?.marketQuantityStep || !rules.quantityStep || !rules.marketMinQuantity || !rules.marketMaxQuantity ||
        !rules.minQuantity || !rules.maxQuantity || !rules.marketMinNotional || !rules.priceTick) {
      throw new FuturesPublicError("exchangeInfo", "invalid");
    }
    const step = Decimal.max(rules.quantityStep, rules.marketQuantityStep);
    if (!step.mod(Decimal.min(rules.quantityStep, rules.marketQuantityStep)).isZero()) throw new FuturesPublicError("exchangeInfo", "invalid");
    const publicRules = { observedAt: rulesAt, minNotional: rules.marketMinNotional, step: step.toFixed(),
      minQuantity: Decimal.max(rules.minQuantity, rules.marketMinQuantity).toFixed(),
      maxQuantity: Decimal.min(rules.maxQuantity, rules.marketMaxQuantity).toFixed(), tick: rules.priceTick };
    const rawDepth = await readFuturesPublic(request, "depth", { symbol, limit: "20" }, signal);
    const book = validateFuturesData("depth", () => {
      const depth = row(rawDepth);
      const bids = levels(depth.bids), asks = levels(depth.asks);
      for (const [levels, sign] of [[bids, -1], [asks, 1]] as const) {
        for (const [i, level] of levels.entries()) {
          if (!paperAmount(level.price).mod(publicRules.tick).isZero() ||
              i > 0 && paperAmount(level.price).minus(levels[i - 1]!.price).mul(sign).lte(0)) throw new FuturesPublicError("depth", "invalid");
        }
      }
      if (paperAmount(asks[0]?.price).lte(paperAmount(bids[0]?.price))) throw new FuturesPublicError("depth", "invalid");
      return { revision: String(epoch(depth.lastUpdateId)), observedAt: epoch(depth.T), bids, asks };
    });
    const rawMark = await readFuturesPublic(request, "premiumIndex", { symbol }, signal);
    const mark = validateFuturesData("premiumIndex", () => {
      const value = row(rawMark);
      const mark = paperAmount(value.markPrice);
      const funding = paperAmount(value.lastFundingRate);
      const markAt = epoch(value.time), nextFundingAt = epoch(value.nextFundingTime);
      if (value.symbol !== symbol || mark.lte(0) || funding.abs().gte(1) || nextFundingAt <= markAt) {
        throw new FuturesPublicError("premiumIndex", "invalid");
      }
      const index = typeof value.indexPrice === "string" && /^\d+(?:\.\d+)?$/.test(value.indexPrice) ? paperAmount(value.indexPrice) : null;
      return { mark: mark.toFixed(), markAt, indicativeFundingRate: funding.toFixed(), nextFundingAt,
        ...(index?.gt(0) && { indexPrice: index.toFixed() }) };
    });
    if (Math.abs(book.observedAt - mark.markAt) > 3_000) {
      throw new FuturesPublicError(book.observedAt < mark.markAt ? "depth" : "premiumIndex", "stale");
    }
    const market: FuturesMarket = { symbol, ...book, ...mark };
    return { market, rules: publicRules };
  }
  return {
    protect: observe,
    async observe(symbol, signal) {
      const sample = await observe(symbol, signal);
      const until = Math.max(sample.market.observedAt, sample.market.markAt) - Date.now();
      // Wait for small clock differences in the observation path. Runtime freshness is still checked against local time.
      if (until > 0 && until <= 1_500) await delay(until, undefined, { signal });
      return sample;
    },
    async market(symbol, signal) {
      const reviewed = assumptions.get(symbol);
      const now = Date.now();
      if (!reviewed || reviewed.observedAt > now || now - reviewed.observedAt > evidenceAge) {
        throw new Error("Reviewed Binance Futures bracket and funding schedule are unavailable or expired.");
      }
      const { market, rules } = await observe(symbol, signal);
      return { market, terms: { ...rules, revision: `${rules.observedAt}:${reviewed.observedAt}:${reviewed.source}`,
        maxNotional: reviewed.maxNotional, maintenance: reviewed.maintenance, maxLeverage: reviewed.maxLeverage,
        fundingIntervalMs: reviewed.fundingIntervalMs } };
    },
    async funding(symbol, since, signal) {
      const value = await readFuturesPublic(request, "fundingRate",
        { symbol, startTime: String(since), endTime: String(Date.now()), limit: "96" }, signal);
      return validateFuturesData("fundingRate", () => {
        if (!Array.isArray(value) || value.length > 96) throw new FuturesPublicError("fundingRate", "invalid");
        return value.map((item: unknown) => {
          const receipt = row(item);
          const rate = paperAmount(receipt.fundingRate), mark = paperAmount(receipt.markPrice);
          if (receipt.symbol !== symbol || rate.abs().gte(1) || mark.lte(0)) throw new FuturesPublicError("fundingRate", "invalid");
          return { time: epoch(receipt.fundingTime), rate: rate.toFixed(), mark: mark.toFixed() };
        });
      });
    },
  };
}
