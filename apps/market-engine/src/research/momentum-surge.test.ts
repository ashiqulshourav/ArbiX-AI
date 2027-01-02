import { Decimal } from "decimal.js";
import { expect, it } from "vitest";
import { MOMENTUM_SURGE_STRATEGY, type MarketBook, type MarketCandles, type TerminalCandle } from "@arbix/shared-types";
import { summarizeCandles } from "../market/market-features.js";
import { assessMomentumSurge, fastVolumeSurge, momentumSurge, surgeThresholds } from "./momentum-surge.js";
import { evaluateStrategy, continueStrategy } from "./strategies.js";
import { replayDetail, strategyFrame } from "./strategy-evidence.js";
import { binanceCatalogueFixture } from "../market/binance-catalogue-fixture.js";
import { ResearchWorkspace } from "./research-workspace.js";

const minute = 60_000;
const now = Date.UTC(2026, 11, 31, 12, 0, 1);
const end = now - 1_000;
const spot = "binance:spot:BTCUSDT";
const futures = "binance:usdm:BTCUSDT";

function series(closes: number[], volume = "250") {
  let previous = new Decimal(100);
  const candles = Array.from({ length: 48 }, (_, index): TerminalCandle => {
    const offset = index - (48 - closes.length);
    const open = previous;
    const close = offset < 0 ? new Decimal(index % 2 ? "100.01" : "100") : new Decimal(closes[offset]!);
    const time = end + (index - 48) * minute;
    previous = close;
    return { time, closeTime: time + minute - 1, open: open.toFixed(), close: close.toFixed(),
      high: Decimal.max(open, close).plus("0.01").toFixed(), low: Decimal.min(open, close).minus("0.01").toFixed(),
      volume: offset < 0 ? "10" : volume };
  });
  return summarizeCandles(candles, "1m", now, now, "cached");
}

function book(close: number, short = false): MarketBook {
  return { source: "live", freshness: "fresh", observedAt: now,
    bestBid: new Decimal(close).minus("0.01").toFixed(), bestAsk: new Decimal(close).plus("0.01").toFixed(),
    spread: "0.02", spreadBps: "2", bidDepth: short ? "2" : "4", askDepth: short ? "4" : "2", imbalance: short ? "-0.30" : "0.30",
    sampleQuantity: "0.1", buySlippageBps: "2", sellSlippageBps: "2", liquidity: "sufficient" };
}

it("detects exact closed surge windows and uses the highest configured tier", () => {
  expect(momentumSurge(series([110]), book(110), now)?.long).toMatchObject({ threshold: 10, window: 1 });
  expect(momentumSurge(series([120]), book(120), now)?.long).toMatchObject({ threshold: 20, window: 1 });
  expect(momentumSurge(series([130]), book(130), now)?.long).toMatchObject({ threshold: 30, window: 1 });
  expect(momentumSurge(series([104, 106, 108, 109, 111]), book(111), now)?.long).toMatchObject({ threshold: 10, window: 5 });
  expect(momentumSurge(series(Array.from({ length: 15 }, (_, index) => 100 + (index + 1) * 0.8)), book(112), now)?.long)
    .toMatchObject({ threshold: 10, window: 15 });
  expect(momentumSurge(series([146]), book(146), now, surgeThresholds([45, 10, 30, 20]))?.long).toMatchObject({ threshold: 45, window: 1 });
  expect(() => surgeThresholds([10, 10])).toThrow(/distinct/);
  expect(() => surgeThresholds([0, 20])).toThrow(/percentages/);
});

it("abstains on wick-only surges, exhaustion, light turnover, thin depth, wide spread, slippage and price drift", () => {
  const wick = series([101]);
  const wickOnly: MarketCandles = { ...wick, candles: [...wick.candles.slice(0, -1), { ...wick.candles.at(-1)!, high: "142" }] };
  expect(momentumSurge(wickOnly, book(101), now)?.long.reason).toMatch(/wick/i);
  expect(momentumSurge(series([130, 117]), book(117), now)?.long.reason).toMatch(/fading/);
  expect(momentumSurge(series([120], "15"), book(120), now)?.long.reason).toMatch(/volume or.*turnover/);
  const baseline = series([120]);
  expect(momentumSurge(baseline, { ...book(120), askDepth: "0.05" }, now)?.long.reason).toMatch(/depth/);
  expect(momentumSurge(baseline, { ...book(120), spreadBps: "21" }, now)?.long.reason).toMatch(/spread/);
  expect(momentumSurge(baseline, { ...book(120), buySlippageBps: "16" }, now)?.long.reason).toMatch(/slippage/);
  expect(momentumSurge(baseline, { ...book(120), sellSlippageBps: null }, now)?.long.reason).toMatch(/slippage/);
  expect(momentumSurge(baseline, book(120, true), now)?.long.reason).toMatch(/imbalance/);
  expect(momentumSurge(baseline, book(122), now)?.long.reason).toMatch(/run away/);
});

