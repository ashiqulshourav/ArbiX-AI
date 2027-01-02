import { Decimal } from "decimal.js";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BinanceCatalogueQuery, MarketTicker } from "@arbix/shared-types";
import type { FuturesFeeResolver } from "../config/futures-fees.js";
import type { SpotFeeLookup } from "../config/spot-fee-config.js";
import { FuturesPublicError, readFuturesPublic } from "./futures-public-data.js";
import { binancePublicCooldown, observeBinancePublicLimit } from "./binance-public-cooldown.js";
import { createBinanceCatalogue } from "./binance-catalogue.js";
import { MARKET_METADATA_MAX_AGE_MS } from "./market-rule-metadata.js";
import { fetchBinanceMarkets, normalizeBinanceSpotMarkets } from "./market-discovery.js";
import { maximumSpotEntryLoss, priceSpotFill, smallerSpotQuantities } from "../spot/spot-paper-pricing.js";
import { sharedQuantityGrid } from "./quantity-grid.js";

type Row = Record<string, unknown>;
type Product = "spot" | "usdm";
const refreshAt = MARKET_METADATA_MAX_AGE_MS - 60_000;
const retryAfter = 30_000;
const publicSpot = "https://data-api.binance.vision/api/v3/";
type Endpoint = "exchangeInfo" | "ticker/24hr" | "ticker/bookTicker" | "premiumIndex";

class CatalogueError extends Error {
  constructor(product: Product, endpoint: Endpoint, failure: string, readonly status?: number) {
    super(`Binance ${product} ${endpoint}: ${failure}${status === undefined ? "" : ` (HTTP ${status})`}.`);
  }
}

function object(input: unknown): Row {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid Binance public row.");
  return input as Row;
}

function bySymbol(input: unknown) {
  if (!Array.isArray(input) || !input.length || input.length > 5_000) throw new Error("Invalid Binance public batch size.");
  const rows = new Map<string, Row>();
  for (const value of input) {
    const row = object(value);
    if (typeof row.symbol !== "string" || rows.has(row.symbol)) throw new Error("Invalid or duplicate Binance symbol.");
    rows.set(row.symbol, row);
  }
  return rows;
}

function amount(input: unknown): Decimal | null {
  return typeof input === "string" && /^\d+(?:\.\d+)?$/.test(input) && input.length <= 40 ? new Decimal(input) : null;
}

async function spotPublic(request: typeof fetch, path: string, signal: AbortSignal): Promise<unknown> {
  const cooldown = binancePublicCooldown(request, "spot");
  if (cooldown) throw new Error("Binance Spot public requests are cooling down.", { cause: cooldown.status });
  const response = await request(new URL(path, publicSpot), { redirect: "error", signal });
  if (!response.ok || !response.body) {
    observeBinancePublicLimit(request, "spot", response);
    await response.body?.cancel().catch(() => {});
    throw new Error("Binance Spot public response unavailable.", { cause: response.ok ? undefined : response.status });
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let text = "", bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) return JSON.parse(text + decoder.decode());
      bytes += part.value.byteLength;
      if (bytes > 8_000_000) throw new Error("Binance Spot response exceeded its byte limit.");
      text += decoder.decode(part.value, { stream: true });
    }
  } finally { await reader.cancel().catch(() => {}); }
}

