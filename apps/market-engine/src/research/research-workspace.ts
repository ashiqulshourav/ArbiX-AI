import { createHash, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Decimal } from "decimal.js";
import { GUARDED_RESEARCH_STRATEGIES, MOMENTUM_SURGE_STRATEGY, RESEARCH_SCANNER_REASON_LIMIT, RESEARCH_STRATEGIES, TERMINAL_INTERVALS,
  type BinanceInstrumentId, type MarketIntelligence, type ResearchHomeSummary, type ResearchRun, type ResearchScannerProgress,
  type ResearchSignal, type ResearchStrategyId, type ResearchWorkspaceView, type TerminalInterval, type TerminalPosition } from "@arbix/shared-types";
import type { createBinanceCatalogue } from "../market/binance-catalogue.js";
import type { BinanceMarketIntelligence } from "../market/binance-market-intelligence.js";
import { futuresFeeIdentity, usableFuturesFee, type FuturesFeeResolver } from "../config/futures-fees.js";
import { backtest } from "./backtest.js";
import { profitRoom, structuralRoom } from "./profit-room.js";
import { NewsEvidence, parseNewsSources, type NewsSource } from "./news-evidence.js";
import { parseReplayDatasets, type ReplayDataset } from "./replay-input.js";
import { amount, instrument, integer, limited, object, readResearchFile, replaceResearchFile, text } from "./research-input.js";
import { invalidatesNews, relevantNews, strategyFrame, type StrategyFrame } from "./strategy-evidence.js";
import { continuationCheck, evaluateStrategy, researchStrategies, strategyDefinition } from "./strategies.js";
import type { loadValidation } from "./validation-progress.js";
import type { ShadowResearchSession } from "./shadow-session.js";
import type { PatternShadowSession } from "./pattern-shadow-session.js";
import { guardedSpotScope } from "./guarded-spot-profile.js";
import { globalNewsSources } from "./global-news-registry.js";
import { explainSetup, reviewPositionStructure, reviewProtection, structureContext } from "./unified-decision.js";
import { describePriceAction, priceAction, threeMinuteSwings, type PriceActionEvidence } from "./price-action.js";
import type { EngineDatabase } from "../persistence/database.js";
import type { PaperDecisionCapture } from "../portfolio/paper-decision-timeline.js";
import type { MarketCandles } from "@arbix/shared-types";
import { assessMomentumSurge, defaultSurgeThresholds, fastVolumeSurge, momentumSurge, surgeMissingReason, surgeThresholds } from "./momentum-surge.js";
import { classifyMarketRegime } from "../market/market-regime.js";
import { summarizeMarketStructure } from "../market/market-structure.js";
import { marketCandleStart, summarizeBook } from "../market/market-features.js";
import type { PriceLevel } from "../orderbook/order-book.js";
import { credibleStructuralReward, insideEntryBand, structuralEntry } from "./structure-entry.js";
import { breachesEntryLimit, entryBookOnTick, stressedEntryPrice } from "../market/entry-price.js";
import { exitModel } from "./experimental-exits.js";
import { threeMinuteSeries, shortIntervals, experimentalSetups, experimentNames, type Variant } from "./experimental-paper.js";
import { patternSupport, topDownPatterns, type TopDownResearch } from "./top-down-patterns.js";

type Catalogue = ReturnType<typeof createBinanceCatalogue>;
type MarketReader = Pick<BinanceMarketIntelligence, "screen" | "detail"> &
  Partial<Pick<BinanceMarketIntelligence, "strategyContext" | "cachedMinute" | "cachedFive" | "cachedPatternSeries" | "activeMarkets" | "observeActivity">>;

export interface GuardedEntryQuote {
  interval?: TerminalInterval;
  id: BinanceInstrumentId;
  strategy: ResearchStrategyId;
  side: "BUY" | "LONG" | "SHORT";
  confirmedAt: number;
  target: string;
  at: number;
  observedAt: number;
  bids: PriceLevel[];
  asks: PriceLevel[];
  quantity: string;
  price: Decimal;
}

function captureSmc(detail: MarketIntelligence, frame: StrategyFrame) {
  const value = detail.structure;
  if (!value || value.id !== frame.id || value.interval !== frame.interval || value.freshness !== "fresh" ||
      value.closedThrough !== frame.confirmedAt - 1 || value.expiresAt === null || value.expiresAt <= frame.at) return null;
  return { direction: value.direction, closedThrough: value.closedThrough,
    structureEvents: value.events.filter((event) => event.confirmedAt <= frame.at).slice(-4),
    sweeps: value.sweeps?.confirmed.filter((event) => event.confirmedAt <= frame.at).slice(-2) ?? [],
    zones: value.zones?.zones.filter((zone) => zone.status === "active" && zone.confirmedAt <= frame.at).slice(0, 6) ?? [],
    range: value.zones?.range && value.zones.range.confirmedAt <= frame.at ? value.zones.range : null };
}
type Approval = { id: BinanceInstrumentId; strategy: ResearchStrategyId; interval: TerminalInterval; expiresAt: number;
  evidence: string; paperTrades: number; paperNet: string };
type PaperReview = Pick<Approval, "id" | "strategy" | "paperTrades" | "paperNet" | "evidence">;
const comparisonLimit = 12;
const watchLimit = 6 * RESEARCH_STRATEGIES.length;
const detailedLimit = 2;
const windowLimit = 24;
const revisitLimit = 16;
const revisitWait = 60_000;
type PreAdmissionOutcome = "inventory-only" | "screen-blocked" | "eligible" | "executor-selected" | "expired" | "superseded" | "invalidated";

type SignalTrace = {
  signalId?: string; regime: string | null; action: "BUY" | "LONG" | "SHORT" | "EXIT" | "FLAT"; outcome: PreAdmissionOutcome;
  reason: string; signal: ResearchSignal; grossRR: string | null; quality: string | null;
  invalidation: string; product: "Spot" | "Futures";
};

function preAdmission(signal: ResearchSignal, at: number, outcome: PreAdmissionOutcome, reason: string): PaperDecisionCapture {
  const product = signal.instrumentId.startsWith("binance:spot:") ? "Spot" : "Futures";
  const economics = signal.analysis?.economics;
  const risk = signal.entry && signal.stop && new Decimal(signal.entry).minus(signal.stop).abs();
  const trace: SignalTrace = {
    signalId: signal.signalId, regime: signal.context[0] ?? null, product, signal, outcome, reason,
    action: signal.side === "SELL" ? "EXIT" : signal.side ?? "FLAT",
    grossRR: risk && risk.gt(0) && signal.target ? new Decimal(signal.target).minus(signal.entry!).abs().div(risk).toFixed(6) : null,
    quality: economics?.rewardToRisk ?? null, // Existing net reward per stressed risk rank, never a probability.
    invalidation: "Confirmation superseded, expired, drift outside band, changed direction/structure or failed depth/risk recheck."
  };
  return { kind: "pre-admission", at, instrument: signal.instrumentId, strategy: `${signal.strategyId}@${signal.version}`,
    timeframe: signal.interval, summary: outcome === "inventory-only" ? reason : `${product} ${signal.side} · ${reason}`,
    detail: { ...trace, side: signal.side, observedAt: signal.at, confirmedAt: signal.confirmedAt, expiresAt: signal.expiresAt ?? null,
      entry: signal.entry, stop: signal.stop, target: signal.target }, repeatKey: [signal.at, signal.confirmedAt, outcome] };
}

function strategy(value: unknown): ResearchStrategyId {
  const id = RESEARCH_STRATEGIES.find((candidate) => candidate === value);
  if (!id) throw new Error("Unknown research strategy.");
  return id;
}

function parseApproval(value: unknown): Approval {
  const row = object(value);
  const id = instrument(row.instrumentId);
  const interval = TERMINAL_INTERVALS.find((item) => item === row.interval);
  const strategyId = strategy(row.strategy);
  integer(row.heldOutTrades, 10, 10_000_000);
  const paperTrades = integer(row.paperTrades, 5, 10_000_000);
  const paperNet = amount(row.paperNet, 0);
  if (strategyId === MOMENTUM_SURGE_STRATEGY || !id.startsWith("binance:spot:") || interval !== "1m" || row.version !== "1" || row.approved !== true ||
      new Decimal(amount(row.heldOutNet, 0)).lte(0) || new Decimal(paperNet).lte(0)) {
    throw new Error("Spot research approval requires positive scoped held-out and paper evidence.");
  }
  return { id, interval, strategy: strategyId, expiresAt: integer(row.expiresAt, 1, Number.MAX_SAFE_INTEGER),
    evidence: text(row.evidence), paperTrades, paperNet };
}

function parsePaperReviews(value: unknown) {
  const seen = new Set<string>();
  return limited(value, 24, (input): PaperReview => {
    const row = object(input);
    const id = instrument(row.instrumentId);
    const key = strategy(row.strategy);
    if (!id.startsWith("binance:spot:") || row.interval !== "1m" || row.version !== "1" || seen.has(`${id}/${key}`)) {
      throw new Error("Invalid or duplicate forward paper review scope.");
    }
    const paperTrades = integer(row.paperTrades, 0, 10_000_000);
    const paperNet = amount(row.paperNet, -1_000_000);
    if (!paperTrades && !new Decimal(paperNet).isZero()) throw new Error("Forward paper net requires a reviewed close.");
    seen.add(`${id}/${key}`);
    return { id, strategy: key, evidence: text(row.evidence), paperTrades, paperNet };
  });
}

export async function researchConfiguration(path: string | undefined, enabled: boolean) {
  if (!path || !enabled) return undefined;
  const row = object(await readResearchFile(path, 256 * 1024));
  if (row.version !== 1) throw new Error("Unknown research workspace configuration version.");
  const suppliedNews = limited(row.newsSources ?? [], 32, object);
  const news = parseNewsSources([...globalNewsSources(row.globalNews), ...suppliedNews]);
  const dataset = row.datasetFile === undefined ? [] : parseReplayDatasets(await readResearchFile(text(row.datasetFile, 1000), 12 * 1024 * 1024));
  if (row.fastVolumeResearch !== undefined && typeof row.fastVolumeResearch !== "boolean") throw new Error("Invalid fast volume research setting.");
  if (row.patternResearch !== undefined && typeof row.patternResearch !== "boolean") throw new Error("Invalid pattern research setting.");
  return { news, dataset, fastVolumeResearch: row.fastVolumeResearch === true, surgeThresholdsPercent: surgeThresholds(row.surgeThresholdsPercent),
    patternResearch: row.patternResearch === true,
    replayReceipts: join(dirname(resolve(path)), "replay-sessions"), approvals: limited(row.spotApprovals ?? [], 24, parseApproval),
    paperReviews: parsePaperReviews(row.spotPaperReviews ?? []), allowRemoteNews: row.allowRemoteNews === true,
    refreshNewsOnScreen: row.refreshNewsOnScreen === true && news.length > 0 };
}

