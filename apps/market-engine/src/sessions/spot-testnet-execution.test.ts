import { createSecretKey } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import { expect, it, vi } from "vitest";
import { BinanceExecutionAdapter } from "./binance-execution.js";
import { binanceSpotTestnetExecutionRest, spotTestnetOrigin, spotTestnetReference } from "./binance-private-rest.js";
import { createSpotTestnetExecution, spotTestnetApprovalCode, spotTestnetSchema } from "./spot-testnet-execution.js";
import { spotTestnetMarket } from "./spot-testnet-market.js";
import { EngineDatabase } from "../persistence/database.js";

const now = 1_800_000_000_000;
const signal = () => new AbortController().signal;
const credentials = { resolve: async () => ({ apiKey: "fixture_spot_testnet_key", signingKey: createSecretKey(Buffer.alloc(32, 1)) }) };

function fixture() {
  const orders = new Map<string, Record<string, unknown>>();
  const posts: string[] = [];
  const state = { fill: "0.0034", eth: "1", quote: "10000", locked: "0", uid: 42 as number | undefined,
    acceptedUnknown: false, ocoUnknown: false, fee: "0" };
  let list: Record<string, unknown> | undefined;
  const trades = new Map<string, Record<string, unknown>[]>();
  const row = (type: string, values: object) => ({ filterType: type, ...values });
  const filterList = [row("PRICE_FILTER", { minPrice: "0.01", maxPrice: "1000000", tickSize: "0.01" }),
    row("LOT_SIZE", { minQty: "0.0001", maxQty: "9000", stepSize: "0.0001" }),
    row("MARKET_LOT_SIZE", { minQty: "0", maxQty: "5163.90783221", stepSize: "0" }),
    row("NOTIONAL", { minNotional: "5", maxNotional: "9000000", applyMinToMarket: true, applyMaxToMarket: false, avgPriceMins: 5 }),
    row("PERCENT_PRICE_BY_SIDE", { bidMultiplierUp: "1.2", bidMultiplierDown: "0.5", askMultiplierUp: "2",
      askMultiplierDown: "0.8", avgPriceMins: 5 })];
  const dispatch = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe(spotTestnetOrigin);
    expect(init?.redirect).toBe("error");
    const query = url.searchParams;
    const payload = new URLSearchParams(String(init?.body ?? ""));
    const signed = Boolean(query.get("signature") || payload.get("signature"));
    if (signed) expect(new Headers(init?.headers).get("X-MBX-APIKEY")).toBe(credentialsKey);
    const fee = { maker: state.fee, taker: state.fee, buyer: "0", seller: "0" };
    const zeroFee = { maker: "0", taker: "0", buyer: "0", seller: "0" };
    switch (url.pathname) {
      case "/api/v3/exchangeInfo": return Response.json({ symbols: [{ symbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT",
        status: "TRADING", isSpotTradingAllowed: true, ocoAllowed: true, orderTypes: ["LIMIT", "LIMIT_MAKER", "STOP_LOSS"], filters: filterList }] });
      case "/api/v3/ticker/price": return Response.json({ symbol: "ETHUSDT", price: "1574.73" });
      case "/api/v3/referencePrice": return Response.json({ symbol: "ETHUSDT", referencePrice: "1573.46", timestamp: now });
      case "/api/v3/avgPrice": return Response.json({ price: "1573.52", mins: 5, closeTime: now });
      case "/api/v3/depth": return Response.json({ bids: [["1574.72", "25"]], asks: [["1574.73", "25"]] });
      case "/api/v3/account": return Response.json({ uid: state.uid, canTrade: true, accountType: "SPOT", balances: [
        { asset: "ETH", free: state.eth, locked: state.locked }, { asset: "USDT", free: state.quote, locked: "0" },
        { asset: "这是测试币", free: "100", locked: "0" },
      ] });
      case "/api/v3/account/commission": return Response.json({ symbol: "ETHUSDT", standardCommission: fee,
        specialCommission: zeroFee, taxCommission: zeroFee });
      case "/api/v3/myFilters": return Response.json({ exchangeFilters: [row("EXCHANGE_MAX_NUM_ORDERS", { maxNumOrders: 200 })],
        symbolFilters: filterList, assetFilters: [] });
      case "/api/v3/openOrders": return Response.json([...orders.values()].filter(({ status }) => status === "NEW"));
      case "/api/v3/myTrades": return Response.json(trades.get(query.get("orderId")!) ?? []);
      case "/api/v3/orderList": return list && list.listClientOrderId === query.get("origClientOrderId")
        ? Response.json(list) : Response.json({ code: -2013 }, { status: 400 });
      case "/api/v3/order": {
        if (init?.method === "GET") {
          const order = orders.get(query.get("origClientOrderId")!);
          return order ? Response.json(order) : Response.json({ code: -2013 }, { status: 400 });
        }
        posts.push(url.pathname);
        const price = payload.get("price")!, origQty = payload.get("quantity")!, clientOrderId = payload.get("newClientOrderId")!;
        const notional = new Decimal(price).mul(state.fill);
        state.eth = new Decimal(state.eth).plus(state.fill).toFixed();
        state.quote = new Decimal(state.quote).minus(notional).toFixed();
        const order = { symbol: "ETHUSDT", orderId: 10, clientOrderId, side: "BUY", status: origQty === state.fill ? "FILLED" : "EXPIRED",
          type: "LIMIT", timeInForce: "IOC", price, origQty, executedQty: state.fill, cummulativeQuoteQty: notional.toFixed() };
        orders.set(clientOrderId, order);
        if (state.fill !== "0") trades.set("10", [{ id: 1, orderId: 10, symbol: "ETHUSDT", isBuyer: true,
          qty: state.fill, price, quoteQty: notional.toFixed(), commission: "0", commissionAsset: "ETH" }]);
        return state.acceptedUnknown ? Response.json({ code: -1007 }, { status: 503 }) : Response.json(order);
      }
      case "/api/v3/orderList/oco": {
        posts.push(url.pathname);
        const origQty = payload.get("quantity")!;
        state.eth = new Decimal(state.eth).minus(origQty).toFixed();
        state.locked = origQty;
        const stop = { symbol: "ETHUSDT", clientOrderId: payload.get("belowClientOrderId"), side: "SELL", orderId: 11, orderListId: 5,
          status: "NEW", type: "STOP_LOSS", origQty, executedQty: "0", cummulativeQuoteQty: "0", stopPrice: payload.get("belowStopPrice") };
        const target = { ...stop, clientOrderId: payload.get("aboveClientOrderId"), orderId: 12, type: "LIMIT_MAKER", price: payload.get("abovePrice") };
        orders.set(stop.clientOrderId!, stop);
        orders.set(target.clientOrderId!, target);
        list = { symbol: "ETHUSDT", listClientOrderId: payload.get("listClientOrderId"), orderListId: 5, contingencyType: "OCO",
          listOrderStatus: "EXECUTING", orders: [stop, target].map(({ clientOrderId, orderId, symbol }) => ({ clientOrderId, orderId, symbol })) };
        return state.ocoUnknown ? Response.json({ code: -1007 }, { status: 503 }) : Response.json(list);
      }
      default: throw new Error("Unexpected fixture request.");
    }
  });
  function settle() {
    const target = [...orders.values()].find(({ type }) => type === "LIMIT_MAKER")!;
    const stop = [...orders.values()].find(({ type }) => type === "STOP_LOSS")!;
    const gross = new Decimal(String(target.price)).mul(String(target.origQty));
    Object.assign(target, { status: "FILLED", executedQty: target.origQty, cummulativeQuoteQty: gross.toFixed() });
    stop.status = "EXPIRED";
    list!.listOrderStatus = "ALL_DONE";
    trades.set("12", [{ id: 2, orderId: 12, symbol: "ETHUSDT", isBuyer: false, qty: target.origQty, price: target.price,
      quoteQty: gross.toFixed(), commission: "0", commissionAsset: "USDT" }]);
    state.quote = new Decimal(state.quote).plus(gross).toFixed();
    state.locked = "0";
  }
  const credentialsKey = "fixture_spot_testnet_key";
  const connect = (db: EngineDatabase, writes = false, keyIdentity?: string) => {
    const scenario = createSpotTestnetExecution(db, binanceSpotTestnetExecutionRest(credentials, dispatch, () => writes, () => now),
      spotTestnetMarket(dispatch, () => now), () => now, keyIdentity);
    const adapter = new BinanceExecutionAdapter(scenario.journal, scenario.transport, spotTestnetReference, () => now);
    return { ...scenario, adapter };
  };
  return { state, posts, connect, settle, dispatch };
}

