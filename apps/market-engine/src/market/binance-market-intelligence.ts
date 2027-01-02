import { freemem } from "node:os";
import { Decimal } from "decimal.js";
import { binancePublicCooldown, observeBinancePublicLimit } from "./binance-public-cooldown.js";
import { MARKET_INTELLIGENCE_VERSION, regimeFrameAt, type BinanceCatalogueInstrument, type BinanceCataloguePage,
  type BinanceInstrumentId, type FuturesDataDiagnostic, type IndicatorPeriods, type MarketCandles, type MarketIntelligence, type MarketTicker, type RegimeFrame, type RegimeOptions,
  type StructureOptions, type TerminalCandle, type TerminalInterval, type TerminalProduct } from "@arbix/shared-types";
import { OrderBook, type OrderBookSnapshot } from "../orderbook/order-book.js";
import { BinanceChartData } from "./binance-chart-data.js";
import { FuturesPublicError, futuresDiagnostic, readFuturesPublic } from "./futures-public-data.js";
import { inspectCandleWindow, marketCandleIndex } from "./candle-window.js";
import { classifyMarketRegime } from "./market-regime.js";
import { summarizeMarketStructure } from "./market-structure.js";
import { createBinanceCatalogue } from "./binance-catalogue.js";
import { sharedQuantityGrid } from "./quantity-grid.js";
import { priceAction, type PriceActionEvidence } from "../research/price-action.js";
import { MarketActivity, type RankedMarketActivity } from "./market-activity.js";
import { MARKET_DEPTH_LEVELS, MARKET_DETAIL_BUDGET, marketCandleStart, REST_BOOK_MAX_AGE_MS,
  SHARED_BOOK_MAX_AGE_MS, spreadMetrics, summarizeBook, summarizeCandles } from "./market-features.js";

type Catalogue = ReturnType<typeof createBinanceCatalogue>;
interface Options {
  publicReads?: boolean;
  publicReadSignal?: () => AbortSignal | undefined;
  shadowReads?: boolean;
  request?: typeof fetch;
  charts?: BinanceChartData;
  sharedBook?: (instrument: BinanceCatalogueInstrument) => OrderBook | undefined;
  sharedFunding?: (symbol: string) => Omit<NonNullable<MarketIntelligence["derivatives"]>, "openInterest"> | undefined;
  sharedTickers?: (product: TerminalProduct) => { at: number; rows: ReadonlyMap<string, MarketTicker> } | undefined;
  guardedSpotSymbol?: string;
  continuous?: boolean;
  activityRanking?: boolean;
  openPositions?: () => readonly BinanceInstrumentId[];
  hasCapacity?: () => boolean;
}
const products = ["spot", "usdm"] as const;
const tickerCooldown = 60_000;
const tickerMaxAge = 2 * tickerCooldown;
const depthCacheLimit = 8;
const regimeOverviewLimit = 8;
const strategyContextLimit = 48;
const demoMoves = [0, 1, 3, 1, 0, -2, 0, 3, 4, 5, 4, 2, 0, -3, -4, -5, -3, 0, 6, 7, 6] as const;
const demoEpoch = Date.UTC(2026, 11, 22, 12);
const maxTickerRows = 10_000;
const maximumResponseBytes = 4 * 1024 * 1024;
const derivativesMaxAge = 60_000;
const decimal = /^\d{1,30}(\.\d{1,30})?$/;
const signedDecimal = /^-?\d{1,30}(\.\d{1,30})?$/;

function freshSharedBook(book: OrderBook | undefined, at: number, notBefore = 0): boolean {
  if (!book?.isValid()) return false;
  const observedAt = book.getLastUpdatedAt();
  const bid = book.getBestBid();
  const ask = book.getBestAsk();
  return observedAt > 0 && observedAt >= notBefore && observedAt <= at && at - observedAt < SHARED_BOOK_MAX_AGE_MS &&
    !!bid && !!ask && new Decimal(ask.price).gt(bid.price);
}

