import { createHash } from "node:crypto";
import { Decimal } from "decimal.js";
import { RESEARCH_STRATEGIES, TERMINAL_INTERVALS, type BinanceInstrumentId, type MarketIntelligence,
  type ResearchRun, type ResearchSignal, type ResearchStrategyId, type ResearchWorkspaceView, type TerminalInterval, type TerminalPosition } from "@arbix/shared-types";
import type { createBinanceCatalogue } from "../market/binance-catalogue.js";
import type { BinanceMarketIntelligence } from "../market/binance-market-intelligence.js";
import { futuresFeeIdentity, usableFuturesFee, type FuturesFeeResolver } from "../config/futures-fees.js";
import { backtest } from "./backtest.js";
import { NewsEvidence, parseNewsSources, type NewsSource } from "./news-evidence.js";
import { parseReplayDatasets, type ReplayDataset } from "./replay-input.js";
import { amount, instrument, integer, limited, object, readResearchFile, text } from "./research-input.js";
import { invalidatesNews, relevantNews, strategyFrame, type StrategyFrame } from "./strategy-evidence.js";
import { continueStrategy, evaluateStrategy, researchStrategies } from "./strategies.js";
import type { loadValidation } from "./validation-progress.js";
import type { ShadowResearchSession } from "./shadow-session.js";
import { guardedSpotScope } from "./guarded-spot-profile.js";
import { globalNewsSources } from "./global-news-registry.js";
import { explainSetup, reviewProtection, structureContext } from "./unified-decision.js";

type Catalogue = ReturnType<typeof createBinanceCatalogue>;
type MarketReader = Pick<BinanceMarketIntelligence, "screen" | "detail">;
type Approval = { id: BinanceInstrumentId; strategy: ResearchStrategyId; interval: TerminalInterval; expiresAt: number;
  evidence: string; paperTrades: number; paperNet: string };
