// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { binanceCatalogueFixture } from "../../../market-engine/src/market/binance-catalogue-fixture";
import { readBinanceCatalogueQuery } from "../../../market-engine/src/market/binance-catalogue";
import { BinanceMarketIntelligence } from "../../../market-engine/src/market/binance-market-intelligence";
import { classifyMarketRegime, readRegimeContext, readRegimeThresholds } from "../../../market-engine/src/market/market-regime";
import { readStructureSettings } from "../../../market-engine/src/market/market-structure";
import { readIndicatorPeriods } from "../../../market-engine/src/market/technical-indicators";
import { DEFAULT_INDICATOR_PERIODS, type TechnicalIndicators } from "../../../../packages/shared-types/src/technical-indicators";
import type { TerminalInterval } from "../../../../packages/shared-types/src/terminal";
import { BinanceMarkets } from "./BinanceMarkets";
import { IndicatorPanel } from "./IndicatorPanel";
import { MarketRegimePanel } from "./MarketRegimePanel";
import { LiquiditySweepPanel, MarketStructurePanel } from "./MarketStructurePanel";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it("shows the scoped capital rejection separately from existing exchange eligibility", async () => {
  const now = Date.now();
  const fixture = binanceCatalogueFixture.find("binance:usdm:SOLUSDT")!;
  const fetcher = vi.fn(async () => Response.json({ source: "cached", observedAt: { spot: null, usdm: now },
    ignoredRows: 0, page: 1, total: 1, rows: [{ ...fixture, capital: { state: "rejected", observedAt: now,
      quantity: "0.002", notional: "93.84", initialMargin: "93.84", requiredCash: "93.95", roundTripFees: "0.094",
      stressedLoss: "1.04", spreadBps: "0.3", range24hBps: "250", reasonCodes: ["gross-cap-exceeded", "margin-budget-exceeded"] } }] }));
  vi.stubGlobal("fetch", fetcher);
  render(<BinanceMarkets />);
  expect(await screen.findByText("Capital screen rejected")).toBeTruthy();
  expect(screen.getByText("Minimum gross notional exceeds 50 USDT.")).toBeTruthy();
  expect(screen.getByText("93.95 USDT")).toBeTruthy();
  expect(fetcher).toHaveBeenCalledOnce();
});

