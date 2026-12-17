import assert from "node:assert/strict";
import { realpathSync, writeSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { performance } from "node:perf_hooks";
import { setImmediate as nextTurn } from "node:timers/promises";
import { Decimal } from "decimal.js";
import { buildApiApp } from "../api/app.js";
import { EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import { createMarket, createOpportunity, createRecoveryRequest } from "../portfolio/paper-execution-fixture.js";
import { fetchSpotFixture } from "./spot-rest-fixture.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";

const [fixture, stage, countArg] = process.argv.slice(2);
const count = Number(countArg);
assert(fixture && basename(fixture).startsWith("arbix-ops02-") &&
  dirname(realpathSync(resolve(fixture))) === realpathSync(tmpdir()));
assert(Number.isInteger(count) && count >= 12 && count <= 160);
const seed = Date.UTC(2026, 0, 15, 12);
let tick = seed;
Date.now = () => tick;

// Keep discovery on its normal path and deny unexpected network access in the child.
globalThis.fetch = fetchSpotFixture;

const initialBalances = { binance: { USDT: "2000", BTC: "0" }, bybit: { BTC: "20", USDT: "0" }, okx: { ETH: "1.2345" } };
const startupMax = "30";
const allocations = { globalMaxCapitalAllocation: "25", exchangeAllocations: { binance: "12", bybit: "12", okx: "1" } };
const db = new EngineDatabase({ path: join(fixture, "paper.sqlite") });
const repo = new ExecutionPersistenceRepository(db);
const runtime = new MarketEngineRuntime({
  symbols: [],
  executionPersistence: repo,
  capital: stage === "workload" ? { maximumSafetyCapitalLimit: startupMax, globalMaxCapitalAllocation: "24", exchangeAllocations: { binance: "11", bybit: "12", okx: "1" } } : { maximumSafetyCapitalLimit: startupMax },
  initialBalances: stage === "workload" ? initialBalances : undefined,
  risk: { cooldownMs: 1, maxDailyTrades: 200 },
});
const app = buildApiApp(runtime);
const market = createMarket();
const opportunity = (index: number) => {
  const detectedAt = seed + 10 * index;
  tick = Math.max(tick, detectedAt);
  return { ...createOpportunity(market, "0.1"), detectedAt };
};
const execute = (index: number) => runtime.paperExecutor.execute(opportunity(index), market);
const durable = () => new ExecutionPersistenceRepository(db).initializeSession();
const report = (value: object) => writeSync(1, `OPS02 ${JSON.stringify(value)}\n`);
const elapsed = performance.now();

function capital() {
  assert.deepEqual(repo.loadCapitalConfiguration(), { maximumSafetyCapitalLimit: startupMax, ...allocations });
  assert.deepEqual(runtime.capitalManager.getConfiguration(), { maximumSafetyCapitalLimit: startupMax, ...allocations });
}

async function control(action: string, code = 200) {
  const response = await app.inject({ method: "POST", url: `/control/${action}` });
  assert.equal(response.statusCode, code, response.body);
  const body = response.json();
  assert.deepEqual(code === 200 ? body : body.status, (await app.inject("/status")).json());
  return runtime.getStatus();
}

async function expectLatch(trigger: "operator" | "interrupted", unresolved: number) {
  const status = runtime.getStatus();
  assert.equal(status.emergencyStop?.trigger, trigger);
  assert.equal(status.emergencyStop.persisted, true);
  assert.equal(status.unresolvedExecutionCount, unresolved);
  assert.equal(status.canStart, false);
  assert.equal(status.canResetEmergencyStop, unresolved === 0);
  await control("start", 409);
  const before = durable();
  assert.match((runtime.paperExecutor.execute(createOpportunity(market, "0.1"), market) as { reason: string }).reason,
    /no new cycle is accepted/);
  assert.deepEqual(durable(), before);
  if (unresolved) await control("reset-emergency-stop", 409);
}

async function reset() {
  const status = await control("reset-emergency-stop");
  assert.equal(status.masterState, "STOPPED");
  assert.equal(status.emergencyStop, null);
  assert.equal(status.canStart, true);
  assert.equal(repo.loadPaperControlState()?.kind, "stopped");
}

// The oracle models ledger operations in integer millionths. Prices are 99, 102
// and 98 USDT, quantity is 0.1 BTC and quote fees are 1/1000 of each notional.
const buy = [
  ["binance", "USDT", -9_900_000], ["binance", "BTC", 100_000], ["binance", "USDT", -9_900],
] as const;
const sell = [
  ["bybit", "BTC", -100_000], ["bybit", "USDT", 10_200_000], ["bybit", "USDT", -10_200],
] as const;
const unwind = [
  ["binance", "BTC", -100_000], ["binance", "USDT", 9_800_000], ["binance", "USDT", -9_800],
] as const;
const money = (micros: number) => new Decimal(micros).div(1_000_000).toString();

async function reconcileAccounts(recovery: "absent" | "held" | "done", failedSettlement: "absent" | "held" | "done") {
  const state = durable();
  const pairs = count + Number(failedSettlement === "done");
  const active = Number(recovery === "held" || failedSettlement === "held");
  const ledger: (readonly (readonly ["binance" | "bybit", "USDT" | "BTC", number])[])[] =
    Array.from({ length: count }, () => [buy, sell]).flat();
  if (recovery !== "absent") ledger.push(buy);
  if (recovery === "done") ledger.push(unwind);
  if (failedSettlement !== "absent") ledger.push(buy, sell);
  const expected = structuredClone(initialBalances);
  const rowIds = new Set();
  const batchIds = new Set();
  for (const [batchIndex, batch] of ledger.entries()) {
    for (const [index, [venue, asset, delta]] of batch.entries()) {
      const line = state.walletTransactions[batchIndex * 3 + index];
      const venueBalances = expected[venue] as Record<string, string>;
      venueBalances[asset] = new Decimal(venueBalances[asset]!).plus(money(delta)).toString();
      assert(line && !rowIds.has(line.idempotencyKey));
      rowIds.add(line.idempotencyKey);
      if (index === 0) {
        assert(line.batchIdempotencyKey && !batchIds.has(line.batchIdempotencyKey));
        batchIds.add(line.batchIdempotencyKey);
      }
      assert.deepEqual(
        [line.exchange, line.asset, line.type, line.amount, line.balanceAfter, line.batchIndex],
        [venue, asset, delta < 0 ? "withdrawal" : "deposit", money(Math.abs(delta)), venueBalances[asset], index],
      );
    }
  }
  assert.equal(state.walletTransactions.length, ledger.length * 3);
  assert.deepEqual(runtime.wallet.getTransactions(), state.walletTransactions.map(
    ({ id, exchange, asset, type, amount, balanceAfter, timestamp }) =>
      ({ id, exchange, asset, type, amount, balanceAfter, timestamp }),
  ));
  assert.equal(state.walletBalances.length, 4);
  for (const { exchange, asset, balance } of state.walletBalances) {
    assert.equal(balance, (expected[exchange] as Record<string, string>)[asset]);
  }
  const portfolio = (await app.inject("/portfolio")).json();
  assert.deepEqual(portfolio.portfolio.exchanges, expected);
  assert.equal(portfolio.trades.length, pairs);
  assert(portfolio.trades.every((trade: { netProfit: string; executionReady: boolean }) =>
    trade.netProfit === money(279_900) && !trade.executionReady));
  const risk = (await app.inject("/risk")).json().risk;
  const netProfit = money(pairs * 279_900 - (recovery === "done" ? 119_700 : 0));
  assert.equal(risk.dailyNetProfit, netProfit);
  assert.equal(risk.dailyTradeCount, pairs);
  assert.equal(risk.consecutiveFailedTrades, recovery === "done" && failedSettlement !== "done" ? 1 : 0);
  const [daily] = state.riskDailyStates;
  assert.equal(state.riskDailyStates.length, 1);
  assert.deepEqual([daily?.dailyNetProfit, daily?.dailyTradeCount, daily?.consecutiveFailedTrades],
    [netProfit, pairs, risk.consecutiveFailedTrades]);
  const riskEvents = state.accountingEvents.map(({ eventType, amount }) => [eventType, amount]);
  assert.equal(new Set(state.accountingEvents.map(({ idempotencyKey }) => idempotencyKey)).size, riskEvents.length);
  assert.deepEqual(riskEvents.filter(([type]) => type === "trade_success"), Array.from({ length: pairs }, () => ["trade_success", "0.2799"]));
  assert.deepEqual(riskEvents.filter(([type]) => type !== "trade_success").sort(),
    recovery === "done" ? [["execution_failure", null], ["realized_pnl", "-0.0099"], ["realized_pnl", "-0.1098"]] : []);

  const reservations = (await app.inject("/capital")).json().capital;
  assert.equal(reservations.activeGlobalExposure, active ? "20.4204" : "0");
  assert.deepEqual(reservations.activeExchangeExposure, active ? { binance: "10.2102", bybit: "10.2102" } : {});
  assert.equal(reservations.activeGlobalCapitalLimit, "25");
  assert.equal(reservations.reservations.length, state.executions.length);
  assert.equal(state.executions.length, count + Number(recovery !== "absent") + Number(failedSettlement !== "absent"));
  for (const cycle of state.executions) {
    const { reservation } = cycle;
    assert(reservation && reservation.executionId === cycle.cycleId);
    assert.deepEqual([reservation.amount, reservation.buyQuoteRequired, reservation.sellBaseRequired], ["10.2102", "9.9099", "0.1"]);
    assert.deepEqual(reservations.reservations.find(({ id }: { id: string }) => id === reservation.id), reservation);
    const entries = state.walletTransactions.filter(({ executionId }) => executionId === cycle.cycleId);
    assert.equal(entries.length, cycle.legs[1].status === "pending" ? 3 : 6);
    if (cycle.status === "resolved") {
      assert.equal(reservation.status, "RELEASED");
      assert.equal(cycle.context.reservationReleased, true);
      assert.equal(cycle.resolution, cycle.recoveries.length ? "recovered" : "paired-fill");
    } else {
      assert.equal(reservation.status, "ACTIVE");
      assert.equal(cycle.context.reservationReleased, false);
    }
  }
  assert.equal(state.executions.filter(({ reservation }) => reservation?.status === "ACTIVE").length, active);
  return { pairs, ledgerRows: state.walletTransactions.length, riskEvents: riskEvents.length, netProfit, active };
}

try {
  assert.equal(runtime.startupHydrationError, null);
  const baseline = process.memoryUsage();
  let metrics: object = {};
  if (stage === "workload") {
    const window = [];
    const update = await app.inject({ method: "POST", url: "/capital", payload: {
      globalMaxCapitalAllocation: "23", exchangeAllocations: { binance: "11", bybit: "11", okx: "1" },
    } });
    assert.equal(update.statusCode, 200, update.body);
    const tooHigh = await app.inject({ method: "POST", url: "/capital", payload: { globalMaxCapitalAllocation: "31" } });
    assert.equal(tooHigh.statusCode, 400);
    assert.equal((await app.inject({ method: "POST", url: "/capital", payload: { maximumSafetyCapitalLimit: "51" } })).statusCode, 400);
    assert.equal((await app.inject({ method: "POST", url: "/capital", payload: allocations })).statusCode, 200);
    for (let index = 0; index < count; index++) {
      if (index % 12 === 0) {
        assert.equal((await control("start")).masterState, "RUNNING");
        await control("start");
      }
      const fill = execute(index);
      assert(fill.success, JSON.stringify(fill));
      assert.equal(fill.trade.netProfit, "0.2799");
      assert.match((execute(index) as { reason: string }).reason, /Duplicate/);
      if (index % 12 === 11 || index === count - 1) {
        if (index % 24 === 11) {
          await control("emergency-stop");
          await expectLatch("operator", 0);
          await reset();
        } else {
          assert.equal((await control("stop")).masterState, "STOPPED");
          await control("stop");
        }
        await nextTurn();
        await nextTurn();
        global.gc?.();
        const { heapUsed, rss } = process.memoryUsage();
        const resources = process.getActiveResourcesInfo().sort();
        window.push({ cycles: index + 1, heapUsed, rss, resources });
      }
    }
    const warm = window[0]!;
    const final = window.at(-1)!;
    const heapGrowthAfterWarmup = final.heapUsed - warm.heapUsed;
    const rssGrowthAfterWarmup = final.rss - warm.rss;
    assert(heapGrowthAfterWarmup <= 32 * 1024 * 1024,
      `Retained heap grew by ${heapGrowthAfterWarmup} bytes (RSS grew by ${rssGrowthAfterWarmup} bytes)`);
    assert(window.every(({ resources }) =>
      !resources.some((type) => /^(TCP|TLS|Timeout|GetAddrInfo)/.test(type))),
    "A network or timer resource survived a workload shutdown");
    metrics = { ...await reconcileAccounts("absent", "absent"), heapGrowthAfterWarmup, rssGrowthAfterWarmup,
      warmupCycles: warm.cycles, warmupResources: warm.resources, finalResources: final.resources };
  } else if (stage === "crash") {
    capital();
    assert.equal(runtime.getStatus().emergencyStop, null);
    await control("start");
    assert.match((execute(0) as { reason: string }).reason, /Duplicate/);
    const persist = repo.persistLegUpdate.bind(repo);
    repo.persistLegUpdate = (update) => {
      persist(update);
      assert.equal(update.leg.side, "buy");
      report({ stage, boundary: "buy-commit", cycleId: update.cycleId, pid: process.pid });
      // The parent kills the process at this checkpoint. The timeout fails closed.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20_000);
      throw new Error("Parent did not terminate the fixture");
    };
    execute(count + 10);
    assert.fail("Crash checkpoint returned");
  } else if (stage === "recover") {
    capital();
    await expectLatch("interrupted", 1);
    await reconcileAccounts("held", "absent");
    const cycle = durable().executions.find(({ status }) => status !== "resolved")!;
    assert.equal(cycle.status, "active");
    assert.deepEqual(cycle.legs.map(({ status, filledAmount }) => [status, filledAmount]), [["filled", "0.1"], ["pending", "0"]]);
    assert.equal(cycle.legs[1].residualExposure, "0.1");
    // Reproduce the old initializer on this fixture and verify read-time normalization.
    db.connection.prepare("UPDATE execution_legs SET residual_exposure = '0' WHERE cycle_id = ? AND leg = 'sell'").run(cycle.cycleId);
    assert.deepEqual(durable().executions.find(({ cycleId }) => cycleId === cycle.cycleId), cycle);
    const quote = opportunity(count + 10);
    const executor = runtime.paperExecutor;
    assert.match((executor.recoverExecution(cycle.cycleId, createRecoveryRequest(quote, "ops02-unwind", "0.1", "binance")) as { reason: string }).reason, /terminal/i);
    const outcomes = { sell: { status: "zero" } } as const;
    const reconciled = executor.reconcileExecution(cycle.cycleId, quote, market, outcomes);
    assert("unresolved" in reconciled && reconciled.unresolved);
    assert.equal(durable().executions.find(({ cycleId }) => cycleId === cycle.cycleId)?.reservation?.status, "ACTIVE");
    const request = createRecoveryRequest(quote, "ops02-unwind", "0.1", "binance");
    const recovery = executor.recoverExecution(cycle.cycleId, request);
    assert(recovery.success && recovery.resolved, JSON.stringify(recovery));
    const after = durable();
    assert.deepEqual(executor.recoverExecution(cycle.cycleId, request), recovery);
    assert.equal(executor.recoverExecution(cycle.cycleId, { ...request, recoveryId: "duplicate-unwind" }).success, false);
    assert.deepEqual(durable(), after);
    metrics = await reconcileAccounts("done", "absent");
    await reset();
  } else if (stage === "fail") {
    await control("start");
    db.connection.exec(`CREATE TEMP TRIGGER fail_settlement BEFORE UPDATE OF reservation_released ON execution_context
      WHEN NEW.reservation_released = 1 BEGIN SELECT RAISE(ABORT, 'OPS02 settlement failure'); END`);
    const result = execute(count + 11);
    assert(!result.success && "unresolved" in result && result.unresolved, JSON.stringify(result));
    assert.match(repo.getWriteBlockReason() ?? "", /OPS02 settlement failure/);
    const before = durable();
    const latched = await control("emergency-stop", 503);
    assert.equal(latched.emergencyStop?.persisted, false);
    assert.match(latched.controlWriteError ?? "", /OPS02 settlement failure/);
    await control("reset-emergency-stop", 409);
    assert.deepEqual(durable(), before);
    assert.equal(new ExecutionPersistenceRepository(db).loadPaperControlState()?.kind, "armed");
    metrics = await reconcileAccounts("done", "held");
  } else if (stage === "settle") {
    capital();
    await expectLatch("interrupted", 1);
    await reconcileAccounts("done", "held");
    const cycle = durable().executions.find(({ status }) => status !== "resolved")!;
    const quote = opportunity(count + 11);
    const result = runtime.paperExecutor.reconcileExecution(cycle.cycleId, quote, market, {});
    assert(result.success, JSON.stringify(result));
    const after = durable();
    assert.deepEqual(runtime.paperExecutor.reconcileExecution(cycle.cycleId, quote, market, {}), result);
    assert.deepEqual(durable(), after);
    assert.equal(runtime.capitalManager.release(cycle.reservation!.id).status, "already_released");
    await reset();
    metrics = await reconcileAccounts("done", "done");
    await control("start");
    assert.match((execute(count + 11) as { reason: string }).reason, /Duplicate/);
    await control("emergency-stop");
  } else if (stage === "verify") {
    capital();
    await expectLatch("operator", 0);
    metrics = await reconcileAccounts("done", "done");
    await reset();
    await control("start");
    assert.equal((await control("stop")).masterState, "STOPPED");
  } else {
    assert.fail(`Unknown fixture stage ${stage}`);
  }
  await app.close();
  db.close();
  const memory = process.memoryUsage();
  report({ stage, ...metrics, durationMs: Math.round(performance.now() - elapsed),
    heapGrowthBytes: memory.heapUsed - baseline.heapUsed, rssGrowthBytes: memory.rss - baseline.rss,
    resources: process.getActiveResourcesInfo() });
} finally {
  await app.close();
  db.close();
}