it("uses only confirmed contiguous minutes and rejects stale or pre-confirmation quotes", () => {
  const closed = series([121]);
  const forming = { time: end, closeTime: end + minute - 1, open: "121", high: "200", low: "121", close: "200", volume: "9999" };
  expect(momentumSurge({ ...closed, candles: [...closed.candles, forming] }, book(121), now)?.long.threshold).toBe(20);
  expect(momentumSurge({ ...closed, candles: closed.candles.filter((_, i) => i !== 42) }, book(121), now)).toBeNull();
  expect(momentumSurge(closed, { ...book(121), observedAt: end - 1 }, now)).toBeNull();
  expect(momentumSurge(closed, { ...book(121), observedAt: now - 15_000 }, now)).toBeNull();
  expect(momentumSurge({ ...closed, freshness: "stale" }, book(121), now)).toBeNull();
});

it.each([false, true])("distinguishes missing closed minutes from missing post-close depth in fast=%s", (fast) => {
  const closed = series([121]);
  const beforeClose = { ...book(121), observedAt: end - 1 };
  const assessment = (minutes: MarketCandles | undefined, depth: MarketBook) => assessMomentumSurge(minutes, depth, now, undefined, true, fast);
  expect(assessment(undefined, book(121))).toMatchObject({ evidence: null, missing: "closed-candles" });
  expect(assessment({ ...closed, candles: closed.candles.filter((_, i) => i !== 42) }, book(121)))
    .toMatchObject({ evidence: null, missing: "closed-candles" });
  expect(assessment(closed, beforeClose)).toMatchObject({ evidence: null, missing: "post-close-depth" });
  expect(assessment(closed, book(121))).toMatchObject({ missing: null, evidence: { confirmedAt: end } });
});

it("records Spot inventory exits separately from Futures SHORT pre-admission", async () => {
  const prices = series([68]);
  const depth = book(68, true);
  const template = binanceCatalogueFixture({ product: "all", search: "", eligibility: "all", page: 1 }).rows[0]!;
  const lookup = new Map([[spot, { ...template, id: spot, symbol: "BTCUSDT", quoteAsset: "USDT", product: "spot" as const }],
    [futures, { ...template, id: futures, symbol: "BTCUSDT", quoteAsset: "USDT", marginAsset: "USDT", product: "usdm" as const,
      contractType: "PERPETUAL" as const }]] as const);
  const catalogue = Object.assign((...args: Parameters<typeof binanceCatalogueFixture>) => binanceCatalogueFixture(...args),
    { source: "cached" as const, isEligible: () => true, find: (id: string) => lookup.get(id as typeof spot | typeof futures) });
  const events: import("../portfolio/paper-decision-timeline.js").PaperDecisionCapture[] = [];
  const workspace = new ResearchWorkspace({ interactive: true, catalogue, clock: () => now,
    market: { detail: async () => null, screen: async (page) => page },
    continuous: { experimental: true, open: () => [], timeline: (items) => { events.push(...items); } } });
  try {
    for (const id of [spot, futures] as const) workspace.observe({ ...replayDetail(id, "1m", prices.candles, depth, now),
      version: 1, ticker: null, openPosition: false }, true);
    const recorded = events.filter(({ kind, strategy }) => kind === "pre-admission" && strategy === "momentum-surge@1");
    expect(recorded).toMatchObject([{ instrument: spot, detail: { side: "SELL", outcome: "inventory-only" } },
      { instrument: futures, summary: expect.stringContaining("Futures SHORT"), detail: { side: "SHORT", outcome: "screen-blocked" } }]);
  } finally { await workspace.close(); }
});

