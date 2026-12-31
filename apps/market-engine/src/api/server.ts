import { createInterface, type Interface } from "node:readline";
import { terminalInstrumentId } from "@arbix/shared-types";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { buildApiApp } from "./app.js";
import { loadLocalDashboard, LOCAL_DASHBOARD_PORT } from "./local-dashboard.js";
import { acquireLocalSession } from "./local-session-lock.js";
import { createServerShutdown } from "./server-shutdown.js";
import { assertTerminalProductEnvironment, binanceAccountReadAllowed, continuousPaperEnabled, DEFAULT_API_HOST,
  readOnlyPreviewEnabled, resolveMarketSymbols, terminalLaunchEnvironment } from "./server-config.js";
import { createSpotPaperSession } from "../spot/create-spot-paper-session.js";
import { createReloadableBinanceCatalogue, loadBinanceCatalogue } from "../market/load-binance-catalogue.js";
import { binanceCatalogueFixture } from "../market/binance-catalogue-fixture.js";
import { BinanceMarketIntelligence } from "../market/binance-market-intelligence.js";
import { createFuturesPaperSession, paperPortfolioLimits } from "../futures/create-futures-paper-session.js";
import { PaperTerminalPortfolio } from "../portfolio/paper-terminal-portfolio.js";
import { readApprovalProjection, researchConfiguration, ResearchWorkspace } from "../research/research-workspace.js";
import { loadValidation } from "../research/validation-progress.js";
import { ShadowResearchSession } from "../research/shadow-session.js";
import { PaperSession } from "../sessions/paper-session.js";
import { guardedSpotProfile, guardedSpotScope } from "../research/guarded-spot-profile.js";
import { guardedSpotCatalogue } from "../research/guarded-spot-catalogue.js";
import { guardedIntegratedProfile } from "../research/guarded-integrated-profile.js";
import { paperHostGate } from "../sessions/host-resource-gate.js";
import { takeBinanceReadOnlyAccount } from "../sessions/binance-read-only-account.js";
import { loadFuturesFees } from "../config/futures-fees.js";
import { applyCapitalPolicy } from "../market/futures-capital-screen.js";
import { createContinuousCatalogue } from "../market/continuous-catalogue.js";
import { loadSpotFeeConfig } from "../config/spot-fee-config.js";
import { continuousResearchProfile, expandedResearchSessionDefaults, standaloneResearchSessionDefaults } from "../research/continuous-research-profile.js";
import { defaultContinuousNews } from "../research/global-news-registry.js";
import { parseNewsSources } from "../research/news-evidence.js";
import { paperAdmissionJournal } from "../portfolio/paper-admission-journal.js";
import { paperDecisionTimeline } from "../portfolio/paper-decision-timeline.js";

const port = LOCAL_DASHBOARD_PORT;
const host = DEFAULT_API_HOST;
const fixturePreview = process.argv.includes("--preview");
const releaseRoot = new URL("../../../../", import.meta.url);
const packaged = existsSync(new URL("production-release.json", releaseRoot));
const binanceAccount = takeBinanceReadOnlyAccount(process.env, !fixturePreview && binanceAccountReadAllowed(process.env, packaged));
const environment = terminalLaunchEnvironment(process.env, fixturePreview);
assertTerminalProductEnvironment(environment);
const futuresFee = loadFuturesFees(fixturePreview ? undefined : environment.ARBIX_FUTURES_FEES,
  (symbol, now) => binanceAccount.futuresFee(symbol, now));
const resource = paperHostGate();

let session: ReturnType<typeof acquireLocalSession> | undefined;
type SpotSession = NonNullable<ReturnType<typeof createSpotPaperSession>>;
let spotRuntime: SpotSession["spotRuntime"] | undefined;
let engineDatabase: SpotSession["engineDatabase"] | undefined;
let futuresSession: ReturnType<typeof createFuturesPaperSession>;
let portfolio: PaperTerminalPortfolio | undefined;
let research: ResearchWorkspace | undefined;
let tradingSession: PaperSession | undefined;
let app: ReturnType<typeof buildApiApp> | undefined;
let terminal: Interface | undefined;
let shutdownTask: Promise<void> | undefined;
const startup = new AbortController();

