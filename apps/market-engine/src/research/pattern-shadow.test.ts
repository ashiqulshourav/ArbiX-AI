import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { BinanceCatalogueInstrument, ResearchSignal } from "@arbix/shared-types";
import { binanceCatalogueFixture } from "../market/binance-catalogue-fixture.js";
import { summarizeCandles, summarizeBook } from "../market/market-features.js";
import { replayDetail } from "./strategy-evidence.js";
import { patternComparison, ShadowComparison, type Observation, type ShadowSample, type ShadowSide } from "./pattern-shadow-model.js";
import { PatternShadowSession } from "./pattern-shadow-session.js";
import { topDownPatterns, type PatternFrameCache } from "./top-down-patterns.js";
import { alignedShadowSeries, shadowTrigger } from "./shadow-structure.js";
import { threeMinutes } from "./pattern-window.js";

const start = Date.UTC(2026, 11, 25, 12);
const spot = "binance:spot:BTCUSDT";
const usdm = "binance:usdm:BTCUSDT";
const rule = { priceTick: "0.01", minPrice: "0.01", maxPrice: "100000", quantityStep: "0.001", minQuantity: "0.001",
  maxQuantity: "1000", marketQuantityStep: "0.001", marketMinQuantity: "0.001", marketMaxQuantity: "1000",
  marketMinNotional: "5", marketMaxNotional: null };
const price = (value: number) => value.toFixed(2);

const bookAt = (at: number, bid = 99.99, ask = 100) => ({ observedAt: at, updateId: at,
  bids: [{ price: price(bid), quantity: "12" }], asks: [{ price: price(ask), quantity: "12" }] });

it.each(["BUY", "LONG", "SHORT"] as const)("models %s only after two separate books and settles with two-leg fees", (side: ShadowSide) => {
  const id = side === "BUY" ? spot : usdm;
  const short = side === "SHORT";
  const signal: ResearchSignal = { instrumentId: id, strategyId: "breakout", interval: "15m", version: "1", at: start, confirmedAt: start,
    side, entry: short ? "99.96" : "100.04", stop: short ? "100.40" : "99.60", target: short ? "97.50" : "102.50",
    reason: "Test fixture", decision: "conditional", context: [], rank: null, expectedNet: null,
    entryPolicy: { version: "fast-volume-v1", reference: "100", driftBps: "50", targetSource: "Fixture level" } };
  const comparison = new ShadowComparison();
  const rate = { taker: "0.001", asset: "quote" as const, decimals: 8 };
  const obs = (at: number, bid: number, ask: number): Observation => ({ id, at,
    rules: { ...rule, quantityStep: "0.0001", marketQuantityStep: "0.0001" }, depth: bookAt(at, bid, ask),
    patterns: { id, at, mode: "research-only", book: null, frames: [], missing: [] }, levels: [], abstentions: [],
    fees: { source: "fixture", buy: side === "BUY" ? { ...rate, asset: "base" } : rate, sell: rate },
    derivatives: { markPrice: `${bid}`, fundingRate: "0.0001", observedAt: at, nextFundingAt: start + 3_600_000, openInterest: "5" },
    plans: [{ signal, side, support: false, opposing: false, assisted: true, comparison: patternComparison(false, false, true),
      trigger: { minute: at, threeMinutes: at, depthAt: at, directionConfirmed: true } }] });
  if (side === "BUY") {
    const coarse = new ShadowComparison();
    coarse.capture({ ...obs(start, 99.99, 100), rules: rule });
    expect(coarse.capture({ ...obs(start + 6_000, 99.99, 100), rules: rule })[0]?.reason).toMatch(/reward-to-stressed-risk/);
  }
  const expired = new ShadowComparison();
  expired.capture(obs(start, 99.99, 100));
  expect(expired.capture(obs(start + 15_000, 99.99, 100))[0]?.reason).toMatch(/expired/);
  for (const ms of [16_000, 17_000]) expect(expired.capture(obs(start + ms, 99.99, 100))).toEqual([]);
  const renewed = (ms: number) => {
    const next = obs(start + ms, 99.99, 100);
    next.plans[0]!.signal = { ...signal, confirmedAt: start + 900_000 };
    return next;
  };
  expect(expired.capture(renewed(900_000))).toEqual([]);
  expect(expired.capture(renewed(901_000))[0]?.reason).toMatch(/Hypothetical entry/);
  expect(comparison.capture(obs(start, 99.99, 100))).toEqual([]);
  expect(comparison.capture(obs(start, 99.99, 100))).toEqual([]);
  expect(comparison.capture(obs(start + 6_000, 99.99, 100))).toEqual(expect.arrayContaining([
    expect.objectContaining({ side, variant: "baseline", reason: "Hypothetical entry on an independent executable book." }),
    expect.objectContaining({ side, variant: "assisted", reason: "Hypothetical entry on an independent executable book." }),
  ]));
  const exits = comparison.capture(obs(start + 12_000, short ? 97.25 : 102.75, short ? 97.26 : 102.76));
  expect(exits).toHaveLength(2);
  expect(exits[0]?.model).toMatchObject({ strategy: "breakout", trigger: "target", feeAsset: "quote", funding: "0" });
  expect(Number(exits[0]?.net)).toBeGreaterThan(0);
  expect(comparison.view().find((item) => item.side === side)).toMatchObject({ baselineCloses: 1, assistedCloses: 1,
    baselineExpectancy: expect.any(String) });
});

it("allows neutral pattern context and explicitly abstains on opposition or missing microstructure", () => {
  expect(patternComparison(false, false, true)).toMatch(/No directional pattern veto/);
  expect(patternComparison(false, true, true)).toMatch(/opposing/);
  expect(patternComparison(true, true, false)).toMatch(/Waiting/);
});

