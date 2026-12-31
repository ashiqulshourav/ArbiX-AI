import { setImmediate } from "node:timers/promises";
import { mkdtempSync, readFileSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import { expect, it, vi } from "vitest";
import { buildApiApp } from "../api/app.js";
import { binanceCatalogueFixture } from "../market/binance-catalogue-fixture.js";
import { BinanceMarketIntelligence } from "../market/binance-market-intelligence.js";
import { summarizeCandles } from "../market/market-features.js";
import { backtest } from "./backtest.js";
import { NewsEvidence, parseNewsSources } from "./news-evidence.js";
import { parseReplayDatasets } from "./replay-input.js";
import { ResearchWorkspace } from "./research-workspace.js";
import { relevantNews, type StrategyFrame } from "./strategy-evidence.js";
import { globalNewsSources } from "./global-news-registry.js";
import { observeNewsReaction } from "./news-reaction.js";
import { explainSetup, reviewPositionStructure, reviewProtection } from "./unified-decision.js";
import { continueStrategy, evaluateStrategy, researchStrategies } from "./strategies.js";
import { loadFuturesFees } from "../config/futures-fees.js";
import { guardedSpotCatalogue } from "./guarded-spot-catalogue.js";
import { openSpotPaperDatabase } from "../spot/spot-paper-ledger.js";
import type { PaperDecisionCapture } from "../portfolio/paper-decision-timeline.js";
import { priceAction, type PriceActionEvidence } from "./price-action.js";
import { invalidatesNews, replayDetail } from "./strategy-evidence.js";
import type { BinanceCatalogueInstrument, BinanceCataloguePage, MarketIntelligence, ResearchNewsEvent, TerminalInterval, TerminalPosition } from "@arbix/shared-types";

const start = Date.UTC(2026, 0, 1, 12);
const id = "binance:spot:BTCUSDT";
const future = "binance:usdm:BTCUSDT";
const number = (value: number | string) => new Decimal(value);
const frame: StrategyFrame = { id, interval: "1m", at: start, confirmedAt: start - 1, price: number(100), sma: number(99),
  ema: number(99), rsi: number(62), slope: number(5), atrBps: number(150), volume: number(1.2),
  changeBps: number(100), rangeHigh: number(99), rangeLow: number(94), regime: "BULLISH_TREND",
  higher: "unavailable", higherDirection: null, structure: "bullish", smcSide: "bullish", smcEvidence: "BOS", dealingLocation: "discount",
  book: { bid: number("99.9"), ask: number(100), spread: number(10), imbalance: number("0.4"), bidDepth: number(10), askDepth: number(5) },
  news: [], validUntil: start + 1000 };

it("reuses scoped Spot preflight rules for the guarded executor without another metadata request", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arbix-guarded-rules-"));
  const metadata = { symbols: [{ symbol: "ETHUSDT", status: "TRADING", baseAsset: "ETH", quoteAsset: "USDT",
    orderTypes: ["MARKET"], isSpotTradingAllowed: true, filters: [
      { filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "1000000", tickSize: "0.01" },
      { filterType: "LOT_SIZE", minQty: "0.001", maxQty: "100", stepSize: "0.001" },
      { filterType: "MARKET_LOT_SIZE", minQty: "0", maxQty: "100", stepSize: "0" },
      { filterType: "MIN_NOTIONAL", minNotional: "5", applyToMarket: true },
    ] }] };
  const request = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/exchangeInfo")) return Response.json(metadata);
    if (url.pathname.endsWith("/ticker/24hr")) return Response.json([{ symbol: "ETHUSDT", quoteVolume: "20000000", closeTime: Date.now() }]);
    if (url.pathname.endsWith("/depth")) return Response.json({ lastUpdateId: 1, bids: [["1999.9", "1"]], asks: [["2000", "1"]] });
    throw new Error("Unexpected endpoint.");
  });
  const market = guardedSpotCatalogue(dir, request, "ETHUSDT");
  try {
    await market.prepare(new AbortController().signal);
    expect(market.catalogue.isEligible("binance:spot:ETHUSDT")).toBe(true);
    expect(market.catalogue.isEligible("binance:spot:BTCUSDT")).toBe(false);
    expect(await market.discover()).toMatchObject([{ symbol: "ETH/USDT", quantityStepSize: "0.001", minNotional: "5" }]);
    expect(request.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual(["/api/v3/exchangeInfo", "/api/v3/ticker/24hr", "/api/v3/depth"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
it("evaluates the six fixed rule families with real market fields and independent product directions", () => {
  const baseline = researchStrategies.filter((rule) => !rule.researchOnly);
  expect(baseline).toHaveLength(6);
  expect(researchStrategies.find(({ id: key }) => key === "momentum-surge")).toMatchObject({ researchOnly: true, version: "1" });
  for (const { id: strategy } of baseline) {
    const input: StrategyFrame = strategy === "mean-reversion"
      ? { ...frame, rsi: number(29), regime: "SIDEWAYS", sma: number(101) } : frame;
    expect(evaluateStrategy(strategy, id, "1m", start, input)).toMatchObject({
      decision: "conditional", side: "BUY", rank: null, confirmedAt: start - 1,
    });
  }
  const down: StrategyFrame = { ...frame, sma: number(101), ema: number(101), slope: number(-5), regime: "BEARISH_TREND",
    changeBps: number(-100), rsi: number(30), structure: "bearish", smcSide: "bearish", dealingLocation: "premium",
    rangeLow: number(101), book: { ...frame.book, imbalance: number(-0.4) } };
  expect(evaluateStrategy("trend-following", id, "1m", start, down)).toMatchObject({ side: "SELL", stop: null, target: null });
  expect(evaluateStrategy("trend-following", future, "1m", start, { ...down, id: future })).toMatchObject({
    side: "SHORT", stop: expect.any(String), target: expect.any(String),
  });
  expect(evaluateStrategy("trend-following", future, "1m", start, frame).decision).toBe("abstain");
  expect(evaluateStrategy("trend-following", id, "1m", start + 1000, frame).decision).toBe("abstain");
  expect(evaluateStrategy("trend-following", id, "1m", start - 1, frame).decision).toBe("abstain");
  expect(continueStrategy("trend-following", down, 1)).toBe("exit");
});

it("ranks using held-out expectancy and downside while verified news can only block a technical setup", () => {
  const long = { trades: 12, expectancy: "0.1", drawdown: "0.5", unresolved: false };
  const short = { trades: 20, expectancy: "0.4", drawdown: "0.25", unresolved: false };
  expect(evaluateStrategy("trend-following", id, "1m", start, frame, { long, short })).toMatchObject({ expectedNet: "0.1", rank: "0.20000000" });
  expect(evaluateStrategy("trend-following", id, "1m", start, frame, { long: { ...long, unresolved: true }, short }).rank).toBeNull();
  const news: ResearchNewsEvent[] = [{ id: "news", title: "Test receipt", url: "https://example.com/news", source: "Mock publisher", kind: "announcement",
    speaker: null, publishedAt: start - 1000, availableAt: start, instruments: [id], relevance: "direct" as const,
    sentiment: "negative" as const, uncertainty: "low" as const }];
  expect(evaluateStrategy("trend-following", id, "1m", start, { ...frame, news }).reason).toMatch(/adverse/);
  expect(evaluateStrategy("trend-following", id, "1m", start, { ...frame, news: [{ ...news[0]!, sentiment: "positive" }],
    regime: "SIDEWAYS" }).decision).toBe("abstain");
  const old = Array.from({ length: 8 }, (_, i) => ({ ...news[0]!, id: String(i), availableAt: start - 900 + i, sentiment: null }));
  expect(relevantNews([...old, news[0]!, { ...news[0]!, id: "future", availableAt: start + 1 }], id, start)
    .map((event) => event.id)).toEqual(["news", "7", "6", "5", "4", "3", "2", "1"]);
});

it("evaluates the experimental breakout version independently and leaves the operational registry fixed", () => {
  const narrow = { ...frame, rangeHigh: number("99.9") };
  expect(evaluateStrategy("breakout", id, "1m", start, narrow)).toMatchObject({ version: "1", side: "BUY" });
  expect(evaluateStrategy("breakout", id, "1m", start, narrow, undefined, "2")).toMatchObject({ version: "2", decision: "abstain" });
  expect(evaluateStrategy("breakout", id, "1m", start, frame, undefined, "2")).toMatchObject({ version: "2", side: "BUY" });
  expect(researchStrategies.find(({ id }) => id === "breakout")?.version).toBe("1");
});

it("explains modeled net economics and gives monotone paper protection advice from fresh same-product evidence", () => {
  const first = binanceCatalogueFixture({ product: "spot", eligibility: "all", search: "", page: 1 }).rows[0]!;
  const instrument = { ...first, id: id as typeof id, fee: { buyTaker: "0.001", sellTaker: "0.001", source: "test estimate" }, rules: { ...first.rules,
    quantityStep: "0.01", marketQuantityStep: "0.01", minQuantity: "0.01", marketMinQuantity: "0.01", marketMinNotional: "10" } };
  const detail = { id, series: { source: "live" }, book: { freshness: "fresh", sampleQuantity: "0.19",
    buySlippageBps: "1", sellSlippageBps: "1" } } as unknown as MarketIntelligence;
  const signal = evaluateStrategy("breakout", id, "1m", start, frame);
  const analysis = explainSetup(signal, frame, detail, instrument);
  expect(analysis.scenarios.map(({ side, state }) => [side, state])).toEqual([["BUY", "conditional"], ["SELL", "wait"]]);
  expect(analysis.economics).toMatchObject({ quantity: "0.19", targetNet: "0.4060073368", stopRisk: "0.2771036684" });
  const derivatives = { markPrice: "100", indexPrice: "99", basisBps: "101.010101", openInterest: "50", fundingRate: "0.0001", observedAt: start, nextFundingAt: start + 60_000 };
  expect(explainSetup({ ...signal, side: "LONG", instrumentId: future }, { ...frame, id: future }, { ...detail, derivatives },
    { ...instrument, product: "usdm" }).economics).toBeNull();
  const selected = loadFuturesFees("standard-estimate")("BTCUSDT", start);
  const futuresSignal = { ...signal, side: "LONG", instrumentId: future } as const;
  const usdm = { ...instrument, id: future as typeof future, product: "usdm" as const, symbol: "BTCUSDT", fee: null };
  const futuresDetail = { ...detail, id: future as typeof future, derivatives };
  const analyzed = explainSetup(futuresSignal, { ...frame, id: future }, futuresDetail, usdm, [],
    { fee: selected, fundingInterval: 3_600_000 });
  expect(analyzed.structure).toContain("Futures mark–index basis 101.010101 bps.");
  expect(analyzed.scenarios.map(({ side, state }) => [side, state])).toEqual([["LONG", "conditional"], ["SHORT", "wait"]]);
  expect(explainSetup({ ...signal, instrumentId: future }, null, futuresDetail, usdm, [], { fee: selected }).scenarios
    .map(({ state }) => state)).toEqual(["wait", "wait"]);
  const funding = analyzed.economics;
  expect(funding).toMatchObject({ futuresFee: { kind: "standard-estimate", taker: "0.0005" }, adverseFunding: "0.0019456" });
  const outside = explainSetup(futuresSignal, { ...frame, id: future },
    { ...futuresDetail, derivatives: { ...derivatives, nextFundingAt: start + 3_600_000 } }, usdm, [], { fee: selected }).economics;
  expect(new Decimal(outside!.targetNet).minus(funding!.targetNet).toFixed()).toBe(funding!.adverseFunding);
  const position: TerminalPosition = { id: "paper-test", instrumentId: id, product: "spot", symbol: "BTCUSDT", side: "LONG",
    entry: "100", mark: "105", quantity: "0.19", exposure: "19.95", unrealizedPnl: "0.95", stopLoss: "98", takeProfit: "110",
    liquidationPrice: null, freshness: "fresh", paper: { costBasis: "19", realizedPnl: "0", fees: "0.019", strategy: "breakout",
      state: "open", enteredAt: start - 60_000, exitedAt: null, detail: null } };
  const holding = { ...frame, rangeLow: number(102), rangeHigh: number(108), book: { ...frame.book, bid: number(105) } };
  expect(reviewProtection(position, holding, "0.01", start)).toMatchObject({ stop: "101.25", target: "107.25", expiresAt: frame.validUntil });
  expect(reviewProtection(position, { ...holding, structure: "bearish" }, "0.01", start)).toMatchObject({ stop: null, target: null });
  expect(reviewProtection(position, { ...holding, id: future }, "0.01", start)).toBeUndefined();
  expect(reviewProtection(position, holding, "0.01", frame.validUntil)).toBeUndefined();
});

it("requires causal SMC and higher-timeframe evidence for a managed structure exit or trail", () => {
  const position: TerminalPosition = { id: "paper-test", instrumentId: id, product: "spot", symbol: "BTCUSDT", side: "LONG",
    entry: "100", mark: "105", quantity: "0.12", exposure: "12.6", unrealizedPnl: "0.6", stopLoss: "100.5", takeProfit: "110",
    liquidationPrice: null, freshness: "fresh", paper: { costBasis: "12", realizedPnl: "0", fees: "0.012", strategy: "breakout",
      state: "open", enteredAt: start - 60_000, exitedAt: null, detail: null } };
  const primary: PriceActionEvidence = { interval: "15m", confirmedAt: start, direction: "bearish", support: "102", resistance: "108",
    supportLine: null, resistanceLine: null, pattern: "bearish reversal", previousDay: null, zones: [],
    breakout: { kind: "CHOCH", status: "confirmed", priorDirection: "bullish", direction: "bearish", closedCount: 2,
      confirmedAt: start, eventTime: start - 900_000, price: "101",
      reference: { kind: "SWING_LOW", status: "confirmed", price: "102", eventTime: start - 3_600_000, confirmedAt: start - 1_800_000 } } };
  const higher = { ...primary, interval: "1h", breakout: undefined } as const;
  const current = { ...frame, interval: "15m" as const, confirmedAt: start, rangeLow: number(102), rangeHigh: number(108),
    book: { ...frame.book, bid: number(105) } };
  const review = (evidence: readonly PriceActionEvidence[], data = current, at = start) =>
    reviewPositionStructure(position, data, evidence, "0.01", "98", at);
  expect(review([primary, higher])).toMatchObject({ exit: true, trail: null });
  expect(review([primary, { ...higher, direction: "bullish" }])).toMatchObject({ exit: false });
  expect(review([{ ...primary, breakout: { ...primary.breakout!, confirmedAt: start + 1 } }, higher]).exit).toBe(false);
  expect(review([{ ...primary, breakout: { ...primary.breakout!, confirmedAt: start - 60_000 } }, higher]).exit).toBe(false);
  expect(review([primary, { ...higher, confirmedAt: start - 3_600_000 }])).toMatchObject({ key: "unavailable", exit: false });
  expect(review([primary, higher], { ...current, id: future }).key).toBe("unavailable");
  expect(review([primary, higher], current, current.validUntil).key).toBe("unavailable");
  expect(review([{ ...primary, direction: "bullish", breakout: undefined }, { ...higher, direction: "bullish" }]))
    .toMatchObject({ exit: false, trail: "101.25" });
});

it("bounds Global Crypto & Technology news acquisition and measures contiguous observed reactions without assigning cause", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(start);
  try {
    expect(() => globalNewsSources({ sources: ["vitalik"] })).toThrow(/absolute/);
    const [source] = parseNewsSources(globalNewsSources({ sources: ["sec"] }));
    const publishedAt = start - 8 * 60_000;
    const makeItem = (title: string, url: string) => `<item><title>${title}</title><link>${url}</link><pubDate>${new Date(publishedAt).toUTCString()}</pubDate></item>`;
    const body = `<rss><channel>${makeItem("Bitcoin policy update", "https://www.sec.gov/news/a?tracking=x")}
      ${makeItem("Bitcoin policy update", "https://www.sec.gov/news/b")}${makeItem("Bitcoiner press release", "https://www.sec.gov/news/c")}
      ${makeItem("Bitcoin elsewhere", "https://evil.example/news/a")}</channel></rss>`;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(body, { headers: { etag: '"revision-1"' } }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));
    const news = new NewsEvidence([source!], fetcher);
    const cancel = new AbortController().signal;
    await news.refresh(cancel, false);
    expect(fetcher).not.toHaveBeenCalled();
    await news.refresh(cancel, true);
    await news.refresh(cancel, true, start + 1000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const events = news.view(start).events;
    expect(events).toMatchObject([{ url: "https://www.sec.gov/news/a", sentiment: null, provenance: { authenticity: "first-party", likelyImpact: null } }]);
    expect(news.view(start).sources[0]?.reason).toMatch(/invalid/);
    const bars = Array.from({ length: 6 }, (_, step) => ({ time: publishedAt + (step - 1) * 60_000,
      closeTime: publishedAt + step * 60_000 - 1, open: "100", high: "101", low: "100", close: step === 5 ? "101" : "100", volume: "1" }));
    const detail = { id, series: summarizeCandles(bars, "1m", start, start, "cached") } satisfies Pick<MarketIntelligence, "id" | "series">;
    news.observe(detail, start);
    news.observe(detail, start);
    expect(news.view(start).events[0]?.reactions).toMatchObject([{ instrumentId: id, returnBps: "100", sampledAt: start }]);
    expect(observeNewsReaction(events[0]!, { ...detail, series: { ...detail.series, source: "demo" } }, start)).toBeNull();
    expect(observeNewsReaction(events[0]!, { ...detail, series: { ...detail.series, candles: bars.slice(1) } }, start)).toBeNull();
    expect(observeNewsReaction(events[0]!, detail, start - 1)).toBeNull();
    await news.refresh(cancel, true, start + 300_000);
    expect(new Headers(fetcher.mock.calls[1]?.[1]?.headers).get("If-None-Match")).toBe('"revision-1"');
  } finally { vi.useRealTimers(); }
});

it("keeps previous-day levels causal and rejects a gap in the price-action baseline", () => {
  const day = 86_400_000, today = Math.floor(start / day) * day;
  const bars = Array.from({ length: 9 }, (_, i) => ({ time: today + (i - 8) * day,
    closeTime: today + (i - 7) * day - 1, open: "101", high: i === 8 ? "900" : `${107 + i}`, low: "100", close: "105", volume: "10" }));
  const series = summarizeCandles(bars, "1d", start, start, "live");
  expect(priceAction(id, series, start)).toMatchObject({ interval: "1d", confirmedAt: today,
    previousDay: { high: "114", low: "100", close: "105", time: today - day } });
  expect(priceAction(id, { ...series, candles: bars.filter((_, i) => i !== 6) }, start)).toBeNull();
  expect(priceAction(id, { ...series, observedAt: start + 1 }, start)).toBeNull();
  expect(priceAction(id, { ...series, source: "demo" }, start)).toBeNull();
});

it("requires causal multi-timeframe evidence in the actual continuous guarded scanner", async () => {
  const template = binanceCatalogueFixture({ product: "spot", eligibility: "all", search: "", page: 1 }).rows[0]!;
  const row: BinanceCatalogueInstrument = { ...template, id, symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", reasons: [],
    fee: { source: "Fixture fee", buyTaker: "0.001", sellTaker: "0.001" }, rules: { ...template.rules,
      quantityStep: "0.001", marketQuantityStep: "0.001", minQuantity: "0.001", marketMinQuantity: "0.001",
      maxQuantity: "100", marketMaxQuantity: "100", marketMinNotional: "5", marketMaxNotional: null, priceTick: "0.01" } };
  const catalogue = Object.assign(() => ({ source: "cached" as const, rows: [row], total: 1, page: 1, ignoredRows: 0, observedAt: { spot: start, usdm: null } }),
    { source: "cached" as const, find: () => row, isEligible: () => true });
  const bars = (interval: number) => Array.from({ length: 48 }, (_, index) => {
    const time = start - (48 - index) * interval;
    const close = new Decimal("100").plus(index * 0.1);
    return { time, closeTime: time + interval - 1, open: close.minus("0.02").toFixed(), close: close.toFixed(),
      low: close.minus("0.03").toFixed(), high: close.plus("0.01").toFixed(), volume: index === 47 ? "120" : "100" };
  });
  let now = start;
  let running = false;
  let higher = false;
  const controller = new AbortController();
  const market = { screen: async (page: BinanceCataloguePage) => page,
    detail: vi.fn(async (_id: string, interval: TerminalInterval) => ({ ...replayDetail(id, interval, bars(900_000), {
      observedAt: now, source: "live", freshness: "fresh", bestBid: "104.69", bestAsk: "104.7", spread: "0.01", spreadBps: "1",
      bidDepth: "5", askDepth: "5", imbalance: "0", sampleQuantity: "0.1", buySlippageBps: "0", sellSlippageBps: "0", liquidity: "sufficient",
    }, now), version: 1 as const, ticker: null, openPosition: false })),
    strategyContext: vi.fn(async () => ({ frames: higher ? [priceAction(id, summarizeCandles(bars(3_600_000), "1h", now, now, "cached"), now)!] : [] })),
  };
  const workspace = new ResearchWorkspace({ interactive: true, catalogue, market, clock: () => now, prioritized: () => [id],
    continuous: { experimental: true, open: () => [], signal: () => running ? controller.signal : undefined } });
  try {
    await workspace.screen();
    expect(market.detail).not.toHaveBeenCalled();
    running = true;
    await workspace.screen();
    expect(workspace.guardedSignal(id, now)).toBeUndefined();
    higher = true; now += 5_000;
    await workspace.screen();
    const signal = workspace.guardedSignal(id, now)!;
    expect(signal).toMatchObject({ interval: "15m", side: "BUY", confirmedAt: start, analysis: { source: "recorded" } });
    expect(signal.analysis?.structure.some((item) => item.startsWith("1h ·"))).toBe(true);
    expect(workspace.integratedSpotEntries(id, now)).toHaveLength(1);
    expect(workspace.entryEvidence(id, "15m", now, start)).toMatchObject({ frameObservedAt: now, bookAt: now,
      technical: { confirmedAt: start, volume: expect.any(Decimal) }, timeframes: expect.arrayContaining([expect.objectContaining({ interval: "1h" })]), news: [] });
    expect(workspace.entryEvidence(id, "15m", now, start - 1)).toBeNull();
    expect(workspace.entryEvidence(future, "15m", now, start)).toBeNull();
    expect(workspace.guardedSignal(id, now + 15_001)).toBeUndefined();
  } finally { await workspace.close(); }
});

it("persists attributed news and measured windows, and only uses adverse reactions after confirmation", async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(start);
  const dir = mkdtempSync(join(tmpdir(), "arbix-continuous-news-"));
  let db = openSpotPaperDatabase(join(dir, "news-fixture.sqlite"), "integrated");
  const [source] = parseNewsSources(globalNewsSources({ sources: ["sec"] }));
  const publishedAt = start - 65 * 60_000;
  const fetcher = vi.fn<typeof fetch>(async () => new Response(`<rss><channel><item><title>Bitcoin policy update</title>
    <link>https://www.sec.gov/news/bitcoin-policy</link><pubDate>${new Date(publishedAt).toUTCString()}</pubDate></item></channel></rss>`));
  try {
    const sources = new NewsEvidence([source!], fetcher, undefined, db);
    await sources.refresh(new AbortController().signal, true, start, 1);
    const bars = Array.from({ length: 85 }, (_, index) => {
      const time = publishedAt + (index - 20) * 60_000;
      return { time, closeTime: time + 59_999, open: "100", high: "100", low: "98", close: time < publishedAt ? "100" : "98",
        volume: time < publishedAt ? "10" : "20" };
    });
    const series = summarizeCandles(bars, "1m", start, start, "cached");
    sources.observe({ id, series }, start);
    sources.flush();
    expect(sources.view(start).events[0]?.reactions?.map(({ minutes }) => minutes)).toEqual([1, 5, 15, 60]);
    expect(sources.view(start).events[0]?.reactions?.[0]).toMatchObject({ returnBps: "-200", realizedVolatilityBps: "200", volumeChangePercent: "100" });
    expect(sources.view(start).events[0]?.reactions?.at(-1)?.volumeChangePercent).toBeNull();
    db.close(); db = openSpotPaperDatabase(join(dir, "news-fixture.sqlite"), "integrated");
    const restored = new NewsEvidence([source!], fetcher, undefined, db);
    expect(restored.view(start).events).toEqual(sources.view(start).events);
    expect(restored.forDecision(id, start - 1)).toEqual([]);
    const [event] = restored.forDecision(id, start);
    const reaction = event!.reactions![0]!;
    const current = { ...event!, reactions: [{ ...reaction, beforeAt: start - 120_001, throughAt: start - 60_001 }] };
    expect(invalidatesNews({ ...frame, at: start - 1, news: [current] }, 1)).toBe(false);
    expect(invalidatesNews({ ...frame, at: start, news: [current] }, 1)).toBe(true);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); vi.useRealTimers(); }
});

it("piggybacks the bounded news refresh only on an opted-in manual dashboard screen", async () => {
  const market = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const base = { interactive: true, catalogue: binanceCatalogueFixture, market };
  const research = new ResearchWorkspace({ ...base, refreshNewsOnScreen: true });
  const defaults = new ResearchWorkspace(base);
  const refresh = vi.spyOn(research, "refreshNews").mockResolvedValue(undefined);
  const defaultRefresh = vi.spyOn(defaults, "refreshNews").mockResolvedValue(undefined);
  const screen = vi.spyOn(research, "screen").mockResolvedValue(undefined);
  vi.spyOn(defaults, "screen").mockResolvedValue(undefined);
  try {
    await research.screen();
    expect(refresh).not.toHaveBeenCalled();
    await research.screenFromDashboard();
    await defaults.screenFromDashboard();
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen).toHaveBeenCalledTimes(2);
    expect(defaultRefresh).not.toHaveBeenCalled();
  } finally { await research.close(); await defaults.close(); await market.close(); }
});

