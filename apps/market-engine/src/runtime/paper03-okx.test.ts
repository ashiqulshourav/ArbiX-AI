import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scanArbitrage } from "../arbitrage/arbitrage-scanner.js";
import { TRADING_FEES } from "../config/trading-fees.js";
import type { ExchangeId, MarketDiscoveryResult, SpotMarket } from "../market/market-discovery.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { normalizeOkxSpotInstrument } from "../market/okx-spot-rules.js";
import { orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook } from "../orderbook/order-book.js";
import { createOfflinePaper03Profile, OFFLINE_PAPER03_VENUES } from "../ops/paper03-profile.js";
import { EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import type { InitialWalletBalances } from "../portfolio/virtual-wallet.js";
import { MarketEngineRuntime, type MarketEngineRuntimeConfig } from "./market-engine-runtime.js";

const symbol = "BTC/USDT";
const allocations = { binance: "13", bybit: "13", okx: "13" };
const allFunded = { binance: { USDT: "6.4", BTC: "0.06" }, bybit: { USDT: "6.4", BTC: "0.06" },
  okx: { USDT: "6.4", BTC: "0.06" } };
const okxRow = { instType: "SPOT", instId: "BTC-USDT", state: "live", baseCcy: "BTC", quoteCcy: "USDT",
  tickSz: "0.01", lotSz: "0.002", minSz: "0.002", maxMktSz: "0.06" };
const ordered = OFFLINE_PAPER03_VENUES.flatMap((buy) =>
  OFFLINE_PAPER03_VENUES.filter((sell) => sell !== buy).map((sell) => [buy, sell] as const));

describe("Phase 3 offline OKX", () => {
  let directory: string;
  let database: EngineDatabase;
  let runtime: MarketEngineRuntime | undefined;
  let okx: SpotMarket | undefined;
  let prices: Record<ExchangeId, number>;
  const query = (statement: string) => database.connection.prepare(statement).get();
  const readStatus = () => runtime!.getPaperExecutionMonitor().paperMonitor;

  function findCandidate(market: MappedMarket, buy: ExchangeId, sell: ExchangeId) {
    return scanArbitrage({ markets: [market], exchanges: OFFLINE_PAPER03_VENUES,
      quantities: { [market.symbol]: "0.06" }, manager: orderBookManager }).opportunities
      .find(({ buyExchange, sellExchange }) => buyExchange === buy && sellExchange === sell)!;
  }

  function normalizeOkx(observedAt = Date.now(), minimum = "5") {
    return normalizeOkxSpotInstrument(okxRow, { instrument: "BTC-USDT", source: "fixture rules", version: "1", observedAt,
      minimumMarketNotional: { asset: "USDT", amount: minimum }, maximumMarketSizeAsset: "BTC" });
  }

  function bookPrices(buy: ExchangeId, sell: ExchangeId) {
    prices = { binance: 102, bybit: 102, okx: 102 };
    prices[buy] = 98;
    prices[sell] = 105;
  }

  function loadBook(venue: ExchangeId, book: OrderBook, depth = "1") {
    const bid = prices[venue];
    book.loadSnapshot({ updateId: 1, bids: [{ price: String(bid), quantity: depth }],
      asks: [{ price: String(bid + 1), quantity: depth }] });
  }

  const subscribed = vi.fn();
  const discover = vi.fn(async (): Promise<MarketDiscoveryResult> => {
    const base: SpotMarket = { exchange: "binance", exchangeSymbol: "BTCUSDT", symbol, baseAsset: "BTC",
      quoteAsset: "USDT", priceTickSize: "0.01", quantityStepSize: "0.001", minQuantity: "0.001", minNotional: "5" };
    const markets: SpotMarket[] = [base, { ...base, exchange: "bybit" }, { ...base, exchange: "gate", exchangeSymbol: "BTC_USDT" },
      { ...base, symbol: "ETH/USDT", baseAsset: "ETH", exchangeSymbol: "ETHUSDT" }];
    if (okx) markets.push(okx);
    return { markets, exchangeCounts: { binance: 1, bybit: 1, okx: okx ? 1 : 0, gate: 1 },
      matchedMarkets: new Map([[symbol, markets]]), failedExchanges: [] };
  });

  function makeRuntime(options: { initial?: InitialWalletBalances; config?: MarketEngineRuntimeConfig; allocation?: typeof allocations } = {}) {
    const { initial = allFunded, config, allocation = allocations } = options;
    const profile = createOfflinePaper03Profile("100", symbol, initial, allocation);
    return new MarketEngineRuntime({ enablePaperAutomation: true, paper03: profile,
      executionPersistence: new ExecutionPersistenceRepository(database), offlinePaper03: {
        discover,
        createAdapters: (markets) => markets.flatMap((market) => OFFLINE_PAPER03_VENUES
          .filter((venue) => market.exchanges[venue]).map((venue) => ({
            start() {
              subscribed(venue, market.symbol);
              const book = new OrderBook();
              orderBookManager.register(venue, market.symbol, book);
              orderBookManager.setConnectionState(venue, market.symbol, "connected");
              loadBook(venue, book);
            },
            async stop() { orderBookManager.remove(venue, market.symbol); },
          }))),
      }, ...config });
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "performance", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network is unavailable in the offline test."); }));
    subscribed.mockClear();
    discover.mockClear();
    directory = mkdtempSync(join(tmpdir(), "arbix-okx-offline-"));
    database = new EngineDatabase({ path: join(directory, "paper.sqlite") });
    runtime = undefined;
    okx = normalizeOkx();
    bookPrices("binance", "okx");
  });

  afterEach(async () => {
    try { await runtime?.stopForProcessExit(); }
    finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
      orderBookManager.clear();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  async function refreshAndRecheck() {
    for (const venue of OFFLINE_PAPER03_VENUES) {
      const book = orderBookManager.get(venue, symbol);
      if (book) loadBook(venue, book);
    }
    await vi.advanceTimersByTimeAsync(250);
  }

  it.each(ordered)("ranks and durably settles %s buy / %s sell through the same delayed admission", async (buyExchange, sellExchange) => {
    runtime = makeRuntime();
    bookPrices(buyExchange, sellExchange);
    expect(runtime.getStatus().masterState).toBe("STOPPED");
    expect(discover).not.toHaveBeenCalled();
    await runtime.start();
    await vi.advanceTimersByTimeAsync(1);
    expect(subscribed.mock.calls).toEqual(OFFLINE_PAPER03_VENUES.map((venue) => [venue, symbol]));
    expect(discover).toHaveBeenCalledWith(expect.any(AbortSignal), { venues: OFFLINE_PAPER03_VENUES, symbol });
    expect(readStatus().marketEconomics?.directions.map(({ buyExchange, sellExchange }) => [buyExchange, sellExchange])).toEqual(ordered);
    expect(readStatus().marketEconomics?.directions.every(({ freshness, quote }) =>
      freshness === "fresh" && quote?.funding === "funded")).toBe(true);
    expect(readStatus().automation?.lastCandidate).toMatchObject({ buyExchange, sellExchange, quantity: "0.06", recheckedAt: null });
    expect(query("SELECT COUNT(*) AS total FROM capital_reservations")).toEqual({ total: 0 });
    await refreshAndRecheck();
    expect(runtime.getStatus().paperAutomation).toMatchObject({ state: "paused", submissions: 1 });
    expect(readStatus().marketEconomics?.directions.filter(({ quote }) => quote !== null)).toHaveLength(6);
    expect(query("SELECT buy_exchange, sell_exchange, buy_fee, sell_fee, net_profit FROM paper_trades")).toEqual({
      buy_exchange: buyExchange, sell_exchange: sellExchange, buy_fee: "0.00594", sell_fee: "0.0063", net_profit: "0.34776",
    });
    expect(query("SELECT status FROM capital_reservations")).toEqual({ status: "RELEASED" });
    expect(runtime.wallet.getBalance(buyExchange, "USDT")).toBe("0.45406");
    expect(runtime.wallet.getBalance(sellExchange, "BTC")).toBe("0");
    await vi.advanceTimersByTimeAsync(1_001);
    expect(query("SELECT COUNT(*) AS total FROM execution_cycles")).toEqual({ total: 1 });
  });

  it("excludes a better unfunded OKX buy and reports directional funding", async () => {
    const { BTC } = allFunded.okx;
    runtime = makeRuntime({ initial: { ...allFunded, okx: { BTC } } });
    bookPrices("okx", "bybit");
    await runtime.start();
    await vi.advanceTimersByTimeAsync(1);
    expect(readStatus().marketEconomics?.directions.find((entry) => entry.buyExchange === "okx" && entry.sellExchange === "bybit")
      ?.quote).toMatchObject({ funding: "unfunded", netProfit: "0.34776" });
    expect(readStatus().automation?.lastCandidate).toMatchObject({ buyExchange: "binance", sellExchange: "bybit" });
  });

  it.each(["rules", "fees"] as const)("excludes OKX with missing %s and keeps the funded Binance–Bybit route", async (missing) => {
    const saved = TRADING_FEES.okx!;
    try {
      if (missing === "rules") okx = normalizeOkxSpotInstrument(okxRow);
      else delete TRADING_FEES.okx;
      runtime = makeRuntime({ initial: { binance: { USDT: "13" }, bybit: { BTC: "0.13" } } });
      bookPrices("binance", "bybit");
      await runtime.start();
      await vi.advanceTimersByTimeAsync(1);
      expect(subscribed.mock.calls).toEqual([["binance", symbol], ["bybit", symbol]]);
      expect(readStatus().automation?.lastCandidate).toMatchObject({ buyExchange: "binance", sellExchange: "bybit" });
      expect(readStatus().marketEconomics?.directions.filter(({ freshness }) => freshness === "unavailable")).toHaveLength(4);
    } finally {
      TRADING_FEES.okx = saved;
    }
  });

  it("ignores stale OKX books and uses the existing depth checks", async () => {
    runtime = makeRuntime({ config: { enablePaperAutomation: false } });
    await runtime.start();
    await vi.advanceTimersByTimeAsync(2_001);
    loadBook("binance", orderBookManager.get("binance", symbol)!);
    loadBook("bybit", orderBookManager.get("bybit", symbol)!);
    expect(runtime.scan().diagnostics.staleOrderBook).toBe(4);
    loadBook("okx", orderBookManager.get("okx", symbol)!, "0.001");
    expect(runtime.scan().diagnostics.depthCalculationFailed).toBe(4);
    TRADING_FEES.okx!.taker = -1;
    try {
      expect(runtime.scan().diagnostics.unavailableTradingFees).toBe(4);
    } finally {
      TRADING_FEES.okx!.taker = 0.001;
    }
  });

  it("expires captured OKX rule evidence even when replaying it at metadata refresh", async () => {
    okx = normalizeOkx(Date.now() - 239_000);
    runtime = makeRuntime({ config: { enablePaperAutomation: false } });
    await runtime.start();
    await vi.advanceTimersByTimeAsync(61_000);
    expect(discover).toHaveBeenCalledTimes(2);
    for (const venue of OFFLINE_PAPER03_VENUES) loadBook(venue, orderBookManager.get(venue, symbol)!);
    expect(runtime.scan().diagnostics.staleMarketMetadata).toBe(4);
    expect(runtime.scan().opportunities.some((route) => route.buyExchange === "okx" || route.sellExchange === "okx")).toBe(false);
  });

  it.each(["capital", "risk", "inventory hold"] as const)("denies a candidate at recheck due to %s", async (guard) => {
    runtime = makeRuntime({ config: guard === "risk" ? { risk: { maxTradeExposure: "6.2" } } : undefined });
    await runtime.start();
    await vi.advanceTimersByTimeAsync(1);
    const [market] = runtime.getMarkets();
    const candidate = findCandidate(market!, "binance", "okx");
    if (guard === "capital") runtime.updateCapitalConfig({ exchangeAllocations: { ...allocations, okx: "5" } });
    if (guard === "inventory hold") {
      expect(runtime.capitalManager.reserve({ buyExchange: "binance", sellExchange: "okx", amount: "1",
        quoteAsset: "USDT", quantityAsset: "BTC", quantity: "0.01", buyQuoteRequired: "1", sellBaseRequired: "0.01" },
      runtime.wallet)).toMatchObject({ allowed: true });
    }
    if (guard === "risk") {
      // Queue from valid books, then exceed the configured exposure limit in the recheck books.
      prices = { binance: 104, bybit: 105, okx: 108 };
    } else {
      expect(runtime.paperExecutor.checkAdmission(candidate, market!)).toMatchObject({ allowed: false });
    }
    await refreshAndRecheck();
    expect(runtime.getStatus().paperAutomation?.lastOutcome).toMatch(/rejected on recheck/i);
    expect(runtime.getStatus().paperAutomation?.lastOutcome).toMatch(guard === "risk" ? /risk.*exposure/i
      : guard === "capital" ? /capital/i : /balance|inventory|available/i);
    expect(query("SELECT COUNT(*) AS total FROM execution_cycles")).toEqual({ total: 0 });
    if (guard === "inventory hold") {
      runtime.capitalManager.rollbackReservationCreation(runtime.capitalManager.getReservations()[0]!.id);
    }
  });

  it("does not admit a positive fixture quote below the 0.01 USDT trial floor", async () => {
    runtime = makeRuntime({ config: { risk: { minNetProfit: "0.001" } } });
    prices = { binance: 99, bybit: 99, okx: 100.34 };
    await runtime.start();
    await vi.advanceTimersByTimeAsync(1);
    expect(readStatus().marketEconomics?.bestFundedQuote?.netProfit).toBe("0.0083796");
    expect(readStatus().marketEconomics?.minimumNetProfit).toBe("0.01");
    expect(readStatus().automation?.lastCandidate).toBeNull();
  });

  it("reports exact known minimums and enforces the marked seed ceiling without opening fixture adapters", async () => {
    expect(() => createOfflinePaper03Profile("100", symbol, { okx: { USDT: "40.0001" } }, allocations))
      .toThrow(/40\.0001 USDT/);
    runtime = makeRuntime({ initial: {} });
    await expect(runtime.start()).rejects.toThrow(/binance buy \/ okx sell: 5\.005 USDT \+ 0\.05 BTC, 5\.005 USDT hold per venue/);
    expect(subscribed).not.toHaveBeenCalled();
    expect(() => makeRuntime({ config: { offlinePaper03: undefined } })).toThrow(/requires Binance and Bybit only/);
  });

  it("keeps the OKX partial fill, fees and reservation across reopen and releases only after durable reconciliation", async () => {
    bookPrices("okx", "binance");
    runtime = makeRuntime();
    await runtime.start();
    await vi.advanceTimersByTimeAsync(1);
    const execute = runtime.paperExecutor.execute.bind(runtime.paperExecutor);
    vi.spyOn(runtime.paperExecutor, "execute").mockImplementation((candidate, market, _outcomes, identity) =>
      execute(candidate, market, { buy: { status: "partial", filledQuantity: "0.03" }, sell: { status: "filled" } }, identity));
    await refreshAndRecheck();
    const [market] = runtime.getMarkets();
    const newer = findCandidate(market!, "okx", "binance");
    const cycleId = (query("SELECT id FROM execution_cycles") as { id: string }).id;
    expect(readStatus().executions[0]).toMatchObject({ status: "unresolved",
      buyLeg: { exchange: "okx", status: "partial", feeAsset: "USDT", feeAmount: "0.00297" } });
    const before = runtime.wallet.getPortfolioSummary();
    expect(query("SELECT status FROM capital_reservations")).toEqual({ status: "ACTIVE" });
    expect((await runtime.stop()).state).toBe("ERROR");
    const path = database.path;
    database.close();
    database = new EngineDatabase({ path });
    runtime = makeRuntime({ config: { enablePaperAutomation: false } });
    expect(runtime.wallet.getPortfolioSummary()).toEqual(before);
    expect(runtime.getStatus()).toMatchObject({ unresolvedExecutionCount: 1, paperAutomation: { state: "disabled" }, canStart: false });
    expect(await runtime.start().catch(String)).toMatch(/latch|emergency|unresolved/i);
    expect(query("SELECT status FROM capital_reservations")).toEqual({ status: "ACTIVE" });
    expect(runtime.paperExecutor.reconcileExecution(cycleId, newer, market!, { buy: { status: "filled" } })).toMatchObject({ success: true });
    expect(query("SELECT status FROM capital_reservations")).toEqual({ status: "RELEASED" });
    expect(query("SELECT buy_fee, sell_fee, net_profit FROM paper_trades")).toEqual({
      buy_fee: "0.00594", sell_fee: "0.0063", net_profit: "0.34776",
    });
    expect(runtime.getStatus().paperAutomation?.state).toBe("disabled");
    expect(runtime.getStatus().canStart).toBe(false);
  });
});
