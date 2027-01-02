import { expect, it } from "vitest";
import { DEFAULT_SMC_ZONE_SETTINGS, type MarketStructure, type SmcZone, type StructureBreak, type StructureSwing, type TerminalCandle } from "@arbix/shared-types";
import { summarizeBook, summarizeCandles } from "../market/market-features.js";
import { binanceCatalogueFixture } from "../market/binance-catalogue-fixture.js";
import type { PaperDecisionCapture } from "../portfolio/paper-decision-timeline.js";
import { chartPatterns } from "./chart-patterns.js";
import { candlestickPatterns } from "./candlestick-patterns.js";
import { confirmedPivots, threeMinutes, type Bar, type Pivot } from "./pattern-window.js";
import { smcSetups } from "./smc-setups.js";
import { topDownPatterns } from "./top-down-patterns.js";
import { replayDetail } from "./strategy-evidence.js";
import { ResearchWorkspace } from "./research-workspace.js";

const minute = 60_000;
const epoch = Date.UTC(2026, 11, 2);
const id = "binance:spot:BTCUSDT";
const closeAt = (i: number) => epoch + (i + 1) * minute;
const bar = (i: number, o = 100, h = 100.5, l = 99.5, c = 100, v = 100): Bar => ({ at: closeAt(i - 1), closed: closeAt(i), o, h, l, c, v });
const raw = ({ at, closed, o, h, l, c, v }: Bar): TerminalCandle =>
  ({ time: at, closeTime: closed - 1, open: `${o}`, high: `${h}`, low: `${l}`, close: `${c}`, volume: `${v}` });

it.each([
  ["ascending-triangle", [104, 104, 104], [96, 97, 98]],
  ["descending-triangle", [104, 103, 102], [96, 96, 96]],
  ["symmetrical-triangle", [104, 103, 102], [96, 97, 98]],
  ["rectangle", [104, 104, 104], [96, 96, 96]],
  ["rising-wedge", [103, 103.5, 104], [95, 96.5, 98]],
  ["falling-wedge", [105, 103.5, 102], [97, 96.5, 96]],
] as const)("classifies the confirmed %s geometry", (name, highs, lows) => {
  const bars = Array.from({ length: 35 }, (_, i) => bar(i));
  const pivots = [highs, lows].flatMap((points, side) => points.map((value, index): Pivot => {
    const i = 20 + index * 4 + side * 2;
    return { i, value, side: side ? "low" : "high", confirmedAt: closeAt(i + 2) };
  }));
  expect(chartPatterns(bars, pivots)).toContainEqual(expect.objectContaining({ name, state: "observed", confirmedAt: null }));
  expect(chartPatterns(bars.slice(0, 28), pivots).find((p) => p.observedAt >= closeAt(28))).toBeUndefined();
});

it("separates a high-volume range breakout, retest, confirmation and false breakout", () => {
  const bars = Array.from({ length: 37 }, (_, i) => bar(i));
  bars[34] = bar(34, 103.9, 105.3, 103.8, 105, 180);
  bars[35] = bar(35, 104.2, 104.65, 103.9, 104.5);
  bars[36] = bar(36, 104.4, 105.1, 104.3, 104.95);
  const pivots: Pivot[] = [18, 20, 26, 28, 30, 32].map((i, j) =>
    ({ i, side: j % 2 ? "low" : "high", value: j % 2 ? 96 : 104, confirmedAt: closeAt(i + 2) }));
  // Two anchors per edge are known before bar 34. Unconfirmed extra anchors may form a later independent range.
  const events = (sample: Bar[]) => chartPatterns(sample, pivots.slice(0, 4)).find((p) => p.name === "rectangle");
  expect(events(bars.slice(0, 35))).toMatchObject({ state: "awaiting-pullback", breakoutAt: closeAt(34), confirmedAt: null });
  expect(events(bars.slice(0, 36))).toMatchObject({ state: "retest", confirmedAt: null });
  expect(events(bars)).toMatchObject({ state: "confirmed", direction: "bullish", confirmedAt: closeAt(36) });
  const fake = [...bars.slice(0, 35), bar(35, 104.2, 104.3, 102.8, 103.2)];
  expect(events(fake)).toMatchObject({ state: "invalidated", failure: "false-breakout", confirmedAt: null });
});

