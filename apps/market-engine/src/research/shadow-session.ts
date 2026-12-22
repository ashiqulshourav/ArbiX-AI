import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Decimal } from "decimal.js";
import { binanceInstrumentId, type ShadowResearchView, type ShadowStrategyResult, type TerminalCandle } from "@arbix/shared-types";
import type { BinanceMarketIntelligence, ShadowMarketSample } from "../market/binance-market-intelligence.js";
import { marketCandleStart } from "../market/candle-window.js";
import { MARKET_METADATA_MAX_AGE_MS } from "../market/market-rule-metadata.js";
import { spotResearchReplay } from "./backtest.js";
import { parseShadowTape } from "./replay-input.js";
import { amount, integer, limited, object, readResearchFile, replaceResearchFile } from "./research-input.js";
import { feeAssumptions, researchRules, shadowSlippageBps } from "./shadow-paper.js";
import { bookedMetrics } from "./validation-progress.js";

type Market = Pick<BinanceMarketIntelligence, "shadowScope" | "sampleShadow">;
type Rules = ReturnType<typeof researchRules>;
type SessionState = Omit<ShadowResearchView, "results">;
type RecordBar = TerminalCandle & {
  availableAt: number; metadataAt: number; sessionStartedAt: number; sessionEndsAt: number;
  newSession?: true; entriesBlocked?: true; warmup?: TerminalCandle[];
  book: { observedAt: number; availableAt: number; updateId: number; bids: string[][]; asks: string[][] };
};
interface Tape {
  version: 1; symbol: string; rules: Rules; bars: RecordBar[];
}

const minutes = 60_000;
const tapeLimit = 120;
const exitOnlyAt = 100;
const symbolLimit = 8;
const fileLimit = 1024 * 1024;
const spotSymbol = /^[A-Z0-9]{2,15}USDT$/;
const fileName = (symbol: string) => `${symbol}.shadow.json`;
const timer = async (ms: number, signal: AbortSignal): Promise<void> => { await delay(ms, undefined, { signal }); };

function dataset(tape: Tape) {
  const { rules } = tape;
  return parseShadowTape({ id: "dashboard-shadow-v1", source: "recorded", instrumentId: binanceInstrumentId("spot", tape.symbol),
    interval: "1m", bars: tape.bars, step: rules.step, minimum: rules.minimum, minNotional: rules.minNotional,
    fees: feeAssumptions, slippageBps: shadowSlippageBps });
}

async function project(tape: Tape, signal: AbortSignal): Promise<ShadowStrategyResult[]> {
  const series = dataset(tape);
  const { results } = await spotResearchReplay(series, signal, { maximum: tape.rules.maximum,
    maximumNotional: tape.rules.rules.marketMaxNotional });
  return results.map(({ strategy, shadow }) => {
    if (!shadow) throw new Error("Missing shadow result for recorded observations.");
    const totals = bookedMetrics(shadow.metrics, shadow.fills);
    return { instrumentId: series.instrumentId, strategyId: strategy, samples: tape.bars.length, closed: totals.closed,
      net: totals.net.toFixed(), drawdown: totals.drawdown.toFixed(), open: shadow.metrics.unresolved };
  });
}

function restoredTape(value: unknown, symbol: string): Tape {
  const row = object(value);
  const normalized = object(row.rules);
  const rules = object(normalized.rules);
  if (row.version !== 1 || row.symbol !== symbol) throw new Error("Shadow evidence has the wrong instrument or schema.");
  for (const field of ["step", "minimum", "maximum", "minNotional"] as const) {
    if (new Decimal(amount(normalized[field], 0)).lte(0)) throw new Error("Invalid saved shadow quantity rules.");
  }
  if (rules.marketMaxNotional !== null && new Decimal(amount(rules.marketMaxNotional, 0)).lte(0)) {
    throw new Error("Invalid saved shadow notional limits.");
  }
  const bars = limited(row.bars, tapeLimit, (input) => {
    const bar = object(input);
    const available = integer(bar.availableAt, 1, 8.64e15);
    const metadataAt = integer(bar.metadataAt, 1, available);
    const start = integer(bar.sessionStartedAt, 1, metadataAt);
    const end = integer(bar.sessionEndsAt, available + 1, start + 4 * minutes);
    if (end - start < minutes) throw new Error("Invalid saved shadow session duration.");
    if (available - metadataAt >= MARKET_METADATA_MAX_AGE_MS) throw new Error("Saved shadow observation uses expired rules.");
    return bar as unknown as RecordBar;
  });
  return { version: 1, symbol, rules: normalized as unknown as Rules, bars };
}

