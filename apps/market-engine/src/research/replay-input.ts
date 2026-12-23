import { createHash } from "node:crypto";
import { Decimal } from "decimal.js";
import { TERMINAL_INTERVALS, type BinanceInstrumentId, type TerminalCandle, type TerminalInterval } from "@arbix/shared-types";
import type { OrderBookSnapshot, PriceLevel } from "../orderbook/order-book.js";
import { marketCandleStart } from "../market/candle-window.js";
import { amount, instrument, integer, limited, object, text } from "./research-input.js";

export const replayLimit = 1200;
const earliest = 1;
const latest = 8_640_000_000_000_000;
export interface RecordedCandle { candle: TerminalCandle; availableAt: number }
export interface ShadowExecutionRules {
  step: string; minimum: string; maximum: string; minNotional: string; maximumNotional: string | null;
}
export interface RecordedStep extends RecordedCandle {
  book: (OrderBookSnapshot & { observedAt: number; availableAt: number }) | null;
  mark: { price: string; observedAt: number; availableAt: number } | null;
  warmup?: TerminalCandle[];
  newSession?: true;
  entriesBlocked?: true;
  execution?: ShadowExecutionRules;
}
export interface ReplayDataset {
  id: string;
  instrumentId: BinanceInstrumentId;
  interval: TerminalInterval;
  source: "recorded" | "fixture";
  trainPercent: number;
  fingerprint: string;
  depth: RecordedStep[];
  context: { interval: TerminalInterval; bars: RecordedCandle[] } | null;
  fees: { buy: string; sell: string } | null;
  slippageBps: string;
  step: string;
  minimum: string;
  minNotional: string;
  leverage: number;
  maintenanceRate: string;
  fundingSchedule: { anchor: number; intervalMs: number } | null;
  funding: { at: number; availableAt: number; mark: string; rate: string }[];
}

const time = (input: unknown) => integer(input, earliest, latest);
function positive(input: unknown): string {
  const value = amount(input, 0);
  if (new Decimal(value).lte(0)) throw new Error("A replay price or lot must be positive.");
  return value;
}

function ordered<T>(values: T[], timeOf: (item: T) => number): T[] {
  for (let i = 1; i < values.length; i++) {
    if (timeOf(values[i]!) <= timeOf(values[i - 1]!)) throw new Error("Replay observations must be unique and chronological.");
  }
  return values;
}

function intervalOf(input: unknown): TerminalInterval {
  const interval = TERMINAL_INTERVALS.find((item) => item === input);
  if (!interval) throw new Error("Invalid replay interval.");
  return interval;
}

function parseCandle(input: unknown, interval: TerminalInterval): RecordedCandle {
  const record = object(input);
  const timeOf = time(record.time);
  const closeTime = time(record.closeTime);
  const availableAt = time(record.availableAt);
  if (marketCandleStart(timeOf, interval) !== timeOf || marketCandleStart(timeOf, interval, 1) - 1 !== closeTime || availableAt <= closeTime) {
    throw new Error("Replay candle was supplied before its UTC close or off its grid.");
  }
  const candle = { time: timeOf, closeTime, open: positive(record.open), close: positive(record.close),
    low: positive(record.low), high: positive(record.high), volume: amount(record.volume, 0) };
  if (new Decimal(candle.low).gt(Decimal.min(candle.open, candle.close)) ||
      new Decimal(candle.high).lt(Decimal.max(candle.open, candle.close))) throw new Error("Invalid recorded OHLC range.");
  return { candle, availableAt };
}

function levels(input: unknown, direction: 1 | -1): PriceLevel[] {
  const result = limited(input, 20, (value) => {
    if (!Array.isArray(value) || value.length !== 2) throw new Error("Recorded depth needs price and quantity.");
    return { price: positive(value[0]), quantity: positive(value[1]) };
  });
  if (!result.length || result.some((item, i) => i > 0 && new Decimal(item.price).minus(result[i - 1]!.price).mul(direction).lte(0))) {
    throw new Error("Recorded depth is empty or unsorted.");
  }
  return result;
}

