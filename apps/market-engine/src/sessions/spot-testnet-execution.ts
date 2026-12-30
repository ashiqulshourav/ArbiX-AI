import { createHash, randomBytes } from "node:crypto";
import { BinanceExecutionJournal, type BinanceExecutionIntent, type BinanceSpotTestnetTransport, type OrderRequest } from "./binance-execution.js";
import { reconcileTrades, record, rows, spotAsset, spotTestnetProtectionSymbol as symbol, spotTestnetReference, walletRows,
  type binanceSpotTestnetExecutionRest } from "./binance-private-rest.js";
import type { EngineDatabase } from "../persistence/database.js";
import { commissionEstimate } from "./spot-testnet-protection-preflight.js";
import { decimal, floorGrid, proposeSpotTestnet, spotTestnetMarket, testnetAllocation, testnetExposure, testnetLossLimit,
  testnetScenarioRisk, validateSpotTestnetOrder, type SpotTestnetMarket } from "./spot-testnet-market.js";

const testnetApplicationId = 1_095_918_203;
export const spotTestnetSchema = { applicationId: testnetApplicationId, migrations: [{
  version: 1, name: "spot_testnet_native_acceptance", up(db: EngineDatabase["connection"]) {
    db.pragma(`application_id = ${testnetApplicationId}`);
    db.exec(`CREATE TABLE spot_testnet_baseline (id INTEGER PRIMARY KEY CHECK(id = 1), snapshot TEXT NOT NULL) STRICT;
      CREATE TABLE spot_testnet_authorization (id INTEGER PRIMARY KEY CHECK(id = 1), accepted_at INTEGER NOT NULL, plan TEXT NOT NULL) STRICT;
      CREATE TABLE spot_testnet_fills (order_id TEXT PRIMARY KEY, fills TEXT NOT NULL) STRICT;`);
  },
}] };

const baseAsset = "ETH";
const quoteAsset = "USDT";
const terminal = new Set(["FILLED", "CANCELED", "EXPIRED", "EXPIRED_IN_MATCH", "REJECTED"]);
const maximumPlanAge = 90_000;
type SignedRead = ReturnType<typeof binanceSpotTestnetExecutionRest>;
type Balance = { asset: string; available: string; locked: string };
type Baseline = { id: string; identity: string; balances: Balance[] };
type OrderProof = Awaited<ReturnType<typeof ownedFill>>;
type Market = ReturnType<typeof spotTestnetMarket>;

function identifier(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === "string" && /^(?:0|[1-9]\d{0,19})$/.test(value)) return value;
  throw new Error("Unsafe or missing Testnet exchange identity.");
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const client = (id: string, suffix: string) => `arb-${id}-${suffix}`;

function checkedOrder(value: unknown, clientId: string, side: "BUY" | "SELL", expectedSymbol = symbol) {
  const row = record(value);
  if (row.symbol !== expectedSymbol || row.clientOrderId !== clientId || row.side !== side) throw new Error("Testnet returned an unowned order.");
  return row;
}

async function ownedFill(api: SignedRead, order: Record<string, unknown>, signal: AbortSignal, symbol = "ETHUSDT") {
  const baseAsset = symbol.slice(0, -4);
  const id = identifier(order.orderId);
  const gross = decimal(order.executedQty);
  const quote = decimal(order.cummulativeQuoteQty);
  if (gross.isZero()) {
    if (!quote.isZero()) throw new Error("Zero quantity has a nonzero quote debit.");
    return { id, trades: [], tradeTimes: [], quoteChange: "0" };
  }
  const fills = rows(await api("GET", "/api/v3/myTrades", { symbol, orderId: id, limit: "1000" }, signal));
  if (fills.length >= 1_000) throw new Error("Testnet trade history exceeds the reconciliation limit.");
  let filled = decimal("0"), cost = decimal("0"), quoteFees = decimal("0");
  const trades = fills.map((row) => {
    if (identifier(row.orderId) !== id || row.symbol !== symbol || row.isBuyer !== (order.side === "BUY")) {
      throw new Error("Testnet fill has an unexpected owner, instrument or side.");
    }
    const qty = decimal(row.qty), price = decimal(row.price), quoteQty = decimal(row.quoteQty), commission = decimal(row.commission);
    if (qty.lte(0) || price.lte(0) || quoteQty.lte(0)) throw new Error("Invalid Testnet fill quantities.");
    const commissionAsset = spotAsset(row.commissionAsset);
    if (commission.gt(0) && commissionAsset !== baseAsset && commissionAsset !== quoteAsset) {
      throw new Error("Testnet returned an unmodeled commission asset.");
    }
    filled = filled.plus(qty);
    cost = cost.plus(quoteQty);
    if (commissionAsset === quoteAsset) quoteFees = quoteFees.plus(commission);
    return { symbol, orderId: id, id: identifier(row.id), isBuyer: row.isBuyer, price: price.toFixed(),
      qty: qty.toFixed(), quoteQty: quoteQty.toFixed(), commission: commission.toFixed(), commissionAsset };
  });
  if (!filled.eq(gross) || !cost.eq(quote)) throw new Error("Testnet fills do not reconcile to the order quantities.");
  return { id, trades, tradeTimes: fills.map(({ time }) => typeof time === "number" && Number.isSafeInteger(time) && time > 0 ? time : null),
    quoteChange: (order.side === "BUY" ? cost.neg() : cost).minus(quoteFees).toFixed() };
}

