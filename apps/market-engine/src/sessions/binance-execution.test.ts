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
  const protective = new Map<string, object>();
  const simulated = { quantity: "0", netEntry: "0", gross: "0", netExit: "0", timeout: false, rejectTarget: false, lookupFailed: false,
    fill: "0.06", netSpot: "0.05", stale: false, withdrawalsDisabled: true, targetKnownRejected: false };
  const transport = {
    kind: "deterministic-fixture",
    readEvidence: vi.fn(async () => ({
      rules: { observedAt: simulated.stale ? now - 6000 : now, step: "0.01", tick: "0.01", minimum: "0.01", maxQuantity: "1",
        minNotional: "1", maxNotional: "50", reference: "100", ocoAllowed: true },
      account: { observedAt: now, product: intent.product, symbol: intent.symbol, oneWayIsolated: true,
        authorizedRisk: true, feesVerified: true, canTrade: true, withdrawalsDisabled: simulated.withdrawalsDisabled,
        quantity: simulated.quantity, netEntry: simulated.netEntry, entryGross: simulated.gross, netExit: simulated.netExit,
        noOtherOrdersOrExposure: true, openProtectionIds: [...protective.keys()] },
    })),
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
          executedQty: simulated.gross };
      }
      if (method === "POST" && path.endsWith("/oco")) {
        for (const [suffix, type, price] of [["sl", "STOP_LOSS", intent.stop], ["tp", "LIMIT_MAKER", intent.target]]) {
          protective.set(id(suffix!), { symbol: intent.symbol, clientOrderId: id(suffix!), type, side: "SELL", status: "NEW",
            origQty: params.quantity, executedQty: "0", stopPrice: price, price });
        }
        return { symbol: intent.symbol, listClientOrderId: id("oco"), listOrderStatus: "EXECUTING" };
      }
      if (method === "GET" && params.origClientOrderId === id("oco")) return {
        symbol: intent.symbol, listClientOrderId: id("oco"), listOrderStatus: "EXECUTING", contingencyType: "OCO",
        orders: [...protective.keys()].map((clientOrderId) => ({ clientOrderId })),
      };
      if (method === "POST" && path.endsWith("/algoOrder")) {
        if (params.clientAlgoId === id("tp") && simulated.rejectTarget) throw new Error("Target rejected");
        const order = { ...params, algoStatus: "NEW", orderType: params.type, reduceOnly: params.reduceOnly === "true" };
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

it("protects the actual Spot net base from a partial IOC with a confirmed native OCO", async () => {
  const data = fixture(spot);
  const db = new EngineDatabase({ path: ":memory:", schema: fixtureSchema });
  try {
    const adapter = new BinanceExecutionAdapter(new BinanceExecutionJournal(db), data.transport, credentialRef, () => now);
    expect(await adapter.submit(spot)).toMatchObject({ status: "PROTECTED", quantity: "0.05" });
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
    expect(await first.submit(spot)).toMatchObject({ status: "RECOVERY_REQUIRED", quantity: null });
    db.close();
    db = new EngineDatabase({ path, schema: fixtureSchema });
    const journal = new BinanceExecutionJournal(db);
    const reopened = new BinanceExecutionAdapter(journal, data.transport, credentialRef, () => now);
    await expect(reopened.submit(spot)).rejects.toThrow(/already/);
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
