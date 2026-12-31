import { mkdtempSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { EngineDatabase } from "../persistence/database.js";
import { BinanceExecutionAdapter, BinanceExecutionJournal, type BinanceExecutionIntent, type BinanceFixtureTransport } from "./binance-execution.js";

const now = Date.UTC(2026, 11, 23, 12);
const fixtureApplicationId = 1_095_918_199;
const fixtureSchema = { applicationId: fixtureApplicationId, migrations: [{
  version: 1, name: "binance_execution_fixture", up(database: EngineDatabase["connection"]) {
    database.pragma(`application_id = ${fixtureApplicationId}`);
  },
}] };
const spot: BinanceExecutionIntent = {
  id: "s01", product: "spot", symbol: "BTCUSDT", side: "BUY", quantity: "0.10", limit: "100", stop: "98", target: "104",
};
const futures: BinanceExecutionIntent = {
  ...spot, id: "f01", product: "usdm", side: "SELL", stop: "102", target: "96",
};

function fixture(intent: BinanceExecutionIntent) {
  const id = (suffix: string) => `arb-${intent.id}-${suffix}`;
  const protective = new Map<string, Record<string, unknown>>();
  const simulated = { quantity: "0", netEntry: "0", gross: "0", netExit: "0", timeout: false, rejectTarget: false, lookupFailed: false,
    fill: "0.06", netSpot: "0.05", stale: false, withdrawalsDisabled: true, targetKnownRejected: false, startupFailure: false,
    available: "20", inventoryAvailable: "20", pendingOrders: 0, duplicate: false };
  const transport = {
    kind: "deterministic-fixture",
    readEvidence: vi.fn<BinanceFixtureTransport["readEvidence"]>(async () => ({
      rules: { observedAt: simulated.stale ? now - 6000 : now, step: "0.01", tick: "0.01", minimum: "0.01", maxQuantity: "1",
        minNotional: "1", maxNotional: "50", reference: "100", ocoAllowed: true },
      account: { observedAt: now, product: intent.product, symbol: intent.symbol, oneWayIsolated: !intent.positionSide,
        isolatedHedgeSide: intent.positionSide,
        authorizedRisk: true, feesVerified: true, canTrade: true, withdrawalsDisabled: simulated.withdrawalsDisabled,
        quantity: simulated.quantity, netEntry: simulated.netEntry, entryGross: simulated.gross, netExit: simulated.netExit,
        noOtherOrdersOrExposure: true, openProtectionIds: [...protective.keys()], capital: { observedAt: now, available: simulated.available,
          allocation: "20", committed: "0", pendingOrders: simulated.pendingOrders, pendingReserved: "0", initialMargin: "10", entryFee: "0.01",
          exitFee: "0.01", slippage: "0.02", adverseFunding: "0.01", stressedLoss: "0.26", remainingLoss: "0.30", gross: "0", correlated: "0",
          maximumGross: "50", maximumCorrelated: "50", liquidationPrice: intent.side === "BUY" ? "90" : "110" } },
    })),
    readStartup: vi.fn<BinanceFixtureTransport["readStartup"]>(async (product) => {
      if (simulated.startupFailure) throw new Error("REST unavailable");
      const position = product === intent.product && simulated.quantity !== "0";
      return { product, observedAt: now, historyThrough: now,
        balances: [{ asset: "USDT", available: simulated.inventoryAvailable, locked: "0" }, ...(position && product === "spot" ?
          [{ asset: intent.symbol.slice(0, -4), available: "0", locked: simulated.quantity }] : [])],
        positions: position && product === "usdm" ? [{ symbol: intent.symbol, quantity: simulated.quantity, side: intent.positionSide ?? "BOTH" }] : [],
        openOrders: product === intent.product ? [...protective.values(), ...(simulated.duplicate ? [protective.get(id("sl"))!] : [])] : [] };
    }),
    request: vi.fn<BinanceFixtureTransport["request"]>(async ({ method, path, params }) => {
      if (method === "POST" && params.newClientOrderId === id("i")) {
        simulated.gross = simulated.fill;
        simulated.netEntry = simulated.quantity = intent.product === "spot" && simulated.fill !== "0" ? simulated.netSpot : simulated.fill;
        if (simulated.timeout) throw new Error("Unknown order outcome");
        return {};
      }
      if (method === "GET" && params.origClientOrderId === id("i")) {
        if (simulated.lookupFailed) throw new Error("Order not found");
        return { symbol: intent.symbol, side: intent.side, clientOrderId: id("i"), status: "EXPIRED", origQty: intent.quantity,
          executedQty: simulated.gross, orderId: 100, positionSide: intent.positionSide ?? "BOTH" };
      }
      if (method === "POST" && path.endsWith("/oco")) {
        for (const [suffix, type, price] of [["sl", "STOP_LOSS", intent.stop], ["tp", "LIMIT_MAKER", intent.target]]) {
          protective.set(id(suffix!), { symbol: intent.symbol, clientOrderId: id(suffix!), type, side: "SELL", status: "NEW",
            origQty: params.quantity, executedQty: "0", stopPrice: price, price, orderId: suffix === "sl" ? 102 : 103, orderListId: 101 });
        }
        return { symbol: intent.symbol, listClientOrderId: id("oco"), listOrderStatus: "EXECUTING", orderListId: 101 };
      }
      if (method === "GET" && params.origClientOrderId === id("oco")) return {
        symbol: intent.symbol, listClientOrderId: id("oco"), listOrderStatus: "EXECUTING", contingencyType: "OCO",
        orderListId: 101, orders: [...protective.keys()].map((clientOrderId) => ({ clientOrderId, orderId: clientOrderId === id("sl") ? 102 : 103 })),
      };
      if (method === "POST" && path.endsWith("/algoOrder")) {
        if (params.clientAlgoId === id("tp") && simulated.rejectTarget) throw new Error("Target rejected");
        const order = { ...params, algoStatus: "NEW", orderType: params.type, reduceOnly: params.reduceOnly === "true",
          closePosition: params.closePosition === "true", algoId: params.clientAlgoId === id("sl") ? 102 : 103 };
        protective.set(params.clientAlgoId!, order);
        return order;
      }
      if (params.clientAlgoId === id("tp") && simulated.targetKnownRejected && !protective.has(id("tp"))) return {
        clientAlgoId: id("tp"), symbol: intent.symbol, algoStatus: "REJECTED", actualOrderId: "",
      };
      return protective.get(params.origClientOrderId ?? params.clientAlgoId ?? "") ?? {};
    }),
  } satisfies BinanceFixtureTransport;
  return { transport, protective, simulated, posts: () => transport.request.mock.calls.map(([request]) => request)
    .filter((request) => request.method === "POST") };
}

const credentialRef = "vault:fixtures/binance";

async function enable(adapter: BinanceExecutionAdapter) {
  expect(await adapter.reconcileStartup()).toBe("FLAT");
  adapter.enableTrading();
}

it.each([spot, futures])("refuses unverified native protection replacement for $product and preserves accepted IDs", async (intent) => {
  const data = fixture(intent);
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  try {
    const journal = new BinanceExecutionJournal(db);
    const adapter = new BinanceExecutionAdapter(journal, data.transport, credentialRef, () => now);
    await enable(adapter);
    const original = await adapter.submit(intent);
    expect(original.status).toBe("PROTECTED");
    data.transport.request.mockClear();
    expect(await adapter.reviewProtectionReplacement(intent.id, "99")).toMatchObject({ allowed: false,
      receipt: { status: "PROTECTED", exchangeIds: original.exchangeIds } });
    data.simulated.lookupFailed = true;
    expect(await adapter.reviewProtectionReplacement(intent.id, "99")).toMatchObject({ allowed: false,
      receipt: { status: "RECOVERY_REQUIRED", exchangeIds: original.exchangeIds } });
    expect(data.transport.request.mock.calls.every(([request]) => request.method === "GET")).toBe(true);
    expect(db.connection.prepare("SELECT COUNT(*) FROM binance_execution_controls WHERE action='protection-replacement-blocked'")
      .pluck().get()).toBe(2);
  } finally { db.close(); }
});

it("protects the actual Spot net base from a partial IOC with a confirmed native OCO", async () => {
  const data = fixture(spot);
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  try {
    const adapter = new BinanceExecutionAdapter(new BinanceExecutionJournal(db), data.transport, credentialRef, () => now);
    await enable(adapter);
    expect(await adapter.submit(spot)).toMatchObject({ status: "PROTECTED", quantity: "0.05",
      exchangeIds: { entry: "100", list: "101", stop: "102", target: "103" } });
    expect(data.posts()).toMatchObject([{ path: "/api/v3/order" }, { path: "/api/v3/orderList/oco",
      params: { side: "SELL", quantity: "0.05", aboveType: "LIMIT_MAKER", belowType: "STOP_LOSS" } }]);
    await expect(adapter.submit(spot)).rejects.toThrow(/already/);
    // A partial protective fill needs explicit verification of the remaining bracket.
    data.simulated.quantity = "0.04";
    data.simulated.netExit = "0.01";
    expect(await adapter.reconcile(spot.id)).toMatchObject({ status: "RECOVERY_REQUIRED" });
    expect(data.posts()).toHaveLength(2);
    data.simulated.quantity = "0";
    data.simulated.netExit = "0.05";
    data.protective.clear();
    expect(await adapter.reconcile(spot.id)).toMatchObject({ status: "FLAT" });
  } finally { db.close(); }
});

it("confirms both Futures mark-price protection legs and retains the reduce-only stop if the target is rejected", async () => {
  for (const rejected of [false, true]) {
    const data = fixture(futures);
    data.simulated.rejectTarget = rejected;
    const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
    try {
      const adapter = new BinanceExecutionAdapter(new BinanceExecutionJournal(db), data.transport, credentialRef, () => now);
      await enable(adapter);
      expect(await adapter.submit(futures)).toMatchObject({ status: rejected ? "RECOVERY_REQUIRED" : "PROTECTED", quantity: "0.06" });
      expect(data.posts().slice(1)).toMatchObject([
        { path: "/fapi/v1/algoOrder", params: { side: "BUY", type: "STOP_MARKET", reduceOnly: "true", quantity: "0.06", workingType: "MARK_PRICE" } },
        { path: "/fapi/v1/algoOrder", params: { side: "BUY", type: "TAKE_PROFIT_MARKET", reduceOnly: "true", quantity: "0.06" } },
      ]);
      expect(data.protective.has("arb-f01-sl")).toBe(true);
      expect(data.protective.has("arb-f01-tp")).toBe(!rejected);
      if (rejected) {
        expect(await adapter.repair(futures.id)).toMatchObject({ status: "RECOVERY_REQUIRED" });
        expect(data.posts()).toHaveLength(3);
        data.simulated.targetKnownRejected = true;
        data.simulated.rejectTarget = false;
        expect(await adapter.repair(futures.id)).toMatchObject({ status: "PROTECTED", quantity: "0.06" });
        expect(data.posts()).toHaveLength(4);
        expect(data.posts().at(-1)?.params.type).toBe("TAKE_PROFIT_MARKET");
      }
    } finally { db.close(); }
  }
});

it("persists an unknown order outcome through SQLite reopen and never resubmits", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arbix-binance-execution-"));
  const path = join(dir, "fixtures.sqlite");
  let db = new EngineDatabase({ path, schema: fixtureSchema });
  const data = fixture(spot);
  data.simulated.timeout = true;
  try {
    const first = new BinanceExecutionAdapter(new BinanceExecutionJournal(db), data.transport, credentialRef, () => now);
    await enable(first);
    expect(await first.submit(spot)).toMatchObject({ status: "RECOVERY_REQUIRED", quantity: null });
    db.close();
    db = new EngineDatabase({ path, schema: fixtureSchema });
    const journal = new BinanceExecutionJournal(db);
    const reopened = new BinanceExecutionAdapter(journal, data.transport, credentialRef, () => now);
    await expect(reopened.submit(spot)).rejects.toThrow(/locked/);
    const fresh = fixture({ ...spot, id: "s02" });
    const competing = new BinanceExecutionAdapter(journal, fresh.transport, credentialRef, () => now);
    await expect(competing.submit({ ...spot, id: "s02" })).rejects.toThrow();
    expect(fresh.posts()).toHaveLength(0);
    data.simulated.lookupFailed = true;
    expect(await reopened.reconcile(spot.id)).toMatchObject({ status: "RECOVERY_REQUIRED" });
    data.simulated.lookupFailed = false;
    expect(await reopened.reconcile(spot.id)).toMatchObject({ status: "RECOVERY_REQUIRED" });
    expect(data.posts()).toHaveLength(1);
  } finally { db.close(); unlinkSync(path); rmdirSync(dir); }
});