export async function readSpotNativeHistory(api: SignedRead, intentReceipt: NonNullable<ReturnType<BinanceExecutionJournal["get"]>>,
  signal: AbortSignal) {
  const { id, symbol } = intentReceipt.intent;
  const baseAsset = symbol.slice(0, -4);
  const lookup = (suffix: string, side: "BUY" | "SELL") => {
    const origClientOrderId = client(id, suffix);
    return api("GET", "/api/v3/order", { symbol, origClientOrderId }, signal).then((order) => checkedOrder(order, origClientOrderId, side, symbol));
  };
  const entry = await lookup("i", "BUY");
  if (entry.type !== "LIMIT" || entry.timeInForce !== "IOC" || !terminal.has(String(entry.status)) ||
      !decimal(entry.origQty).eq(intentReceipt.intent.quantity) || !decimal(entry.price).eq(intentReceipt.intent.limit) ||
      decimal(entry.executedQty).gt(intentReceipt.intent.quantity) ||
      entry.status === "FILLED" && !decimal(entry.executedQty).eq(intentReceipt.intent.quantity) ||
      entry.status === "REJECTED" && !decimal(entry.executedQty).isZero() ||
      intentReceipt.exchangeIds?.entry !== undefined && intentReceipt.exchangeIds.entry !== identifier(entry.orderId)) {
    throw new Error("The Spot IOC is still pending or does not match the journal.");
  }
  const orders = [entry];
  let closing = false;
  if (intentReceipt.protectionAttempted || intentReceipt.repairAttempted) {
    const list = record(await api("GET", "/api/v3/orderList", { origClientOrderId: client(id, "oco") }, signal));
    const listId = identifier(list.orderListId);
    const members = rows(list.orders);
    if (list.symbol !== symbol || list.listClientOrderId !== client(id, "oco") || list.contingencyType !== "OCO" ||
        !["EXECUTING", "ALL_DONE"].includes(String(list.listOrderStatus)) || members.length !== 2 ||
        intentReceipt.exchangeIds?.list !== undefined && intentReceipt.exchangeIds.list !== listId) throw new Error("Unmatched Spot OCO.");
    const legs = await Promise.all([lookup("sl", "SELL"), lookup("tp", "SELL")]);
    const protectedSize = decimal(intentReceipt.protectedQuantity);
    for (const [index, leg] of legs.entries()) {
      const stop = index === 0, orderId = identifier(leg.orderId), known = intentReceipt.exchangeIds?.[stop ? "stop" : "target"];
      if (identifier(leg.orderListId) !== listId || known !== undefined && known !== orderId ||
          !members.some((member) => member.clientOrderId === leg.clientOrderId && identifier(member.orderId) === orderId) ||
          leg.type !== (stop ? "STOP_LOSS" : "LIMIT_MAKER") ||
          !decimal(leg.origQty).eq(protectedSize) || decimal(leg.executedQty).gt(protectedSize) ||
          !decimal(stop ? leg.stopPrice : leg.price).eq(stop ? intentReceipt.intent.stop : intentReceipt.intent.target)) {
        throw new Error("Unmatched Spot protection leg.");
      }
    }
    if (identifier(legs[0]!.orderId) === identifier(legs[1]!.orderId)) throw new Error("Duplicate Spot protection leg.");
    closing = list.listOrderStatus === "ALL_DONE" && legs.every(({ status }) => terminal.has(String(status)));
    orders.push(...legs);
    const sold = legs.reduce((sum, leg) => sum.plus(decimal(leg.executedQty)), decimal("0"));
    if (sold.gt(protectedSize)) throw new Error("Spot OCO exits exceed the confirmed protection quantity.");
  }
  const proofs: OrderProof[] = await Promise.all(orders.map((order) => ownedFill(api, order, signal, symbol)));
  const entryProof = proofs[0]!;
  const result = reconcileTrades("spot", proofs.flatMap(({ trades }) => trades), entryProof.id,
    new Set(proofs.slice(1).map(({ id }) => id)), baseAsset, "BUY");
  if (orders.length > 1 && !decimal(result.netExit).isZero() && !closing) throw new Error("Spot protection still has a pending exit outcome.");
  signal.throwIfAborted();
  const quoteChange = proofs.reduce((total, proof) => total.plus(decimal(proof.quoteChange.replace(/^-/, "")).mul(proof.quoteChange.startsWith("-") ? -1 : 1)), decimal("0"));
  return { ...result, quoteChange: quoteChange.toFixed(), proofs };
}

