import { Decimal } from "decimal.js";
import { createBinanceCatalogue } from "../market/binance-catalogue.js";
import type { PriceLevel } from "../orderbook/order-book.js";
import type { FuturesData } from "./futures-paper-runtime.js";
import { paperAmount, type FuturesMarket, type FuturesTerms } from "./futures-paper-model.js";

export interface ReviewedFuturesTerms {
  symbol: string;
  source: string;
  observedAt: number;
  maxNotional: string;
  fee: string;
  maintenance: string;
  maxLeverage: number;
  fundingIntervalMs: number;
}

const base = "https://fapi.binance.com/fapi/v1/";
const evidenceAge = 86_400_000;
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

export function binanceFuturesPaperData(assumptions: ReadonlyMap<string, ReviewedFuturesTerms>, request = fetch): FuturesData {
  let catalogue: ReturnType<typeof createBinanceCatalogue> | undefined;
  let rulesAt = 0;
  async function get(path: string, params: Record<string, string>, signal: AbortSignal): Promise<unknown> {
    const url = new URL(path, base);
    url.search = new URLSearchParams(params).toString();
    const response = await request(url, { redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(3_500)]) });
    if (!response.ok || !response.body) throw new Error("Binance Futures public data is unavailable.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let length = 0;
    let text = "";
    const maximum = path === "exchangeInfo" ? 8_000_000 : 196_608;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.byteLength;
        if (length > maximum) throw new Error("Binance Futures response exceeded its size budget.");
        text += decoder.decode(part.value, { stream: true });
      }
      return JSON.parse(text + decoder.decode()) as unknown;
    } finally { await reader.cancel(); }
  }
  return {
    async market(symbol, signal) {
      const reviewed = assumptions.get(symbol);
      const now = Date.now();
      if (!reviewed || reviewed.observedAt > now || now - reviewed.observedAt > evidenceAge) {
        throw new Error("Reviewed Binance Futures fee, bracket and funding schedule are unavailable or expired.");
      }
      if (!catalogue || now - rulesAt >= 120_000) {
        const exchangeInfo = await get("exchangeInfo", {}, signal);
        const snapshot = createBinanceCatalogue({ source: "cached", snapshot: { usdm: { observedAt: now, exchangeInfo } } });
        if (snapshot.source !== "cached") throw new Error("Invalid Futures exchange information.");
        catalogue = snapshot;
        rulesAt = now;
      }
      const instrument = catalogue.find(`binance:usdm:${symbol}`);
      const rules = instrument?.rules;
      if (!instrument || instrument.contractType !== "PERPETUAL" || instrument.marginAsset !== "USDT" || instrument.quoteAsset !== "USDT" ||
          instrument.reasons.some((reason) => !["fee-unavailable", "liquidity-unavailable", "resource-budget-unavailable"].includes(reason)) ||
          !rules?.marketQuantityStep || !rules.quantityStep || !rules.marketMinQuantity || !rules.marketMaxQuantity ||
          !rules.minQuantity || !rules.maxQuantity || !rules.marketMinNotional || !rules.priceTick) throw new Error("Incomplete Futures contract rules.");
      const step = Decimal.max(rules.quantityStep, rules.marketQuantityStep);
      if (!step.mod(Decimal.min(rules.quantityStep, rules.marketQuantityStep)).isZero()) throw new Error("Unsupported Futures quantity grids.");
      const terms: FuturesTerms = { revision: `${rulesAt}:${reviewed.observedAt}:${reviewed.source}`, observedAt: rulesAt,
        minNotional: rules.marketMinNotional, maxNotional: reviewed.maxNotional, step: step.toFixed(),
        minQuantity: Decimal.max(rules.minQuantity, rules.marketMinQuantity).toFixed(),
        maxQuantity: Decimal.min(rules.maxQuantity, rules.marketMaxQuantity).toFixed(), tick: rules.priceTick,
        fee: reviewed.fee, maintenance: reviewed.maintenance, maxLeverage: reviewed.maxLeverage, fundingIntervalMs: reviewed.fundingIntervalMs };
      const depth = row(await get("depth", { symbol, limit: "20" }, signal));
      const mark = row(await get("premiumIndex", { symbol }, signal));
      const observedAt = epoch(depth.T);
      const markAt = epoch(mark.time);
      if (mark.symbol !== symbol || Math.abs(observedAt - markAt) > 3_000) throw new Error("Futures book and mark do not share a fresh observation window.");
      const market: FuturesMarket = { symbol, revision: String(epoch(depth.lastUpdateId)), observedAt, markAt,
        mark: paperAmount(mark.markPrice).toFixed(), indicativeFundingRate: paperAmount(mark.lastFundingRate).toFixed(),
        nextFundingAt: epoch(mark.nextFundingTime), bids: levels(depth.bids), asks: levels(depth.asks) };
      for (const [book, sign] of [[market.bids, -1], [market.asks, 1]] as const) {
        for (const [i, level] of book.entries()) {
          if (!paperAmount(level.price).mod(terms.tick).isZero() ||
              i > 0 && paperAmount(level.price).minus(book[i - 1]!.price).mul(sign).lte(0)) throw new Error("Futures depth is off tick or unsorted.");
        }
      }
      return { market, terms };
    },
    async funding(symbol, since, signal) {
      const value = await get("fundingRate", { symbol, startTime: String(since), endTime: String(Date.now()), limit: "96" }, signal);
      if (!Array.isArray(value) || value.length > 96) throw new Error("Invalid funding history.");
      return value.map((item: unknown) => {
        const receipt = row(item);
        if (receipt.symbol !== symbol) throw new Error("Funding history symbol mismatch.");
        return { time: epoch(receipt.fundingTime), rate: paperAmount(receipt.fundingRate).toFixed(), mark: paperAmount(receipt.markPrice).toFixed() };
      });
    },
  };
}
