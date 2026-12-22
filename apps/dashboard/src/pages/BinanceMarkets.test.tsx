// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { binanceCatalogueFixture } from "../../../market-engine/src/market/binance-catalogue-fixture";
import { readBinanceCatalogueQuery } from "../../../market-engine/src/market/binance-catalogue";
import { BinanceMarketIntelligence } from "../../../market-engine/src/market/binance-market-intelligence";
import { readIndicatorPeriods } from "../../../market-engine/src/market/technical-indicators";
import { DEFAULT_INDICATOR_PERIODS, type TechnicalIndicators } from "../../../../packages/shared-types/src/technical-indicators";
import type { TerminalInterval } from "../../../../packages/shared-types/src/terminal";
import { BinanceMarkets } from "./BinanceMarkets";
import { IndicatorPanel } from "./IndicatorPanel";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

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