it("shows ticker provenance and requests only the selected product and timeframe", async () => {
  const demo = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const fetcher = vi.fn(async (path: string) => {
    const url = new URL(path, "http://localhost");
    if (url.pathname.endsWith("/intelligence")) {
      return Response.json(await demo.detail(url.searchParams.get("id")!, url.searchParams.get("interval") as TerminalInterval,
        readIndicatorPeriods(url.searchParams)!));
    }
    const query = readBinanceCatalogueQuery(url.searchParams)!;
    return Response.json(await demo.screen(binanceCatalogueFixture(query), query.product, false));
  });
  vi.stubGlobal("fetch", fetcher);
  render(<BinanceMarkets />);
  expect(await screen.findAllByText("DEMO · fresh")).toHaveLength(9);
  fireEvent.click(screen.getByRole("button", { name: "SOLUSDT USDⓈ-M Futures market details" }));
  expect(await screen.findByRole("img", { name: "Fixture candlestick chart for binance:usdm:SOLUSDT" })).toBeTruthy();
  expect(screen.getByText("Volatility · RMS return")).toBeTruthy();
  expect(screen.getByText("Spread · price / bps")).toBeTruthy();
  expect(screen.getAllByText(/Forming/).length).toBeGreaterThan(0);
  expect(screen.getByText("DEMO · Closed candles")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Technical indicators" })).getByText("SMA (20)")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "1M" }));
  await screen.findByRole("img", { name: "Fixture candlestick chart for binance:usdm:SOLUSDT" });
  fireEvent.change(screen.getByLabelText("EMA period"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply periods" }));
  expect(await screen.findByText("EMA (5)")).toBeTruthy();
  expect(fetcher.mock.calls.map(([path]) => path).filter((path) => path.includes("/intelligence"))).toEqual([
    "/api/terminal/intelligence?id=binance%3Ausdm%3ASOLUSDT&interval=1h",
    "/api/terminal/intelligence?id=binance%3Ausdm%3ASOLUSDT&interval=1M",
    "/api/terminal/intelligence?id=binance%3Ausdm%3ASOLUSDT&interval=1M&sma=20&ema=5&atr=14&rsi=14&volume=20",
  ]);
  await demo.close();
});

it("labels cached and live indicators and hides values when their snapshot expires", async () => {
  vi.useFakeTimers();
  const now = Date.UTC(2026, 11, 22, 12);
  vi.setSystemTime(now);
  const value: TechnicalIndicators = { periods: DEFAULT_INDICATOR_PERIODS, source: "cached", freshness: "fresh", observedAt: now,
    closedThrough: now - 1, expiresAt: now + 1_000, closedCandles: 24, status: "ready",
    values: { sma: "100", ema: "98", atr: "1", rsi: "60", volumeAverage: "45", relativeVolume: "1.2" } };
  const view = render(<IndicatorPanel indicators={value} now={now} staleSnapshot={false} />);
  expect(screen.getByText("CACHED · Closed candles")).toBeTruthy();
  expect(screen.getByText("1.2×")).toBeTruthy();
  view.rerender(<IndicatorPanel indicators={{ ...value, source: "live" }} now={now} staleSnapshot={false} />);
  expect(screen.getByText("LIVE · Closed candles")).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(screen.getByText("LIVE · Stale candle data")).toBeTruthy();
  expect(screen.queryByText("1.2×")).toBeNull();
});

it("shows a selected market regime, updates only that row, and requests context and thresholds explicitly", async () => {
  const demo = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const fetcher = vi.fn(async (path: string) => {
    const { pathname, searchParams } = new URL(path, "http://localhost");
    if (!pathname.endsWith("/intelligence")) return Response.json(binanceCatalogueFixture(readBinanceCatalogueQuery(searchParams)!));
    const interval = searchParams.get("interval") as TerminalInterval;
    return Response.json(await demo.detail(searchParams.get("id")!, interval, readIndicatorPeriods(searchParams)!,
      { context: readRegimeContext(searchParams, interval) ?? undefined, thresholds: readRegimeThresholds(searchParams)! }));
  });
  vi.stubGlobal("fetch", fetcher);
  render(<BinanceMarkets />);
  const spotButton = await screen.findByRole("button", { name: "SOLUSDT Spot market details" });
  const spot = within(spotButton.closest("tr")!);
  const futures = within(screen.getByRole("button", { name: /SOLUSDT .*Futures market details/ }).closest("tr")!);
  expect(spot.getByText("No evaluated candles")).toBeTruthy();
  fireEvent.click(spotButton);
  const detail = within(await screen.findByRole("region", { name: "Market regime" }));
  expect(detail.getByText("EMA slope")).toBeTruthy();
  expect(detail.getByText((_, node) => node?.tagName === "P" && /^Observed .* GMT\+6$/.test(node.textContent ?? ""))).toBeTruthy();
  expect(spot.queryByText("No evaluated candles")).toBeNull();
  expect(futures.getByText("No evaluated candles")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Higher timeframe context"), { target: { value: "4h" } });
  expect(await screen.findByRole("heading", { name: /Higher timeframe .*4h/ })).toBeTruthy();
  fireEvent.click(screen.getByText("Regime thresholds"));
  fireEvent.change(screen.getByLabelText("High ATR (bps)"), { target: { value: "100" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply regime thresholds" }));
  expect(await screen.findByRole("heading", { name: /Higher timeframe .*4h/ })).toBeTruthy();
  expect(fetcher.mock.calls.map(([path]) => path).filter((path) => path.includes("/intelligence"))).toHaveLength(3);
  const last = new URL(fetcher.mock.lastCall![0], "http://localhost");
  expect(last.searchParams.get("context")).toBe("4h");
  expect(Number(last.searchParams.get("highAtrBps"))).toBe(100);
  await demo.close();
});

it("explains conflicting timeframes and clears stale regime evidence without fetching", async () => {
  vi.useFakeTimers();
  const now = Date.UTC(2026, 11, 22, 12);
  vi.setSystemTime(now);
  const observed: TechnicalIndicators = { periods: DEFAULT_INDICATOR_PERIODS, source: "cached", freshness: "fresh",
    observedAt: now, closedThrough: now - 1, expiresAt: now + 1000, closedCandles: 24, status: "ready",
    closedPrice: "100", previousEma: "100",
    values: { sma: "100", ema: "101", atr: "1", rsi: "60", volumeAverage: "45", relativeVolume: "1.2" } };
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const value = classifyMarketRegime("binance:usdm:SOLUSDT", "1h", observed, now, undefined, {
    interval: "4h", indicators: { ...observed, values: { ...observed.values, ema: "99" }, expiresAt: now + 2000 },
  });
  render(<MarketRegimePanel value={value} />);
  expect(screen.getByText("BULLISH TREND")).toBeTruthy();
  expect(screen.getByText("BEARISH TREND")).toBeTruthy();
  expect(screen.getByText("Timeframes conflict")).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(screen.getByText("UNKNOWN")).toBeTruthy();
  expect(screen.getByText(/Candle observation expired/)).toBeTruthy();
  expect(screen.getByText("Context comparison unavailable")).toBeTruthy();
  expect(screen.getByText("BEARISH TREND")).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
});

it("renders timestamped DEMO structure, overlays confirmed events, and submits settings in the existing request", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 11, 22, 12, 0, 1));
  const demo = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const fetcher = vi.fn(async (path: string) => {
    const { pathname, searchParams } = new URL(path, "http://localhost");
    if (!pathname.endsWith("/intelligence")) return Response.json(binanceCatalogueFixture(readBinanceCatalogueQuery(searchParams)!));
    return Response.json(await demo.detail(searchParams.get("id")!, searchParams.get("interval") as TerminalInterval,
      undefined, undefined, readStructureSettings(searchParams)!));
  });
  vi.stubGlobal("fetch", fetcher);
  render(<BinanceMarkets />);
  fireEvent.click(await screen.findByRole("button", { name: "SOLUSDT Spot market details" }));
  const structure = within(await screen.findByRole("region", { name: "Market structure" }));
  expect(structure.getByText("DEMO · fresh")).toBeTruthy();
  expect(structure.getByText(/1h · Structure available/)).toBeTruthy();
  expect(structure.getByText("Direction bullish")).toBeTruthy();
  expect(structure.getAllByText((_, node) => node?.tagName === "SMALL" && /^Confirmed .* GMT\+6$/.test(node.textContent ?? "")).length).toBeGreaterThan(1);
  const chart = within(screen.getByRole("img", { name: "Fixture candlestick chart for binance:spot:SOLUSDT" }));
  for (const event of ["Swing high", "Swing low", "Bullish BOS", "Bearish CHOCH"]) {
    expect(chart.getAllByTitle(new RegExp(`^${event}.*Confirmed`)).length).toBeGreaterThan(0);
  }
  const sweeps = within(screen.getByRole("region", { name: "Liquidity sweeps" }));
  expect(sweeps.getByText("DEMO · fresh")).toBeTruthy();
  expect(sweeps.getAllByText((_, node) => node?.tagName === "SMALL" &&
    /Candle .* GMT\+6 · Confirmed .* GMT\+6/.test(node.textContent ?? "")).length).toBeGreaterThan(0);
  expect(sweeps.getAllByText(/Penetration .* bps/).length).toBeGreaterThan(0);
  expect(sweeps.getAllByText(/Volume .* Baseline .* relative volume/).length).toBeGreaterThan(0);
  expect(chart.getAllByTitle(/^Upper liquidity sweep · Level .* Confirmed/).length).toBeGreaterThan(0);
  expect(chart.getAllByTitle(/^Lower liquidity sweep · Level .* Confirmed/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByText("Market structure settings"));
  fireEvent.change(screen.getByLabelText("Right candles"), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply structure settings" }));
  expect(await screen.findByRole("region", { name: "Market structure" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Minimum sweep penetration (bps)"), { target: { value: "100" } });
  fireEvent.change(screen.getByLabelText("Minimum sweep volume ratio"), { target: { value: "1.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply structure settings" }));
  expect(await screen.findByText("No confirmed sweeps in the current candle window.")).toBeTruthy();
  expect(screen.queryAllByTitle(/liquidity sweep · Level/)).toHaveLength(0);
  fireEvent.click(screen.getByText("Unconfirmed sweep candidates"));
  expect(screen.getAllByText(/Rejected (upper|lower) sweep/).length).toBeGreaterThan(0);
  expect(fetcher.mock.calls.map(([path]) => path).filter((path) => path.includes("/intelligence"))).toEqual([
    "/api/terminal/intelligence?id=binance%3Aspot%3ASOLUSDT&interval=1h",
    "/api/terminal/intelligence?id=binance%3Aspot%3ASOLUSDT&interval=1h&swingLeft=2&swingRight=1&breakCloses=2",
    "/api/terminal/intelligence?id=binance%3Aspot%3ASOLUSDT&interval=1h&swingLeft=2&swingRight=1&breakCloses=2&sweepMinBps=100&sweepMinVolumeRatio=1.5",
  ]);
  await demo.close();
});

it("explains provisional volume evidence and hides sweeps when the selected snapshot expires", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 11, 22, 12, 0, 1));
  const demo = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const value = (await demo.detail("binance:usdm:SOLUSDT", "1h"))!.structure!;
  const sweeps = value.sweeps!;
  const confirmed = sweeps.confirmed.find((event) => event.side === "upper")!;
  const { confirmedAt, ...evidence } = confirmed;
  expect(confirmedAt).toBeGreaterThan(evidence.eventTime);
  const provisional = { ...evidence, status: "provisional", reason: "volume-unavailable",
    volume: { ...evidence.volume, baseline: "0", relative: null } } as const;
  const view = render(<LiquiditySweepPanel value={{ ...value, source: "cached", sweeps: { ...sweeps, candidates: [provisional] } }} expired={false} />);
  expect(screen.getByText("CACHED · fresh")).toBeTruthy();
  fireEvent.click(screen.getByText("Unconfirmed sweep candidates"));
  expect(screen.getByText("Provisional upper sweep")).toBeTruthy();
  expect(screen.getByText(/Relative volume unavailable · Level/)).toBeTruthy();
  view.rerender(<LiquiditySweepPanel value={{ ...value, source: "live", sweeps: { ...sweeps, candidates: [provisional] } }} expired />);
  expect(screen.getByText("LIVE · stale")).toBeTruthy();
  expect(screen.getByText("Candle observation expired")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Recent confirmed liquidity sweeps" })).toBeNull();
  expect(screen.queryByText("Unconfirmed sweep candidates")).toBeNull();
  await demo.close();
});

it("labels provisional breaks and hides expired structure evidence", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 11, 22, 12, 0, 1));
  const demo = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const value = (await demo.detail("binance:usdm:SOLUSDT", "1h"))!.structure!;
  const confirmed = value.events.find((event) => "direction" in event && event.kind === "BOS" && event.direction === "bullish");
  if (!confirmed || !("direction" in confirmed)) throw new Error("Missing demo break.");
  const pending = { ...confirmed, status: "unconfirmed", confirmedAt: null, closedCount: 1 } as const;
  const view = render(<MarketStructurePanel value={{ ...value, source: "cached", pending: [pending] }} expired={false} />);
  expect(screen.getByText(/Unconfirmed Bullish BOS.*1\/2 closes/)).toBeTruthy();
  expect(screen.getByText("CACHED · fresh")).toBeTruthy();
  view.rerender(<MarketStructurePanel value={{ ...value, source: "live", pending: [pending] }} expired />);
  expect(screen.getByText("LIVE · stale")).toBeTruthy();
  expect(screen.getByText(/Candle observation expired/)).toBeTruthy();
  expect(screen.queryByText(/Unconfirmed Bullish BOS/)).toBeNull();
  expect(screen.queryByRole("list", { name: "Recent confirmed structure events" })).toBeNull();
  await demo.close();
});

it("shows zone evidence and separate higher context, and toggles chart layers without a request", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 11, 22, 12, 0, 1));
  const demo = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const fetcher = vi.fn(async (path: string) => {
    const { pathname, searchParams } = new URL(path, "http://localhost");
    if (!pathname.endsWith("/intelligence")) return Response.json(binanceCatalogueFixture(readBinanceCatalogueQuery(searchParams)!));
    const interval = searchParams.get("interval") as TerminalInterval;
    return Response.json(await demo.detail(searchParams.get("id")!, interval, undefined,
      { context: readRegimeContext(searchParams, interval) ?? undefined }, readStructureSettings(searchParams)!));
  });
  vi.stubGlobal("fetch", fetcher);
  render(<BinanceMarkets />);
  fireEvent.click(await screen.findByRole("button", { name: "SOLUSDT Spot market details" }));
  const primary = within(await screen.findByRole("region", { name: "SMC zones" }));
  expect(primary.getByText("DEMO · fresh")).toBeTruthy();
  expect(primary.getAllByText((_, node) => node?.tagName === "SMALL" &&
    /Event .* GMT\+6 · Confirmed .* GMT\+6/.test(node.textContent ?? "")).length).toBeGreaterThan(0);
  expect(primary.getAllByText((_, node) => node?.tagName === "SMALL" &&
    /bps · First candle .* GMT\+6/.test(node.textContent ?? "")).length).toBeGreaterThan(0);
  const chart = within(screen.getByRole("img", { name: "Fixture candlestick chart for binance:spot:SOLUSDT" }));
  expect(chart.getAllByTitle(/fair value gap · 1h · .*Confirmed/).length).toBeGreaterThan(0);
  const layers = within(screen.getByRole("group", { name: "SMC chart layers" }));
  fireEvent.click(layers.getByRole("checkbox", { name: "Fair value gaps" }));
  expect(chart.queryAllByTitle(/fair value gap ·/)).toHaveLength(0);
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(layers.getByRole("checkbox", { name: "Fair value gaps" }));
  fireEvent.change(screen.getByLabelText("Higher timeframe context"), { target: { value: "4h" } });
  const higher = within(await screen.findByRole("region", { name: "Higher-timeframe SMC" }));
  expect(higher.getByText("4h")).toBeTruthy();
  expect(screen.queryAllByTitle(/fair value gap · 4h ·/)).toHaveLength(0);
  fireEvent.click(screen.getByRole("checkbox", { name: "Higher-timeframe zones" }));
  expect(screen.getAllByTitle(/fair value gap · 4h ·/).length).toBeGreaterThan(0);
  expect(fetcher).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByText("SMC zone settings"));
  fireEvent.change(screen.getByLabelText("Minimum gap (bps)"), { target: { value: "10000" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply zone settings" }));
  await screen.findByRole("region", { name: "Higher-timeframe SMC" });
  expect(screen.queryAllByTitle(/fair value gap ·/)).toHaveLength(0);
  expect(new URL(fetcher.mock.lastCall![0], "http://localhost").searchParams.get("minGapBps")).toBe("10000");
  expect(fetcher).toHaveBeenCalledTimes(4);
  await demo.close();
});

it("shows fixture provenance and lets the operator search and filter by product and decision", async () => {
  const fetcher = vi.fn(async (path: string) => {
    const query = readBinanceCatalogueQuery(new URL(path, "http://localhost").searchParams)!;
    return Response.json(binanceCatalogueFixture(query));
  });
  vi.stubGlobal("fetch", fetcher);
  render(<BinanceMarkets />);
  expect(await screen.findByText("DEMO DATA")).toBeTruthy();
  expect(screen.getAllByText("SOLUSDT")).toHaveLength(2);
  expect(screen.getByText("Taker fee evidence missing or invalid")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Product"), { target: { value: "usdm" } });
  await screen.findByText("4 matches · Page 1 of 1");
  fireEvent.change(screen.getByLabelText("Eligibility"), { target: { value: "rejected" } });
  await screen.findByText("3 matches · Page 1 of 1");
  fireEvent.change(screen.getByLabelText("Symbol or asset"), { target: { value: "eth" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  await screen.findByText("1 matches · Page 1 of 1");
  expect(within(screen.getByRole("table")).getByText("ETHUSDC")).toBeTruthy();
  expect(screen.getByText("Sampled depth below threshold")).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it("reads the next page explicitly, keeps cached provenance, and reports an unavailable response", async () => {
  const fetcher = vi.fn(async (path: string) => {
    const query = readBinanceCatalogueQuery(new URL(path, "http://localhost").searchParams)!;
    const fixture = binanceCatalogueFixture(query);
    return Response.json(query.page === 1 ? { ...fixture, source: "cached", total: 26 }
      : { source: "unavailable", total: 0, rows: [], page: 2, observedAt: { spot: null, usdm: null }, ignoredRows: 0 });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<BinanceMarkets />);
  expect(await screen.findByText("CACHED DATA")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("No offline exchange-information snapshot is available.")).toBeTruthy();
  expect(screen.queryByText("CACHED DATA")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
