import { expect, it } from "vitest";
import { DEFAULT_STRUCTURE_SETTINGS, TERMINAL_INTERVALS, type BinanceInstrumentId, type MarketDataSource,
  type StructureBreak, type StructureSettings, type TerminalCandle, type TerminalInterval } from "@arbix/shared-types";
import { marketCandleStart } from "./candle-window.js";
import { summarizeCandles } from "./market-features.js";
import { readStructureSettings, summarizeMarketStructure } from "./market-structure.js";

const start = Date.UTC(2020, 0, 1);
const spot = "binance:spot:SOLUSDT";
const futures = "binance:usdm:SOLUSDT";
const moves = [0, 1, 3, 1, 0, -2, 0, 3, 4, 5, 4, 2, 0, -3, -4, -5, -3, 0, 6, 7];
const warmup = 48;
function bars(values: readonly number[], interval: TerminalInterval = "1m", prefix = warmup): TerminalCandle[] {
  return [...Array<number>(prefix).fill(100), ...values.map((move) => 100 + move)].map((value, i) => ({
    time: marketCandleStart(start, interval, i), closeTime: marketCandleStart(start, interval, i + 1) - 1,
    open: String(value), close: String(value), high: String(value + 0.25), low: String(value - 0.25), volume: "10",
  }));
}
const after = (input: readonly TerminalCandle[]) => input.at(-1)!.closeTime + 1;
function project(input: readonly TerminalCandle[], options: {
  interval?: TerminalInterval; settings?: StructureSettings; now?: number; observedAt?: number; id?: BinanceInstrumentId; source?: MarketDataSource;
} = {}) {
  const { interval = "1m", settings, now = after(input), observedAt = now, id = spot, source = "cached" } = options;
  return summarizeMarketStructure(id, summarizeCandles(input, interval, now, observedAt, source), now, settings);
}
const breaks = (events: ReturnType<typeof project>["events"]) =>
  events.filter((event): event is StructureBreak => "direction" in event);

it("confirms strict swing highs and lows only once the configured right-hand candle closes", () => {
  for (const interval of TERMINAL_INTERVALS) {
    const input = bars([0, 1, 4, 0, -4, -1, 0], interval, 0);
    const prefix = input.slice(0, 4);
    expect(project(prefix, { interval }).events).toEqual([]);
    expect(project(input.slice(0, 5), { interval }).events).toEqual([{
      kind: "SWING_HIGH", status: "confirmed", eventTime: input[2]!.time, confirmedAt: input[4]!.closeTime + 1, price: "104.25",
    }]);
    expect(project(input, { interval }).events.at(-1)).toMatchObject({
      kind: "SWING_LOW", price: "95.75", eventTime: input[4]!.time, confirmedAt: after(input),
    });
    expect(project(prefix, { interval, settings: { ...DEFAULT_STRUCTURE_SETTINGS, swingLeft: 1, swingRight: 1 } }).events)
      .toMatchObject([{ kind: "SWING_HIGH", confirmedAt: after(prefix) }]);
  }
});

it("rejects equal swing highs and lows, equality on a break, and wick-only crossings", () => {
  const equal = bars([0, 3, 3, 0, -3, -3, 0], "1m", 0);
  const settings = { swingLeft: 1, swingRight: 1, breakCloses: 1 };
  expect(project(equal, { settings }).events).toEqual([]);
  const closes = bars([0, 1, 3, 1, 0, -2, 0, 3.25]);
  closes.at(-1)!.high = "160";
  expect(breaks(project(closes, { settings }).events)).toEqual([]);
  expect(project(closes, { settings }).pending).toEqual([]);
});

