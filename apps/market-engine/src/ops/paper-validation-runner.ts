import assert from "node:assert/strict";
import { closeSync, openSync, writeSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Decimal } from "decimal.js";
import { openWebSocket } from "../adapters/websocket-shutdown.js";
import type { ArbitrageOpportunity, ScannedQuote, ScannerDiagnostics } from "../arbitrage/arbitrage-scanner.js";
import { normalizeInitialWalletBalances } from "../config/paper-wallet-baseline-config.js";
import type { MarketExchangeId } from "../market/market-discovery.js";
import { MARKET_METADATA_REFRESH_MS } from "../market/market-rule-metadata.js";
import { orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import { validateMaximumSafetyCapitalLimit } from "../portfolio/capital-allocation-manager.js";
import type { InitialWalletBalances } from "../portfolio/virtual-wallet.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { createPaperValidation, PAPER_VALIDATION_MIN_NET } from "./paper-validation.js";
import { researchMetrics } from "./paper-research-metrics.js";
import { RESEARCH_VENUES, researchSizes, type ResearchSize } from "./paper-research-sizes.js";

const venues = RESEARCH_VENUES;
const symbol = "BTC/USDT";
const sampleMs = 250;
const maxAgeMs = 2_000;

export interface ResearchWindow {
  databasePath: string;
  capital: string;
  opensAt: number;
  closesAt: number;
  previousLedger?: { cycles: number; movements: number; inventory: InitialWalletBalances };
}

function connectedBooks() {
  return venues.map((venue) => {
    const book = orderBookManager.get(venue, symbol);
    return book?.isValid() && orderBookManager.getConnectionState(venue, symbol) === "connected" ? book : null;
  });
}

function freshUntil(books: ReturnType<typeof connectedBooks>, at: number) {
  return Math.min(...books.map((book) => {
    const observedAt = book?.getLastUpdatedAt() ?? 0;
    return observedAt > 0 && observedAt <= at ? observedAt + maxAgeMs : at;
  }));
}

export async function runPaperWindow(output: string, seconds: number, signal: AbortSignal, study?: ResearchWindow) {
  const cpuStart = process.cpuUsage();
  const maximum = validateMaximumSafetyCapitalLimit(process.env.MAX_SAFETY_CAPITAL_LIMIT ?? "48");
  const capital = study ? validateMaximumSafetyCapitalLimit(study.capital) : Decimal.min(maximum, 48);
  if (capital.gt(maximum)) throw new Error("The study budget exceeds the current startup ceiling.");
  const perVenue = capital.div(2).toString();
  const quote = capital.div(4).toString();
  const reference = await fetch("https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT",
    { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) });
  if (!reference.ok) throw new Error(`Public Binance BTC mark returned HTTP ${reference.status}.`);
  const ticker = await reference.json() as { symbol?: string; price?: string };
  assert(ticker.symbol === "BTCUSDT" && typeof ticker.price === "string", "Invalid public BTC mark.");
  const mark = new Decimal(ticker.price);
  assert(mark.isFinite() && mark.gt(0), "Invalid public BTC price.");
  const base = new Decimal(quote).div(mark).toDecimalPlaces(8, Decimal.ROUND_DOWN).toFixed();
  // Leave quote headroom and use a conservative decimal grid. Venue rules decide eligibility.
  const quantity = new Decimal(base).mul("0.85").toDecimalPlaces(5, Decimal.ROUND_DOWN).toFixed();
  if (!study) assert(new Decimal(quantity).gt(0), "Paper budget cannot size a BTC leg.");
  const inventory: InitialWalletBalances = study
    ? { binance: { USDT: perVenue }, bybit: { BTC: new Decimal(perVenue).div(mark).toDecimalPlaces(8, Decimal.ROUND_DOWN).toFixed() } }
    : { binance: { BTC: base, USDT: quote }, bybit: { BTC: base, USDT: quote } };
  const databasePath = study?.databasePath ?? join(output, "paper.sqlite");
  const database = new EngineDatabase({ path: databasePath });
  const repository = new ExecutionPersistenceRepository(database);
  let runtime: MarketEngineRuntime | undefined;
  let capture: Awaited<ReturnType<typeof measure>>;
  let prior: ReturnType<typeof repository.initializeSession>;
  let initialInventory: ReturnType<MarketEngineRuntime["getPortfolio"]>["exchanges"];
  try {
    prior = repository.initializeSession();
    if (study?.previousLedger && (!repository.loadCapitalConfiguration() ||
        prior.executions.length !== study.previousLedger.cycles || prior.walletTransactions.length !== study.previousLedger.movements)) {
      throw new Error("The study ledger does not match the last completed window.");
    }
    runtime = new MarketEngineRuntime({
      symbols: ["BTC"], coreMarketVenues: venues, quantities: { [symbol]: quantity },
      initialBalances: study && repository.loadCapitalConfiguration() ? undefined : inventory,
      capital: { maximumSafetyCapitalLimit: (study ? capital : maximum).toString(), globalMaxCapitalAllocation: capital.toString(),
        exchangeAllocations: { binance: perVenue, bybit: perVenue } },
      risk: { minNetProfit: PAPER_VALIDATION_MIN_NET },
      executionPersistence: repository,
      connectPublicFeed: (url, options) => {
        const endpoint = new URL(url);
        if (endpoint.hostname === "stream.binance.com") {
          endpoint.hostname = "data-stream.binance.vision";
          endpoint.port = "";
        }
        return openWebSocket(endpoint.href, options);
      },
    });
    signal.throwIfAborted();
    initialInventory = runtime.getPortfolio().exchanges;
    if (study?.previousLedger && JSON.stringify(normalizeInitialWalletBalances(initialInventory)) !==
        JSON.stringify(normalizeInitialWalletBalances(study.previousLedger.inventory))) {
      throw new Error("The study wallet does not match the last completed window.");
    }
    await runtime.start();
    const market = runtime.getMarkets().find((item) => item.symbol === symbol);
    if (!market?.exchanges.binance || !market.exchanges.bybit) throw new Error("Both public BTC/USDT catalogues are required.");
    const discovery = runtime.getStatus().markets.metadata.venues;
    const rulesAt = Math.min(...venues.map((venue) => Date.parse(discovery[venue]?.lastSuccessfulAt ?? "")));
    assert(Number.isFinite(rulesAt), "Both venue rule timestamps are required.");
    const deadline = performance.now() + 20_000;
    let at = Date.now();
    while (freshUntil(connectedBooks(), at) <= at && performance.now() < deadline) {
      await sleep(sampleMs, undefined, { signal });
      at = Date.now();
    }
    if (freshUntil(connectedBooks(), at) <= at) throw new Error("Both public books must synchronize within 20 seconds.");
    if (at + seconds * 1_000 >= rulesAt + MARKET_METADATA_REFRESH_MS) {
      throw new Error("Use a shorter window to keep this capture inside its initial rule snapshot.");
    }
    const sizes = study ? researchSizes(venues.map((venue) => market.exchanges[venue]), mark) : undefined;
    capture = await measure(runtime, market, join(output, "capture.jsonl"), seconds, signal, {
      version: study ? 2 : 1, source: "Binance and Bybit public spot WebSockets", rulesAt, quantity: study ? undefined : quantity,
      sizes, capital: capital.toString(), baseMark: mark.toFixed(), usdPerUsdt: "1", inventory: initialInventory,
      minNet: PAPER_VALIDATION_MIN_NET, extraCostBps: 0, markets: venues.map((venue) => market.exchanges[venue]),
    }, study, sizes);
  } finally {
    try {
      await runtime?.stop();
    } finally {
      database.close();
    }
  }

  const reopened = new EngineDatabase({ path: databasePath });
  try {
    const reader = new ExecutionPersistenceRepository(reopened);
    const { validation, ...window } = capture;
    const state = reader.initializeSession();
    const settlement = validation.report(state, prior);
    const cleanShutdown = !capture.interrupted && runtime.getStatus().masterState === "STOPPED" &&
      reader.loadPaperControlState()?.kind === "stopped" && settlement.activeHolds === 0 && orderBookManager.getCount() === 0;
    return {
      mode: "paper-only", executionReady: false, cleanShutdown, ...window, sampleMs, assumedDelayMs: sampleMs,
      quantityBtc: study ? undefined : quantity, referenceMarkUsdt: mark.toFixed(), initialInventory,
      initialMarkedInventoryUsdt: Object.values(initialInventory).reduce((total, assets) =>
        total.plus(assets.USDT ?? "0").plus(mark.mul(assets.BTC ?? "0")), new Decimal(0)).toFixed(),
      endingInventory: runtime.getPortfolio().exchanges, capital: runtime.capitalManager.getConfiguration(),
      ledgerTotals: { cycles: state.executions.length, movements: state.walletTransactions.length },
      cpuMicros: process.cpuUsage(cpuStart),
      ...settlement, controlState: reader.loadPaperControlState(),
    };
  } finally {
    reopened.close();
  }
}