export class ShadowResearchSession {
  private readonly tapes = new Map<string, Tape>();
  private readonly results = new Map<string, ShadowStrategyResult[]>();
  private status: SessionState = { state: "idle", startedAt: null, endsAt: null, attempts: 0, saved: 0, message: null, instruments: [] };
  private controller?: AbortController;
  private pending?: Promise<void>;
  private closing = false;

  constructor(private readonly folder: string, private readonly market: Market,
    private readonly clock = Date.now, private readonly wait = timer) {}

  async restore(signal: AbortSignal): Promise<void> {
    await mkdir(this.folder, { recursive: true });
    const names = (await readdir(this.folder)).filter((name) => spotSymbol.test(name.slice(0, -".shadow.json".length)) &&
      name.endsWith(".shadow.json"));
    if (names.length > symbolLimit) throw new Error("The shadow workspace exceeds its instrument limit.");
    for (const name of names) {
      signal.throwIfAborted();
      const symbol = name.slice(0, -".shadow.json".length);
      const tape = restoredTape(await readResearchFile(join(this.folder, name), fileLimit), symbol);
      this.results.set(symbol, await project(tape, signal));
      this.tapes.set(symbol, tape);
    }
  }

  view() { return { ...this.status, results: [...this.results.values()].flat() }; }
  busy() { return this.pending !== undefined; }

  start(input: unknown): void {
    if (this.closing || this.pending) throw new Error("A shadow research session is already active or stopping.");
    const row = object(input);
    const symbols = limited(row.symbols, 3, (value) => {
      if (typeof value !== "string" || !spotSymbol.test(value)) throw new Error("Use a Binance Spot USDT symbol such as BTCUSDT.");
      return value;
    });
    if (!symbols.length || new Set(symbols).size !== symbols.length) throw new Error("Choose one to three unique Spot symbols.");
    if (new Set([...this.tapes.keys(), ...symbols]).size > symbolLimit) throw new Error("The shadow workspace supports eight instrument tapes.");
    if (symbols.some((symbol) => (this.tapes.get(symbol)?.bars.length ?? 0) >= tapeLimit)) {
      throw new Error("A selected tape has reached its observation limit. Preserve its evidence and review any open simulation.");
    }
    const duration = integer(row.minutes, 1, 4) * minutes;
    const controller = this.controller = new AbortController();
    const start = this.clock();
    const endsAt = start + duration;
    this.status = { state: "running", startedAt: start, endsAt, attempts: 0, saved: 0, message: "Checking rules and liquidity.",
      instruments: symbols.map((symbol) => ({ symbol, reason: null })) };
    const elapsed = new Error("Window complete.");
    const deadline = setTimeout(() => controller.abort(elapsed), duration);
    this.pending = this.run(symbols, start, endsAt, controller.signal).then(() => {
      this.status = { ...this.status, state: "stopped", message: "Window complete. Saved positions can resume on the next Start." };
    }).catch((error: unknown) => {
      this.status = controller.signal.aborted
        ? { ...this.status, state: "stopped", message: controller.signal.reason === elapsed
          ? "Window complete. Saved positions can resume on the next Start."
          : "Capture stopped. Saved positions can resume on the next Start." }
        : { ...this.status, state: "failed", message: error instanceof Error ? error.message : "Shadow research failed." };
    }).finally(() => { clearTimeout(deadline); this.pending = undefined; this.controller = undefined; });
  }

  async stop(): Promise<void> {
    if (!this.pending) return;
    this.status = { ...this.status, state: "stopping" };
    this.controller?.abort();
    await this.pending;
  }

  close(): Promise<void> {
    this.closing = true;
    return this.stop();
  }