it("classifies bullish and bearish BOS and CHOCH using closed confirmation and prior structural direction", () => {
  const input = bars(moves);
  const prefix = input.slice(0, warmup + 9);
  const pending = project(prefix);
  expect(pending.pending).toMatchObject([{ kind: "BOS", direction: "bullish", status: "unconfirmed", closedCount: 1,
    confirmedAt: null, eventTime: prefix.at(-1)!.closeTime, reference: { kind: "SWING_HIGH", price: "103.25" } }]);
  expect(pending.direction).toBe("undetermined");
  expect(breaks(pending.events)).toEqual([]);
  const confirmed = breaks(project(input).events);
  expect(confirmed.map(({ kind, direction, priorDirection }) => [kind, direction, priorDirection])).toEqual([
    ["BOS", "bullish", "undetermined"], ["CHOCH", "bearish", "bullish"], ["CHOCH", "bullish", "bearish"],
  ]);
  expect(confirmed[0]).toMatchObject({ status: "confirmed", closedCount: 2, eventTime: input[warmup + 8]!.closeTime,
    confirmedAt: input[warmup + 9]!.closeTime + 1 });
  const mirror = project(bars(moves.map((value) => -value)), { id: futures });
  expect(breaks(mirror.events).map(({ kind, direction }) => [kind, direction])).toEqual([
    ["BOS", "bearish"], ["CHOCH", "bullish"], ["CHOCH", "bearish"],
  ]);
  expect(mirror).toMatchObject({ id: futures, direction: "bearish" });
  expect(project(input)).toMatchObject({ id: spot, direction: "bullish" });
  expect(project(prefix, { settings: { ...DEFAULT_STRUCTURE_SETTINGS, breakCloses: 1 } }).events).toContainEqual(
    expect.objectContaining({ kind: "BOS", confirmedAt: after(prefix), closedCount: 1 }));
});

it("clears failed confirmation and does not let one confirmed swing produce a second break", () => {
  const input = bars([...moves.slice(0, 9), 2, 4, 5, 2, 4, 5]);
  expect(project(input.slice(0, warmup + 10)).pending).toEqual([]);
  const confirmed = breaks(project(input).events);
  expect(confirmed).toHaveLength(1);
  expect(confirmed[0]?.eventTime).toBe(input[warmup + 10]!.closeTime);
});

it("labels repeated breaks of distinct levels as BOS while the confirmed direction holds", () => {
  const continuation = [...moves.slice(0, 13), 4, 6, 7];
  for (const sign of [1, -1]) {
    const side = sign === 1 ? "bullish" : "bearish";
    const confirmed = breaks(project(bars(continuation.map((value) => value * sign))).events);
    expect(confirmed.map(({ kind, direction, priorDirection }) => [kind, direction, priorDirection]))
      .toEqual([["BOS", side, "undetermined"], ["BOS", side, side]]);
    expect(confirmed[0]?.reference.eventTime).not.toBe(confirmed[1]?.reference.eventTime);
  }
});

it("never publishes future evidence, reclassifies retained events, or consumes forming bars", () => {
  const input = bars(moves);
  const full = project(input);
  for (let end = warmup; end <= input.length; end++) {
    const prefix = input.slice(0, end);
    expect(project(prefix).events).toEqual(full.events.filter(({ confirmedAt }) => confirmedAt <= after(prefix)));
    if (end < input.length) {
      const forming = { ...input[end]!, high: "9000", close: "8999", low: "1", volume: "90000" };
      const now = after(prefix);
      expect(project([...prefix, forming], { now })).toEqual(project(prefix));
    }
  }
  const shifted = breaks(project(input.slice(18)).events);
  expect(shifted).toEqual(breaks(full.events).slice(1));
  expect(shifted[0]).toMatchObject({ kind: "CHOCH", direction: "bearish" });
});

it("fails closed on stale, missing and malformed observations and rejects invalid parameters", () => {
  const input = bars(moves);
  const observedAt = after(input);
  const unavailable = [
    project(input, { observedAt, now: observedAt + 30_000 }),
    project(input.filter((_, i) => i !== 48)),
    project([{ ...input[0]!, high: "0" }, ...input.slice(1)]),
  ];
  expect(unavailable.map(({ status }) => status)).toEqual(["stale", "missing", "invalid"]);
  for (const result of unavailable) expect(result).toMatchObject({ direction: null, events: [], pending: [] });
  expect(readStructureSettings(new URLSearchParams("swingRight=5&breakCloses=1")))
    .toEqual({ swingLeft: 2, swingRight: 5, breakCloses: 1 });
  for (const query of ["swingLeft=0", "swingRight=6", "breakCloses=2&breakCloses=3", "breakCloses=1.5"]) {
    expect(readStructureSettings(new URLSearchParams(query))).toBeNull();
  }
});
