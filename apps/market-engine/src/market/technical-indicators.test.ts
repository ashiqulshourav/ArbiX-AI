import { afterEach, expect, it, vi } from "vitest";
import { TERMINAL_INTERVALS, type TerminalCandle, type TerminalInterval } from "@arbix/shared-types";
import { buildApiApp } from "../api/app.js";
import { BinanceChartData } from "./binance-chart-data.js";
import { marketCandleStart } from "./candle-window.js";
import { readIndicatorPeriods, summarizeIndicators } from "./technical-indicators.js";

const boundary = Date.UTC(2026, 11, 22, 12);
const now = boundary + 1_000;
const defaults = { sma: 3, ema: 3, atr: 3, rsi: 3, volume: 3 };
const closes = [10, 11, 14, 13, 16];
const volumes = [10, 20, 30, 40, 60];
const expected = { sma: "14.3333333333", ema: "14.1666666667", atr: "3.11111111111",
  rsi: "89.4736842105", volumeAverage: "30", relativeVolume: "2" };

function candles(interval: TerminalInterval = "1m", prices = closes, sizes = volumes, limit = prices.length): TerminalCandle[] {
  return prices.map((value, index) => ({
    time: marketCandleStart(now, interval, index - limit), closeTime: marketCandleStart(now, interval, index - limit + 1) - 1,
    open: String(value), high: String(value + 1), low: String(value - 1), close: String(value), volume: String(sizes[index] ?? 10),
  }));
}

afterEach(() => vi.useRealTimers());

it("uses SMA-seeded EMA, Wilder ATR/RSI and the preceding closed volume baseline across all timeframes", () => {
  for (const interval of TERMINAL_INTERVALS) {
    const result = summarizeIndicators(candles(interval), interval, now, now, "demo", defaults);
    expect(result).toMatchObject({ status: "ready", values: expected, closedCandles: 5, closedThrough: marketCandleStart(now, interval) - 1 });
  }
  const bars = candles();
  const configured = summarizeIndicators(bars, "1m", now, now, "cached", { ...defaults, sma: 2, ema: 2 });
  // Independent seed-and-update arithmetic gives 10.5 → 77/6 → 233/18 → 809/54.
  expect(configured.values).toMatchObject({ sma: "14.5", ema: "14.9814814815" });
  const reused = summarizeIndicators(bars, "1m", now + 1, now, "live", { ...defaults, sma: 2, ema: 2 });
  expect(reused.values).toBe(configured.values);
  expect(reused.source).toBe("live");
});

it("ignores forming candle prices, ranges and volume and does not finalize an old snapshot at rollover", () => {
  const forming = candles("1m", [999], [999_000], 0)[0]!;
  const series = [...candles(), forming];
  expect(summarizeIndicators(series, "1m", now, now, "cached", defaults).values).toEqual(expected);
  const before = boundary - 500;
  const captured = summarizeIndicators(candles(), "1m", before, before, "live", defaults);
  expect(captured).toMatchObject({ status: "ready", closedCandles: 4, expiresAt: boundary });
  const reopened = summarizeIndicators(candles(), "1m", now, before, "cached", defaults);
  expect(reopened).toMatchObject({ status: "missing", closedCandles: 4, values: { sma: null, atr: null, relativeVolume: null } });
});

it("fails closed on gaps, invalid alignment or prices, stale and missing observations", () => {
  const bars = candles();
  const statuses = [
    summarizeIndicators(bars.filter((_, i) => i !== 2), "1m", now, now, "demo", defaults).status,
    summarizeIndicators([bars[1]!, bars[0]!], "1m", now, now, "demo", defaults).status,
    summarizeIndicators(candles("1m", [10, 11]), "5m", now, now, "demo", defaults).status,
    summarizeIndicators([{ ...bars[0]!, volume: "-4" }], "1m", now, now, "demo", defaults).status,
    summarizeIndicators(bars, "1m", now, now - 30_000, "cached", defaults).status,
    summarizeIndicators([], "1m", now, null, "unavailable", defaults).status,
  ];
  expect(statuses).toEqual(["missing", "invalid", "invalid", "invalid", "stale", "missing"]);
  expect(summarizeIndicators(bars, "1m", now, now - 30_000, "cached", defaults).values).toEqual({
    sma: null, ema: null, atr: null, rsi: null, volumeAverage: null, relativeVolume: null,
  });
});

it("honors per-indicator warm-up, flat RSI and zero volume without fabricated values", () => {
  const short = summarizeIndicators(candles("1m", [10, 10, 10], [0, 0, 0]), "1m", now, now, "demo", defaults);
  expect(short).toMatchObject({ status: "insufficient-history", values: { sma: "10", ema: "10", atr: null, rsi: null, volumeAverage: null } });
  const flat = summarizeIndicators(candles("1m", [10, 10, 10, 10], [0, 0, 0, 0]), "1m", now, now, "demo", defaults);
  expect(flat).toMatchObject({ status: "ready", values: { rsi: "50", atr: "2", volumeAverage: "0", relativeVolume: null } });
  for (const [prices, expectedRsi] of [[[10, 11, 12, 13], "100"], [[13, 12, 11, 10], "0"]] as const) {
    const result = summarizeIndicators(candles("1m", [...prices]), "1m", now, now, "demo", defaults);
    expect(result.values.rsi).toBe(expectedRsi);
  }
});