it("reuses aligned frames while updating the executable quote and invalidates a missing next minute", () => {
  const cache: PatternFrameCache = new Map();
  const series = (["1d", "4h", "1h", "15m", "5m", "1m"] as const).map((interval, index) => {
    const width = [1440, 240, 60, 15, 5, 1][index]! * 60_000;
    const end = Math.floor(start / width) * width;
    const bars = Array.from({ length: 60 }, (_, i) => ({ time: end - (60 - i) * width, closeTime: end - (59 - i) * width - 1,
      open: "99", high: "101", low: "98", close: "100", volume: "10" }));
    const stored = summarizeCandles(bars, interval, end + 40_000, end, "cached");
    expect(alignedShadowSeries(stored, end + width - 1)?.indicators.expiresAt).toBe(end + width);
    expect(alignedShadowSeries(stored, end + width)).toBeNull();
    expect(alignedShadowSeries({ ...stored, candles: bars.slice(0, -2).concat(bars.slice(-1)) }, end + 41_000)).toBeNull();
    return summarizeCandles(bars, interval, start, start, "cached");
  });
  const snapshot = (at: number) => topDownPatterns(spot, series, at, summarizeBook(bookAt(at), at, at, "cached", "1"), cache);
  const initial = snapshot(start);
  expect(initial.missing).toEqual([]);
  const next = snapshot(start + 4_000);
  expect(next.frames).toBe(initial.frames);
  expect(next.book?.at).toBe(start + 4_000);
  expect(snapshot(start + 60_000).missing).toContain("1m");
});

it.each([1, -1] as const)("confirms closed pullbacks and retests in direction %i", sign => {
  for (const kind of ["pullback", "retest"] as const) {
    const values = [[0,1],[0,1],[0,1],[0,1],[0,2], ...(kind === "pullback" ? [[2,0],[0,1.5]] : [[2,4],[2,3]])];
    const bars = values.map(([open, close], i) => {
      const o = 100 + sign * open!, c = 100 + sign * close!;
      return { at: start + i * 60_000, closed: start + (i+1)*60_000, o, c, l: Math.min(o,c), h: Math.max(o,c), v: 10 };
    });
    expect(shadowTrigger(bars, "1m", sign)?.kind).toBe(kind);
    const minutes = bars.flatMap((bar,i) => [0,1,2].map(j => ({ ...bar, at: start+(3*i+j)*60_000, closed: start+(3*i+j+1)*60_000 })));
    const end = start + 21 * 60_000;
    expect(shadowTrigger(threeMinutes(minutes, end-1), "3m", sign)).toBeNull();
    expect(shadowTrigger(threeMinutes(minutes, end), "3m", sign)).toMatchObject({ kind, confirmedAt: end });
  }
});

it("starts only by request and writes separate product depth and incremental candles to a research tape", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arbix-pattern-shadow-"));
  const lookup = (id: BinanceCatalogueInstrument["id"]): BinanceCatalogueInstrument => ({
    ...binanceCatalogueFixture({ product: "all", eligibility: "all", search: "", page: 1 }).rows[0]!, id,
    product: id === spot ? "spot" : "usdm", symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", marginAsset: "USDT",
    contractType: "PERPETUAL", tradingStatus: "TRADING", reasons: [], rules: rule,
  });
  let at = start + 500;
  const sample = async (id: BinanceCatalogueInstrument["id"]): Promise<ShadowSample> => {
    at++;
    const bars = Array.from({ length: 55 }, (_, i) => ({ time: start - (55 - i) * 60_000, closeTime: start - (54 - i) * 60_000 - 1,
      open: "100", high: "101", low: "99", close: "100", volume: "10" }));
    const depth = bookAt(at);
    return { at, detail: { ...replayDetail(id, "1m", bars, summarizeBook(depth, at, at, "cached", "0.05"), at),
      ticker: null, openPosition: false, version: 1 }, contexts: [], series: [summarizeCandles(bars, "1m", at, at, "cached")], depth };
  };
  let refreshes = 0;
  const instance = new PatternShadowSession(dir, { refresh: async () => { refreshes++; }, find: lookup, sample }, () => undefined,
    () => null, () => null, () => at, 1);
  try {
    expect(instance.view().state).toBe("stopped");
    expect(refreshes).toBe(0);
    expect(() => instance.start({ spot: "bad", minutes: 1 })).toThrow(/USDT/);
    instance.start({ spot: "BTCUSDT", futures: "BTCUSDT", minutes: 1 });
    await expect.poll(() => instance.view().observations).toBeGreaterThanOrEqual(4);
    await instance.stop();
    const files = await readdir(dir);
    expect(files).toHaveLength(1);
    const receipts = (await readFile(join(dir, files[0]!), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
    expect(receipts[0]).toMatchObject({ type: "start", mode: "research-only", symbols: [spot, usdm] });
    expect(receipts.at(-1)).toMatchObject({ type: "stop", state: "stopped" });
    const replay = new ShadowComparison();
    for (const receipt of receipts) {
      if (receipt.type === "observation") expect(replay.capture(receipt)).toEqual(receipt.outcomes);
    }
    expect(replay.view()).toEqual(receipts.at(-1).sides);
    expect(receipts.filter(({ type }) => type === "observation").slice(0, 4).map(({ id, candles, depth }) =>
      [id, candles.length, depth.bids.length])).toEqual([[spot, 1, 1], [usdm, 1, 1], [spot, 0, 1], [usdm, 0, 1]]);
  } finally { await instance.stop(); await rm(dir, { recursive: true, force: true }); }
});