export async function readApprovalProjection(path: string | undefined): Promise<Approval[] | null> {
  if (!path) return [];
  try {
    const row = object(await readResearchFile(path, 256 * 1024));
    if (row.version !== 1) return null;
    return limited(row.spotApprovals ?? [], 24, parseApproval);
  } catch { return null; }
}

interface Settings {
  interactive: boolean;
  market: MarketReader;
  catalogue: Catalogue;
  news?: readonly NewsSource[];
  dataset?: readonly ReplayDataset[];
  replayReceipts?: string;
  approvals?: readonly Approval[];
  approvalProjection?: readonly Approval[] | null;
  paperReviews?: readonly PaperReview[];
  validation?: Awaited<ReturnType<typeof loadValidation>>;
  shadow?: ShadowResearchSession;
  patternShadow?: PatternShadowSession;
  timeline?: (items: readonly PaperDecisionCapture[]) => void;
  guardedSpot?: boolean;
  guardedIntegrated?: ReadonlySet<BinanceInstrumentId>;
  guardedOpenPositions?: () => readonly BinanceInstrumentId[];
  continuous?: { open: () => readonly BinanceInstrumentId[]; signal?: () => AbortSignal | undefined;
    experimental?: boolean; structureEntries?: boolean; storage?: EngineDatabase; timeline?: (items: readonly PaperDecisionCapture[]) => void };
  guardedSessionRunning?: () => boolean;
  allowRemoteNews?: boolean;
  refreshNewsOnScreen?: boolean;
  instrumentAllowed?: (id: BinanceInstrumentId) => boolean;
  newsSourceAllowed?: (id: string) => boolean;
  strategyAllowed?: (key: string) => boolean;
  prioritized?: () => readonly BinanceInstrumentId[];
  clock?: () => number;
  futuresFee?: FuturesFeeResolver;
  futuresFundingInterval?: (symbol: string, now: number) => number | undefined;
  surgeThresholdsPercent?: readonly number[];
  fastVolumeResearch?: boolean;
  patternResearch?: boolean;
  experimentalExits?: string;
  experimentalRR?: import("./structure-entry.js").ExperimentalRR;
}

export class ResearchWorkspace {
  private readonly shutdown = new AbortController();
  private readonly news;
  private readonly clock;
  private readonly frames = new Map<string, StrategyFrame>();
  private readonly frameEvidence = new Map<string, { timeframes: readonly PriceActionEvidence[]; bookAt: number | null;
    structure: ReturnType<typeof structureContext>; smc: ReturnType<typeof captureSmc>; derivatives: MarketIntelligence["derivatives"] }>();
  private readonly results: ResearchRun[] = [];
  private readonly signals = new Map<string, ResearchSignal>();
  private readonly invalidated = new Map<string, number>();
  private readonly awaitingSelection = new Map<string, ResearchSignal>();
  private readonly revisits = new Map<BinanceInstrumentId, number>();
  private latestScreen: ResearchWorkspaceView["screen"] = null;
  private scanner?: ResearchScannerProgress;
  private page = 1;
  private checked = 0;
  private eligible = 0;
  private queue: BinanceInstrumentId[] = [];
  private researchWork?: Promise<void>;
  private screenWork?: Promise<void>;
  private newsWork?: Promise<void>;
  private run: ResearchRun | null = null;
  private job?: AbortController;
  private nextJob = 1;
  private lastNewsRefresh = -Infinity;
  private lastScreen = -Infinity;
  private priorityCursor = 0;
  private guardedScreenTurn = 0;
  private screenRound = 0;
  private heldDetailCursor = 0;
  private idleDetailCursor = 0;
  private activityCursor = 0;

  private readonly patternFrames: import("./top-down-patterns.js").PatternFrameCache = new Map();
  private frameGeneration = 0;
  private continuations = new Map<string, string>();

  constructor(private readonly settings: Settings) {
    this.news = new NewsEvidence(settings.news ?? [], undefined, settings.newsSourceAllowed, settings.continuous?.storage);
    this.clock = settings.clock ?? Date.now;
  }

  private available(): void {
    this.shutdown.signal.throwIfAborted();
    if (!this.settings.interactive) throw new Error("Research actions are disabled in read-only preview.");
  }

  private experimentalFrames(detail: MarketIntelligence, minutes: MarketCandles | undefined, at: number,
      contexts: readonly PriceActionEvidence[], patterns?: TopDownResearch) {
    const five = this.settings.market.cachedFive ? this.settings.market.cachedFive(detail.id, at) :
      this.settings.market.cachedPatternSeries?.(detail.id, at).find(s => s.interval === "5m");
    const primary = priceAction(detail.id, detail.series, at);
    const evidence = primary ? [primary, ...contexts] : contexts;
    return [minutes, minutes && threeMinuteSeries(minutes, at), five].flatMap(series => {
      if (!series || series.freshness !== "fresh" || series.source === "demo" ||
          detail.book.observedAt === null || detail.book.observedAt < marketCandleStart(at, series.interval)) return [];
      const row = { ...detail, series, regime: classifyMarketRegime(detail.id, series.interval, series.indicators, at),
        structure: summarizeMarketStructure(detail.id, series, at) };
      return this.observe(row, true, evidence.filter(c => c.interval !== series.interval), minutes, true, patterns);
    });
  }

  private fastDetail(detail: MarketIntelligence, minute: MarketCandles | undefined, at: number): MarketIntelligence | null {
    if (!this.settings.fastVolumeResearch || !this.settings.continuous?.experimental ||
        !this.settings.continuous.structureEntries || !minute || minute.freshness !== "fresh") return null;
    return { ...detail, series: minute, regime: classifyMarketRegime(detail.id, "1m", minute.indicators, at),
      structure: summarizeMarketStructure(detail.id, minute, at) };
  }

