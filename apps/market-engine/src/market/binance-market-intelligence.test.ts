import { afterEach, expect, it, vi } from "vitest";
import { TERMINAL_INTERVALS, type TerminalInterval } from "@arbix/shared-types";
import { buildApiApp } from "../api/app.js";
import { createBinanceCatalogue } from "./binance-catalogue.js";
import { binanceCatalogueFixture } from "./binance-catalogue-fixture.js";
import { BinanceChartData } from "./binance-chart-data.js";
import { BinanceMarketIntelligence, marketDepthSelection } from "./binance-market-intelligence.js";
import { marketCandleStart, summarizeBook, summarizeCandles } from "./market-features.js";
import { OrderBook } from "../orderbook/order-book.js";
import { loadFuturesFees } from "../config/futures-fees.js";

const now = Date.UTC(2026, 11, 22, 12, 0, 1);
const base = { symbol: "LTCUSDC", baseAsset: "LTC", quoteAsset: "USDC", status: "TRADING" };
const spotId = "binance:spot:LTCUSDC";
const futuresId = "binance:usdm:LTCUSDC";
const catalogue = createBinanceCatalogue({ source: "cached", snapshot: {
  spot: { observedAt: now, exchangeInfo: { symbols: [base] } },
  usdm: { observedAt: now, exchangeInfo: { symbols: [base] } },
} });
const query = { product: "all", page: 1, eligibility: "all", search: "" } as const;
const bids = [{ price: "99", quantity: "1" }, { price: "98", quantity: "2" }];
const asks = [{ price: "101", quantity: "1" }, { price: "102", quantity: "3" }];
const rawBids = bids.map(({ price, quantity }) => [price, quantity]);
const rawAsks = asks.map(({ price, quantity }) => [price, quantity]);

function candle(interval: TerminalInterval, offset: number, close: string) {
  return { time: marketCandleStart(now, interval, offset), closeTime: marketCandleStart(now, interval, offset + 1) - 1,
    open: "90", high: "120", low: "89", close, volume: "7" };
}

afterEach(() => vi.useRealTimers());

it("samples separate pattern-shadow books inside the confirmation window for both serial products", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const books: string[] = [];
  const request: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/depth")) {
      books.push(url.pathname);
      return Response.json({ lastUpdateId: books.length, T: Date.now(), bids: rawBids, asks: rawAsks });
    }
    const interval = url.searchParams.get("interval") as TerminalInterval;
    return Response.json(Array.from({ length: 60 }, (_, i) => {
      const bar = candle(interval, i - 60, "100");
      return [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.closeTime];
    }));
  };
  const capture = new AbortController();
  const service = new BinanceMarketIntelligence(catalogue, { publicReads: true, continuous: true, request,
    hasCapacity: () => true, publicReadSignal: () => capture.signal });
  try {
    for (const offset of [0, 1_000, 4_000]) {
      vi.setSystemTime(now + offset);
      for (const id of [spotId, futuresId] as const) {
        const sample = await service.samplePatternShadow(id, capture.signal);
        expect(sample?.depth.observedAt).toBe(now + (offset === 4_000 ? offset : 0));
      }
    }
    expect(books).toEqual(["/api/v3/depth", "/fapi/v1/depth", "/api/v3/depth", "/fapi/v1/depth"]);
    capture.abort();
    expect(await service.samplePatternShadow(spotId, capture.signal)).toBeNull();
  } finally { await service.close(); }
});