it.each([
  ["double-top", [106, 96, 106]], ["triple-top", [106, 96, 106, 96.2, 106.1]],
  ["head-and-shoulders", [106, 96, 109, 96.2, 106]],
] as const)("requires alternating confirmed peaks and a neckline for %s and its mirror", (name, values) => {
  for (const short of [true, false]) {
    const bars = Array.from({ length: 44 }, (_, i) => bar(i));
    const pivots = values.map((value, n): Pivot => ({ i: 24 + n * 4, value: short ? value : 200 - value,
      side: n % 2 === Number(!short) ? "high" : "low", confirmedAt: closeAt(26 + n * 4) }));
    const expected = short ? name : name === "head-and-shoulders" ? "inverse-head-and-shoulders" : name.replace("top", "bottom");
    expect(chartPatterns(bars, pivots)).toContainEqual(expect.objectContaining({ name: expected, state: "observed" }));
  }
});

it.each([true, false])("requires a round cup and a shallow handle in both directions (bullish=%s)", (bullish) => {
  const bars = Array.from({ length: 44 }, (_, i) => i >= 26 && i <= 32 ? bar(i, 98, 98.5, 97.5, 98) : bar(i));
  bars[43] = bar(43, 102.2, 103, 102, 102.6);
  const pivots = [[22, 104], [29, 96], [37, 104], [40, 101.5]].map(([i, value], n): Pivot => ({ i: i!,
    value: bullish ? value! : 200 - value!, side: n % 2 === Number(!bullish) ? "high" : "low", confirmedAt: closeAt(i! + 2) }));
  const name = bullish ? "cup-and-handle" : "inverse-cup-and-handle";
  const input = bullish ? bars : bars.map((b) => ({ ...b, c: 200 - b.c, l: 200 - b.h, h: 200 - b.l }));
  expect(chartPatterns(input, pivots)).toContainEqual(expect.objectContaining({ name, state: "observed", experimental: true }));
});

it.each([true, false])("distinguishes flags and pennants by consolidation geometry after a directional impulse (bullish=%s)", (bullish) => {
  for (const kind of ["flag", "pennant"]) {
    const bars = Array.from({ length: 35 }, (_, i) => i < 18 ? bar(i, 94, 94.5, 93.5, 94) : bar(i));
    const peaks = kind === "flag" ? [102.9, 102.6, 102.3] : [104, 103.3, 102.6];
    const lows = kind === "flag" ? [100.3, 100, 99.7] : [99.1, 99.8, 100.5];
    const pivots = [peaks, lows].flatMap((points, k) => points.map((value, j): Pivot => {
      const i = 20 + k * 2 + j * 4;
      return { i, side: k === Number(!bullish) ? "high" : "low", value: bullish ? value : 200 - value, confirmedAt: closeAt(i + 2) };
    }));
    const input = bullish ? bars : bars.map((b) => ({ ...b, o: 200 - b.o, c: 200 - b.c, l: 200 - b.h, h: 200 - b.l }));
    const expected = `${bullish ? "bullish" : "bearish"}-${kind}`;
    expect(chartPatterns(input, pivots)).toContainEqual(expect.objectContaining({ name: expected }));
  }
});

it.each([false, true])("requires location, prior trend and a later closed candle for engulfing (bearish=%s)", (short) => {
  const sample = Array.from({ length: 25 }, (_, i) => bar(i, 110 - i / 2, 110.25 - i / 2, 109.25 - i / 2, 109.7 - i / 2));
  sample.push(bar(25, 97.2, 98.6, 96.95, 98.4), bar(26, 98.4, 99.5, 98.3, 99.4));
  const bars = short ? sample.map((b) => ({ ...b, o: 200 - b.o, c: 200 - b.c, h: 200 - b.l, l: 200 - b.h })) : sample;
  const name = short ? "bearish-engulfing" : "bullish-engulfing";
  expect(candlestickPatterns(bars.slice(0, 26))).toContainEqual(expect.objectContaining({ name, confirmedAt: null }));
  expect(candlestickPatterns(bars)).toContainEqual(expect.objectContaining({ name, confirmedAt: closeAt(26), location: short ? "resistance" : "support" }));
  const flat = [...Array.from({ length: 24 }, (_, i) => bar(i, 97, 97.5, 96.5, 97)), ...sample.slice(24)];
  expect(candlestickPatterns(flat).some((p) => p.name === "bullish-engulfing")).toBe(false);
});