  observe(detail: MarketIntelligence, forScreen = false, contexts: readonly PriceActionEvidence[] = [], minute?: MarketCandles,
    fast = false, patternEvidence?: TopDownResearch): ResearchSignal[] {
    const at = this.clock();
    if (!this.instrumentAllowed(detail.id)) return [];
    const continuous = this.settings.continuous;
    if (!fast && (!continuous || forScreen)) this.news.observe(detail, at);
    if (!fast && continuous && forScreen && minute && detail.series.interval !== "1m") this.news.observe({ id: detail.id, series: minute }, at);
    const primary = continuous && priceAction(detail.id, detail.series, at);
    const evidence = primary ? [primary, ...contexts] : contexts;
    const decisionNews = continuous ? this.news.forDecision(detail.id, at) : this.news.history();
    const frame = strategyFrame(detail, at, decisionNews);
    const minutes = detail.series.interval === "1m" ? detail.series : minute ?? this.settings.market.cachedMinute?.(detail.id, at);
    const minuteAction = continuous?.structureEntries && minutes && !evidence.some(({ interval }) => interval === "1m")
      ? priceAction(detail.id, minutes, at) : null;
    const targetEvidence = minuteAction ? [...evidence, minuteAction] : evidence;
    const expanded = continuous?.structureEntries ? { threeMinute: threeMinuteSwings(minutes, at) } : undefined;
    if (!fast && continuous?.structureEntries && forScreen) this.settings.market.observeActivity?.(detail.id, minutes, detail.book, at);
    const lane = this.settings.experimentalRR && fast ? shortIntervals.find(i => i === detail.series.interval) : undefined;
    const surge = detail.series.source !== "demo" && detail.id.endsWith("USDT") &&
      this.settings.strategyAllowed?.(lane ? "momentum@1" : `${MOMENTUM_SURGE_STRATEGY}@1`) !== false ? assessMomentumSurge(minutes, detail.book, at,
        fast ? undefined : this.settings.surgeThresholdsPercent, fast || continuous?.structureEntries, fast, lane) : undefined;
    if (frame && lane) frame.fastVolume = true;
    if (frame && surge) {
      frame.fastVolume = fast;
      frame.surge = surge.evidence;
    }
    if (frame && continuous) {
      const higher = evidence.filter((item) => item.interval === "1d" || item.interval === "4h" || item.interval === "1h");
      frame.higherObserved = higher.length > 0;
      const vote = (direction: PriceActionEvidence["direction"]) => higher.filter((item) => item.direction === direction).length;
      const bull = vote("bullish"), bear = vote("bearish");
      frame.higherDirection = bull >= 2 && bull > bear ? "bullish" : bear >= 2 && bear > bull ? "bearish" : null;
      frame.higher = bull && bear ? "mixed" : frame.higherDirection ? "aligned" : "unavailable";
    }
    const context = structureContext(detail, frame);
    const instrument = this.settings.catalogue.find(detail.id, at);
    const usdm = instrument?.product === "usdm";
    const futuresCosts = usdm && instrument ? {
      fee: this.settings.futuresFee?.(instrument.symbol, at) ?? null,
      fundingInterval: this.settings.futuresFundingInterval?.(instrument.symbol, at),
    } : undefined;
    const feeKey = futuresCosts?.fee && futuresFeeIdentity(futuresCosts.fee);
    const screening = continuous?.experimental && continuous.structureEntries && forScreen &&
      !continuous.open().includes(detail.id);
    const rates = usdm ? futuresCosts?.fee ? { buy: futuresCosts.fee.taker, sell: futuresCosts.fee.taker } : undefined :
      instrument?.fee ? { buy: instrument.fee.buyTaker, sell: instrument.fee.sellTaker } : undefined;
    const room = screening ? profitRoom(minutes, detail.book, at, rates) : null;
    const ratio = continuous?.experimental && continuous.structureEntries ? this.settings.experimentalRR : undefined;
    if (ratio && frame) {
      frame.experiment = experimentalSetups(frame, detail, patternEvidence);
      if (lane || frame.experiment["trend-following"]) frame.validUntil = Math.min(frame.validUntil, marketCandleStart(at, "1m", 1));
    }
    const key = `${detail.id}/${detail.series.interval}`;
    if (forScreen) {
      this.frames.delete(key);
      this.frameEvidence.delete(key);
      if (frame && detail.series.source !== "demo") {
        this.frames.set(key, frame);
        this.frameEvidence.set(key, { timeframes: evidence.slice(0, 6), bookAt: detail.book.observedAt, structure: context,
          smc: captureSmc(detail, frame),
          derivatives: detail.derivatives && detail.derivatives.observedAt <= at && at - detail.derivatives.observedAt < 60_000 ? detail.derivatives : undefined });
        if (this.frames.size > (this.settings.experimentalRR ? 48 : windowLimit)) this.removeOldestFrame();
      }
    }
    const results = [...this.results].reverse();
    const outcomes: PaperDecisionCapture[] = [];
    const decisions = (ratio ? Object.keys(experimentNames) as Variant[] : fast ? [MOMENTUM_SURGE_STRATEGY] as const : RESEARCH_STRATEGIES).map((id) => {
      if (this.settings.strategyAllowed?.(`${id}@1`) === false) {
        return { ...evaluateStrategy(id, detail.id, detail.series.interval, at, null), reason: "Operator policy disables this strategy." };
      }
      const result = results.find((row) => row.instrumentId === detail.id && row.interval === detail.series.interval &&
        row.strategyId === id && row.version === "1" && row.state === "completed" && row.source === "recorded" &&
        (row.folds.at(-1)?.through ?? Infinity) <= at && detail.series.source !== "demo" &&
        (!usdm || row.futuresFee && feeKey === futuresFeeIdentity(row.futuresFee)));
      let decision = evaluateStrategy(id, detail.id, detail.series.interval, at, frame,
        ratio || result?.outOfSample?.unresolved ? undefined : result?.directions ?? undefined);
      if (lane && id === "momentum" && decision.decision === "abstain" && frame && surge && !frame.surge?.long.setup && !frame.surge?.short.setup)
        decision = { ...decision, reason: surge?.missing ? surgeMissingReason(surge.missing) : frame.surge?.long.reason + " / " + frame.surge?.short.reason };
      if (id === MOMENTUM_SURGE_STRATEGY && surge?.missing) decision = { ...decision, reason: surgeMissingReason(surge.missing) };
      const model = ratio && exitModel(this.settings.experimentalExits, id);
      if (ratio) decision = { ...decision, reason: experimentNames[id as Variant] + (model ? " / " + model : "") + " RR " + ratio + " | " + decision.reason };
      if (ratio) decision.signalId = [detail.id, id + "@" + decision.version, ratio, model ?? "legacy", detail.series.interval, decision.confirmedAt, at].join("/");
      const technical = decision;
      const guidance = [];
      if (id !== MOMENTUM_SURGE_STRATEGY && continuous?.experimental && !continuous.structureEntries && primary && frame && decision.entry && decision.stop && decision.side && decision.side !== "SELL") {
        const long = decision.side !== "SHORT";
        const entry = new Decimal(decision.entry);
        const tick = instrument?.rules.priceTick;
        const buffer = frame.price.mul(frame.atrBps).div(20_000);
        if (tick && buffer.gt(0)) {
          const raw = long ? new Decimal(primary.support).minus(buffer) : new Decimal(primary.resistance).plus(buffer);
          const ratio = raw.div(tick);
          const stop = (long ? ratio.floor() : ratio.ceil()).mul(tick);
          if (stop.gt(0) && (long ? stop.gt(decision.stop) && frame.book.bid.gt(stop) : stop.lt(decision.stop) && frame.book.ask.lt(stop))) {
            decision = { ...decision, stop: stop.toFixed() };
            guidance.push(`15m structural invalidation ${stop.toFixed()}`);
          }
        }
        guidance.push(`15m entry band ${entry.mul(long ? "0.9997" : "1").toFixed()}–${entry.mul(long ? "1" : "1.0003").toFixed()}`);
      }
      if (continuous?.structureEntries) {
        decision = structuralEntry(decision, frame, targetEvidence, detail.structure, instrument?.rules.priceTick ?? null,
          { ...expanded, exitModel: model, invalidation: frame?.experiment?.[id as Variant]?.invalidation });
        const previous = this.signals.get(this.signalKey(detail.id, id, fast, detail.series.interval));
        if (forScreen && frame && previous?.entryPolicy && previous.entry && previous.confirmedAt !== null && !this.entryInvalidated(previous) &&
            previous.confirmedAt === decision.confirmedAt && previous.at <= at) {
          const short = previous.side === "SHORT";
          const quote = short ? frame.book.bid : frame.book.ask;
          const live = (previous.expiresAt ?? 0) > at;
          const sign = short ? -1 : 1;
          // An expired cap cannot invalidate a fresh quote inside the same confirmed price band.
          const exceedsLiveCap = live && breachesEntryLimit(fast ? stressedEntryPrice(quote, sign) : quote, new Decimal(previous.entry), sign);
          if (exceedsLiveCap || !insideEntryBand(previous, quote)) {
            this.invalidateConfirmation(detail.id, id, previous.confirmedAt, at, fast, detail.series.interval);
          }
        }
        if (decision.entryPolicy && this.entryInvalidated(decision)) {
          decision = { ...decision, decision: "abstain", side: null, entry: null, stop: null, target: null, rank: null,
            expectedNet: null, entryPolicy: undefined, reason: "Prior setup invalidated. Awaiting an independent closed-candle confirmation." };
        }
        if (decision.entryPolicy) guidance.push(`${decision.entryPolicy.targetSource} · Volatility-buffered target ${decision.target}`);
      }
      let analysis = explainSetup(decision, frame, detail, instrument, continuous ?
        [...guidance, ...evidence.map(describePriceAction), ...context].slice(0, 8) : context, futuresCosts);
      const priced = { ...decision, analysis };
      const blocked = screening && decision.entryPolicy && decision.decision === "conditional" && decision.side !== "SELL"
        ? room ? room.reject(decision, ratio) : "Profit screen requires fresh closed activity, turnover, fees and two-sided executable depth." : null;
      if (blocked || decision.entryPolicy && (!analysis.economics || !credibleStructuralReward(new Decimal(analysis.economics.targetNet), new Decimal(analysis.economics.stopRisk), ratio))) {
        decision = { ...decision, decision: "abstain", side: null, entry: null, stop: null, target: null, rank: null, expectedNet: null,
          reason: blocked ?? "Structural target lacks credible net reward after estimated costs." };
        analysis = explainSetup(decision, frame, detail, instrument, [...guidance, ...context].slice(0, 8), futuresCosts);
      }
      const expiresAt = frame && Math.min(frame.validUntil, decision.expiresAt ?? Infinity, analysis.economics?.futuresFee?.expiresAt ?? Infinity);
      const ranked = !usdm || analysis.economics && new Decimal(analysis.economics.targetNet).gt(0);
      const evaluated = { ...decision, ...(!ranked && { rank: null, expectedNet: null }), ...(expiresAt && { expiresAt }), analysis };
      if (forScreen && continuous?.experimental && detail.series.source !== "demo" && !(ratio && continuous.open().includes(detail.id))) {
        const key = this.signalKey(detail.id, id, fast, detail.series.interval);
        this.finishPreAdmission(key, at, "superseded", "A newer evaluation replaced this setup before executor selection.", outcomes);
        if (technical.decision !== "conditional") return evaluated;
        if (technical.side === "SELL" && detail.id.startsWith("binance:spot:")) {
          outcomes.push(preAdmission(technical, at, "inventory-only", "Spot SELL is an inventory exit and cannot open a position."));
        } else {
          const reason = evaluated.decision !== "conditional" ? evaluated.reason : continuous.open().includes(detail.id)
            ? "Existing position is in management scope." : !this.isEligible(detail.id)
              ? "Instrument is ineligible for guarded entries." : this.guardedEntryBlocker(evaluated, frame, at);
          if (reason) outcomes.push(preAdmission({ ...technical, entry: null, stop: null, target: null, ...(priced.entryPolicy && priced.side ? priced : {}), expiresAt: evaluated.expiresAt }, at, "screen-blocked", reason));
          else {
            outcomes.push(preAdmission(evaluated, at, "eligible", "Research setup eligible for executor selection."));
            this.awaitingSelection.set(key, evaluated);
            if (evaluated.expiresAt) this.scheduleRevisit(detail.id, evaluated.expiresAt);
          }
        }
      }
      return evaluated;
    });
    if (forScreen && continuous?.timeline && detail.series.source !== "demo") {
      const news = decisionNews.map(({ id, reactions }) => ({ id, observedHorizons: reactions?.map(({ minutes }) => minutes) ?? [] }));
      const research = patternEvidence ?? (!fast ? this.patternEvidence(detail, minutes, at) : undefined);
      if (research && !fast) continuous.timeline([{ kind: "screen", at, instrument: detail.id, timeframe: detail.series.interval,
        summary: "Top-down chart, candle and SMC evidence for pattern research.", detail: { mode: research.mode, missing: research.missing,
          frames: research.frames.map((row) => ({ interval: row.interval, confirmedAt: row.confirmedAt, ohlc: row.ohlc, regime: row.regime,
            direction: row.direction, swings: [row.highs, row.lows], liquidity: [row.liquidity.buySide?.lower, row.liquidity.sellSide?.upper],
            patterns: row.patterns.slice(0, 2).map(({ name, direction, state, confirmedAt, level, invalidation }) =>
              ({ name, direction, state, confirmedAt, level, invalidation })),
            candles: row.candles.slice(0, 2), setups: row.setups.slice(0, 2).map(({ model, direction, state, confirmedAt, invalidation, failedBreaker }) =>
              ({ model, direction, state, confirmedAt, invalidation, failedBreaker })) })) },
        repeatKey: research.frames.map(({ interval, confirmedAt }) => [interval, confirmedAt]) }]);
      const items: PaperDecisionCapture[] = decisions.map((decision) => ({ kind: "strategy", at,
        instrument: detail.id, strategy: `${decision.strategyId}@${decision.version}`, timeframe: decision.interval,
        summary: `${decision.decision}: ${decision.reason}`,
        detail: { decision, ...(ratio && { experimentalRR: ratio, exitModel: exitModel(this.settings.experimentalExits, decision.strategyId), variant: experimentNames[decision.strategyId as Variant] }), timeframeContext: evidence.map(describePriceAction), news,
          ...(research && decision.side && { patternResearchSupports: patternSupport(research,
            decision.side === "BUY" || decision.side === "LONG" ? "bullish" : "bearish", decision.strategyId) }),
          frame: frame && { close: frame.price, ema: frame.ema, regime: frame.regime, bias: frame.higherDirection,
            structure: frame.structure, smc: frame.smcEvidence, book: frame.book } },
        repeatKey: [decision.side && decision.signalId, decision.confirmedAt, decision.decision, decision.side, decision.reason, decision.entry, decision.stop, decision.target,
          decision.context, decision.analysis, news] }));
      for (const event of decisionNews) items.push({ kind: "news", at, instrument: detail.id, timeframe: detail.series.interval,
        summary: event.title, detail: event, repeatKey: [event.id, event.reactions] });
      continuous.timeline([...items, ...outcomes]);
    }
    return decisions;
  }

  private patternEvidence(detail: MarketIntelligence, minutes: MarketCandles | undefined, at: number) {
    if (!this.settings.continuous?.experimental || !(this.settings.patternResearch || this.settings.continuous.structureEntries) || !this.settings.continuous.timeline ||
        detail.series.source === "demo") return undefined;
    const series = new Map(this.settings.market.cachedPatternSeries?.(detail.id, at).map(s => [s.interval, s]));
    if (minutes) series.set(minutes.interval, minutes);
    series.set(detail.series.interval, detail.series);
    if (this.patternFrames.size >= 12 && !this.patternFrames.has(detail.id))
      this.patternFrames.delete(this.patternFrames.keys().next().value!);
    return topDownPatterns(detail.id, [...series.values()], at, detail.book, this.patternFrames);
  }

