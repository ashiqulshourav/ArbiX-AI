import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApiApp } from "../api/app.js";
import { discoverMarkets } from "../market/market-discovery.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { emptyArbitrageScan, scanArbitrage } from "../arbitrage/arbitrage-scanner.js";
import { MultiCoinOrderBookManager, orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { MARKET_METADATA_MAX_AGE_MS, MARKET_METADATA_REFRESH_MS } from "../market/market-rule-metadata.js";
import { OrderBook } from "../orderbook/order-book.js";
import { EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import { MarketEngineRuntime, type MarketEngineRuntimeConfig } from "./market-engine-runtime.js";
import { OpportunityRecorder } from "../arbitrage/opportunity-recorder.js";
import { createPaper03Profile, PAPER03_VENUES, PAPER03_WINDOW_MS, selectPaper03Quantity } from "../ops/paper03-profile.js";
import { PaperExecutionCoordinator } from "./paper-execution-coordinator.js";
import { PaperMarketEconomics } from "./paper-market-economics.js";
import { CONFIGURED_SPOT_FEE_MODEL, RECEIVED_SPOT_FEE_MODEL } from "../config/trading-fees.js";
import { loadSpotFeeConfig, SPOT_FEES_ENV } from "../config/spot-fee-config.js";

const adapterStops = vi.hoisted(() => ({
  binance: vi.fn(),
  bybit: vi.fn(),
  okx: vi.fn(),
}));
const adapterStarts = vi.hoisted(() => ({
  binance: vi.fn(),
  bybit: vi.fn(),
  okx: vi.fn(),
}));

vi.mock("../market/market-discovery.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../market/market-discovery.js")>();
  return {
    ...actual,
    discoverMarkets: vi.fn(),
  };
});

vi.mock("../adapters/binance/binance-orderbook-client.js", () => ({
  BinanceOrderBookClient: class BinanceOrderBookClient {
    constructor(private readonly markets: unknown[]) {}
    start(): void { adapterStarts.binance(this.markets); }
    async stop(): Promise<void> { await adapterStops.binance(); }
  },
}));

vi.mock("../adapters/bybit/bybit-orderbook-client.js", () => ({
  BybitOrderBookClient: class BybitOrderBookClient {
    constructor(private readonly markets: unknown[]) {}
    start(): void { adapterStarts.bybit(this.markets); }
    async stop(): Promise<void> { await adapterStops.bybit(); }
  },
}));

