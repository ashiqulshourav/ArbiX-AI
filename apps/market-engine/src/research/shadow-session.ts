import { mkdir, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Decimal } from "decimal.js";
import { binanceInstrumentId, SHADOW_SESSION_MAX_MINUTES, TERMINAL_CANDLE_LIMIT, type ShadowResearchView,
  type ShadowStrategyResult, type TerminalCandle, type TerminalChart } from "@arbix/shared-types";
import type { BinanceMarketIntelligence, ShadowMarketSample } from "../market/binance-market-intelligence.js";
import { marketCandleStart } from "../market/candle-window.js";
import { MARKET_METADATA_MAX_AGE_MS } from "../market/market-rule-metadata.js";
import { spotResearchReplay } from "./backtest.js";
import { parseShadowTape, type ShadowExecutionRules } from "./replay-input.js";
import { amount, integer, limited, object, readResearchFile, replaceResearchFile } from "./research-input.js";
import { feeAssumptions, researchRules, shadowSlippageBps } from "./shadow-paper.js";
import { bookedMetrics } from "./validation-progress.js";

type Market = Pick<BinanceMarketIntelligence, "shadowScope" | "sampleShadow">;
type Rules = ReturnType<typeof researchRules>;
type SessionState = Omit<ShadowResearchView, "results">;
type RecordBar = TerminalCandle & {
  availableAt: number; metadataAt: number; sessionStartedAt: number; sessionEndsAt: number;
  sessionId?: string;
  newSession?: true; entriesBlocked?: true; warmup?: TerminalCandle[];
  execution?: ShadowExecutionRules;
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

export function dataset(tape: Tape) {
  const { rules } = tape;
  return parseShadowTape({ id: "dashboard-shadow-v1", source: "recorded", instrumentId: binanceInstrumentId("spot", tape.symbol),
    interval: "1m", bars: tape.bars, step: rules.step, minimum: rules.minimum, minNotional: rules.minNotional,
    fees: feeAssumptions, slippageBps: shadowSlippageBps });
}

async function project(tape: Tape, signal: AbortSignal): Promise<ShadowStrategyResult[]> {
  const series = dataset(tape);
  const { results } = await spotResearchReplay(series, signal, { maximum: tape.rules.maximum,
    maximumNotional: tape.rules.rules.marketMaxNotional }, false, true);
  return results.map(({ strategy, shadow, monitoring }) => {
    if (!shadow) throw new Error("Missing shadow result for recorded observations.");
    const totals = bookedMetrics(shadow.metrics, shadow.fills, shadow.closedNetPnl);
    return { instrumentId: series.instrumentId, strategyId: strategy, samples: tape.bars.length, closed: totals.closed,
      net: totals.net.toFixed(), drawdown: totals.drawdown.toFixed(), open: shadow.metrics.unresolved, fees: shadow.metrics.fees,
      latest: monitoring?.latest, decision: monitoring?.decision,
      ...(monitoring?.position && { position: { ...monitoring.position, closedNet: totals.net.toFixed() } }) };
  });
}

export function restoredTape(value: unknown, symbol: string): Tape {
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
    const end = integer(bar.sessionEndsAt, available + 1, start + SHADOW_SESSION_MAX_MINUTES * minutes);
    if (bar.sessionId !== undefined && (typeof bar.sessionId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(bar.sessionId))) {
      throw new Error("Invalid saved shadow session identity.");
    }
    if (end - start < minutes) throw new Error("Invalid saved shadow session duration.");
    if (available - metadataAt >= MARKET_METADATA_MAX_AGE_MS) throw new Error("Saved shadow observation uses expired rules.");
    return bar as unknown as RecordBar;
  });
  return { version: 1, symbol, rules: normalized as unknown as Rules, bars };
}