it("traverses every eligible catalogue row with bounded detail and preserves open-position priority", async () => {
  const template = binanceCatalogueFixture({ product: "spot", eligibility: "all", search: "", page: 1 }).rows[0]!;
  const rows = Array.from({ length: 27 }, (_, i) => ({ ...template, product: "spot" as const, id: `binance:spot:T${i}USDT` as const,
    symbol: `T${i}USDT`, quoteAsset: "USDT", reasons: [] }));
  const catalogue = Object.assign(({ page }: { page: number }): BinanceCataloguePage => ({
    source: "cached", page, total: rows.length, observedAt: { spot: start, usdm: null }, ignoredRows: 0,
    rows: rows.slice((page - 1) * 25, page * 25),
  }), { source: "cached" as const, find: (id: string) => rows.find((row) => row.id === id),
    isEligible: (id: string) => rows.some((row) => row.id === id) });
  const detail = vi.fn(async (_id: string) => null);
  let at = start;
  const workspace = new ResearchWorkspace({ interactive: true, catalogue, market: { detail, screen: async (page) => page },
    clock: () => at, prioritized: () => [rows[0]!.id, rows[26]!.id] });
  try {
    for (let i = 0; i < 42; i++) {
      at += 1000;
      await workspace.screen();
      expect(workspace.snapshot().screen?.detailed).toBeLessThanOrEqual(2);
    }
    expect(new Set(detail.mock.calls.map(([id]) => id))).toEqual(new Set(rows.map((row) => row.id)));
    expect(workspace.isEligible(rows[0]!.id)).toBe(true);
    expect(workspace.isEligible("binance:usdm:T0USDT")).toBe(false);
    expect(detail.mock.calls[0]?.[0]).toBe(rows[0]!.id);
    expect(detail.mock.calls[1]?.[0]).toBe(rows[26]!.id);
  } finally { await workspace.close(); }
});