  private current(id: BinanceInstrumentId, at: number, interval?: TerminalInterval) {
    const frame = interval ? this.frames.get(`${id}/${interval}`) : [...this.frames.values()].reverse()
      .find((item) => item.id === id && item.validUntil > at && item.at <= at);
    return frame && frame.validUntil > at && frame.at <= at ? { ...frame, at, news: relevantNews(this.settings.continuous ?
      this.news.forDecision(id, at) : this.news.history(), id, at) } : null;
  }

  private removeOldestFrame() {
    const key = this.frames.keys().next().value!;
    this.frames.delete(key);
    this.frameEvidence.delete(key);
  }

  entryEvidence(id: BinanceInstrumentId, interval: TerminalInterval, at: number, confirmedAt?: number) {
    const frame = this.current(id, at, interval);
    if (!frame || confirmedAt !== undefined && confirmedAt !== frame.confirmedAt && confirmedAt !== frame.surge?.confirmedAt) return null;
    const { news, ...technical } = frame;
    const context = this.frameEvidence.get(`${id}/${interval}`);
    return { technical, timeframes: context?.timeframes ?? [], structure: context?.structure ?? [],
      frameObservedAt: this.frames.get(`${id}/${interval}`)?.at ?? null, smc: context?.smc ?? null,
      bookAt: context?.bookAt ?? null, derivatives: context?.derivatives ?? null,
      news: news.map(({ id: eventId, title, source, url, publishedAt, availableAt, relevance, provenance, sentiment, uncertainty, reactions }) =>
        ({ id: eventId, title, source, url, publishedAt, availableAt, relevance, provenance, sentiment, uncertainty,
          reactions: reactions?.filter((item) => item.instrumentId === id && item.sampledAt <= at) })) };
  }

  positionGuidance(position: TerminalPosition, at: number): TerminalPosition {
    const { instrumentId } = position;
    const frame = this.frames.get(`${instrumentId}/${this.settings.continuous?.experimental ? "15m" : "1m"}`) ?? null;
    if (!frame || frame.validUntil <= at) return position;
    const guidance = reviewProtection(position, frame, this.settings.catalogue.find(instrumentId)?.rules.priceTick ?? null, at);
    return guidance ? { ...position, researchGuidance: guidance } : position;
  }

  positionStructure(position: TerminalPosition, interval: TerminalInterval, initialStop: string, at: number, strategy?: string) {
    const key = `${position.instrumentId}/${interval}`;
    const review = reviewPositionStructure(position, this.frames.get(key), this.frameEvidence.get(key)?.timeframes ?? [],
      this.settings.catalogue.find(position.instrumentId)?.rules.priceTick ?? null, initialStop, at);
    const model = strategy && this.settings.experimentalRR && exitModel(this.settings.experimentalExits, strategy);
    return model && model !== "ATR-Trail" ? { ...review, trail: null } : review;
  }

  approvedSpot(id: BinanceInstrumentId, at: number): { id: BinanceInstrumentId; interval: TerminalInterval; strategy: import("@arbix/shared-types").ResearchStrategyId;
    expiresAt: number; evidence: string; price: string; confirmedAt: number; structuralStop?: string; structuralTarget?: string;
    signalId?: string; fastEntryLimit?: string; reason?: string }[] {
    if (!this.hasSpotApproval(id, at)) return [];
    return (this.settings.approvals ?? []).flatMap((approval) => {
      if (approval.strategy === MOMENTUM_SURGE_STRATEGY || approval.id !== id || approval.expiresAt <= at ||
          this.settings.strategyAllowed?.(`${approval.strategy}@1`) === false) return [];
      const frame = this.current(id, at, approval.interval);
      const candidate = evaluateStrategy(approval.strategy, id, approval.interval, at, frame);
      return frame && candidate.side === "BUY" && candidate.entry && candidate.confirmedAt !== null
        ? [{ id: approval.id, interval: approval.interval, strategy: approval.strategy, expiresAt: Math.min(approval.expiresAt, frame.validUntil),
          evidence: approval.evidence, price: candidate.entry, confirmedAt: candidate.confirmedAt, reason: candidate.reason }] : [];
    });
  }

  approvedSpotInstruments(at: number): BinanceInstrumentId[] {
    return [...new Set((this.settings.approvals ?? []).filter((approval) => approval.strategy !== MOMENTUM_SURGE_STRATEGY && approval.expiresAt > at && this.isEligible(approval.id) &&
      this.settings.strategyAllowed?.(`${approval.strategy}@1`) !== false).map(({ id }) => id))];
  }

  guardedSpotEntries(id: BinanceInstrumentId, at: number): ReturnType<ResearchWorkspace["approvedSpot"]> {
    const scope = guardedSpotScope;
    if (!this.settings.guardedSpot || id !== scope.instrumentId || !this.isEligible(id)) return [];
    const frame = this.current(id, at, scope.interval);
    const candidate = evaluateStrategy(scope.strategy, id, scope.interval, at, frame);
    if (!frame || candidate.decision !== "conditional" || candidate.side !== "BUY" || !candidate.entry ||
        candidate.confirmedAt === null) return [];
    return [{ id, interval: scope.interval, strategy: scope.strategy, expiresAt: frame.validUntil,
      evidence: JSON.stringify({ reason: candidate.reason, candleThrough: frame.confirmedAt, rangeHigh: frame.rangeHigh,
        closedPrice: frame.price, relativeVolume: frame.volume, emaSlopeBps: frame.slope, regime: frame.regime,
        higher: frame.higher, atrBps: frame.atrBps, spreadBps: frame.book.spread, framedAt: frame.at }),
      price: candidate.entry, confirmedAt: candidate.confirmedAt, reason: candidate.reason }];
  }

  guardedSignal(id: BinanceInstrumentId, at: number, side?: "LONG" | "SHORT"): ResearchSignal | undefined {
    if ((!this.settings.guardedIntegrated?.has(id) && !this.settings.continuous?.experimental) || !this.isEligible(id)) return undefined;
    const primary = this.current(id, at, this.settings.continuous?.experimental ? "15m" : "1m");
    const minute = this.settings.fastVolumeResearch && this.settings.continuous?.experimental ? this.current(id, at, "1m") : undefined;
    let best: ResearchSignal | undefined;
    let bestNet = new Decimal(0);
    let bestScore = new Decimal(0);
    const structured = this.settings.continuous?.structureEntries;
    const candidates = this.settings.experimentalRR ? [primary, ...shortIntervals.map(i => this.current(id, at, i))]
      : [primary, ...(minute?.fastVolume ? [minute] : [])];
    for (const frame of candidates) {
      if (!frame || this.settings.continuous?.experimental && !frame.higherObserved) continue;
      for (const strategy of frame.experiment ? Object.keys(experimentNames) as Variant[] : frame.fastVolume ? [MOMENTUM_SURGE_STRATEGY] as const : structured ? RESEARCH_STRATEGIES : GUARDED_RESEARCH_STRATEGIES) {
        const signal = this.signals.get(this.signalKey(id, strategy, frame.fastVolume, frame.interval));
        if (!signal || signal.interval !== frame.interval || side && signal.side !== side || this.guardedEntryBlocker(signal, frame, at)) continue;
        const net = new Decimal(signal.analysis?.economics?.targetNet ?? 0);
        const score = structured ? new Decimal(signal.analysis?.economics?.rewardToRisk ?? 0) : net;
        if (net.gt(0) && (score.gt(bestScore) || score.eq(bestScore) && net.gt(bestNet))) {
          bestNet = net; bestScore = score; best = signal;
        }
      }
    }
    return best;
  }

  private guardedEntryBlocker(signal: ResearchSignal, frame: StrategyFrame | null, at: number): string | null {
    const { strategyId, instrumentId } = signal;
    const structured = this.settings.continuous?.structureEntries;
    if (!frame || this.settings.continuous?.experimental && !frame.higherObserved) return "Fresh higher-timeframe context is unavailable.";
    const confirmation = structured && strategyId === MOMENTUM_SURGE_STRATEGY ? frame.surge?.confirmedAt : frame.confirmedAt;
    if (signal.decision !== "conditional" || signal.confirmedAt !== confirmation || !signal.entry ||
        structured && (!signal.entryPolicy || frame.confirmedAt !== marketCandleStart(at, frame.interval) ||
          confirmation !== marketCandleStart(at, strategyId === MOMENTUM_SURGE_STRATEGY ? "1m" : frame.interval))) {
      return "No current confirmed structural entry.";
    }
    if (!signal.expiresAt || signal.expiresAt <= at || signal.at > at) return "Entry evidence is expired or unavailable.";
    if (structured && this.entryInvalidated(signal)) return "Prior setup invalidated. Awaiting an independent closed-candle confirmation.";
    if (signal.analysis?.source !== "recorded") return "Recorded market evidence is unavailable.";
    if (this.settings.strategyAllowed?.(`${strategyId}@1`) === false) return "Operator policy disables this strategy.";
    if (instrumentId.startsWith("binance:spot:") ? signal.side !== "BUY" : signal.side !== "LONG" && signal.side !== "SHORT") {
      return "The signal side cannot open a position in this product.";
    }
    if (invalidatesNews(frame, signal.side === "SHORT" ? -1 : 1)) return "Verified adverse news blocks this direction.";
    return new Decimal(signal.analysis.economics?.targetNet ?? 0).gt(0) ? null : "Positive fee-adjusted entry economics are unavailable.";
  }

  private finishPreAdmission(key: string, at: number, outcome: PreAdmissionOutcome, reason: string, batch?: PaperDecisionCapture[]) {
    const signal = this.awaitingSelection.get(key);
    if (!signal) return;
    this.awaitingSelection.delete(key);
    const event = outcome === "superseded" && (signal.expiresAt ?? 0) <= at ?
      preAdmission(signal, at, "expired", "Setup expired before executor selection.") : preAdmission(signal, at, outcome, reason);
    if (batch) batch.push(event);
    else this.settings.continuous?.timeline?.([event]);
  }

  private scheduleRevisit(id: BinanceInstrumentId, due: number, replace = false) {
    this.revisits.set(id, replace ? due : Math.min(due, this.revisits.get(id) ?? due));
    if (this.revisits.size > revisitLimit) this.revisits.delete(this.revisits.keys().next().value!);
  }

  private dueRevisit(at: number, open: readonly BinanceInstrumentId[]) {
    let earliest: [BinanceInstrumentId, number] | undefined;
    for (const [id, due] of this.revisits) {
      if (at - due >= revisitWait || !this.isEligible(id)) this.revisits.delete(id);
      else if (at >= due && !open.includes(id) && (!earliest || due < earliest[1])) earliest = [id, due];
    }
    return earliest?.[0];
  }

