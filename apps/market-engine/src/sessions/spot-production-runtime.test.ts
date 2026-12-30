import type { ResearchSignal } from "@arbix/shared-types";
import { expect, it, vi } from "vitest";
import { assertTerminalProductEnvironment } from "../api/server-config.js";
import { EngineDatabase } from "../persistence/database.js";
import { binanceSpotProductionRest } from "./binance-private-rest.js";
import { createSpotProductionAccount, spotProductionSchema } from "./spot-production-account.js";
import { spotProductionReference } from "./spot-production-lock.js";
import { buildSpotProductionRuntime, spotProductionCycle, takeSpotProductionCredential } from "./spot-production-runtime.js";
import { decimal, spotOrderMarket } from "./spot-testnet-market.js";

const timestamp = 1_800_000_000_000;
const intent = { id: "production-test", product: "spot", side: "BUY", symbol: "ETHUSDT", quantity: "0.0034",
  limit: "1575.00", stop: "1568.00", target: "1630.00" } as const;

it("denies Spot Production activation and writes before opening storage or resolving credentials", async () => {
  expect(() => assertTerminalProductEnvironment({ ARBIX_LIVE_TRADING: "1" })).toThrow(/Live trading is locked/);
  const openStorage = vi.fn(() => { throw new Error("Unexpected storage access."); });
  const localCredentials = vi.fn(() => { throw new Error("Unexpected credential access."); });
  const options = { openStorage, localCredentials } as unknown as Parameters<typeof buildSpotProductionRuntime>[0];
  expect(() => buildSpotProductionRuntime(options)).toThrow(/Live trading is locked/);
  expect(openStorage).not.toHaveBeenCalled();
  expect(localCredentials).not.toHaveBeenCalled();
  const resolve = vi.fn(async () => { throw new Error("Unexpected secret resolution."); });
  const abort = new AbortController().signal;
  const rest = binanceSpotProductionRest({ resolve }, () => true);
  await expect(rest("POST", "/api/v3/order", {}, abort)).rejects.toThrow(/Live trading is locked/);
  await expect(rest("POST", "/api/v3/orderList/oco", {}, abort)).rejects.toThrow(/Live trading is locked/);
  await expect(binanceSpotProductionRest({ resolve }, () => false)("GET", "/api/v3/account", {}, abort)).rejects.toThrow(/separate approval/);
  expect(resolve).not.toHaveBeenCalled();
});

it("consumes local Spot Production secret variables without granting Testnet or Futures access", async () => {
  const env = { ARBIX_SPOT_PRODUCTION_API_KEY: "synthetic_key", ARBIX_SPOT_PRODUCTION_API_SECRET: "synthetic_secret" };
  let authorized = true;
  const provider = takeSpotProductionCredential(env, () => authorized);
  expect(env).toEqual({});
  const signal = new AbortController().signal;
  expect((await provider.resolve(spotProductionReference, "spot", signal)).signingKey.type).toBe("secret");
  await expect(provider.resolve("vault:binance-testnet/spot", "spot", signal)).rejects.toThrow(/unavailable/);
  await expect(provider.resolve(spotProductionReference, "usdm", signal)).rejects.toThrow(/unavailable/);
  authorized = false;
  await expect(provider.resolve(spotProductionReference, "spot", signal)).rejects.toThrow(/unavailable/);
});

