import { randomUUID } from "node:crypto";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { terminalInstrumentId, type BinanceCatalogueInstrument, type BinanceInstrumentId, type PatternShadowView } from "@arbix/shared-types";
import type { SpotFeeLookup } from "../config/spot-fee-config.js";
import type { FuturesFeeResolver } from "../config/futures-fees.js";
import { integer, object } from "./research-input.js";
import { ShadowComparison, shadowObservation, type ShadowSample } from "./pattern-shadow-model.js";
import type { PatternFrameCache } from "./top-down-patterns.js";

const captureLimit = 240;
const maxBytes = 12 * 1024 * 1024;
const intervalMs = 4_000;
const tapeName = /^pattern-[a-f0-9-]{36}\.jsonl$/;
type Market = { refresh: (signal: AbortSignal) => Promise<unknown>;
  find: (id: BinanceInstrumentId, at: number) => BinanceCatalogueInstrument | undefined;
  sample: (id: BinanceInstrumentId, signal: AbortSignal) => Promise<ShadowSample | null> };

export class PatternShadowSession {
  private active?: AbortController;
  private work?: Promise<void>;
  private comparison = new ShadowComparison();
  private status: Omit<PatternShadowView, "sides"> = { state: "stopped", id: null, issue: null, observations: 0 };

  constructor(private readonly folder: string, private readonly market: Market, private readonly spotFee: SpotFeeLookup,
    private readonly futuresFee: FuturesFeeResolver, private readonly resource: () => string | null,
    private readonly clock = Date.now, private readonly wait = intervalMs) {}

  get signal() { return this.active?.signal; }
  view(): PatternShadowView { return { ...this.status, sides: this.comparison.view() }; }

  start(input: unknown): void {
    if (this.work) throw new Error("Pattern shadow is already active.");
    const limits = object(input);
    if (Object.keys(limits).some((key) => !["spot", "futures", "minutes"].includes(key))) throw new Error("Invalid pattern-shadow controls.");
    const symbol = (value: unknown) => {
      if (value === "" || value === undefined) return null;
      if (typeof value !== "string" || !/^[A-Z0-9]{1,24}USDT$/.test(value)) throw new Error("Use a Binance USDT symbol.");
      return value;
    };
    const spot = symbol(limits.spot), futures = symbol(limits.futures);
    const symbols = [...(spot ? [terminalInstrumentId("spot", spot)] : []), ...(futures ? [terminalInstrumentId("usdm", futures)] : [])];
    if (!symbols.length) throw new Error("Choose at least one product-qualified symbol.");
    const minutes = integer(limits.minutes, 1, 20);
    const blocked = this.resource();
    if (blocked) throw new Error(blocked);
    this.active = new AbortController();
    const { signal } = this.active;
    this.comparison = new ShadowComparison();
    const id = randomUUID();
    this.status = { state: "running", id, observations: 0, issue: null };
    this.work = this.run(id, symbols, minutes, signal).catch((error: unknown) => {
      if (!signal.aborted || (error as Error)?.name !== "AbortError") {
        this.status = { ...this.status, state: "failed", issue: error instanceof Error ? error.message : "Pattern-shadow capture failed." };
      }
    }).finally(() => {
      if (this.status.state === "running") this.status = { ...this.status, state: "stopped" };
      this.active = undefined;
      this.work = undefined;
    });
  }

  async stop(): Promise<void> {
    this.active?.abort();
    await this.work;
  }