  guardedExecutionSignal(id: BinanceInstrumentId, at: number): ResearchSignal | undefined {
    const signal = this.guardedSignal(id, at);
    if (signal) this.finishPreAdmission(this.signalKey(id, signal.strategyId, signal.entryPolicy?.version === "fast-volume-v1", signal.interval),
      at, "executor-selected", "Setup selected for execution checks.");
    return signal;
  }

  private entryInvalidated(signal: ResearchSignal): boolean {
    return signal.confirmedAt !== null && signal.confirmedAt <= (this.invalidated.get(
      this.signalKey(signal.instrumentId, signal.strategyId, signal.entryPolicy?.version === "fast-volume-v1", signal.interval)) ?? -Infinity);
  }

  private signalKey(id: BinanceInstrumentId, strategy: ResearchStrategyId, fast = false, interval?: TerminalInterval) {
    if (this.settings.experimentalRR) return [id, strategy, interval ?? "15m"].join(":");
    return `${id}:${strategy}${fast ? ":fast" : ""}`;
  }

  invalidateGuardedEntry(input: Pick<GuardedEntryQuote, "id" | "strategy" | "confirmedAt" | "at"> & { interval?: TerminalInterval }): void {
    const { id, strategy, confirmedAt, at } = input;
    const fast = input.interval === "1m" && !!this.settings.fastVolumeResearch && !!this.settings.continuous?.experimental;
    const key = this.signalKey(id, strategy, fast, input.interval);
    const signal = this.signals.get(key);
    if (!signal?.entryPolicy || signal.confirmedAt !== confirmedAt || signal.at > at || (signal.expiresAt ?? 0) <= at) return;
    this.invalidateConfirmation(id, strategy, confirmedAt, at, fast, input.interval);
  }

  private invalidateConfirmation(id: BinanceInstrumentId, strategy: ResearchStrategyId, confirmedAt: number, at: number, fast = false, timeframe?: TerminalInterval): void {
    for (const [scope, through] of this.invalidated) {
      if (through < marketCandleStart(at, this.settings.experimentalRR ? scope.split(":").at(-1) as TerminalInterval : scope.endsWith(":fast") || scope.endsWith(`:${MOMENTUM_SURGE_STRATEGY}`) ? "1m" : "15m")) this.invalidated.delete(scope);
    }
    const key = this.signalKey(id, strategy, fast, timeframe);
    this.invalidated.set(key, confirmedAt);
    this.finishPreAdmission(key, at, "invalidated", "Setup invalidated before executor selection. A new closed-candle confirmation is required.");
    if (this.settings.continuous?.experimental) {
      const interval = this.settings.experimentalRR && timeframe ? timeframe : fast || strategy === MOMENTUM_SURGE_STRATEGY ? "1m" : "15m";
      this.scheduleRevisit(id, marketCandleStart(confirmedAt, interval, 1), true);
    }
  }

  integratedSpotEntries(id: BinanceInstrumentId, at: number): ReturnType<ResearchWorkspace["approvedSpot"]> {
    const signal = this.guardedExecutionSignal(id, at);
    if (!signal || signal.side !== "BUY" || !signal.entry || !signal.expiresAt || !signal.confirmedAt) return [];
    return [{ id, signalId: signal.signalId, interval: signal.interval, strategy: signal.strategyId, expiresAt: signal.expiresAt,
      ...(this.settings.continuous?.experimental && signal.stop && { structuralStop: signal.stop }),
      ...(signal.entryPolicy && signal.target && { structuralTarget: signal.target }),
      ...(signal.entryPolicy?.version === "fast-volume-v1" && { fastEntryLimit: signal.entry }),
      evidence: JSON.stringify({ signalId: signal.signalId, reason: signal.reason, economics: signal.analysis?.economics, framedAt: signal.at,
        confirmedAt: signal.confirmedAt, entryPolicy: signal.entryPolicy, context: signal.analysis?.structure }),
      price: signal.entry, confirmedAt: signal.confirmedAt, reason: signal.reason }];
  }

  validateGuardedEntry(quote: GuardedEntryQuote): string | null {
    const { id, at, side, strategy, confirmedAt, target, observedAt, bids, asks, quantity, price } = quote;
    const signal = this.guardedSignal(id, at);
    const frame = signal && this.current(id, at, signal.interval);
    if (!signal?.entryPolicy || !frame || quote.interval && signal.interval !== quote.interval || signal.side !== side || signal.strategyId !== strategy ||
        signal.confirmedAt !== confirmedAt || signal.target !== target) return "Confirmed structure or direction changed before admission.";
    const invalidate = () => this.invalidateGuardedEntry({ ...quote, interval: signal.interval });
    const book = summarizeBook({ bids, asks, updateId: 0 }, observedAt, at, "live", quantity);
    if (book.freshness !== "fresh" || book.liquidity !== "sufficient") return "Executable entry or exit depth is unavailable.";
    const tickValue = this.settings.catalogue.find(id, at)?.rules.priceTick;
    const tick = new Decimal(tickValue ?? 0);
    if (!entryBookOnTick(bids, tick) || !entryBookOnTick(asks, tick)) return "Executable depth is off the current exchange price tick.";
    const sign = side === "SHORT" ? -1 : 1;
    const best = new Decimal(sign === -1 ? book.bestBid! : book.bestAsk!);
    const limit = new Decimal(signal.entry!);
    if (breachesEntryLimit(best, limit, sign) || breachesEntryLimit(price, limit, sign)) {
      invalidate();
      return "Executable entry exceeded its confirmed limit. Awaiting an independent setup.";
    }
    if (signal.entryPolicy.version === "fast-volume-v1" &&
        (!signal.entryPolicy.quote || breachesEntryLimit(stressedEntryPrice(price, sign), limit, sign))) {
      invalidate();
      return "Stressed executable VWAP exceeds the fast entry limit.";
    }
    if (!insideEntryBand(signal, price) || !insideEntryBand(signal, new Decimal(side === "SHORT" ? book.bestBid! : book.bestAsk!))) {
      invalidate();
      return "Executable entry has drifted outside its confirmed price band.";
    }
    const current = { ...frame, book: { bid: new Decimal(book.bestBid!), ask: new Decimal(book.bestAsk!), spread: new Decimal(book.spreadBps!),
      imbalance: new Decimal(book.imbalance!), bidDepth: new Decimal(book.bidDepth!), askDepth: new Decimal(book.askDepth!) } };
    if (frame.experiment && frame.fastVolume && strategy === "momentum") {
      const interval = shortIntervals.find(i => i === frame.interval);
      const direction = side === "SHORT" ? "short" : "long";
      current.surge = assessMomentumSurge(this.settings.market.cachedMinute?.(id, at), book, at, undefined, true, true, interval).evidence;
      if (!interval || current.surge?.[direction].setup !== "continuation" ||
          current.surge[direction].boundary !== frame.surge?.[direction].boundary ||
          current.surge.confirmedAt !== frame.surge?.confirmedAt) {
        invalidate();
        return "Current executable depth no longer confirms the high-volume continuation.";
      }
    }
    if (strategy === MOMENTUM_SURGE_STRATEGY) {
      const minute = this.settings.market.cachedMinute?.(id, at);
      current.surge = frame.fastVolume ? fastVolumeSurge(minute, book, at)
        : momentumSurge(minute, book, at, this.settings.surgeThresholdsPercent, true);
      const direction = side === "SHORT" ? "short" : "long";
      if (!current.surge || current.surge[direction].setup !== frame.surge?.[direction].setup ||
          current.surge[direction].boundary !== frame.surge?.[direction].boundary) {
        invalidate();
        return "Live depth no longer confirms the surge setup.";
      }
    }
    const decision = evaluateStrategy(strategy, id, signal.interval, at, current);
    if (decision.side === side && decision.confirmedAt === confirmedAt) return null;
    invalidate();
    return "Live directional confirmation failed before admission.";
  }

  activeMarkets(product: "spot" | "usdm", at: number) {
    return this.activityRanks(product, at).map(({ id }) => id);
  }

  private activityRanks(product: "spot" | "usdm", at: number) {
    if (!this.settings.continuous?.structureEntries) return [];
    const rows = this.settings.market.activeMarkets?.(product, at, (id) => this.isEligible(id)) ?? [];
    return rows;
  }

  shortlist(product: "spot" | "usdm", at: number) {
    const ids = [...new Set([...this.signals.values()].filter(({ instrumentId }) => instrumentId.startsWith(`binance:${product}:`)).map(({ instrumentId }) => instrumentId))];
    const sides = product === "usdm" && this.settings.continuous?.experimental ? ["LONG", "SHORT"] as const : [undefined];
    const ranked = ids.flatMap((id) => sides.flatMap(side => {
      const signal = this.settings.continuous?.experimental ? this.guardedSignal(id, at, side) : this.approvedSpot(id, at)[0] &&
        [...this.signals.values()].find((value) => value.instrumentId === id && value.side === "BUY" && value.decision === "conditional" && (value.expiresAt ?? 0) > at);
      return signal ? [{ id, signal, directionRank: 0, net: new Decimal(signal.analysis?.economics?.targetNet ?? 0),
        quality: new Decimal(signal.entryPolicy ? signal.analysis?.economics?.rewardToRisk ?? 0 : 0) }] : [];
    })).filter(({ net }) => net.gt(0)).sort((a, b) => b.quality.cmp(a.quality) || b.net.cmp(a.net) || a.id.localeCompare(b.id));
    const directionRanks = new Map<ResearchSignal["side"], number>();
    for (const row of ranked) {
      const rank = (directionRanks.get(row.signal.side) ?? 0) + 1;
      directionRanks.set(row.signal.side, rank);
      row.directionRank = rank;
    }
    this.settings.continuous?.timeline?.(ranked.map(({ id, signal, directionRank }, index) => ({ kind: "shortlist", at, instrument: id,
      strategy: `${signal.strategyId}@${signal.version}`, timeframe: signal.interval, summary: `Shortlisted at rank ${index + 1}.`,
      detail: { rank: index + 1, directionRank, signal }, repeatKey: [signal.side, directionRank, signal.confirmedAt, signal.entry, signal.stop, signal.target, index] })));
    return [...new Set(ranked.map(({ id }) => id))];
  }

  managesSpot(id: BinanceInstrumentId): boolean {
    return this.settings.approvals?.some((item) => item.id === id) ?? false;
  }

  hasSpotApproval(id: BinanceInstrumentId, now: number): boolean {
    return this.isEligible(id) && (this.settings.approvals?.some((item) => item.strategy !== MOMENTUM_SURGE_STRATEGY && item.id === id && item.expiresAt > now) ?? false);
  }