it("shares a broad screen page while alternating enrolled detail with the shortlist and preferring open exposure", async () => {
  const query = { product: "spot", eligibility: "all", search: "", page: 1 } as const;
  const base = binanceCatalogueFixture(query);
  const template = base.rows[0]!;
  const spot = { ...template, id: "binance:spot:BTCUSDT" as const, symbol: "BTCUSDT", quoteAsset: "USDT" };
  const futureId = "binance:usdm:XAUTUSDT" as const;
  const rows = [spot, { ...template, quoteAsset: "USDT", id: futureId, product: "usdm" as const, contractType: "PERPETUAL", marginAsset: "USDT" },
    { ...spot, id: "binance:spot:SOLUSDT" as const, symbol: "SOLUSDT" },
    { ...spot, id: "binance:spot:XRPUSDT" as const, symbol: "XRPUSDT" }];
  const result = { ...base, rows, total: rows.length };
  const catalogue = Object.assign(() => result, { source: "cached" as const, find: (id: string) => rows.find((row) => row.id === id),
    isEligible: (id: string) => rows.some((row) => row.id === id) });
  const market = { detail: vi.fn(async (_id: string) => null), screen: vi.fn(async () => result) };
  let now = start;
  let held: typeof spot | undefined;
  const workspace = new ResearchWorkspace({ interactive: true, catalogue, market, clock: () => now,
    prioritized: () => [spot.id, futureId], guardedIntegrated: new Set([spot.id, futureId]),
    guardedOpenPositions: () => held ? [held.id] : [] });
  try {
    const tick = async () => { now += 5_000; await workspace.screen(); };
    await tick(); await tick(); await tick();
    expect(market.screen).toHaveBeenCalledOnce();
    expect(market.detail.mock.calls.map(([id]) => id)).toEqual([spot.id, futureId, "binance:spot:XRPUSDT"]);
    held = spot;
    await tick();
    expect(market.detail.mock.calls[3]?.[0]).toBe(spot.id);
    expect(workspace.snapshot().screen?.detailed).toBe(1);
  } finally { await workspace.close(); }
});