it("reconciles fresh Spot Production cash and rejects outside orders and cross-product concentration", async () => {
  const storage = new EngineDatabase({ path: ":memory:", schema: spotProductionSchema });
  let available = "20.000000000001";
  let openOrders: object[] = [];
  let otherUnderlyings: string[] = [];
  let otherPositions = 0;
  const zeroFee = { maker: "0", taker: "0", buyer: "0", seller: "0" };
  const request: Parameters<typeof createSpotProductionAccount>[1] = async (method, endpoint) => {
    expect(method).toBe("GET");
    switch (endpoint) {
      case "/api/v3/account": return { uid: "12", accountType: "SPOT", canTrade: true,
        balances: [{ asset: "USDT", free: available, locked: "0" }] };
      case "/api/v3/openOrders": return openOrders;
      case "/sapi/v1/account/apiRestrictions": return { enableReading: true, enableSpotAndMarginTrading: true, ipRestrict: true,
        enableWithdrawals: false, enableInternalTransfer: false, permitsUniversalTransfer: false, enableMargin: false,
        enableFutures: false, enableVanillaOptions: false };
      case "/api/v3/account/commission": return { symbol: intent.symbol, standardCommission: zeroFee, specialCommission: zeroFee, taxCommission: zeroFee };
      case "/api/v3/myFilters": return { exchangeFilters: [], symbolFilters: [], assetFilters: [] };
      default: throw new Error("Unexpected private fixture request.");
    }
  };
  const value = decimal;
  const market = async (): ReturnType<ReturnType<typeof spotOrderMarket>["snapshot"]> => ({
    rule: { tick: "0.01", step: "0.0001", minimum: "0.0001", maxQuantity: "10", minNotional: "5", maxNotional: "100000", reference: "1574.73",
      observedAt: timestamp, ocoAllowed: true },
    tick: value("0.01"), minPrice: value("0.01"), maxPrice: value("100000"), step: value("0.0001"), minimum: value("0.0001"), maximum: value("10"),
    trade: value("1574.73"), bid: value("1574.72"), ask: value("1574.73"), asks: [{ price: value("1574.73"), size: value("20") }],
    notional: value("5"), maxNotional: value("100000"), marketMin: value("5"), averagePeriods: [],
    maxMarket: undefined, percent: [], marketReferences: [value("1574.73")], filterPrice: () => value("1574.73"),
  });
  const { transport } = createSpotProductionAccount(storage, request, market, () => ({ observedAt: timestamp, allowed: true,
    allocation: "20", maximumGross: "50", maximumCorrelated: "25", maximumPositions: 10, markedSpotGross: "5", otherGross: "12",
    otherCorrelated: "10", otherUnderlyings, otherPositions, remainingLoss: "0.30" }), () => timestamp);
  const signal = new AbortController().signal;
  const read = () => transport.readEvidence(intent, spotProductionReference, signal);
  try {
    expect((await read()).account).toMatchObject({ authorizedRisk: true, feesVerified: true,
      capital: { available, gross: "17", correlated: "17", pendingOrders: 0 } });
    otherUnderlyings = ["ETH"];
    expect((await read()).account.authorizedRisk).toBe(false);
    otherUnderlyings = [];
    otherPositions = 10;
    expect((await read()).account.authorizedRisk).toBe(false);
    otherPositions = 0;
    openOrders = [{ type: "LIMIT_MAKER", clientOrderId: "outside", side: "SELL", symbol: "BTCUSDT" }];
    expect((await read()).account).toMatchObject({ noOtherOrdersOrExposure: false, capital: { pendingOrders: 1 } });
    openOrders = [];
    available = "20";
    await expect(read()).rejects.toThrow(/cash does not reconcile/);
  } finally { storage.close(); }
});

it("runs the Spot Production cycle without a session deadline and never submits a Futures signal", async () => {
  let now = timestamp;
  const time = () => now;
  const initial: ResearchSignal = { instrumentId: "binance:spot:ETHUSDT", interval: "15m", strategyId: "breakout", version: "1", side: "BUY",
    decision: "conditional", analysis: { source: "recorded", support: null, resistance: null, higherTimeframe: "unavailable", structure: [],
      scenarios: [], economics: null }, entry: intent.limit, stop: intent.stop, target: intent.target, at: timestamp, confirmedAt: timestamp,
    reason: "Fixture setup", context: [], expectedNet: null, rank: null };
  let signal = initial;
  const research = { screen: vi.fn(async () => undefined), shortlist: () => [signal.instrumentId],
    approvedSpot: () => [{ strategy: signal.strategyId, interval: signal.interval, confirmedAt: signal.confirmedAt }],
    snapshot: () => ({ screen: { signals: [{ ...signal, at: now, expiresAt: now + 60_000 }] } }) } as unknown as Parameters<typeof spotProductionCycle>[0];
  const execution = { submit: vi.fn(async (order) => ({ intent: order, status: "PROTECTED", quantity: order.quantity, issue: null })),
    reconcileStartup: vi.fn(async () => "FLAT"), disableTrading: vi.fn(), enableTrading: vi.fn(), connectionLost: vi.fn(), shutdown: vi.fn() } as unknown as Parameters<typeof spotProductionCycle>[1];
  const report = vi.fn();
  const verifyProtection = vi.fn(async () => true);
  const cycle = spotProductionCycle(research, execution, () => true, async () => intent, report, time, verifyProtection);
  await cycle.reconcile();
  cycle.enable();
  signal = { ...signal, instrumentId: "binance:usdm:ETHUSDT", side: "LONG", confirmedAt: now };
  await cycle.tick();
  expect(execution.submit).not.toHaveBeenCalled();
  now += 4 * 3_600_000;
  signal = { ...initial, confirmedAt: now };
  await cycle.tick();
  expect(execution.submit).toHaveBeenCalledExactlyOnceWith(intent);
  expect(report).toHaveBeenCalledWith(expect.objectContaining({ kind: "admission", detail: { status: "PROTECTED", intentId: intent.id } }));
  expect(verifyProtection).toHaveBeenCalledTimes(2);
  verifyProtection.mockResolvedValue(false);
  now += 30_001;
  await cycle.tick();
  expect(report).toHaveBeenCalledWith(expect.objectContaining({ kind: "connectivity", summary: expect.stringContaining("needs reconciliation") }));
  await cycle.shutdown();
  expect(execution.submit).toHaveBeenCalledTimes(1);
  expect(execution.shutdown).toHaveBeenCalledTimes(1);
});
