import Fastify, { type FastifyInstance } from "fastify";
import { binanceInstrumentId, reportingTimeZone, TERMINAL_FUTURES_CHART_SYMBOLS, TERMINAL_INTERVALS,
  type BinanceCatalogueInstrument, type BinanceReadOnlyAccountView } from "@arbix/shared-types";
import { mountLocalDashboard } from "./local-dashboard.js";
import { terminalFixture } from "./terminal-fixture.js";
import type { SpotPaperRuntime } from "../spot/spot-paper-runtime.js";
import { createBinanceCatalogue, readBinanceCatalogueQuery } from "../market/binance-catalogue.js";
import { binanceCatalogueFixture } from "../market/binance-catalogue-fixture.js";
import { BinanceMarketIntelligence } from "../market/binance-market-intelligence.js";
import { applyCapitalPolicy } from "../market/futures-capital-screen.js";
import { readIndicatorPeriods } from "../market/technical-indicators.js";
import { readRegimeContext, readRegimeThresholds } from "../market/market-regime.js";
import { readStructureSettings } from "../market/market-structure.js";
import type { PaperTerminalPortfolio } from "../portfolio/paper-terminal-portfolio.js";
import { ResearchWorkspace } from "../research/research-workspace.js";
import type { PaperSession } from "../sessions/paper-session.js";
import { BinanceReadOnlyAccount } from "../sessions/binance-read-only-account.js";
import type { loadFuturesFees } from "../config/futures-fees.js";
import type { paperHostGate } from "../sessions/host-resource-gate.js";
import type { paperAdmissionJournal } from "../portfolio/paper-admission-journal.js";
import type { paperDecisionTimeline } from "../portfolio/paper-decision-timeline.js";

function confirmedPaperExit(body: unknown): boolean {
  return typeof body === "object" && body !== null && "confirmExit" in body && body.confirmExit === true;
}