it("warms 1m before slower contexts and samples executable depth after slow 15m warmup", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const books = new OrderBook();
  books.loadSnapshot({ updateId: 1, bids, asks }, now);
  const request = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/depth")) return Response.json({ lastUpdateId: 2, bids: rawBids, asks: rawAsks });
    const interval = url.searchParams.get("interval") as TerminalInterval;
    if (interval === "15m") vi.setSystemTime(now + 16_000);
    return Response.json(Array.from({ length: 90 }, (_, i) => {
      const bar = candle(interval, i - 90, "100");
      return [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.closeTime];
    }));
  });
  const service = new BinanceMarketIntelligence(catalogue, { publicReads: true, continuous: true,
    request, hasCapacity: () => true, sharedBook: () => books });
  const signal = new AbortController().signal;
  try {
    const context = await service.strategyContext(spotId, "15m", signal);
    expect(context.minute).toMatchObject({ freshness: "fresh", missingIntervals: 0 });
    expect(context.minute?.candles).toHaveLength(90);
    const detail = await service.detail(spotId, "15m");
    expect(detail).toMatchObject({ book: { freshness: "fresh", observedAt: now + 16_000, bestBid: "99", source: "live" },
      series: { freshness: "fresh", missingIntervals: 0, indicators: { status: "ready" } } });
    for (const offset of [17_000, 18_000, 19_000, 20_000]) {
      vi.setSystemTime(now + offset);
      await service.strategyContext(spotId, "15m", signal);
    }
    expect(request.mock.calls.map(([input]) => {
      const url = new URL(String(input));
      return url.searchParams.get("interval") ?? url.pathname;
    })).toEqual(["1m", "15m", "/api/v3/depth", "1d", "4h", "1h", "5m"]);
    books.loadSnapshot({ updateId: 3, bids: [{ price: "100", quantity: "1" }], asks }, now + 20_000);
    expect(await service.detail(spotId, "15m")).toMatchObject({ book: { bestBid: "100", freshness: "fresh" } });
    expect(request).toHaveBeenCalledTimes(7);
    expect(service.cacheUsage().series).toBe(6);
  } finally { await service.close(); }
});

it("refreshes ranked minute evidence ahead of slower context without adding a request per turn", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const request = vi.fn<typeof fetch>(async (input) => {
    const interval = new URL(String(input)).searchParams.get("interval") as TerminalInterval;
    return Response.json(Array.from({ length: 90 }, (_, i) => {
      const time = marketCandleStart(Date.now(), interval, i - 90);
      const closeTime = marketCandleStart(Date.now(), interval, i - 89) - 1;
      return [time, "99", "101", "98", "100", "7", closeTime];
    }));
  });
  const service = new BinanceMarketIntelligence(catalogue, { publicReads: true, continuous: true, request, hasCapacity: () => true });
  const signal = new AbortController().signal;
  try {
    await service.strategyContext(spotId, "15m", signal, true);
    vi.setSystemTime(now + 1_000);
    await service.strategyContext(spotId, "15m", signal, true);
    vi.setSystemTime(now + 60_000);
    const view = await service.strategyContext(spotId, "15m", signal, true);
    expect(view.minute).toMatchObject({ freshness: "fresh", missingIntervals: 0 });
    expect(request.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("interval"))).toEqual(["1m", "1d", "1m"]);
  } finally { await service.close(); }
});

it("reuses a fresh catalogue ticker batch without duplicate product requests", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const request = vi.fn<typeof fetch>();
  const ticker = { observedAt: now, source: "cached" as const, freshness: "fresh" as const,
    price: "100", volume24hQuote: "23000000", change24hPercent: "1.1", spreadBps: "2" };
  const engine = new BinanceMarketIntelligence(catalogue, { request, publicReads: true, hasCapacity: () => true,
    sharedTickers: () => ({ at: now, rows: new Map([[base.symbol, ticker]]) }) });
  const screen = await engine.screen(catalogue(query, now), "all", true);
  expect(screen.rows.filter((row) => row.market?.price === "100")).toHaveLength(2);
  expect(request).not.toHaveBeenCalled();
});

