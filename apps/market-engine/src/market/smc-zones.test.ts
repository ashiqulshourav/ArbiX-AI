import { expect, it } from "vitest";
import { DEFAULT_SMC_ZONE_SETTINGS, DEFAULT_STRUCTURE_SETTINGS, TERMINAL_INTERVALS, type BinanceInstrumentId,
  type SmcZone, type SmcZoneSettings, type TerminalCandle, type TerminalInterval } from "@arbix/shared-types";
import { marketCandleStart } from "./candle-window.js";
import { readStructureSettings, summarizeMarketStructure } from "./market-structure.js";

const spot = "binance:spot:SOLUSDT";
const futures = "binance:usdm:SOLUSDT";
const epoch = Date.UTC(2020, 0, 1);
type Prices = [open: number, high: number, low: number, close: number];
const flat = (close: number): Prices => [close, close + 0.25, close - 0.25, close];
const asCandles = (rows: Prices[], interval: TerminalInterval = "1m"): TerminalCandle[] =>
  rows.map(([open, high, low, close], i) => ({ time: marketCandleStart(epoch, interval, i),
    closeTime: marketCandleStart(epoch, interval, i + 1) - 1, open: String(open), close: String(close),
    high: String(high), low: String(low), volume: "10" }));
const mirror = (rows: Prices[]): Prices[] => rows.map(([open, high, low, close]) => [200 - open, 200 - low, 200 - high, 200 - close]);
const after = (candles: readonly TerminalCandle[]) => candles.at(-1)!.closeTime + 1;
function inspect(candles: TerminalCandle[], zoneSettings?: Partial<SmcZoneSettings>, interval: TerminalInterval = "1m",
  observedAt = after(candles), now = observedAt, id: BinanceInstrumentId = spot) {
  return summarizeMarketStructure(id, { interval, candles, observedAt, source: "cached", freshness: "fresh" }, now,
    { ...DEFAULT_STRUCTURE_SETTINGS, zones: { ...DEFAULT_SMC_ZONE_SETTINGS, ...zoneSettings } });
}
const byKind = <T extends SmcZone["kind"]>(zones: readonly SmcZone[], kind: T) =>
  zones.filter((zone): zone is Extract<SmcZone, { kind: T }> => zone.kind === kind);
const setup: Prices[] = [[99.5, 100, 99, 99.5], [100, 106, 100, 105], [103, 105, 101, 104]];
const padding = () => Array.from({ length: 48 }, () => flat(100));

it("publishes bullish and bearish gaps at the third close only, for all eight timeframes", () => {
  for (const interval of TERMINAL_INTERVALS) {
    const input = asCandles(setup, interval);
    const prefix = input.slice(0, 2);
    expect(inspect(prefix, undefined, interval).zones!.zones).toEqual([]);
    expect(inspect(input, undefined, interval, after(prefix)).zones!.zones).toEqual([]);
    expect(inspect(input, { minGapBps: 100 }, interval).zones!.zones).toMatchObject([
      { kind: "fair-value-gap", side: "bullish", lower: "100", upper: "101", gapBps: "100",
        firstCandle: input[0]!.time, middleCandle: input[1]!.time, eventTime: input[2]!.time, confirmedAt: after(input) },
    ]);
    expect(inspect(asCandles(mirror(setup), interval), undefined, interval).zones!.zones).toMatchObject([
      { kind: "fair-value-gap", side: "bearish", lower: "99", upper: "100" },
    ]);
  }
  expect(inspect(asCandles(setup), { minGapBps: 101 }).zones!.zones).toEqual([]);
  expect(inspect(asCandles([setup[0]!, setup[1]!, [103, 105, 100, 104]])).zones!.zones).toEqual([]);
  expect(inspect(asCandles([setup[0]!, [105, 106, 100, 101], setup[2]!])).zones!.zones).toEqual([]);
});

it("records first mitigation, strict invalidation, and expiry without reactivating zones", () => {
  const touches: Prices[] = [[102, 103, 101, 102], [101, 102, 100, 100], [100, 102, 99, 99.5], flat(104)];
  const input = asCandles([...setup, ...touches]);
  const original = (n: number, expiry = 24) => inspect(input.slice(0, n), { zoneExpiryBars: expiry }).zones!.zones[0];
  expect(original(3)).toMatchObject({ status: "active", mitigatedAt: null, endedAt: null });
  expect(original(4)).toMatchObject({ status: "mitigated", mitigatedAt: input[3]!.closeTime + 1 });
  expect(original(5)).toMatchObject({ status: "mitigated", mitigatedAt: input[3]!.closeTime + 1 });
  expect(original(7)).toMatchObject({ status: "invalidated", mitigatedAt: input[3]!.closeTime + 1, endedAt: input[5]!.closeTime + 1 });
  expect(original(7, 1)).toMatchObject({ status: "expired", endedAt: input[4]!.closeTime + 1 });
  const straightThrough = asCandles(mirror([...setup, touches[2]!]));
  expect(inspect(straightThrough).zones!.zones[0]).toMatchObject({ side: "bearish", status: "invalidated", mitigatedAt: null });
});