export async function inspectSpotTestnetOrders(api: SignedRead, input: unknown, signal: AbortSignal) {
  const receipt = record(input);
  const intent = record(receipt.intent);
  const ids = record(receipt.exchangeIds);
  const id = intent.id;
  if (typeof id !== "string" || !/^[a-f0-9]{16}$/.test(id) || intent.symbol !== symbol || intent.product !== "spot") {
    throw new Error("Inspect requires the existing Spot Testnet journal intent.");
  }
  const observedAt = new Date().toISOString();
  const getOrder = async (suffix: string, side: "BUY" | "SELL", expectedId: unknown) => {
    const origClientOrderId = client(id, suffix);
    const order = checkedOrder(await api("GET", "/api/v3/order", { symbol, origClientOrderId }, signal), origClientOrderId, side);
    if (identifier(order.orderId) !== identifier(expectedId)) throw new Error("Testnet order does not match the journal exchange ID.");
    const proof = await ownedFill(api, order, signal);
    return { orderId: proof.id, orderListId: order.orderListId, type: order.type, side: order.side, status: order.status,
      limit: decimal(order.price).toFixed(), stop: decimal(order.stopPrice).toFixed(),
      quantity: decimal(order.origQty).toFixed(), filled: decimal(order.executedQty).toFixed(),
      quote: decimal(order.cummulativeQuoteQty).toFixed(),
      fills: proof.trades.map((trade, index) => ({ ...trade, time: proof.tradeTimes[index] ?? null })) };
  };
  const [entry, stop, target, listBody] = await Promise.all([
    getOrder("i", "BUY", ids.entry), getOrder("sl", "SELL", ids.stop), getOrder("tp", "SELL", ids.target),
    api("GET", "/api/v3/orderList", { origClientOrderId: client(id, "oco") }, signal),
  ]);
  const list = record(listBody);
  const listId = identifier(ids.list);
  const members = rows(list.orders);
  if (list.symbol !== symbol || list.listClientOrderId !== client(id, "oco") || identifier(list.orderListId) !== listId ||
      list.contingencyType !== "OCO" || stop.type !== "STOP_LOSS" || target.type !== "LIMIT_MAKER" || stop.quantity !== target.quantity ||
      members.length !== 2 || ![stop, target].every((leg) => identifier(leg.orderListId) === listId &&
        members.some((member) => identifier(member.orderId) === leg.orderId))) throw new Error("Testnet OCO does not match the journal.");
  return { environment: "Binance Spot Testnet", observedAt, intentId: id, entry, oco: {
    listId, status: list.listOrderStatus, stop, target,
  }, orderSubmissionAuthorized: false };
}