  private async run(id: string, symbols: BinanceInstrumentId[], minutes: number, signal: AbortSignal) {
    const directory = await lstat(this.folder);
    if (!directory.isDirectory() || directory.isSymbolicLink()) throw new Error("Pattern shadow needs a physical evidence directory.");
    const files = await readdir(this.folder);
    if (files.filter((name) => tapeName.test(name)).length >= 24) throw new Error("Pattern-shadow evidence quota reached. Archive tapes before a new capture.");
    signal.throwIfAborted();
    const file = await open(join(this.folder, `pattern-${id}.jsonl`), "wx");
    let used = 0;
    const save = async (receipt: unknown) => {
      const line = JSON.stringify(receipt) + "\n";
      if (used + Buffer.byteLength(line) > maxBytes - 8192) return false;
      await file.writeFile(line, "utf8");
      used += Buffer.byteLength(line);
      return true;
    };
    const startedAt = this.clock();
    const deadline = startedAt + minutes * 60_000;
    const lastBook = new Map<BinanceInstrumentId, { at: number; revision: number }>();
    const through = new Map<string, number>();
    const frames: PatternFrameCache = new Map();
    let reason = "Duration reached.";
    let failed = false;
    try {
      await save({ version: 1, type: "start", id, startedAt, deadline, symbols, model: "pattern-context-v2", mode: "research-only" });
      while (!signal.aborted && this.clock() < deadline && this.status.observations < captureLimit) {
        const blocked = this.resource();
        if (blocked) { reason = blocked; break; }
        await this.market.refresh(signal);
        const issues: string[] = [];
        for (const key of symbols) {
          signal.throwIfAborted();
          if (this.clock() >= deadline || this.status.observations >= captureLimit) break;
          const row = this.market.find(key, this.clock());
          if (!row || row.reasons.includes("stale-rules") || row.tradingStatus !== "TRADING" || row.quoteAsset !== "USDT" ||
              row.product === "usdm" && (row.contractType !== "PERPETUAL" || row.marginAsset !== "USDT")) {
            issues.push(`Fresh eligible catalogue evidence unavailable for ${key}.`);
            continue;
          }
          const sample = await this.market.sample(key, signal);
          signal.throwIfAborted();
          const previous = lastBook.get(key);
          if (!sample || previous && (sample.depth.observedAt <= previous.at || sample.depth.updateId <= previous.revision)) {
            issues.push(`Waiting for distinct executable depth for ${key}.`);
            continue;
          }
          if (sample.at >= deadline) break;
          if (!this.market.find(key, sample.at)) {
            issues.push(`Catalogue evidence expired during sampling for ${key}.`);
            continue;
          }
          if (used >= maxBytes - 256 * 1024) { reason = "Evidence byte quota reached."; return; }
          const fee = row.product === "spot" ? this.spotFee("binance", `${row.baseAsset}/USDT`) : undefined;
          const futuresFee = row.product === "usdm" ? this.futuresFee(row.symbol, sample.at) : null;
          const observation = shadowObservation(row, sample, fee?.record, futuresFee ?? undefined, frames);
          const candles = sample.series.flatMap((series) => {
            if (series.observedAt === null || series.observedAt > sample.at) return [];
            const frame = `${key}/${series.interval}`;
            const bars = series.candles.filter(({ closeTime }) => closeTime > (through.get(frame) ?? 0) && closeTime < series.observedAt!);
            if (!bars.length) return [];
            through.set(frame, bars.at(-1)!.closeTime);
            return [{ interval: series.interval, observedAt: series.observedAt, bars }];
          });
          const outcomes = this.comparison.capture(observation);
          if (!await save({ type: "observation", ...observation, candles, outcomes })) { reason = "Evidence byte quota reached."; return; }
          lastBook.set(key, { at: sample.depth.observedAt, revision: sample.depth.updateId });
          this.status.observations++;
        }
        this.status.issue = issues.length ? issues.join(" ") : null;
        await delay(this.wait, undefined, { signal });
      }
      if (this.status.observations >= captureLimit) reason = "Observation quota reached.";
    } catch (error) {
      reason = signal.aborted ? "Operator stopped capture." : "Capture failed.";
      failed = !signal.aborted;
      if (!signal.aborted) throw error;
    } finally {
      if (signal.aborted) reason = "Operator stopped capture.";
      this.status.issue ??= reason;
      try {
        await file.writeFile(JSON.stringify({ type: "stop", at: this.clock(), reason, ...this.status, state: failed ? "failed" : "stopped", sides: this.comparison.view() }) + "\n");
        await file.sync();
      } finally { await file.close(); }
    }
  }
}