it("labels neutral doji without granting directional evidence", () => {
  const bars = Array.from({ length: 20 }, (_, i) => bar(i));
  expect(candlestickPatterns(bars)).toContainEqual(expect.objectContaining({ name: "long-legged-doji", direction: null, confirmedAt: null }));
});

it("distinguishes identical hammer geometry by trend and confirms a morning star only after its next close", () => {
  const falling = Array.from({ length: 25 }, (_, i) => bar(i, 110 - i * 0.5, 110.25 - i * 0.5, 109.25 - i * 0.5, 109.7 - i * 0.5));
  const hammer = bar(25, 97.4, 97.7, 96.4, 97.6);
  expect(candlestickPatterns([...falling, hammer]).map(({ name }) => name)).toContain("hammer");
  expect(candlestickPatterns([...falling, hammer]).map(({ name }) => name)).not.toContain("hanging-man");
  const stars = [...falling, bar(25, 97.7, 97.8, 96.6, 96.7), bar(26, 96.6, 96.8, 96.45, 96.55), bar(27, 96.55, 97.65, 96.5, 97.6)];
  expect(candlestickPatterns(stars)).toContainEqual(expect.objectContaining({ name: "morning-star", confirmedAt: null }));
  expect(candlestickPatterns([...stars, bar(28, 97.6, 98.15, 97.5, 98.05)]))
    .toContainEqual(expect.objectContaining({ name: "morning-star", confirmedAt: closeAt(28) }));
});

const swing = (i: number, kind: StructureSwing["kind"], price: string): StructureSwing =>
  ({ kind, status: "confirmed", eventTime: closeAt(i - 1), confirmedAt: closeAt(i + 2), price });

function structure(bars: readonly Bar[], events: MarketStructure["events"], zones: SmcZone[] = []): MarketStructure {
  return { version: 1, id, interval: "15m", freshness: "fresh", status: "ready", source: "cached", observedAt: bars.at(-1)!.closed,
    closedThrough: bars.at(-1)!.closed - 1, expiresAt: bars.at(-1)!.closed + minute, settings: { swingLeft: 2, swingRight: 2, breakCloses: 2 },
    direction: "bullish", events, pending: [], zones: { settings: DEFAULT_SMC_ZONE_SETTINGS, zones, range: null } };
}

it.each(["bullish", "bearish"] as const)("tracks %s CHOCH displacement, retest, confirmation and invalidation causally", (direction) => {
  const short = direction === "bearish";
  const mirror = (n: number) => short ? 200 - n : n;
  const bars = Array.from({ length: 25 }, (_, i) => bar(i));
  bars.push(bar(25, 100, 102.1, 99.9, 102, 180), bar(26, 102, 102.1, 100.6, 101), bar(27, 101, 102, 100.9, 101.8), bar(28, 101, 101.1, 98, 99));
  const values = short ? bars.map((b) => ({ ...b, o: mirror(b.o), c: mirror(b.c), h: mirror(b.l), l: mirror(b.h) })) : bars;
  const choch: StructureBreak = { kind: "CHOCH", direction, priorDirection: short ? "bullish" : "bearish", price: `${mirror(101)}`,
    reference: swing(20, short ? "SWING_LOW" : "SWING_HIGH", `${mirror(100.4)}`), eventTime: closeAt(23),
    confirmedAt: closeAt(24), status: "confirmed", closedCount: 2 };
  const zone: SmcZone = { kind: "fair-value-gap", side: direction, id: "fixture-gap", lower: short ? "99" : "100",
    upper: short ? "100" : "101", eventTime: closeAt(24), confirmedAt: closeAt(25), firstCandle: closeAt(23),
    middleCandle: closeAt(24), gapBps: "25", status: "active", mitigatedAt: null, endedAt: null };
  const result = (end: number) => smcSetups(values.slice(0, end + 1), structure(values.slice(0, end + 1), [choch], [zone]))[0];
  expect(result(24)).toMatchObject({ state: "observed", zone: null });
  expect(result(25)).toMatchObject({ state: "awaiting-pullback", displacementAt: closeAt(25), confirmedAt: null });
  expect(result(26)).toMatchObject({ state: "retest", confirmedAt: null });
  expect(result(27)).toMatchObject({ state: "confirmed", direction, confirmedAt: closeAt(27) });
  expect(result(28)).toMatchObject({ state: "invalidated", confirmedAt: closeAt(27) });
});