export function verifyAccountFilters(value: unknown, view: SpotTestnetMarket, size: string, buyLimit: string, target: string, base = baseAsset) {
  const body = record(value);
  const relevant = rows(body.symbolFilters);
  for (const row of [...rows(body.exchangeFilters), ...relevant]) {
    switch (row.filterType) {
      case "EXCHANGE_MAX_NUM_ORDERS": case "MAX_NUM_ORDERS":
        if (!Number.isSafeInteger(row.maxNumOrders) || Number(row.maxNumOrders) < 2) throw new Error("Insufficient Testnet OCO order slots.");
        break;
      case "EXCHANGE_MAX_NUM_ALGO_ORDERS": case "MAX_NUM_ALGO_ORDERS":
        if (!Number.isSafeInteger(row.maxNumAlgoOrders) || Number(row.maxNumAlgoOrders) < 1) throw new Error("No Testnet stop slot.");
        break;
      case "EXCHANGE_MAX_NUM_ORDER_LISTS": case "MAX_NUM_ORDER_LISTS":
        if (!Number.isSafeInteger(row.maxNumOrderLists) || Number(row.maxNumOrderLists) < 1) throw new Error("No Testnet OCO list slot.");
        break;
      case "MAX_POSITION":
        break; // Checked against actual base inventory below.
      case "PRICE_FILTER": case "LOT_SIZE": case "MARKET_LOT_SIZE": case "NOTIONAL": case "MIN_NOTIONAL":
      case "PERCENT_PRICE": case "PERCENT_PRICE_BY_SIDE": case "ICEBERG_PARTS": case "TRAILING_DELTA":
      case "MAX_NUM_ORDER_AMENDS": case "MAX_NUM_ICEBERG_ORDERS": case "EXCHANGE_MAX_NUM_ICEBERG_ORDERS":
        break;
      default: throw new Error("Testnet reported an unsupported account or symbol filter.");
    }
  }
  const orderValue = decimal(size).mul(decimal(buyLimit));
  for (const row of rows(body.assetFilters)) {
    if (row.filterType !== "MAX_ASSET") throw new Error("Unsupported Testnet account asset filter.");
    const asset = spotAsset(row.asset);
    if (asset === base && decimal(size).gt(decimal(row.limit)) ||
        asset === quoteAsset && (orderValue.gt(decimal(row.limit)) ||
          decimal(size).mul(decimal(target)).gt(decimal(row.limit)) ||
          view.marketReferences.some((price) => decimal(size).mul(price).gt(decimal(row.limit))))) {
      throw new Error("Testnet account asset limit exceeded.");
    }
  }
  return relevant.find(({ filterType }) => filterType === "MAX_POSITION")?.maxPosition;
}

export type SpotTestnetPlan = {
  observedAt: number; intent: BinanceExecutionIntent; availableUsdt: string; fees: ReturnType<typeof commissionEstimate>;
  risk: ReturnType<typeof testnetScenarioRisk>;
};
export const spotTestnetApprovalCode = (plan: SpotTestnetPlan) => `APPROVE SPOT TESTNET ${digest(JSON.stringify(plan)).slice(0, 12)}`;