it("fails before submission for stale rules, withdrawals, or illegal quantity and blocks after disconnect", async () => {
  const data = fixture(spot);
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  try {
    const adapter = new BinanceExecutionAdapter(new BinanceExecutionJournal(db), data.transport, credentialRef, () => now);
    await enable(adapter);
    expect(() => new BinanceExecutionAdapter(new BinanceExecutionJournal(db), data.transport, "raw-secret", () => now)).toThrow(/reference/);
    data.simulated.stale = true;
    await expect(adapter.submit(spot)).rejects.toThrow(/evidence/);
    data.simulated.stale = false;
    data.simulated.withdrawalsDisabled = false;
    await expect(adapter.submit(spot)).rejects.toThrow(/evidence/);
    data.simulated.withdrawalsDisabled = true;
    await expect(adapter.submit({ ...spot, quantity: "0.013" })).rejects.toThrow(/filters/);
    adapter.connectionLost();
    await expect(adapter.submit(spot)).rejects.toThrow(/locked/);
    expect(data.posts()).toHaveLength(0);
  } finally { db.close(); }
});

it("blocks pending orders, insufficient funds and concurrent fixture signals before a duplicate reservation", async () => {
  const data = fixture(spot);
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  const journal = new BinanceExecutionJournal(db);
  try {
    const adapter = new BinanceExecutionAdapter(journal, data.transport, credentialRef, () => now);
    await expect(adapter.submit(spot)).rejects.toThrow(/locked/);
    await enable(adapter);
    data.simulated.pendingOrders = 1;
    await expect(adapter.submit(spot)).rejects.toThrow(/pending orders/);
    data.simulated.pendingOrders = 0;
    data.simulated.available = "10.04";
    await expect(adapter.submit(spot)).rejects.toThrow(/capital/);
    data.simulated.available = "20";
    data.simulated.inventoryAvailable = "10.04";
    await expect(adapter.submit(spot)).rejects.toThrow(/capital/);
    expect(journal.open()).toEqual([]);
    data.simulated.inventoryAvailable = "20";
    const primary = adapter.submit(spot);
    await expect(adapter.submit({ ...spot, id: "s02" })).rejects.toThrow(/locked/);
    expect(await primary).toMatchObject({ status: "PROTECTED", reservedQuote: "10.05" });
    await expect(adapter.submit({ ...spot, id: "s02" })).rejects.toThrow(/resolved/);
    expect(data.posts()).toHaveLength(2);
  } finally { db.close(); }
});

