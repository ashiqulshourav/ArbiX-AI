import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { buildApiApp } from "../api/app.js";
import { createBinanceCatalogue } from "../market/binance-catalogue.js";
import { BinanceMarketIntelligence } from "../market/binance-market-intelligence.js";
import { ShadowResearchSession } from "./shadow-session.js";
import { ResearchWorkspace } from "./research-workspace.js";

const minute = 60_000;
const boundary = Date.UTC(2026, 11, 22, 12);
const symbol = "BTCUSDT";
const instrumentId = "binance:spot:BTCUSDT";
const exchangeInfo = { symbols: [{ symbol, status: "TRADING", isSpotTradingAllowed: true, baseAsset: "BTC",
  quoteAsset: "USDT", orderTypes: ["MARKET"], filters: [
    { filterType: "PRICE_FILTER", tickSize: "0.01", minPrice: "0.01", maxPrice: "1000000" },
    { filterType: "LOT_SIZE", stepSize: "0.0001", minQty: "0.0001", maxQty: "9000" },
    { filterType: "MARKET_LOT_SIZE", stepSize: "0", minQty: "0", maxQty: "100" },
    { filterType: "MIN_NOTIONAL", minNotional: "5", applyToMarket: true },
  ] }] };
const candlesAt = (slot: number) => Array.from({ length: 44 }, (_, index) => {
  const time = slot - (44 - index) * minute;
  return { time, closeTime: time + minute - 1, open: "100", high: "100.10", low: "99.90", close: "100", volume: "100" };
});

it("uses the bounded shared Binance REST path and rejects unqualified public scope", async () => {
  const now = boundary + 2000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  let quoteVolume = "11000000";
  const request = vi.fn(async (input: URL | RequestInfo) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("exchangeInfo")) return Response.json(exchangeInfo);
    if (url.pathname.endsWith("24hr")) return Response.json([{ symbol, quoteVolume, closeTime: now }]);
    if (url.pathname.endsWith("klines")) return Response.json(candlesAt(boundary).map((bar) =>
      [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.closeTime]));
    return Response.json({ lastUpdateId: 100, bids: [["99.99", "5"]], asks: [["100.01", "5"]] });
  });
  const market = new BinanceMarketIntelligence(createBinanceCatalogue(), { request, shadowReads: true, hasCapacity: () => true });
  try {
    expect(request).not.toHaveBeenCalled();
    const signal = new AbortController().signal;
    const scope = await market.shadowScope([symbol], signal);
    expect(scope?.liquid.has(symbol)).toBe(true);
    const row = scope!.catalogue.find(instrumentId)!;
    expect(await market.sampleShadow(row, signal)).toMatchObject({ availableAt: now, book: { updateId: 100, observedAt: now } });
    expect(request.mock.calls.map(([arg]) => new URL(String(arg)).pathname)).toEqual([
      "/api/v3/exchangeInfo", "/api/v3/ticker/24hr", "/api/v3/klines", "/api/v3/depth",
    ]);
    quoteVolume = "9999999";
    expect((await market.shadowScope([symbol], signal))?.liquid.size).toBe(0);
  } finally { await market.close(); clock.mockRestore(); }
});