export function createSpotTestnetExecution(storage: EngineDatabase, api: SignedRead, market: Market, now = Date.now,
  authenticatedKeyFingerprint?: string) {
  const db = storage.connection;
  const journal = new BinanceExecutionJournal(storage);
  let baseline = JSON.parse((db.prepare("SELECT snapshot FROM spot_testnet_baseline WHERE id=1").pluck().get() as string | undefined) ?? "null") as Baseline | null;
  if (baseline && (!/^[a-f0-9]{16}$/.test(baseline.id) || !/^[a-f0-9]{64}$/.test(baseline.identity) || !Array.isArray(baseline.balances))) {
    throw new Error("Invalid durable Testnet ownership baseline.");
  }
  let approval: SpotTestnetPlan | undefined;
  let prepared: SpotTestnetPlan | undefined;
  let stagedEntryAt: number | undefined;
  let dispatchedEntry = false;
  let dispatchedProtection = false;
  const previous = () => baseline ? journal.get(baseline.id) : undefined;

  const account = async (signal: AbortSignal) => {
    const observedAt = now();
    const [account, currentOrders] = await Promise.all([
      api("GET", "/api/v3/account", {}, signal).then(record), api("GET", "/api/v3/openOrders", {}, signal).then(rows),
    ]);
    // An unsafe JSON number cannot prove account identity. Use the exact authenticated
    // Testnet key when the response UID is unavailable or cannot be decoded losslessly.
    const uid = typeof account.uid === "number" && Number.isSafeInteger(account.uid) && account.uid > 0 ? String(account.uid) :
      typeof account.uid === "string" && /^[1-9]\d{0,19}$/.test(account.uid) ? account.uid : undefined;
    const identity = uid && uid !== "0" ? digest(uid) : authenticatedKeyFingerprint;
    if (!identity || !/^[a-f0-9]{64}$/.test(identity)) throw new Error("Testnet account identity evidence is missing.");
    if (account.accountType !== undefined && account.accountType !== "SPOT") throw new Error("Testnet accountType conflicts with Spot scope.");
    if (typeof account.canTrade !== "boolean") throw new Error("Testnet account canTrade is missing or invalid.");
    const balances = walletRows(account, "spot", spotAsset).map(({ asset, available, total }) => ({
      asset, available, locked: decimal(total).minus(decimal(available)).toFixed(),
    }));
    const quote = balances.find((balance) => balance.asset === quoteAsset);
    if (!quote) throw new Error("Spot Testnet USDT balance is missing.");
    if (!baseline) {
      if (currentOrders.length || balances.some((balance) => balance.locked !== "0") ||
          db.prepare("SELECT 1 FROM binance_execution_intents LIMIT 1").get()) {
        throw new Error("A new Testnet baseline requires an account without open orders or locked holdings.");
      }
      const created = { id: randomBytes(8).toString("hex"), identity, balances };
      db.prepare("INSERT INTO spot_testnet_baseline VALUES (1,?)").run(JSON.stringify(created));
      baseline = created;
    }
    if (baseline.identity !== identity) throw new Error("The Testnet account does not own this journal.");
    return { observedAt, canTrade: account.canTrade, balances, quote, orders: currentOrders };
  };

  async function history(signal: AbortSignal) {
    const intentReceipt = previous();
    const empty = { entryGross: "0", netEntry: "0", netExit: "0", quantity: "0", quoteChange: "0" };
    if (!intentReceipt) return empty;
    const { proofs, ...result } = await readSpotNativeHistory(api, intentReceipt, signal);
    const saved = db.prepare("SELECT fills FROM spot_testnet_fills WHERE order_id = ?").pluck();
    const persist = db.prepare("INSERT INTO spot_testnet_fills VALUES (?,?) ON CONFLICT(order_id) DO UPDATE SET fills=excluded.fills");
    db.transaction(() => {
      for (const proof of proofs) {
        const priorJson = saved.get(proof.id) as string | undefined;
        const next = JSON.stringify(proof.trades);
        if (priorJson === next) continue;
        const prior = priorJson ? rows(JSON.parse(priorJson)) : [];
        const index = new Map(proof.trades.map((fill) => [fill.id, fill]));
        if (prior.some((fill) => JSON.stringify(index.get(String(fill.id))) !== JSON.stringify(fill))) {
          throw new Error("Already reconciled Testnet fill evidence changed.");
        }
        persist.run(proof.id, next);
      }
    })();
    return result;
  }

  async function inventory(signal: AbortSignal) {
    const state = await account(signal);
    const fills = await history(signal);
    const source = new Map(baseline!.balances.map((balance) => [balance.asset, balance]));
    const balances = state.balances.map(({ asset, available, locked }) => {
      const original = source.get(asset);
      source.delete(asset);
      const change = decimal(available).plus(decimal(locked)).minus(original?.available ?? "0");
      if (asset === quoteAsset) {
        if (!change.eq(fills.quoteChange) || !decimal(locked).isZero()) throw new Error("Testnet quote balances do not match attributed fills and fees.");
        return { asset, available, locked };
      }
      if (asset === baseAsset) {
        if (!change.eq(fills.quantity) || decimal(locked).gt(fills.quantity)) throw new Error("Testnet ETH exposure does not match owned fills.");
        const settled = previous();
        if (settled?.status === "FLAT") {
          if (!change.eq(settled.residue ?? "0") || !decimal(locked).isZero()) throw new Error("Unresolved Testnet residue.");
          return { asset, available: "0", locked: "0" };
        }
        return { asset, available: change.minus(decimal(locked)).toFixed(), locked };
      }
      if (!change.isZero() || !decimal(locked).isZero()) throw new Error("A pre-existing Testnet holding changed outside the scenario.");
      return { asset, available: "0", locked: "0" };
    });
    if ([...source.values()].some(({ available }) => !decimal(available).isZero()) ||
        decimal(fills.quantity).gt(0) && !balances.some(({ asset }) => asset === baseAsset)) throw new Error("Missing Testnet baseline holdings.");
    return { ...state, balances, fills };
  }

  async function terms(signal: AbortSignal) {
    return commissionEstimate(await api("GET", "/api/v3/account/commission", { symbol }, signal), 200);
  }

  async function review(state: Awaited<ReturnType<typeof inventory>>, view: SpotTestnetMarket, intent: BinanceExecutionIntent,
    fees: Awaited<ReturnType<typeof terms>>, signal: AbortSignal) {
    const raw = await api("GET", "/api/v3/myFilters", { symbol }, signal);
    const maxPosition = verifyAccountFilters(raw, view, intent.quantity, intent.limit, intent.target);
    const initialBase = baseline!.balances.find(({ asset }) => asset === baseAsset)?.available ?? "0";
    if (maxPosition !== undefined && decimal(initialBase).plus(decimal(intent.quantity)).gt(decimal(maxPosition))) {
      throw new Error("Testnet account ETH position limit exceeded.");
    }
    const risk = testnetScenarioRisk(view, intent, fees);
    if (!state.canTrade || state.orders.length || decimal(state.quote.available).lt(decimal(risk.reserve))) {
      throw new Error("Testnet Spot account is ineligible, has pending orders, or has insufficient available USDT.");
    }
    const observedAt = Math.min(state.observedAt, view.rule.observedAt);
    if (now() - observedAt > 5_000) throw new Error("Testnet rule or account evidence expired.");
    return { observedAt, intent, availableUsdt: state.quote.available, fees, risk };
  }

  const transport: BinanceSpotTestnetTransport = {
    kind: "spot-testnet",
    async request(order: OrderRequest, reference, signal) {
      if (order.product !== "spot" || reference !== spotTestnetReference || !baseline) throw new Error("Order is outside the Testnet scenario.");
      const receipt = previous();
      if (!receipt) throw new Error("Order is outside the Testnet journal.");
      const params = order.params;
      const intent = receipt.intent;
      if (order.method === "GET") {
        if (order.path === "/api/v3/order" && params.symbol === symbol &&
            ["i", "sl", "tp"].some((suffix) => params.origClientOrderId === client(intent.id, suffix))) return api("GET", "/api/v3/order", params, signal);
        if (order.path === "/api/v3/orderList" && params.origClientOrderId === client(intent.id, "oco")) return api("GET", "/api/v3/orderList", params, signal);
        throw new Error("Unknown Testnet order query.");
      }
      if (!approval || params.symbol !== symbol || JSON.stringify(intent) !== JSON.stringify(approval.intent)) {
        throw new Error("Testnet order requires explicit approval for the journaled plan.");
      }
      if (order.path === "/api/v3/order" && params.newClientOrderId === client(intent.id, "i") &&
          params.side === "BUY" && params.type === "LIMIT" && params.timeInForce === "IOC" &&
          params.quantity === intent.quantity && params.price === intent.limit && receipt.status === "ENTRY_PENDING" &&
          !dispatchedEntry && stagedEntryAt !== undefined && stagedEntryAt <= now() && now() - stagedEntryAt <= 5_000 &&
          approval.observedAt <= now() && now() - approval.observedAt <= maximumPlanAge) {
        dispatchedEntry = true;
        return api("POST", "/api/v3/order", params, signal);
      }
      if (order.path === "/api/v3/orderList/oco" && receipt.status === "PROTECTION_PENDING" &&
          receipt.protectionAttempted && dispatchedEntry && !dispatchedProtection && receipt.exchangeIds?.entry !== undefined &&
          params.listClientOrderId === client(intent.id, "oco") && params.aboveClientOrderId === client(intent.id, "tp") &&
          params.belowClientOrderId === client(intent.id, "sl") && params.side === "SELL" && params.aboveType === "LIMIT_MAKER" &&
          params.belowType === "STOP_LOSS" && params.abovePrice === intent.target && params.belowStopPrice === intent.stop &&
          decimal(params.quantity).eq(decimal(receipt.quantity).minus(decimal(receipt.residue ?? "0")))) {
        dispatchedProtection = true;
        return api("POST", "/api/v3/orderList/oco", params, signal);
      }
      throw new Error("Unapproved or duplicate Spot Testnet order.");
    },
    async readStartup(product, reference, signal) {
      if (product !== "spot" || reference !== spotTestnetReference) throw new Error("Spot Testnet startup scope is invalid.");
      const state = await inventory(signal);
      return { product, balances: state.balances, openOrders: state.orders, positions: [],
        observedAt: state.observedAt, historyThrough: state.observedAt };
    },
    async readEvidence(intent, reference, signal) {
      if (intent.product !== "spot" || intent.symbol !== symbol || reference !== spotTestnetReference ||
          baseline?.id !== intent.id) throw new Error("Spot Testnet evidence scope is invalid.");
      const state = await inventory(signal);
      const receipt = previous();
      let rules, risk;
      if (!receipt) {
        if (!approval || JSON.stringify(intent) !== JSON.stringify(approval.intent)) throw new Error("A reviewed Testnet plan is required.");
        const [view, fees] = await Promise.all([market.snapshot(signal), terms(signal)]);
        const fresh = await review(state, view, intent, fees, signal);
        if (JSON.stringify(fees) !== JSON.stringify(approval.fees) || decimal(fresh.risk.stressedLoss).gt(decimal(approval.risk.stressedLoss)) ||
            decimal(fresh.risk.reserve).gt(decimal(approval.risk.reserve))) throw new Error("Testnet fee or risk conditions changed. Review again.");
        rules = view.rule;
        risk = fresh.risk;
        stagedEntryAt = fresh.observedAt;
      } else if (receipt.status === "ENTRY_PENDING" && dispatchedEntry && decimal(state.fills.quantity).gt(0)) {
        const view = await market.snapshot(signal);
        const sellable = floorGrid(decimal(state.fills.quantity), view.step);
        validateSpotTestnetOrder(view, intent, sellable, false);
        const base = state.balances.find(({ asset }) => asset === baseAsset);
        if (!base || decimal(base.available).lt(sellable) || state.orders.length) throw new Error("Testnet owned ETH is unavailable for protection.");
        rules = view.rule;
      } else {
        const result = await market.limits(signal);
        rules = { ...result.rule, reference: intent.limit };
      }
      return { rules, account: { product: "spot", symbol, observedAt: state.observedAt, authorizedRisk: !!risk,
        feesVerified: !!risk, canTrade: state.canTrade, withdrawalsDisabled: true, oneWayIsolated: true,
        quantity: state.fills.quantity, netEntry: state.fills.netEntry, entryGross: state.fills.entryGross, netExit: state.fills.netExit,
        noOtherOrdersOrExposure: state.orders.every(({ clientOrderId }) => clientOrderId === client(intent.id, "sl") || clientOrderId === client(intent.id, "tp")),
        openProtectionIds: state.orders.map(({ clientOrderId }) => {
          if (typeof clientOrderId !== "string") throw new Error("Invalid Testnet order identity.");
          return clientOrderId;
        }),
        capital: { observedAt: state.observedAt, available: state.quote.available, pendingReserved: "0", committed: "0", allocation: testnetAllocation,
          pendingOrders: state.orders.length, entryFee: risk?.entryFee ?? "0", exitFee: risk?.exitFee ?? "0", adverseFunding: "0",
          slippage: risk?.slippage ?? "0", initialMargin: "0", stressedLoss: risk?.stressedLoss ?? "0", remainingLoss: testnetLossLimit,
          gross: "0", correlated: "0", maximumGross: testnetExposure, maximumCorrelated: testnetExposure } } };
    },
  };
  return { journal, transport, previous,
    async plan(signal: AbortSignal) {
      if (previous()) throw new Error("The one Testnet attempt already has a journal receipt. Use Reconcile.");
      const [state, view, fees] = await Promise.all([inventory(signal), market.snapshot(signal), terms(signal)]);
      const intent = proposeSpotTestnet(view, baseline!.id, fees);
      prepared = await review(state, view, intent, fees, signal);
      return structuredClone(prepared);
    },
    authorize(plan: SpotTestnetPlan, code: string) {
      if (!prepared || previous() || JSON.stringify(plan) !== JSON.stringify(prepared) ||
          code !== spotTestnetApprovalCode(prepared) || prepared.observedAt > now() || now() - prepared.observedAt > maximumPlanAge) {
        throw new Error("Testnet approval does not match a current reviewed plan.");
      }
      db.prepare("INSERT INTO spot_testnet_authorization VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET accepted_at=excluded.accepted_at, plan=excluded.plan")
        .run(now(), JSON.stringify(prepared));
      approval = prepared;
      prepared = undefined;
    },
  };
}