export function buildApiApp(
  dashboardDirectory?: string,
  spot?: SpotPaperRuntime,
  catalogue = spot ? createBinanceCatalogue() : binanceCatalogueFixture,
  intelligence = new BinanceMarketIntelligence(catalogue),
  paper?: PaperTerminalPortfolio,
  research = new ResearchWorkspace({ interactive: false, market: intelligence, catalogue }),
  tradingSession?: PaperSession,
  binanceAccount = new BinanceReadOnlyAccount(),
  futuresFee?: ReturnType<typeof loadFuturesFees>,
  resources?: ReturnType<typeof paperHostGate>["snapshot"],
  admissionJournal?: ReturnType<typeof paperAdmissionJournal>["recent"],
  decisionTimeline?: ReturnType<typeof paperDecisionTimeline>["page"],
  latestAdmissions?: ReturnType<typeof paperAdmissionJournal>["latest"],
): FastifyInstance {
  const app = Fastify({
    logger: false,
  });
  const prefix = dashboardDirectory === undefined ? "" : "/api";
  const scopedCapital = (row: BinanceCatalogueInstrument | undefined) => row?.capital &&
    applyCapitalPolicy(row.capital, paper?.operator?.permits(row.id, row.baseAsset) ?? true, paper?.operator?.policy);
  const withPaperFee = (view: BinanceReadOnlyAccountView, symbol?: string): BinanceReadOnlyAccountView => {
    if (!futuresFee || view.product !== "usdm") return view;
    const snapshot = view.snapshot?.product === "usdm" ? view.snapshot : null;
    const selected = symbol ?? snapshot?.commission?.symbol ?? snapshot?.bracket?.symbol ?? TERMINAL_FUTURES_CHART_SYMBOLS[0];
    return { ...view, futuresPaperFee: futuresFee(selected, Date.now()), futuresFallbackFee: futuresFee.fallback(selected) };
  };

  const accountRequest = (headers: import("node:http").IncomingHttpHeaders, mutation = false) => {
    const host = headers.host ?? "";
    return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host) && headers["x-arbix-account"] === "read-only" &&
      (headers.origin === `http://${host}` || !mutation && headers.origin === undefined) &&
      (headers["sec-fetch-site"] === undefined || headers["sec-fetch-site"] === "same-origin");
  };
  app.get<{ Params: { product: string } }>(`${prefix}/terminal/binance-account/:product`, async (request, reply) => {
    reply.header("Cache-Control", "no-store, private").header("Cross-Origin-Resource-Policy", "same-origin");
    if (!accountRequest(request.headers)) return reply.code(403).send({ error: "Use the same-origin loopback Binance account view." });
    const { product } = request.params;
    if (product !== "spot" && product !== "usdm") return reply.code(400).send({ error: "Unknown Binance account product." });
    return withPaperFee(binanceAccount.view(product));
  });
  app.post<{ Params: { product: string } }>(`${prefix}/terminal/binance-account/:product/refresh`, { bodyLimit: 512 }, async (request, reply) => {
    reply.header("Cache-Control", "no-store, private").header("Cross-Origin-Resource-Policy", "same-origin");
    if (!accountRequest(request.headers, true) || request.headers["content-type"] !== "application/json") {
      return reply.code(403).send({ error: "Binance account refresh requires a same-origin loopback JSON request." });
    }
    const { product } = request.params;
    const body = request.body as { symbol?: unknown } | undefined;
    if ((product !== "spot" && product !== "usdm") || !body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some((key) => key !== "symbol") || body.symbol !== undefined && typeof body.symbol !== "string") {
      return reply.code(400).send({ error: "Invalid Binance account request scope." });
    }
    try { return withPaperFee(await binanceAccount.refresh(product, body.symbol), body.symbol); }
    catch (error) { return reply.code(409).send({ error: error instanceof Error ? error.message : "Binance account refresh failed." }); }
  });
  app.post<{ Params: { product: string } }>(`${prefix}/terminal/binance-account/:product/diagnostic`, { bodyLimit: 512 }, async (request, reply) => {
    reply.header("Cache-Control", "no-store, private").header("Cross-Origin-Resource-Policy", "same-origin");
    if (!accountRequest(request.headers, true) || request.headers["content-type"] !== "application/json") {
      return reply.code(403).send({ error: "Binance connectivity diagnostic requires a same-origin loopback JSON request." });
    }
    const { product } = request.params;
    const body = request.body as Record<string, unknown> | undefined;
    if ((product !== "spot" && product !== "usdm") || !body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).length !== 0) {
      return reply.code(400).send({ error: "Invalid Binance connectivity diagnostic request." });
    }
    try { return withPaperFee(await binanceAccount.diagnose(product)); }
    catch (error) { return reply.code(409).send({ error: error instanceof Error ? error.message : "Binance connectivity diagnostic failed." }); }
  });

  app.get<{ Querystring: { offset?: string; chart?: string; interval?: string; product?: string } }>(`${prefix}/terminal`, async (request, reply) => {
    const { offset, chart, interval, product } = request.query;
    const timeZone = reportingTimeZone(request.headers["x-arbix-reporting-timezone"] ?? "UTC");
    if (timeZone === null) return reply.code(400).send({ error: "Invalid reporting timezone." });
    if (product !== undefined && product !== "spot" && product !== "usdm") return reply.code(400).send({ error: "Unknown paper workspace." });
    const frame = TERMINAL_INTERVALS.find((value) => value === (interval ?? "1m"));
    const shadowPositions = research.shadowPositions();
    const isShadowChart = shadowPositions !== undefined && typeof chart === "string" && /^shadow-[A-Z0-9]{6,19}-[a-z-]{3,24}$/.test(chart);
    const observation = paper?.futures?.status.observationSymbol;
    const futures = observation ? chart === `usdm-${observation}` :
      TERMINAL_FUTURES_CHART_SYMBOLS.some((symbol) => chart === `usdm-${symbol}`) ||
      typeof chart === "string" && chart.startsWith("usdm-") && paper?.futures?.acceptsContract(chart.slice(5));
    if ((offset !== undefined && (!/^\d+$/.test(offset) || !Number.isSafeInteger(Number(offset)))) ||
        !frame || (chart !== undefined && (typeof chart !== "string" ||
          !(isShadowChart ? frame === "1m" : paper || spot ? /^spot-\d{1,12}$/.test(chart) || futures || !!paper?.futures && /^future-\d{1,12}$/.test(chart)
            : /^fixture-\d{1,12}$/.test(chart))))) {
      return reply.code(400).send({ error: "Invalid terminal page or chart." });
    }
    const page = offset === undefined ? undefined : Number(offset);
    const periods = chart === undefined ? undefined : readIndicatorPeriods(new URL(request.url, "http://localhost").searchParams);
    if (periods === null) return reply.code(400).send({ error: "Invalid indicator periods." });
    const selected = chart && (paper || spot) ? await (paper ?? spot)!.chart(chart, frame, periods) : undefined;
    const now = Date.now();
    const capitalSymbol = product === "usdm" ? observation ?? (chart?.startsWith("usdm-") ? chart.slice(5)
      : paper?.futures?.sessionInstruments(now)[0]?.split(":")[2]) : undefined;
    const capital = product === "usdm" && capitalSymbol ? scopedCapital(catalogue.find(`binance:usdm:${capitalSymbol}`, now)) : undefined;
    const paperProjection = paper ? paper.projection(now, page, product, timeZone) :
      spot?.projection(now, product === "usdm" ? undefined : page, timeZone);
    const projection = paperProjection
      ? { ...paperProjection, ...(selected !== undefined && { chart: selected }),
        ...(paperProjection.positions && { positions: { ...paperProjection.positions,
          rows: paperProjection.positions.rows.map((row) => research.positionGuidance(row, now)) } }),
        ...(paperProjection.paperOverview && { paperOverview: { ...paperProjection.paperOverview,
          ...(paperProjection.paperOverview.cohort && page === undefined && chart === undefined && { cohort: {
            ...paperProjection.paperOverview.cohort, latestAdmissions: latestAdmissions?.(),
          } }),
          open: paperProjection.paperOverview.open.map((row) => research.positionGuidance(row, now)) } }) }
      : terminalFixture(now, page, isShadowChart ? undefined : chart, frame, periods, product);
    return reply.header("Cache-Control", "no-store").send({ ...projection,
      ...(capital && { futuresCapital: capital }),
      ...(shadowPositions !== undefined && { shadowPositions }),
      ...(isShadowChart && chart && { chart: research.shadowChart(chart) }),
      ...(page === undefined && chart === undefined && { research: research.home() }),
      ...(tradingSession && { session: tradingSession.snapshot() }) });
  });

  app.get<{ Querystring: { product?: string; offset?: string } }>(`${prefix}/terminal/fills`, async (request, reply) => {
    const { product, offset = "0" } = request.query;
    const page = Number(offset);
    if ((product !== "spot" && product !== "usdm") || !/^\d+$/.test(offset) || !Number.isSafeInteger(page)) {
      return reply.code(400).send({ error: "Invalid paper fill history scope." });
    }
    const rows = paper?.fills(product, page) ?? (product === "spot" ? spot?.fills(page) : undefined);
    return reply.header("Cache-Control", "no-store").send(rows ?? null);
  });

  const policyReason = () => !paper?.operator || !tradingSession ? "Operator policy editing is unavailable in this launch profile."
    : !tradingSession.canEditPolicy() ? "Stop the session and reconcile all positions before editing paper policy." : null;
  const policyView = () => {
    const now = Date.now();
    return paper?.operator?.view(policyReason(), paper.paperBalances(now), research.newsSources(), paper.monthly(now)) ?? null;
  };
  app.get(`${prefix}/terminal/settings`, async (request, reply) => {
    const host = request.headers.host ?? "";
    reply.header("Cache-Control", "no-store, private").header("Cross-Origin-Resource-Policy", "same-origin");
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host) || request.headers.origin && request.headers.origin !== `http://${host}`) {
      return reply.code(403).send({ error: "Use the same-origin loopback settings view." });
    }
    return reply.send(policyView());
  });
  app.put(`${prefix}/terminal/settings`, async (request, reply) => {
    const host = request.headers.host ?? "";
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host) || request.headers.origin !== `http://${host}` ||
        request.headers["content-type"] !== "application/json") return reply.code(403).send({ error: "Settings require a same-origin loopback request." });
    const reason = policyReason();
    if (reason || !paper?.operator) return reply.code(409).send({ error: reason ?? "Paper settings unavailable." });
    try {
      const now = Date.now();
      paper.operator.save(request.body, now, paper.paperBalances(now), research.newsSources(), {
        spot: binanceAccount.availableUsdt("spot"), usdm: binanceAccount.availableUsdt("usdm"),
      });
      research.catalogueRefreshed();
      return reply.header("Cache-Control", "no-store").send(policyView());
    } catch (error) {
      return reply.code(409).send({ error: error instanceof Error ? error.message : "Paper settings could not be saved." });
    }
  });

  app.post<{ Params: { action: string }; Querystring: { product?: string } }>(`${prefix}/terminal/control/:action`, async (request, reply) => {
    if (!spot && !paper) return reply.code(409).send({ error: "The demo profile is read-only." });
    const product = request.query.product ?? "spot";
    if (product !== "spot" && product !== "usdm") return reply.code(400).send({ error: "Invalid paper control product." });
    const engine = product === "usdm" ? paper?.futures : spot;
    if (!engine) return reply.code(404).send({ error: "Paper controls are unavailable for this product." });
    const host = request.headers.host ?? "";
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host) ||
        (request.headers.origin && request.headers.origin !== `http://${host}`) ||
        request.headers["content-type"] !== "application/json") {
      return reply.code(403).send({ error: "Spot paper controls require a same-origin loopback JSON request." });
    }
    try {
      if (tradingSession) {
        if (request.params.action === "emergency-stop") {
          await tradingSession.halt(true, "Operator emergency stop.");
          return tradingSession.snapshot();
        }
        return reply.code(409).send({ error: "Use the unified trading session controls." });
      }
      switch (request.params.action) {
        case "start": await engine.start(); break;
        case "recover":
          if (!confirmedPaperExit(request.body)) throw new Error("Confirm reduce-only settlement to reconcile and drain.");
          await engine.start(true); break;
        case "stop": await (paper ?? engine).stop(); break;
        case "emergency-stop": await (paper ?? engine).stop(true); break;
        case "reset": engine.reset(); break;
        default: return reply.code(404).send({ error: "Unknown Spot paper control." });
      }
      return engine.status;
    } catch (error) {
      return reply.code(409).send({ error: error instanceof Error ? error.message : "Spot paper control failed." });
    }
  });

  app.get(`${prefix}/health`, async () => ({
    status: "ok",
    service: "arbix-market-engine",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    mode: "paper-only",
    executionReady: false,
    ...(resources && { resources: resources() }),
    retainedMarketData: intelligence.cacheUsage(),
  }));

  const localEvidence = (headers: import("node:http").IncomingHttpHeaders) => {
    const host = headers.host ?? "";
    return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host) &&
      (!headers.origin || headers.origin === `http://${host}`) && (!headers["sec-fetch-site"] || headers["sec-fetch-site"] === "same-origin");
  };
  app.get(`${prefix}/terminal/admission-journal`, async (request, reply) => {
    if (!localEvidence(request.headers)) {
      return reply.code(403).send({ error: "Use the same-origin loopback paper evidence view." });
    }
    return reply.header("Cache-Control", "no-store").send({ rows: admissionJournal?.() ?? [] });
  });
  app.get<{ Querystring: Record<string, unknown> }>(`${prefix}/terminal/decision-timeline`, async (request, reply) => {
    if (!localEvidence(request.headers)) return reply.code(403).send({ error: "Use the same-origin loopback paper evidence view." });
    reply.header("Cache-Control", "no-store");
    if (!decisionTimeline) return reply.send({ available: false, rows: [], next: null, sessions: [], dropped: 0 });
    try { return reply.send(decisionTimeline(request.query)); }
    catch (error) {
      if (error instanceof Error && error.message.startsWith("Invalid timeline ")) return reply.code(400).send({ error: error.message });
      return reply.code(503).send({ error: "Stored trading evidence is temporarily unavailable." });
    }
  });

  const catalogueRefresh = new AbortController();
  app.addHook("preClose", async () => { catalogueRefresh.abort(); await binanceAccount.close(); });
  app.addHook("onClose", async () => { await Promise.all([intelligence.close(), research.close()]); });
  app.post<{ Params: { action: string } }>(`${prefix}/terminal/session/:action`, async (request, reply) => {
    if (!tradingSession) return reply.code(409).send({ error: "Trading sessions are unavailable in the read-only profile." });
    const host = request.headers.host ?? "";
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host) ||
        request.headers.origin && request.headers.origin !== `http://${host}` || request.headers["content-type"] !== "application/json") {
      return reply.code(403).send({ error: "Session controls require a same-origin loopback JSON request." });
    }
    try {
      switch (request.params.action) {
        case "start": tradingSession.start(request.body); break;
        case "pause-entries": tradingSession.setEntriesPaused(true); break;
        case "resume-entries": tradingSession.setEntriesPaused(false); break;
        case "stop":
          if (tradingSession.snapshot().openPositions > 0 && !confirmedPaperExit(request.body)) {
            throw new Error("Confirm that Stop & Drain can settle open positions.");
          }
          tradingSession.drain(); break;
        case "emergency-stop": await tradingSession.halt(true, "Operator emergency stop."); break;
        case "monitor": tradingSession.resumeMonitoring(); break;
        case "analyze-residuals": {
          const body = request.body as { confirmResidualAnalysis?: unknown } | null;
          if (body?.confirmResidualAnalysis !== true) throw new Error("Confirm analysis only with residual exposure retained.");
          tradingSession.startResidualAnalysis();
          break;
        }
        case "stop-residual-analysis": tradingSession.stopResidualAnalysis(); break;
        case "quarantine-residuals": {
          const body = request.body as { confirmResidualQuarantine?: unknown } | null;
          if (body?.confirmResidualQuarantine !== true) throw new Error("Explicitly authorize retained residuals and unrelated Spot paper entries.");
          tradingSession.startResidualQuarantine();
          break;
        }
        case "recover":
          if (!confirmedPaperExit(request.body)) throw new Error("Confirm reduce-only settlement to reconcile and drain.");
          tradingSession.recover(); break;
        case "reset": tradingSession.reset(); break;
        default: return reply.code(404).send({ error: "Unknown session action." });
      }
      return reply.header("Cache-Control", "no-store").send(tradingSession.snapshot());
    } catch (error) {
      return reply.code(409).send({ error: error instanceof Error ? error.message : "Session control failed." });
    }
  });
  app.get(`${prefix}/terminal/research`, async (_request, reply) =>
    reply.header("Cache-Control", "no-store").send(research.snapshot()));
  app.post<{ Params: { action: string } }>(`${prefix}/terminal/research/:action`, async (request, reply) => {
    if (!research.snapshot(false).interactive) return reply.code(409).send({ error: "Research actions are disabled in read-only preview." });
    const host = request.headers.host ?? "";
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host) ||
        request.headers.origin && request.headers.origin !== `http://${host}` || request.headers["content-type"] !== "application/json") {
      return reply.code(403).send({ error: "Research actions require a same-origin loopback JSON request." });
    }
    try {
      switch (request.params.action) {
        case "catalogue":
          if (!("refresh" in catalogue) || typeof catalogue.refresh !== "function") {
            return reply.code(409).send({ error: "Configure a local authoritative catalogue file before launch." });
          }
          await catalogue.refresh(catalogueRefresh.signal);
          research.catalogueRefreshed();
          break;
        case "screen": await research.screenFromDashboard(); break;
        case "news": await research.refreshNews(); break;
        case "replay": research.start(request.body); break;
        case "cancel": research.cancel(); break;
        case "shadow-start": research.startShadow(request.body); break;
        case "shadow-stop": await research.stopShadow(); break;
        case "pattern-shadow-start": research.startPatternShadow(request.body); break;
        case "pattern-shadow-stop": await research.stopPatternShadow(); break;
        default: return reply.code(404).send({ error: "Unknown research action." });
      }
      return reply.header("Cache-Control", "no-store").send(research.snapshot());
    } catch (error) {
      return reply.code(409).send({ error: error instanceof Error ? error.message : "Research action failed." });
    }
  });
  app.get(`${prefix}/terminal/catalogue`, async (request, reply) => {
    const params = new URL(request.url, "http://localhost").searchParams;
    const query = readBinanceCatalogueQuery(params);
    reply.header("Cache-Control", "no-store");
    if (!query) return reply.code(400).send({ error: "Invalid catalogue page or filters." });
    const page = await intelligence.screen(catalogue(query), query.product, params.get("refresh") === "1");
    return { ...page, rows: page.rows.map((row) => row.capital ? { ...row, capital: scopedCapital(row) } : row) };
  });
  app.get(`${prefix}/terminal/intelligence`, async (request, reply) => {
    const params = new URL(request.url, "http://localhost").searchParams;
    const id = params.get("id");
    const interval = TERMINAL_INTERVALS.find((item) => item === (params.get("interval") ?? "1h"));
    reply.header("Cache-Control", "no-store");
    if (!id || id.length > 80 || !interval || params.getAll("id").length > 1 || params.getAll("interval").length > 1) {
      return reply.code(400).send({ error: "Invalid instrument or timeframe." });
    }
    const [, product, symbol] = id.split(":");
    let key;
    try { if (product === "spot" || product === "usdm") key = binanceInstrumentId(product, symbol ?? ""); }
    catch { /* Invalid catalogue identity. */ }
    if (!key || key !== id) return reply.code(400).send({ error: "Invalid instrument or timeframe." });
    if (!research.instrumentAllowed(key) || key.startsWith("binance:usdm:") &&
        paper?.futures?.status.observationSymbol && !paper.futures.acceptsContract(symbol!)) {
      return reply.code(403).send({ error: "Operator policy or the active Futures observation scope blocks this instrument from new analysis." });
    }
    const periods = readIndicatorPeriods(params);
    if (!periods) return reply.code(400).send({ error: "Invalid indicator periods." });
    const context = readRegimeContext(params, interval);
    const thresholds = readRegimeThresholds(params);
    if (context === null || !thresholds) return reply.code(400).send({ error: "Invalid regime thresholds or context timeframe." });
    const structure = readStructureSettings(params);
    if (!structure) return reply.code(400).send({ error: "Invalid market structure settings." });
    const result = await intelligence.detail(id, interval, periods, { context, thresholds }, structure);
    return result ? { ...result, strategySignals: research.observe(result) }
      : reply.code(404).send({ error: "Instrument is unavailable in the catalogue." });
  });
  if (dashboardDirectory !== undefined) mountLocalDashboard(app, dashboardDirectory);
  return app;
}