vi.mock("../adapters/okx/okx-orderbook-client.js", () => ({
  OkxOrderBookClient: class OkxOrderBookClient {
    constructor(_markets: unknown[]) {}
    start(): void { adapterStarts.okx(); }
    async stop(): Promise<void> { await adapterStops.okx(); }
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function emptyDiscovery() {
  return {
    markets: [],
    matchedMarkets: new Map(),
    exchangeCounts: { binance: 0, bybit: 0, okx: 0 },
    failedExchanges: [],
  };
}

function sharedMarketDiscovery(baseAsset = "BTC") {
  const symbol = `${baseAsset}/USDT`;
  const markets = (["binance", "bybit", "okx"] as const).map((exchange) => ({
    exchange,
    symbol,
    exchangeSymbol: `${baseAsset}USDT`,
    baseAsset,
    quoteAsset: "USDT",
    priceTickSize: "0.01",
    quantityStepSize: "0.001",
    minQuantity: "0.001",
    minNotional: "5",
  }));
  return {
    markets,
    matchedMarkets: new Map([[symbol, markets]]),
    exchangeCounts: { binance: 1, bybit: 1, okx: 1 },
    failedExchanges: [],
  };
}

const paperCapital = { exchangeAllocations: { binance: "25", bybit: "25" } };
const paperBalances = { binance: { USDT: "100" }, bybit: { BTC: "1" } };

function opportunityFor(market: MappedMarket) {
  const manager = new MultiCoinOrderBookManager();
  for (const [exchange, bid, ask] of [["binance", "98", "99"], ["bybit", "102", "103"]] as const) {
    const book = new OrderBook();
    book.loadSnapshot({ updateId: 1, bids: [{ quantity: "1", price: bid }], asks: [{ quantity: "1", price: ask }] });
    manager.register(exchange, market.symbol, book);
    manager.setConnectionState(exchange, market.symbol, "connected");
  }
  const opportunity = scanArbitrage({ markets: [market], quantities: { [market.symbol]: "0.1" }, manager })
    .opportunities.find(({ buyExchange, sellExchange }) => buyExchange === "binance" && sellExchange === "bybit");
  if (!opportunity) throw new Error("Expected a paper opportunity.");
  return opportunity;
}

function loadFreshBooks() {
  const symbol = "BTC/USDT";
  for (const [exchange, bid, ask] of [["binance", "98", "99"], ["bybit", "102", "103"], ["okx", "104", "105"]] as const) {
    orderBookManager.remove(exchange, symbol);
    const book = new OrderBook();
    book.loadSnapshot({ updateId: 1, bids: [{ quantity: "1", price: bid }], asks: [{ quantity: "1", price: ask }] });
    orderBookManager.register(exchange, symbol, book);
    orderBookManager.setConnectionState(exchange, symbol, "connected");
  }
}

describe("MarketEngineRuntime lifecycle", () => {
  afterEach(() => {
    vi.mocked(discoverMarkets).mockReset();
    adapterStops.binance.mockReset();
    adapterStops.bybit.mockReset();
    adapterStops.okx.mockReset();
    adapterStarts.binance.mockReset();
    adapterStarts.bybit.mockReset();
    adapterStarts.okx.mockReset();
    vi.restoreAllMocks();
    vi.useRealTimers();
    orderBookManager.clear();
  });

  describe("PAPER-01 runtime integration", () => {
    let directory: string;
    let database: EngineDatabase;
    let runtime: MarketEngineRuntime;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date", "performance", "setTimeout", "clearTimeout"] });
      vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
      vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
      directory = mkdtempSync(join(tmpdir(), "arbix-paper-automation-"));
      database = new EngineDatabase({ path: join(directory, "paper.sqlite") });
      loadFreshBooks();
    });

    afterEach(async () => {
      try {
        await runtime?.stopForProcessExit();
      } finally {
        database.close();
        rmSync(directory, { recursive: true, force: true });
      }
    });

    function makeRuntime(config: MarketEngineRuntimeConfig = {}) {
      return new MarketEngineRuntime({
        enablePaperAutomation: true, symbols: ["BTC"], coreMarketVenues: ["binance", "bybit"],
        quantities: { "BTC/USDT": "0.1" },
        initialBalances: { binance: { USDT: "25" }, bybit: { BTC: "0.2" } },
        capital: paperCapital, executionPersistence: new ExecutionPersistenceRepository(database),
        opportunityRecorder: new OpportunityRecorder(database), ...config,
      });
    }

    function setBybit(updateId: number, bid = "102", ask = "103", observedAt = Date.now()) {
      orderBookManager.get("bybit", "BTC/USDT")!.loadSnapshot({ updateId,
        bids: [{ quantity: "1", price: bid }], asks: [{ quantity: "1", price: ask }] }, observedAt);
    }

    async function startAndQueue() {
      await runtime.start();
      await vi.advanceTimersByTimeAsync(1);
      expect(runtime.getStatus().paperAutomation).toMatchObject({ state: "rechecking", submissions: 0 });
    }

    async function refreshAndRecheck(bid?: string, ask?: string) {
      await vi.advanceTimersByTimeAsync(100);
      setBybit(2, bid, ask);
      await vi.advanceTimersByTimeAsync(150);
    }

    function cycleCount() {
      return database.connection.prepare("SELECT COUNT(*) FROM execution_cycles").pluck().get();
    }

    it.each(["binance", "bybit"] as const)("bidirectional PAPER-03 ranks the best eligible size with %s buying", async (buyVenue) => {
      const sellVenue = buyVenue === "binance" ? "bybit" : "binance";
      const paper03 = createPaper03Profile("100", "50", "BTC/USDT", "bidirectional");
      runtime = makeRuntime({ paper03 });
      const buyerBook = orderBookManager.get(buyVenue, paper03.symbol)!;
      const sellerBook = orderBookManager.get(sellVenue, paper03.symbol)!;
      buyerBook.loadSnapshot({ updateId: 2, bids: [{ price: "98", quantity: "1" }],
        asks: [{ price: "99", quantity: "0.074" }, { price: "110", quantity: "1" }] });
      const sellDepth = { bids: [{ price: "104", quantity: "1" }], asks: [{ price: "105", quantity: "1" }] };
      sellerBook.loadSnapshot({ updateId: 2, ...sellDepth });
      await startAndQueue();
      const view = runtime.getPaperExecutionMonitor().paperMonitor;
      expect(view.trial).toMatchObject({ fundingProfile: "bidirectional", feeModel: RECEIVED_SPOT_FEE_MODEL,
        fundedDirection: null, quantities: ["0.05", "0.074", "0.098"],
        walletBalances: { binance: { USDT: "10", BTC: "0.098" }, bybit: { USDT: "10", BTC: "0.098" } } });
      expect(view.automation?.lastObservation?.evaluatedDirections).toBe(6);
      expect(view.automation?.lastCandidate).toMatchObject({ buyExchange: buyVenue, sellExchange: sellVenue, quantity: "0.074" });
      expect(view.marketEconomics?.bestFundedQuote).toMatchObject({ quantity: "0.074", buyFeeAsset: "BTC", sellFeeAsset: "USDT",
        netBuyBase: "0.073926", buyQuoteDebit: "7.326", sellBaseDebit: "0.074", netSellQuote: "7.688304" });
      expect(adapterStarts.okx).not.toHaveBeenCalled();
      expect(runtime.capitalManager.getReservations()).toEqual([]);
      await vi.advanceTimersByTimeAsync(100);
      sellerBook.loadSnapshot({ updateId: 3, ...sellDepth });
      await vi.advanceTimersByTimeAsync(150);
      expect(runtime.getPaperExecutionMonitor().paperMonitor.automation?.lastObservation?.evaluatedDirections).toBe(2);
      expect(runtime.getStatus().paperAutomation?.submissions).toBe(1);
      expect(runtime.wallet.getExchangeBalances(buyVenue)).toMatchObject({ BTC: "0.171926", USDT: "2.674" });
      expect(runtime.wallet.getExchangeBalances(sellVenue)).toMatchObject({ BTC: "0.024", USDT: "17.688304" });
      expect(runtime.getTrades()[0]).toMatchObject({ netProfit: "0.354978", buyFeeAsset: "BTC", buyFeeAmount: "0.000074",
        sellFeeAsset: "USDT", sellFeeAmount: "0.007696" });
      expect(database.connection.prepare("SELECT status FROM capital_reservations").pluck().get()).toBe("RELEASED");
      expect(cycleCount()).toBe(1);
    });

    it("bidirectional PAPER-03 refuses insufficient seeded inventory before adapters start", async () => {
      runtime = makeRuntime({ paper03: createPaper03Profile("100", "18", "BTC/USDT", "bidirectional") });
      await expect(runtime.start()).rejects.toThrow(/no shared size funded in both directions/);
      expect(adapterStarts.binance).not.toHaveBeenCalled();
      expect(adapterStarts.bybit).not.toHaveBeenCalled();
      expect(cycleCount()).toBe(0);
    });

    it.each([
      ["match partial", false], ["unwind", false], ["match partial", true], ["unwind", true],
    ] as const)("bidirectional PAPER-03 reopens and can %s with durable base fees (configured %s)", async (caseName, configured) => {
      const paper03 = createPaper03Profile("100", "50", "BTC/USDT", "bidirectional");
      const discovery = sharedMarketDiscovery();
      vi.mocked(discoverMarkets).mockResolvedValue({ ...discovery, markets: discovery.markets.map((market) =>
        ({ ...market, quantityStepSize: "0.000001", minQuantity: "0.000001" })) });
      const spotFees = configured ? loadSpotFeeConfig({ [SPOT_FEES_ENV]: JSON.stringify(["binance", "bybit"].map((venue) => ({
        venue, symbol: paper03.symbol, status: "account-verified", source: "Fixture account rates", version: "test-v1",
        observedAt: "2026-12-20T11:00:00Z",
        buy: { asset: "base", decimals: 8, maker: "0.0008", taker: venue === "binance" ? "0.002" : "0.001" },
        sell: { asset: "quote", decimals: 8, maker: "0.0009", taker: venue === "binance" ? "0.0025" : "0.0015" },
      }))) }) : undefined;
      runtime = makeRuntime({ paper03, spotFees });
      const execute = runtime.paperExecutor.execute.bind(runtime.paperExecutor);
      const attempted = vi.spyOn(runtime.paperExecutor, "execute").mockImplementation((opportunity, market, _outcomes, identity) =>
        execute(opportunity, market, caseName === "match partial"
          ? { buy: { status: "partial", filledQuantity: "0.03333333" }, sell: { status: "filled" } }
          : { buy: { status: "filled" }, sell: { status: "zero" } }, identity));
      await startAndQueue();
      if (configured) {
        expect(runtime.getPaperExecutionMonitor().paperMonitor).toMatchObject({
          trial: { feeModel: CONFIGURED_SPOT_FEE_MODEL, quantities: ["0.05", "0.074", "0.098"] },
          spotFees: [{ configuration: { status: "account-verified" } }, { configuration: { status: "account-verified" } }],
          marketEconomics: { bestFundedQuote: { buyFee: "0.019404", sellFee: "0.014994", netProfit: "0.259602" } },
        });
      }
      await refreshAndRecheck();
      const status = runtime.getPaperExecutionMonitor().paperMonitor.executions[0]!;
      expect(status).toMatchObject({ status: "unresolved", expectedQuantity: "0.098",
        buyLeg: { feeAsset: "BTC", feeAmount: caseName === "match partial"
          ? configured ? "0.00006667" : "0.00003334" : configured ? "0.000196" : "0.000098" } });
      const [opportunity, market] = attempted.mock.calls[0]!;
      const balances = runtime.getPortfolio();
      expect((await runtime.stop()).state).toBe("ERROR");
      const path = database.path;
      database.close();
      database = new EngineDatabase({ path });
      runtime = makeRuntime({ paper03, enablePaperAutomation: false,
        spotFees: configured ? loadSpotFeeConfig({ [SPOT_FEES_ENV]: "standard-estimate" }) : undefined });
      expect(runtime.getPortfolio()).toEqual(balances);
      expect(runtime.getStatus()).toMatchObject({ unresolvedExecutionCount: 1, canStart: false });
      expect(database.connection.prepare("SELECT status FROM capital_reservations").pluck().get()).toBe("ACTIVE");
      if (caseName === "match partial") {
        expect(runtime.paperExecutor.reconcileExecution(status.cycleId, opportunity, market, { buy: { status: "filled" } }))
          .toMatchObject({ success: true, trade: configured
            ? { buyFeeAmount: "0.000196", sellFeeAmount: "0.014994", netProfit: "0.259602" }
            : { buyFeeAmount: "0.000098", sellFeeAmount: "0.009996", netProfit: "0.274302" } });
        expect(runtime.wallet.getBalance("binance", "BTC")).toBe(configured ? "0.195804" : "0.195902");
      } else {
        const recovery = { recoveryId: "base-fee-unwind", exchange: "binance" as const, symbol: paper03.symbol,
          quantity: configured ? "0.097804" : "0.097902", book: opportunity.orderBooks.buy };
        expect(runtime.paperExecutor.recoverExecution(status.cycleId, { ...recovery, quantity: "0.098" }).success).toBe(false);
        expect(runtime.paperExecutor.recoverExecution(status.cycleId, recovery))
          .toMatchObject({ success: true, resolved: true, recovery: { feeAsset: "USDT", feeAmount: configured ? "0.02396198" : "0.0095944" } });
        expect(runtime.wallet.getExchangeBalances("binance")).toMatchObject({ BTC: "0.098", USDT: configured ? "9.85883002" : "9.8828016" });
        expect(runtime.getRiskStatus().dailyNetProfit).toBe(configured ? "-0.14116998" : "-0.1171984");
      }
      expect(database.connection.prepare("SELECT status FROM capital_reservations").pluck().get()).toBe("RELEASED");
      const expected = runtime.getPortfolio();
      database.close();
      database = new EngineDatabase({ path });
      runtime = makeRuntime({ paper03, enablePaperAutomation: false, spotFees: configured ? loadSpotFeeConfig({}) : undefined });
      expect(runtime.startupHydrationError).toBeNull();
      expect(runtime.getPortfolio()).toEqual(expected);
      expect(runtime.getStatus()).toMatchObject({ unresolvedExecutionCount: 0, canStart: false });
    });

    it("PAPER-03 uses only the two approved venues, a funded shared size, one attempt and a timed guarded Stop", async () => {
      const paper03 = createPaper03Profile("100");
      const discovery = sharedMarketDiscovery();
      const markets = discovery.markets.filter(({ exchange }) => exchange !== "okx").map((market) =>
        market.exchange === "binance" ? { ...market, minPrice: "0.01", maxPrice: "1000000" } : market);
      vi.mocked(discoverMarkets).mockResolvedValue({ ...discovery, markets });
      runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances });
      await vi.advanceTimersByTimeAsync(PAPER03_WINDOW_MS + 1);
      expect(discoverMarkets).not.toHaveBeenCalled();
      loadFreshBooks();
      await startAndQueue();
      expect(discoverMarkets).toHaveBeenCalledWith(expect.any(AbortSignal), { symbol: "BTC/USDT", venues: ["binance", "bybit"] });
      expect(adapterStarts.okx).not.toHaveBeenCalled();
      expect(runtime.getPaperExecutionMonitor().paperMonitor.trial).toMatchObject({ quantity: "0.15", timedOut: false,
        bidirectionalFunding: { sharedGrid: "0.001", selectedSize: { seedValueAtReference: "60.03", fitsTrialCeiling: false },
          minimumLegalSize: { quantity: "0.05", seedValueAtReference: "20.01", fitsTrialCeiling: true } } });
      await refreshAndRecheck();
      expect(runtime.getStatus().paperAutomation).toMatchObject({ state: "paused", submissions: 1,
        lastOutcome: expect.stringContaining("Trial submission limit reached") });
      expect(cycleCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(PAPER03_WINDOW_MS);
      expect(runtime.getStatus().masterState).toBe("STOPPED");
      expect(runtime.getPaperExecutionMonitor().paperMonitor.trial).toMatchObject({ endsAt: null, timedOut: true });
      expect(runtime.getOpportunitySummary()?.sessions[0]?.stopConfirmed).toBe(true);
      expect(new ExecutionPersistenceRepository(database).loadPaperControlState()?.kind).toBe("stopped");
      expect(cycleCount()).toBe(1);
    });

    it("retains signed Market Economics from the existing scan and serves it without scanning or writing on read", async () => {
      const paper03 = createPaper03Profile("100");
      runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances });
      const binance = orderBookManager.get("binance", "BTC/USDT")!;
      binance.loadSnapshot({ updateId: 2, bids: [{ price: "99.90", quantity: "1" }],
        asks: [{ price: "100", quantity: "0.1" }, { price: "100.20", quantity: "1" }] });
      setBybit(2, "100.15", "100.25");
      const asks = vi.spyOn(binance, "getAsks");
      const totalChanges = () => database.connection.prepare("SELECT total_changes()").pluck().get();
      const app = buildApiApp(runtime);
      const monitor = async () => (await app.inject("/status?view=paper-execution"))
        .json<ReturnType<MarketEngineRuntime["getPaperExecutionMonitor"]>>();
      try {
        await runtime.start();
        const changes = totalChanges();
        expect((await monitor()).paperMonitor.marketEconomics?.directions).toMatchObject([
          { freshness: "unavailable", lastEvaluatedAt: null, quote: null },
          { freshness: "unavailable", lastEvaluatedAt: null, quote: null },
        ]);
        expect(asks).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        const snapshot = await monitor();
        const { directions, bestFundedQuote, minimumNetProfit } = snapshot.paperMonitor.marketEconomics!;
        expect(minimumNetProfit).toBe("0.01");
        expect(directions).toMatchObject([
          { buyExchange: "binance", sellExchange: "bybit", freshness: "fresh", lastEvaluatedAt: expect.any(Number),
            quote: { bestAsk: "100", bestBid: "100.15", topOfBookSpreadBps: "15", quantity: "0.15", buyCost: "15.01",
              sellRevenue: "15.0225", grossProfit: "0.0125", buyFee: "0.01501", sellFee: "0.0150225", netProfit: "-0.0175325",
              feeBreakEvenSpreadBps: "20.02002002002002002", minimumNetShortfall: "0.0275325", funding: "funded" } },
          { buyExchange: "bybit", sellExchange: "binance", freshness: "fresh", quote: { netProfit: "-0.0825225", funding: "unfunded" } },
        ]);
        expect(directions[0]?.quote?.evaluatedAt).toBe(directions[0]?.lastEvaluatedAt);
        expect(bestFundedQuote).toEqual(directions[0]?.quote);
        expect(snapshot.paperAutomation?.submissions).toBe(0);
        expect((await monitor()).paperMonitor.marketEconomics).toEqual(snapshot.paperMonitor.marketEconomics);
        expect(asks).toHaveBeenCalledOnce();
        expect(totalChanges()).toBe(changes);
        expect(cycleCount()).toBe(0);
        expect(runtime.getCapitalStatus().reservations).toEqual([]);
      } finally {
        await app.close();
      }
    });

    it("expires Market Economics with the sampled books and resets the session best only on Start", async () => {
      const paper03 = createPaper03Profile("100");
      runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances });
      const binance = orderBookManager.get("binance", "BTC/USDT")!;
      const binanceBook = { updateId: 2, bids: [{ price: "99.9", quantity: "1" }], asks: [{ price: "100", quantity: "1" }] };
      binance.loadSnapshot(binanceBook, Date.now() - 1_500);
      setBybit(2, "100.15", "100.25");
      const economics = () => runtime.getPaperExecutionMonitor().paperMonitor.marketEconomics!;
      await runtime.start();
      await vi.advanceTimersByTimeAsync(1);
      const best = economics().bestFundedQuote;
      expect(best).toMatchObject({ funding: "funded", netProfit: "-0.0075225" });

      vi.setSystemTime(Date.now() + 501);
      binance.loadSnapshot({ ...binanceBook, updateId: 3 });
      setBybit(3, "100.10", "100.25");
      expect(runtime.getPaperExecutionMonitor().paperMonitor.books.map(({ freshness }) => freshness)).toEqual(["fresh", "fresh"]);
      expect(economics().directions.map(({ freshness }) => freshness)).toEqual(["stale", "stale"]);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(economics().directions[0]).toMatchObject({ freshness: "fresh", quote: { netProfit: "-0.015015" } });
      expect(economics().bestFundedQuote).toEqual(best);

      binance.invalidate();
      expect(economics().directions[0]?.freshness).toBe("stale");
      setBybit(4, "100.10", "100.25");
      await vi.advanceTimersByTimeAsync(1_000);
      expect(economics().directions[0]).toMatchObject({ freshness: "unavailable", quote: null, lastEvaluatedAt: expect.any(Number) });
      expect(economics().bestFundedQuote).toEqual(best);
      await runtime.stop();
      expect(economics().bestFundedQuote).toEqual(best);
      await runtime.start();
      expect(economics().bestFundedQuote).toBeNull();
      expect(economics().directions.map(({ lastEvaluatedAt }) => lastEvaluatedAt)).toEqual([null, null]);
    });

    it("PAPER-03 enrolls only ETH on Binance and Bybit and reports its rule-sized quantity and book freshness", async () => {
      const paper03 = { ...createPaper03Profile("2500", "50", "ETH/USDT") };
      const btc = sharedMarketDiscovery();
      const eth = sharedMarketDiscovery("ETH").markets.map((market) => ({
        ...market, minQuantity: "0.0006", minNotional: "10",
        quantityStepSize: market.exchange === "binance" ? "0.0002" : "0.0003",
      }));
      vi.mocked(discoverMarkets).mockResolvedValue({ ...btc, markets: [...btc.markets, ...eth, { ...eth[0]!, exchange: "gate" }] });
      for (const exchange of ["binance", "bybit"] as const) {
        const book = new OrderBook();
        book.loadSnapshot({ updateId: 1, bids: [{ price: "2499", quantity: "1" }], asks: [{ price: "2500", quantity: "1" }] });
        orderBookManager.register(exchange, "ETH/USDT", book);
        orderBookManager.setConnectionState(exchange, "ETH/USDT", "connected");
      }
      runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances,
        symbols: ["BTC", "ETH"], enableGatePublicSpot: true });
      const app = buildApiApp(runtime);
      const started = await app.inject({ method: "POST", url: "/control/start" });
      await app.close();
      expect(started.statusCode).toBe(200);
      // Changes to the caller-owned input must not retarget the active runtime or its refresh.
      paper03.symbol = "BTC/USDT";
      Reflect.set(paper03, "venues", ["gate", "okx"]);
      const status = started.json();
      expect(status).toMatchObject({ masterState: "RUNNING", markets: { symbols: ["ETH/USDT"],
        metadata: { configuredVenues: ["binance", "bybit"] } } });
      expect(Object.keys(status.markets.metadata.venues)).toEqual(["binance", "bybit"]);
      await vi.advanceTimersByTimeAsync(1);

      expect(discoverMarkets).toHaveBeenCalledExactlyOnceWith(expect.any(AbortSignal), { symbol: "ETH/USDT", venues: ["binance", "bybit"] });
      expect(runtime.getMarkets().map(({ symbol, exchanges }) => [symbol, Object.keys(exchanges)])).toEqual([["ETH/USDT", ["binance", "bybit"]]]);
      expect(adapterStarts.binance).toHaveBeenCalledOnce();
      expect(adapterStarts.bybit).toHaveBeenCalledOnce();
      expect(adapterStarts.binance).toHaveBeenCalledWith([{ symbol: "ETH/USDT", exchangeSymbol: "ETHUSDT" }]);
      expect(adapterStarts.bybit).toHaveBeenCalledWith([{ symbol: "ETH/USDT", exchangeSymbol: "ETHUSDT" }]);
      expect(adapterStarts.okx).not.toHaveBeenCalled();
      expect(status.orderBooks.registered).toBe(2);
      expect(runtime.getOrderBooks().map(({ symbol }) => symbol)).toEqual(["ETH/USDT", "ETH/USDT"]);
      expect(runtime.scanSizes("BTC/USDT", [{ quantity: "0.001" }])[0]?.evaluatedDirections).toBe(0);
      expect(runtime.getPaperExecutionMonitor()).toMatchObject({ paperAutomation: { submissions: 0 }, paperMonitor: {
        trial: { symbol: "ETH/USDT", venues: ["binance", "bybit"], referenceMark: "2500", quantity: "0.006", windowSeconds: 90, submissionLimit: 1,
          fundedDirection: { buyExchange: "binance", sellExchange: "bybit" } },
        books: [{ exchange: "binance", symbol: "ETH/USDT", freshness: "fresh" }, { exchange: "bybit", symbol: "ETH/USDT", freshness: "fresh" }],
        capital: { activeGlobalCapitalLimit: "40", exchangeAllocations: { binance: "20", bybit: "20" } },
      } });
      await vi.advanceTimersByTimeAsync(MARKET_METADATA_REFRESH_MS);
      expect(discoverMarkets).toHaveBeenLastCalledWith(expect.any(AbortSignal), {
        symbol: "ETH/USDT", venues: ["binance", "bybit"], logSummary: false,
      });
      expect(runtime.getPaperExecutionMonitor().paperMonitor.marketEconomics?.directions.map(({ symbol, buyExchange, sellExchange }) =>
        [symbol, buyExchange, sellExchange])).toEqual([["ETH/USDT", "binance", "bybit"], ["ETH/USDT", "bybit", "binance"]]);
      expect(runtime.getStatus().adapters.configured).toBe(2);
    });

    it("PAPER-03 Phase 2 rejects a different explicit venue set before opening adapters", () => {
      const paper03 = createPaper03Profile("2500", "50", "ETH/USDT");
      expect(Object.isFrozen(paper03)).toBe(true);
      expect(Object.isFrozen(paper03.venues)).toBe(true);
      expect(() => makeRuntime({ paper03, coreMarketVenues: ["binance", "okx"] })).toThrow(/requires Binance and Bybit only/);
      const unapproved = { ...paper03 };
      Reflect.set(unapproved, "venues", ["binance", "gate"]);
      expect(() => makeRuntime({ paper03: unapproved, coreMarketVenues: undefined })).toThrow(/requires Binance and Bybit only/);
      expect(discoverMarkets).not.toHaveBeenCalled();
      expect(adapterStarts.binance).not.toHaveBeenCalled();
      expect(adapterStarts.bybit).not.toHaveBeenCalled();
    });

    it("PAPER-03 Phase 2 invalidates a withdrawn scoped market even while the books are fresh", async () => {
      const paper03 = createPaper03Profile("100");
      setBybit(2, "98", "99");
      runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances });
      await runtime.start();
      await vi.advanceTimersByTimeAsync(1);
      expect(runtime.getPaperExecutionMonitor().paperMonitor.marketEconomics?.directions.map(({ freshness }) => freshness))
        .toEqual(["fresh", "fresh"]);

      // The scoped Bybit catalogue replied successfully but omitted the enrolled pair.
      const discovery = sharedMarketDiscovery();
      vi.mocked(discoverMarkets).mockResolvedValueOnce({ ...discovery,
        markets: discovery.markets.filter(({ exchange }) => exchange === "binance") });
      await vi.advanceTimersByTimeAsync(MARKET_METADATA_REFRESH_MS);
      const binance = orderBookManager.get("binance", "BTC/USDT")!;
      binance.loadSnapshot({ updateId: 3, bids: [{ price: "98", quantity: "1" }], asks: [{ price: "99", quantity: "1" }] });
      setBybit(3, "102", "103");
      const monitor = runtime.getPaperExecutionMonitor().paperMonitor;
      expect(monitor.books.map(({ freshness }) => freshness)).toEqual(["fresh", "fresh"]);
      expect(monitor.marketEconomics?.directions.map(({ freshness }) => freshness)).toEqual(["stale", "stale"]);
      await vi.advanceTimersByTimeAsync(1);
      expect(runtime.getPaperExecutionMonitor().paperMonitor.automation?.lastObservation?.diagnostics.unavailableMarketMetadata).toBe(2);
      expect(runtime.getStatus().paperAutomation?.submissions).toBe(0);
    });

    it.each(["binance", "bybit"] as const)("PAPER-03 blocks Start before feeds when required %s rules are malformed", async (venue) => {
      const paper03 = createPaper03Profile("2500", "50", "ETH/USDT");
      const discovery = sharedMarketDiscovery("ETH");
      const markets = discovery.markets.filter(({ exchange }) => exchange !== "okx").map((market) =>
        market.exchange === venue ? { ...market, minNotional: "invalid" } : market);
      vi.mocked(discoverMarkets).mockResolvedValue({ ...discovery, markets });
      runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances });
      const app = buildApiApp(runtime);
      const started = await app.inject({ method: "POST", url: "/control/start" });
      await app.close();

      expect(started.statusCode).toBe(409);
      expect(started.json()).toMatchObject({ error: expect.stringContaining("requires healthy Binance and Bybit ETH/USDT rule catalogues"),
        status: { masterState: "ERROR", adapters: { configured: 0 }, paperAutomation: { submissions: 0 } } });
      expect(adapterStarts.binance).not.toHaveBeenCalled();
      expect(adapterStarts.bybit).not.toHaveBeenCalled();
      expect(cycleCount()).toBe(0);
      expect(runtime.getCapitalStatus().reservations).toEqual([]);
    });

    it.each([{ usdt: "5", eth: "0.0072" }, { usdt: "20", eth: "0.001" }])(
      "PAPER-03 refuses ETH when the actual funded wallet cannot support either size (%j)", async ({ usdt, eth }) => {
        const paper03 = createPaper03Profile("2500", "50", "ETH/USDT");
        vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery("ETH"));
        runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: { binance: { USDT: usdt }, bybit: { ETH: eth } } });
        await expect(runtime.start()).rejects.toThrow(/no funded shared ETH size/);
        expect(adapterStarts.binance).not.toHaveBeenCalled();
        expect(adapterStarts.bybit).not.toHaveBeenCalled();
        expect(cycleCount()).toBe(0);
      });

    it("PAPER-03 refuses a legal ETH size when the current allocations exclude the fee-inclusive holds", async () => {
      const paper03 = createPaper03Profile("2500", "50", "ETH/USDT");
      vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery("ETH"));
      runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances });
      runtime.updateCapitalConfig({ globalMaxCapitalAllocation: "20", exchangeAllocations: { binance: "10", bybit: "10" } });
      await expect(runtime.start()).rejects.toThrow(/no funded shared ETH size/);
      expect(adapterStarts.binance).not.toHaveBeenCalled();
      expect(adapterStarts.bybit).not.toHaveBeenCalled();
      expect(cycleCount()).toBe(0);
    });

    it("PAPER-03 fails before connecting when the catalogue cannot size a legal funded leg", async () => {
      const paper03 = createPaper03Profile("100000");
      runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances });
      await expect(runtime.start()).rejects.toThrow(/no funded shared BTC size/);
      expect(adapterStarts.binance).not.toHaveBeenCalled();
      expect(adapterStarts.bybit).not.toHaveBeenCalled();
      expect(runtime.getStatus()).toMatchObject({ masterState: "ERROR", paperAutomation: { submissions: 0 } });
      expect(cycleCount()).toBe(0);
    });

    it("PAPER-03 still rejects executable prices outside the venue bounds", async () => {
      const paper03 = createPaper03Profile("100");
      const discovery = sharedMarketDiscovery();
      const markets = discovery.markets.map((market) => market.exchange === "binance" ? { ...market, maxPrice: "98.5" } : market);
      vi.mocked(discoverMarkets).mockResolvedValue({ ...discovery, markets });
      runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances });
      await runtime.start();
      await vi.advanceTimersByTimeAsync(1);
      expect(runtime.getPaperExecutionMonitor().paperMonitor.automation?.lastObservation).toMatchObject({
        positiveCandidates: 0, diagnostics: { tradingRulesRejected: 1 },
      });
      expect(runtime.getStatus().paperAutomation?.submissions).toBe(0);
      expect(cycleCount()).toBe(0);
    });

    it("PAPER-03 includes stalled discovery in the trial deadline", async () => {
      const paper03 = createPaper03Profile("100");
      vi.mocked(discoverMarkets).mockImplementation((signal) => new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      }));
      runtime = makeRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances });
      const canceled = expect(runtime.start()).rejects.toThrow(/cancelled by a stop request/);
      await vi.advanceTimersByTimeAsync(PAPER03_WINDOW_MS);
      await canceled;
      await runtime.stop();
      expect(runtime.getStatus().masterState).toBe("STOPPED");
      expect(adapterStarts.binance).not.toHaveBeenCalled();
      expect(adapterStarts.bybit).not.toHaveBeenCalled();
      expect(new ExecutionPersistenceRepository(database).loadPaperControlState()?.kind).toBe("stopped");
    });

    it("keeps default and memory-only paper sessions diagnostic", async () => {
      runtime = makeRuntime({ enablePaperAutomation: undefined });
      const memory = new EngineDatabase({ path: ":memory:" });
      try {
        const diagnostic = makeRuntime({ executionPersistence: new ExecutionPersistenceRepository(memory) });
        expect(diagnostic.getStatus().paperAutomation).toMatchObject({ state: "disabled" });
        await runtime.start();
        setBybit(2);
        expect(runtime.scan().opportunities).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(1_001);
        expect(cycleCount()).toBe(0);
      } finally {
        memory.close();
      }
    });

    it("settles one fresh submitted episode and deduplicates repeated books and requests", async () => {
      runtime = makeRuntime();
      const execute = vi.spyOn(runtime.paperExecutor, "execute");
      expect(runtime.getStatus().paperAutomation?.state).toBe("idle");
      await startAndQueue();
      const diagnostic = runtime.scan();
      expect(diagnostic.opportunities).toHaveLength(1);
      expect(runtime.getPaperExecutionMonitor()).toMatchObject({ paperAutomation: { state: "rechecking" }, paperMonitor: {
        automation: { lastCandidate: { estimatedNetProfit: "0.2799", recheckedAt: null, delayedSlippage: null } },
        executions: [], lastReport: null, books: [{ connection: "connected", freshness: "fresh" }, { connection: "connected", freshness: "fresh" }],
      } });
      expect(execute).not.toHaveBeenCalled();
      await refreshAndRecheck("103", "104");
      expect(execute).toHaveBeenCalledOnce();
      expect(runtime.getPaperExecutionMonitor().paperMonitor).toMatchObject({
        automation: { lastObservation: { stage: "recheck" },
          lastCandidate: { recheckedNetProfit: "0.3798", recheckedFees: "0.0202", delayedSlippage: "-0.1" } },
        executions: [{ status: "resolved", buyLeg: { status: "filled", feeAmount: "0.0099" },
          sellLeg: { status: "filled", feeAmount: "0.0103" } }],
        capital: { activeGlobalExposure: "0", reservations: [] },
        lastReport: null,
      });
      // Assert the durable executor's book-pair identity also rejects another scan timestamp.
      const [accepted, market] = execute.mock.calls[0]!;
      expect(runtime.paperExecutor.execute({ ...accepted, detectedAt: accepted.detectedAt + 1 }, market, undefined, "book-pair"))
        .toMatchObject({ success: false, reason: "Duplicate opportunity already executed." });
      for (let update = 3; update <= 5; update++) {
        await vi.advanceTimersByTimeAsync(400);
        setBybit(update);
        orderBookManager.get("binance", "BTC/USDT")!.applyUpdate([], [], update);
        runtime.scan();
      }
      expect(cycleCount()).toBe(1);
      expect(database.connection.prepare("SELECT status FROM capital_reservations").pluck().get()).toBe("RELEASED");
      expect((await runtime.stop()).state).toBe("STOPPED");
      expect(runtime.getStatus().paperAutomation).toMatchObject({ state: "idle", submissions: 1 });
      expect(runtime.getOpportunitySummary()?.sessions[0]).toMatchObject({
        distinctOpportunities: expect.any(Number), settledPaper: { cycles: 1, netProfit: "0.3798" },
      });
      expect(runtime.getPaperExecutionMonitor().paperMonitor.lastReport?.settledPaper).toEqual({ cycles: 1, netProfit: "0.3798" });
      const path = database.path;
      database.close();
      database = new EngineDatabase({ path });
      runtime = makeRuntime({ enablePaperAutomation: false });
      await runtime.start();
      expect(runtime.paperExecutor.execute({ ...accepted, detectedAt: Date.now() }, market, undefined, "book-pair"))
        .toMatchObject({ success: false, reason: "Duplicate opportunity already executed." });
      expect(cycleCount()).toBe(1);
    });

    it.each(["unchanged", "unprofitable", "stale", "disconnected", "expired"] as const)("rejects %s candidates at the delayed recheck", async (change) => {
      runtime = makeRuntime();
      const execute = vi.spyOn(runtime.paperExecutor, "execute");
      await startAndQueue();
      await vi.advanceTimersByTimeAsync(100);
      if (change === "unprofitable") setBybit(2, "97", "100");
      if (change === "stale") setBybit(2, "102", "103", Date.now() - 2_001);
      if (change === "disconnected") orderBookManager.setConnectionState("bybit", "BTC/USDT", "disconnected");
      if (change === "expired") {
        setBybit(2);
        vi.spyOn(performance, "now").mockReturnValue(1_500);
      }
      await vi.advanceTimersByTimeAsync(150);
      expect(execute).not.toHaveBeenCalled();
      expect(cycleCount()).toBe(0);
    });

    it.each(["stop", "emergencyStop", "stopForProcessExit"] as const)("cancels submissions on %s during the delay", async (stop) => {
      runtime = makeRuntime();
      const execute = vi.spyOn(runtime.paperExecutor, "execute");
      await startAndQueue();
      await runtime[stop]();
      setBybit(2);
      await vi.advanceTimersByTimeAsync(1_001);
      expect(execute).not.toHaveBeenCalled();
      expect(cycleCount()).toBe(0);
    });

    it.each([
      ["inventory", { initialBalances: { binance: { USDT: "25" } } }, /balance/i],
      ["capital", { capital: { exchangeAllocations: { binance: "5", bybit: "5" } } }, /capital/i],
      ["risk", { risk: { maxTradeExposure: "8" } }, /risk.*exposure/i],
      ["fee-inclusive quote balance", { initialBalances: { binance: { USDT: "9.9" }, bybit: { BTC: "0.2" } } }, /USDT balance/i],
    ] satisfies [string, MarketEngineRuntimeConfig, RegExp][])("Phase 1 rejects insufficient %s before queuing", async (_guard, config, reason) => {
      runtime = makeRuntime(config);
      const reserve = vi.spyOn(runtime.capitalManager, "reserve");
      await runtime.start();
      await vi.advanceTimersByTimeAsync(1);
      expect(runtime.getStatus().paperAutomation).toMatchObject({ state: "watching", submissions: 0,
        lastOutcome: expect.stringMatching(reason) });
      expect(runtime.getPaperExecutionMonitor().paperMonitor.automation?.lastCandidate).toBeNull();
      expect(reserve).not.toHaveBeenCalled();
      expect(cycleCount()).toBe(0);
      expect(database.connection.prepare("SELECT COUNT(*) FROM capital_reservations").pluck().get()).toBe(0);
    });

    it.each(["binance", "bybit"] as const)("Phase 1 submits the funded %s buy direction when both venues hold base and quote", async (buyVenue) => {
      runtime = makeRuntime({ initialBalances: { binance: { USDT: "10.5", BTC: "0.1" }, bybit: { USDT: "10.5", BTC: "0.1" } },
        capital: { maximumSafetyCapitalLimit: "40", exchangeAllocations: { binance: "20", bybit: "20" } } });
      const reverse = buyVenue === "bybit";
      const binance = orderBookManager.get("binance", "BTC/USDT")!;
      if (reverse) {
        binance.loadSnapshot({ updateId: 2, bids: [{ price: "102", quantity: "1" }], asks: [{ price: "103", quantity: "1" }] });
        setBybit(1, "98", "99");
      }
      const reserve = vi.spyOn(runtime.capitalManager, "reserve");
      const execute = vi.spyOn(runtime.paperExecutor, "execute");
      await runtime.start();
      const writes = database.connection.prepare("SELECT total_changes()").pluck();
      const prior = writes.get();
      await vi.advanceTimersByTimeAsync(1);
      const monitor = runtime.getPaperExecutionMonitor().paperMonitor;
      expect(monitor.marketEconomics?.directions.map(({ quote }) => quote?.funding)).toEqual(["funded", "funded"]);
      expect(monitor.automation?.lastCandidate).toMatchObject({ buyExchange: buyVenue, estimatedNetProfit: "0.2799" });
      expect(reserve).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
      expect(writes.get()).toBe(prior);
      await refreshAndRecheck(reverse ? "98" : "102", reverse ? "99" : "103");
      expect(execute).toHaveBeenCalledOnce();
      expect(execute.mock.calls[0]?.[0].buyExchange).toBe(buyVenue);
      expect(cycleCount()).toBe(1);
    });

    it("Phase 1 rejects inventory held after ranking at the delayed recheck", async () => {
      runtime = makeRuntime();
      const execute = vi.spyOn(runtime.paperExecutor, "execute");
      await startAndQueue();
      expect(runtime.capitalManager.reserve({ buyExchange: "binance", sellExchange: "bybit",
        amount: "12", quantity: "0.15", quoteAsset: "USDT", quantityAsset: "BTC" }, runtime.wallet).allowed).toBe(true);
      const reserve = vi.spyOn(runtime.capitalManager, "reserve");
      await refreshAndRecheck("103", "104");
      expect(runtime.getStatus().paperAutomation).toMatchObject({ submissions: 0, lastOutcome: expect.stringMatching(/on recheck.*BTC balance/) });
      expect(execute).not.toHaveBeenCalled();
      expect(reserve).not.toHaveBeenCalled();
      expect(cycleCount()).toBe(0);
      const hold = runtime.capitalManager.getReservations()[0]!;
      runtime.capitalManager.rollbackReservationCreation(hold.id);
    });

    it("Phase 1 sizes a reverse-only wallet without assigning it additional inventory", () => {
      const profile = createPaper03Profile("100");
      const discovery = sharedMarketDiscovery();
      const [binance, bybit] = discovery.markets;
      const market = { symbol: "BTC/USDT", baseAsset: "BTC", quoteAsset: "USDT", exchanges: { binance, bybit } };
      const balances = { "binance:BTC": "0.2", "bybit:USDT": "15.015" } as Record<string, string>;
      const wallet = { getBalance: (venue: string, asset: string) => balances[`${venue}:${asset}`] ?? "0" };
      expect(selectPaper03Quantity(market, profile, wallet, profile.capital)).toBe("0.15");
      expect(balances).toEqual({ "binance:BTC": "0.2", "bybit:USDT": "15.015" });
    });

    it.each([["100.14", false], ["100.15", true]] as const)("Phase 1 applies the existing net floor at sell price %s", async (bid, eligible) => {
      runtime = makeRuntime();
      orderBookManager.get("binance", "BTC/USDT")!.loadSnapshot({ updateId: 2,
        bids: [{ price: "99.84", quantity: "1" }], asks: [{ price: "99.85", quantity: "1" }] });
      setBybit(2, bid, "100.16");
      await runtime.start();
      await vi.advanceTimersByTimeAsync(1);
      expect(runtime.getStatus().paperAutomation).toMatchObject({ state: eligible ? "rechecking" : "watching", submissions: 0 });
      expect(runtime.getPaperExecutionMonitor().paperMonitor.marketEconomics?.directions[0]?.quote?.netProfit)
        .toBe(eligible ? "0.01" : "0.009001");
    });

    it.each(["rank", "tie", "unfunded", "unknown"] as const)("Phase 1 selects the highest eligible candidate with %s evidence", async (scenario) => {
      runtime = makeRuntime({ enablePaperAutomation: false,
        initialBalances: scenario === "unfunded" ? { binance: { USDT: "15" }, bybit: { BTC: "0.1" } }
          : { binance: { USDT: "15", BTC: "0.1" }, bybit: { USDT: "15", BTC: "0.1" } },
      });
      await runtime.start();
      const [market] = runtime.getMarkets();
      const manager = new MultiCoinOrderBookManager();
      const books = (["binance", "bybit"] as const).map((venue) => {
        const book = new OrderBook();
        manager.register(venue, market!.symbol, book);
        manager.setConnectionState(venue, market!.symbol, "connected");
        return book;
      });
      function loadPrices(binanceBid: string, binanceAsk: string, bybitBid: string, bybitAsk: string) {
        books[0]!.loadSnapshot({ updateId: 1, bids: [{ price: binanceBid, quantity: "1" }], asks: [{ price: binanceAsk, quantity: "1" }] });
        books[1]!.loadSnapshot({ updateId: 1, bids: [{ price: bybitBid, quantity: "1" }], asks: [{ price: bybitAsk, quantity: "1" }] });
        return scanArbitrage({ manager, markets: [market!], quantities: { [market!.symbol]: "0.1" } });
      }
      // Use independent valid book observations to exercise ranking in isolation. Both directions cannot be positive on one valid book pair.
      const forward = loadPrices("98", "99", "102", "103");
      const reverse = loadPrices(scenario === "tie" ? "102" : "103", "104", "98", "99");
      const execute = vi.fn();
      const coordinator = new PaperExecutionCoordinator({ minNetProfit: "0.01", canObserve: () => true, canSubmit: () => true,
        economics: new PaperMarketEconomics(market!.symbol, PAPER03_VENUES, "0.01", runtime.capitalManager, runtime.wallet),
        scan: () => ({ ...forward, opportunities: scenario === "tie"
          ? [...reverse.opportunities, ...forward.opportunities] : [...forward.opportunities, ...reverse.opportunities] }),
        checkAdmission: (candidate, candidateMarket) => scenario === "unknown" && candidate.buyExchange === "bybit"
          ? { allowed: false, reason: "Wallet evidence unavailable." } : runtime.paperExecutor.checkAdmission(candidate, candidateMarket),
        execute,
      });
      const reserve = vi.spyOn(runtime.capitalManager, "reserve");
      try {
        coordinator.start([{ market: market!, venues: ["binance", "bybit"], books }]);
        await vi.advanceTimersByTimeAsync(1);
        expect(coordinator.getTelemetry().lastCandidate).toMatchObject({ buyExchange: scenario === "rank" ? "bybit" : "binance" });
        expect(reserve).not.toHaveBeenCalled();
        expect(execute).not.toHaveBeenCalled();
      } finally {
        coordinator.stop();
      }
    });

    it.each(["other pair", "other venue", "stale evidence"] as const)("PAPER-03 Phase 2 excludes %s from ranking", async (scenario) => {
      const profile = createPaper03Profile("100");
      runtime = makeRuntime({ paper03: profile, enablePaperAutomation: false,
        capital: profile.capital, initialBalances: profile.initialBalances });
      await runtime.start();
      const market = runtime.getMarkets()[0]!;
      const clean = opportunityFor(market);
      const outliers = {
        "other pair": { ...clean, symbol: "ETH/USDT" },
        "other venue": { ...clean, sellExchange: "okx" as const },
        "stale evidence": { ...clean, orderBooks: { ...clean.orderBooks, buy: { ...clean.orderBooks.buy, observedAt: Date.now() - 2_001 } } },
      };
      const checkAdmission = vi.spyOn(runtime.paperExecutor, "checkAdmission");
      const execute = vi.fn();
      const coordinator = new PaperExecutionCoordinator({ minNetProfit: "0.01", canObserve: () => true, canSubmit: () => true,
        economics: new PaperMarketEconomics(market.symbol, PAPER03_VENUES, "0.01", runtime.capitalManager, runtime.wallet),
        scan: () => ({ ...emptyArbitrageScan(), opportunities: [outliers[scenario]], evaluatedDirections: 1 }),
        checkAdmission: (candidate, candidateMarket) => runtime.paperExecutor.checkAdmission(candidate, candidateMarket), execute,
      });
      try {
        coordinator.start([{ market, venues: PAPER03_VENUES,
          books: PAPER03_VENUES.map((venue) => orderBookManager.get(venue, market.symbol)!) }]);
        await vi.advanceTimersByTimeAsync(1);
        expect(coordinator.getTelemetry().lastCandidate).toBeNull();
        expect(checkAdmission).toHaveBeenCalledTimes(scenario === "stale evidence" ? 1 : 0);
        expect(execute).not.toHaveBeenCalled();
        expect(cycleCount()).toBe(0);
      } finally {
        coordinator.stop();
      }
    });

    it.each(["partial", "failed"] as const)("parks on a %s leg and preserves the durable hold on reopen", async (leg) => {
      runtime = makeRuntime();
      const execute = runtime.paperExecutor.execute.bind(runtime.paperExecutor);
      vi.spyOn(runtime.paperExecutor, "execute").mockImplementation((opportunity, market, _outcomes, identity) =>
        execute(opportunity, market, { buy: leg === "partial" ? { status: "partial", filledQuantity: "0.06" } : { status: "failed" },
          sell: { status: "filled" } }, identity));
      await startAndQueue();
      await refreshAndRecheck();
      const status = runtime.getStatus();
      expect(status, status.paperAutomation?.lastOutcome ?? "Missing paper outcome")
        .toMatchObject({ unresolvedExecutionCount: 1, paperAutomation: { state: "paused", submissions: 1 } });
      expect(runtime.getPaperExecutionMonitor().paperMonitor).toMatchObject({
        executions: [{ status: "unresolved", buyLeg: { status: leg }, sellLeg: { status: "filled",
          residualBaseExposure: leg === "partial" ? "0.04" : "0.1" } }],
        capital: { reservations: [{ status: "ACTIVE" }] }, lastReport: null,
      });
      expect(database.connection.prepare("SELECT status FROM capital_reservations").pluck().get()).toBe("ACTIVE");
      expect((await runtime.stop()).state).toBe("ERROR");
      const databasePath = database.path;
      database.close();
      database = new EngineDatabase({ path: databasePath });
      runtime = makeRuntime();
      await expect(runtime.start()).rejects.toThrow();
      expect(runtime.getStatus()).toMatchObject({ masterState: "ERROR", unresolvedExecutionCount: 1,
        emergencyStop: { trigger: "interrupted", persisted: true } });
      expect(database.connection.prepare("SELECT status FROM capital_reservations").pluck().get()).toBe("ACTIVE");
      expect(cycleCount()).toBe(1);
    });
  });

  it("cancels startup safely when stop races with asynchronous discovery", async () => {
    const discovery = deferred<Awaited<ReturnType<typeof discoverMarkets>>>();
    vi.mocked(discoverMarkets).mockReturnValue(discovery.promise);
    const runtime = new MarketEngineRuntime({ symbols: [] });

    const startPromise = runtime.start();
    const stopPromise = runtime.stop();
    expect(runtime.getStatus().masterState).toBe("STOPPING");

    discovery.resolve(emptyDiscovery());
    await expect(startPromise).rejects.toThrow("Runtime startup was cancelled by a stop request.");
    const status = await stopPromise;

    expect(status.state).toBe("STOPPED");
    expect(runtime.getStatus()).toMatchObject({
      masterState: "STOPPED",
      startedAt: null,
      adapters: { configured: 0 },
      executionReady: false,
    });
  });

  it("retains the previous metadata snapshot when restart discovery is partial", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();
    const previousMarkets = runtime.getMarkets();
    await runtime.stop();

    vi.mocked(discoverMarkets).mockResolvedValue({
      ...sharedMarketDiscovery(),
      markets: sharedMarketDiscovery().markets.filter(({ exchange }) => exchange !== "okx"),
      failedExchanges: ["okx"],
    });
    await expect(runtime.start()).rejects.toThrow(
      "Market metadata refresh failed for okx; retaining the previous complete metadata snapshot.",
    );
    expect(runtime.getMarkets()).toEqual(previousMarkets);
    expect(runtime.getStatus()).toMatchObject({
      masterState: "ERROR",
      startupError: expect.stringContaining("retaining the previous complete metadata snapshot"),
    });
  });

  it("does not replace complete metadata with a malformed refresh result", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();
    const previousMarkets = runtime.getMarkets();
    await runtime.stop();
    const incompleteDiscovery = sharedMarketDiscovery();
    incompleteDiscovery.markets = incompleteDiscovery.markets.map((market) =>
      market.exchange === "binance" ? { ...market, minNotional: "not-a-number" } : market,
    );
    vi.mocked(discoverMarkets).mockResolvedValue(incompleteDiscovery);

    await expect(runtime.start()).rejects.toThrow(
      "Market metadata refresh failed for binance; retaining the previous complete metadata snapshot.",
    );
    expect(runtime.getMarkets()).toEqual(previousMarkets);
    expect(runtime.getStatus().masterState).toBe("ERROR");
  });

  it("applies valid rule changes to diagnostics and revalidates a caller's older metadata before reservation", async () => {
    vi.useFakeTimers();
    const discovery = vi.mocked(discoverMarkets);
    discovery.mockResolvedValue(sharedMarketDiscovery());
    const runtime = new MarketEngineRuntime({
      symbols: ["BTC"], quantities: { "BTC/USDT": "0.1" }, capital: paperCapital, initialBalances: paperBalances,
    });
    await runtime.start();
    const oldMarket = runtime.getMarkets()[0]!;
    loadFreshBooks();
    expect(runtime.scan().opportunities.find(({ buyExchange, sellExchange }) =>
      buyExchange === "binance" && sellExchange === "bybit")).toBeDefined();
    discovery.mockResolvedValue({
      ...sharedMarketDiscovery(),
      markets: sharedMarketDiscovery().markets.map((market) =>
        market.exchange === "bybit" ? { ...market, minNotional: "20" } : market),
    });
    await vi.advanceTimersByTimeAsync(MARKET_METADATA_REFRESH_MS);
    loadFreshBooks();

    expect(runtime.getMarkets()[0]?.exchanges.bybit?.minNotional).toBe("20");
    expect(oldMarket.exchanges.bybit?.minNotional).toBe("5");
    expect(runtime.scan().ruleFailures).toEqual(expect.arrayContaining([
      expect.objectContaining({ buyExchange: "binance", sellExchange: "bybit", sellMinNotional: "20" }),
    ]));
    expect(runtime.paperExecutor.execute(opportunityFor(oldMarket), oldMarket)).toMatchObject({
      success: false, reason: "Trading rules validation failed.",
    });
    expect(runtime.wallet.getTransactions()).toEqual([]);
    expect(runtime.getCapitalStatus().reservations).toEqual([]);
    expect(adapterStarts.bybit).toHaveBeenCalledOnce();
    await runtime.stop();
  });

  it("retains partial venue metadata until its own monotonic cutoff, then recovers on a valid refresh", async () => {
    vi.useFakeTimers();
    const discovery = vi.mocked(discoverMarkets);
    discovery.mockResolvedValue(sharedMarketDiscovery());
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"], quantities: { "BTC/USDT": "0.1" } });
    const app = buildApiApp(runtime);
    try {
      await runtime.start();
      discovery.mockResolvedValue({
        ...sharedMarketDiscovery(), failedExchanges: ["bybit"],
        markets: sharedMarketDiscovery().markets.filter(({ exchange }) => exchange !== "bybit"),
      });
      await vi.advanceTimersByTimeAsync(MARKET_METADATA_MAX_AGE_MS - 1);
      loadFreshBooks();
      expect(runtime.getStatus().markets.metadata.venues.bybit.state).toBe("retained");
      expect(runtime.scan().opportunities.some(({ sellExchange }) => sellExchange === "bybit")).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      vi.setSystemTime(Date.now() - 60_000);
      loadFreshBooks();
      expect((await app.inject("/status")).json()).toMatchObject({
        masterState: "RUNNING", executionReady: false,
        markets: { metadata: { venues: { bybit: { state: "stale" }, binance: { state: "fresh" } } } },
      });
      const scan = runtime.scan();
      expect(scan.diagnostics.staleMarketMetadata).toBe(4);
      expect(scan.opportunities.map(({ sellExchange }) => sellExchange)).toEqual(["okx"]);
      const market = runtime.getMarkets()[0]!;
      expect(runtime.paperExecutor.execute(opportunityFor(market), market)).toMatchObject({
        success: false, reason: "Market metadata is stale for bybit BTC/USDT.",
      });
      expect(runtime.getCapitalStatus().reservations).toEqual([]);

      discovery.mockResolvedValue(sharedMarketDiscovery());
      await vi.advanceTimersByTimeAsync(MARKET_METADATA_REFRESH_MS);
      loadFreshBooks();
      expect(runtime.getStatus().markets.metadata.venues.bybit.state).toBe("fresh");
      expect(runtime.scan().opportunities.some(({ sellExchange }) => sellExchange === "bybit")).toBe(true);
    } finally {
      await runtime.stop();
      await app.close();
    }
  });

  it("blocks missing, renamed and weakened market rules while preserving last-known values and subscriptions", async () => {
    vi.useFakeTimers();
    const discovery = vi.mocked(discoverMarkets);
    const baseline = sharedMarketDiscovery();
    const bybit = baseline.markets.find(({ exchange }) => exchange === "bybit")!;
    const okx = baseline.markets.find(({ exchange }) => exchange === "okx")!;
    const binance = baseline.markets.find(({ exchange }) => exchange === "binance")!;
    discovery.mockResolvedValue(baseline);
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"], quantities: { "BTC/USDT": "0.1" } });
    await runtime.start();
    discovery.mockResolvedValue({
      ...baseline,
      markets: [
        { ...binance, minQuantity: "2", maxQuantity: "1" },
        { ...bybit, exchangeSymbol: "BTCUSDTNEW" },
        { ...okx, symbol: "ETH/USDT", baseAsset: "ETH", exchangeSymbol: "ETH-USDT" },
      ],
    });
    await vi.advanceTimersByTimeAsync(MARKET_METADATA_REFRESH_MS);
    loadFreshBooks();
    expect(runtime.getMarkets()).toEqual([
      expect.objectContaining({ exchanges: { binance, bybit, okx } }),
    ]);
    for (const { unavailableSelectedMarkets } of Object.values(runtime.getStatus().markets.metadata.venues)) {
      expect(unavailableSelectedMarkets).toBe(1);
    }
    expect(runtime.scan()).toMatchObject({ opportunities: [], diagnostics: { unavailableMarketMetadata: 6 } });
    expect(adapterStarts.binance).toHaveBeenCalledOnce();
    expect(adapterStops.binance).not.toHaveBeenCalled();

    discovery.mockResolvedValue({ ...baseline, markets: [binance, { ...bybit, minNotional: undefined }, okx] });
    await vi.advanceTimersByTimeAsync(MARKET_METADATA_REFRESH_MS);
    loadFreshBooks();
    expect(runtime.getMarkets()[0]?.exchanges.bybit?.minNotional).toBe("5");
    expect(runtime.scan().diagnostics.unavailableMarketMetadata).toBe(4);

    discovery.mockResolvedValue(baseline);
    await vi.advanceTimersByTimeAsync(MARKET_METADATA_REFRESH_MS);
    loadFreshBooks();
    expect(runtime.scan().diagnostics.unavailableMarketMetadata).toBe(0);
    expect(runtime.getMarkets()[0]?.exchanges).toEqual({ binance, bybit, okx });
    await runtime.stop();
  });

  it.each(["stop", "emergencyStop"] as const)("aborts an in-flight metadata refresh on %s and discards its result", async (operation) => {
    vi.useFakeTimers();
    const discovery = vi.mocked(discoverMarkets);
    discovery.mockResolvedValue(sharedMarketDiscovery());
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();
    const pending = deferred<Awaited<ReturnType<typeof discoverMarkets>>>();
    discovery.mockReturnValue(pending.promise);
    await vi.advanceTimersByTimeAsync(2 * MARKET_METADATA_REFRESH_MS);
    expect(discovery).toHaveBeenCalledTimes(2);
    const signal = discovery.mock.calls[1]?.[0];
    const stopped = runtime[operation]();
    expect(signal?.aborted).toBe(true);
    pending.resolve({
      ...sharedMarketDiscovery(),
      markets: sharedMarketDiscovery().markets.map((market) => ({ ...market, minNotional: "20" })),
    });
    await stopped;
    expect(runtime.getMarkets()[0]?.exchanges.binance?.minNotional).toBe("5");
    await vi.advanceTimersByTimeAsync(MARKET_METADATA_REFRESH_MS);
    expect(discovery).toHaveBeenCalledTimes(2);
    expect(runtime.getStatus().masterState).toBe(operation === "stop" ? "STOPPED" : "ERROR");
  });

  it("retains a durable hold through metadata expiry and allows its existing cycle to reconcile once", async () => {
    vi.useFakeTimers();
    const database = new EngineDatabase({ path: ":memory:" });
    const repository = new ExecutionPersistenceRepository(database);
    const runtime = new MarketEngineRuntime({
      symbols: ["BTC"], executionPersistence: repository, capital: paperCapital, initialBalances: paperBalances,
    });
    try {
      const discovery = vi.mocked(discoverMarkets);
      discovery.mockResolvedValue(sharedMarketDiscovery());
      await runtime.start();
      const market = runtime.getMarkets()[0]!;
      const opened = runtime.paperExecutor.execute(opportunityFor(market), market, { sell: { status: "pending" } });
      if (opened.success || !("unresolved" in opened)) throw new Error("Expected unresolved execution.");
      const before = database.connection.serialize();
      discovery.mockRejectedValue(new Error("Fixture discovery outage"));
      await vi.advanceTimersByTimeAsync(MARKET_METADATA_MAX_AGE_MS);
      expect(runtime.getStatus().markets.metadata.venues.bybit.state).toBe("stale");
      expect(database.connection.serialize()).toEqual(before);
      expect(runtime.getCapitalStatus().reservations).toEqual([expect.objectContaining({ status: "ACTIVE" })]);

      const opportunity = opportunityFor(market);
      expect(runtime.paperExecutor.reconcileExecution(opened.cycleId, opportunity, market, { sell: { status: "filled" } }))
        .toMatchObject({ success: true });
      const after = database.connection.serialize();
      expect(runtime.paperExecutor.reconcileExecution(opened.cycleId, opportunity, market, { sell: { status: "filled" } }))
        .toMatchObject({ success: true });
      expect(database.connection.serialize()).toEqual(after);
      expect(runtime.getCapitalStatus().activeGlobalExposure).toBe("0");
    } finally {
      const stopped = runtime.stop();
      await vi.advanceTimersByTimeAsync(30_001);
      await stopped;
      database.close();
    }
  });

  it("stops every adapter if one adapter fails during startup", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    adapterStarts.binance.mockImplementation(() => {
      throw new Error("binance startup failed");
    });
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });

    await expect(runtime.start()).rejects.toThrow("binance startup failed");

    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
    expect(runtime.getStatus()).toMatchObject({
      masterState: "ERROR",
      startupError: "binance startup failed",
      adapterShutdownFailures: [],
    });
    expect(runtime.getStatus().executionReady).toBe(false);
    expect(diagnostic).not.toHaveBeenCalled();
  });

  it("waits for active cycles before completing runtime shutdown", async () => {
    const runtime = new MarketEngineRuntime({ symbols: [] });
    const tracker = runtime.executionTracker;
    tracker.setStarting();
    tracker.setRunning();
    const cycleId = tracker.beginCycle("BTC/USDT", "binance", "bybit", "0.1");
    if (!cycleId) throw new Error("Expected execution cycle to start.");

    const stopPromise = runtime.stop();
    expect(runtime.getStatus().masterState).toBe("STOPPING");
    let stopCompleted = false;
    void stopPromise.then(() => { stopCompleted = true; });
    await Promise.resolve();
    expect(stopCompleted).toBe(false);

    tracker.reconcile(
      cycleId,
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
    );
    const status = await stopPromise;

    expect(status.state).toBe("STOPPED");
    expect(runtime.getStatus().activeExecutions).toEqual([]);
  });

  it("includes per-leg paper residual exposure in runtime status", async () => {
    const market: MappedMarket = {
      symbol: "BTC/USDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
      exchanges: {
        binance: {
          exchange: "binance", symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT",
          baseAsset: "BTC", quoteAsset: "USDT", priceTickSize: "0.01",
          quantityStepSize: "0.001", minQuantity: "0.001", minNotional: "5",
        },
        bybit: {
          exchange: "bybit", symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT",
          baseAsset: "BTC", quoteAsset: "USDT", priceTickSize: "0.01",
          quantityStepSize: "0.001", minQuantity: "0.001", minNotional: "5",
        },
      },
    };
    const manager = new MultiCoinOrderBookManager();
    const buyBook = new OrderBook();
    buyBook.loadSnapshot({ updateId: 1, bids: [{ price: "98", quantity: "2" }], asks: [{ price: "99", quantity: "2" }] });
    const sellBook = new OrderBook();
    sellBook.loadSnapshot({ updateId: 1, bids: [{ price: "102", quantity: "2" }], asks: [{ price: "103", quantity: "2" }] });
    manager.register("binance", market.symbol, buyBook);
    manager.register("bybit", market.symbol, sellBook);
    manager.setConnectionState("binance", market.symbol, "connected");
    manager.setConnectionState("bybit", market.symbol, "connected");
    const opportunity = scanArbitrage({
      markets: [market],
      quantities: { "BTC/USDT": "0.1" },
      manager,
      now: Date.now(),
    }).opportunities.find((item) => item.buyExchange === "binance" && item.sellExchange === "bybit");
    if (!opportunity) throw new Error("Expected a test opportunity.");

    const runtime = new MarketEngineRuntime({
      symbols: [],
      initialBalances: { binance: { USDT: "1000" }, bybit: { BTC: "2" }, okx: {} },
      capital: { globalMaxCapitalAllocation: "50", exchangeAllocations: { binance: "39", bybit: "11" } },
    });
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    await runtime.start();
    runtime.paperExecutor.execute(opportunity, market, {
      buy: { status: "partial", filledQuantity: "0.04" },
      sell: { status: "filled" },
    });

    expect(runtime.getStatus()).toMatchObject({
      mode: "paper-only",
      executionReady: false,
      paperExecutions: {
        unresolvedExecutionCount: 1,
        unresolvedExecutions: [{
          cycleId: "paired-1",
          buyLeg: { residualBaseExposure: "0", residualQuoteExposure: "5.94" },
          sellLeg: { residualBaseExposure: "0.06", residualQuoteExposure: "0" },
        }],
      },
    });
  });

  it("rejects capital limit reductions while executions are active or unresolved", () => {
    const runtime = new MarketEngineRuntime({ symbols: [] });
    runtime.executionTracker.setStarting();
    runtime.executionTracker.setRunning();
    const cycleId = runtime.executionTracker.beginCycle(
      "BTC/USDT",
      "binance",
      "bybit",
      "0.1",
    );
    if (!cycleId) throw new Error("Expected execution cycle to start.");
    const before = runtime.getCapitalStatus();

    expect(() => runtime.updateCapitalConfig({ globalMaxCapitalAllocation: "40" })).toThrow(
      "Capital limits cannot be reduced while executions are active or unresolved.",
    );
    expect(() => runtime.capitalManager.updateConfig({ globalMaxCapitalAllocation: "40" })).toThrow(
      "Capital limits cannot be reduced while executions are active or unresolved.",
    );
    expect(runtime.getCapitalStatus()).toEqual(before);

    runtime.executionTracker.reconcile(
      cycleId,
      { status: "unknown", filledAmount: "0.05", residualExposure: "0.05" },
      { status: "pending", filledAmount: "0", residualExposure: "0" },
    );
    expect(runtime.executionTracker.getStatus().unresolvedExecutionCount).toBe(1);
    expect(() => runtime.updateCapitalConfig({ globalMaxCapitalAllocation: "40" })).toThrow(
      "Capital limits cannot be reduced while executions are active or unresolved.",
    );
    expect(runtime.getCapitalStatus()).toEqual(before);
  });

  it("returns ERROR instead of success when runtime shutdown times out", async () => {
    vi.useFakeTimers();
    try {
      const runtime = new MarketEngineRuntime({
        symbols: [],
        gracefulShutdownTimeoutMs: 100,
      });
      runtime.executionTracker.setStarting();
      runtime.executionTracker.setRunning();
      const cycleId = runtime.executionTracker.beginCycle(
        "BTC/USDT",
        "binance",
        "bybit",
        "0.1",
      );
      if (!cycleId) throw new Error("Expected execution cycle to start.");

      const stopPromise = runtime.stop();
      runtime.executionTracker.reconcile(
        cycleId,
        { status: "failed", filledAmount: "0", residualExposure: "0.1" },
        { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      );
      await vi.advanceTimersByTimeAsync(101);
      const status = await stopPromise;

      expect(status.state).toBe("ERROR");
      expect(status.unresolvedExecutionCount).toBe(1);
      expect(runtime.getStatus()).toMatchObject({
        masterState: "ERROR",
        unresolvedExecutionCount: 1,
        executionReady: false,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops every adapter and reports a failure when one adapter throws", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    adapterStops.binance.mockImplementation(() => { throw new Error("binance stop failed"); });
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();

    const status = await runtime.stop();

    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
    expect(status.state).toBe("ERROR");
    expect(runtime.getStatus()).toMatchObject({
      masterState: "ERROR",
      shutdownReason: "Adapter shutdown failed: BinanceOrderBookClient: binance stop failed",
      adapterShutdownFailures: [{
        adapter: "BinanceOrderBookClient",
        reason: "binance stop failed",
      }],
    });
    expect(runtime.getStatus().executionReady).toBe(false);
    expect(diagnostic).toHaveBeenCalledOnce();
    await expect(runtime.start()).rejects.toThrow("Bot cannot restart after an adapter shutdown failure.");
  });

  it("captures all adapter shutdown failures", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    adapterStops.bybit.mockImplementation(() => { throw new Error("bybit stop failed"); });
    adapterStops.okx.mockImplementation(() => { throw new Error("okx stop failed"); });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();

    const status = await runtime.stop();

    expect(status.state).toBe("ERROR");
    expect(runtime.getStatus().adapterShutdownFailures).toEqual([
      { adapter: "OkxOrderBookClient", reason: "okx stop failed" },
      { adapter: "BybitOrderBookClient", reason: "bybit stop failed" },
    ]);
    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
  });

  it("preserves an existing generic error when adapter shutdown also fails", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    adapterStops.bybit.mockImplementation(() => { throw new Error("bybit stop failed"); });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();
    runtime.executionTracker.setError("Original runtime failure.");

    const first = runtime.stop();
    const second = runtime.stop();
    expect(second).toBe(first);
    const status = await first;
    const repeated = await runtime.stop();

    expect(status.state).toBe("ERROR");
    expect(runtime.getStatus().shutdownReason).toBe("Original runtime failure.");
    expect(runtime.getStatus().adapterShutdownFailures).toEqual([
      { adapter: "BybitOrderBookClient", reason: "bybit stop failed" },
    ]);
    expect(repeated).toEqual(status);
    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
    await expect(runtime.start()).rejects.toThrow("Bot cannot restart after an adapter shutdown failure.");
  });

  it("shares one adapter shutdown across concurrent callers while cycles reconcile", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();
    const cycleId = runtime.executionTracker.beginCycle("BTC/USDT", "binance", "bybit", "0.1");
    if (!cycleId) throw new Error("Expected execution cycle to start.");

    const first = runtime.stop();
    const second = runtime.stop();
    expect(second).toBe(first);
    expect(adapterStops.binance).not.toHaveBeenCalled();
    expect(runtime.getStatus().masterState).toBe("STOPPING");

    runtime.executionTracker.reconcile(
      cycleId,
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      { status: "filled", filledAmount: "0.1", residualExposure: "0" },
    );
    const results = await Promise.all([first, second]);

    expect(results[0].state).toBe("STOPPED");
    expect(results[1]).toEqual(results[0]);
    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
  });

  it("does not report STOPPED until every asynchronous adapter shutdown completes", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    const bybitClose = deferred<void>();
    adapterStops.bybit.mockReturnValue(bybitClose.promise);
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"] });
    await runtime.start();

    const stopPromise = runtime.stop();
    await Promise.resolve();
    await Promise.resolve();

    expect(adapterStops.binance).toHaveBeenCalledOnce();
    expect(adapterStops.bybit).toHaveBeenCalledOnce();
    expect(adapterStops.okx).toHaveBeenCalledOnce();
    expect(runtime.getStatus().masterState).toBe("STOPPING");

    bybitClose.resolve();
    const status = await stopPromise;
    expect(status.state).toBe("STOPPED");
  });

  it("does not recover a timeout after adapter shutdown failure and late reconciliation", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
      adapterStops.binance.mockImplementation(() => { throw new Error("adapter remains open"); });
      vi.spyOn(console, "error").mockImplementation(() => {});
      const runtime = new MarketEngineRuntime({
        symbols: ["BTC"],
        gracefulShutdownTimeoutMs: 100,
      });
      await runtime.start();
      const cycleId = runtime.executionTracker.beginCycle("BTC/USDT", "binance", "bybit", "0.1");
      if (!cycleId) throw new Error("Expected execution cycle to start.");

      const stopPromise = runtime.stop();
      await vi.advanceTimersByTimeAsync(101);
      const stopped = await stopPromise;
      expect(stopped.state).toBe("ERROR");
      expect(runtime.getStatus().adapterShutdownFailures).toHaveLength(1);

      runtime.executionTracker.reconcile(
        cycleId,
        { status: "filled", filledAmount: "0.1", residualExposure: "0" },
        { status: "filled", filledAmount: "0.1", residualExposure: "0" },
      );
      expect(runtime.getStatus().masterState).toBe("ERROR");
      await expect(runtime.start()).rejects.toThrow("Bot cannot restart after an adapter shutdown failure.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("escalates an API graceful stop immediately, retains the hold, and requires reset after restart and settlement", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    const closeFeed = deferred<void>();
    adapterStops.bybit.mockReturnValueOnce(closeFeed.promise);
    const directory = mkdtempSync(join(tmpdir(), "arbix-emergency-restart-"));
    const path = join(directory, "state.sqlite");
    let database = new EngineDatabase({ path });
    let repository = new ExecutionPersistenceRepository(database);
    const runtime = new MarketEngineRuntime({
      symbols: ["BTC"], capital: paperCapital, initialBalances: paperBalances, executionPersistence: repository,
    });
    let app = buildApiApp(runtime);
    try {
      await runtime.start();
      const market = runtime.getMarkets()[0]!;
      const opportunity = opportunityFor(market);
      const opened = runtime.paperExecutor.execute(opportunity, market, { sell: { status: "pending" } });
      if (!("cycleId" in opened)) throw new Error("Expected a held paper execution.");
      const wallet = runtime.getPortfolio();
      const holds = runtime.getCapitalStatus();
      const stopping = runtime.stop();
      expect(runtime.getStatus().masterState).toBe("STOPPING");
      expect(adapterStops.binance).not.toHaveBeenCalled();
      const first = app.inject({ method: "POST", url: "/control/emergency-stop" });
      await vi.waitFor(() => expect(adapterStops.bybit).toHaveBeenCalledOnce());
      const second = app.inject({ method: "POST", url: "/control/emergency-stop" });
      expect(runtime.getStatus()).toMatchObject({
        shutdownInProgress: true, masterState: "ERROR", unresolvedExecutionCount: 1,
        paperExecutions: { activeExecutionCount: 0, unresolvedExecutionCount: 1 },
        emergencyStop: { trigger: "operator", persisted: true }, canResetEmergencyStop: false,
      });
      const denied = await app.inject({ method: "POST", url: "/control/reset-emergency-stop" });
      expect(denied.statusCode).toBe(409);
      expect((await app.inject({ method: "POST", url: "/control/start" })).statusCode).toBe(409);
      const latchedDatabase = database.connection.serialize();
      expect((await app.inject({
        method: "POST", url: "/capital", payload: { exchangeAllocations: { binance: "20" } },
      })).statusCode).toBe(400);
      expect(runtime.paperExecutor.execute({ ...opportunity, detectedAt: opportunity.detectedAt + 1 }, market)).toMatchObject({
        success: false, reason: expect.stringContaining("no new cycle"),
      });
      expect(runtime.getPortfolio()).toEqual(wallet);
      expect(runtime.getCapitalStatus()).toEqual(holds);
      expect(database.connection.serialize()).toEqual(latchedDatabase);
      closeFeed.resolve();
      expect((await stopping).state).toBe("ERROR");
      const accepted = await Promise.all([first, second]);
      expect(accepted.map(({ statusCode }) => statusCode)).toEqual([200, 200]);
      expect(accepted[0].json().emergencyStop).toEqual(accepted[1].json().emergencyStop);
      for (const stop of Object.values(adapterStops)) expect(stop).toHaveBeenCalledOnce();
      expect(repository.loadPaperControlState()?.kind).toBe("operator");
      await app.close();
      database.close();

      database = new EngineDatabase({ path });
      repository = new ExecutionPersistenceRepository(database);
      const restarted = new MarketEngineRuntime({ symbols: ["BTC"], executionPersistence: repository });
      app = buildApiApp(restarted);
      expect(restarted.getStatus()).toMatchObject({ unresolvedExecutionCount: 1, canResetEmergencyStop: false });
      expect(restarted.getPortfolio()).toEqual(wallet);
      expect(restarted.getCapitalStatus()).toEqual(holds);
      await expect(restarted.start()).rejects.toThrow(/emergency stop/);
      const fresh = opportunityFor(market);
      expect(restarted.paperExecutor.reconcileExecution(opened.cycleId, fresh, market, { sell: { status: "filled" } }))
        .toMatchObject({ success: true });
      const afterSettlement = database.connection.serialize();
      expect(restarted.paperExecutor.reconcileExecution(opened.cycleId, fresh, market, { sell: { status: "filled" } }))
        .toMatchObject({ success: true });
      expect(database.connection.serialize()).toEqual(afterSettlement);
      expect(restarted.getCapitalStatus().activeGlobalExposure).toBe("0");
      expect(restarted.getStatus()).toMatchObject({ masterState: "ERROR", canStart: false, canResetEmergencyStop: true });
      const reset = await app.inject({ method: "POST", url: "/control/reset-emergency-stop" });
      expect(reset.statusCode).toBe(200);
      expect(reset.json()).toMatchObject({ masterState: "STOPPED", emergencyStop: null, canStart: true });
      expect(repository.loadPaperControlState()?.kind).toBe("stopped");
      expect(adapterStarts.bybit).toHaveBeenCalledOnce();
      await restarted.start();
      expect(adapterStarts.bybit).toHaveBeenCalledTimes(2);
      await restarted.stop();
    } finally {
      closeFeed.resolve();
      await app.close();
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("latches a graceful drain timeout and does not clear it on late reconciliation", async () => {
    vi.useFakeTimers();
    const database = new EngineDatabase({ path: ":memory:" });
    try {
      vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
      const repository = new ExecutionPersistenceRepository(database);
      const runtime = new MarketEngineRuntime({
        symbols: ["BTC"], capital: paperCapital, initialBalances: paperBalances, executionPersistence: repository,
        gracefulShutdownTimeoutMs: 25,
      });
      await runtime.start();
      const market = runtime.getMarkets()[0]!;
      const opportunity = opportunityFor(market);
      const pending = { status: "pending" } as const;
      const opened = runtime.paperExecutor.execute(opportunity, market, { buy: pending, sell: pending });
      if (!("cycleId" in opened)) throw new Error("Expected a held paper execution.");
      const stop = runtime.stop();
      await vi.advanceTimersByTimeAsync(25);
      expect(await stop).toMatchObject({ state: "ERROR", unresolvedExecutionCount: 1 });
      expect(repository.loadPaperControlState()?.kind).toBe("drain-timeout");
      await runtime.emergencyStop();
      expect(runtime.getStatus().emergencyStop?.trigger).toBe("drain-timeout");
      expect(runtime.getCapitalStatus().activeGlobalExposure).toBe("20.4204");
      const zero = { status: "zero" } as const;
      expect(runtime.paperExecutor.reconcileExecution(opened.cycleId, opportunity, market, { buy: zero, sell: zero }))
        .toMatchObject({ resolvedWithoutTrade: true });
      expect(runtime.getStatus()).toMatchObject({ masterState: "ERROR", canResetEmergencyStop: true });
      await expect(runtime.start()).rejects.toThrow(/emergency stop/);
    } finally {
      vi.useRealTimers();
      database.close();
    }
  });

  it("reports an unconfirmed adapter deadline and blocks reset after a late close", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
      const close = deferred<void>();
      adapterStops.okx.mockReturnValue(close.promise);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const runtime = new MarketEngineRuntime({ symbols: ["BTC"], adapterShutdownTimeoutMs: 20 });
      await runtime.start();
      const stopping = runtime.emergencyStop();
      await vi.advanceTimersByTimeAsync(20);
      await stopping;
      expect(runtime.getStatus()).toMatchObject({
        masterState: "ERROR", canResetEmergencyStop: false,
        adapterShutdownFailures: [{ adapter: "OkxOrderBookClient", reason: "No shutdown confirmation within 20ms." }],
      });
      close.resolve();
      await Promise.resolve();
      expect(() => runtime.resetEmergencyStop()).toThrow(/Adapter shutdown is not confirmed/);
      await expect(runtime.start()).rejects.toThrow(/adapter shutdown failure/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("restores the interrupted-run guard if the emergency latch write fails", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(emptyDiscovery());
    const directory = mkdtempSync(join(tmpdir(), "arbix-emergency-write-failure-"));
    const path = join(directory, "state.sqlite");
    let database = new EngineDatabase({ path });
    let repository = new ExecutionPersistenceRepository(database);
    const runtime = new MarketEngineRuntime({ executionPersistence: repository });
    const app = buildApiApp(runtime);
    try {
      await runtime.start();
      database.connection.exec(`
        CREATE TEMP TRIGGER reject_emergency BEFORE UPDATE ON runtime_state WHEN NEW.master_state = 'ERROR'
        BEGIN SELECT RAISE(ABORT, 'injected latch write failure'); END;
      `);
      const response = await app.inject({ method: "POST", url: "/control/emergency-stop" });
      expect(response.statusCode).toBe(503);
      expect(response.json().status).toMatchObject({
        masterState: "ERROR", canStart: false, canResetEmergencyStop: false,
        emergencyStop: { persisted: false, trigger: "operator" }, controlWriteError: "injected latch write failure",
      });
      expect(database.connection.prepare("SELECT master_state FROM runtime_state").get()).toEqual({ master_state: "RUNNING" });
      await app.close();
      database.close();
      database = new EngineDatabase({ path });
      repository = new ExecutionPersistenceRepository(database);
      const reopened = new MarketEngineRuntime({ executionPersistence: repository });
      expect(reopened.getStatus()).toMatchObject({
        masterState: "ERROR", canStart: false, emergencyStop: { trigger: "interrupted", persisted: true },
      });
      await expect(reopened.start()).rejects.toThrow(/emergency stop/);
      reopened.resetEmergencyStop();
      expect(repository.loadPaperControlState()?.kind).toBe("stopped");
    } finally {
      await app.close();
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("cancels discovery and closes admission permanently for process shutdown", async () => {
    const database = new EngineDatabase({ path: ":memory:" });
    try {
      vi.mocked(discoverMarkets).mockImplementation((signal) => new Promise((_, reject) => {
        signal!.addEventListener("abort", () => reject(signal!.reason), { once: true });
      }));
      const repository = new ExecutionPersistenceRepository(database);
      const runtime = new MarketEngineRuntime({ executionPersistence: repository });
      const starting = runtime.start();
      const stopping = runtime.stopForProcessExit();
      expect(runtime.stopForProcessExit()).toBe(stopping);
      await expect(starting).rejects.toThrow(/cancelled by a stop request/);
      expect(await stopping).toMatchObject({ state: "STOPPED" });
      expect(repository.loadPaperControlState()?.kind).toBe("stopped");
      expect(adapterStarts.binance).not.toHaveBeenCalled();
      await expect(runtime.start()).rejects.toThrow(/shutdown is in progress/);
    } finally {
      database.close();
    }
  });

  it("allows an explicit restart after graceful stop and late safe reconciliation", async () => {
    vi.mocked(discoverMarkets).mockResolvedValue(sharedMarketDiscovery());
    const database = new EngineDatabase({ path: ":memory:" });
    try {
      const repository = new ExecutionPersistenceRepository(database);
      const runtime = new MarketEngineRuntime({
        symbols: ["BTC"], initialBalances: paperBalances, capital: paperCapital, executionPersistence: repository,
      });
      await runtime.start();
      const market = runtime.getMarkets()[0]!;
      const opportunity = opportunityFor(market);
      const opened = runtime.paperExecutor.execute(opportunity, market, {
        buy: { status: "partial", filledQuantity: "0.04" },
      });
      if (!("cycleId" in opened)) throw new Error("Expected a held paper execution.");
      expect(await runtime.stop()).toMatchObject({ state: "ERROR", unresolvedExecutionCount: 1 });
      expect(repository.loadPaperControlState()?.kind).toBe("armed");
      expect(runtime.paperExecutor.reconcileExecution(opened.cycleId, opportunityFor(market), market, {
        buy: { status: "filled" },
      })).toMatchObject({ success: true });
      expect(runtime.getStatus()).toMatchObject({ masterState: "STOPPED", emergencyStop: null, canStart: true });
      await runtime.start();
      expect(runtime.getStatus().masterState).toBe("RUNNING");
      expect(runtime.getCapitalStatus().activeGlobalExposure).toBe("0");
      await runtime.stop();
      expect(repository.loadPaperControlState()?.kind).toBe("stopped");
    } finally {
      database.close();
    }
  });

  it("fails closed on malformed persisted runtime control state and preserves it", async () => {
    const database = new EngineDatabase({ path: ":memory:" });
    try {
      database.connection.exec(`
        INSERT INTO runtime_state VALUES (1, 'ERROR', 'unrecognized', 0, 'paper-only', 0, 1)
      `);
      const before = database.connection.serialize();
      const runtime = new MarketEngineRuntime({ executionPersistence: new ExecutionPersistenceRepository(database) });
      await expect(runtime.start()).rejects.toThrow(/Invalid persisted paper runtime control state/);
      await runtime.emergencyStop();
      expect(runtime.getStatus()).toMatchObject({ masterState: "ERROR", canResetEmergencyStop: false });
      expect(database.connection.serialize()).toEqual(before);
    } finally {
      database.close();
    }
  });
});