it("keeps upside and downside research independent and labels Spot downside as inventory-only", () => {
  const prices = series([68]);
  const down = momentumSurge(prices, book(68, true), now)!;
  expect(down.long.threshold).toBeNull();
  expect(down.short.threshold).toBe(30);
  for (const id of [spot, futures] as const) {
    const frame = strategyFrame(replayDetail(id, "1m", prices.candles, book(68, true), now), now, [])!;
    const signal = evaluateStrategy(MOMENTUM_SURGE_STRATEGY, id, "1m", now, { ...frame, surge: down });
    expect(signal).toMatchObject({ side: id === spot ? "SELL" : "SHORT", decision: "conditional", rank: null, expectedNet: null, confirmedAt: end });
    expect(signal.reason).toContain(id === spot ? "Spot inventory exit only" : "Research only");
    expect(evaluateStrategy(MOMENTUM_SURGE_STRATEGY, id, "1m", now, frame).decision).toBe("abstain");
    expect(continueStrategy(MOMENTUM_SURGE_STRATEGY, { ...frame, surge: down }, 1)).toBe("exit");
  }
});

it("classifies causal three-minute surges and prior-impulse pullbacks and rejections in the revised rule", () => {
  const revised = (s: MarketCandles, price: number, down = false) => momentumSurge(s, book(price, down), now, [10, 20, 30], true);
  expect(revised(series([103, 107, 111]), 111)?.long).toMatchObject({ threshold: 10, window: 3, setup: "continuation" });
  expect(revised(series([92, 89, 88]), 88, true)?.short.threshold).toBe(10);
  const pullback = series([121, 121.1]);
  const dip = { ...pullback, candles: [...pullback.candles.slice(0, -1), { ...pullback.candles.at(-1)!, low: "113" }] };
  expect(revised(dip, 121.1)?.long).toMatchObject({ threshold: 20, setup: "pullback" });
  const rejection = { ...dip, candles: dip.candles.map((bar, i) => i === 44 ? { ...bar, high: "115" } : bar) };
  expect(revised(rejection, 121.1)?.long).toMatchObject({ threshold: 20, setup: "rejection", boundary: "115" });
  expect(revised(rejection, 122.3)?.long.threshold).toBeNull();
});

it.each([false, true])("validates fast continuation and defended pullback with adverse-book veto for SHORT=%s", (short) => {
  const close = short ? 99.5 : 100.5;
  const next = short ? 99.49 : 100.51;
  const direction = short ? "short" : "long";
  const impulse = series([close]);
  expect(momentumSurge(impulse, book(close, short), now, undefined, true)?.[direction].threshold).toBeNull();
  expect(fastVolumeSurge(impulse, book(close, short), now)?.[direction]).toMatchObject({ setup: "continuation", window: 1 });
  const continuation = series([close, next]);
  const defended = { ...continuation, candles: [...continuation.candles.slice(0, -1), { ...continuation.candles.at(-1)!,
    ...(short ? { high: "99.7" } : { low: "100.3" }) }] };
  expect(fastVolumeSurge(defended, book(next, short), now)?.[direction]).toMatchObject({ setup: "pullback" });
  expect(fastVolumeSurge(defended, book(next, !short), now)?.[direction].threshold).toBeNull();
  expect(fastVolumeSurge(defended, { ...book(next, short), observedAt: end - 1 }, now)).toBeNull();
});

it("uses shared product-qualified minute evidence in the workspace and keeps surge out of paper admission", async () => {
  const at = end + 1_000;
  const timeframe = 15 * minute;
  const candles: TerminalCandle[] = Array.from({ length: 48 }, (_, index) => {
    const time = end + (index - 48) * timeframe;
    return { time, closeTime: time + timeframe - 1, open: "100", high: "102", low: "99", close: "101", volume: "15" };
  });
  const detail = { ...replayDetail(spot, "15m", candles, book(146), at), version: 1 as const, ticker: null, openPosition: false };
  const workspace = new ResearchWorkspace({ interactive: true, catalogue: binanceCatalogueFixture, clock: () => at,
    surgeThresholdsPercent: [10, 20, 30, 45], market: { detail: async () => detail, screen: async (page) => page,
      cachedMinute: (instrument) => instrument === spot ? series([146]) : undefined },
    continuous: { experimental: true, open: () => [] } });
  try {
    const setup = workspace.observe(detail, true).find((item) => item.strategyId === MOMENTUM_SURGE_STRATEGY);
    expect(setup).toMatchObject({ side: "BUY", decision: "conditional", interval: "15m", confirmedAt: end, expectedNet: null,
      reason: expect.stringContaining("45% tier") });
    expect(workspace.paperDecision(`${MOMENTUM_SURGE_STRATEGY}@1`, spot, "LONG", at, false, "15m")).toBe("unavailable");
    expect(workspace.snapshot().strategies).toHaveLength(7);
  } finally { await workspace.close(); }
});
