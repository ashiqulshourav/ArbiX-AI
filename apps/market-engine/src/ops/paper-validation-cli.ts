import assert from "node:assert/strict";
import { closeSync, mkdirSync, openSync, writeFileSync, writeSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { Decimal } from "decimal.js";
import { openWebSocket } from "../adapters/websocket-shutdown.js";
import type { ArbitrageOpportunity, ScannerDiagnostics } from "../arbitrage/arbitrage-scanner.js";
import type { MarketExchangeId } from "../market/market-discovery.js";
import { MARKET_METADATA_REFRESH_MS } from "../market/market-rule-metadata.js";
import { orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import { validateMaximumSafetyCapitalLimit } from "../portfolio/capital-allocation-manager.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { createPaperValidation, PAPER_VALIDATION_MIN_NET } from "./paper-validation.js";

const venues = ["binance", "bybit"] as const;
const symbol = "BTC/USDT";
const sampleMs = 250;
const maxAgeMs = 2_000;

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

async function main() {
  const { values } = parseArgs({ options: { "out-dir": { type: "string" }, seconds: { type: "string", default: "30" } } });
  const seconds = Number(values.seconds);
  assert(values["out-dir"], "Supply --out-dir with a new scratch directory.");
  assert(Number.isInteger(seconds) && seconds >= 10 && seconds <= 45, "Use a 10–45 second capture.");
  const output = resolve(values["out-dir"]);
  mkdirSync(output);
  const file = join(output, "report.json");
  const abort = new AbortController();
  const cancel = () => abort.abort(new Error("Operator cancelled paper capture."));
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    const report = await run(output, seconds, abort.signal);
    writeFileSync(file, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
    process.stdout.write(`${file}\n`);
    if (!report.cleanShutdown) process.exitCode = 1;
  } catch (error) {
    writeFileSync(file, JSON.stringify({ mode: "paper-only", status: "incomplete", executionReady: false,
      error: error instanceof Error ? error.message : String(error) }, null, 2) + "\n", { flag: "wx" });
    throw error;
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
  }
}

async function run(output: string, seconds: number, signal: AbortSignal) {
  const maximum = validateMaximumSafetyCapitalLimit(process.env.MAX_SAFETY_CAPITAL_LIMIT ?? "48");
  const capital = Decimal.min(maximum, 48);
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
  assert(new Decimal(quantity).gt(0), "Paper budget cannot size a BTC leg.");
  const inventory = { binance: { BTC: base, USDT: quote }, bybit: { BTC: base, USDT: quote } };
  const databasePath = join(output, "paper.sqlite");
  const database = new EngineDatabase({ path: databasePath });
  const repository = new ExecutionPersistenceRepository(database);
  let runtime: MarketEngineRuntime | undefined;
  let capture: Awaited<ReturnType<typeof measure>>;
  try {
    runtime = new MarketEngineRuntime({
      symbols: ["BTC"], coreMarketVenues: venues, quantities: { [symbol]: quantity }, initialBalances: inventory,
      capital: { maximumSafetyCapitalLimit: maximum.toString(), globalMaxCapitalAllocation: capital.toString(),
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
    const validation = createPaperValidation(runtime, market, venues, sampleMs);
    capture = await measure(runtime, validation, join(output, "capture.jsonl"), seconds, signal, {
      version: 1, source: "Binance and Bybit public spot WebSockets", rulesAt, quantity, capital: capital.toString(),
      baseMark: mark.toFixed(), usdPerUsdt: "1", inventory, minNet: PAPER_VALIDATION_MIN_NET, extraCostBps: 0,
      markets: venues.map((venue) => market.exchanges[venue]),
    });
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
    const settlement = validation.report(reader.initializeSession());
    const cleanShutdown = !capture.interrupted && runtime.getStatus().masterState === "STOPPED" &&
      reader.loadPaperControlState()?.kind === "stopped" && settlement.activeHolds === 0 && orderBookManager.getCount() === 0;
    return {
      mode: "paper-only", executionReady: false, cleanShutdown, ...window, sampleMs, assumedDelayMs: sampleMs,
      quantityBtc: quantity, referenceMarkUsdt: mark.toFixed(), initialInventory: inventory,
      initialMarkedInventoryUsdt: new Decimal(base).mul(mark).plus(quote).mul(2).toFixed(),
      endingInventory: runtime.getPortfolio().exchanges, capital: runtime.capitalManager.getConfiguration(),
      ...settlement, controlState: reader.loadPaperControlState(),
    };
  } finally {
    reopened.close();
  }
}

async function measure(
  runtime: MarketEngineRuntime,
  validation: ReturnType<typeof createPaperValidation>,
  path: string,
  seconds: number,
  signal: AbortSignal,
  header: object,
) {
  const fd = openSync(path, "wx");
  const start = Date.now();
  const end = start + seconds * 1_000;
  const deadline = performance.now() + seconds * 1_000;
  let previous = start;
  let expiry = start;
  let freshMs = 0;
  let frames = 0;
  let scans = 0;
  let interrupted = false;
  let pendingScan = true;
  let opportunities: readonly ArbitrageOpportunity<MarketExchangeId>[] = [];
  const scannerDiagnostics: Partial<ScannerDiagnostics> = {};
  const revisions = new Map<MarketExchangeId, string>();
  const emit = (value: object) => writeSync(fd, JSON.stringify(value) + "\n");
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
      if (expiry <= at) opportunities = [];
      else if (pendingScan) {
        scans++;
        const scan = runtime.scan(validation.onQuote);
        opportunities = scan.opportunities;
        for (const key of Object.keys(scan.diagnostics) as (keyof ScannerDiagnostics)[]) {
          if (scan.diagnostics[key]) scannerDiagnostics[key] = (scannerDiagnostics[key] ?? 0) + scan.diagnostics[key];
        }
        pendingScan = false;
      }
      if (!validation.observe(at, opportunities)) {
        interrupted = true;
        break;
      }
      await sleep(Math.min(sampleMs, Math.max(1, end - Date.now())), undefined, { signal });
    }
    const finishedAt = Math.min(Date.now(), end);
    freshMs += Math.max(0, Math.min(finishedAt, expiry) - previous);
    return { start, end, finishedAt, scheduledMs: end - start, freshMs, frames, scans, scannerDiagnostics, interrupted, validation };
  } finally {
    closeSync(fd);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