const finishShutdown = createServerShutdown(async () => {
  await tradingSession?.halt(false);
  if (portfolio) return portfolio.close();
  if (spotRuntime) return spotRuntime.stopForProcessExit();
  if (!futuresSession) return { state: "STOPPED" };
  await futuresSession.runtime.stop();
  return { state: futuresSession.runtime.status.latched ? "ERROR" : "STOPPED", unresolvedExecutionCount: futuresSession.runtime.status.openPositions };
}, async () => {
  try {
    await app?.close();
  } finally {
    try {
      try { futuresSession?.database.close(); } finally { engineDatabase?.close(); }
    } finally {
      session?.close();
    }
  }
});

async function shutdown(startupFailed = false): Promise<void> {
  const result = await finishShutdown();
  for (const error of result.failures) {
    console.error("Shutdown failed:", error);
  }
  process.exitCode = startupFailed ? 1 : result.exitCode;
  if (result.exitCode === 0 && !startupFailed && app) {
    console.info(engineDatabase || futuresSession ? "ArbiX API and paper database closed." : "ArbiX API closed. No paper ledger was opened.");
  }
  if (process.connected) process.disconnect?.();
}

function requestShutdown(reason: string): void {
  if (shutdownTask) return;
  console.info(`${reason}. Shutting down.`);
  startup.abort();
  shutdownTask = shutdown();
  terminal?.close();
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => requestShutdown(`Received ${signal}`));
}
if (process.send) {
  const onDisconnect = () => requestShutdown("API supervisor requested shutdown");
  process.once("disconnect", onDisconnect);
  if (!process.connected) onDisconnect();
}

