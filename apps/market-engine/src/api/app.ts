import Fastify, { type FastifyInstance } from "fastify";
import { TERMINAL_FUTURES_CHART_SYMBOLS, TERMINAL_INTERVALS } from "@arbix/shared-types";
import type { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { mountLocalDashboard } from "./local-dashboard.js";
import { terminalFixture } from "./terminal-fixture.js";
import type { SpotPaperRuntime } from "../spot/spot-paper-runtime.js";
import { createBinanceCatalogue, readBinanceCatalogueQuery } from "../market/binance-catalogue.js";
import { binanceCatalogueFixture } from "../market/binance-catalogue-fixture.js";
import { BinanceMarketIntelligence } from "../market/binance-market-intelligence.js";
import { readIndicatorPeriods } from "../market/technical-indicators.js";
import { readRegimeContext, readRegimeThresholds } from "../market/market-regime.js";
import { readStructureSettings } from "../market/market-structure.js";
import type { PaperTerminalPortfolio } from "../portfolio/paper-terminal-portfolio.js";
import { ResearchWorkspace } from "../research/research-workspace.js";
import type { PaperSession } from "../sessions/paper-session.js";

export function buildApiApp(
  runtime?: MarketEngineRuntime,
  dashboardDirectory?: string,
  spot?: SpotPaperRuntime,
  terminalOnly = false,
  catalogue = spot ? createBinanceCatalogue() : binanceCatalogueFixture,
  intelligence = new BinanceMarketIntelligence(catalogue),
  paper?: PaperTerminalPortfolio,
  research = new ResearchWorkspace({ interactive: false, market: intelligence, catalogue }),
  tradingSession?: PaperSession,
): FastifyInstance {
  const app = Fastify({
    logger: false,
  });
  const prefix = dashboardDirectory === undefined ? "" : "/api";

  app.get<{ Querystring: { offset?: string; chart?: string; interval?: string } }>(`${prefix}/terminal`, async (request, reply) => {
    const { offset, chart, interval } = request.query;
    const frame = TERMINAL_INTERVALS.find((value) => value === (interval ?? "1m"));
    const futures = TERMINAL_FUTURES_CHART_SYMBOLS.some((symbol) => chart === `usdm-${symbol}`) ||
      typeof chart === "string" && chart.startsWith("usdm-") && paper?.futures?.acceptsContract(chart.slice(5));
    if ((offset !== undefined && (!/^\d+$/.test(offset) || !Number.isSafeInteger(Number(offset)))) ||
        !frame || (chart !== undefined && (typeof chart !== "string" ||
          !(paper || spot ? /^spot-\d{1,12}$/.test(chart) || futures || !!paper?.futures && /^future-\d{1,12}$/.test(chart)
            : /^fixture-\d{1,12}$/.test(chart))))) {
      return reply.code(400).send({ error: "Invalid terminal page or chart." });
    }
    const page = offset === undefined ? undefined : Number(offset);
    const periods = chart === undefined ? undefined : readIndicatorPeriods(new URL(request.url, "http://localhost").searchParams);
    if (periods === null) return reply.code(400).send({ error: "Invalid indicator periods." });
    const selected = chart && (paper || spot) ? await (paper ?? spot)!.chart(chart, frame, periods) : undefined;
    const projection = paper || spot
      ? { ...(paper ?? spot)!.projection(Date.now(), page), ...(selected !== undefined && { chart: selected }) }
      : terminalFixture(Date.now(), page, chart, frame, periods);
    return reply.header("Cache-Control", "no-store").send({ ...projection,
      ...(terminalOnly && page === undefined && chart === undefined && { research: research.home() }),
      ...(tradingSession && { session: tradingSession.snapshot() }) });
  });

  app.post<{ Params: { action: string }; Querystring: { product?: string } }>(`${prefix}/terminal/control/:action`, async (request, reply) => {
    if (terminalOnly && !spot && !paper) return reply.code(409).send({ error: "The demo profile is read-only." });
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
        case "recover": await engine.start(true); break;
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
  }));

  if (terminalOnly) {
    const catalogueRefresh = new AbortController();
    app.addHook("preClose", async () => { catalogueRefresh.abort(); });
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
          case "stop": tradingSession.drain(); break;
          case "emergency-stop": await tradingSession.halt(true, "Operator emergency stop."); break;
          case "recover": tradingSession.recover(); break;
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
      if (!research.snapshot().interactive) return reply.code(409).send({ error: "Research actions are disabled in read-only preview." });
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
          case "screen": await research.screen(); break;
          case "news": await research.refreshNews(); break;
          case "replay": research.start(request.body); break;
          case "cancel": research.cancel(); break;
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
      return reply.header("Cache-Control", "no-store").code(query ? 200 : 400)
        .send(query ? await intelligence.screen(catalogue(query), query.product, params.get("refresh") === "1")
          : { error: "Invalid catalogue page or filters." });
    });
    app.get(`${prefix}/terminal/intelligence`, async (request, reply) => {
      const params = new URL(request.url, "http://localhost").searchParams;
      const id = params.get("id");
      const interval = TERMINAL_INTERVALS.find((item) => item === (params.get("interval") ?? "1h"));
      reply.header("Cache-Control", "no-store");
      if (!id || id.length > 80 || !interval || params.getAll("id").length > 1 || params.getAll("interval").length > 1) {
        return reply.code(400).send({ error: "Invalid instrument or timeframe." });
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

  app.get<{ Querystring: { view?: string } }>(`${prefix}/status`, async (request) => {
    if (!runtime) {
      return {
        status: "not-initialized",
        mode: "paper-only",
        executionReady: false,
      };
    }

    return request.query.view === "paper-execution" ? runtime.getPaperExecutionMonitor() : runtime.getStatus();
  });

  app.get(`${prefix}/markets`, async () => {
    const markets = runtime?.getMarkets() ?? [];
    return { total: markets.length, markets };
  });

  app.get(`${prefix}/orderbooks`, async () => ({
    orderBooks: runtime?.getOrderBooks() ?? [],
  }));

  app.get(`${prefix}/risk`, async () => ({
    risk: runtime?.getRiskStatus() ?? null,
  }));

  app.get(`${prefix}/portfolio`, async () => ({
    portfolio: runtime?.getPortfolio() ?? null,
    trades: runtime?.getTrades() ?? [],
  }));

  app.get(`${prefix}/capital`, async () => ({
    capital: runtime?.getCapitalStatus() ?? null,
  }));

  app.post(`${prefix}/capital`, async (request, reply) => {
    if (!runtime) {
      return reply.code(503).send({ error: "Runtime is not initialized." });
    }
    const body = request.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return reply.code(400).send({ error: "Capital update body must be an object." });
    }
    const fields = body as Record<string, unknown>;
    const allowedFields = new Set([
      "maximumSafetyCapitalLimit",
      "globalMaxCapitalAllocation",
      "exchangeAllocations",
    ]);
    if (Object.keys(fields).some((field) => !allowedFields.has(field))) {
      return reply.code(400).send({ error: "Capital update contains an unknown field." });
    }
    const update = fields as {
      maximumSafetyCapitalLimit?: unknown;
      globalMaxCapitalAllocation?: unknown;
      exchangeAllocations?: unknown;
    };
    if (update.maximumSafetyCapitalLimit !== undefined) {
      return reply.code(400).send({
        error: "maximumSafetyCapitalLimit is protected startup configuration.",
      });
    }
    if (update.globalMaxCapitalAllocation !== undefined &&
        typeof update.globalMaxCapitalAllocation !== "string") {
      return reply.code(400).send({ error: "Invalid globalMaxCapitalAllocation." });
    }
    if (update.exchangeAllocations !== undefined &&
        (typeof update.exchangeAllocations !== "object" ||
         update.exchangeAllocations === null ||
         Array.isArray(update.exchangeAllocations))) {
      return reply.code(400).send({ error: "Invalid exchangeAllocations." });
    }
    const exchangeAllocations = update.exchangeAllocations as
      | Record<string, unknown>
      | undefined;
    if (exchangeAllocations) {
      for (const [exchange, value] of Object.entries(exchangeAllocations)) {
        if (exchange !== "binance" && exchange !== "bybit" && exchange !== "okx") {
          return reply.code(400).send({ error: `Unknown exchange allocation: ${exchange}.` });
        }
        if (typeof value !== "string") {
          return reply.code(400).send({ error: "Exchange allocations must be strings." });
        }
      }
    }
    try {
      return {
        capital: runtime.updateCapitalConfig({
          globalMaxCapitalAllocation:
            update.globalMaxCapitalAllocation as string | undefined,
          exchangeAllocations: exchangeAllocations as
            | Record<"binance" | "bybit" | "okx", string>
            | undefined,
        }),
      };
    } catch (error) {
      return reply.code(400).send({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  app.post(`${prefix}/control/start`, async (_request, reply) => {
    if (!runtime) {
      return reply.code(503).send({ error: "Runtime is not initialized." });
    }
    try {
      await runtime.start();
      return runtime.getStatus();
    } catch (error) {
      return reply.code(409).send({
        error: error instanceof Error ? error.message : String(error),
        status: runtime.getStatus(),
      });
    }
  });

  app.post(`${prefix}/control/stop`, async (_request, reply) => {
    if (!runtime) {
      return {
        status: "not-initialized",
        mode: "paper-only",
        executionReady: false,
      };
    }
    await runtime.stop();
    const status = runtime.getStatus();
    if (status.masterState === "ERROR") {
      const detail = status.shutdownReason ?? status.startupError;
      const adapterFailureReason = status.adapterShutdownFailures
        .map((failure) => `${failure.adapter}: ${failure.reason}`)
        .join("; ");
      return reply.code(503).send({
        error: detail ?? "Runtime shutdown failed.",
        failureReason: adapterFailureReason || detail,
        status,
      });
    }
    return status;
  });

  app.post(`${prefix}/control/emergency-stop`, async (_request, reply) => {
    if (!runtime) return reply.code(503).send({ error: "Runtime is not initialized." });
    try {
      await runtime.emergencyStop();
    } catch (error) {
      return reply.code(503).send({
        error: error instanceof Error ? error.message : String(error),
        status: runtime.getStatus(),
      });
    }
    const status = runtime.getStatus();
    if (status.controlWriteError || status.adapterShutdownFailures.length > 0) {
      const failures = status.adapterShutdownFailures.map(({ adapter, reason }) => `${adapter}: ${reason}`);
      if (status.controlWriteError) failures.unshift(status.controlWriteError);
      return reply.code(503).send({
        error: "Paper execution is blocked. Emergency stop requires attention.",
        failureReason: failures.join("; "),
        status,
      });
    }
    return status;
  });

  app.post(`${prefix}/control/reset-emergency-stop`, async (_request, reply) => {
    if (!runtime) return reply.code(503).send({ error: "Runtime is not initialized." });
    try {
      runtime.resetEmergencyStop();
      return runtime.getStatus();
    } catch (error) {
      return reply.code(409).send({
        error: error instanceof Error ? error.message : String(error),
        status: runtime.getStatus(),
      });
    }
  });

  app.get<{ Querystring: { summary?: string } }>(`${prefix}/arbitrage`, async (request, reply) => {
    if (!runtime) {
      return reply.code(503).send({
        error: "Runtime is not initialized.",
      });
    }

    try {
      const scan = runtime.scan();
      return request.query.summary === "1" ? { ...scan, opportunitySummary: runtime.getOpportunitySummary() } : scan;
    } catch (error) {
      return reply.code(503).send({
        error:
          error instanceof Error
            ? error.message
            : String(error),
      });
    }
  });

  if (dashboardDirectory !== undefined) mountLocalDashboard(app, dashboardDirectory);
  return app;
}