it("refuses to classify unowned Spot faucet balances as flat", async () => {
  const data = fixture(spot);
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  try {
    data.transport.readStartup.mockResolvedValueOnce({ product: "spot", observedAt: now, historyThrough: now,
      balances: [{ asset: "USDT", available: "100", locked: "0" }, { asset: "ETH", available: "1", locked: "0" }],
      positions: [], openOrders: [] });
    const journal = new BinanceExecutionJournal(db);
    const adapter = new BinanceExecutionAdapter(journal, data.transport, credentialRef, () => now);
    expect(await adapter.reconcileStartup()).toBe("RECOVERY_REQUIRED");
    expect(() => adapter.enableTrading()).toThrow(/reconciliation/);
    expect(journal.open()).toEqual([]);
    expect(data.posts()).toHaveLength(0);
  } finally { db.close(); }
});

it("retains ten reserved protected positions and refuses an eleventh by default", async () => {
  const data = fixture(spot);
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  try {
    const journal = new BinanceExecutionJournal(db);
    for (let index = 1; index <= 10; index++) {
      const intent = { ...spot, id: `spot-${index}`, symbol: `ASSET${index}USDT` };
      const receipt = journal.reserve(intent, "1", now + index * 5_000, { maxPositions: 10, cooldownMs: 5_000 }, journal.open());
      journal.store(receipt, "PROTECTED", "0.01");
    }
    const open = journal.open();
    expect(open).toHaveLength(10);
    expect(open.every((row) => row.reservedQuote === "1")).toBe(true);
    expect(() => journal.reserve({ ...spot, id: "spot-11" }, "1", now + 55_000,
      { maxPositions: 10, cooldownMs: 5_000 }, open)).toThrow(/capacity/);
    expect(journal.open()).toEqual(open);
    expect(data.posts()).toHaveLength(0);
  } finally { db.close(); }
});