try {
  const integrated = guardedIntegratedProfile(environment, packaged);
  const guarded = guardedSpotProfile(environment, packaged);
  const profile = integrated ?? guarded;
  const packagedResearchState = packaged && (process.argv.includes("--continuous-guarded-research") || process.argv.includes("--expanded-guarded-research"))
    ? resolve(fileURLToPath(releaseRoot), "..", "..", "state") : undefined;
  const experimental = continuousResearchProfile(environment, packaged, packagedResearchState);
  const paperEnvironment: NodeJS.ProcessEnv = experimental?.environment ?? profile?.environment ?? environment;
  const spotFees = loadSpotFeeConfig(paperEnvironment, Boolean(experimental));
  const continuous = continuousPaperEnabled(environment, packaged) || experimental ? createContinuousCatalogue([
    ...(paperEnvironment.ARBIX_SPOT_PAPER === "1" ? ["spot" as const] : []),
    ...(paperEnvironment.ARBIX_FUTURES_PAPER === "1" ? ["usdm" as const] : []),
  ], spotFees, futuresFee, fetch, Date.now, experimental?.directory) : undefined;
  const spotAllowlist = continuous && resolveMarketSymbols(environment.ARBIX_MARKET_SYMBOLS);
  let selectedSpot: readonly string[] = [];
  let rotateAfter = 0;
  const researchCatalogue = profile && guardedSpotCatalogue(profile.directory, fetch, integrated?.spot);
  const spotId = integrated && terminalInstrumentId("spot", integrated.spot);
  const futuresId = integrated && terminalInstrumentId("usdm", integrated.futures);
  if (!shutdownTask) {
    const state = environment.ARBIX_PRODUCTION_STATE;
    if (state && (!isAbsolute(state) || !packaged)) {
      throw new Error("Only a packaged release can configure a separate Production state path.");
    }
    session = acquireLocalSession(state && join(state, ".arbix-local-session.sqlite"));
  }
  const dashboardDirectory = shutdownTask ? undefined : await loadLocalDashboard(environment);
  const interactive = !readOnlyPreviewEnabled(environment);
  const shadowDirectory = interactive ? environment.ARBIX_RESEARCH_SHADOW_DIR : environment.ARBIX_RESEARCH_SHADOW_PREVIEW_DIR;
  if (shadowDirectory !== undefined && (!isAbsolute(shadowDirectory) || environment.ARBIX_PRODUCTION_STATE !== undefined ||
      packaged ||
      [environment.ARBIX_SPOT_PAPER, environment.ARBIX_FUTURES_PAPER, environment.ARBIX_SPOT_PAPER_AUTOMATION,
        environment.ARBIX_FUTURES_PAPER_AUTOMATION].some((value) => value !== undefined && value !== "0"))) {
    throw new Error("Shadow research requires an absolute Development directory with both paper profiles and automation disabled.");
  }
  const configuration = shutdownTask ? undefined : await researchConfiguration(environment.ARBIX_RESEARCH_CONFIG, interactive);
  const validation = shutdownTask ? undefined : await loadValidation(environment.ARBIX_RESEARCH_VALIDATION_PATH, startup.signal);
  const approvalProjection = validation && !interactive ? await readApprovalProjection(environment.ARBIX_RESEARCH_CONFIG) : undefined;
  if (shutdownTask) {
    await shutdownTask;
  } else {
    let journal: ReturnType<typeof paperAdmissionJournal> | undefined;
    let timeline: ReturnType<typeof paperDecisionTimeline> | undefined;
    let admissionWarning = false;
    const auditSession = () => tradingSession?.auditSession ?? null;
    const auditId = () => tradingSession?.auditId ?? null;
    const control = {
      sessionEntry: (now: number) => tradingSession?.admitEntry(now) ?? (tradingSession ? null : "No active paper session."),
      sessionFault: (reason: string) => tradingSession?.disconnected(reason),
      onEntry: () => tradingSession?.entryCommitted(),
      operatorGuard: (input: Parameters<PaperTerminalPortfolio["guardOperator"]>[0]) => portfolio?.guardOperator(input) ?? null,
      decisionSession: auditSession,
      decisionSessionId: auditId,
      researchEvidence: (...args: Parameters<ResearchWorkspace["entryEvidence"]>) => research?.entryEvidence(...args) ?? null,
      admissionEvidence: (input: Parameters<ReturnType<typeof paperAdmissionJournal>["record"]>[0]) => {
        try { journal?.record({ ...input, session: auditSession(), sessionId: auditId() }); }
        catch {
          if (!admissionWarning) console.warn("Paper admission evidence could not be recorded.");
          admissionWarning = true;
        }
      },
    };
    const spot = createSpotPaperSession(paperEnvironment, {
      ...control,
      recordDecision: (item) => timeline?.record([item]),
      fees: spotFees,
      entryGuard: (gross, loss, now) => portfolio?.guardSpot(gross, loss, now) ?? null,
      exitProtection: (now) => portfolio?.lossLimitReached(now) ?? false,
      onSample: (now) => portfolio?.observe(now),
      researchEntries: (id, now) => (integrated || experimental ? research?.integratedSpotEntries(id, now) :
        guarded ? research?.guardedSpotEntries(id, now) : research?.approvedSpot(id, now)) ?? [],
      ...(researchCatalogue && { guardedResearch: researchCatalogue.evidence, discover: researchCatalogue.discover }),
      ...(continuous && { selectSymbols: () => selectedSpot, discover: continuous.discoverSpot, continuousRules: continuous.spotRules }),
      ...(experimental && continuous && { continuousResearch: true, expandedResearch: experimental.expanded, guardedResearch: continuous.evidence,
        trailingStop: (position, now) => research?.positionGuidance(position, now).researchGuidance?.stop ?? null,
        positionStructure: (...args) => research?.positionStructure(...args) ?? { key: "unavailable", reason: "Position structure unavailable.",
          trail: null, exit: false, evidence: null } }),
      integratedResearch: Boolean(integrated),
      researchManaged: (id) => research?.managesSpot(id) ?? false,
      researchDecision: (key, id, now, interval) => research?.paperDecision(key, id, "LONG", now, true, interval) ?? "unavailable",
    });
    if (spot) ({ spotRuntime, engineDatabase } = spot);
    const futuresEligible = (symbol: string, now: number) => {
      const id = terminalInstrumentId("usdm", symbol);
      const instrument = continuous?.catalogue.find(id, now);
      return !!instrument?.capital && research?.isEligible(id) === true &&
        applyCapitalPolicy(instrument.capital, true, portfolio?.operator?.policy).state === "compatible" && !!futuresSession?.fundingInterval(symbol, now);
    };
    futuresSession = createFuturesPaperSession(paperEnvironment, spotRuntime?.journal(Date.now()).budget ?? "0", {
      ...control,
      fee: futuresFee,
      portfolio: () => portfolio?.forFutures(Date.now()) ??
        { gross: null, loss: null, equity: null, realized: "0", blocked: true, drawdown: null },
      onSample: (now) => portfolio?.observe(now),
      researchDecision: (key, id, side, now, entered) => research?.paperDecision(key, id, side, now, entered, experimental ? "15m" : "1m") ?? "unavailable",
      ...(integrated && futuresId && { integratedResearch: { symbol: integrated.futures, signal: (_symbol, now) => research?.guardedSignal(futuresId, now) } }),
      ...(continuous && { onMarketUnavailable: (reason: string) => tradingSession?.futuresUnavailable(reason) ?? false, continuousEligible: futuresEligible }),
      ...(experimental && { trailingStop: (position: Parameters<ResearchWorkspace["positionGuidance"]>[0], now: number) =>
        research?.positionGuidance(position, now).researchGuidance?.stop ?? null,
        expandedResearch: experimental.expanded,
        positionStructure: (...args) => research?.positionStructure(...args) ?? { key: "unavailable", reason: "Position structure unavailable.",
          trail: null, exit: false, evidence: null },
        continuousResearch: {
          select: (symbols: readonly string[], at: number) => {
            const preferred = research?.shortlist("usdm", at) ?? [];
            const available = symbols.filter((symbol) => futuresEligible(symbol, at));
            return [...new Set([...preferred.map((id) => id.split(":")[2]!).filter((symbol) => available.includes(symbol)), ...available])];
          }, signal: (symbol: string, now: number) => research?.guardedSignal(terminalInstrumentId("usdm", symbol), now),
        } }),
    });
    const productDatabase = futuresSession?.database ?? engineDatabase;
    if (productDatabase) {
      journal = paperAdmissionJournal(productDatabase);
      timeline = paperDecisionTimeline(productDatabase, engineDatabase, futuresSession?.database, auditSession, auditId);
      const limits = paperPortfolioLimits(environment, experimental?.expanded);
      portfolio = new PaperTerminalPortfolio(spotRuntime, futuresSession?.runtime, productDatabase,
        limits.ceiling, limits.maxLoss, engineDatabase, limits.correlated, interactive && !guarded && (!packaged || !!experimental),
        experimental?.expanded ? expandedResearchSessionDefaults : packagedResearchState && experimental ? standaloneResearchSessionDefaults : undefined);
    }
    const cataloguePath = (integrated?.environment ?? environment).ARBIX_BINANCE_CATALOGUE_PATH;
    const overview = continuous?.catalogue ?? (cataloguePath ? createReloadableBinanceCatalogue(cataloguePath, futuresFee) :
      portfolio ? loadBinanceCatalogue(undefined) : binanceCatalogueFixture);
    const catalogue = integrated && researchCatalogue ? Object.assign((query: Parameters<typeof overview>[0], now?: number) => overview(query, now), {
      source: overview.source,
      find: (id: string, now?: number) => id === spotId ? researchCatalogue.catalogue.find(id) ?? overview.find(id, now) : overview.find(id, now),
      isEligible: (id: string, now?: number) => id === spotId ? researchCatalogue.catalogue.isEligible(id, now) : overview.isEligible(id, now),
    }) : researchCatalogue?.catalogue ?? overview;
    if (integrated) Object.defineProperty(catalogue, "source", { get: () => overview.source });
    const openPositions = () => [...(spotRuntime?.marketWatchPositions() ?? []),
      ...[...(futuresSession?.runtime.ledger.openPositions() ?? [])].map((row) => row.instrumentId)];
    const intelligence = new BinanceMarketIntelligence(catalogue, {
      publicReads: (Boolean(profile || continuous) || !shadowDirectory && environment.ARBIX_MARKET_INTELLIGENCE_PUBLIC === "1") && interactive,
      continuous: Boolean(continuous),
      ...((futuresSession?.observationSymbol || integrated) && { publicReadSignal: () =>
        tradingSession?.snapshot().marketReady ? futuresSession?.runtime.chartSignal : undefined }),
      ...(continuous && { publicReadSignal: () => tradingSession?.publicSignal }),
      shadowReads: interactive && Boolean(shadowDirectory),
      charts: portfolio?.marketChartCache() ?? spotRuntime?.marketChartCache(),
      sharedFunding: (symbol) => futuresSession?.runtime.marketFunding(symbol),
      sharedTickers: continuous?.tickers,
      guardedSpotSymbol: integrated?.spot,
      sharedBook: (row) => row.product === "spot" ? spotRuntime?.marketBook(`${row.baseAsset}/${row.quoteAsset}`)
        : futuresSession?.runtime.marketBook(row.symbol),
      openPositions,
    });
    const prioritized = () => [...new Set([...openPositions(), ...(spotRuntime?.sessionInstruments() ?? []),
      ...(futuresSession?.runtime.sessionInstruments(Date.now()) ?? [])])];
    const shadow = shadowDirectory ? new ShadowResearchSession(shadowDirectory, intelligence) : undefined;
    await shadow?.restore(startup.signal, { createDirectory: interactive });
    startup.signal.throwIfAborted();
    research = new ResearchWorkspace({ interactive, catalogue, market: intelligence, prioritized, ...configuration, validation, approvalProjection,
      futuresFee, futuresFundingInterval: futuresSession?.fundingInterval,
      timeline: timeline?.record,
      shadow, guardedSpot: Boolean(guarded),
      ...(continuous && { continuous: { open: openPositions, signal: () => tradingSession?.publicSignal, experimental: !!experimental,
        storage: productDatabase, timeline: timeline?.record }, news: configuration?.news.length ? configuration.news : parseNewsSources(defaultContinuousNews()),
        allowRemoteNews: configuration?.allowRemoteNews ?? true, refreshNewsOnScreen: false }),
      ...(experimental && { approvals: [], approvalProjection: [], paperReviews: [] }),
      ...(integrated && spotId && futuresId && { guardedIntegrated: new Set([spotId, futuresId]), approvals: [],
        guardedOpenPositions: openPositions, allowRemoteNews: false, refreshNewsOnScreen: Boolean(configuration?.news?.length) }),
      instrumentAllowed: (id) => portfolio?.operator?.permits(id, catalogue.find(id)?.baseAsset) ?? true,
      newsSourceAllowed: (id) => !portfolio?.operator?.policy.mutedNewsSources.includes(id),
      strategyAllowed: (key) => portfolio?.operator?.strategyEnabled(key) ?? true,
      ...((profile || continuous) && { guardedSessionRunning: () => continuous ? tradingSession?.entryMarketReady === true : tradingSession?.snapshot().state === "RUNNING" }) });
    if (portfolio && interactive) {
      const selectSpot = (now: number, preferred: readonly string[] = [], exclude: ReadonlySet<string> = new Set()) => {
        if (!continuous || !spotRuntime?.status.automation) return [];
        return continuous.spotSymbols(experimental ? null : research!.approvedSpotInstruments(now), spotRuntime.availableCash(), now,
          (id) => !exclude.has(id) && research!.instrumentAllowed(terminalInstrumentId("spot", id.split(":")[2]!)) &&
            (!spotAllowlist || spotAllowlist.some((symbol) => id === terminalInstrumentId("spot", `${symbol}USDT`))), preferred);
      };
      tradingSession = new PaperSession(spotRuntime, futuresSession?.runtime, (now) => {
        if (futuresSession?.observationSymbol) {
          const instrument = catalogue.find(`binance:usdm:${futuresSession.observationSymbol}`, now);
          const allowed = instrument && (portfolio!.operator?.permits(instrument.id, instrument.baseAsset) ?? true);
          if (!allowed) return "The observation instrument is outside the reviewed catalogue or operator policy.";
          if (instrument.capital && applyCapitalPolicy(instrument.capital, true, portfolio!.operator?.policy).state !== "compatible") {
            return "The Futures observation capital screen is stale or incompatible. Refresh reviewed inputs before Start.";
          }
        }
        if (integrated && futuresId && spotId) {
          const contract = catalogue.find(futuresId, now);
          if (!contract?.capital || applyCapitalPolicy(contract.capital, research!.instrumentAllowed(futuresId), portfolio!.operator?.policy).state !== "compatible" ||
              !research!.instrumentAllowed(spotId) || !research!.isEligible(futuresId) ||
              !futuresSession?.fundingInterval(integrated.futures, now)) {
            return "Guarded research needs fresh eligible Futures rules, fee, capital, margin and funding evidence and a permitted Spot scope.";
          }
        }
        if (!profile && !continuous && spotRuntime?.status.automation && !spotRuntime.sessionInstruments().some((id) => research?.hasSpotApproval(id, now))) {
          return "Spot automation needs a current reviewed strategy approval for an enrolled instrument.";
        }
        if (!integrated && !continuous && futuresSession?.runtime.status.automation && !futuresSession.runtime.sessionInstruments(now).some((id) => research?.isEligible(id))) {
          return "Futures automation needs an unconsumed eligible reviewed strategy plan.";
        }
        const blocker = portfolio!.sessionPreflight(now) ?? portfolio!.monthlyBlock(now);
        if (!blocker) research?.clearSessionFrames();
        return blocker;
      }, async () => {
        await research!.screen();
        const now = Date.now();
        if (!continuous || !spotRuntime || spotRuntime.status.mode !== "running" || (!experimental && spotRuntime.status.openPositions) ||
            now < rotateAfter || !tradingSession?.publicSignal || tradingSession.blockEntry(now)) return;
        const preferred = research!.shortlist("spot", now);
        if (!preferred.length) return;
        const next = selectSpot(now, preferred, experimental ? new Set(openPositions().map((id) =>
          terminalInstrumentId("spot", id.split(":")[2]!))) : undefined);
        const enrolled = new Set(spotRuntime.sessionInstruments());
        if (!next.length || next.every((symbol) => enrolled.has(terminalInstrumentId("spot", `${symbol}USDT`)))) return;
        selectedSpot = next;
        rotateAfter = now + 30_000;
        timeline?.record([{ kind: "connectivity", at: now, scope: next.map((symbol) => terminalInstrumentId("spot", `${symbol}USDT`)),
          summary: "Rotating idle Spot subscriptions to eligible shortlist.", detail: { next, retained: spotRuntime.marketWatchPositions() } }]);
        await (experimental ? spotRuntime.rotateCandidates(next) : spotRuntime.rotateFlat(next));
      }, Date.now, researchCatalogue && { ...(integrated ?? guardedSpotScope), integrated: Boolean(integrated),
        prepare: researchCatalogue.prepare,
        evidenceTotals: () => spotRuntime!.researchEvidenceTotals() }, portfolio.operator ? {
        limits: () => ({ maxMinutes: portfolio!.operator!.policy.maxMinutes, maxEntries: portfolio!.operator!.policy.maxEntries }),
        risk: (now, waitingForMarket) => portfolio!.monthlyBlock(now, waitingForMarket),
        entryPacing: () => ({ maxOpen: Math.min(portfolio!.operator!.policy.maxOpenPositions ?? 10, experimental ? 10 : 50),
          cooldownMs: Math.max(experimental?.expanded ? 5 : 1, portfolio!.operator!.policy.entryCooldownSeconds ?? 5) * 1000 }),
      } : undefined, resource.check, continuous && {
        experimental: Boolean(experimental),
        settled: function* (start) {
          yield* spotRuntime?.sessionCloses(start) ?? [];
          yield* futuresSession?.runtime.ledger.sessionCloses(start) ?? [];
        },
        refresh: async (signal) => {
          if (await continuous.refresh(signal)) {
            spotRuntime?.refreshSessionRules();
            research!.clearSessionFrames();
          }
        },
        diagnostics: continuous.diagnostics,
        protect: (signal) => research!.refreshOpenPositionFrame(signal),
        lifecycle: (at, summary, detail) => timeline?.record([{ kind: "session", at, summary, detail, scope: openPositions() }]),
        connectivity: (at, summary, issue) => timeline?.record([{ kind: "connectivity", at, summary,
          scope: spotRuntime?.sessionInstruments(), detail: { issue, instruments: spotRuntime?.sessionInstruments() } }]),
        failoverSpot: (now) => {
          if (!spotRuntime || spotRuntime.status.mode !== "running" || spotRuntime.status.openPositions) return false;
          const failed = new Set(selectedSpot.filter((asset) => spotRuntime!.failedMarket(asset, now))
            .map((asset) => terminalInstrumentId("spot", `${asset}USDT`)));
          if (!failed.size) return false;
          const next = selectSpot(now, research!.shortlist("spot", now), failed);
          if (!next.length) return false;
          selectedSpot = next;
          rotateAfter = now + 30_000;
          void spotRuntime.rotateFlat(next);
          return true;
        },
        select: (now) => {
          selectedSpot = selectSpot(now);
          rotateAfter = now + 30_000;
          const spot = selectedSpot.length > 0;
          const futures = !!futuresSession?.runtime.status.automation && futuresSession.runtime.sessionInstruments(now).length > 0;
          return { spot, futures, issue: !spot && !futures ? "No permitted and funded paper instrument has current evidence." :
            spot && futuresSession && !futures ? "Futures parked. Spot is using the existing combined portfolio guard." : undefined };
        },
      }, timeline && ((session) => {
        timeline!.register(session);
      }));
    }
    app = buildApiApp(dashboardDirectory, spotRuntime, catalogue, intelligence, portfolio, research, tradingSession, binanceAccount, futuresFee,
      resource.snapshot, journal?.recent, timeline?.page);
    await app.listen({ port, host });
    if (!shutdownTask) {
      console.log(`ArbiX dashboard and API listening on http://${host}:${port}/`);
      if (guarded) console.info("Guarded BTC breakout v1 research is STOPPED. Only explicit Dashboard Start opens public feeds.");
      else if (portfolio) console.info("Paper engines are stopped.");
      else if (shadow) console.info(interactive ? "Development shadow research is idle. No paper ledger is open."
        : "Read-only preview of saved shadow research. No paper ledger is open.");
      else console.info("Read-only demo. Paper automation and exchange feeds are disabled.");
      if (process.stdin.isTTY) {
        console.info("Press Enter in this terminal to close the local session.");
        terminal = createInterface({ input: process.stdin, terminal: false });
        terminal.once("line", () => requestShutdown("Operator requested session exit"));
        terminal.once("close", () => requestShutdown("Session input closed"));
      }
    }
  }
} catch (error) {
  if (shutdownTask) {
    await shutdownTask;
  } else {
    console.error(error);
    shutdownTask = shutdown(true);
    await shutdownTask;
  }
}