export async function readOperatorShadowTape(folder: string, symbol: string) {
  if (!spotSymbol.test(symbol)) throw new Error("Invalid Binance Spot USDT tape symbol.");
  return restoredTape(await readResearchFile(join(folder, fileName(symbol)), fileLimit), symbol);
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

  async restore(signal: AbortSignal, { createDirectory = true } = {}): Promise<void> {
    if (createDirectory) await mkdir(this.folder, { recursive: true });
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
  positions() { return this.view().results.flatMap((row) => row.position ? [row.position] : []); }
  evidenceRange(instrument: string) {
    const tape = this.tapes.get(instrument.split(":")[2] ?? "");
    return tape ? { from: tape.bars[0]!.availableAt, through: tape.bars.at(-1)!.availableAt,
      sessions: tape.bars.filter((bar) => bar.newSession).length } : undefined;
  }
  chart(id: string): TerminalChart | null {
    const position = this.positions().find((row) => row.id === id);
    if (!position) return null;
    const tape = this.tapes.get(position.instrumentId.split(":")[2]!)!;
    const candles = new Map<number, TerminalCandle>();
    for (const bar of tape.bars) {
      for (const item of bar.warmup ?? []) if (!candles.has(item.time)) candles.set(item.time, item);
      const { time, closeTime, open, high, low, close, volume } = bar;
      candles.set(time, { time, closeTime, open, high, low, close, volume });
    }
    return { positionId: id, instrumentId: position.instrumentId, interval: "1m", source: "binance",
      observedAt: tape.bars.at(-1)!.availableAt,
      candles: [...candles.values()].sort((a, b) => a.time - b.time).slice(-TERMINAL_CANDLE_LIMIT),
      overlays: [{ kind: "entry", price: position.entry, time: position.enteredAt },
        { kind: "sl", price: position.stop, time: position.enteredAt },
        { kind: "tp", price: position.target, time: position.enteredAt }] };
  }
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
    const duration = integer(row.minutes, 1, SHADOW_SESSION_MAX_MINUTES) * minutes;
    const controller = this.controller = new AbortController();
    const start = this.clock();
    const endsAt = start + duration;
    const sessionId = randomUUID();
    const folder = join(this.folder, "sessions");
    const save = (state: SessionState) => replaceResearchFile(join(folder, `${sessionId}.json`), { version: 1, ...state }, 16_384);
    this.status = { state: "running", sessionId, startedAt: start, endsAt, attempts: 0, saved: 0, message: "Checking rules and liquidity.",
      instruments: symbols.map((symbol) => ({ symbol, reason: null })) };
    const elapsed = new Error("Window complete.");
    const deadline = setTimeout(() => controller.abort(elapsed), duration);
    this.pending = (async () => {
      await mkdir(folder, { recursive: true });
      await save(this.status);
      controller.signal.throwIfAborted();
      await this.run(symbols, start, endsAt, controller.signal);
    })().then((): SessionState => ({ ...this.status, state: "stopped", message: "Window complete. Saved positions can resume on the next Start." }))
      .catch((error: unknown): SessionState => controller.signal.aborted
        ? { ...this.status, state: "stopped", message: controller.signal.reason === elapsed
          ? "Window complete. Saved positions can resume on the next Start."
          : "Capture stopped. Saved positions can resume on the next Start." }
        : { ...this.status, state: "failed", message: error instanceof Error ? error.message : "Shadow research failed." })
      .then(async (state) => { await save(state); this.status = state; })
      .catch(() => { this.status = { ...this.status, state: "failed", message: "Shadow session receipt could not be saved." }; })
      .finally(() => { clearTimeout(deadline); this.pending = undefined; this.controller = undefined; });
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
    const preflight = async () => {
      const scope = await this.market.shadowScope(symbols, signal);
      signal.throwIfAborted();
      if (!scope) {
        for (const state of this.status.instruments) state.reason = "Public rules or liquidity refresh unavailable.";
        return { observedAt: 0, selected: [] };
      }
      return { observedAt: scope.observedAt, selected: this.status.instruments.flatMap((state) => {
        const row = scope.catalogue.find(binanceInstrumentId("spot", state.symbol));
        if (!row || !scope.liquid.has(state.symbol)) { state.reason = "Trading status or liquidity screen unavailable."; return []; }
        try { return [{ state, row, rules: researchRules(row, state.symbol) }]; }
        catch { state.reason = "Required Binance Spot rules are unavailable."; return []; }
      }) };
    };
    let scope = await preflight();
    if (!scope.selected.length) throw new Error("No selected instrument passed the shadow preflight.");
    const recorded = new Set<string>();
    this.status.message = "Sampling available closed candles and depth.";
    while (this.clock() < endsAt) {
      if (this.clock() - scope.observedAt >= MARKET_METADATA_MAX_AGE_MS - minutes) scope = await preflight();
      const next = marketCandleStart(this.clock(), "1m", 1) + 1_000;
      for (const [index, item] of scope.selected.entries()) {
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
        const bar = this.observation(raw, last, !recorded.has(item.state.symbol), scope.observedAt, startedAt, endsAt);
        if (!bar) { item.state.reason = "Repeated or out-of-order depth was skipped."; continue; }
        const bars = tape?.bars ?? [];
        if (bars.length >= exitOnlyAt) bar.entriesBlocked = true;
        bar.execution = { step: item.rules.step, minimum: item.rules.minimum, maximum: item.rules.maximum,
          minNotional: item.rules.minNotional, maximumNotional: item.rules.rules.marketMaxNotional };
        const updated: Tape = { version: 1, symbol: item.state.symbol, rules: tape?.rules ?? item.rules, bars: [...bars, bar] };
        const view = await project(updated, signal);
        signal.throwIfAborted();
        await replaceResearchFile(join(this.folder, fileName(item.state.symbol)), updated, fileLimit);
        this.tapes.set(item.state.symbol, updated);
        this.results.set(item.state.symbol, view);
        this.status.saved++;
        recorded.add(item.state.symbol);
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
    return { ...candle, metadataAt, availableAt, sessionStartedAt, sessionEndsAt, sessionId: this.status.sessionId,
      ...(newSession && { newSession: true }), ...(warmup && { warmup }),
      book: { observedAt: book.observedAt, availableAt, updateId: book.updateId, bids: levels(book.bids), asks: levels(book.asks) } };
  }
}