it("distinguishes a failed breaker from ordinary invalidation and expires untreated setups", () => {
  const bars = Array.from({ length: 25 }, (_, i) => bar(i));
  bars.push(bar(25, 100.8, 101.4, 100.6, 101.2), bar(26, 101.4, 102.1, 101.3, 102), bar(27, 101, 101.1, 99, 99.5));
  const bos: StructureBreak = { kind: "BOS", direction: "bullish", priorDirection: "bullish", price: "102",
    reference: swing(20, "SWING_HIGH", "101"), eventTime: closeAt(23), confirmedAt: closeAt(24), status: "confirmed", closedCount: 2 };
  const block: SmcZone = { kind: "order-block", side: "bearish", id: "fixture-breaker", break: { ...bos, direction: "bearish", confirmedAt: closeAt(18) },
    lower: "100", upper: "101", eventTime: closeAt(18), confirmedAt: closeAt(18), status: "invalidated", endedAt: closeAt(23), mitigatedAt: null };
  const lookup = (values: Bar[]) => smcSetups(values, structure(values, [bos], [block]))[0];
  expect(lookup(bars.slice(0, 27))).toMatchObject({ model: "bos-breaker", state: "confirmed", failedBreaker: false, confirmedAt: closeAt(26) });
  expect(lookup(bars)).toMatchObject({ model: "bos-breaker", state: "invalidated", failedBreaker: true });
  const flat = [...bars.slice(0, 25), ...Array.from({ length: 14 }, (_, i) => bar(i + 25, 103, 103.5, 102.5, 103))];
  expect(lookup(flat)).toMatchObject({ state: "expired", confirmedAt: null, stateAt: closeAt(37) });
});

it("requires a causal higher range for inducement and an already known zone for the sweep model", () => {
  const bars = Array.from({ length: 25 }, (_, i) => bar(i));
  bars.push(bar(25, 101, 101.2, 99.9, 100.5), bar(26, 101.1, 101.7, 100.4, 101.5), bar(27, 101.5, 102.3, 101.4, 102));
  const impulse: StructureBreak = { kind: "BOS", direction: "bullish", priorDirection: "bullish", price: "106",
    reference: swing(12, "SWING_HIGH", "105"), eventTime: closeAt(16), confirmedAt: closeAt(17), status: "confirmed", closedCount: 2 };
  const old: SmcZone = { kind: "order-block", side: "bullish", id: "zone-1", break: impulse,
    lower: "99.5", upper: "100.7", eventTime: closeAt(16), confirmedAt: closeAt(17), status: "mitigated", endedAt: null, mitigatedAt: closeAt(25) };
  const newBlock: SmcZone = { ...old, id: "zone-2", confirmedAt: closeAt(25), eventTime: closeAt(24), status: "active", mitigatedAt: null };
  const lower = swing(11, "SWING_LOW", "95"), upper = swing(12, "SWING_HIGH", "108");
  const setup = { ...structure(bars, [], [old, newBlock]), sweeps: { settings: { minPenetrationBps: "0", minVolumeRatio: null }, candidates: [],
    confirmed: [{ side: "lower" as const, status: "confirmed" as const, eventTime: closeAt(23), evaluatedAt: closeAt(24), confirmedAt: closeAt(24),
      reference: swing(18, "SWING_LOW", "100"), wickPrice: "99.7", closePrice: "100.1", penetration: "0.3", penetrationBps: "30",
      volume: { actual: "100", baseline: "90", relative: "1.11", samples: 10 } }] } };
  const parent = structure(bars, [lower, upper, impulse]);
  expect(smcSetups(bars, setup, parent)).toEqual(expect.arrayContaining([
    expect.objectContaining({ model: "sweep-order-block", state: "confirmed", zone: expect.objectContaining({ id: "zone-1" }) }),
    expect.objectContaining({ model: "inducement-lower-order-block", state: "confirmed", zone: expect.objectContaining({ id: "zone-2" }) }),
  ]));
  expect(smcSetups(bars, setup, structure(bars, [lower, upper, { ...impulse, confirmedAt: closeAt(25) }])).map(({ model }) => model))
    .toEqual(["sweep-order-block"]);
});

