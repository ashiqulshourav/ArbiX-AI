// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { binanceCatalogueFixture } from "../../../market-engine/src/market/binance-catalogue-fixture";
import { readBinanceCatalogueQuery } from "../../../market-engine/src/market/binance-catalogue";
import { BinanceMarketIntelligence } from "../../../market-engine/src/market/binance-market-intelligence";
import type { TerminalInterval } from "../../../../packages/shared-types/src/terminal";
import { BinanceMarkets } from "./BinanceMarkets";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("shows ticker provenance and requests only the selected product and timeframe", async () => {
  const demo = new BinanceMarketIntelligence(binanceCatalogueFixture);
  const fetcher = vi.fn(async (path: string) => {
    const url = new URL(path, "http://localhost");
    if (url.pathname.endsWith("/intelligence")) {
      return Response.json(await demo.detail(url.searchParams.get("id")!, url.searchParams.get("interval") as TerminalInterval));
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
  fireEvent.click(screen.getByRole("button", { name: "1M" }));
  await screen.findByRole("img", { name: "Fixture candlestick chart for binance:usdm:SOLUSDT" });
  expect(fetcher.mock.calls.map(([path]) => path).filter((path) => path.includes("/intelligence"))).toEqual([
    "/api/terminal/intelligence?id=binance%3Ausdm%3ASOLUSDT&interval=1h",
    "/api/terminal/intelligence?id=binance%3Ausdm%3ASOLUSDT&interval=1M",
  ]);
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