  private reviewed(id: BinanceInstrumentId, now: number) {
    return !this.settings.experimentalRR || !id.startsWith("binance:usdm:") ||
      this.settings.futuresFundingInterval?.(id.split(":")[2]!, now) !== undefined;
  }

  isEligible(id: BinanceInstrumentId): boolean {
    const now = this.clock();
    const instrument = this.settings.catalogue.find(id, now);
    return this.reviewed(id, now) && this.instrumentAllowed(id) && instrument?.quoteAsset === "USDT" && this.settings.catalogue.isEligible(id, now) &&
      (instrument.product !== "usdm" || instrument.marginAsset === "USDT" && instrument.contractType === "PERPETUAL" &&
        usableFuturesFee(this.settings.futuresFee?.(instrument.symbol, now), instrument.symbol, now));
  }

  instrumentAllowed(id: BinanceInstrumentId): boolean { return this.settings.instrumentAllowed?.(id) ?? true; }
  newsSources() { return (this.settings.news ?? []).map(({ id, publisher }) => ({ id, publisher })); }

  startScannerSession(): void {
    if (!this.settings.continuous) return;
    this.scanner = { pass: null, cycleStartedAt: null, lastCycleAt: null, lastErrorAt: null, lastAnalysisAt: null,
      unavailableDetails: 0, strategies: RESEARCH_STRATEGIES.map((id) => ({ id, evaluated: 0, conditional: 0, latest: null })),
      abstentions: [], otherAbstentions: 0 };
  }

  private recordScannerDecisions(scanner: ResearchScannerProgress, decisions: readonly ResearchSignal[]): void {
    for (const { strategyId, instrumentId, interval, decision, at, reason } of decisions) {
      const strategy = scanner.strategies[RESEARCH_STRATEGIES.indexOf(strategyId)]!;
      strategy.evaluated++;
      strategy.latest = { instrumentId, interval, decision, at, reason };
      scanner.lastAnalysisAt = at;
      if (decision === "conditional") { strategy.conditional++; continue; }
      const existing = scanner.abstentions.find((row) => row.reason === reason);
      if (existing) existing.count++;
      else if (scanner.abstentions.length < RESEARCH_SCANNER_REASON_LIMIT) scanner.abstentions.push({ reason, count: 1 });
      else scanner.otherAbstentions++;
    }
  }

  clearSessionFrames(): void {
    this.frameGeneration++;
    this.frames.clear();
    this.frameEvidence.clear();
    this.continuations.clear();
    for (const key of this.awaitingSelection.keys()) this.finishPreAdmission(key, this.clock(), "invalidated", "Session evidence cleared before selection.");
    this.revisits.clear();

    this.guardedScreenTurn = 0;
    this.heldDetailCursor = 0;
    this.idleDetailCursor = 0;
    this.activityCursor = 0;
  }

  catalogueRefreshed(): void {
    this.clearSessionFrames();
    this.page = 1;
    this.checked = 0;
    this.queue = [];
    this.signals.clear();
    this.latestScreen = null;
  }

  paperDecision(key: string, id: BinanceInstrumentId, side: "LONG" | "SHORT", at: number, entered = false,
    interval: TerminalInterval = "1m"): ResearchSignal | "hold" | "exit" | "unavailable" {
    if (!entered && (!this.isEligible(id) || this.settings.strategyAllowed?.(key) === false)) return "unavailable";
    const name = (entered && this.settings.continuous?.structureEntries ? RESEARCH_STRATEGIES : GUARDED_RESEARCH_STRATEGIES)
      .find((item) => key === `${item}@1`);
    const frame = this.current(id, at, interval);
    if (!entered) return name && frame ? evaluateStrategy(name, id, frame.interval, at, frame) : "unavailable";
    const direction = side === "LONG" ? 1 : -1;
    const check = name ? continuationCheck(name, frame ?? null, direction) : "unavailable";
    const model = this.settings.experimentalRR && name && exitModel(this.settings.experimentalExits, name);
    // ATR-only arms ignore discretionary continuation failures, never a news veto or a protected exit.
    const veto = frame && model && invalidatesNews(frame, direction);
    const passive = model === "ATR" || model === "ATR-Trail";
    const result = veto ? "exit" : passive && check === "rule-failed" ? "hold" :
      check === "hold" || check === "unavailable" ? check : "exit";
    const timeline = this.settings.timeline ?? this.settings.continuous?.timeline;
    if (timeline) {
      const scope = `${id}:${key}:${side}`;
      const next = [frame?.confirmedAt,check,result].join(":");
      if (this.continuations.get(scope) !== next) {
        this.continuations.set(scope, next);
        if (this.continuations.size > 48) this.continuations.delete(this.continuations.keys().next().value!);
        const adverseNews = veto || (check === "news-veto" && frame ? invalidatesNews(frame, direction) : null);
        const rule = name ? strategyDefinition(name) : null;
        timeline([{ kind: "continuation", instrument: id, strategy: key, timeframe: interval, at,
          summary: result === "exit" ? adverseNews ? "Adverse news vetoed continuation." : "Strategy continuation rule failed."
            : passive && check === "rule-failed" ? "ATR protection active. Strategy exit is diagnostic only." : result === "hold" ? "Strategy continuation passed." : "Continuation evidence unavailable.",
          detail: { result, check, side, model, adverseNews, rule: rule?.continuationRule ?? null, frame }, repeatKey: [side, frame?.confirmedAt, check, result] }]);
      }
    }
    return result;
  }

  refreshNews(): Promise<void> {
    this.available();
    if (this.settings.shadow?.busy()) throw new Error("Stop shadow capture before refreshing news.");
    if (this.newsWork) return this.newsWork;
    if (this.clock() - this.lastNewsRefresh < 60_000) return Promise.resolve();
    const continuous = this.settings.continuous;
    const session = continuous?.signal?.();
    if (continuous?.signal && !session) return Promise.resolve();
    this.lastNewsRefresh = this.clock();
    return this.newsWork = this.news.refresh(session ? AbortSignal.any([session, this.shutdown.signal]) : this.shutdown.signal,
      this.settings.allowRemoteNews === true, this.clock(), continuous ? 1 : undefined)
      .then(() => {
        if (!continuous?.timeline || session?.aborted) return;
        const at = this.clock();
        const view = this.news.view(at);
        continuous.timeline([{ kind: "news", at, summary: "News source check.", detail: { sources: view.sources, available: view.events.length } },
          ...view.events.map((event) => ({ kind: "news" as const, at, scope: event.instruments, summary: event.title, detail: event,
            repeatKey: [event.id, event.reactions] }))]);
      })
      .finally(() => { this.newsWork = undefined; });
  }

  screen(): Promise<void> {
    this.available();
    if (this.settings.continuous?.signal && !this.settings.continuous.signal()) return Promise.resolve();
    if (this.settings.shadow?.busy()) throw new Error("Stop shadow capture before running a separate screen.");
    if (this.screenWork) return this.screenWork;
    if (this.clock() - this.lastScreen < 1_000) return Promise.resolve();
    this.lastScreen = this.clock();
    const scanner = this.scanner;
    if (scanner) scanner.cycleStartedAt = this.lastScreen;
    return this.screenWork = this.screenOnce(scanner).catch((error: unknown) => {
      if (scanner && !this.shutdown.signal.aborted && (!this.settings.continuous?.signal || this.settings.continuous.signal())) {
        scanner.lastErrorAt = this.clock();
      }
      throw error;
    }).finally(() => {
      if (scanner) scanner.cycleStartedAt = null;
      this.screenWork = undefined;
    });
  }

  async screenFromDashboard(): Promise<void> {
    if (this.settings.refreshNewsOnScreen && !this.settings.guardedSpot) await this.refreshNews();
    await this.screen();
  }

  async refreshOpenPositionFrame(signal: AbortSignal): Promise<void> {
    const positions = this.settings.continuous?.open();
    if (!positions?.length || signal.aborted) return;
    const id = positions[this.priorityCursor++ % positions.length]!;
    const interval = this.settings.continuous?.experimental ? "15m" : "1m";
    const context = this.settings.continuous?.experimental ? await this.settings.market.strategyContext?.(id, interval, signal, false, !!this.settings.experimentalRR) : undefined;
    if (signal.aborted) return;
    const detail = await this.settings.market.detail(id, interval, undefined, undefined, undefined, signal);
    if (signal.aborted || !this.settings.continuous?.open().includes(id) || !detail || detail.series.source === "demo") return;
    const at = this.clock();
    const frame = strategyFrame(detail, at, this.news.forDecision(id, at));
    const key = `${id}/${interval}`;
    this.frames.delete(key);
    this.frameEvidence.delete(key);
    if (frame) {
      if (this.settings.experimentalRR) frame.experiment = experimentalSetups(frame, detail);
      if (this.settings.continuous?.structureEntries) frame.surge = momentumSurge(context?.minute ?? this.settings.market.cachedMinute?.(id, at), detail.book,
        at, this.settings.surgeThresholdsPercent, true);
      this.frames.set(key, frame);
      const primary = priceAction(id, detail.series, at);
      if (primary && context) this.frameEvidence.set(key, { bookAt: detail.book.observedAt,
        timeframes: [primary, ...context.frames].slice(0, 6),
        structure: structureContext(detail, frame), smc: captureSmc(detail, frame),
        derivatives: detail.derivatives && detail.derivatives.observedAt <= at && at - detail.derivatives.observedAt < 60_000 ? detail.derivatives : undefined });
      if (this.frames.size > (this.settings.experimentalRR ? 48 : windowLimit)) this.removeOldestFrame();
    }
    if (this.settings.experimentalRR) {
      const minutes = context?.minute ?? this.settings.market.cachedMinute?.(id, at);
      this.experimentalFrames(detail, minutes, at, context?.frames ?? [], this.patternEvidence(detail, minutes, at));
      return;
    }
    const fast = this.fastDetail(detail, context?.minute ?? this.settings.market.cachedMinute?.(id, at), at);
    if (fast) {
      const primary = priceAction(id, detail.series, at);
      this.observe(fast, true, [...(primary ? [primary] : []), ...(context?.frames ?? [])], fast.series, true);
    }
  }