it("persists unique observations, resumes stopped and rejects duplicate or overlapping starts", async () => {
  const folder = await mkdtemp(join(tmpdir(), "arbix-shadow-session-"));
  let slot = boundary;
  let now = slot + 1000;
  let update = 20;
  const catalogue = createBinanceCatalogue({ source: "cached", snapshot: { spot: { observedAt: now, exchangeInfo } } });
  const market = {
    shadowScope: vi.fn(async () => ({ observedAt: now, catalogue, liquid: new Set([symbol]) })),
    sampleShadow: vi.fn(async () => ({ candles: candlesAt(slot), availableAt: now + 10,
      book: { observedAt: now + 5, updateId: update, bids: [{ price: "99.99", quantity: "5" }],
        asks: [{ price: "100.01", quantity: "5" }] } })),
  };
  const wait = async (ms: number) => { now += ms; };
  try {
    const before = new ShadowResearchSession(folder, market, () => now, wait);
    await before.restore(new AbortController().signal);
    expect(market.shadowScope).not.toHaveBeenCalled();
    before.start({ symbols: [symbol], minutes: 1 });
    expect(() => before.start({ symbols: [symbol], minutes: 1 })).toThrow(/already/);
    await vi.waitFor(() => expect(before.view()).toMatchObject({ state: "stopped", saved: 1 }), { interval: 5 });
    await before.close();
    const firstId = before.view().sessionId!;
    expect(JSON.parse(await readFile(join(folder, "sessions", `${firstId}.json`), "utf8"))).toMatchObject({ sessionId: firstId, saved: 1 });

    const reopened = new ShadowResearchSession(folder, market, () => now, wait);
    await reopened.restore(new AbortController().signal);
    expect(reopened.view()).toMatchObject({ state: "idle", results: expect.arrayContaining([
      expect.objectContaining({ strategyId: "breakout", samples: 1, closed: 0, open: false }),
    ]) });
    slot += 5 * minute;
    now = slot + 1000;
    reopened.start({ symbols: [symbol], minutes: 1 });
    const skippedId = reopened.view().sessionId!;
    await vi.waitFor(() => expect(reopened.view()).toMatchObject({ state: "stopped", saved: 0 }), { interval: 5 });
    expect(reopened.view().instruments[0]?.reason).toMatch(/Repeated/);
    slot += minute;
    now = slot + 1000;
    update++;
    reopened.start({ symbols: [symbol], minutes: 1 });
    await vi.waitFor(() => expect(reopened.view()).toMatchObject({ state: "stopped", saved: 1 }), { interval: 5 });
    const tape = JSON.parse(await readFile(join(folder, "BTCUSDT.shadow.json"), "utf8"));
    expect(tape.bars.map((bar: { book: { updateId: number }; newSession: boolean }) => [bar.book.updateId, bar.newSession]))
      .toEqual([[20, true], [21, true]]);
    await reopened.close();
    const lastId = reopened.view().sessionId!;
    expect(new Set([firstId, skippedId, lastId]).size).toBe(3);
    expect(tape.bars.map((bar: { sessionId: string }) => bar.sessionId)).toEqual([firstId, lastId]);
    expect(JSON.parse(await readFile(join(folder, "sessions", `${skippedId}.json`), "utf8"))).toMatchObject({ saved: 0 });
  } finally { await rm(folder, { recursive: true }); }
});

it("cancels in-flight preflight and settles Stop without saving fabricated observations", async () => {
  const folder = await mkdtemp(join(tmpdir(), "arbix-shadow-cancel-"));
  const market = { sampleShadow: vi.fn(), shadowScope: vi.fn((_symbols: readonly string[], signal: AbortSignal) =>
    new Promise<undefined>((resolve) => signal.addEventListener("abort", () => resolve(undefined), { once: true }))) };
  const catalogue = createBinanceCatalogue();
  const intelligence = new BinanceMarketIntelligence(catalogue);
  const session = new ShadowResearchSession(folder, market);
  const research = new ResearchWorkspace({ interactive: true, catalogue, market: intelligence, shadow: session });
  const app = buildApiApp(undefined, undefined, catalogue, intelligence, undefined, research);
  const preview = buildApiApp();
  try {
    const start = { method: "POST" as const, url: "/terminal/research/shadow-start", payload: { symbols: [symbol], minutes: 1 } };
    expect((await app.inject("/terminal/research")).json().shadow.state).toBe("idle");
    expect((await preview.inject(start)).statusCode).toBe(409);
    expect(market.shadowScope).not.toHaveBeenCalled();
    expect((await app.inject({ ...start, headers: { origin: "https://example.com" } })).statusCode).toBe(403);
    expect((await app.inject(start)).json().shadow.state).toBe("running");
    expect((await app.inject({ method: "POST", url: "/terminal/research/shadow-stop", payload: {} })).json().shadow.state).toBe("stopped");
    expect(session.view()).toMatchObject({ state: "stopped", saved: 0, results: [] });
    expect(market.sampleShadow).not.toHaveBeenCalled();
  } finally {
    await preview.close();
    await app.close();
    await rm(folder, { recursive: true });
  }
});