it("uses the shared Futures mark and depth without requesting their REST endpoints again", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const symbol = "SOLUSDT", id = "binance:usdm:SOLUSDT";
  const futures = createBinanceCatalogue({ source: "cached", snapshot: { usdm: { observedAt: now, exchangeInfo: {
    symbols: [{ symbol, baseAsset: "SOL", quoteAsset: "USDT", marginAsset: "USDT", status: "TRADING", contractType: "PERPETUAL" }],
  } } } });
  const book = new OrderBook();
  book.loadSnapshot({ updateId: 1, bids, asks }, now);
  const request = vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/openInterest")) return Response.json({ symbol, time: now, openInterest: "15000" });
    if (!path.endsWith("/klines")) throw new Error(`Unexpected request ${path}`);
    const bar = candle("1m", -1, "100");
    return Response.json([[bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.closeTime]]);
  });
  const service = new BinanceMarketIntelligence(futures, { publicReads: true, request, sharedBook: () => book,
    hasCapacity: () => true, sharedFunding: () => ({ markPrice: "100", indexPrice: "99", fundingRate: "0.0001", nextFundingAt: now + 60_000, observedAt: now }) });
  try {
    expect(await service.detail(id, "1m")).toMatchObject({ book: { bestBid: "99" },
      derivatives: { markPrice: "100", indexPrice: "99", basisBps: "101.010101", fundingRate: "0.0001", openInterest: "15000", observedAt: now } });
    expect(request.mock.calls.map(([input]) => new URL(String(input)).pathname)).toEqual(["/fapi/v1/klines", "/fapi/v1/openInterest"]);
  } finally { await service.close(); }
});
it("uses the screened legal Futures quantity when the minimum lot is below minimum notional", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const symbol = "XAUTUSDT";
  const id = "binance:usdm:XAUTUSDT";
  const snapshot = { usdm: { observedAt: now, exchangeInfo: { symbols: [{
    symbol, baseAsset: "XAUT", quoteAsset: "USDT", marginAsset: "USDT", status: "TRADING", contractType: "PERPETUAL",
    orderTypes: ["MARKET"], filters: [{ filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "200000", tickSize: "0.01" },
      ...["LOT_SIZE", "MARKET_LOT_SIZE"].map((filterType) => ({ filterType, minQty: "0.001", maxQty: "200", stepSize: "0.001" })),
      { filterType: "MIN_NOTIONAL", notional: "5" }],
  }] } }, futuresCapital: { [symbol]: { observedAt: now, bookAt: now, markAt: now, tickerAt: now, nextFundingAt: now + 600_000,
    bid: "3590.19", ask: "3590.20", bidQty: "1", askQty: "1", mark: "3590.20", funding: "0.00005",
    quoteVolume: "23800000", high: "3599.20", low: "3555.71" } } };
  const catalogue = createBinanceCatalogue({ source: "cached", snapshot }, loadFuturesFees("standard-estimate"));
  const shared = new OrderBook();
  shared.loadSnapshot({ updateId: 1, bids: [{ price: "3590.19", quantity: "1" }],
    asks: [{ price: "3590.20", quantity: "1" }] }, now);
  const service = new BinanceMarketIntelligence(catalogue, { sharedBook: () => shared });
  try {
    expect(await service.detail(id, "1m")).toMatchObject({ book: { sampleQuantity: "0.002", freshness: "fresh" } });
    vi.setSystemTime(now + 300_001);
    expect(await service.detail(id, "1m")).toMatchObject({ book: { sampleQuantity: null, freshness: "stale" } });
  } finally { await service.close(); }
});

it("tracks forming candles, UTC weeks and calendar months in all timeframes", () => {
  for (const interval of TERMINAL_INTERVALS) {
    const view = summarizeCandles([candle(interval, -2, "100"), candle(interval, -1, "110"), candle(interval, 0, "90")],
      interval, now, now, "demo");
    expect(view).toMatchObject({ interval, forming: true, freshness: "fresh", missingIntervals: 0, trend: "up",
      movementPercent: "10.000000", volatilityPercent: "10.000000" });
  }
  expect(new Date(marketCandleStart(now, "1w")).getUTCDay()).toBe(1);
  expect(new Date(marketCandleStart(now, "1M", 1)).toISOString()).toBe("2027-01-01T00:00:00.000Z");
});

it("reports missing intervals, stale observations, invalid candle alignment and empty inputs", () => {
  const withGap = summarizeCandles([candle("1m", -2, "100"), candle("1m", 0, "110")], "1m", now, now, "cached");
  expect(withGap).toMatchObject({ missingIntervals: 1, freshness: "missing", trend: null, volatilityPercent: null });
  expect(summarizeCandles([candle("1m", -1, "100")], "1m", now, now - 40_000, "cached").freshness).toBe("stale");
  expect(summarizeCandles([{ ...candle("1m", -1, "100"), time: now - 3 }], "1m", now, now, "live").freshness).toBe("invalid");
  expect(summarizeCandles([], "1m", now, null, "unavailable").freshness).toBe("missing");
});

it("calculates midpoint spread, visible depth, imbalance and unfilled slippage conservatively", () => {
  const snapshot = { bids, asks, updateId: 1 };
  expect(summarizeBook(snapshot, now, now, "demo", "2")).toMatchObject({
    bestBid: "99", bestAsk: "101", spread: "2", spreadBps: "200.000000", bidDepth: "3", askDepth: "4",
    imbalance: "-0.142857", buySlippageBps: "49.504950", sellSlippageBps: "50.505051", liquidity: "sufficient",
  });
  expect(summarizeBook(snapshot, now, now, "cached", "4")).toMatchObject({ liquidity: "insufficient", sellSlippageBps: null });
  expect(summarizeBook(snapshot, now - 20_000, now, "cached", "2")).toMatchObject({ freshness: "stale", buySlippageBps: null });
  expect(summarizeBook({ ...snapshot, bids: asks, asks: bids }, now, now, "live", "2").freshness).toBe("invalid");
});