function parseStep(input: unknown, interval: TerminalInterval, forward: boolean): RecordedStep {
  const value = object(input);
  const step = parseCandle(value, interval);
  const market = value.book === undefined || value.book === null ? null : object(value.book);
  const mark = value.mark === undefined || value.mark === null ? null : object(value.mark);
  const timing = (row: Record<string, unknown>) => {
    const observedAt = time(row.observedAt);
    const availableAt = time(row.availableAt);
    if (observedAt > availableAt || availableAt > step.availableAt) throw new Error("Future book or mark data entered a replay step.");
    return { observedAt, availableAt };
  };
  const warmup = forward && value.warmup !== undefined ? limited(value.warmup, 89, (bar) =>
    parseCandle({ ...object(bar), availableAt: step.availableAt }, interval).candle) : undefined;
  if (warmup?.some((bar, index) => marketCandleStart(bar.time, interval, 1) !== (warmup[index + 1]?.time ?? step.candle.time))) {
    throw new Error("Shadow context must be contiguous and precede its observed closed candle.");
  }
  const settings = forward && value.execution !== undefined ? object(value.execution) : undefined;
  const execution = settings && { step: positive(settings.step), minimum: positive(settings.minimum), maximum: positive(settings.maximum),
    minNotional: positive(settings.minNotional), maximumNotional: settings.maximumNotional === null ? null : positive(settings.maximumNotional) };
  if (execution && (new Decimal(execution.minimum).gt(execution.maximum) ||
      execution.maximumNotional !== null && new Decimal(execution.minNotional).gt(execution.maximumNotional))) {
    throw new Error("Invalid shadow observation execution bounds.");
  }
  return { ...step, book: market && { ...timing(market), bids: levels(market.bids, -1), asks: levels(market.asks, 1),
    updateId: integer(market.updateId, 1, Number.MAX_SAFE_INTEGER) },
  mark: mark && { ...timing(mark), price: positive(mark.price) },
    ...(warmup && { warmup }), ...(forward && value.newSession === true && { newSession: true }),
    ...(forward && value.entriesBlocked === true && { entriesBlocked: true }), ...(execution && { execution }) };
}

export function parseReplayDatasets(input: unknown): ReplayDataset[] {
  return parseDatasets(input, false);
}

export function parseShadowTape(input: unknown): ReplayDataset {
  const [dataset] = parseDatasets({ version: 1, datasets: [input] }, true);
  if (!dataset || !dataset.instrumentId.startsWith("binance:spot:") || dataset.interval !== "1m" ||
      dataset.source !== "recorded" || dataset.depth.some((bar) => !bar.book)) throw new Error("Invalid recorded Spot shadow tape.");
  return dataset;
}

function parseDatasets(input: unknown, forward: boolean): ReplayDataset[] {
  const root = object(input);
  if (root.version !== 1) throw new Error("Invalid replay dataset version.");
  const seen = new Set<string>();
  return limited(root.datasets, 12, (item) => {
    const row = object(item);
    const id = text(row.id, 64);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || seen.has(id)) throw new Error("Invalid or duplicate dataset ID.");
    seen.add(id);
    const instrumentId = instrument(row.instrumentId);
    const interval = intervalOf(row.interval);
    const depth = ordered(ordered(limited(row.bars, replayLimit, (bar) => parseStep(bar, interval, forward)),
      (bar) => bar.candle.time), (bar) => bar.availableAt);
    const books = depth.flatMap((bar) => bar.book ? [bar.book] : []);
    ordered(ordered(books, (book) => book.observedAt), (book) => book.updateId);
    ordered(depth.flatMap((bar) => bar.mark ? [bar.mark] : []), (mark) => mark.observedAt);
    if (depth.length < (forward ? 1 : 60)) throw new Error(forward ? "Shadow needs a recorded observation." :
      "Replay needs at least 60 recorded bars for chronological evaluation.");
    const higher = row.context === undefined || row.context === null ? null : object(row.context);
    const higherInterval = higher ? intervalOf(higher.interval) : null;
    if (higher && (instrument(higher.instrumentId) !== instrumentId || !higherInterval ||
        TERMINAL_INTERVALS.indexOf(higherInterval) <= TERMINAL_INTERVALS.indexOf(interval))) throw new Error("Replay context has mismatched scope.");
    const context = higher && higherInterval ? { interval: higherInterval, bars: ordered(ordered(
      limited(higher.bars, replayLimit, (bar) => parseCandle(bar, higherInterval)), (bar) => bar.candle.time), (bar) => bar.availableAt) } : null;
    const futures = instrumentId.startsWith("binance:usdm:");
    const fees = futures ? null : object(row.fees);
    const schedule = futures ? object(row.fundingSchedule) : null;
    const leverage = futures ? integer(row.leverage, 1, 6) : 1;
    const maintenanceRate = futures ? positive(row.maintenanceRate) : "0";
    if (futures && new Decimal(maintenanceRate).gte(1)) throw new Error("Invalid Futures replay maintenance rate.");
    const funding = futures ? ordered(limited(row.funding, replayLimit, (value) => {
      const item = object(value);
      const at = time(item.at);
      const availableAt = time(item.availableAt);
      if (availableAt < at) throw new Error("Funding receipt precedes settlement.");
      return { at, availableAt, mark: positive(item.mark), rate: amount(item.rate, -0.1, 0.1) };
    }), (receipt) => receipt.at) : [];
    return { id, instrumentId, interval, source: row.source === "recorded" ? "recorded" : "fixture",
      trainPercent: integer(row.trainPercent ?? 70, 50, 80), fingerprint: createHash("sha256").update(JSON.stringify(row)).digest("hex"), depth, context,
      fees: fees && { buy: amount(fees.buy, 0, 0.05), sell: amount(fees.sell, 0, 0.05) },
      slippageBps: amount(row.slippageBps, 0, 500), step: positive(row.step), minimum: positive(row.minimum),
      minNotional: positive(row.minNotional), leverage, maintenanceRate, funding,
      fundingSchedule: schedule && { anchor: time(schedule.anchor), intervalMs: integer(schedule.intervalMs, 60_000, 28_800_000) } };
  });
}
