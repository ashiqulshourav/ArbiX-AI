import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { buildApiApp } from "../api/app.js";
import { createBinanceCatalogue, readBinanceCatalogueQuery } from "./binance-catalogue.js";
import { binanceCatalogueFixture } from "./binance-catalogue-fixture.js";
import { createReloadableBinanceCatalogue, loadBinanceCatalogue } from "./load-binance-catalogue.js";
import { MARKET_METADATA_MAX_AGE_MS } from "./market-rule-metadata.js";
import { guardedSpotCatalogue } from "../research/guarded-spot-catalogue.js";
import { loadFuturesFees } from "../config/futures-fees.js";

const observedAt = Date.UTC(2026, 11, 22, 12);
const all = { search: "", page: 1, product: "all", eligibility: "all" } as const;
const evidence = { fee: { source: "Test estimate", buyTaker: "0", sellTaker: "0.0005" },
  resourceAllowed: true, liquidity: { sampledNotional: "80", minimumNotional: "20", observedAt } };
const spot = {
  symbol: "LTCUSDC", baseAsset: "LTC", quoteAsset: "USDC", status: "TRADING", isSpotTradingAllowed: true,
  orderTypes: ["LIMIT", "MARKET"], filters: [
    { filterType: "PRICE_FILTER", minPrice: "0", maxPrice: "10000", tickSize: "0.01000000" },
    { filterType: "LOT_SIZE", minQty: "0.025", maxQty: "100", stepSize: "0.025" },
    { filterType: "MARKET_LOT_SIZE", minQty: "0", maxQty: "80", stepSize: "0" },
    { filterType: "MIN_NOTIONAL", minNotional: "3", applyToMarket: true },
    { filterType: "NOTIONAL", minNotional: "4", maxNotional: "400", applyMinToMarket: true, applyMaxToMarket: false },
  ],
};
const capture = (symbols: unknown[]) => ({ observedAt, exchangeInfo: { symbols } });

it("applies explicit Futures fees to catalogue eligibility without replacing liquidity, status or product checks", () => {
  const futures = { ...spot, symbol: "LTCUSDT", quoteAsset: "USDT", marginAsset: "USDT", contractType: "PERPETUAL",
    filters: [spot.filters[0], spot.filters[1], { filterType: "MARKET_LOT_SIZE", minQty: "0.025", maxQty: "80", stepSize: "0.025" },
      { filterType: "MIN_NOTIONAL", notional: "5" }] };
  const id = "binance:usdm:LTCUSDT";
  const input = { source: "cached" as const, snapshot: { usdm: capture([futures]), evidence: { [id]: evidence } } };
  expect(createBinanceCatalogue(input, loadFuturesFees(undefined)).isEligible(id, observedAt)).toBe(false);
  const catalogue = createBinanceCatalogue(input, loadFuturesFees("standard-estimate"));
  expect(catalogue.find(id, observedAt)?.fee).toMatchObject({ buyTaker: "0.0005", sellTaker: "0.0005", source: expect.stringContaining("estimate") });
  expect(catalogue.isEligible(id, observedAt)).toBe(true);
  expect(catalogue.isEligible(id, observedAt + MARKET_METADATA_MAX_AGE_MS)).toBe(false);
  const delivery = createBinanceCatalogue({ ...input, snapshot: { ...input.snapshot, usdm: capture([{ ...futures, contractType: "CURRENT_QUARTER" }]) } },
    loadFuturesFees("standard-estimate"));
  expect(delivery.isEligible(id, observedAt)).toBe(false);
});