it("uses two independent product ticker batches, bounds selected reads and reuses the existing Spot book", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const shared = new OrderBook();
  shared.loadSnapshot({ updateId: 1, bids, asks }, now);
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const futures = url.pathname.startsWith("/fapi");
    if (url.pathname.endsWith("/ticker/24hr")) return Response.json([{ symbol: "LTCUSDC",
      lastPrice: futures ? "101" : "100", quoteVolume: "55", priceChangePercent: "-1.2", closeTime: now }]);
    if (url.pathname.endsWith("/depth")) return Response.json({ lastUpdateId: 2, T: Date.now(), bids: rawBids, asks: rawAsks });
    const bars = [-2, -1, 0].map((offset) => candle("1h", offset, "100"));
    return Response.json(bars.map((bar) => [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.closeTime]));
  });
  const service = new BinanceMarketIntelligence(catalogue, { publicReads: true, request: fetcher, hasCapacity: () => true,
    openPositions: () => [spotId], sharedBook: (row) => row.product === "spot" ? shared : undefined });
  const page = catalogue(query, now);
  expect((await service.screen(page, "all", false)).rows.every((row) => !row.market)).toBe(true);
  const first = await service.screen(page, "all", true);
  expect(first.rows.map((row) => [row.id, row.market?.price, row.market?.source])).toEqual([[spotId, "100", "live"], [futuresId, "101", "live"]]);
  const again = await service.screen(page, "all", true);
  expect(again.rows[0]?.market?.source).toBe("cached");
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(await service.detail(spotId, "1h")).toMatchObject({ openPosition: true, book: { source: "live", bestBid: "99" }, series: { freshness: "fresh" } });
  expect(fetcher).toHaveBeenCalledTimes(3);
  vi.setSystemTime(now + 1_100);
  expect(await service.detail(futuresId, "1h")).toMatchObject({ openPosition: false, id: futuresId, book: { bestAsk: "101" } });
  expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).pathname)).toEqual([
    "/api/v3/ticker/24hr", "/fapi/v1/ticker/24hr", "/api/v3/klines", "/fapi/v1/depth", "/fapi/v1/klines",
  ]);
  expect(String(fetcher.mock.calls[3]?.[0])).toContain("limit=20");
  expect(String(fetcher.mock.calls[4]?.[0])).toContain("limit=90");
  expect(await service.detail("binance:spot:UNKNOWN", "1h")).toBeNull();
  expect(marketDepthSelection([spotId, "binance:spot:SOLUSDT"], futuresId).has(futuresId)).toBe(false);
  await service.close();
});

it("coalesces concurrent REST refreshes and suppresses public work on limited hosts or in fixture mode", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  let finish!: (response: Response) => void;
  const fetcher = vi.fn<typeof fetch>(() => new Promise((resolve) => { finish = resolve; }));
  let capacity = false;
  const service = new BinanceMarketIntelligence(catalogue, { publicReads: true, request: fetcher, hasCapacity: () => capacity });
  expect(await service.detail(spotId, "1h")).toMatchObject({ book: { freshness: "missing" } });
  expect(fetcher).not.toHaveBeenCalled();
  capacity = true;
  const page = catalogue(query, now);
  const refresh = service.screen(page, "spot", true);
  const duplicate = service.screen(page, "spot", true);
  const competing = service.detail(futuresId, "1h");
  expect(fetcher).toHaveBeenCalledTimes(1);
  finish(Response.json([{ symbol: "LTCUSDC", lastPrice: "100", quoteVolume: "55", priceChangePercent: "0", closeTime: now }]));
  await Promise.all([refresh, duplicate, competing]);
  const demo = new BinanceMarketIntelligence(binanceCatalogueFixture, { publicReads: true, request: fetcher });
  expect(await demo.detail("binance:spot:SOLUSDT", "1M")).toMatchObject({ series: { source: "demo", freshness: "fresh" } });
  expect(fetcher).toHaveBeenCalledTimes(1);
  await service.close();
  await demo.close();
});