it("keeps venue products and timeframes isolated and shares cache hits across period changes", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const request = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const interval = url.searchParams.get("interval") as TerminalInterval;
    const bars = candles(interval, url.pathname.startsWith("/fapi") ? closes.map((value) => value * 2) : closes);
    return Response.json(bars.map((bar) => [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.closeTime]));
  });
  const cache = new BinanceChartData(request);
  const signal = new AbortController().signal;
  const spot = await cache.get("SOLUSDT", "1m", now, signal, "spot");
  const usdm = await cache.get("SOLUSDT", "1m", now, signal, "usdm", false);
  const hourly = await cache.get("SOLUSDT", "1h", now, signal, "spot");
  expect(summarizeIndicators(spot!.candles, "1m", now, now, "live", defaults).values.sma).toBe("14.3333333333");
  expect(summarizeIndicators(usdm!.candles, "1m", now, now, "live", defaults).values.sma).toBe("28.6666666667");
  expect(summarizeIndicators(hourly!.candles, "1m", now, now, "live", defaults).status).toBe("invalid");
  expect(await cache.get("SOLUSDT", "1m", now, signal, "spot")).toBe(spot);
  expect(summarizeIndicators(spot!.candles, "1m", now, now, "cached", { ...defaults, sma: 2 }).values.sma).toBe("14.5");
  expect(request).toHaveBeenCalledTimes(3);
});

it("refreshes a cached forming bar on the first requested read after its close", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(boundary - 500);
  const bars = candles();
  const request = vi.fn<typeof fetch>(async () => Response.json(bars.map((bar) =>
    [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.closeTime])));
  const cache = new BinanceChartData(request);
  const signal = new AbortController().signal;
  const first = await cache.get("SOLUSDT", "1m", Date.now(), signal);
  expect(summarizeIndicators(first!.candles, "1m", Date.now(), first!.observedAt, "live", defaults).closedCandles).toBe(4);
  vi.setSystemTime(now);
  const refreshed = await cache.get("SOLUSDT", "1m", Date.now(), signal);
  expect(summarizeIndicators(refreshed!.candles, "1m", Date.now(), refreshed!.observedAt, "live", defaults).values).toEqual(expected);
  expect(await cache.get("SOLUSDT", "1m", Date.now(), signal)).toBe(refreshed);
  expect(request).toHaveBeenCalledTimes(2);
});

it("retries incomplete candles within the same slot and retains reused series within the eight-window limit", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const rows = (series: TerminalCandle[]) => Response.json(series.map((bar) =>
    [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.closeTime]));
  const request = vi.fn<typeof fetch>(async () => rows(candles())).mockImplementationOnce(async () => rows(candles().slice(0, -1)));
  const cache = new BinanceChartData(request);
  const signal = new AbortController().signal;
  const incomplete = await cache.get("SOLUSDT", "1m", now, signal);
  vi.setSystemTime(now + 4_999);
  expect(await cache.get("SOLUSDT", "1m", Date.now(), signal)).toBe(incomplete);
  vi.setSystemTime(now + 5_000);
  const warmed = await cache.get("SOLUSDT", "1m", Date.now(), signal);
  expect(warmed).not.toBe(incomplete);
  expect(summarizeIndicators(warmed!.candles, "1m", Date.now(), warmed!.observedAt, "cached", defaults).values).toEqual(expected);
  for (let i = 0; i < 7; i++) await cache.get(`ALT${i}USDT`, "1m", Date.now(), signal);
  expect(await cache.get("SOLUSDT", "1m", Date.now(), signal)).toBe(warmed);
  await cache.get("OTHERUSDT", "1m", Date.now(), signal);
  expect(cache.peek("ALT0USDT", "1m", "spot")).toBeUndefined();
  expect(cache.peek("SOLUSDT", "1m", "spot")).toBe(warmed);
  expect(cache.cacheUsage()).toEqual({ series: 8, candles: 40 });
  expect(request).toHaveBeenCalledTimes(10);
});

it("does not treat a pre-close payload as finalized when the response arrives after rollover", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const before = boundary - 500;
  vi.setSystemTime(before);
  const bars = candles();
  const request = vi.fn<typeof fetch>(async () => {
    vi.setSystemTime(now);
    return Response.json(bars.map((bar) => [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.closeTime]));
  });
  const cache = new BinanceChartData(request);
  const received = await cache.get("SOLUSDT", "1m", before, new AbortController().signal);
  expect(received?.observedAt).toBe(before);
  const result = summarizeIndicators(received!.candles, "1m", Date.now(), received!.observedAt, "live", defaults);
  expect(result).toMatchObject({ status: "missing", closedCandles: 4, values: { sma: null, rsi: null } });
});

it("validates period bounds and exposes market and terminal indicator snapshots via existing routes", async () => {
  expect(readIndicatorPeriods(new URLSearchParams("sma=88&ema=2"))).toMatchObject({ sma: 88, ema: 2 });
  for (const query of ["sma=89", "ema=1", "volume=2&volume=3", "atr=2.5"]) {
    expect(readIndicatorPeriods(new URLSearchParams(query))).toBeNull();
  }
  const app = buildApiApp();
  try {
    const market = await app.inject("/terminal/intelligence?id=binance%3Ausdm%3ASOLUSDT&interval=1w&sma=2&ema=3");
    expect(market.json()).toMatchObject({ id: "binance:usdm:SOLUSDT", series: { interval: "1w",
      indicators: { source: "demo", status: "ready", periods: { sma: 2, ema: 3 }, closedThrough: expect.any(Number) } } });
    const chart = await app.inject("/terminal?chart=fixture-1&interval=1M&ema=2");
    expect(chart.json()).toMatchObject({ chart: { interval: "1M", indicators: { source: "demo", periods: { ema: 2 } } } });
    expect((await app.inject("/terminal?chart=fixture-1&sma=-2")).statusCode).toBe(400);
    expect((await app.inject("/terminal/intelligence?id=binance%3Aspot%3ASOLUSDT&rsi=999")).statusCode).toBe(400);
  } finally {
    await app.close();
  }
});