it("keeps confirmed pivots causal and rejects future daily candles, minute gaps and forming 3m bars", () => {
  const bars = Array.from({ length: 63 }, (_, i) => bar(i, 100, i % 7 === 3 ? 103 : 100.5, 99.5, 100));
  const at = closeAt(59);
  const minutes = summarizeCandles(bars.slice(0, 60).map(raw), "1m", at, at, "cached");
  const daily = summarizeCandles([{ ...raw(bar(1)), time: epoch, closeTime: epoch + 86_400_000 - 1 }], "1d", epoch + 86_400_000,
    epoch + 86_400_000, "cached");
  const reference = topDownPatterns(id, [minutes], at);
  expect(topDownPatterns(id, [minutes, daily], at)).toEqual(reference);
  expect(reference.frames.find((item) => item.interval === "3m")?.confirmedAt).toBe(at);
  expect(threeMinutes(bars.slice(0, 62), closeAt(61)).at(-1)?.closed).toBe(at);
  expect(confirmedPivots(bars.slice(0, 5)).find((p) => p.i === 3)).toBeUndefined();
  expect(confirmedPivots(bars.slice(0, 6)).find((p) => p.i === 3)?.confirmedAt).toBe(closeAt(5));
  const gap = summarizeCandles(bars.slice(0, 60).filter((_, i) => i !== 58).map(raw), "1m", at, at, "cached");
  expect(topDownPatterns(id, [gap], at).frames).toEqual([]);
  const extended = summarizeCandles(bars.slice(0, 61).map(raw), "1m", at, at, "cached");
  expect(topDownPatterns(id, [extended], at)).toEqual(reference);
});

it("adds research-only context to the timeline without changing strategy decisions", async () => {
  const bars = Array.from({ length: 65 }, (_, i) => bar(i, 100, i % 7 === 3 ? 103 : 100.5, 99.5, 100));
  const at = closeAt(64);
  const depth = summarizeBook({ updateId: 1, bids: [{ price: "99.99", quantity: "5" }], asks: [{ price: "100.01", quantity: "5" }] },
    at, at, "cached", "0.25");
  const detail = { ...replayDetail(id, "1m", bars.map(raw), depth, at), version: 1 as const, ticker: null, openPosition: false };
  const recorded: PaperDecisionCapture[] = [];
  const workspace = (patternResearch: boolean) => new ResearchWorkspace({ interactive: true, clock: () => at, patternResearch,
    catalogue: binanceCatalogueFixture, market: { detail: async () => detail, screen: async (page) => page },
    continuous: { experimental: true, open: () => [], timeline: (records) => { recorded.push(...records); } } });
  const baseline = workspace(false), enriched = workspace(true);
  try {
    const before = baseline.observe(detail, true);
    expect(recorded.some(({ summary }) => summary.includes("pattern research"))).toBe(false);
    expect(enriched.observe(detail, true)).toEqual(before);
    expect(recorded.find(({ summary }) => summary.includes("pattern research"))).toMatchObject({ kind: "screen", detail: { mode: "research-only" } });
  } finally { await baseline.close(); await enriched.close(); }
});

it("keeps recent pattern decisions stable when older startup candles are removed beyond the formation horizon", () => {
  const bars = Array.from({ length: 90 }, (_, i) => bar(i, 100, i % 12 === 3 ? 103 : 100.6, i % 12 === 8 ? 97 : 99.4, 100));
  const summarize = (input: Bar[]) => [chartPatterns(input, confirmedPivots(input)), candlestickPatterns(input)];
  expect(summarize(bars)[0]).toEqual(expect.arrayContaining([expect.objectContaining({ name: "rectangle" })]));
  expect(summarize(bars.slice(8))).toEqual(summarize(bars));
});
