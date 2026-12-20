import { Decimal } from "decimal.js";
import { normalizeInitialWalletBalances } from "../config/paper-wallet-baseline-config.js";
import { getTakerFeeInfo } from "../config/trading-fees.js";
import { CORE_MARKET_VENUES, type ExchangeId, type SpotMarket } from "../market/market-discovery.js";
import { mapMarkets } from "../market/market-mapper.js";
import { canReplaceMarketRules, MARKET_METADATA_MAX_AGE_MS } from "../market/market-rule-metadata.js";
import { MultiCoinOrderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { OrderBook, type PriceLevel } from "../orderbook/order-book.js";
import { paperReservationAmount, validateMaximumSafetyCapitalLimit } from "../portfolio/capital-allocation-manager.js";
import type { InitialWalletBalances } from "../portfolio/virtual-wallet.js";
import { scanArbitrage, type ArbitrageOpportunity, type ScannerDiagnostics } from "./arbitrage-scanner.js";

export const REPLAY_MAX_FRAMES = 10_000;
export const REPLAY_MAX_LINE_BYTES = 16 * 1024;
const BOOK_MAX_AGE_MS = 2_000;
const HOUR_MS = 3_600_000;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a JSON object.");
  return value as Record<string, unknown>;
}

function integer(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function positive(value: unknown, name: string): Decimal {
  if (typeof value !== "string" || value.length > 32 || !/^\d+(?:\.\d+)?$/.test(value)) {
    throw new Error(`${name} must be a positive decimal string.`);
  }
  const amount = new Decimal(value);
  if (!amount.gt(0)) throw new Error(`${name} must be positive.`);
  return amount;
}

function readHeader(header: Record<string, unknown>) {
  if (header.version !== 1) throw new Error("Expected replay format version 1.");
  if (typeof header.source !== "string" || !header.source.trim()) throw new Error("A capture source is required.");
  const start = integer(header.start, "start", 1, 8_640_000_000_000_000 - 24 * HOUR_MS);
  const end = integer(header.end, "end", start + 1, start + 24 * HOUR_MS);
  const rulesAt = integer(header.rulesAt, "rulesAt", 1, start);
  if (!Array.isArray(header.markets) || header.markets.length !== 2) throw new Error("Exactly two venue markets are required.");
  const markets = header.markets.map((value: unknown) => {
    const item = record(value) as unknown as SpotMarket;
    if (!CORE_MARKET_VENUES.some((venue) => venue === item.exchange) ||
        typeof item.baseAsset !== "string" || !/^[A-Z0-9]{1,32}$/.test(item.baseAsset) || item.baseAsset === "USDT" ||
        typeof item.exchangeSymbol !== "string" || !item.exchangeSymbol.trim() || item.quoteAsset !== "USDT" ||
        item.symbol !== `${item.baseAsset}/USDT` || !canReplaceMarketRules(item, item)) {
      throw new Error("Expected a normalized core venue market with valid USDT spot rules.");
    }
    return item;
  });
  const venues = markets.map(({ exchange }) => exchange as ExchangeId);
  const mapping = mapMarkets(markets);
  if (mapping.totalMarkets !== 1 || venues[0] === venues[1]) throw new Error("Use the same market on two distinct venues.");
  const market = mapping.markets[0]!;
  const quantity = positive(header.quantity, "quantity").toString();
  const capital = validateMaximumSafetyCapitalLimit(positive(header.capital, "capital").toString());
  const baseMark = positive(header.baseMark, "baseMark");
  const usdPerUsdt = positive(header.usdPerUsdt, "usdPerUsdt");
  const balances: InitialWalletBalances = {};
  let markedInventory = new Decimal(0);
  for (const { exchange, asset, balance } of normalizeInitialWalletBalances(record(header.inventory) as InitialWalletBalances)) {
    if (!venues.includes(exchange) || (asset !== "USDT" && asset !== market.baseAsset)) {
      throw new Error("Use only the selected venues and the two market assets in the starting inventory.");
    }
    (balances[exchange] ??= {})[asset] = balance;
    markedInventory = markedInventory.plus(asset === "USDT" ? balance : baseMark.mul(balance));
  }
  const markedInventoryUsd = markedInventory.mul(usdPerUsdt);
  if (capital.mul(usdPerUsdt).gt(50) || markedInventory.gt(capital)) {
    throw new Error("Starting inventory and capital must fit the replay budget and the USD 50 ceiling.");
  }
  const extraCostBps = integer(header.extraCostBps ?? 5, "extraCostBps", 0, 1_000);
  const minNet = positive(header.minNet ?? "0.01", "minNet");
  return { start, end, rulesAt, source: header.source, venues, market, quantity, capital,
    baseMark, usdPerUsdt, balances, markedInventoryUsd, extraCostBps, minNet };
}

function levels(value: unknown): PriceLevel[] {
  if (!Array.isArray(value) || value.length > 10) throw new Error("Use at most ten book levels per side.");
  const seen = new Set<string>();
  return value.map((entry: unknown) => {
    const level = record(entry);
    const price = positive(level.price, "price").toString();
    if (seen.has(price)) throw new Error("Duplicate book price.");
    seen.add(price);
    return { price, quantity: positive(level.quantity, "size").toString() };
  });
}

type BestEstimate = { at: number; net: string; conservativeNet: string; depthImpact: string; fees: string; pairedHold: string };
type Direction = { episodes: number; eligibleMs: number; budgetRejected: number; marginRejected: number; best?: BestEstimate };
type Hour = { utcHour: string; scheduledMs: number; freshMs: number; directions: Record<string, Direction> };

export async function replayPaperProfitability(lines: AsyncIterable<string> | Iterable<string>, maxFrames = REPLAY_MAX_FRAMES) {
  integer(maxFrames, "maxFrames", 1, REPLAY_MAX_FRAMES);
  let lineNumber = 0;
  let replay: ReturnType<typeof createReplay> | undefined;
  for await (const line of lines) {
    lineNumber++;
    try {
      if (Buffer.byteLength(line) > REPLAY_MAX_LINE_BYTES) throw new Error("Replay record exceeds 16 KiB.");
      const value = record(JSON.parse(line));
      if (!replay) replay = createReplay(readHeader(value));
      else {
        if (lineNumber - 1 > maxFrames) throw new Error(`Replay exceeds ${maxFrames} frames.`);
        replay.apply(value);
      }
    } catch (error) {
      throw new Error(`Replay line ${lineNumber}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  }
  if (!replay) throw new Error("Replay needs a header.");
  return replay.report();
}

function createReplay(input: ReturnType<typeof readHeader>) {
  const { start, end, market, venues } = input;
  const manager = new MultiCoinOrderBookManager();
  const books = venues.map((venue) => {
    const book = new OrderBook();
    manager.register(venue, market.symbol, book);
    return book;
  });
  const directions = [venues.join("->"), `${venues[1]}->${venues[0]}`];
  const hours = new Map<number, Hour>();
  function hour(at: number): Hour {
    const key = Math.floor(at / HOUR_MS) * HOUR_MS;
    let result = hours.get(key);
    if (!result) {
      result = { utcHour: new Date(key).toISOString(), scheduledMs: 0, freshMs: 0,
        directions: Object.fromEntries(directions.map((direction) => [direction, {
          episodes: 0, eligibleMs: 0, budgetRejected: 0, marginRejected: 0,
        }])) };
      hours.set(key, result);
    }
    return result;
  }

  const scanConfig = { manager, markets: [market], exchanges: venues, quantities: { [market.symbol]: input.quantity },
    maxBookAgeMs: BOOK_MAX_AGE_MS };
  const rulesUntil = input.rulesAt + MARKET_METADATA_MAX_AGE_MS;
  const venueLimit = input.capital.div(2);
  const bufferRate = new Decimal(input.extraCostBps).div(10_000);
  const diagnostics: Partial<ScannerDiagnostics> = {};
  let active = new Set<string>();
  let previous = start - 1;
  let freshUntil = start;
  let frames = 0;
  let scans = 0;

  function accountUntil(next: number) {
    for (let at = Math.max(previous, start); at < next;) {
      const until = Math.min(next, (Math.floor(at / HOUR_MS) + 1) * HOUR_MS);
      const bucket = hour(at);
      const fresh = Math.max(0, Math.min(until, freshUntil) - at);
      bucket.scheduledMs += until - at;
      bucket.freshMs += fresh;
      for (const direction of active) bucket.directions[direction]!.eligibleMs += fresh;
      at = until;
    }
  }

  function assess(opportunity: ArbitrageOpportunity, bucket: Hour, next: Set<string>) {
    const { buyExchange, sellExchange, result, orderBooks } = opportunity;
    const direction = `${buyExchange}->${sellExchange}`;
    const metrics = bucket.directions[direction]!;
    if (result.buyFeeAsset !== "USDT" || result.sellFeeAsset !== "USDT") {
      throw new Error("Version 1 replay requires quote-denominated fee estimates.");
    }
    const buyFee = new Decimal(result.buyFee).plus(bufferRate.mul(result.buyCost));
    const sellFee = new Decimal(result.sellFee).plus(bufferRate.mul(result.sellRevenue));
    const hold = new Decimal(paperReservationAmount({ buyCost: result.buyCost, sellRevenue: result.sellRevenue,
      buyFee: buyFee.toString(), sellFee: sellFee.toString() }));
    if (hold.gt(venueLimit) || buyFee.plus(result.buyCost).gt(input.balances[buyExchange]?.USDT ?? "0") ||
        new Decimal(input.quantity).gt(input.balances[sellExchange]?.[market.baseAsset] ?? "0")) {
      metrics.budgetRejected++;
      return;
    }
    const net = new Decimal(result.grossProfit).minus(buyFee).minus(sellFee);
    if (net.lt(input.minNet)) {
      metrics.marginRejected++;
      return;
    }
    next.add(direction);
    if (!active.has(direction)) metrics.episodes++;
    if (!metrics.best || net.gt(metrics.best.conservativeNet)) {
      const topEdge = new Decimal(orderBooks.sell.bids[0]!.price).minus(orderBooks.buy.asks[0]!.price);
      metrics.best = { at: opportunity.detectedAt, net: result.netProfit, conservativeNet: net.toString(),
        depthImpact: topEdge.mul(input.quantity).minus(result.grossProfit).toString(),
        fees: result.totalFees, pairedHold: hold.mul(2).toString() };
    }
  }

  return {
    apply(frame: Record<string, unknown>) {
      const at = integer(frame.at, "frame.at", previous + 1, end - 1);
      accountUntil(at);
      if (freshUntil < at) active.clear();
      previous = at;
      frames++;
      const updates = Object.entries(record(frame.books));
      if (!updates.length) throw new Error("A frame must include a book update or a disconnect.");
      for (const [venue, value] of updates) {
        const exchange = venues.find((candidate) => candidate === venue);
        if (!exchange) throw new Error("Book update for an unselected venue.");
        const book = manager.get(exchange, market.symbol)!;
        if (value === null) {
          book.invalidate();
          manager.setConnectionState(exchange, market.symbol, "disconnected");
          continue;
        }
        const update = record(value);
        const observedAt = integer(update.observedAt, "observedAt", Math.max(1, book.getLastUpdatedAt()), at);
        book.loadSnapshot({ updateId: frames, bids: levels(update.bids), asks: levels(update.asks) }, observedAt);
        manager.setConnectionState(exchange, market.symbol, "connected");
      }
      freshUntil = books.every((book) => book.isValid())
        ? Math.min(rulesUntil, ...books.map((book) => book.getLastUpdatedAt() + BOOK_MAX_AGE_MS)) : at;
      const next = new Set<string>();
      if (freshUntil > at) {
        scans++;
        const scan = scanArbitrage({ ...scanConfig, now: at });
        for (const key of Object.keys(scan.diagnostics) as (keyof ScannerDiagnostics)[]) {
          if (scan.diagnostics[key]) diagnostics[key] = (diagnostics[key] ?? 0) + scan.diagnostics[key];
        }
        for (const opportunity of scan.opportunities) assess(opportunity, hour(at), next);
      }
      active = next;
    },
    report() {
      accountUntil(end);
      return {
        version: 1, mode: "screening-only", executionReady: false, source: input.source,
        symbol: market.symbol, venues, start, end, rulesAt: input.rulesAt, quantity: input.quantity,
        capitalUsdt: input.capital.toString(), venueLimitUsdt: venueLimit.toString(),
        startingInventoryUsd: input.markedInventoryUsd.toString(), baseMarkUsdt: input.baseMark.toString(),
        usdPerUsdt: input.usdPerUsdt.toString(), extraCostBpsPerLeg: input.extraCostBps, minNetUsdt: input.minNet.toString(),
        estimatedTakerRates: Object.fromEntries(venues.map((venue) => [venue, getTakerFeeInfo(venue).taker])),
        frames, scans, diagnostics, hours: [...hours.values()],
      };
    },
  };
}