function data(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function positive(value: unknown): value is string {
  return typeof value === "string" && decimal.test(value) && new Decimal(value).gt(0);
}

function host(product: TerminalProduct): string {
  return product === "spot" ? "https://data-api.binance.vision/api/v3" : "https://fapi.binance.com/fapi/v1";
}

export function marketDepthSelection(openPositions: readonly BinanceInstrumentId[], selected: BinanceInstrumentId) {
  const scope = new Set<BinanceInstrumentId>();
  for (const id of openPositions) {
    scope.add(id);
    if (scope.size === MARKET_DETAIL_BUDGET) return scope;
  }
  scope.add(selected);
  return scope;
}

function demoPrice(row: BinanceCatalogueInstrument): Decimal {
  return new Decimal(row.quoteAsset === "BTC" ? "0.03" : row.product === "spot" ? "83" : "84");
}

function demoTicker(row: BinanceCatalogueInstrument, now: number): MarketTicker {
  return { source: "demo", freshness: "fresh", observedAt: now, price: demoPrice(row).toFixed(),
    change24hPercent: "1.2", volume24hQuote: row.quoteAsset === "BTC" ? "16" : "124000", spreadBps: "20.000000" };
}

type Depth = { snapshot: OrderBookSnapshot | null; observedAt: number };

function executableSample(row: BinanceCatalogueInstrument, snapshot: OrderBookSnapshot | null, budget = "20"): string | null {
  const { rules, fee } = row;
  const bid = snapshot?.bids[0]?.price, ask = snapshot?.asks[0]?.price;
  if (!bid || !ask || row.quoteAsset !== "USDT" || !fee || !rules.marketMinNotional) return null;
  const grid = sharedQuantityGrid([{ quantityStepSize: rules.quantityStep ?? undefined,
    marketQuantityStepSize: rules.marketQuantityStep ?? undefined, minQuantity: rules.minQuantity ?? undefined,
    marketMinQuantity: rules.marketMinQuantity ?? undefined, maxQuantity: rules.maxQuantity ?? undefined,
    marketMaxQuantity: rules.marketMaxQuantity ?? undefined }]);
  if (!grid) return null;
  const cost = new Decimal(ask).mul("1.0003").mul(new Decimal(1).plus(fee.buyTaker));
  const quantity = new Decimal(budget).div(cost).div(grid.step).floor().mul(grid.step);
  return quantity.gte(grid.minimum) && (!grid.maximum || quantity.lte(grid.maximum)) &&
    quantity.mul(bid).gte(rules.marketMinNotional) &&
    (!rules.marketMaxNotional || quantity.mul(ask).lte(rules.marketMaxNotional)) ? quantity.toFixed() : null;
}
export interface ShadowMarketSample {
  candles: TerminalCandle[];
  book: OrderBookSnapshot & { observedAt: number };
  availableAt: number;
}
interface ShadowMarketScope {
  observedAt: number;
  catalogue: Catalogue;
  liquid: ReadonlySet<string>;
}

export class BinanceMarketIntelligence {
  private readonly activity = new MarketActivity();
  private readonly activityRanks = new Map<TerminalProduct, { at: number; rows: RankedMarketActivity[] }>();
  private readonly decisionFrames = new Map<string, { through: number; attemptedAt: number; evidence: PriceActionEvidence | null }>();
  private readonly shutdown = new AbortController();
  private readonly tickers = new Map<TerminalProduct, ReadonlyMap<string, MarketTicker>>();
  private readonly attemptedTicker = new Map<TerminalProduct, number>();
  private readonly depth = new Map<BinanceInstrumentId, Depth>();
  private readonly derivatives = new Map<BinanceInstrumentId, NonNullable<MarketIntelligence["derivatives"]>>();
  private readonly futuresIssues = new Map<string, FuturesDataDiagnostic>();
  private derivativesAllowedAt = 0;
  private readonly regimeOverview = new Map<BinanceInstrumentId, RegimeFrame>();
  private readonly request;
  private readonly charts;
  private readonly hasCapacity;
  private pending?: { key: string; task: Promise<void> };
  private detailsAllowedAt = 0;

  constructor(private readonly catalogue: Catalogue, private readonly options: Options = {}) {
    this.request = options.request ?? fetch;
    this.charts = options.charts ?? new BinanceChartData(this.request);
    this.hasCapacity = options.hasCapacity ?? (() => freemem() >= 1.5 * 1024 ** 3);
  }

  private canRead(): boolean {
    return this.options.publicReads === true && this.catalogue.source === "cached" &&
      !this.shutdown.signal.aborted && (!this.options.publicReadSignal || this.options.publicReadSignal()?.aborted === false) &&
      this.hasCapacity();
  }

  private run(key: string, work: () => Promise<void>, allowed = this.canRead()): Promise<void> {
    if (this.pending) return this.pending.key === key ? this.pending.task : Promise.resolve();
    if (!allowed) return Promise.resolve();
    const task = work().finally(() => { this.pending = undefined; });
    this.pending = { key, task };
    return task;
  }

  async close(): Promise<void> {
    this.shutdown.abort();
    await this.pending?.task;
  }

  cacheUsage() {
    return { ...this.charts.cacheUsage(), depthBooks: this.depth.size, contextFrames: this.decisionFrames.size,
      derivatives: this.derivatives.size, spotTickers: this.tickers.get("spot")?.size ?? 0, futuresTickers: this.tickers.get("usdm")?.size ?? 0 };
  }

  private canSampleShadow(signal: AbortSignal) {
    return this.options.shadowReads === true && !signal.aborted && !this.shutdown.signal.aborted && this.hasCapacity();
  }

  async shadowScope(symbols: readonly string[], signal: AbortSignal): Promise<ShadowMarketScope | undefined> {
    if (symbols.length < 1 || symbols.length > 3) throw new Error("Shadow preflight accepts one to three Spot pairs.");
    let scope: ShadowMarketScope | undefined;
    await this.run("shadow:preflight", async () => {
      const query = new URLSearchParams({ symbols: JSON.stringify(symbols), showPermissionSets: "false" });
      const at = Date.now();
      const exchangeInfo = await this.json(`${host("spot")}/exchangeInfo?${query}`, signal);
      if (!this.canSampleShadow(signal) || !exchangeInfo) return;
      const tickerQuery = new URLSearchParams({ symbols: JSON.stringify(symbols), type: "MINI" });
      const tickers = await this.json(`${host("spot")}/ticker/24hr?${tickerQuery}`, signal);
      if (!Array.isArray(tickers) || tickers.length > symbols.length || !this.canSampleShadow(signal)) return;
      const liquid = new Set<string>();
      const seen = new Set<string>();
      const now = Date.now();
      for (const item of tickers) {
        const row = data(item);
        if (typeof row?.symbol !== "string" || !symbols.includes(row.symbol) || seen.has(row.symbol)) return;
        seen.add(row.symbol);
        if (!positive(row.quoteVolume) ||
            typeof row.closeTime !== "number" || !Number.isSafeInteger(row.closeTime) ||
            row.closeTime > now + 5_000 || now - row.closeTime >= tickerMaxAge) continue;
        if (new Decimal(row.quoteVolume).gte(10_000_000)) liquid.add(row.symbol);
      }
      scope = { observedAt: at, catalogue: createBinanceCatalogue({ source: "cached", snapshot: {
        spot: { observedAt: at, exchangeInfo },
      } }), liquid };
    }, this.canSampleShadow(signal));
    return scope;
  }

  async sampleShadow(row: BinanceCatalogueInstrument, signal: AbortSignal): Promise<ShadowMarketSample | undefined> {
    let sample: ShadowMarketSample | undefined;
    await this.run(`shadow:${row.id}`, async () => {
      const requestSignal = AbortSignal.any([this.shutdown.signal, signal]);
      const now = Date.now();
      if (now < this.detailsAllowedAt) return;
      this.detailsAllowedAt = now + 1_000;
      const series = await this.charts.get(row.symbol, "1m", now, requestSignal, "spot", false);
      if (!series || !this.canSampleShadow(signal)) return;
      const candles = series.candles.filter((bar) => bar.closeTime < series.observedAt);
      const latest = candles.at(-1);
      if (!latest || latest.closeTime !== marketCandleStart(Date.now(), "1m") - 1) return;
      const stored = this.depth.get(row.id);
      const requestedAt = Date.now();
      const depth = stored?.snapshot && requestedAt - stored.observedAt < REST_BOOK_MAX_AGE_MS
        ? stored : await this.readDepth(row, requestedAt, requestSignal);
      const availableAt = Date.now();
      if (!this.canSampleShadow(signal) || !depth.snapshot || depth.observedAt <= latest.closeTime ||
          availableAt - depth.observedAt >= REST_BOOK_MAX_AGE_MS ||
          latest.closeTime !== marketCandleStart(availableAt, "1m") - 1) return;
      const { bids, asks } = depth.snapshot;
      if (!bids[0] || !asks[0] || !spreadMetrics(bids[0].price, asks[0].price)) return;
      this.storeDepth(row.id, depth);
      sample = { candles, book: { ...depth.snapshot, observedAt: depth.observedAt }, availableAt };
    }, row.product === "spot" && this.canSampleShadow(signal));
    return sample;
  }

  async screen(page: BinanceCataloguePage, product: "all" | TerminalProduct, refresh: boolean): Promise<BinanceCataloguePage> {
    const updated = new Set<TerminalProduct>();
    if (refresh) await this.run(`ticker:${product}`, async () => {
      for (const market of products) {
        const now = Date.now();
        const shared = this.options.sharedTickers?.(market);
        if (shared?.rows.size && shared.at <= now && now - shared.at < tickerCooldown && (product === "all" || product === market)) {
          if (shared.at >= (this.attemptedTicker.get(market) ?? -Infinity)) {
            if (this.options.activityRanking && shared.at !== this.attemptedTicker.get(market)) this.activity.sample(market, shared.rows, now);
            this.attemptedTicker.set(market, shared.at);
            this.tickers.set(market, shared.rows);
          }
          continue;
        }
        if (!this.canRead() || product !== "all" && product !== market || page.observedAt[market] === null ||
            now - (this.attemptedTicker.get(market) ?? -Infinity) < tickerCooldown) continue;
        this.attemptedTicker.set(market, now);
        const next = await this.readTickers(market);
        if (next) {
          this.tickers.set(market, next);
          if (this.options.activityRanking) this.activity.sample(market, next, Date.now());
          updated.add(market);
        }
      }
    });
    const now = Date.now();
    return { ...page, rows: page.rows.map((row) => {
      const market = this.ticker(row, now, updated.has(row.product));
      const regime = this.regimeOverview.get(row.id);
      return market || regime ? { ...row, ...(market && { market }), ...(regime && { regime: regimeFrameAt(regime, now) }) } : row;
    }) };
  }

  activeMarkets(product: TerminalProduct, at: number, permitted: (id: BinanceInstrumentId) => boolean) {
    const tickers = this.tickers.get(product);
    if (!this.options.activityRanking || !tickers) return [];
    let cached = this.activityRanks.get(product);
    if (!cached || at < cached.at || at - cached.at >= 10_000) {
      cached = { at, rows: this.activity.rank(product, tickers, at, permitted, id => {
        const fee = this.catalogue.find(id, at)?.fee;
        return fee ? (Number(fee.buyTaker) + Number(fee.sellTaker)) * 10000 : null;
      }) };
      this.activityRanks.set(product, cached);
    }
    return cached.rows.filter(({ id }) => permitted(id));
  }

  observeActivity(id: BinanceInstrumentId, minute: MarketCandles | undefined, book: MarketIntelligence["book"], at: number) {
    if (this.options.activityRanking) this.activity.detail(id, minute, book, at);
  }

  async detail(id: string, interval: TerminalInterval, periods?: IndicatorPeriods, regimeOptions?: RegimeOptions,
    structureSettings?: StructureOptions, positionSignal?: AbortSignal, patternSample = false): Promise<MarketIntelligence | null> {
    const row = this.catalogue.find(id);
    if (!row) return null;
    const open = this.options.openPositions?.() ?? [];
    const openPosition = open.includes(row.id);
    const quantity = row.rules.marketMinQuantity && row.rules.minQuantity
      ? Decimal.max(row.rules.marketMinQuantity, row.rules.minQuantity).toFixed() : row.rules.minQuantity ?? row.rules.marketMinQuantity;
    const now = Date.now();
    const context = regimeOptions?.context;
    if (this.catalogue.source === "fixture") {
      const demo = this.demo(row, interval, quantity, openPosition, now, periods);
      const higher = context ? summarizeCandles(this.demoCandles(row, context, now), context, now, now, "demo", periods) : undefined;
      return this.withAnalysis(demo, now, regimeOptions, higher, structureSettings);
    }
    const previous = this.charts.peek(row.symbol, interval, row.product);
    let newDepth: Depth | undefined;
    if (positionSignal) {
      // Executable depth stays with position protection. This refresh only supplies closed-candle continuation evidence.
      if (!openPosition) return null;
      await this.run(`position:${id}:${interval}`, async () => {
        await this.charts.get(row.symbol, interval, Date.now(), positionSignal, row.product, false);
      }, this.options.publicReads === true && !positionSignal.aborted && !this.shutdown.signal.aborted && this.hasCapacity());
    } else if (row.tradingStatus === "TRADING") await this.run(`detail:${id}:${interval}`, async () => {
      // The two serial shadow symbols need distinct confirmation books inside the 15 s signal window.
      // Rate-limit each by its own last request so that the first product cannot starve the second.
      if (patternSample) {
        if (now - (this.depth.get(row.id)?.observedAt ?? -Infinity) < 4_000) return;
      } else {
        if (now < this.detailsAllowedAt) return;
        this.detailsAllowedAt = now + 1_000;
      }
      const loadDepth = async () => {
        const at = Date.now();
        const shared = this.options.sharedBook?.(row);
        const stored = this.depth.get(row.id);
        // Position monitoring keeps its own feed and recovery. Research may sample an idle book after warming its candles.
        const researchBook = this.options.continuous && !openPosition;
        const close = researchBook && interval === "15m" ? marketCandleStart(at, "1m") : 0;
        const reuseShared = researchBook ? freshSharedBook(shared, at, close) : !!shared;
        if (!reuseShared && marketDepthSelection(open, row.id).has(row.id) &&
            (patternSample || !stored || stored.observedAt < close || at - stored.observedAt >= REST_BOOK_MAX_AGE_MS)) {
          newDepth = await this.readDepth(row, at);
          this.storeDepth(row.id, newDepth);
        }
      };
      if (!this.options.continuous) await loadDepth();
      if (this.canRead()) {
        const signal = this.options.publicReadSignal?.() ?? this.shutdown.signal;
        await this.charts.get(row.symbol, interval, Date.now(), signal, row.product, false);
        if (context && context !== interval && this.canRead()) {
          await this.charts.get(row.symbol, context, Date.now(), signal, row.product, false);
        }
        if (this.canRead()) await this.refreshDerivatives(row, Date.now());
      }
      if (this.options.continuous && this.canRead()) await loadDepth();
    });
    const asOf = Date.now();
    const candles = this.charts.peek(row.symbol, interval, row.product);
    const cachedDepth = this.depth.get(row.id);
    const sharedBook = this.options.sharedBook?.(row);
    const close = interval === "15m" ? marketCandleStart(asOf, "1m") : 0;
    const restPreferred = this.options.continuous && !openPosition && cachedDepth?.snapshot &&
      (!freshSharedBook(sharedBook, asOf) || cachedDepth.observedAt >= close && !freshSharedBook(sharedBook, asOf, close));
    const shared = restPreferred ? undefined : sharedBook;
    const snapshot = shared ? shared.getSnapshot(MARKET_DEPTH_LEVELS) : cachedDepth?.snapshot ?? null;
    // The exchange lot minimum can be below the notional minimum for a screened contract.
    const sample = row.capital ? row.capital.state === "compatible" ? row.capital.quantity : null :
      row.product === "spot" && (this.options.continuous || row.symbol === this.options.guardedSpotSymbol) ? executableSample(row, snapshot, "12") :
        quantity ?? executableSample(row, snapshot);
    const book = shared ? summarizeBook(snapshot, shared.getLastUpdatedAt() || null, asOf,
      "live", sample, SHARED_BOOK_MAX_AGE_MS)
      : summarizeBook(cachedDepth?.snapshot ?? null, cachedDepth?.observedAt ?? null, asOf,
        newDepth ? "live" : cachedDepth ? "cached" : "unavailable", sample);
    const contextCandles = context && this.charts.peek(row.symbol, context, row.product);
    const higher = context ? summarizeCandles(contextCandles ? contextCandles.candles : [], context, asOf,
      contextCandles ? contextCandles.observedAt : null, contextCandles ? "cached" : "unavailable", periods) : undefined;
    const derivatives = this.derivatives.get(row.id);
    const series = summarizeCandles(candles?.candles ?? [], interval, asOf, candles?.observedAt ?? null,
      !candles ? "unavailable" : candles.candles === previous?.candles ? "cached" : "live", periods);
    const action = this.options.continuous ? priceAction(row.id, series, asOf) : null;
    const daily = this.options.continuous && this.charts.peek(row.symbol, "1d", row.product);
    const day = daily ? priceAction(row.id, summarizeCandles(daily.candles, "1d", asOf, daily.observedAt, "cached"), asOf) : null;
    const priceLevels = [
      ...(action ? [{ name: "Confirmed support", price: action.support, confirmedAt: action.confirmedAt },
        { name: "Confirmed resistance", price: action.resistance, confirmedAt: action.confirmedAt },
        ...(action.supportLine ? [{ name: "Trendline support", price: action.supportLine.projected, confirmedAt: action.confirmedAt }] : []),
        ...(action.resistanceLine ? [{ name: "Trendline resistance", price: action.resistanceLine.projected, confirmedAt: action.confirmedAt }] : [])] : []),
      ...(day?.previousDay ? [{ name: "Previous UTC day high", price: day.previousDay.high, confirmedAt: day.confirmedAt },
        { name: "Previous UTC day low", price: day.previousDay.low, confirmedAt: day.confirmedAt }] : []),
    ];
    const candleIssue = this.charts.futuresIssue(row.symbol, interval) ??
      (series.freshness === "stale" ? futuresDiagnostic(new FuturesPublicError("klines", "stale"), "klines", row.symbol, asOf) : undefined);
    return this.withAnalysis({ version: MARKET_INTELLIGENCE_VERSION, id: row.id, ticker: this.ticker(row, asOf, false), book, openPosition,
      ...(derivatives && asOf - derivatives.observedAt < derivativesMaxAge && { derivatives }),
      ...(row.product === "usdm" && { futuresDataIssues: [candleIssue, ...this.futuresIssues.values()]
        .filter((issue): issue is FuturesDataDiagnostic => issue !== undefined && issue.symbol === row.symbol) }),
      series, ...(priceLevels.length && { priceLevels }) }, asOf, regimeOptions, higher, structureSettings);
  }

  async strategyContext(id: BinanceInstrumentId, primary: TerminalInterval, signal?: AbortSignal, preferMinute = false, experimentalFrames = false):
    Promise<{ frames: PriceActionEvidence[]; minute?: MarketCandles }> {
    const row = this.catalogue.find(id);
    if (!row || !signal || !this.canRead()) return { frames: [] };
    const intervals = (["1d", "4h", "1h", "15m", "1m", "5m"] as const).filter((interval) => interval !== primary);
    const now = Date.now();
    const due = intervals.filter((interval) => {
      const stored = this.decisionFrames.get(`${id}/${interval}`);
      return !stored || (!stored.evidence || stored.through !== marketCandleStart(now, interval)) && now - stored.attemptedAt >= 30_000;
    });
    const minuteAt = this.decisionFrames.get(`${id}/1m`)?.attemptedAt ?? -Infinity;
    const other = due.find((interval) => interval !== "1m");
    const otherAt = Math.max(...intervals.filter((interval) => interval !== "1m")
      .map((interval) => this.decisionFrames.get(`${id}/${interval}`)?.attemptedAt ?? -Infinity));
    const warmMinute = primary === "15m" && (experimentalFrames || !this.options.openPositions?.().includes(id));
    const minute = warmMinute ? this.charts.peek(row.symbol, "1m", row.product) : undefined;
    // Warm the raw 1m window first for 15m research. Alternate with the other contexts on subsequent visits.
    const needsMinute = warmMinute && !(minute && inspectCandleWindow(minute.candles, "1m", now, minute.observedAt).freshness === "fresh") &&
      now - minuteAt >= 5_000;
    const needsClose = experimentalFrames && other ? other : needsMinute && (!other || minuteAt <= otherAt || preferMinute && now - minuteAt >= 60_000) ? "1m" : other ?? due[0];
    // Experimental paper needs current short bars even when the higher frame is already warm.
    // Reuse get() deduplication, the public cooldown and the same bounded cache.
    if (experimentalFrames && !signal.aborted && this.hasCapacity()) {
      if (needsClose !== "1m" && needsMinute) await this.charts.get(row.symbol, "1m", Date.now(), signal, row.product, false);
      if (needsClose !== "5m" && !signal.aborted && this.canRead()) await this.charts.get(row.symbol, "5m", Date.now(), signal, row.product, false);
    }
    if (needsClose) {
      await this.run(`context:${id}:${needsClose}`, async () => {
        const result = await this.charts.get(row.symbol, needsClose, now, signal, row.product, false);
        if (signal.aborted) return;
        const key = `${id}/${needsClose}`;
        this.decisionFrames.delete(key);
        this.decisionFrames.set(key, { through: marketCandleStart(now, needsClose), attemptedAt: now, evidence: result ?
          priceAction(id, summarizeCandles(result.candles, needsClose, Date.now(), result.observedAt, "cached"), Date.now()) : null });
        if (this.decisionFrames.size > strategyContextLimit) this.decisionFrames.delete(this.decisionFrames.keys().next().value!);
      });
    }
    const frames = intervals.flatMap((interval) => {
      const stored = this.decisionFrames.get(`${id}/${interval}`);
      return stored?.evidence && stored.through === marketCandleStart(Date.now(), interval) ? [stored.evidence] : [];
    });
    return { frames, minute: this.cachedMinute(id, Date.now()) };
  }

  cachedMinute(id: BinanceInstrumentId, at: number) {
    const row = this.catalogue.find(id);
    const minute = row && this.charts.peek(row.symbol, "1m", row.product);
    return minute && summarizeCandles(minute.candles, "1m", at, minute.observedAt, "cached");
  }

  cachedFive(id: BinanceInstrumentId, at: number) {
    const row = this.catalogue.find(id);
    const series = row && this.charts.peek(row.symbol, "5m", row.product);
    return series && summarizeCandles(series.candles, "5m", at, series.observedAt, "cached");
  }

  cachedPatternSeries(id: BinanceInstrumentId, at: number) {
    const row = this.catalogue.find(id);
    if (!row) return [];
    return (["1m", "5m", "15m", "1h", "4h", "1d"] as const).flatMap((interval) => {
      const series = this.charts.peek(row.symbol, interval, row.product);
      return series ? [summarizeCandles(series.candles, interval, at, series.observedAt, "cached")] : [];
    });
  }

  async samplePatternShadow(id: BinanceInstrumentId, signal: AbortSignal) {
    if (!this.canRead() || signal.aborted) return null;
    const context = await this.strategyContext(id, "15m", signal, true);
    const detail = await this.detail(id, "15m", undefined, undefined, undefined, undefined, true);
    const at = Date.now();
    const depth = this.depth.get(id);
    if (signal.aborted || !detail || !depth?.snapshot || depth.observedAt > at || at - depth.observedAt >= REST_BOOK_MAX_AGE_MS) return null;
    const { bids, asks, updateId } = depth.snapshot;
    return { at, detail, contexts: context.frames, series: this.cachedPatternSeries(id, at),
      depth: { bids: bids.slice(0, 5), asks: asks.slice(0, 5), updateId, observedAt: depth.observedAt } };
  }

  private withAnalysis(result: MarketIntelligence, now: number, options?: RegimeOptions, higher?: MarketCandles,
    structureSettings?: StructureOptions): MarketIntelligence {
    const regime = classifyMarketRegime(result.id, result.series.interval, result.series.indicators, now, options?.thresholds,
      higher ? { interval: higher.interval, indicators: higher.indicators } : undefined);
    this.regimeOverview.delete(result.id);
    this.regimeOverview.set(result.id, regime.primary);
    if (this.regimeOverview.size > regimeOverviewLimit) this.regimeOverview.delete(this.regimeOverview.keys().next().value!);
    const structure = summarizeMarketStructure(result.id, result.series, now, structureSettings);
    if (higher) structure.context = summarizeMarketStructure(result.id, higher, now, structureSettings);
    return { ...result, regime, structure };
  }

  private ticker(row: BinanceCatalogueInstrument, now: number, updated: boolean): MarketTicker | null {
    if (this.catalogue.source === "fixture") return demoTicker(row, now);
    const value = this.tickers.get(row.product)?.get(row.symbol);
    return value ? { ...value, source: updated ? "live" : "cached",
      freshness: now - value.observedAt! >= tickerMaxAge ? "stale" : "fresh" } : null;
  }

  private storeDepth(id: BinanceInstrumentId, depth: Depth) {
    this.depth.delete(id);
    this.depth.set(id, depth);
    if (this.depth.size > depthCacheLimit) this.depth.delete(this.depth.keys().next().value!);
  }

  private async json(url: string, signal = this.shutdown.signal): Promise<unknown> {
    if (this.options.publicReadSignal) {
      const session = this.options.publicReadSignal();
      if (!session || session.aborted) return null;
      signal = AbortSignal.any([signal, session]);
    }
    try {
      const product = new URL(url).pathname.startsWith("/fapi/") ? "usdm" : "spot";
      if (binancePublicCooldown(this.request, product)) return undefined;
      const response = await this.request(url, { redirect: "error",
        signal: AbortSignal.any([this.shutdown.signal, signal, AbortSignal.timeout(3_500)]) });
      if (!response.ok) {
        observeBinancePublicLimit(this.request, product, response);
        await response.body?.cancel();
        return undefined;
      }
      if (!response.body) return undefined;
      const stream = response.body.getReader();
      const decoder = new TextDecoder();
      let bytes = 0;
      let payload = "";
      try {
        while (true) {
          const { value, done } = await stream.read();
          if (done) return JSON.parse(payload + decoder.decode()) as unknown;
          bytes += value.byteLength;
          if (bytes > maximumResponseBytes) {
            await stream.cancel();
            return undefined;
          }
          payload += decoder.decode(value, { stream: true });
        }
      } finally { stream.releaseLock(); }
    } catch { return undefined; }
  }

  private async readTickers(product: TerminalProduct) {
    const raw = await this.json(`${host(product)}/ticker/24hr`);
    if (!Array.isArray(raw) || raw.length > maxTickerRows) return undefined;
    const result = new Map<string, MarketTicker>();
    const receivedAt = Date.now();
    for (const item of raw) {
      const row = data(item);
      if (!row || typeof row.symbol !== "string" || !this.catalogue.find(`binance:${product}:${row.symbol}`) ||
          !positive(row.lastPrice) || typeof row.priceChangePercent !== "string" || !signedDecimal.test(row.priceChangePercent) ||
          typeof row.quoteVolume !== "string" || !decimal.test(row.quoteVolume) || typeof row.closeTime !== "number" ||
          !Number.isSafeInteger(row.closeTime) || row.closeTime <= 0 || row.closeTime > receivedAt + 5_000) continue;
      const spread = positive(row.bidPrice) && positive(row.askPrice) ? spreadMetrics(row.bidPrice, row.askPrice) : null;
      result.set(row.symbol, { source: "live", freshness: "fresh", observedAt: Math.min(row.closeTime, receivedAt), price: row.lastPrice,
        change24hPercent: row.priceChangePercent, volume24hQuote: row.quoteVolume, spreadBps: spread?.spreadBps ?? null });
    }
    return result.size ? result : undefined;
  }

  private async readDepth(row: BinanceCatalogueInstrument, now: number, signal?: AbortSignal): Promise<Depth> {
    const params = new URLSearchParams({ symbol: row.symbol, limit: String(MARKET_DEPTH_LEVELS) });
    const raw = data(row.product === "usdm" ? await this.readMarketFutures("depth", row.symbol) :
      await this.json(`${host(row.product)}/depth?${params}`, signal));
    const levels = (side: unknown) => Array.isArray(side) && side.length <= MARKET_DEPTH_LEVELS ? side.flatMap((level: unknown) =>
      Array.isArray(level) && positive(level[0]) && positive(level[1]) ? [{ price: level[0], quantity: level[1] }] : []) : undefined;
    const bids = levels(raw?.bids);
    const asks = levels(raw?.asks);
    const updateId = raw?.lastUpdateId;
    if (!bids?.length || !asks?.length || bids.length !== (raw?.bids as unknown[]).length ||
        asks.length !== (raw?.asks as unknown[]).length || typeof updateId !== "number" || !Number.isSafeInteger(updateId) || updateId < 0) {
      return { observedAt: now, snapshot: null };
    }
    const observedAt = row.product === "usdm" ? raw?.T : now;
    const checkedAt = Date.now();
    if (typeof observedAt !== "number" || !Number.isSafeInteger(observedAt) || observedAt <= 0) {
      this.recordFuturesIssue("depth", row.symbol, "invalid");
      return { observedAt: now, snapshot: null };
    }
    if (row.product === "usdm" && (observedAt > checkedAt || checkedAt - observedAt >= REST_BOOK_MAX_AGE_MS)) {
      this.recordFuturesIssue("depth", row.symbol, "stale");
      return { observedAt: now, snapshot: null };
    }
    const book = new OrderBook();
    book.loadSnapshot({ updateId, bids, asks }, observedAt);
    return { observedAt, snapshot: book.getSnapshot(MARKET_DEPTH_LEVELS) };
  }

  private async refreshDerivatives(row: BinanceCatalogueInstrument, at: number) {
    if (row.product !== "usdm" || row.quoteAsset !== "USDT" || at < this.derivativesAllowedAt ||
        at - (this.derivatives.get(row.id)?.observedAt ?? -Infinity) < derivativesMaxAge) return;
    this.derivativesAllowedAt = at + 10_000;
    const shared = this.options.sharedFunding?.(row.symbol);
    const mark = shared && shared.observedAt <= at && at - shared.observedAt < derivativesMaxAge
      ? { symbol: row.symbol, markPrice: shared.markPrice, lastFundingRate: shared.fundingRate,
        indexPrice: shared.indexPrice, nextFundingTime: shared.nextFundingAt, time: shared.observedAt }
      : data(await this.readMarketFutures("premiumIndex", row.symbol));
    if (!mark || mark.symbol !== row.symbol || !positive(mark.markPrice) || typeof mark.lastFundingRate !== "string" ||
        !signedDecimal.test(mark.lastFundingRate) || new Decimal(mark.lastFundingRate).abs().gte(1) ||
        typeof mark.time !== "number" || !Number.isSafeInteger(mark.time) || mark.time <= 0 ||
        typeof mark.nextFundingTime !== "number" || !Number.isSafeInteger(mark.nextFundingTime) ||
        mark.nextFundingTime <= at || this.shutdown.signal.aborted) {
      if (mark && !this.shutdown.signal.aborted) this.recordFuturesIssue("premiumIndex", row.symbol, "invalid");
      return;
    }
    const interest = data(await this.readMarketFutures("openInterest", row.symbol));
    const now = Date.now();
    if (!interest || interest.symbol !== row.symbol || !positive(interest.openInterest) || typeof interest.time !== "number" ||
        !Number.isSafeInteger(interest.time) || interest.time <= 0) {
      if (interest && !this.shutdown.signal.aborted) this.recordFuturesIssue("openInterest", row.symbol, "invalid");
      return;
    }
    const observedAt = Math.min(mark.time, interest.time);
    if (mark.time > now || now - mark.time >= derivativesMaxAge || mark.nextFundingTime <= now) {
      this.recordFuturesIssue("premiumIndex", row.symbol, "stale"); return;
    }
    if (interest.time > now || now - interest.time >= derivativesMaxAge) {
      this.recordFuturesIssue("openInterest", row.symbol, "stale"); return;
    }
    if (!this.derivatives.has(row.id) && this.derivatives.size >= depthCacheLimit) this.derivatives.delete(this.derivatives.keys().next().value!);
    const index = positive(mark.indexPrice) ? mark.indexPrice : undefined;
    this.derivatives.set(row.id, { markPrice: mark.markPrice, fundingRate: mark.lastFundingRate,
      ...(index !== undefined && { indexPrice: index, basisBps: new Decimal(mark.markPrice).minus(index).div(index).mul(10_000).toFixed(6) }),
      nextFundingAt: mark.nextFundingTime, openInterest: interest.openInterest, observedAt });
  }

  private recordFuturesIssue(endpoint: "depth" | "premiumIndex" | "openInterest", symbol: string, failure: FuturesDataDiagnostic["failure"],
    error = new FuturesPublicError(endpoint, failure)) {
    const key = `${endpoint}:${symbol}`;
    this.futuresIssues.delete(key);
    this.futuresIssues.set(key, futuresDiagnostic(error, endpoint, symbol));
    if (this.futuresIssues.size > 3 * depthCacheLimit) this.futuresIssues.delete(this.futuresIssues.keys().next().value!);
  }

  private async readMarketFutures(endpoint: "depth" | "premiumIndex" | "openInterest", symbol: string) {
    const session = this.options.publicReadSignal?.();
    if (this.options.publicReadSignal && !session) return undefined;
    const signal = session ? AbortSignal.any([session, this.shutdown.signal]) : this.shutdown.signal;
    try {
      const response = await readFuturesPublic(this.request, endpoint, endpoint === "depth" ? { symbol, limit: String(MARKET_DEPTH_LEVELS) } : { symbol }, signal);
      this.futuresIssues.delete(`${endpoint}:${symbol}`);
      if (!data(response)) this.recordFuturesIssue(endpoint, symbol, "invalid");
      return response;
    } catch (error) {
      if (!signal.aborted && error instanceof FuturesPublicError) this.recordFuturesIssue(endpoint, symbol, error.failure, error);
      return undefined;
    }
  }

  private demoCandles(row: BinanceCatalogueInstrument, interval: TerminalInterval, now: number) {
    const base = demoPrice(row);
    // Anchor DEMO prices to UTC slots so rolling the viewport preserves already displayed candles.
    const length = 67;
    const current = marketCandleIndex(now, interval);
    const epoch = marketCandleIndex(demoEpoch, interval);
    return Array.from({ length }, (_, index) => {
      const time = marketCandleStart(now, interval, index - length + 1);
      const offset = current - epoch + index - length;
      const phase = (offset % demoMoves.length + demoMoves.length) % demoMoves.length;
      const close = base.mul(new Decimal(1).plus(new Decimal(demoMoves[phase]!).mul("0.004")));
      const open = close.mul(phase % 2 ? "0.9996" : "1.0004");
      const high = Decimal.max(open, close).mul(phase === 7 ? "1.0011" : "1.0003");
      const low = phase === 12 ? base.mul("0.9905") : Decimal.min(open, close).mul("0.9997");
      return { time, closeTime: marketCandleStart(time, interval, 1) - 1, open: open.toFixed(), close: close.toFixed(),
        high: high.toFixed(), low: low.toFixed(), volume: String(125 + phase * 3) };
    });
  }

  private demo(row: BinanceCatalogueInstrument, interval: TerminalInterval, quantity: string | null, openPosition: boolean,
    now: number, periods?: IndicatorPeriods): MarketIntelligence {
    const base = demoPrice(row);
    const book = summarizeBook({ updateId: 1, bids: [{ price: base.mul("0.999").toFixed(), quantity: "30" }],
      asks: [{ price: base.mul("1.001").toFixed(), quantity: "22" }] }, now, now, "demo", quantity);
    return { version: MARKET_INTELLIGENCE_VERSION, id: row.id, ticker: demoTicker(row, now), book, openPosition,
      series: summarizeCandles(this.demoCandles(row, interval, now), interval, now, now, "demo", periods) };
  }
}
