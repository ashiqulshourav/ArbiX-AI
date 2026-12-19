import assert from "node:assert/strict";
import { closeSync, existsSync, mkdtempSync, openSync, rmSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setImmediate as nextTurn, setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import WebSocket from "ws";
import { buildApiApp } from "../api/app.js";
import { openWebSocket } from "../adapters/websocket-shutdown.js";
import { EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { createPublicFeedApiClient } from "./public-feed-api.js";
import { dashboardCheckpoints, launchDashboardEvidence } from "./public-feed-dashboard.js";
import { trackFeedOutage, type FeedOutage } from "./public-feed-outage.js";
import { samplePublicFeedResources } from "./public-feed-resources.js";

const args = parseArgs({ options: {
  help: { type: "boolean" },
  "duration-s": { type: "string" },
  symbols: { type: "string", default: "BTC" },
  "poll-ms": { type: "string", default: "1000" },
  "sample-ms": { type: "string", default: "10000" },
  "warmup-s": { type: "string", default: "60" },
  scenarios: { type: "string", default: "stale,socket-drop,graceful,emergency" },
  "view-s": { type: "string", default: "0" },
  "binance-market-data": { type: "boolean" },
  port: { type: "string" },
  "cancel-file": { type: "string" },
  "dashboard-evidence": { type: "string" },
  out: { type: "string" },
} }).values;

function integer(value: string | undefined, name: string, min: number, max: number) {
  assert(value && /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max,
    `${name} must be an integer between ${min} and ${max}`);
  return Number(value);
}

const mib = 1024 * 1024;
const venues = ["binance", "bybit", "okx"] as const;
const freshAfterMs = 2_000;
const recoveryBudgetMs = 60_000;

if (args.help) {
  console.log("Required: --duration-s SECONDS --out NEW_JSONL_FILE");
  console.log("Options: --symbols BTC,ETH --poll-ms 1000 --sample-ms 10000 --warmup-s 60 --scenarios stale,socket-drop,graceful,emergency --port 3001 --view-s 20 --cancel-file PATH --binance-market-data --dashboard-evidence NEW_DIRECTORY");
} else {
  await run();
}

async function run() {
  const durationMs = integer(args["duration-s"], "duration-s", 10, 86_400) * 1000;
  const pollMs = integer(args["poll-ms"], "poll-ms", 250, 5_000);
  const sampleMs = integer(args["sample-ms"], "sample-ms", 1_000, 60_000);
  const warmupMs = integer(args["warmup-s"], "warmup-s", 1, 600) * 1000;
  const viewMs = integer(args["view-s"], "view-s", 0, 60) * 1000;
  const port = args.port === undefined ? undefined
    : args.port === "0" ? 0 : integer(args.port, "port", 1024, 65_535);
  const symbols = [...new Set(args.symbols!.split(",").map((symbol) => symbol.trim().toUpperCase()))];
  assert(symbols.length <= 8 && symbols.every((symbol) => /^[A-Z0-9]{2,12}$/.test(symbol)), "Choose 1–8 base symbols");
  const scenarios = args.scenarios === "none" ? [] : args.scenarios!.split(",");
  assert(new Set(scenarios).size === scenarios.length &&
    scenarios.every((item) => ["stale", "socket-drop", "graceful", "emergency"].includes(item)), "Invalid or repeated scenario");
  assert(durationMs >= warmupMs + 10 * sampleMs + scenarios.length * (recoveryBudgetMs + 2 * viewMs),
    "Duration must cover warm-up, two five-sample windows and the selected drills");
  assert(args.out, "--out requires a new JSONL output path");
  const dashboardDirectory = args["dashboard-evidence"];
  assert(dashboardDirectory === undefined || port !== undefined, "Dashboard capture requires a loopback API port");
  const dashboardViews = dashboardCheckpoints(scenarios);

  // Open the destination before discovery. Exclusive create preserves evidence from earlier runs.
  const outputPath = resolve(args.out);
  const out = openSync(outputPath, "wx");
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const emit = (kind: string, data: object) => writeSync(out, JSON.stringify({
    kind, at: new Date().toISOString(), elapsedMs: elapsed(), ...data,
  }) + "\n");
  const directory = mkdtempSync(join(tmpdir(), "arbix-ops02-public-"));
  const database = new EngineDatabase({ path: join(directory, "paper.sqlite") });
  const repo = new ExecutionPersistenceRepository(database);
  const sockets = new Map<WebSocket, string>();
  const runtime = new MarketEngineRuntime({
    symbols,
    capital: { maximumSafetyCapitalLimit: "30" },
    executionPersistence: repo,
    connectPublicFeed: (url, options) => {
      const endpoint = new URL(url);
      if (args["binance-market-data"] && endpoint.hostname === "stream.binance.com") {
        endpoint.hostname = "data-stream.binance.vision";
        endpoint.port = "";
      }
      const { host } = endpoint;
      emit("socket-attempt", { host });
      const socket = openWebSocket(endpoint.href, options);
      sockets.set(socket, host);
      socket.once("open", () => emit("socket-open", { host }));
      socket.once("close", (code) => {
        sockets.delete(socket);
        emit("socket-close", { host, code, openSockets: sockets.size });
      });
      return socket;
    },
  });
  const app = buildApiApp(runtime);
  const apiClient = createPublicFeedApiClient(app);
  const resourceBaseline = process.getActiveResourcesInfo().sort();
  const abort = new AbortController();
  let shuttingDown = false;
  const onSignal = () => {
    if (shuttingDown || abort.signal.aborted) return;
    emit("cancel-requested", {});
    abort.abort(new Error("Operator interrupted the soak"));
  };
  const cancelPath = args["cancel-file"] === undefined ? undefined : resolve(args["cancel-file"]);
  const checkCancellation = () => {
    if (cancelPath && existsSync(cancelPath)) onSignal();
  };
  const cancellationTimer = cancelPath ? setInterval(checkCancellation, 250).unref() : undefined;
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  const onUnhandledError = (error: Error, origin: string) => emit("unhandled-error", { origin, error: error.message });
  process.on("uncaughtExceptionMonitor", onUnhandledError);
  const pause = (ms: number) => sleep(ms, undefined, { signal: abort.signal });
  const expectedSockets = symbols.length * 2 + 1;
  const limits = { freshAfterMs, recoveryBudgetMs, minimumFreshPollFraction: 0.99, heapGrowthFloorBytes: 32 * mib,
    heapGrowthFraction: 0.10, rssGrowthFloorBytes: 64 * mib, rssGrowthFraction: 0.15 };
  type Sample = ReturnType<typeof samplePublicFeedResources>;
  const firstWindow: Sample[] = [];
  const lastWindow: Sample[] = [];
  let healthy = 0;
  let polls = 0;
  let outage: FeedOutage = { sinceMs: null, outageMs: 0, maxOutageMs: 0 };
  let measurementStartedAt: number | null = null;
  let measuredMs = 0;
  let completedDrills = 0;
  let failure: string | null = null;
  let checksComplete = false;
  let teardownVerified = false;
  let startedRuntime = false;
  let dashboard: ReturnType<typeof launchDashboardEvidence> | undefined;
  let dashboardPassed = dashboardDirectory === undefined;
  let dashboardReported = false;

  async function observe(checkpoint: string) {
    if (!dashboard) return;
    emit("dashboard-checkpoint", { checkpoint });
    const capture = await dashboard.capture(checkpoint);
    if (capture && !dashboardReported) emit("dashboard-capture", capture);
  }

  async function closeDashboard() {
    if (dashboardDirectory === undefined || dashboardReported) return;
    dashboardReported = true;
    const evidence = dashboard ? await dashboard.close() : {
      status: "failed", cleanShutdown: true, expected: dashboardViews, captures: [], missing: dashboardViews,
      errors: [failure ?? "Dashboard observer did not start"], directory: dashboardDirectory,
    };
    dashboardPassed = evidence.status === "passed";
    emit("dashboard-result", evidence);
  }

  async function poll(expectedState = "RUNNING", latch: string | null = null) {
    const checkMarketData = expectedState === "RUNNING" || startedRuntime;
    const [status, books, health, portfolio, risk, capital, markets, scan] = await Promise.all(
      [...["/status", "/orderbooks", "/health", "/portfolio", "/risk", "/capital"].map((url) => apiClient.json(url)),
        checkMarketData ? apiClient.json("/markets") : undefined, checkMarketData ? apiClient.json("/arbitrage") : undefined],
    ) as [
      ReturnType<typeof runtime.getStatus>, { orderBooks: ReturnType<typeof runtime.getOrderBooks> },
      { mode: string; executionReady: boolean },
      { portfolio: ReturnType<typeof runtime.getPortfolio>; trades: ReturnType<typeof runtime.getTrades> },
      { risk: ReturnType<typeof runtime.getRiskStatus> }, { capital: ReturnType<typeof runtime.getCapitalStatus> },
      { markets: ReturnType<typeof runtime.getMarkets> } | undefined, ReturnType<typeof runtime.scan> | undefined,
    ];
    assert.equal(status.masterState, expectedState);
    assert.equal(status.emergencyStop?.trigger ?? null, latch);
    assert.equal(status.canStart, expectedState === "STOPPED" && latch === null);
    assert.equal(status.canResetEmergencyStop, latch !== null);
    assert(!status.executionReady && !health.executionReady && status.mode === "paper-only" && health.mode === "paper-only");
    assert.equal(status.activeExecutionCount + status.unresolvedExecutionCount, 0);
    if (latch) assert(!runtime.executionTracker.isExecutionAdmissionOpen() && status.emergencyStop?.persisted);
    assert.deepEqual(portfolio, { portfolio: { exchanges: {}, totalBalances: {} }, trades: [] });
    assert.equal(risk.risk.dailyNetProfit, "0");
    assert.equal(risk.risk.dailyTradeCount, 0);
    assert.equal(capital.capital.activeGlobalCapitalLimit, "30");
    assert.equal(capital.capital.activeGlobalExposure, "0");
    assert.deepEqual(capital.capital.reservations, []);
    assert.deepEqual(status.markets.failedExchanges, []);
    assert.equal(status.orderBooks.registered, books.orderBooks.length);
    assert.deepEqual(status.orderBooks.status.map(({ exchange, symbol, valid }) => [exchange, symbol, valid]),
      books.orderBooks.map(({ exchange, symbol, valid }) => [exchange, symbol, valid]));
    if (markets) {
      for (const symbol of symbols) {
        const market = markets.markets.find(({ baseAsset }) => baseAsset === symbol);
        assert(market && venues.every((venue) => market.exchanges[venue]), `Missing three-venue coverage for ${symbol}`);
      }
    }
    for (const opportunity of scan?.opportunities ?? []) {
      assert.equal(opportunity.executionReady, false);
      for (const book of [opportunity.orderBooks.buy, opportunity.orderBooks.sell]) {
        assert(book.valid && book.connected && opportunity.detectedAt - book.observedAt <= freshAfterMs);
      }
    }
    return {
      ready: books.orderBooks.length === symbols.length * venues.length && books.orderBooks.every(
        ({ valid, ageMs }) => valid && ageMs !== null && ageMs <= freshAfterMs,
      ),
      scan,
      orderBooks: books.orderBooks,
      metadata: status.markets.metadata.venues,
    };
  }

  async function waitForFeed() {
    const from = elapsed();
    for (;;) {
      abort.signal.throwIfAborted();
      if ((await poll()).ready) return elapsed() - from;
      assert(elapsed() - from < recoveryBudgetMs, "Three-venue feed recovery exceeded 60 seconds");
      await pause(pollMs);
    }
  }

  function verifyTeardown() {
    assert.equal(runtime.getStatus().adapters.configured, 0);
    assert.equal(runtime.getOrderBooks().length, 0);
    assert.equal(sockets.size, 0);
    assert.deepEqual(runtime.getStatus().adapterShutdownFailures, []);
    if (startedRuntime) assert.equal(runtime.scan().opportunities.length, 0);
  }

  try {
    emit("start", { version: 3, node: process.version, platform: process.platform, symbols, resourceBaseline,
      apiTransport: port === undefined ? "injection" : "loopback-http",
      durationMs, pollMs, warmupMs, sampleMs, viewMs, port, scenarios, limits, gc: Boolean(global.gc),
      initialResources: samplePublicFeedResources(database, sockets, false) });
    checkCancellation();
    abort.signal.throwIfAborted();
    if (port !== undefined) {
      const address = await app.listen({ host: "127.0.0.1", port });
      apiClient.useLoopback(address);
      emit("api-listening", { address });
      if (dashboardDirectory !== undefined) {
        dashboard = launchDashboardEvidence(resolve(dashboardDirectory), address, symbols, dashboardViews);
        assert(await dashboard.ready, "Dashboard observer failed to start. Review dashboard evidence logs.");
        abort.signal.throwIfAborted();
      }
    }
    await runtime.start();
    startedRuntime = true;
    emit("first-fresh", { recoveryMs: await waitForFeed() });
    const from = elapsed();
    measurementStartedAt = from;
    void observe("running");
    const end = from + durationMs;
    let nextSample = from + warmupMs;
    let nextWarmupSample = from;
    const firstDrillAt = from + warmupMs + sampleMs * 5;
    const drillIntervalMs = scenarios.length === 0 ? 0
      : Math.floor((durationMs - warmupMs - sampleMs * 10) / scenarios.length);
    while (elapsed() < end) {
      abort.signal.throwIfAborted();
      if (outage.sinceMs === null && completedDrills < scenarios.length && firstWindow.length === 5 &&
          elapsed() >= firstDrillAt + completedDrills * drillIntervalMs) {
        const scenario = scenarios[completedDrills]!;
        const drillStart = elapsed();
        emit("drill-start", { scenario });
        console.info(`OPS-02 drill started · ${scenario}`);
        if (scenario === "stale") {
          const paused = [...sockets.keys()];
          assert.equal(paused.length, expectedSockets);
          paused.forEach((socket) => socket.pause());
          try {
            await pause(freshAfterMs + 250);
            const { ready, scan } = await poll();
            assert(scan && !ready && scan.opportunities.length === 0 && scan.diagnostics.staleOrderBook > 0);
            emit("stale-rejected", { rejectedDirections: scan.diagnostics.staleOrderBook });
            void observe("stale");
            await pause(viewMs);
            emit("stale-before-resume", samplePublicFeedResources(database, sockets, false));
          } finally {
            paused.forEach((socket) => socket.resume());
          }
        } else if (scenario === "socket-drop") {
          assert.equal(sockets.size, expectedSockets);
          [...sockets.keys()].forEach((socket) => socket.terminate());
          await pause(100);
          assert(!(await poll()).ready);
        } else {
          const emergency = scenario === "emergency";
          if (emergency) await runtime.emergencyStop();
          else assert.equal((await runtime.stop()).state, "STOPPED");
          verifyTeardown();
          await poll(emergency ? "ERROR" : "STOPPED", emergency ? "operator" : null);
          void observe(emergency ? "emergency-latched" : "graceful-stopped");
          await pause(viewMs);
          if (emergency) {
            await apiClient.json("/control/start", 409, "POST");
            runtime.resetEmergencyStop();
            await poll("STOPPED");
            void observe("emergency-reset");
            await pause(viewMs);
          }
          await runtime.start();
        }
        emit("drill-pass", { scenario, recoveryMs: await waitForFeed(), durationMs: elapsed() - drillStart });
        void observe(`${scenario}-recovered`);
        console.info(`OPS-02 drill passed · ${scenario}`);
        completedDrills++;
        continue;
      }

      const { ready, orderBooks, metadata } = await poll();
      const wasDegraded = outage.sinceMs !== null;
      outage = trackFeedOutage(outage, ready, elapsed());
      polls++;
      if (ready) {
        healthy++;
        if (wasDegraded) emit("feed-recovered", { outageMs: outage.outageMs });
      } else {
        if (!wasDegraded) emit("feed-degraded", { orderBooks });
        if (outage.outageMs >= recoveryBudgetMs) {
          emit("feed-recovery-timeout", { outageMs: outage.outageMs, orderBooks });
          throw new Error("Unplanned feed degradation persisted beyond 60 seconds");
        }
      }
      const sampleAt = elapsed();
      if (sampleAt >= nextSample) {
        // Let queued API and transport callbacks finish before sampling.
        await nextTurn();
        const current = samplePublicFeedResources(database, sockets, true);
        emit("sample", { ready, polls, healthy, completedDrills, maxOutageMs: outage.maxOutageMs, metadata, ...current });
        if (ready) {
          if (firstWindow.length < 5) firstWindow.push(current);
          lastWindow.push(current);
          if (lastWindow.length > 5) lastWindow.shift();
        }
        nextSample = elapsed() + sampleMs;
      } else if (sampleAt < from + warmupMs && sampleAt >= nextWarmupSample) {
        emit("warmup-sample", { ready, metadata, ...samplePublicFeedResources(database, sockets, false) });
        nextWarmupSample = sampleAt + sampleMs;
      }
      await pause(Math.max(0, Math.min(pollMs, end - elapsed())));
    }
    measuredMs = elapsed() - from;
    assert.equal(completedDrills, scenarios.length);
    assert(outage.sinceMs === null && healthy / polls >= limits.minimumFreshPollFraction, "Feed availability gate failed");
    assert(firstWindow.length === 5 && lastWindow.length === 5 && !firstWindow.some((item) => lastWindow.includes(item)),
      "Two distinct five-sample fresh-feed windows are required");
    const median = (window: Sample[], key: "heapUsed" | "rss") => window.map((item) => item[key]).sort((a, b) => a - b)[2]!;
    const heapGrowth = median(lastWindow, "heapUsed") - median(firstWindow, "heapUsed");
    const rssGrowth = median(lastWindow, "rss") - median(firstWindow, "rss");
    const heapLimit = Math.max(limits.heapGrowthFloorBytes, median(firstWindow, "heapUsed") * limits.heapGrowthFraction);
    const rssLimit = Math.max(limits.rssGrowthFloorBytes, median(firstWindow, "rss") * limits.rssGrowthFraction);
    emit("resource-comparison", { firstWindow, lastWindow, heapGrowth, rssGrowth, heapLimit, rssLimit });
    assert(heapGrowth <= heapLimit && rssGrowth <= rssLimit, "Memory growth exceeded the warm-up baseline allowance");
    const baselineListeners = Math.max(...firstWindow.map(({ listeners }) => listeners));
    const baselineTimers = Math.max(...firstWindow.map(({ resources }) => resources.filter((type) => type === "Timeout").length));
    assert(lastWindow.every(({ sockets, listeners, resources }) => sockets === expectedSockets &&
      listeners <= baselineListeners && resources.filter((type) => type === "Timeout").length <= baselineTimers),
      "Socket, listener or timer count grew after warm-up");

    checksComplete = true;
  } catch (error) {
    if (measurementStartedAt !== null && measuredMs === 0) measuredMs = elapsed() - measurementStartedAt;
    const reason = abort.signal.aborted ? abort.signal.reason : error;
    failure = reason instanceof Error ? reason.message : String(reason);
  } finally {
    shuttingDown = true;
    clearInterval(cancellationTimer);
    emit("teardown-start", {});
    try {
      const retainedLatch = abort.signal.aborted && runtime.getStatus().emergencyStop?.trigger === "operator";
      const stoppedState = retainedLatch ? "ERROR" : "STOPPED";
      assert.equal((await runtime.stop()).state, stoppedState);
      verifyTeardown();
      await poll(stoppedState, retainedLatch ? "operator" : null);
      const durable = new ExecutionPersistenceRepository(database).initializeSession();
      assert(Object.values(durable).every((rows) => rows.length === 0), "Public feeds produced a financial write");
      assert.equal(repo.loadPaperControlState()?.kind, retainedLatch ? "operator" : "stopped");
      if (startedRuntime && !abort.signal.aborted) await observe("stopped");
      await closeDashboard();
      apiClient.close();
      await app.close();
      database.close();
      // Allow close callbacks and IPC/HTTP handle destruction one turn before the final sample.
      await sleep(1_000);
      const teardown = samplePublicFeedResources(database, sockets, true);
      emit("teardown", teardown);
      for (const type of new Set(teardown.resources)) {
        // These are the network and timer handles that can keep this runner alive.
        if (/^(TCP|TLS|Timeout|GetAddrInfo)/.test(type)) {
          assert(teardown.resources.filter((item) => item === type).length <=
            resourceBaseline.filter((item) => item === type).length, `Unexpected active ${type} after teardown`);
        }
      }
      teardownVerified = true;
    } catch (error) {
      failure = [failure, String(error)].filter(Boolean).join(" | ");
    } finally {
      await closeDashboard();
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      process.off("uncaughtExceptionMonitor", onUnhandledError);
      apiClient.close();
      await app.close();
      database.close();
      rmSync(directory, { recursive: true, force: true });
      emit("result", {
        passed: checksComplete && !failure, failure, measuredMs, polls, healthy,
        maxOutageMs: outage.maxOutageMs, completedDrills, cancelled: abort.signal.aborted, teardownVerified,
      });
      closeSync(out);
    }
  }
  console.log(`OPS-02 public feed result: ${outputPath}`);
  if (failure || !checksComplete || !dashboardPassed) process.exitCode = 1;
}