  private async run(symbols: string[], startedAt: number, endsAt: number, signal: AbortSignal) {
    const scope = await this.market.shadowScope(symbols, signal);
    signal.throwIfAborted();
    if (!scope) throw new Error("Public Binance research preflight was unavailable.");
    const selected = this.status.instruments.flatMap((state) => {
      const row = scope.catalogue.find(binanceInstrumentId("spot", state.symbol));
      if (!row || !scope.liquid.has(state.symbol)) { state.reason = "Trading status or liquidity screen unavailable."; return []; }
      try {
        const rules = researchRules(row, state.symbol);
        const tape = this.tapes.get(state.symbol);
        if (tape && JSON.stringify(tape.rules) !== JSON.stringify(rules)) {
          state.reason = "Trading rules changed. Preserve this tape for review."; return [];
        }
        return [{ state, row, rules, first: true }];
      } catch { state.reason = "Required Binance Spot rules are unavailable."; return []; }
    });
    if (!selected.length) throw new Error("No selected instrument passed the shadow preflight.");
    this.status.message = "Sampling available closed candles and depth.";
    while (this.clock() < endsAt && this.clock() - scope.observedAt < MARKET_METADATA_MAX_AGE_MS) {
      const next = marketCandleStart(this.clock(), "1m", 1) + 1_000;
      for (const [index, item] of selected.entries()) {
        if (index) await this.wait(1_005, signal);
        signal.throwIfAborted();
        if (this.clock() >= endsAt || this.clock() >= next || this.clock() - scope.observedAt >= MARKET_METADATA_MAX_AGE_MS) break;
        const tape = this.tapes.get(item.state.symbol);
        if ((tape?.bars.length ?? 0) >= tapeLimit) { item.state.reason = "Stored tape is full."; continue; }
        const last = tape?.bars.at(-1);
        if (last && last.time >= marketCandleStart(this.clock(), "1m", -1)) continue;
        this.status.attempts++;
        const raw = await this.market.sampleShadow(item.row, signal);
        signal.throwIfAborted();
        if (!raw || raw.availableAt >= endsAt || raw.availableAt - scope.observedAt >= MARKET_METADATA_MAX_AGE_MS) {
          item.state.reason = "Fresh closed candle and executable depth were unavailable."; continue;
        }
        const bar = this.observation(raw, last, item.first, scope.observedAt, startedAt, endsAt);
        if (!bar) { item.state.reason = "Repeated or out-of-order depth was skipped."; continue; }
        const bars = tape?.bars ?? [];
        if (bars.length >= exitOnlyAt) bar.entriesBlocked = true;
        const updated: Tape = { version: 1, symbol: item.state.symbol, rules: tape?.rules ?? item.rules, bars: [...bars, bar] };
        const view = await project(updated, signal);
        signal.throwIfAborted();
        await replaceResearchFile(join(this.folder, fileName(item.state.symbol)), updated, fileLimit);
        this.tapes.set(item.state.symbol, updated);
        this.results.set(item.state.symbol, view);
        this.status.saved++;
        item.first = false;
        item.state.reason = updated.bars.length >= exitOnlyAt ? "Tape nearing its limit. Further observations only manage existing simulations." : null;
      }
      if (next >= endsAt) { await this.wait(Math.max(0, endsAt - this.clock()), signal); break; }
      await this.wait(Math.max(0, next - this.clock()), signal);
    }
  }

  private observation(sample: ShadowMarketSample, last: RecordBar | undefined, newSession: boolean, metadataAt: number,
    sessionStartedAt: number, sessionEndsAt: number): RecordBar | undefined {
    const candle = sample.candles.at(-1);
    const { book, availableAt } = sample;
    if (!candle || last && (candle.time <= last.time || book.updateId <= last.book.updateId || availableAt <= last.availableAt)) return;
    const gap = !last || last.closeTime + 1 !== candle.time;
    const prior = gap ? sample.candles.slice(0, -1) : undefined;
    // Retain only the contiguous context actually received with this observation.
    let first = prior?.length ?? 0;
    while (first > 0 && prior![first - 1]!.closeTime + 1 === (prior![first]?.time ?? candle.time)) first--;
    const warmup = prior?.slice(first);
    const levels = (side: typeof book.bids) => side.map(({price, quantity}) => [price, quantity]);
    return { ...candle, metadataAt, availableAt, sessionStartedAt, sessionEndsAt,
      ...(newSession && { newSession: true }), ...(warmup && { warmup }),
      book: { observedAt: book.observedAt, availableAt, updateId: book.updateId, bids: levels(book.bids), asks: levels(book.asks) } };
  }
}