  private async screenOnce(scanner?: ResearchScannerProgress) {
    const generation = this.frameGeneration;
    const observedAt = this.clock();
    const expired: PaperDecisionCapture[] = [];
    for (const [key, signal] of this.awaitingSelection) {
      if ((signal.expiresAt ?? 0) <= observedAt) this.finishPreAdmission(key, observedAt, "expired", "Setup expired before executor selection.", expired);
    }
    if (expired.length) this.settings.continuous?.timeline?.(expired);
    if (this.settings.continuous) await this.refreshNews();
    if (this.settings.guardedSpot) {
      const id = guardedSpotScope.instrumentId;
      const detail = await this.settings.market.detail(id, guardedSpotScope.interval, undefined, { context: "5m" });
      this.shutdown.signal.throwIfAborted();
      if (generation !== this.frameGeneration) return;
      const signal = detail && this.observe(detail, true).find((item) => item.strategyId === guardedSpotScope.strategy);
      const key = `${id}:${guardedSpotScope.strategy}`;
      if (signal) this.signals.set(key, signal); else this.signals.delete(key);
      this.latestScreen = { eligible: Number(this.isEligible(id)), checked: 1, detailed: Number(Boolean(detail)),
        asOf: this.clock(), signals: [] };
      return;
    }
    if (!this.queue.length) {
      const query = { search: "", product: "all", eligibility: "eligible", page: this.page } as const;
      const page = await this.settings.market.screen(this.settings.catalogue(query), "all", true);
      this.shutdown.signal.throwIfAborted();
      if (generation !== this.frameGeneration) return;
      this.eligible = page.total;
      this.settings.continuous?.timeline?.([{ kind: "screen", at: this.clock(), scope: page.rows.map(({ id }) => id),
        summary: `Screened ${page.rows.length} of ${page.total} eligible catalogue rows.`,
        detail: { page: this.page, instruments: page.rows.map(({ id }) => id) } }]);
      const selectionTime = this.clock();
      this.queue = page.rows.filter((row) => this.reviewed(row.id, selectionTime) && this.instrumentAllowed(row.id) && (!this.settings.continuous || row.product === "spot" || row.capital?.state === "compatible") &&
        (!this.settings.guardedIntegrated || row.quoteAsset === "USDT" &&
        (row.product === "spot" || row.marginAsset === "USDT" && row.contractType === "PERPETUAL"))).sort((a, b) =>
        Number(b.capital?.state === "compatible") - Number(a.capital?.state === "compatible") ||
        Number(b.market?.freshness === "fresh" ? b.market.volume24hQuote : 0) -
        Number(a.market?.freshness === "fresh" ? a.market.volume24hQuote : 0) || a.id.localeCompare(b.id)).map((row) => row.id);
      this.checked = page.rows.length ? this.checked + page.rows.length : this.eligible;
      if (scanner) scanner.pass = { eligible: this.eligible, screened: Math.min(this.checked, this.eligible) };
    }
    const protectedIds = this.settings.continuous?.open() ?? [];
    const positions = (this.settings.prioritized?.() ?? []).filter(id => protectedIds.includes(id) || this.reviewed(id, this.clock()));
    const index = positions.length ? this.priorityCursor % positions.length : 0;
    const holding = positions[index];
    this.priorityCursor = positions.length ? (index + 1) % positions.length : 0;
    const priority = holding !== undefined && this.settings.catalogue.find(holding)?.quoteAsset === "USDT" ? holding : undefined;
    const continuous = this.settings.continuous;
    const open = continuous?.open();
    const idleQueue = continuous?.experimental && open?.length ? this.queue.filter((id) => !open.includes(id)) : this.queue;
    // A full pass advances the page phase independently of the five-second detailed cycle.
    // A catalogue with six pages would otherwise always sample the same two pages in detail when flat.
    const broadRound = continuous && !open?.length ? Math.floor(this.screenRound / 3) : this.screenRound;
    const rotating = continuous ? idleQueue[broadRound % idleQueue.length] : this.queue.shift();
    if (continuous) this.queue = [];
    const integrated = this.settings.guardedIntegrated;
    const held = open?.length ? open[this.guardedScreenTurn % open.length] : integrated && this.settings.guardedOpenPositions?.()[0];
    const turn = this.guardedScreenTurn % 3;
    const broadTurn = continuous && !open?.length ? (this.page + this.screenRound) % 3 === 0 : turn === 2;
    const atSelection = this.clock();
    const activity = [...this.activityRanks("spot", atSelection), ...this.activityRanks("usdm", atSelection)];
    const shortlist = continuous?.structureEntries && broadTurn && this.activityCursor++ % 2 === 0 ?
      activity.filter(({ id }) => !positions.includes(id)) : [];
    const active = shortlist[Math.floor(this.activityCursor / 2) % shortlist.length]?.id;
    const chosen = active ?? rotating;
    let detailFirst = held || ((integrated || continuous) && broadTurn ? chosen ?? priority : priority ?? chosen);
    if (continuous?.experimental && open?.length) {
      const idle = positions.filter((id) => !open.includes(id) && this.settings.catalogue.find(id)?.quoteAsset === "USDT");
      const protect = turn === 0 || turn === 1 && open.length > 1;
      if (protect || !idle.length && !chosen) detailFirst = open[this.heldDetailCursor++ % open.length];
      else {
        const enrolled = idle[this.idleDetailCursor++ % idle.length];
        const preferEnrolled = open.length === 1 ? turn === 1 : Math.floor(this.guardedScreenTurn / 3) % 2 === 0;
        detailFirst = preferEnrolled ? enrolled ?? chosen : chosen ?? enrolled;
      }
    }
    // A due revisit can use one existing detail slot every three turns. Position monitoring keeps precedence.
    const revisit = continuous?.experimental && turn === 1 && (!detailFirst || !open?.includes(detailFirst)) ?
      this.dueRevisit(atSelection, open ?? []) : undefined;
    if (revisit) {
      detailFirst = revisit;
      this.revisits.delete(revisit);
    }
    this.guardedScreenTurn++;
    const ids = integrated || continuous ? detailFirst ? [detailFirst] : [] :
      [...new Set([priority, chosen].filter((id): id is BinanceInstrumentId => id !== undefined))].slice(0, detailedLimit);
    for (const id of ids) {
      this.shutdown.signal.throwIfAborted();
      const interval = continuous?.experimental ? "15m" : "1m";
      const ranked = activity.find((row) => row.id === id);
      const selection = id === revisit ? "expiry-revisit" : id === held || open?.includes(id) ? "open-position" :
        id === active ? "high-activity" : positions.includes(id) ? "enrolled" : "catalogue";
      continuous?.timeline?.([{ kind: "screen", at: atSelection, instrument: id, timeframe: interval,
        summary: `Selected for detailed research (${selection}).`, detail: { selection, activity: ranked ?? null } }]);
      const contexts = continuous ? await this.settings.market.strategyContext?.(id, interval, continuous.signal?.(),
        !!ranked && selection !== "open-position", ...(this.settings.experimentalRR ? [true] as const : [])) : undefined;
      if (continuous?.signal && !continuous.signal()) return;
      const detail = await this.settings.market.detail(id, interval, undefined, continuous ? undefined : { context: "5m" });
      this.shutdown.signal.throwIfAborted();
      if (generation !== this.frameGeneration) return;
      if (!detail) {
        if (scanner) scanner.unavailableDetails++;
        continuous?.timeline?.([{ kind: "screen", instrument: id, timeframe: interval, at: this.clock(),
          summary: "Detailed market evidence unavailable. Strategies were not evaluated.", detail: null }]);
        continue;
      }
      const at = this.clock();
      const minutes = contexts?.minute ?? this.settings.market.cachedMinute?.(id, at);
      if (continuous?.experimental && continuous.structureEntries && continuous.timeline && !continuous.open().includes(id)) {
        const instrument = this.settings.catalogue.find(id, at);
        const fee = instrument?.fee;
        const futures = instrument?.product === "usdm";
        const rate = futures ? this.settings.futuresFee?.(instrument.symbol, at)?.taker : undefined;
        const rates = futures ? rate ? { buy:rate, sell:rate } : undefined :
          fee ? { buy:fee.buyTaker, sell:fee.sellTaker } : undefined;
        const room = profitRoom(minutes,detail.book,at,rates);
        const frames = [detail.series];
        if (this.settings.fastVolumeResearch && minutes?.freshness === "fresh") frames.push(minutes);
        const lanes = structuralRoom(id,room,frames,contexts?.frames ?? [],at,instrument?.rules.priceTick);
        const reason = !room ? "Missing fresh activity, fees or executable depth." :
          !lanes.length ? "No directional structural room within volatility and stressed cost limits." : null;
        continuous.timeline?.([{kind:"screen",at,instrument:id,timeframe:interval,
          summary:"Shadow only - " + (reason ?? "Structural room available for strategy evaluation."),
          detail:{lanes,friction:room?.friction,shadowOnly:true}}]);
      }
      const patterns = this.patternEvidence(detail, minutes, at);
      const decisions = this.observe(detail, generation === this.frameGeneration, contexts?.frames, minutes, false, patterns);
      const fast = this.settings.experimentalRR ? null : this.fastDetail(detail, contexts?.minute, at);
      if (this.settings.experimentalRR) decisions.push(...this.experimentalFrames(detail, minutes, at, contexts?.frames ?? [], patterns));
      if (fast) {
        const primary = priceAction(id, detail.series, at);
        decisions.push(...this.observe(fast, true, [...(primary ? [primary] : []), ...(contexts?.frames ?? [])], fast.series, true, patterns));
      }
      if (scanner && detail.series.source !== "demo") this.recordScannerDecisions(scanner, decisions);
      for (const value of decisions) {
        if (id !== chosen && !continuous && !this.settings.guardedIntegrated?.has(id)) continue;
        const key = this.signalKey(id, value.strategyId, !!fast && value.interval === "1m" && interval === "15m", value.interval);
        this.signals.delete(key);
        this.signals.set(key, { ...value, expiresAt: value.expiresAt ?? value.at + 15_000 });
        if (this.signals.size > (this.settings.experimentalRR ? 120 : watchLimit)) {
          const oldest = this.signals.keys().next().value!;
          this.signals.delete(oldest);
          this.finishPreAdmission(oldest, at, "superseded", "Setup left the bounded watchlist before executor selection.");
        }
      }
    }
    this.latestScreen = { eligible: this.eligible, checked: Math.min(this.checked, this.eligible), detailed: ids.length,
      asOf: this.clock(), signals: [] };
    if (scanner) scanner.lastCycleAt = this.latestScreen.asOf;
    if (this.queue.length === 0) {
      if (this.checked >= this.eligible) { this.page = 1; this.checked = 0; this.screenRound++; }
      else this.page++;
    }
  }