it("removes guarded decision levels immediately on drain or earlier market evidence expiry", async () => {
  let now = start;
  let running = true;
  const decision = { ...evaluateStrategy("breakout", id, "1m", start, frame), expiresAt: frame.validUntil };
  const intelligence = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const fixture = binanceCatalogueFixture({ product: "spot", eligibility: "all", search: "", page: 1 }).rows[0]!;
  const detail = await intelligence.detail(fixture.id, "1m");
  expect(detail).toBeTruthy();
  const workspace = new ResearchWorkspace({ interactive: true, catalogue: binanceCatalogueFixture, guardedSpot: true,
    guardedSessionRunning: () => running, clock: () => now,
    market: { detail: async () => detail, screen: async (page) => page } });
  vi.spyOn(workspace, "observe").mockReturnValue([decision]);
  try {
    await workspace.screen();
    expect(workspace.snapshot().screen?.signals[0]).toMatchObject({ decision: "conditional", entry: "100" });
    running = false;
    expect(workspace.snapshot().screen?.signals[0]).toMatchObject({ decision: "abstain", side: null, entry: null, stop: null, target: null });
    running = true;
    now = frame.validUntil;
    expect(workspace.home().signals[0]).toMatchObject({ decision: "abstain", reason: "Detailed evidence expired.", entry: null });
  } finally { await workspace.close(); }
});