it("confirms order blocks from the last opposing candle before a confirmed BOS or CHOCH", () => {
  const setup = [0, 1, 3, 1, 0, -2, 0, 3, 4, 5, 4, 2, 0, -3, -4, -5, -3].map((move) => flat(100 + move));
  setup[6] = [100.2, 100.25, 99.75, 100];
  setup[12] = [99.8, 100.25, 99.75, 100];
  const rows = [...padding(), ...setup];
  const input = asCandles(rows);
  expect(byKind(inspect(input.slice(0, 57)).zones!.zones, "order-block")).toEqual([]);
  expect(byKind(inspect(input.slice(0, 58)).zones!.zones, "order-block")).toMatchObject([
    { side: "bullish", eventTime: input[54]!.time, confirmedAt: input[57]!.closeTime + 1,
      lower: "99.75", upper: "100.25", break: { kind: "BOS", eventTime: input[56]!.closeTime } },
  ]);
  const blocks = byKind(inspect(input).zones!.zones, "order-block");
  expect(blocks).toMatchObject([{ side: "bullish" }, { side: "bearish", eventTime: input[60]!.time, break: { kind: "CHOCH" } }]);
  expect(new Set(blocks.map((zone) => zone.id)).size).toBe(2);
  expect(byKind(inspect(asCandles(mirror(rows))).zones!.zones, "order-block")).toMatchObject([{ side: "bearish" }, { side: "bullish" }]);
  expect(byKind(inspect(input, { blockLookback: 1 }).zones!.zones, "order-block").map((zone) => zone.side)).toEqual(["bearish"]);
});

it("groups equal highs and lows once per run and links mitigation to a confirmed sweep", () => {
  const peaks = [0, 1, 4, 1, 0, 1, 4, 1, 0, 1, 4, 1, 0].map((move) => flat(100 + move));
  const liquidity = (tail: Prices[], settings?: Partial<SmcZoneSettings>) =>
    byKind(inspect(asCandles([...padding(), ...tail]), settings).zones!.zones, "liquidity");
  const upper = liquidity(peaks, { equalSwingBps: 0 }).filter((zone) => zone.side === "upper");
  expect(upper).toMatchObject([{ lower: "104.25", upper: "104.25", differenceBps: "0",
    firstSwing: { kind: "SWING_HIGH" }, secondSwing: { kind: "SWING_HIGH" } }]);
  expect(liquidity(mirror(peaks), { equalSwingBps: 0 }).filter((zone) => zone.side === "lower")).toHaveLength(1);
  const near = peaks.map((bar, i): Prices => i === 6 ? [104, 104.3, 103.75, 104] : bar);
  expect(liquidity(near, { equalSwingBps: 0 }).filter((zone) => zone.side === "upper")).toEqual([]);
  expect(liquidity(near).filter((zone) => zone.side === "upper")).toHaveLength(1);
  const swept = liquidity([...peaks.slice(0, 9), [101, 105, 100.5, 101], [105, 106, 104, 105]]);
  expect(swept.find((zone) => zone.side === "upper")).toMatchObject({ status: "invalidated",
    mitigatedAt: expect.any(Number), endedAt: expect.any(Number) });
});

it("derives dealing bands from the latest confirmed opposite swings and ends their validity on a break or expiry", () => {
  const setup = [0, 1, 4, 1, 0, -4, 0, 1].map((move) => flat(100 + move));
  const rangeAt = (closes: number[], expiry = 24) =>
    inspect(asCandles([...setup, ...closes.map(flat)]), { zoneExpiryBars: expiry }).zones!.range;
  expect(rangeAt([100])).toMatchObject({ lowerSwing: { price: "95.75" }, upperSwing: { price: "104.25" },
    midpoint: "100", equilibriumLow: "99.575", equilibriumHigh: "100.425", location: "equilibrium", status: "active" });
  expect(rangeAt([103])).toMatchObject({ location: "premium" });
  expect(rangeAt([96])).toMatchObject({ location: "discount" });
  expect(rangeAt([105])).toMatchObject({ location: "outside", status: "invalidated", endedAt: expect.any(Number) });
  expect(rangeAt([101, 101], 1)).toMatchObject({ status: "expired", endedAt: expect.any(Number) });
});

it("preserves zone evidence across prefixes and rollover and rejects invalid snapshot or option inputs", () => {
  const moves = [0, 1, 4, 1, 0, 1, 4, 1, 0, 1, 4, 1, 0].map((move) => flat(100 + move));
  const input = asCandles([...padding(), ...setup, ...moves]);
  const full = inspect(input).zones!.zones;
  expect(full.some((zone) => zone.kind === "liquidity")).toBe(true);
  expect(full.some((zone) => zone.kind === "fair-value-gap")).toBe(true);
  for (let end = 48; end <= input.length; end++) {
    const prefix = input.slice(0, end);
    const immutable = ({ status, mitigatedAt, endedAt, ...evidence }: SmcZone) => evidence;
    expect(inspect(prefix).zones!.zones.map(immutable)).toEqual(
      full.filter((zone) => zone.confirmedAt <= after(prefix)).map(immutable));
  }
  expect(inspect(input.slice(4)).zones!.zones).toEqual(full);
  const other = inspect(asCandles(mirror(setup)), undefined, "1m", undefined, undefined, futures);
  expect(other).toMatchObject({ id: futures, zones: { zones: [{ kind: "fair-value-gap", side: "bearish" }] } });
  const closed = after(input);
  expect(inspect(input, undefined, "1m", closed, closed + 30_000)).toMatchObject({ freshness: "stale", zones: { zones: [], range: null } });
  expect(inspect(input.filter((_, i) => i !== 48))).toMatchObject({ freshness: "missing", zones: { zones: [], range: null } });
  for (const query of ["minGapBps=-1", "blockLookback=13", "equalSwingBps=1001", "zoneExpiryBars=0", "swingPairBars=2&swingPairBars=3"]) {
    expect(readStructureSettings(new URLSearchParams(query))).toBeNull();
  }
  expect(readStructureSettings(new URLSearchParams("minGapBps=5&equilibriumBps=50"))?.zones).toEqual({
    ...DEFAULT_SMC_ZONE_SETTINGS, minGapBps: 5, equilibriumBps: 50,
  });
});