it("rehearses the proposed ETHUSDT protection scenario with the observed Testnet filters", async () => {
  const intent = { ...spot, id: "eth-protection-review", symbol: "ETHUSDT", quantity: "0.0034",
    limit: "1574.73", stop: "1566.85", target: "1653.47" };
  const data = fixture(intent);
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  const journal = new BinanceExecutionJournal(db);
  try {
    data.simulated.fill = data.simulated.netSpot = "0.0034";
    const baseline = data.transport.readEvidence.getMockImplementation()!;
    data.transport.readEvidence.mockImplementation(async (...args) => {
      const { rules, account } = await baseline(...args);
      if (!account.capital) throw new Error("Fixture requires capital evidence.");
      return { rules: { ...rules, step: "0.0001", tick: "0.01", minimum: "0.0001", maxQuantity: "9000",
        minNotional: "5", maxNotional: "9000000", reference: "1574.73" },
      account: { ...account, capital: { ...account.capital, entryFee: "0", exitFee: "0", adverseFunding: "0",
        slippage: "0.013328", stressedLoss: "0.04012" } } };
    });
    const request = data.transport.request.getMockImplementation()!;
    data.transport.request.mockImplementation(async (...args) => {
      const [order] = args;
      if (order.method === "POST" && order.path === "/api/v3/order") {
        expect(journal.open()).toMatchObject([{ status: "ENTRY_PENDING", reservedQuote: "5.36741" }]);
      }
      return request(...args);
    });
    const adapter = new BinanceExecutionAdapter(journal, data.transport, credentialRef, () => now);
    await enable(adapter);
    expect(await adapter.submit(intent)).toMatchObject({ status: "PROTECTED", quantity: "0.0034", residue: "0",
      exchangeIds: { entry: "100", list: "101", stop: "102", target: "103" } });
    expect(data.posts()).toMatchObject([
      { path: "/api/v3/order", params: { timeInForce: "IOC", symbol: "ETHUSDT", price: "1574.73", quantity: "0.0034" } },
      { path: "/api/v3/orderList/oco", params: { symbol: "ETHUSDT", quantity: "0.0034", abovePrice: "1653.47",
        belowStopPrice: "1566.85" } },
    ]);
    adapter.disableTrading();
    adapter.shutdown();
    const reopened = new BinanceExecutionAdapter(journal, data.transport, credentialRef, () => now);
    expect(await reopened.reconcileStartup()).toBe("PROTECTED");
    expect(await reopened.reconcileStartup()).toBe("PROTECTED");
    expect(data.posts()).toHaveLength(2);
  } finally { db.close(); }
});