it("locks ETHUSDT preflight and execution reads to Spot Testnet and rejects unsupported mutations", async () => {
  const { dispatch } = fixture();
  const read = binanceSpotTestnetExecutionRest(credentials, dispatch, () => false);
  await expect(read("POST", "/api/v3/order", { symbol: "ETHUSDT" }, signal())).rejects.toThrow(/scope/);
  const execution = binanceSpotTestnetExecutionRest(credentials, dispatch, () => true);
  await expect(execution("GET", "https://api.binance.com/api/v3/account" as never, {}, signal())).rejects.toThrow(/scope/);
  await expect(execution("POST", "/api/v3/order", { symbol: "BTCUSDT" }, signal())).rejects.toThrow(/scope/);
  await expect(execution("DELETE" as never, "/api/v3/order", { symbol: "ETHUSDT" }, signal())).rejects.toThrow(/scope/);
  expect(dispatch).not.toHaveBeenCalled();
  dispatch.mockResolvedValueOnce(new Response('{"orderId":9007199254740993,"orderListId":9007199254740995}'));
  await expect(read("GET", "/api/v3/order", { symbol: "ETHUSDT", origClientOrderId: "fixture" }, signal()))
    .resolves.toEqual({ orderId: "9007199254740993", orderListId: "9007199254740995" });
});