it("restores saved shadow scopes in read-only preview and rejects Start without capture or writes", async () => {
  const folder = await mkdtemp(join(tmpdir(), "arbix-shadow-preview-"));
  const market = { shadowScope: vi.fn(), sampleShadow: vi.fn() };
  const preview = new ShadowResearchSession(folder, market);
  const signal = new AbortController().signal;
  const missing = new ShadowResearchSession(join(folder, "absent"), market);
  const catalogue = createBinanceCatalogue();
  const intelligence = new BinanceMarketIntelligence(catalogue);
  const research = new ResearchWorkspace({ interactive: false, catalogue, market: intelligence, shadow: preview });
  const app = buildApiApp(undefined, undefined, catalogue, intelligence, undefined, research);
  try {
    await expect(missing.restore(signal, { createDirectory: false })).rejects.toMatchObject({ code: "ENOENT" });
    const observation = { ...candlesAt(boundary).at(-1), availableAt: boundary + 1000, metadataAt: boundary,
      sessionStartedAt: boundary, sessionEndsAt: boundary + minute, newSession: true,
      book: { observedAt: boundary + 999, availableAt: boundary + 1000, updateId: 20, bids: [["99.99", "5"]], asks: [["100.01", "5"]] } };
    const tape = JSON.stringify({ version: 1, symbol, rules: { step: "0.0001", minimum: "0.0001", maximum: "100", minNotional: "5",
      rules: { marketMaxNotional: null } }, bars: [observation] });
    const file = join(folder, "BTCUSDT.shadow.json");
    await writeFile(file, tape);
    await preview.restore(signal, { createDirectory: false });
    const result = (await app.inject("/terminal/research")).json();
    expect(result).toMatchObject({ interactive: false, shadow: { state: "idle", saved: 0 } });
    expect(result.shadow.results).toHaveLength(6);
    expect((await app.inject({ method: "POST", url: "/terminal/research/shadow-start",
      payload: { symbols: [symbol], minutes: 1 } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: "/terminal/session/start", payload: {} })).statusCode).toBe(409);
    expect(market.shadowScope).not.toHaveBeenCalled();
    expect(market.sampleShadow).not.toHaveBeenCalled();
    expect(await readFile(file, "utf8")).toBe(tape);
  } finally {
    await app.close();
    await rm(folder, { recursive: true });
  }
});

it("refreshes expiring metadata during a longer run and persists each observation's own bounds", async () => {
  const folder = await mkdtemp(join(tmpdir(), "arbix-shadow-longer-"));
  let now = boundary + 1000;
  let update = 100;
  let refreshes = 0;
  const market = {
    shadowScope: vi.fn(async () => {
      const info = structuredClone(exchangeInfo);
      info.symbols[0]!.filters[2]!.maxQty = refreshes++ === 0 ? "100" : "80";
      return { observedAt: now, liquid: new Set([symbol]),
        catalogue: createBinanceCatalogue({ source: "cached", snapshot: { spot: { observedAt: now, exchangeInfo: info } } }) };
    }),
    sampleShadow: vi.fn(async () => ({ candles: candlesAt(Math.floor(now / minute) * minute), availableAt: now + 10,
      book: { observedAt: now + 5, updateId: update++, bids: [{ price: "99.99", quantity: "5" }],
        asks: [{ price: "100.01", quantity: "5" }] } })),
  };
  try {
    const session = new ShadowResearchSession(folder, market, () => now, async (ms) => { now += ms; });
    session.start({ symbols: [symbol], minutes: 6 });
    await vi.waitFor(() => expect(session.view()).toMatchObject({ state: "stopped", saved: 6 }), { interval: 5 });
    const tape = JSON.parse(await readFile(join(folder, "BTCUSDT.shadow.json"), "utf8"));
    expect(market.shadowScope).toHaveBeenCalledTimes(2);
    expect(tape.bars.map((bar: { execution: { maximum: string } }) => bar.execution.maximum)).toEqual(["100", "100", "100", "100", "80", "80"]);
    await session.close();
    const reopened = new ShadowResearchSession(folder, market, () => now);
    await reopened.restore(new AbortController().signal);
    expect(reopened.view()).toMatchObject({ state: "idle", results: expect.arrayContaining([expect.objectContaining({ samples: 6 })]) });
    await reopened.close();
  } finally { await rm(folder, { recursive: true }); }
});