it("admits sequential protected positions across products and recovers after one native exit while offline", async () => {
  const short = { ...futures, symbol: "ETHUSDT" };
  const spotFixture = fixture(spot);
  const shortFixture = fixture(short);
  const combined: BinanceFixtureTransport = {
    kind: "deterministic-fixture",
    request: (request, credential, signal) => (request.product === "spot" ? spotFixture : shortFixture).transport.request(request, credential, signal),
    readEvidence: (intent, credential, signal) => (intent.product === "spot" ? spotFixture : shortFixture).transport.readEvidence(intent, credential, signal),
    readStartup: (product, credential, signal) => (product === "spot" ? spotFixture : shortFixture).transport.readStartup(product, credential, signal),
  };
  let clock = now;
  const dir = mkdtempSync(join(tmpdir(), "arbix-binance-portfolio-"));
  const path = join(dir, "native.sqlite");
  let db = new EngineDatabase({ path, schema: fixtureSchema });
  try {
    const limits = { maxPositions: 2, cooldownMs: 1_000 };
    const journal = new BinanceExecutionJournal(db);
    const adapter = new BinanceExecutionAdapter(journal, combined, credentialRef, () => clock, limits);
    await enable(adapter);
    expect(await adapter.submit(spot)).toMatchObject({ status: "PROTECTED" });
    await expect(adapter.submit(short)).rejects.toThrow(/cooldown/);
    clock += 1_000;
    expect(await adapter.submit(short)).toMatchObject({ status: "PROTECTED" });
    expect(journal.open()).toHaveLength(2);
    await expect(adapter.submit({ ...spot, id: "s02", symbol: "ADAUSDT" })).rejects.toThrow(/capacity/);
    adapter.shutdown();
    expect(spotFixture.protective.size + shortFixture.protective.size).toBe(4);
    db.close();
    spotFixture.simulated.quantity = "0";
    spotFixture.simulated.netExit = spotFixture.simulated.netEntry;
    spotFixture.protective.clear();
    db = new EngineDatabase({ path, schema: fixtureSchema });
    const reopened = new BinanceExecutionJournal(db);
    const next = new BinanceExecutionAdapter(reopened, combined, credentialRef, () => clock, limits);
    expect(await next.reconcileStartup()).toBe("PROTECTED");
    expect(reopened.get(spot.id)).toMatchObject({ status: "FLAT", reservedQuote: "0" });
    expect(reopened.open().map(({ intent }) => intent.id)).toEqual([short.id]);
    expect(await next.reconcileStartup()).toBe("PROTECTED");
    expect(spotFixture.posts()).toHaveLength(2);
    expect(shortFixture.posts()).toHaveLength(3);
  } finally { db.close(); unlinkSync(path); rmdirSync(dir); }
});