it("protects only the partial IOC fill, retains OCO on disable and reconciles an offline exit after reopen", async () => {
  const data = fixture();
  data.state.fill = "0.0033";
  const dir = mkdtempSync(join(tmpdir(), "arbix-spot-testnet-"));
  const path = join(dir, "acceptance.sqlite");
  let db = new EngineDatabase({ path, schema: spotTestnetSchema });
  try {
    const scenario = data.connect(db, true);
    expect(await scenario.adapter.reconcileStartup()).toBe("FLAT");
    const plan = await scenario.plan(signal());
    expect(plan.intent).toMatchObject({ quantity: "0.0034", limit: "1574.73", stop: "1566.85", target: "1653.47" });
    expect(() => scenario.authorize(plan, "yes")).toThrow(/approval/);
    scenario.adapter.enableTrading();
    await expect(scenario.adapter.submit(plan.intent)).rejects.toThrow(/reviewed/);
    expect(data.posts).toEqual([]);
    scenario.authorize(plan, spotTestnetApprovalCode(plan));
    expect(await scenario.adapter.submit(plan.intent)).toMatchObject({ quantity: "0.0033", status: "PROTECTED",
      exchangeIds: { entry: "10", list: "5", stop: "11", target: "12" }, reservedQuote: "5.36741" });
    expect(data.state).toMatchObject({ eth: "1", locked: "0.0033" });
    scenario.adapter.disableTrading();
    await expect(scenario.adapter.submit(plan.intent)).rejects.toThrow(/locked/);
    scenario.adapter.shutdown();
    db.close();
    db = new EngineDatabase({ path, schema: spotTestnetSchema });
    const restarted = data.connect(db);
    expect(await restarted.adapter.reconcileStartup()).toBe("PROTECTED");
    expect(data.state.locked).toBe("0.0033");
    data.settle();
    expect(await restarted.adapter.reconcileStartup()).toBe("FLAT");
    expect(await restarted.adapter.reconcileStartup()).toBe("FLAT");
    expect(restarted.previous()).toMatchObject({ status: "FLAT", reservedQuote: "0" });
    expect(data.state.eth).toBe("1");
    expect(data.posts).toEqual(["/api/v3/order", "/api/v3/orderList/oco"]);
    expect(() => restarted.authorize(plan, spotTestnetApprovalCode(plan))).toThrow(/approval/);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

it.each(["unknown entry", "sub-minimum fill"] as const)("retains exposure and sends no second order for %s", async (outcome) => {
  const data = fixture();
  if (outcome === "sub-minimum fill") data.state.fill = "0.001";
  else data.state.acceptedUnknown = true;
  const db = new EngineDatabase({ path: ":memory:", schema: spotTestnetSchema });
  try {
    const initial = data.connect(db, true);
    expect(await initial.adapter.reconcileStartup()).toBe("FLAT");
    const plan = await initial.plan(signal());
    initial.authorize(plan, spotTestnetApprovalCode(plan));
    initial.adapter.enableTrading();
    expect(await initial.adapter.submit(plan.intent)).toMatchObject({ status: "RECOVERY_REQUIRED", reservedQuote: "5.36741" });
    const restarted = data.connect(db);
    expect(await restarted.adapter.reconcileStartup()).toBe("RECOVERY_REQUIRED");
    expect(() => restarted.adapter.enableTrading()).toThrow(/reconciliation/);
    expect(restarted.previous()?.reservedQuote).toBe("5.36741");
    expect(data.posts).toEqual(["/api/v3/order"]);
  } finally { db.close(); }
});

it("blocks an account substitution and revalidates fees before any POST", async () => {
  const data = fixture();
  const db = new EngineDatabase({ path: ":memory:", schema: spotTestnetSchema });
  try {
    const scenario = data.connect(db, true);
    expect(await scenario.adapter.reconcileStartup()).toBe("FLAT");
    const plan = await scenario.plan(signal());
    scenario.authorize(plan, spotTestnetApprovalCode(plan));
    scenario.adapter.enableTrading();
    data.state.fee = "0.001";
    await expect(scenario.adapter.submit(plan.intent)).rejects.toThrow(/fee or risk conditions changed/);
    expect(data.posts).toEqual([]);
    data.state.uid = 43;
    expect(await scenario.adapter.reconcileStartup()).toBe("RECOVERY_REQUIRED");
  } finally { db.close(); }
});

it("reads back a timed-out OCO using durable client IDs with no second placement", async () => {
  const data = fixture();
  data.state.ocoUnknown = true;
  const db = new EngineDatabase({ path: ":memory:", schema: spotTestnetSchema });
  try {
    const first = data.connect(db, true);
    expect(await first.adapter.reconcileStartup()).toBe("FLAT");
    const plan = await first.plan(signal());
    first.authorize(plan, spotTestnetApprovalCode(plan));
    first.adapter.enableTrading();
    expect(await first.adapter.submit(plan.intent)).toMatchObject({ status: "RECOVERY_REQUIRED", protectionAttempted: true,
      protectedQuantity: "0.0034" });
    const reopened = data.connect(db);
    expect(await reopened.adapter.reconcileStartup()).toBe("PROTECTED");
    expect(reopened.previous()).toMatchObject({ exchangeIds: { entry: "10", list: "5", stop: "11", target: "12" } });
    expect(data.posts).toEqual(["/api/v3/order", "/api/v3/orderList/oco"]);
  } finally { db.close(); }
});

it.each([undefined, Number.MAX_SAFE_INTEGER + 1])("binds a Testnet baseline to the authenticated key when UID %s cannot be decoded losslessly", async (uid) => {
  const data = fixture();
  data.state.uid = uid;
  const db = new EngineDatabase({ path: ":memory:", schema: spotTestnetSchema });
  try {
    expect(await data.connect(db).adapter.reconcileStartup()).toBe("RECOVERY_REQUIRED");
    expect(await data.connect(db, false, "a".repeat(64)).adapter.reconcileStartup()).toBe("FLAT");
    const unrelatedKey = data.connect(db, false, "b".repeat(64)).adapter;
    expect(await unrelatedKey.reconcileStartup()).toBe("RECOVERY_REQUIRED");
    expect(unrelatedKey.startupIssue).toMatch(/does not own this journal/);
    expect(data.posts).toEqual([]);
  } finally { db.close(); }
});