it("admits only a fresh bounded BTC research catalogue and retains the public proof identity", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-guarded-catalogue-"));
  const requested: string[] = [];
  const request: typeof fetch = async (input) => {
    const url = new URL(String(input));
    requested.push(url.pathname.split("/").at(-1)!);
    if (url.pathname.endsWith("/exchangeInfo")) return Response.json({ symbols: [{ ...spot, symbol: "BTCUSDT", baseAsset: "BTC",
      quoteAsset: "USDT" }] });
    if (url.pathname.endsWith("/ticker/24hr")) return Response.json([{ symbol: "BTCUSDT", quoteVolume: "30000000", closeTime: Date.now() }]);
    return Response.json({ lastUpdateId: 1, bids: [["100.00", "2"]], asks: [["100.01", "2"]] });
  };
  const id = "binance:spot:BTCUSDT";
  try {
    const guarded = guardedSpotCatalogue(directory, request);
    expect(guarded.catalogue.isEligible(id)).toBe(false);
    await guarded.prepare(new AbortController().signal);
    expect(requested).toEqual(["exchangeInfo", "24hr", "depth"]);
    expect(guarded.catalogue.isEligible(id)).toBe(true);
    expect(guarded.catalogue.isEligible(id, Date.now() + MARKET_METADATA_MAX_AGE_MS)).toBe(false);
    expect(guarded.catalogue.isEligible("binance:spot:ETHUSDT")).toBe(false);
    expect(guarded.evidence()).toMatchObject({ sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

it("reloads a valid replacement snapshot atomically and preserves the current view after rejected changes", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-catalogue-reload-"));
  const path = join(directory, "catalogue.json");
  const now = Date.now();
  const sameInstrument = "binance:spot:LTCUSDC";
  const snapshot = (stamp: number, status = "TRADING") => ({ spot: { ...capture([{ ...spot, status }]), observedAt: stamp },
    evidence: { [sameInstrument]: { ...evidence, liquidity: { ...evidence.liquidity, observedAt: stamp } } } });
  try {
    writeFileSync(path, JSON.stringify(snapshot(now - 1000)));
    const catalogue = createReloadableBinanceCatalogue(path);
    const signal = new AbortController().signal;
    expect(catalogue.isEligible(sameInstrument, now)).toBe(true);
    writeFileSync(path, JSON.stringify(snapshot(now, "BREAK")));
    await catalogue.refresh(signal);
    expect(catalogue.isEligible(sameInstrument, now)).toBe(false);
    expect(catalogue.find(sameInstrument)?.tradingStatus).toBe("BREAK");
    writeFileSync(path, JSON.stringify(snapshot(now - 1500)));
    await expect(catalogue.refresh(signal)).rejects.toThrow(/non-regressive/);
    expect(catalogue.find(sameInstrument)?.tradingStatus).toBe("BREAK");
    writeFileSync(path, "{");
    await expect(catalogue.refresh(signal)).rejects.toThrow();
    expect(catalogue(all).observedAt.spot).toBe(now);
  } finally { rmSync(path, { force: true }); rmdirSync(directory); }
});

it("keeps Spot and Futures filters independent and accepts arbitrary assets and delivery symbols", () => {
  const fixture = binanceCatalogueFixture(all);
  const instruments = fixture.rows.filter(({ symbol }) => symbol === "SOLUSDT");
  expect(instruments).toEqual([
    expect.objectContaining({ id: "binance:spot:SOLUSDT", rules: expect.objectContaining({ marketMinNotional: "5", marketQuantityStep: null }), reasons: [] }),
    expect.objectContaining({ id: "binance:usdm:SOLUSDT", rules: expect.objectContaining({ priceTick: "0.01", quantityStep: "0.001",
      marketMinNotional: "20", marketQuantityStep: "0.01" }), reasons: [] }),
  ]);
  expect(fixture.rows.map(({ id }) => id)).toContain("binance:usdm:BTCUSDT_261225");
  expect(fixture.rows.map(({ id }) => id)).toContain("binance:spot:ETHBTC");
  expect(fixture.rows.find(({ symbol }) => symbol === "ETHUSDC")?.reasons).toEqual(["insufficient-liquidity"]);
});

it("normalizes explicit market applicability and ages cached rules and liquidity independently of fixtures", () => {
  const catalogue = createBinanceCatalogue({ source: "cached", snapshot: { spot: capture([spot]),
    evidence: { "binance:spot:LTCUSDC": evidence } } });
  const data = catalogue({ ...all, eligibility: "eligible" }, observedAt);
  expect(data).toMatchObject({ source: "cached", observedAt: { spot: observedAt, usdm: null }, total: 1 });
  expect(data.rows[0]).toMatchObject({
    rules: { priceTick: "0.01", minPrice: null, quantityStep: "0.025", marketQuantityStep: null,
      marketMinNotional: "4", marketMaxNotional: null },
    fee: { buyTaker: "0", sellTaker: "0.0005" },
  });
  const expired = observedAt + MARKET_METADATA_MAX_AGE_MS;
  expect(catalogue({ ...all, eligibility: "eligible" }, expired).total).toBe(0);
  expect(catalogue({ ...all, eligibility: "rejected" }, expired).rows[0]?.reasons).toEqual(["stale-rules", "stale-liquidity"]);
});

it("reports mismatched or missing authority without using precision as a fallback or hiding status", () => {
  const malformed = { ...spot, status: "BREAK", isSpotTradingAllowed: false, orderTypes: ["LIMIT"],
    filters: spot.filters.map((filter) => filter.filterType === "PRICE_FILTER" ? { ...filter, tickSize: "bad" } : filter) };
  const futures = { ...spot, contractType: "PERPETUAL", marginAsset: "USDC", quantityPrecision: 8,
    filters: spot.filters.filter((filter) => filter.filterType !== "LOT_SIZE") };
  const catalogue = createBinanceCatalogue({ source: "cached", snapshot: {
    spot: capture([malformed, spot, null]), usdm: capture([futures]),
  } });
  const view = catalogue(all, observedAt);
  expect(view.ignoredRows).toBe(2);
  expect(view.rows[0]?.reasons).toEqual(expect.arrayContaining(["not-trading", "spot-disabled", "market-order-unavailable",
    "price-filter-unavailable", "fee-unavailable", "liquidity-unavailable", "resource-budget-unavailable", "duplicate-instrument"]));
  expect(view.rows[1]?.rules.marketMinNotional).toBeNull();
  expect(view.rows[1]?.rules.quantityStep).toBeNull();
  expect(view.rows[1]?.reasons).toEqual(expect.arrayContaining(["quantity-filter-unavailable", "market-lot-filter-unavailable", "minimum-notional-unavailable"]));
  const inapplicable = { ...spot, filters: spot.filters.map((filter) => ({ ...filter, applyToMarket: false, applyMinToMarket: false })) };
  expect(createBinanceCatalogue({ source: "cached", snapshot: { spot: capture([inapplicable]) } })(all, observedAt)
    .rows[0]?.reasons).toContain("minimum-notional-unavailable");
});

it("paginates an arbitrary instrument universe with case-insensitive search and strict query bounds", () => {
  const many = Array.from({ length: 153 }, (_, index) => ({ ...spot, symbol: `NEW${index}USDC`, baseAsset: `NEW${index}` }));
  const catalogue = createBinanceCatalogue({ source: "fixture", snapshot: { spot: capture(many) } });
  expect(catalogue({ ...all, search: "usdc", page: 7 })).toMatchObject({ total: 153, rows: expect.any(Array) });
  expect(catalogue({ ...all, search: "usdc", page: 7 }).rows).toHaveLength(3);
  expect(catalogue({ ...all, search: "NEW152/USDC" }).rows[0]?.symbol).toBe("NEW152USDC");
  expect(readBinanceCatalogueQuery(new URLSearchParams("page=0"))).toBeNull();
  expect(readBinanceCatalogueQuery(new URLSearchParams("product=spot&product=usdm"))).toBeNull();
});

it("exposes the bounded terminal GET and keeps unavailable snapshots distinct", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-catalogue-"));
  const path = join(directory, "snapshot.json");
  const app = buildApiApp();
  const absent = buildApiApp(undefined, undefined, loadBinanceCatalogue(path));
  try {
    const read = await app.inject("/terminal/catalogue?product=usdm&eligibility=rejected");
    expect(read.headers["cache-control"]).toBe("no-store");
    expect(read.json().rows.every((row: { product: string; reasons: string[] }) => row.product === "usdm" && row.reasons.length)).toBe(true);
    expect((await app.inject("/terminal/catalogue?page=1.4")).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/terminal/catalogue" })).statusCode).toBe(404);
    expect((await absent.inject("/terminal/catalogue")).json()).toMatchObject({ source: "unavailable", total: 0 });
    writeFileSync(path, JSON.stringify({ spot: capture([spot]), evidence: { "binance:spot:LTCUSDC": evidence } }));
    expect(loadBinanceCatalogue(path)(all, observedAt)).toMatchObject({ source: "cached", total: 1 });
  } finally {
    await app.close();
    await absent.close();
    rmSync(path, { force: true });
    rmdirSync(directory);
  }
});