type PaperReview = Pick<Approval, "id" | "strategy" | "paperTrades" | "paperNet" | "evidence">;
const comparisonLimit = 12;
const watchLimit = 36;
const detailedLimit = 2;
const windowLimit = 24;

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
  if (!id.startsWith("binance:spot:") || interval !== "1m" || row.version !== "1" || row.approved !== true ||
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
  return { news, dataset, approvals: limited(row.spotApprovals ?? [], 24, parseApproval),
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
  approvals?: readonly Approval[];
  approvalProjection?: readonly Approval[] | null;
  paperReviews?: readonly PaperReview[];
  validation?: Awaited<ReturnType<typeof loadValidation>>;
  shadow?: ShadowResearchSession;
  guardedSpot?: boolean;
  guardedIntegrated?: ReadonlySet<BinanceInstrumentId>;
  guardedOpenPositions?: () => readonly BinanceInstrumentId[];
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
}

export class ResearchWorkspace {
  private readonly shutdown = new AbortController();
  private readonly news;
  private readonly clock;
  private readonly frames = new Map<string, StrategyFrame>();
  private readonly results: ResearchRun[] = [];
  private readonly signals = new Map<string, ResearchSignal>();
  private latestScreen: ResearchWorkspaceView["screen"] = null;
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
  private frameGeneration = 0;

  constructor(private readonly settings: Settings) {
    this.news = new NewsEvidence(settings.news ?? [], undefined, settings.newsSourceAllowed);
    this.clock = settings.clock ?? Date.now;
  }

  private available(): void {
    this.shutdown.signal.throwIfAborted();
    if (!this.settings.interactive) throw new Error("Research actions are disabled in read-only preview.");
  }

  observe(detail: MarketIntelligence, forScreen = false): ResearchSignal[] {
    const at = this.clock();
    if (!this.instrumentAllowed(detail.id)) return [];
    this.news.observe(detail, at);
    const frame = strategyFrame(detail, at, this.news.history());
    const context = structureContext(detail, frame);
    const instrument = this.settings.catalogue.find(detail.id, at);
    const usdm = instrument?.product === "usdm";
    const futuresCosts = usdm && instrument ? {
      fee: this.settings.futuresFee?.(instrument.symbol, at) ?? null,
      fundingInterval: this.settings.futuresFundingInterval?.(instrument.symbol, at),
    } : undefined;
    const feeKey = futuresCosts?.fee && futuresFeeIdentity(futuresCosts.fee);
    const key = `${detail.id}/${detail.series.interval}`;
    if (forScreen) {
      this.frames.delete(key);
      if (frame && detail.series.source !== "demo") {
        this.frames.set(key, frame);
        if (this.frames.size > windowLimit) this.frames.delete(this.frames.keys().next().value!);
      }
    }
    const results = [...this.results].reverse();
    return RESEARCH_STRATEGIES.map((id) => {
      if (this.settings.strategyAllowed?.(`${id}@1`) === false) {
        return { ...evaluateStrategy(id, detail.id, detail.series.interval, at, null), reason: "Operator policy disables this strategy." };
      }
      const result = results.find((row) => row.instrumentId === detail.id && row.interval === detail.series.interval &&
        row.strategyId === id && row.version === "1" && row.state === "completed" && row.source === "recorded" &&
        (row.folds.at(-1)?.through ?? Infinity) <= at && detail.series.source !== "demo" &&
        (!usdm || row.futuresFee && feeKey === futuresFeeIdentity(row.futuresFee)));
      const decision = evaluateStrategy(id, detail.id, detail.series.interval, at, frame,
        result?.outOfSample?.unresolved ? undefined : result?.directions ?? undefined);
      const analysis = explainSetup(decision, frame, detail, instrument, context, futuresCosts);
      const expiresAt = frame && Math.min(frame.validUntil, analysis.economics?.futuresFee?.expiresAt ?? Infinity);
      const ranked = !usdm || analysis.economics && new Decimal(analysis.economics.targetNet).gt(0);
      return { ...decision, ...(!ranked && { rank: null, expectedNet: null }), ...(expiresAt && { expiresAt }), analysis };
    });
  }

  private current(id: BinanceInstrumentId, at: number, interval?: TerminalInterval) {
    const frame = interval ? this.frames.get(`${id}/${interval}`) : [...this.frames.values()].reverse()
      .find((item) => item.id === id && item.validUntil > at && item.at <= at);
    return frame && frame.validUntil > at && frame.at <= at ? { ...frame, news: relevantNews(this.news.history(), id, at) } : null;
  }

  positionGuidance(position: TerminalPosition, at: number): TerminalPosition {
    const { instrumentId } = position;
    const frame = this.frames.get(`${instrumentId}/1m`) ?? null;
    if (!frame || frame.validUntil <= at) return position;
    const guidance = reviewProtection(position, frame, this.settings.catalogue.find(instrumentId)?.rules.priceTick ?? null, at);
    return guidance ? { ...position, researchGuidance: guidance } : position;
  }

  approvedSpot(id: BinanceInstrumentId, at: number) {
    if (!this.hasSpotApproval(id, at)) return [];
    return (this.settings.approvals ?? []).flatMap((approval) => {
      if (approval.id !== id || approval.expiresAt <= at) return [];
      const frame = this.current(id, at, approval.interval);
      const candidate = evaluateStrategy(approval.strategy, id, approval.interval, at, frame);
      return frame && candidate.side === "BUY" && candidate.entry && candidate.confirmedAt !== null
        ? [{ id: approval.id, interval: approval.interval, strategy: approval.strategy, expiresAt: Math.min(approval.expiresAt, frame.validUntil),
          evidence: approval.evidence, price: candidate.entry, confirmedAt: candidate.confirmedAt }] : [];
    });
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
      price: candidate.entry, confirmedAt: candidate.confirmedAt }];
  }

  guardedSignal(id: BinanceInstrumentId, at: number): ResearchSignal | undefined {
    if (!this.settings.guardedIntegrated?.has(id) || !this.isEligible(id)) return undefined;
    const frame = this.current(id, at, "1m");
    if (!frame) return undefined;
    let best: ResearchSignal | undefined;
    let bestNet = new Decimal(0);
    for (const strategy of RESEARCH_STRATEGIES) {
      const signal = this.signals.get(`${id}:${strategy}`);
      if (!signal || signal.decision !== "conditional" || signal.confirmedAt !== frame.confirmedAt || !signal.entry ||
          !signal.expiresAt || signal.expiresAt <= at || signal.at > at ||
          signal.analysis?.source !== "recorded" ||
          this.settings.strategyAllowed?.(`${strategy}@1`) === false ||
          (id.startsWith("binance:spot:") ? signal.side !== "BUY" : signal.side !== "LONG" && signal.side !== "SHORT") ||
          invalidatesNews(frame, signal.side === "SHORT" ? -1 : 1)) continue;
      const net = new Decimal(signal.analysis?.economics?.targetNet ?? 0);
      if (net.gt(bestNet)) { bestNet = net; best = signal; }
    }
    return best;
  }

  integratedSpotEntries(id: BinanceInstrumentId, at: number): ReturnType<ResearchWorkspace["approvedSpot"]> {
    const signal = this.guardedSignal(id, at);
    if (!signal || signal.side !== "BUY" || !signal.entry || !signal.expiresAt || !signal.confirmedAt) return [];
    return [{ id, interval: "1m", strategy: signal.strategyId, expiresAt: signal.expiresAt,
      evidence: JSON.stringify({ reason: signal.reason, economics: signal.analysis?.economics, framedAt: signal.at,
        confirmedAt: signal.confirmedAt }), price: signal.entry, confirmedAt: signal.confirmedAt }];
  }

  managesSpot(id: BinanceInstrumentId): boolean {
    return this.settings.approvals?.some((item) => item.id === id) ?? false;
  }

  hasSpotApproval(id: BinanceInstrumentId, now: number): boolean {
    return this.isEligible(id) && (this.settings.approvals?.some((item) => item.id === id && item.expiresAt > now) ?? false);
  }

  isEligible(id: BinanceInstrumentId): boolean {
    const now = this.clock();
    const instrument = this.settings.catalogue.find(id, now);
    return this.instrumentAllowed(id) && instrument?.quoteAsset === "USDT" && this.settings.catalogue.isEligible(id, now) &&
      (instrument.product !== "usdm" || instrument.marginAsset === "USDT" && instrument.contractType === "PERPETUAL" &&
        usableFuturesFee(this.settings.futuresFee?.(instrument.symbol, now), instrument.symbol, now));
  }

  instrumentAllowed(id: BinanceInstrumentId): boolean { return this.settings.instrumentAllowed?.(id) ?? true; }
  newsSources() { return (this.settings.news ?? []).map(({ id, publisher }) => ({ id, publisher })); }

  clearSessionFrames(): void {
    this.frameGeneration++;
    this.frames.clear();
    this.guardedScreenTurn = 0;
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
    if (!entered && !this.isEligible(id)) return "unavailable";
    const name = RESEARCH_STRATEGIES.find((item) => key === `${item}@1`);
    const frame = this.current(id, at, interval);
    if (!name || !frame) return "unavailable";
    return entered ? continueStrategy(name, frame, side === "LONG" ? 1 : -1)
      : evaluateStrategy(name, id, frame.interval, at, frame);
  }

  refreshNews(): Promise<void> {
    this.available();
    if (this.settings.shadow?.busy()) throw new Error("Stop shadow capture before refreshing news.");
    if (this.newsWork) return this.newsWork;
    if (this.clock() - this.lastNewsRefresh < 60_000) return Promise.resolve();
    this.lastNewsRefresh = this.clock();
    return this.newsWork = this.news.refresh(this.shutdown.signal, this.settings.allowRemoteNews === true, this.clock())
      .finally(() => { this.newsWork = undefined; });
  }

  screen(): Promise<void> {
    this.available();
    if (this.settings.shadow?.busy()) throw new Error("Stop shadow capture before running a separate screen.");
    if (this.screenWork) return this.screenWork;
    if (this.clock() - this.lastScreen < 1_000) return Promise.resolve();
    this.lastScreen = this.clock();
    return this.screenWork = this.screenOnce().finally(() => { this.screenWork = undefined; });
  }

  async screenFromDashboard(): Promise<void> {
    if (this.settings.refreshNewsOnScreen && !this.settings.guardedSpot) await this.refreshNews();
    await this.screen();
  }

  private async screenOnce() {
    const generation = this.frameGeneration;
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
      this.queue = page.rows.filter((row) => this.instrumentAllowed(row.id) && (!this.settings.guardedIntegrated || row.quoteAsset === "USDT" &&
        (row.product === "spot" || row.marginAsset === "USDT" && row.contractType === "PERPETUAL"))).sort((a, b) =>
        Number(b.capital?.state === "compatible") - Number(a.capital?.state === "compatible") ||
        Number(b.market?.freshness === "fresh" ? b.market.volume24hQuote : 0) -
        Number(a.market?.freshness === "fresh" ? a.market.volume24hQuote : 0) || a.id.localeCompare(b.id)).map((row) => row.id);
      this.checked = page.rows.length ? this.checked + page.rows.length : this.eligible;
    }
    const positions = this.settings.prioritized?.() ?? [];
    const index = positions.length ? this.priorityCursor % positions.length : 0;
    const holding = positions[index];
    this.priorityCursor = positions.length ? (index + 1) % positions.length : 0;
    const priority = holding !== undefined && this.settings.catalogue.find(holding)?.quoteAsset === "USDT" ? holding : undefined;
    const chosen = this.queue.shift();
    const integrated = this.settings.guardedIntegrated;
    const held = integrated && this.settings.guardedOpenPositions?.()[0];
    const detailFirst = held || (integrated && ++this.guardedScreenTurn % 3 === 0 ? chosen ?? priority : priority ?? chosen);
    const ids = integrated ? detailFirst ? [detailFirst] : [] :
      [...new Set([priority, chosen].filter((id): id is BinanceInstrumentId => id !== undefined))].slice(0, detailedLimit);
    for (const id of ids) {
      this.shutdown.signal.throwIfAborted();
      const detail = await this.settings.market.detail(id, "1m", undefined, { context: "5m" });
      this.shutdown.signal.throwIfAborted();
      if (generation !== this.frameGeneration) return;
      if (!detail) continue;
      for (const value of this.observe(detail, generation === this.frameGeneration)) {
        if (id !== chosen && !this.settings.guardedIntegrated?.has(id)) continue;
        const key = `${id}:${value.strategyId}`;
        this.signals.delete(key);
        this.signals.set(key, value);
        if (this.signals.size > watchLimit) this.signals.delete(this.signals.keys().next().value!);
      }
    }
    this.latestScreen = { eligible: this.eligible, checked: Math.min(this.checked, this.eligible), detailed: ids.length,
      asOf: this.clock(), signals: [] };
    if (this.queue.length === 0) {
      if (this.checked >= this.eligible) { this.page = 1; this.checked = 0; }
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
    this.run = { id, state: "running", instrumentId: dataset.instrumentId, interval: dataset.interval, source: dataset.source, strategyId, version: "1",
      datasetId: dataset.id, fingerprint: dataset.fingerprint, newsFingerprint: createHash("sha256").update(JSON.stringify(news)).digest("hex"),
      ...(selected && { futuresFee: selected }),
      capital: capital.toFixed(), trainPercent: train, bars: dataset.depth.length, processed: 0, error: null,
      inSample: null, outOfSample: null, directions: null, folds: [], curve: [] };
    const controller = new AbortController();
    this.job = controller;
    const signal = AbortSignal.any([this.shutdown.signal, controller.signal]);
    const running = this.run;
    this.researchWork = backtest(dataset, strategyId, capital, train, news, signal, (processed) => {
      running.processed = processed;
    }, selected ? { selected, selectedAt } : undefined).then((result) => {
      if (signal.aborted) { running.state = "cancelled"; return; }
      Object.assign(running, result, { state: "completed" });
      this.results.push(running);
      if (this.results.length > comparisonLimit) this.results.shift();
    }).catch((error: unknown) => {
      running.state = signal.aborted ? "cancelled" : "failed";
      if (!signal.aborted) running.error = error instanceof Error ? error.message : "Replay failed.";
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
    const signals = [...this.signals.values()].map((entry) => {
      const expired = now >= (entry.expiresAt ?? entry.at + 15_000);
      const inactive = entry.decision === "conditional" && this.settings.guardedSessionRunning?.() === false;
      const previousFee = entry.analysis?.economics?.futuresFee;
      const currentFee = previousFee && this.settings.futuresFee?.(previousFee.symbol, now);
      const feeChanged = previousFee && (!currentFee || futuresFeeIdentity(previousFee) !== futuresFeeIdentity(currentFee));
      if (!expired && !inactive && !feeChanged) return entry;
      return { ...entry, side: null, entry: null, stop: null, target: null, rank: null, expectedNet: null, analysis: undefined,
        decision: "abstain" as const, reason: expired ? "Detailed evidence expired." :
          feeChanged ? "Futures fee evidence changed. Wait for a fresh evaluation." : "Guarded research session is closed to entries." };
    }).sort((a, b) => b.rank !== null && a.rank !== null ? new Decimal(b.rank).cmp(a.rank) :
      Number(b.rank !== null) - Number(a.rank !== null) || Number(b.decision === "conditional") - Number(a.decision === "conditional"));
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
      screen: this.latestScreen && { ...this.latestScreen, signals }, run: this.run,
      datasets: (this.settings.dataset ?? []).map((item) => ({ id: item.id, instrumentId: item.instrumentId, interval: item.interval,
        bars: item.depth.length, source: item.source, trainPercent: item.trainPercent })),
      comparisons: this.results, ...(validationView && { validation: validationView }), ...(shadowView && { shadow: shadowView }) };
  }

  home() {
    const view = this.snapshot(false);
    return { signals: view.screen?.signals.slice(0, 6) ?? [], news: view.news.events.slice(0, 3),
      summaries: view.comparisons.slice(-6).flatMap((run) => run.outOfSample
        ? [{ strategyId: run.strategyId, source: run.source, trades: run.outOfSample.trades, netPnl: run.outOfSample.netPnl }] : []) };
  }

  async close() {
    this.shutdown.abort();
    await Promise.allSettled([this.researchWork, this.newsWork, this.screenWork, this.settings.shadow?.close()]);
  }
}