it("projects bounded public USDT Futures context and omits stale, malformed and Spot derivative fields", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const symbol = { ...base, symbol: "LTCUSDT", quoteAsset: "USDT" };
  const scoped = createBinanceCatalogue({ source: "cached", snapshot: {
    spot: { observedAt: now, exchangeInfo: { symbols: [symbol] } }, usdm: { observedAt: now, exchangeInfo: { symbols: [symbol] } },
  } });
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/premiumIndex")) return Response.json({ symbol: symbol.symbol, markPrice: "99", lastFundingRate: "-0.0001",
      nextFundingTime: now + 3_600_000, time: now });
    if (path.endsWith("/openInterest")) return Response.json({ symbol: symbol.symbol, openInterest: "50", time: now });
    if (path.endsWith("/depth")) return Response.json({ lastUpdateId: 2, bids: rawBids, asks: rawAsks });
    return Response.json([]);
  });
  const service = new BinanceMarketIntelligence(scoped, { publicReads: true, request: fetcher, hasCapacity: () => true });
  try {
    const future = "binance:usdm:LTCUSDT";
    expect((await service.detail(future, "1h"))?.derivatives).toEqual({ markPrice: "99", fundingRate: "-0.0001",
      nextFundingAt: now + 3_600_000, openInterest: "50", observedAt: now });
    expect((await service.detail(future, "1h"))?.derivatives?.observedAt).toBe(now);
    vi.setSystemTime(now + 2000);
    expect((await service.detail("binance:spot:LTCUSDT", "1h"))?.derivatives).toBeUndefined();
    const count = () => fetcher.mock.calls.filter(([input]) => /premiumIndex|openInterest/.test(String(input))).length;
    expect(count()).toBe(2);
    vi.setSystemTime(now + 60_100);
    expect((await service.detail(future, "1h"))?.derivatives).toBeUndefined();
    expect(count()).toBe(4);
  } finally { await service.close(); }
});

it("serves product-qualified demo intelligence through the existing terminal router", async () => {
  const app = buildApiApp();
  try {
    const endpoint = "/terminal/intelligence?id=binance%3Ausdm%3ASOLUSDT";
    expect((await app.inject(endpoint + "&interval=1M")).json()).toMatchObject({
      version: 1, id: "binance:usdm:SOLUSDT", series: { source: "demo", interval: "1M" }, book: { source: "demo" },
      structure: { id: "binance:usdm:SOLUSDT", interval: "1M", source: "demo", freshness: "fresh", status: "ready",
        sweeps: { confirmed: expect.arrayContaining([expect.objectContaining({ side: "upper", status: "confirmed" }),
          expect.objectContaining({ side: "lower", status: "confirmed" })]) },
        events: expect.arrayContaining([expect.objectContaining({ kind: "BOS", status: "confirmed" }),
          expect.objectContaining({ kind: "CHOCH", status: "confirmed" })]) },
    });
    expect((await app.inject(endpoint + "&interval=2m")).statusCode).toBe(400);
    const regime = await app.inject(endpoint + "&interval=1h&context=4h&highAtrBps=100&lowAtrBps=30");
    expect(regime.json()).toMatchObject({ regime: { thresholds: { highAtrBps: "100", lowAtrBps: "30" },
      primary: { interval: "1h", source: "demo", evidence: { emaSlopeBps: expect.any(String) } },
      context: { interval: "4h", source: "demo" } },
      structure: { interval: "1h", zones: { zones: expect.arrayContaining([expect.objectContaining({ kind: "fair-value-gap" })]) },
        context: { id: "binance:usdm:SOLUSDT", interval: "4h", source: "demo", zones: { settings: { minGapBps: 0 } } } } });
    expect((await app.inject(endpoint + "&interval=1h&context=5m")).statusCode).toBe(400);
    expect((await app.inject(endpoint + "&interval=1h&context=4h&context=1d")).statusCode).toBe(400);
    expect((await app.inject(endpoint + "&lowAtrBps=150&highAtrBps=150")).statusCode).toBe(400);
    expect((await app.inject(endpoint + "&interval=15m&swingLeft=3&swingRight=1&breakCloses=1")).json())
      .toMatchObject({ structure: { interval: "15m", settings: { swingLeft: 3, swingRight: 1, breakCloses: 1 } } });
    expect((await app.inject(endpoint + "&swingRight=9")).statusCode).toBe(400);
    expect((await app.inject(endpoint + "&breakCloses=2&breakCloses=3")).statusCode).toBe(400);
    expect((await app.inject(endpoint + "&sweepMinBps=100&sweepMinVolumeRatio=2")).json()).toMatchObject({
      structure: { sweeps: { settings: { minPenetrationBps: "100", minVolumeRatio: "2" }, confirmed: [],
        candidates: expect.arrayContaining([expect.objectContaining({ status: "rejected", reason: "penetration-below-minimum" })]) } },
    });
    expect((await app.inject(endpoint + "&sweepMinVolumeRatio=0")).statusCode).toBe(400);
    expect((await app.inject(endpoint + "&minGapBps=10&zoneExpiryBars=1&context=1d")).json()).toMatchObject({
      structure: { zones: { settings: { minGapBps: 10, zoneExpiryBars: 1 } },
        context: { interval: "1d", zones: { settings: { minGapBps: 10, zoneExpiryBars: 1 } } } },
    });
    expect((await app.inject(endpoint + "&blockLookback=0")).statusCode).toBe(400);
    expect((await app.inject("/terminal/intelligence?id=unknown")).statusCode).toBe(404);
    expect((await app.inject("/terminal/catalogue?q=SOL")).json().rows[0].market.source).toBe("demo");
  } finally { await app.close(); }
});