export function createContinuousCatalogue(products: readonly Product[], fees: SpotFeeLookup, futuresFees: FuturesFeeResolver,
  request = fetch, clock = Date.now, receiptDirectory?: string) {
  async function collect(product: Product, signal: AbortSignal) {
    const spot = product === "spot";
    const observedAt = clock();
    const read = async (endpoint: Endpoint, query = "") => {
      const timeout = AbortSignal.timeout(4_000);
      try {
        const input = spot ? await spotPublic(request, endpoint + query, AbortSignal.any([signal, timeout])) :
          await readFuturesPublic(request, endpoint, {}, signal, endpoint === "exchangeInfo" ? 8_000_000 : 2_000_000);
        return bySymbol(endpoint === "exchangeInfo" ? object(input).symbols : input);
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof FuturesPublicError) throw error;
        const status = error instanceof Error && typeof error.cause === "number" ? error.cause : undefined;
        throw new CatalogueError(product, endpoint, timeout.aborted ? "timeout" :
          status !== undefined ? "upstream" : error instanceof TypeError ? "network" : "invalid response", status);
      }
    };
    const exchange = await read("exchangeInfo", "?symbolStatus=TRADING&showPermissionSets=false");
    const tickers = await read("ticker/24hr", "?type=MINI");
    const books = await read("ticker/bookTicker");
    const bookObservedAt = clock();
    const marks = spot ? undefined : await read("premiumIndex");
    const sampledAt = clock();
    const symbols: Row[] = [];
    const evidence = Object.create(null);
    const capital = Object.create(null);
    const spotBooks = new Map<string, { bids: { price: string; quantity: string }[]; asks: { price: string; quantity: string }[] }>();
    const tickerViews = new Map<string, MarketTicker>();
    for (const [symbol, rule] of exchange) {
      if (rule.quoteAsset !== "USDT" || !spot && (rule.marginAsset !== "USDT" || rule.contractType !== "PERPETUAL")) continue;
      symbols.push(rule);
      if (rule.status !== "TRADING") continue;
      const ticker = tickers.get(symbol), book = books.get(symbol), mark = marks?.get(symbol);
      const bid = amount(book?.bidPrice), ask = amount(book?.askPrice);
      const bidQty = amount(book?.bidQty), askQty = amount(book?.askQty);
      const fee = spot ? fees("binance", `${rule.baseAsset}/USDT`) : undefined;
      const tickerAt = ticker?.closeTime;
      const bookAt = spot ? bookObservedAt : book?.time;
      const price = amount(ticker?.lastPrice), open = amount(ticker?.openPrice), volume = amount(ticker?.quoteVolume);
      const spread = ask?.gt(bid ?? 0) && bid?.gt(0) ? ask.minus(bid).mul(20_000).div(ask.plus(bid)) : null;
      if (price?.gt(0) && open?.gt(0) && volume && typeof tickerAt === "number" && tickerAt <= sampledAt) {
        tickerViews.set(symbol, { price: price.toFixed(), change24hPercent: price.minus(open).div(open).mul(100).toFixed(8),
          volume24hQuote: volume.toFixed(), observedAt: tickerAt, source: "cached", freshness: "fresh",
          spreadBps: spread?.toFixed(8) ?? null });
      }
      if (!bid?.gt(0) || !ask?.gt(bid) || !bidQty?.gt(0) || !askQty?.gt(0) ||
          !volume?.gte("10000000") || typeof tickerAt !== "number" || tickerAt > sampledAt || sampledAt - tickerAt >= 120_000 ||
          typeof bookAt !== "number" || bookAt > sampledAt || sampledAt - bookAt >= 15_000) continue;
      if (!spread || spread.gt(25)) continue;
      if (spot && fee) spotBooks.set(symbol, { bids: [{ price: bid.toFixed(), quantity: bidQty.toFixed() }],
        asks: [{ price: ask.toFixed(), quantity: askQty.toFixed() }] });
      evidence[`binance:${product}:${symbol}`] = { resourceAllowed: true,
        liquidity: { observedAt: bookAt, sampledNotional: Decimal.min(bid.mul(bidQty), ask.mul(askQty)).toFixed(), minimumNotional: "20" },
        ...(fee && { fee: { source: fee.record.source, buyTaker: fee.record.buy.taker, sellTaker: fee.record.sell.taker } }) };
      if (!spot) capital[symbol] = { observedAt: sampledAt, bookAt, markAt: mark?.time, tickerAt,
        nextFundingAt: mark?.nextFundingTime, funding: mark?.lastFundingRate, mark: mark?.markPrice,
        bid: book?.bidPrice, ask: book?.askPrice, bidQty: book?.bidQty, askQty: book?.askQty,
        quoteVolume: ticker?.quoteVolume, high: ticker?.highPrice, low: ticker?.lowPrice };
    }
    if (!symbols.length) throw new Error("Binance returned no scoped instruments.");
    const spotMarkets = spot ? normalizeBinanceSpotMarkets({ symbols: symbols.filter((row) => fees("binance", `${row.baseAsset}/USDT`)) }) : [];
    return { market: { observedAt, exchangeInfo: { symbols } }, evidence, capital, spotBooks, spotMarkets, tickerViews };
  }

  const batches = new Map<Product, Awaited<ReturnType<typeof collect>>>();
  const nextAttempt = new Map<Product, number>();
  const issues = new Map<Product, string>();
  let current = createBinanceCatalogue();
  let pending: Promise<boolean> | undefined;
  let proof: { receipt: string; sha256: string } | undefined;
  const catalogue = Object.assign((query: BinanceCatalogueQuery, now?: number) => current(query, now), {
    source: current.source,
    find: (id: string, now?: number) => current.find(id, now),
    isEligible: (id: string, now?: number) => current.isEligible(id, now),
  });
  Object.defineProperty(catalogue, "source", { get: () => current.source });
  return { catalogue,
    evidence: () => proof,
    tickers(product: Product) {
      const batch = batches.get(product);
      return batch && { at: batch.market.observedAt, rows: batch.tickerViews };
    },
    diagnostics(now: number): string[] {
      return products.flatMap((product) => {
        const observedAt = batches.get(product)?.market.observedAt;
        const freshness = observedAt === undefined ? "unavailable" :
          now - observedAt >= MARKET_METADATA_MAX_AGE_MS ? `expired (observed ${new Date(observedAt).toISOString()})` : null;
        const issue = issues.get(product);
        return issue || freshness ? [`Binance ${product} catalogue${freshness ? ` ${freshness}` : " refresh deferred"}. ${issue ?? ""}`.trim()] : [];
      });
    },
    spotRules() {
      const batch = batches.get("spot");
      return batch && { markets: batch.spotMarkets, observedAt: batch.market.observedAt };
    },
    spotSymbols(approved: readonly string[] | null, cash: string, now: number, permitted: (id: string) => boolean = () => true,
      preferred: readonly string[] = []) {
      const batch = batches.get("spot");
      if (!batch) return [];
      const budget = Decimal.min(cash, "12");
      return batch.spotMarkets.flatMap((market) => {
        const id = `binance:spot:${market.exchangeSymbol}`;
        if (approved && !approved.includes(id) || !permitted(id) || !catalogue.isEligible(id, now)) return [];
        const fee = fees("binance", market.symbol), book = batch.spotBooks.get(market.exchangeSymbol);
        if (!fee || !book) return [];
        const buy = priceSpotFill("buy", market, fee, book.asks, budget);
        if (!buy || buy.partial) return [];
        const quotedLoss = (entry: typeof buy) => {
          const quantity = entry.quantity.minus(entry.fee.asset === market.baseAsset ? entry.fee.amount : "0");
          const sell = priceSpotFill("sell", market, fee, book.bids, quantity);
          return sell && !sell.partial ? entry.input.minus(sell.notional.minus(sell.fee.asset === "USDT" ? sell.fee.amount : "0")) : null;
        };
        let loss = quotedLoss(buy);
        if (receiptDirectory && (!loss || loss.gt(maximumSpotEntryLoss))) {
          const grid = sharedQuantityGrid([market]);
          if (grid) for (const qty of smallerSpotQuantities(buy.quantity, grid)) {
            const entry = priceSpotFill("buy", market, fee, book.asks, budget, true, qty);
            if (!entry || entry.partial) continue;
            const candidate = quotedLoss(entry);
            if (candidate?.lte(maximumSpotEntryLoss)) { loss = candidate; break; }
          }
        }
        const rank = preferred.indexOf(id);
        return loss?.lte(maximumSpotEntryLoss) ? [{ symbol: market.baseAsset, loss, rank: rank === -1 ? Infinity : rank }] : [];
      }).sort((a, b) => a.rank - b.rank || a.loss.cmp(b.loss) || a.symbol.localeCompare(b.symbol)).slice(0, 2).map(({ symbol }) => symbol);
    },
    async discoverSpot(signal?: AbortSignal) {
      signal?.throwIfAborted();
      const batch = batches.get("spot");
      return batch && clock() - batch.market.observedAt < MARKET_METADATA_MAX_AGE_MS ? batch.spotMarkets : fetchBinanceMarkets(signal);
    },
    refresh(signal: AbortSignal) {
    return pending ??= (async () => {
      const updates = new Map<Product, Awaited<ReturnType<typeof collect>>>();
      for (const product of products) {
        const at = clock();
        if (at < (nextAttempt.get(product) ?? 0)) continue;
        signal.throwIfAborted();
        nextAttempt.set(product, at + retryAfter);
        try {
          const result = await collect(product, signal);
          signal.throwIfAborted();
          updates.set(product, result);
        } catch (error) {
          signal.throwIfAborted();
          const known = error instanceof FuturesPublicError || error instanceof CatalogueError ? error : undefined;
          const status = known?.status;
          const issue = known?.message ?? `Invalid Binance ${product} catalogue evidence.`;
          issues.set(product, issue);
          console.warn(`[CONTINUOUS CATALOGUE] ${new Date(clock()).toISOString()} ${issue}`);
          if (status === 429 || status === 418) nextAttempt.set(product, Math.max(clock() + (status === 418 ? 900_000 : 300_000),
            binancePublicCooldown(request, product)?.until ?? 0));
        }
      }
      if (!updates.size) return false;
      signal.throwIfAborted();
      const updatedSpot = updates.get("spot");
      if (receiptDirectory && updatedSpot) {
        const directory = join(receiptDirectory, "catalogue");
        await mkdir(directory, { recursive: true });
        const receipt = `spot-catalogue-${new Date(updatedSpot.market.observedAt).toISOString().replace(/[:.]/g, "-")}.receipts.json`;
        const body = JSON.stringify({ source: publicSpot, scope: "continuous-guarded-paper", observedAt: updatedSpot.market.observedAt,
          rules: updatedSpot.spotMarkets,
          evidence: updatedSpot.evidence, bestLevels: [...updatedSpot.spotBooks] });
        await writeFile(join(directory, receipt), body, { flag: "wx" });
        signal.throwIfAborted();
        proof = { receipt, sha256: createHash("sha256").update(body).digest("hex") };
      }
      for (const [product, result] of updates) {
        batches.set(product, result);
        issues.delete(product);
        nextAttempt.set(product, result.market.observedAt + refreshAt);
      }
      const spot = batches.get("spot"), usdm = batches.get("usdm");
      current = createBinanceCatalogue({ source: "cached", snapshot: { spot: spot?.market, usdm: usdm?.market,
        evidence: { ...spot?.evidence, ...usdm?.evidence }, futuresCapital: usdm?.capital } }, futuresFees);
      return true;
    })().finally(() => { pending = undefined; });
  } };
}