it.each(["LONG", "SHORT"] as const)("uses scoped close-position protection for a Futures %s hedge leg", async (positionSide) => {
  const intent = { ...(positionSide === "LONG" ? { ...spot, product: "usdm" as const } : futures), positionSide };
  const data = fixture(intent);
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  try {
    const adapter = new BinanceExecutionAdapter(new BinanceExecutionJournal(db), data.transport, credentialRef, () => now);
    await enable(adapter);
    expect(await adapter.submit(intent)).toMatchObject({ status: "PROTECTED", exchangeIds: { stop: "102", target: "103" } });
    expect(data.posts()[0]?.params.positionSide).toBe(positionSide);
    for (const { params } of data.posts().slice(1)) {
      expect(params).toMatchObject({ closePosition: "true", positionSide, side: positionSide === "LONG" ? "SELL" : "BUY" });
      expect(params.quantity).toBeUndefined();
      expect(params.reduceOnly).toBeUndefined();
    }
  } finally { db.close(); }
});

it("keeps Binance protection on disable and shutdown and reconciles offline exits idempotently after disruption", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arbix-binance-restart-"));
  const path = join(dir, "fixtures.sqlite");
  let db = new EngineDatabase({ path, schema: fixtureSchema });
  const data = fixture(spot);
  try {
    const first = new BinanceExecutionAdapter(new BinanceExecutionJournal(db), data.transport, credentialRef, () => now);
    await enable(first);
    await first.submit(spot);
    first.disableTrading();
    expect(data.protective.size).toBe(2);
    await expect(first.submit({ ...spot, id: "s02" })).rejects.toThrow(/locked/);
    first.shutdown();
    expect(data.protective.size).toBe(2);
    db.close();
    db = new EngineDatabase({ path, schema: fixtureSchema });
    const journal = new BinanceExecutionJournal(db);
    const reopened = new BinanceExecutionAdapter(journal, data.transport, credentialRef, () => now);
    expect(await reopened.reconcileStartup()).toBe("PROTECTED");
    expect(await reopened.reconcileStartup()).toBe("PROTECTED");
    data.simulated.duplicate = true;
    expect(await reopened.reconcileStartup()).toBe("RECOVERY_REQUIRED");
    data.simulated.duplicate = false;
    const acceptedStop = data.protective.get("arb-s01-sl")!;
    data.protective.delete("arb-s01-sl");
    expect(await reopened.reconcileStartup()).toBe("RECOVERY_REQUIRED");
    expect(journal.open()[0]?.reservedQuote).toBe("10.05");
    data.protective.set("arb-s01-sl", acceptedStop);
    data.simulated.startupFailure = true;
    expect(await reopened.reconcileStartup()).toBe("RECOVERY_REQUIRED");
    expect(() => reopened.enableTrading()).toThrow(/reconciliation/);
    data.simulated.startupFailure = false;
    reopened.connectionLost();
    expect(await reopened.reconcileStartup()).toBe("PROTECTED");
    // The test exchange fills TP and cancels its sibling while this engine is offline.
    data.protective.clear();
    data.simulated.netExit = data.simulated.netEntry;
    data.simulated.quantity = "0";
    expect(await reopened.reconcileStartup()).toBe("FLAT");
    expect(await reopened.reconcileStartup()).toBe("FLAT");
    expect(journal.get(spot.id)).toMatchObject({ status: "FLAT", reservedQuote: "0" });
    expect(data.posts()).toHaveLength(2);
  } finally { db.close(); unlinkSync(path); rmdirSync(dir); }
});

