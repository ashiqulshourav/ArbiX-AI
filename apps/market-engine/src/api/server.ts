import { createInterface, type Interface } from "node:readline";
import { isAbsolute, join } from "node:path";
import { existsSync } from "node:fs";
import { buildApiApp } from "./app.js";
import { loadLocalDashboard, LOCAL_DASHBOARD_PORT } from "./local-dashboard.js";
import { acquireLocalSession } from "./local-session-lock.js";
import { createServerShutdown } from "./server-shutdown.js";
import { assertTerminalProductEnvironment, DEFAULT_API_HOST, readOnlyPreviewEnabled, terminalLaunchEnvironment } from "./server-config.js";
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
import { takeBinanceReadOnlyAccount } from "../sessions/binance-read-only-account.js";
import { loadFuturesFees } from "../config/futures-fees.js";

const port = LOCAL_DASHBOARD_PORT;
const host = DEFAULT_API_HOST;
const fixturePreview = process.argv.includes("--preview");
const packaged = existsSync(new URL("../../../../production-release.json", import.meta.url));
const binanceAccount = takeBinanceReadOnlyAccount(process.env, !fixturePreview && !packaged && !readOnlyPreviewEnabled(process.env) &&
  !process.env.ARBIX_GUARDED_SPOT_RESEARCH_DIR && !process.env.ARBIX_RESEARCH_SHADOW_DIR);
const environment = terminalLaunchEnvironment(process.env, fixturePreview);
assertTerminalProductEnvironment(environment);
const futuresFee = loadFuturesFees(fixturePreview ? undefined : environment.ARBIX_FUTURES_FEES,
  (symbol, now) => binanceAccount.futuresFee(symbol, now));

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
  const guarded = guardedSpotProfile(environment, packaged);
  const researchCatalogue = guarded && guardedSpotCatalogue(guarded.directory);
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
    const control = {
      sessionEntry: (now: number) => tradingSession?.blockEntry(now) ?? (tradingSession ? null : "No active paper session."),
      sessionFault: (reason: string) => tradingSession?.disconnected(reason),
      onEntry: () => tradingSession?.entryCommitted(),
      operatorGuard: (input: Parameters<PaperTerminalPortfolio["guardOperator"]>[0]) => portfolio?.guardOperator(input) ?? null,
    };
    const spot = createSpotPaperSession(guarded?.environment ?? environment, {
      ...control,
      entryGuard: (gross, loss, now) => portfolio?.guardSpot(gross, loss, now) ?? null,
      exitProtection: (now) => portfolio?.lossLimitReached(now) ?? false,
      onSample: (now) => portfolio?.observe(now),
      researchEntries: (id, now) => (guarded ? research?.guardedSpotEntries(id, now) : research?.approvedSpot(id, now)) ?? [],
      ...(researchCatalogue && { guardedResearch: researchCatalogue.evidence }),
      researchManaged: (id) => research?.managesSpot(id) ?? false,
      researchDecision: (key, id, now, interval) => research?.paperDecision(key, id, "LONG", now, true, interval) ?? "unavailable",
    });
    if (spot) ({ spotRuntime, engineDatabase } = spot);
    futuresSession = createFuturesPaperSession(environment, spotRuntime?.journal(Date.now()).budget ?? "0", {
      ...control,
      fee: futuresFee,
      portfolio: () => portfolio?.forFutures(Date.now()) ??
        { gross: null, loss: null, equity: null, realized: "0", blocked: true, drawdown: null },
      onSample: (now) => portfolio?.observe(now),
      researchDecision: (key, id, side, now, entered) => research?.paperDecision(key, id, side, now, entered) ?? "unavailable",
    });
    const productDatabase = futuresSession?.database ?? engineDatabase;
    if (productDatabase) {
      const limits = paperPortfolioLimits(environment);
      portfolio = new PaperTerminalPortfolio(spotRuntime, futuresSession?.runtime, productDatabase,
        limits.ceiling, limits.maxLoss, engineDatabase, limits.correlated, interactive && !guarded && !packaged);
    }
    const cataloguePath = environment.ARBIX_BINANCE_CATALOGUE_PATH;
    const catalogue = researchCatalogue?.catalogue ?? (cataloguePath ? createReloadableBinanceCatalogue(cataloguePath, futuresFee)
      : portfolio ? loadBinanceCatalogue(undefined) : binanceCatalogueFixture);
    const openPositions = () => [...(spotRuntime?.marketWatchPositions() ?? []),
      ...[...(futuresSession?.runtime.ledger.openPositions() ?? [])].map((row) => row.instrumentId)];
    const intelligence = new BinanceMarketIntelligence(catalogue, {
      publicReads: (Boolean(guarded) || !shadowDirectory && environment.ARBIX_MARKET_INTELLIGENCE_PUBLIC === "1") && interactive,
      shadowReads: interactive && Boolean(shadowDirectory),
      charts: spotRuntime?.marketChartCache(),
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
      shadow, guardedSpot: Boolean(guarded),
      instrumentAllowed: (id) => portfolio?.operator?.permits(id, catalogue.find(id)?.baseAsset) ?? true,
      newsSourceAllowed: (id) => !portfolio?.operator?.policy.mutedNewsSources.includes(id),
      strategyAllowed: (key) => portfolio?.operator?.strategyEnabled(key) ?? true,
      ...(guarded && { guardedSessionRunning: () => tradingSession?.snapshot().state === "RUNNING" }) });
    if (portfolio && interactive) {
      tradingSession = new PaperSession(spotRuntime, futuresSession?.runtime, (now) => {
        if (!guarded && spotRuntime?.status.automation && !spotRuntime.sessionInstruments().some((id) => research?.hasSpotApproval(id, now))) {
          return "Spot automation needs a current reviewed strategy approval for an enrolled instrument.";
        }
        if (futuresSession?.runtime.status.automation && !futuresSession.runtime.sessionInstruments(now).some((id) => research?.isEligible(id))) {
          return "Futures automation needs an unconsumed eligible reviewed strategy plan.";
        }
        const blocker = portfolio!.sessionPreflight(now) ?? portfolio!.monthlyBlock(now);
        if (!blocker) research?.clearSessionFrames();
        return blocker;
      }, () => research!.screen(), Date.now, researchCatalogue && { ...guardedSpotScope, prepare: researchCatalogue.prepare,
        evidenceTotals: () => spotRuntime!.researchEvidenceTotals() }, portfolio.operator ? {
        limits: () => ({ maxMinutes: portfolio!.operator!.policy.maxMinutes, maxEntries: portfolio!.operator!.policy.maxEntries }),
        risk: (now) => portfolio!.monthlyBlock(now),
      } : undefined);
    }
    app = buildApiApp(dashboardDirectory, spotRuntime, catalogue, intelligence, portfolio, research, tradingSession, binanceAccount, futuresFee);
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