async function measure(
  runtime: MarketEngineRuntime,
  market: NonNullable<ReturnType<MarketEngineRuntime["getMarkets"]>[number]>,
  path: string,
  seconds: number,
  signal: AbortSignal,
  header: object,
  study?: ResearchWindow,
  sizes?: ReturnType<typeof researchSizes>,
) {
  const start = Date.now();
  const end = start + seconds * 1_000;
  if (study && (start < study.opensAt || end > study.closesAt)) {
    throw new Error("Capture cannot fit inside the preselected UTC window after startup.");
  }
  const fd = openSync(path, "wx");
  const deadline = performance.now() + seconds * 1_000;
  let previous = start;
  let expiry = start;
  let freshMs = 0;
  let frames = 0;
  let scans = 0;
  let interrupted = false;
  let pendingScan = true;
  let previousFresh: boolean | undefined;
  let maxSampledRssBytes = process.memoryUsage.rss();
  let opportunities: readonly ArbitrageOpportunity<MarketExchangeId>[] = [];
  const scannerDiagnostics: Partial<ScannerDiagnostics> = {};
  const revisions = new Map<MarketExchangeId, string>();
  const emit = (value: object) => writeSync(fd, JSON.stringify(value) + "\n");
  const research = sizes ? researchMetrics(sizes) : undefined;
  const validation = createPaperValidation(runtime, market, venues, sampleMs, research ? (event) => {
    research.decision(event);
    emit({ kind: "decision", ...event });
  } : undefined);
  const legalSizes = sizes?.filter((size): size is Extract<ResearchSize, { quantity: string }> => "quantity" in size) ?? [];
  const quantities = [...new Set(legalSizes.map(({ quantity }) => quantity))];
  try {
    emit({ ...header, start, end });
    for (let at = start; at < end && performance.now() < deadline; at = Date.now()) {
      signal.throwIfAborted();
      if (at < previous) throw new Error("System clock moved backwards during capture.");
      freshMs += Math.max(0, Math.min(at, expiry) - previous);
      previous = at;
      const books = connectedBooks();
      const changed = Object.fromEntries(venues.flatMap((venue, index) => {
        const book = books[index];
        const observedAt = book?.getLastUpdatedAt();
        const revision = book ? `${book.getUpdateId()}:${observedAt}` : "missing";
        if (revisions.get(venue) === revision) return [];
        revisions.set(venue, revision);
        const depth = book?.getSnapshot(10);
        return [[venue, depth ? { observedAt, bids: depth.bids, asks: depth.asks } : null]];
      }));
      if (Object.keys(changed).length) {
        emit({ at, books: changed });
        frames++;
        pendingScan = true;
      }
      expiry = freshUntil(books, at);
      const fresh = expiry > at;
      if (research && fresh !== previousFresh) emit({ kind: "coverage", at, fresh });
      previousFresh = fresh;
      if (!fresh) {
        opportunities = [];
        research?.gap();
      } else if (pendingScan) {
        scans++;
        if (scans % 4 === 1) maxSampledRssBytes = Math.max(maxSampledRssBytes, process.memoryUsage.rss());
        if (research) {
          const variants = quantities.map((quantity) => ({ quantity, quotes: [] as ScannedQuote[] }));
          const results = runtime.scanSizes(symbol, variants.map(({ quantity, quotes }) => ({ quantity, onQuote: (quote) => {
            quotes.push(quote);
            validation.onQuote(quote);
          } })));
          opportunities = results.flatMap(({ opportunities: candidates }) => candidates);
          emit({ kind: "scan", at, sizes: legalSizes.map(({ targetUsdt, quantity }) => {
            const index = quantities.indexOf(quantity);
            return research.scan(targetUsdt, results[index]!, variants[index]!.quotes, validation.fundingBlock);
          }) });
        } else {
          const scan = runtime.scan(validation.onQuote);
          opportunities = scan.opportunities;
          for (const key of Object.keys(scan.diagnostics) as (keyof ScannerDiagnostics)[]) {
            if (scan.diagnostics[key]) scannerDiagnostics[key] = (scannerDiagnostics[key] ?? 0) + scan.diagnostics[key];
          }
        }
        pendingScan = false;
      }
      if (Date.now() >= end || performance.now() >= deadline) break;
      if (!validation.observe(at, opportunities)) {
        interrupted = true;
        break;
      }
      await sleep(Math.min(sampleMs, Math.max(1, end - Date.now())), undefined, { signal });
    }
    const finishedAt = Math.min(Date.now(), end);
    freshMs += Math.max(0, Math.min(finishedAt, expiry) - previous);
    return { start, end, finishedAt, scheduledMs: end - start, freshMs, frames, scans, maxSampledRssBytes,
      scannerDiagnostics, interrupted, validation, hourly: research?.report(start) };
  } finally {
    closeSync(fd);
  }
}