it("rounds native Spot protection to sellable lots and records base-fee remainder independently", async () => {
  const data = fixture(spot);
  data.simulated.netSpot = "0.05994";
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  try {
    const adapter = new BinanceExecutionAdapter(new BinanceExecutionJournal(db), data.transport, credentialRef, () => now);
    await enable(adapter);
    expect(await adapter.submit(spot)).toMatchObject({ status: "PROTECTED", quantity: "0.05994", residue: "0.00994" });
    expect(data.posts()[1]?.params.quantity).toBe("0.05");
  } finally { db.close(); }
});

it("blocks a second durable reservation after an interrupted submission and rejects trading on restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arbix-reservation-"));
  const path = join(dir, "fixtures.sqlite");
  const data = fixture(spot);
  let db = new EngineDatabase({ path, schema: fixtureSchema });
  try {
    const journal = new BinanceExecutionJournal(db);
    const limits = { maxPositions: 10, cooldownMs: 5_000 };
    journal.reserve(spot, "10.05", now, limits, []);
    expect(() => journal.reserve({ ...spot, id: "s02" }, "10.05", now, limits, [])).toThrow();
    db.close();
    db = new EngineDatabase({ path, schema: fixtureSchema });
    data.simulated.lookupFailed = true;
    const reopened = new BinanceExecutionJournal(db);
    const adapter = new BinanceExecutionAdapter(reopened, data.transport, credentialRef, () => now);
    expect(await adapter.reconcileStartup()).toBe("RECOVERY_REQUIRED");
    expect(() => adapter.enableTrading()).toThrow(/reconciliation/);
    expect(reopened.open()[0]).toMatchObject({ intent: { id: spot.id }, status: "RECOVERY_REQUIRED", reservedQuote: "10.05" });
    expect(data.posts()).toHaveLength(0);
  } finally { db.close(); unlinkSync(path); rmdirSync(dir); }
});

it("audits confirmed drain and emergency intent without touching exchange-side protection", async () => {
  const data = fixture(spot);
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  try {
    const adapter = new BinanceExecutionAdapter(new BinanceExecutionJournal(db), data.transport, credentialRef, () => now);
    await enable(adapter);
    await adapter.submit(spot);
    expect(() => Reflect.apply(adapter.requestOperatorResolution, adapter, ["reconcile and drain", false])).toThrow(/confirmation/);
    adapter.requestOperatorResolution("reconcile and drain", true);
    adapter.requestOperatorResolution("emergency protection", true);
    const actions = db.connection.prepare("SELECT action FROM binance_execution_controls WHERE intent_id=? ORDER BY id").pluck().all(spot.id);
    expect(actions).toEqual(["reconcile and drain", "emergency protection"]);
    expect(data.posts()).toHaveLength(2);
    expect(data.protective.size).toBe(2);
    expect(() => adapter.enableTrading()).toThrow(/reconciliation/);
  } finally { db.close(); }
});