it("continues bounded enrolled and broad candidate analysis alongside guarded open positions", async () => {
  const base = binanceCatalogueFixture({ product: "spot", eligibility: "all", search: "", page: 1 });
  const rows = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT"].map((symbol) => ({ ...base.rows[0]!,
    id: `binance:spot:${symbol}` as const, symbol, quoteAsset: "USDT" }));
  const result = { ...base, rows, total: rows.length };
  const catalogue = Object.assign(() => result, { source: "cached" as const, find: (id: string) => rows.find((row) => row.id === id),
    isEligible: (id: string) => rows.some((row) => row.id === id) });
  const market = { detail: vi.fn(async (_id: string) => null), screen: vi.fn(async () => result) };
  const held = rows.slice(0, 2).map(({ id }) => id);
  let now = start;
  const workspace = new ResearchWorkspace({ interactive: true, catalogue, market, clock: () => now,
    prioritized: () => [...held, "binance:spot:SOLUSDT"], continuous: { experimental: true, open: () => held } });
  try {
    for (let i = 0; i < 12; i++) { now += 5_000; await workspace.screen(); }
    const observed = market.detail.mock.calls.map(([id]) => id);
    expect(observed).toHaveLength(12);
    expect(observed.filter((id) => held.includes(id as typeof held[number]))).toHaveLength(8);
    expect(observed).toEqual(expect.arrayContaining(rows.map(({ id }) => id)));
  } finally { await workspace.close(); }
});