  start(input: unknown): void {
    this.available();
    if (this.settings.shadow?.busy()) throw new Error("Stop shadow capture before starting a replay.");
    if (this.researchWork) throw new Error("One replay may run at a time.");
    const row = object(input);
    const dataset = this.settings.dataset?.find((item) => item.id === row.dataset);
    if (!dataset) throw new Error("No configured replay dataset matches.");
    const strategyId = strategy(row.strategy);
    if (strategyId === MOMENTUM_SURGE_STRATEGY && dataset.interval !== "1m") throw new Error("Surge replay requires a recorded 1m dataset with depth.");
    if (!this.instrumentAllowed(dataset.instrumentId) || this.settings.strategyAllowed?.(`${strategyId}@1`) === false) {
      throw new Error("Operator policy blocks this instrument or strategy in the research workspace.");
    }
    const selectedAt = this.clock();
    const usdm = dataset.instrumentId.startsWith("binance:usdm:");
    const symbol = dataset.instrumentId.slice("binance:usdm:".length);
    const selected = usdm ? this.settings.futuresFee?.(symbol, selectedAt) : undefined;
    if (usdm && !usableFuturesFee(selected, symbol, selectedAt)) {
      throw new Error("Futures replay requires verified account rates or an explicit fee estimate.");
    }
    // A dataset declares its holdout before replay. UI requests cannot move the boundary.
    const train = dataset.trainPercent;
    const capital = new Decimal(amount(row.capital, 1, 50));
    const news = [...this.news.history()];
    const id = this.nextJob++;
    const sessionId = randomUUID();
    this.run = { id, sessionId, state: "running", instrumentId: dataset.instrumentId, interval: dataset.interval, source: dataset.source, strategyId, version: "1",
      datasetId: dataset.id, fingerprint: dataset.fingerprint, newsFingerprint: createHash("sha256").update(JSON.stringify(news)).digest("hex"),
      ...(strategyId === MOMENTUM_SURGE_STRATEGY && { surgeThresholdsPercent: this.settings.surgeThresholdsPercent ?? defaultSurgeThresholds }),
      ...(selected && { futuresFee: selected }),
      capital: capital.toFixed(), trainPercent: train, bars: dataset.depth.length, processed: 0, error: null,
      inSample: null, outOfSample: null, directions: null, folds: [], curve: [] };
    const controller = new AbortController();
    this.job = controller;
    const signal = AbortSignal.any([this.shutdown.signal, controller.signal]);
    const running = this.run;
    this.researchWork = (async () => {
      const folder = this.settings.replayReceipts;
      const receipt = folder ? join(folder, `${sessionId}.json`) : null;
      const save = () => receipt && replaceResearchFile(receipt, { version: 1, startedAt: selectedAt, updatedAt: this.clock(), run: running }, 256 * 1024);
      if (folder) await mkdir(folder, { recursive: true });
      await save();
      try {
        signal.throwIfAborted();
        const result = await backtest(dataset, strategyId, capital, train, news, signal, (processed) => {
          running.processed = processed;
        }, selected ? { selected, selectedAt } : undefined, running.surgeThresholdsPercent);
        signal.throwIfAborted();
        Object.assign(running, result, { state: "completed" });
      } catch (error: unknown) {
        running.state = signal.aborted ? "cancelled" : "failed";
        if (!signal.aborted) running.error = error instanceof Error ? error.message : "Replay failed.";
      }
      await save();
      if (running.state === "completed") {
        this.results.push(running);
        if (this.results.length > comparisonLimit) this.results.shift();
      }
    })().catch(() => {
      running.state = "failed";
      running.error = "Replay session receipt could not be saved.";
    }).finally(() => { this.researchWork = undefined; this.job = undefined; });
  }

  cancel(): void { this.job?.abort(); }

  startShadow(input: unknown): void {
    this.available();
    if (!this.settings.shadow) throw new Error("Start the dedicated Development shadow research profile.");
    if (this.researchWork || this.screenWork || this.newsWork) throw new Error("Wait for the current research task to finish.");
    this.settings.shadow.start(input);
  }

  stopShadow(): Promise<void> {
    this.available();
    if (!this.settings.shadow) throw new Error("Shadow research is unavailable.");
    return this.settings.shadow.stop();
  }

  shadowPositions() { return this.settings.shadow?.positions(); }
  shadowChart(id: string) { return this.settings.shadow?.chart(id) ?? null; }

  snapshot(includeValidation = true): ResearchWorkspaceView {
    const now = this.clock();
    const running = this.settings.guardedSessionRunning?.();
    const signals = [...this.signals.values()].map((entry) => {
      const expired = now >= (entry.expiresAt ?? entry.at + 15_000);
      const inactive = entry.decision === "conditional" && running === false;
      const invalidated = entry.entryPolicy && this.entryInvalidated(entry);
      const previousFee = entry.analysis?.economics?.futuresFee;
      const currentFee = previousFee && this.settings.futuresFee?.(previousFee.symbol, now);
      const feeChanged = previousFee && (!currentFee || futuresFeeIdentity(previousFee) !== futuresFeeIdentity(currentFee));
      if (!expired && !inactive && !feeChanged && !invalidated) return entry;
      return { ...entry, side: null, entry: null, stop: null, target: null, rank: null, expectedNet: null, analysis: undefined, context: [],
        entryPolicy: undefined,
        decision: "abstain" as const, reason: expired ? "Detailed evidence expired." :
          feeChanged ? "Futures fee evidence changed. Wait for a fresh evaluation." : invalidated ?
            "Prior setup invalidated. Awaiting an independent closed-candle confirmation." : "Guarded research session is closed to entries." };
    }).sort((a, b) => Number(now >= (a.expiresAt ?? a.at + 15_000)) - Number(now >= (b.expiresAt ?? b.at + 15_000)) ||
      (b.rank !== null && a.rank !== null ? new Decimal(b.rank).cmp(a.rank) : Number(b.rank !== null) - Number(a.rank !== null)) ||
      Number(b.decision === "conditional") - Number(a.decision === "conditional") || b.at - a.at);
    const validation = includeValidation ? this.settings.validation : undefined;
    const approvals = this.settings.approvalProjection === undefined ? this.settings.approvals ?? [] : this.settings.approvalProjection;
    const approval = (id: BinanceInstrumentId, strategyId: ResearchStrategyId) => {
      const matching = approvals?.filter((candidate) => candidate.id === id && candidate.strategy === strategyId);
      return !matching ? "unavailable" as const : matching.some((candidate) => candidate.expiresAt > now) ? "reviewed" as const :
        matching.length ? "expired" as const : "unapproved" as const;
    };
    const paperReview = (id: BinanceInstrumentId, strategyId: ResearchStrategyId) => {
      const matches = (item: PaperReview) => item.id === id && item.strategy === strategyId;
      return this.settings.paperReviews?.find(matches) ?? approvals?.find(matches);
    };
    const validationView: ResearchWorkspaceView["validation"] = validation && ("reason" in validation ? validation : {
      ...validation, rows: validation.rows.map((row) => {
        const reviewed = paperReview(row.instrumentId, row.strategyId);
        return { ...row, approval: approval(row.instrumentId, row.strategyId), catalogueEligible: this.isEligible(row.instrumentId),
          ...(approvals !== null && { reviewedPaper: { closed: reviewed?.paperTrades ?? 0, net: reviewed?.paperNet ?? null } }) };
      }),
    });
    const shadow = includeValidation ? this.settings.shadow?.view() : undefined;
    const shadowView: ResearchWorkspaceView["shadow"] = shadow && { ...shadow, results: shadow.results.map((row) => {
      const saved = validation && !("reason" in validation) ? validation : undefined;
      const archive = saved?.rows.find((item) => item.instrumentId === row.instrumentId && item.strategyId === row.strategyId);
      const history = archive?.heldOut;
      const range = this.settings.shadow?.evidenceRange(row.instrumentId);
      const old = saved?.shadowRanges?.filter((item) => item.instrumentId === row.instrumentId);
      const overlaps = (item: { from: number; through: number }) => !!range && item.from <= range.through && item.through >= range.from;
      const scoped = saved?.shadowWindows?.filter((item) => item.instrumentId === row.instrumentId && item.strategyId === row.strategyId);
      const separate = scoped?.filter((item) => !overlaps(item));
      const overlap = scoped && separate ? scoped.length !== separate.length :
        Boolean(archive?.shadow.windows && range && (!old?.length || old.some(overlaps)));
      const shadowClosed = row.closed + (separate ? separate.reduce((total, item) => total + item.closed, 0) :
        overlap ? 0 : archive?.shadow.closed ?? 0);
      const shadowNet = (separate ? separate.reduce((total, item) => total.plus(item.net), new Decimal(row.net)) :
        new Decimal(row.net).plus(overlap ? "0" : archive?.shadow.net ?? "0")).toFixed();
      const reviewed = paperReview(row.instrumentId, row.strategyId);
      const catalogueEligible = this.isEligible(row.instrumentId);
      return { ...row, approval: approval(row.instrumentId, row.strategyId),
        progress: { historicClosed: history?.closed ?? 0, historicNet: history?.net ?? null, shadowClosed, shadowNet,
          reviewedClosed: reviewed?.paperTrades ?? 0, reviewedNet: reviewed?.paperNet ?? null, catalogueEligible, overlappingShadow: overlap },
        evidenceReady: Boolean(history && history.closed >= 10 && !history.unresolved && new Decimal(history.net).gt(0) &&
          reviewed && reviewed.paperTrades >= 5 && new Decimal(reviewed.paperNet).gt(0)) };
    }) };
    return { interactive: this.settings.interactive, strategies: researchStrategies, news: this.news.view(now),
      screen: this.latestScreen && { ...this.latestScreen, signals: signals.slice(0, watchLimit) }, run: this.run,
      datasets: (this.settings.dataset ?? []).map((item) => ({ id: item.id, instrumentId: item.instrumentId, interval: item.interval,
        bars: item.depth.length, source: item.source, trainPercent: item.trainPercent })),
      comparisons: this.results, ...(validationView && { validation: validationView }), ...(shadowView && { shadow: shadowView }),
      ...(this.settings.patternShadow && { patternShadow: this.settings.patternShadow.view() }) };
  }

  home(): ResearchHomeSummary {
    const view = this.snapshot(false);
    const scanner = this.scanner;
    return { signals: view.screen?.signals.filter((item) => item.strategyId !== MOMENTUM_SURGE_STRATEGY).slice(0, 6) ?? [], news: view.news.events.slice(0, 3),
      summaries: view.comparisons.slice(-6).flatMap((run) => run.outOfSample
        ? [{ strategyId: run.strategyId, source: run.source, trades: run.outOfSample.trades, netPnl: run.outOfSample.netPnl }] : []),
      ...(scanner && { scanner: { ...scanner, strategies: scanner.strategies.map((row) => ({ ...row })),
        abstentions: scanner.abstentions.map((row) => ({ ...row })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)) } }) };
  }

  async close() {
    this.shutdown.abort();
    await Promise.allSettled([this.researchWork, this.newsWork, this.screenWork, this.settings.shadow?.close(), this.settings.patternShadow?.stop()]);
    this.news.flush();
  }

  startPatternShadow(input: unknown): void {
    this.available();
    if (!this.settings.patternShadow) throw new Error("Select the standalone Pattern Shadow Research profile.");
    this.settings.patternShadow.start(input);
  }

  async stopPatternShadow(): Promise<void> {
    this.available();
    if (!this.settings.patternShadow) throw new Error("Select the standalone Pattern Shadow Research profile.");
    await this.settings.patternShadow.stop();
  }
}