it("uses only same-product cached context, adds no retrieval and expires the overview", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const interval = url.searchParams.get("interval") as TerminalInterval;
    const futures = url.pathname.startsWith("/fapi");
    const bars = Array.from({ length: 24 }, (_, i) => {
      const bar = candle(interval, i - 24, futures ? "90" : "100");
      return [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.closeTime];
    });
    return Response.json(bars);
  });
  const charts = new BinanceChartData(fetcher);
  const signal = new AbortController().signal;
  await charts.get(base.symbol, "1h", now, signal, "spot", false);
  await charts.get(base.symbol, "4h", now, signal, "spot", false);
  await charts.get(base.symbol, "1h", now, signal, "usdm", false);
  const service = new BinanceMarketIntelligence(catalogue, { charts, request: fetcher, publicReads: false });
  try {
    expect(await service.detail(spotId, "1h", undefined, { context: "4h" })).toMatchObject({ regime: {
      primary: { id: spotId, evidence: { closedPrice: "100" } },
      context: { id: spotId, interval: "4h", evidence: { closedPrice: "100" } },
    }, structure: { id: spotId, source: "cached", context: { id: spotId, interval: "4h", source: "cached", freshness: "fresh" } } });
    expect(await service.detail(futuresId, "1h", undefined, { context: "4h" })).toMatchObject({ regime: {
      primary: { id: futuresId, evidence: { closedPrice: "90" } },
      context: { id: futuresId, interval: "4h", source: "unavailable", regime: "UNKNOWN" }, alignment: "unavailable",
    }, structure: { id: futuresId, source: "cached", context: { id: futuresId, interval: "4h", source: "unavailable",
      freshness: "missing", zones: { zones: [], range: null } } } });
    expect((await service.screen(catalogue(query, now), "all", false)).rows.map((row) => row.regime?.id)).toEqual([spotId, futuresId]);
    vi.setSystemTime(now + 30_000);
    expect((await service.screen(catalogue(query, now), "all", false)).rows.map((row) => row.regime?.reason))
      .toEqual(["stale-candles", "stale-candles"]);
    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally { await service.close(); }
});

it("preserves overlapping DEMO candles and their confirmed structure when a timeframe rolls", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const service = new BinanceMarketIntelligence(binanceCatalogueFixture);
  try {
    const first = (await service.detail("binance:spot:SOLUSDT", "1h"))!;
    vi.setSystemTime(now + 3_600_000);
    const next = (await service.detail("binance:spot:SOLUSDT", "1h"))!;
    expect(next.series.candles.slice(0, -1)).toEqual(first.series.candles.slice(1));
    const retained = next.structure!.events.filter((event) => event.confirmedAt <= now && "direction" in event);
    expect(retained.length).toBeGreaterThan(1);
    expect(first.structure!.events).toEqual(expect.arrayContaining(retained));
    const retainedSweeps = next.structure!.sweeps!.confirmed.filter((event) => event.confirmedAt <= now);
    expect(retainedSweeps.length).toBeGreaterThan(1);
    expect(first.structure!.sweeps!.confirmed).toEqual(expect.arrayContaining(retainedSweeps));
  } finally { await service.close(); }
});