it("captures the screened instruments and all six abstentions when recorded books are stale", async () => {
  const query = { product: "spot" as const, eligibility: "all" as const, search: "", page: 1 };
  const page = binanceCatalogueFixture(query);
  const instrument = page.rows.find(({ quoteAsset }) => quoteAsset === "USDT")!;
  const fixtureMarket = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const detail = (await fixtureMarket.detail(instrument.id, "15m"))!;
  const recorded: MarketIntelligence = { ...detail, book: { ...detail.book, source: "cached", freshness: "stale" },
    series: { ...detail.series, source: "cached" } };
  const capture = vi.fn((_items: readonly PaperDecisionCapture[]) => {});
  const workspace = new ResearchWorkspace({ interactive: true, catalogue: binanceCatalogueFixture, clock: () => start,
    market: { detail: async () => recorded, screen: async () => ({ ...page, rows: [instrument], total: 1 }) },
    continuous: { open: () => [], experimental: true, timeline: capture } });
  try {
    await workspace.screen();
    const events = capture.mock.calls.flatMap(([batch]) => batch);
    expect(events.find(({ kind }) => kind === "screen")).toMatchObject({ scope: [instrument.id] });
    const decisions = events.filter(({ kind }) => kind === "strategy");
    expect(decisions.map(({ strategy }) => strategy)).toEqual(researchStrategies.map(({ id }) => `${id}@1`));
    expect(decisions.every(({ summary }) => summary.startsWith("abstain:") && summary.includes("unavailable"))).toBe(true);
  } finally { await workspace.close(); }
});

function tape(product = id, count = 108) {
  const offsets = [0, 0.3, 0.6, 1.2, 1.05, 2.2, 3.3, 3.5];
  const funding = product === future;
  const bars = Array.from({ length: count }, (_, index) => {
    const time = start + index * 60_000;
    const availableAt = time + 60_001;
    let value = 100 + 4 * Math.floor(index / offsets.length) + offsets[index % offsets.length]!;
    if (funding) value = 200 - value;
    return { time, closeTime: time + 59_999, availableAt, open: value.toFixed(2), close: value.toFixed(2),
      high: (value + 0.05).toFixed(2), low: (value - 0.05).toFixed(2), volume: "100",
      book: { availableAt, observedAt: availableAt, updateId: index + 1, bids: [[(value - 0.02).toFixed(2), "3"]],
        asks: [[(value + 0.02).toFixed(2), "2"]] },
      ...(funding && { mark: { price: value.toFixed(2), availableAt, observedAt: availableAt } }) };
  });
  const receipts = Array.from({ length: Math.ceil(count / 5) }, (_, i) => {
    const at = start + i * 300_000;
    return { at, availableAt: at + 1, mark: bars[i * 5]!.close, rate: "0.001" };
  });
  return { id: "capture-fixture", instrumentId: product, interval: "1m", source: "fixture", bars, step: "0.001", minimum: "0.001",
    minNotional: "5", fees: { buy: "0.001", sell: "0.001" }, slippageBps: "3", leverage: 2, maintenanceRate: "0.005",
    fundingSchedule: { anchor: start, intervalMs: 300_000 }, funding: receipts };
}
const parse = (raw: unknown) => parseReplayDatasets({ version: 1, datasets: [raw] })[0]!;
const run = (raw: unknown, abort = new AbortController(), progress = (_bars: number) => undefined) => {
  const dataset = parse(raw);
  const selected = dataset.instrumentId === future ? loadFuturesFees("standard-estimate")("BTCUSDT", start) : null;
  return backtest(dataset, "breakout", number(30), 60, [], abort.signal, progress,
    selected ? { selected, selectedAt: start } : undefined);
};

it("replays a held-out surge from confirmed minutes and uses a later executable book", async () => {
  const fixture = tape();
  fixture.bars = fixture.bars.map((row, index) => {
    const close = index < 75 ? 100 : index === 75 ? 120 : index === 76 ? 119.9 : 124.2;
    const open = index === 75 ? 100 : index === 76 ? 120 : index === 77 ? 119.9 : close;
    return { ...row, open: open.toFixed(2), close: close.toFixed(2), high: (Math.max(open, close) + 0.02).toFixed(2),
      low: (Math.min(open, close) - 0.02).toFixed(2), volume: index === 75 ? "250" : "10",
      book: { ...row.book, bids: [[(close - 0.02).toFixed(2), "4"]], asks: [[(close + 0.02).toFixed(2), "2"]] } };
  });
  const dataset = parse(fixture);
  dataset.depth = dataset.depth.map((item, index) => index >= 77 ? { ...item, entriesBlocked: true } : item);
  const signal = new AbortController().signal;
  const result = await backtest(dataset, "momentum-surge", number(20), 60, [], signal, () => {}, undefined, [10, 20, 30, 45]);
  expect(result.inSample.trades).toBe(0);
  expect(result.outOfSample.trades).toBe(1);
  expect(result.directions.short.trades).toBe(0);
  const delayed = await backtest({ ...dataset, depth: dataset.depth.map((item, index) => index === 76 ? { ...item, book: null } : item) },
    "momentum-surge", number(20), 60, [], signal, () => {}, undefined, [10, 20, 30, 45]);
  expect(delayed.outOfSample.trades).toBe(0);
  await expect(backtest({ ...dataset, depth: dataset.depth.map((item) => ({ ...item, book: null })) },
    "momentum-surge", number(20), 60, [], signal, () => {})).rejects.toThrow(/depth/);
});

it("replays Spot and Futures with costs, disjoint held-out windows, and causal fill decisions", async () => {
  const spot = await run(tape());
  expect(spot.inSample.trades).toBeGreaterThan(0);
  expect(spot.outOfSample.trades).toBeGreaterThan(0);
  expect(Number(spot.outOfSample.fees)).toBeGreaterThan(0);
  expect(spot.outOfSample.funding).toBe("0");
  expect(spot.folds).toHaveLength(3);
  expect(spot.folds.every((fold, i, list) => fold.trainFrom < fold.testFrom && (i === 0 || list[i - 1]!.through < fold.testFrom))).toBe(true);
  const changed = tape();
  changed.bars.slice(90).forEach((bar) => { bar.volume = "900"; });
  const replayed = await run(changed);
  expect(replayed.inSample).toEqual(spot.inSample);
  expect(replayed.folds[0]).toEqual(spot.folds[0]);
  const cheaper = await run({ ...tape(), fees: { buy: "0", sell: "0" }, slippageBps: "0" });
  expect(Number(cheaper.outOfSample.netPnl)).toBeGreaterThan(Number(spot.outOfSample.netPnl));
  const futures = await run(tape(future));
  expect(futures.outOfSample.trades).toBeGreaterThan(0);
  expect(Number(futures.outOfSample.funding)).toBeGreaterThan(0);
  expect((await run({ ...tape(future), fees: { buy: "0", sell: "0" } })).outOfSample).toEqual(futures.outOfSample);
  await expect(backtest(parse(tape(future)), "breakout", number(30), 60, [], new AbortController().signal, () => {}))
    .rejects.toThrow(/Futures replay requires/);
  const missing = await run({ ...tape(future), funding: [] });
  expect(missing.outOfSample.unresolved).toBe(true);
  expect(missing.curve.some(({ equity }) => equity === null)).toBe(true);
});

it("rejects temporal and product mismatches and cancels a replay during feature construction", async () => {
  const input = tape();
  expect(() => parse({ ...input, context: { instrumentId: future, interval: "5m", bars: [] } })).toThrow(/scope/);
  const altered = tape();
  altered.bars[0]!.book.availableAt += 1;
  expect(() => parse(altered)).toThrow(/Future book/);
  altered.bars[0]!.availableAt = altered.bars[0]!.closeTime;
  expect(() => parse(altered)).toThrow(/UTC close/);
  const cancel = new AbortController();
  await expect(run(input, cancel, () => { cancel.abort(); return undefined; })).rejects.toMatchObject({ name: "AbortError" });
});

it("does not consume depth observed before a required Futures mark arrived", async () => {
  const input = tape(future);
  for (const bar of input.bars) {
    bar.book.observedAt -= 1;
    bar.book.availableAt -= 1;
  }
  const result = await run(input);
  expect(result.inSample).toMatchObject({ trades: 0, fees: "0", unresolved: false });
  expect(result.outOfSample).toMatchObject({ trades: 0, fees: "0", unresolved: false });
});

it("validates reviewer scope, rejects unverified events, deduplicates links, and preserves historical availability", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arbix-news-"));
  const file = join(dir, "news.json");
  const receipt = { title: "Mock technology policy statement", url: "https://example.org/account/status/12?tracking=1", verified: true,
    verificationRef: "Test reviewer 1", publishedAt: start - 10, observedAt: start, verifiedAt: start + 1,
    relevance: "direct", instruments: [id], sentiment: "neutral", uncertainty: "low" };
  writeFileSync(file, JSON.stringify({ version: 1, events: [receipt, { ...receipt, url: receipt.url.split("?")[0] },
    { ...receipt, title: "Impersonator", url: "https://evil.example/account/status/12" },
    { ...receipt, title: "Unverified claim", verified: false }] }));
  const news = new NewsEvidence(parseNewsSources([{ id: "account", publisher: "Fixture publisher",
    origin: "https://example.org", kind: "statement", speaker: "Fixture speaker", accountPath: "/account/status/", file }]));
  try {
    await news.refresh(new AbortController().signal, false, start + 20);
    expect(news.view(start).events).toEqual([]);
    expect(news.view(start + 1).events).toMatchObject([{ source: "Fixture publisher", availableAt: start + 1,
      speaker: "Fixture speaker", sentiment: "neutral", instruments: [id] }]);
    expect(news.view(start + 86_400_001).events).toEqual([]);
    expect(news.view(start + 20).sources[0]?.reason).toMatch(/2 invalid/);
  } finally { unlinkSync(file); rmdirSync(dir); }
});

it("uses a configured publisher RSS feed only after opt-in and does not infer sentiment", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(start);
  try {
    const rss = `<rss version="2.0"><channel><item><title>Bitcoin policy update</title>
      <link>https://publisher.example/news/123</link><pubDate>${new Date(start - 5000).toUTCString()}</pubDate></item></channel></rss>`;
    const fetcher = vi.fn(async () => new Response(rss));
    const news = new NewsEvidence(parseNewsSources([{ id: "publisher", publisher: "Fixture official publisher", origin: "https://publisher.example",
      kind: "announcement", feed: "https://publisher.example/rss", rssTopics: [{ phrase: "bitcoin", instruments: [id] }] }]), fetcher);
    const signal = new AbortController().signal;
    await news.refresh(signal, false);
    expect(fetcher).not.toHaveBeenCalled();
    await news.refresh(signal, true);
    expect(news.view(start).events).toMatchObject([{ instruments: [id], sentiment: null, uncertainty: "unknown", availableAt: start }]);
    expect(news.view(start).sources).toMatchObject([{ status: "available", reason: expect.stringContaining("1 new verified") }]);
    expect(fetcher.mock.calls).toHaveLength(1);
  } finally { vi.useRealTimers(); }
});

it("reports publisher HTTP failures without including the response or inventing news", async () => {
  const sources = parseNewsSources([{ id: "publisher", publisher: "Fixture publisher", origin: "https://publisher.example",
    kind: "announcement", feed: "https://publisher.example/rss", rssTopics: [{ phrase: "bitcoin", instruments: [id] }] }]);
  const request = vi.fn<typeof fetch>(async () => new Response("private upstream error text", { status: 503 }));
  const news = new NewsEvidence(sources, request);
  await news.refresh(new AbortController().signal, true);
  const view = news.view(Date.now());
  expect(view.sources).toMatchObject([{ status: "unavailable", reason: "Publisher returned HTTP 503." }]);
  expect(view.events).toEqual([]);
  expect(request).toHaveBeenCalledOnce();
});

it("protects the read-only research API and allows one loopback replay with cancellation", async () => {
  const market = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const demo = buildApiApp();
  const folder = mkdtempSync(join(tmpdir(), "arbix-replay-session-"));
  const workspace = new ResearchWorkspace({ interactive: true, market, catalogue: binanceCatalogueFixture, dataset: [parse(tape())], replayReceipts: folder });
  const app = buildApiApp(undefined, undefined, binanceCatalogueFixture, market, undefined, workspace);
  const post = { method: "POST" as const, url: "/terminal/research/replay",
    payload: { dataset: "capture-fixture", strategy: "breakout", capital: "20", trainPercent: 60 } };
  try {
    expect((await demo.inject(post)).statusCode).toBe(409);
    expect((await app.inject({ ...post, headers: { host: "outside.example" } })).statusCode).toBe(403);
    const loopback = { host: "127.0.0.1:5173" };
    const started = (await app.inject({ ...post, headers: loopback })).json();
    expect(started).toMatchObject({ run: { state: "running", sessionId: expect.any(String) } });
    expect((await app.inject({ ...post, headers: loopback })).statusCode).toBe(409);
    await app.inject({ ...post, url: "/terminal/research/cancel", headers: loopback });
    await setImmediate();
    await vi.waitFor(() => expect(JSON.parse(readFileSync(join(folder, `${started.run.sessionId}.json`), "utf8")))
      .toMatchObject({ run: { sessionId: started.run.sessionId, state: "cancelled" } }));
    expect((await app.inject("/terminal/research")).json()).toMatchObject({ run: { state: "cancelled" }, comparisons: [] });
  } finally { await demo.close(); await app.close(); rmSync(folder, { recursive: true, force: true }); }
});
