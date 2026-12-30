import { createHash } from "node:crypto";
import { Decimal } from "decimal.js";
import type { EngineDatabase } from "../persistence/database.js";
import { BinanceExecutionJournal, type BinanceExecutionIntent, type BinanceSpotProductionTransport } from "./binance-execution.js";
import { type NativeSpotPath, record, rows, spotAsset, walletRows } from "./binance-private-rest.js";
import { readSpotNativeHistory, verifyAccountFilters } from "./spot-testnet-execution.js";
import { commissionEstimate } from "./spot-testnet-protection-preflight.js";
import { decimal, floorGrid, testnetScenarioRisk as spotRisk, validateSpotTestnetOrder as validateSpotOrder,
  type SpotTestnetMarket } from "./spot-testnet-market.js";
import { requireSpotProductionOrders, spotProductionReference } from "./spot-production-lock.js";

const applicationId = 1_095_918_204;
export const spotProductionSchema = { applicationId, migrations: [{
  version: 1, name: "spot_production_native_journal", up(db: EngineDatabase["connection"]) {
    db.pragma(`application_id = ${applicationId}`);
    db.exec(`CREATE TABLE spot_native_cash (id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT NOT NULL, baseline TEXT NOT NULL, delta TEXT NOT NULL) STRICT;
      CREATE TABLE spot_native_receipts (intent TEXT PRIMARY KEY, delta TEXT NOT NULL, fills TEXT NOT NULL) STRICT;`);
  },
}] };

type Params = Readonly<Record<string, string>>;
type NativeRest = (method: "GET" | "POST", path: NativeSpotPath, params: Params, signal: AbortSignal) => Promise<unknown>;
type Owned = Awaited<ReturnType<typeof readSpotNativeHistory>>;
type Policy = {
  observedAt: number;
  allowed: boolean;
  allocation: string;
  maximumGross: string;
  maximumCorrelated: string;
  maximumPositions: number;
  markedSpotGross: string;
  otherGross: string;
  otherCorrelated: string;
  otherPositions: number;
  otherUnderlyings: readonly string[];
  remainingLoss: string;
};
const D = Decimal.clone({ precision: 50 });
const age = 5_000;

function validatePermission(input: unknown) {
  const row = record(input);
  if (row.enableReading !== true || row.enableSpotAndMarginTrading !== true || row.ipRestrict !== true ||
      ["enableWithdrawals", "enableInternalTransfer", "permitsUniversalTransfer", "enableMargin",
        "enableFutures", "enableVanillaOptions"].some((key) => row[key] !== false)) {
    throw new Error("Spot Production key requires IP-restricted Spot-only permissions and disabled transfers and withdrawals.");
  }
}

export function createSpotProductionAccount(storage: EngineDatabase, request: NativeRest,
  market: (symbol: string, signal: AbortSignal) => Promise<SpotTestnetMarket>,
  capitalPolicy: (intent: BinanceExecutionIntent) => Policy, now = Date.now) {
  const db = storage.connection;
  if (db.pragma("application_id", { simple: true }) !== applicationId) throw new Error("Spot Production requires its own native journal.");
  const journal = new BinanceExecutionJournal(storage);
  const get = (path: NativeSpotPath, params: Params, signal: AbortSignal) => request("GET", path, params, signal);
  const anchor = db.prepare("SELECT owner,baseline,delta FROM spot_native_cash WHERE id=1");
  const readReceipt = db.prepare("SELECT delta,fills FROM spot_native_receipts WHERE intent=?");
  const writeReceipt = db.prepare(`INSERT INTO spot_native_receipts VALUES (?,?,?)
    ON CONFLICT(intent) DO UPDATE SET delta=excluded.delta,fills=excluded.fills`);
  const writeDelta = db.prepare("UPDATE spot_native_cash SET delta=? WHERE id=1");
  const persist = db.transaction((history: ReadonlyMap<string, Owned>, previousDelta: string, baseline: string, available: string) => {
    let next = new D(previousDelta);
    for (const [id, trade] of history) {
      const prior = readReceipt.get(id) as { delta: string; fills: string } | undefined;
      const fills = trade.proofs.flatMap(({ trades }) => trades);
      const byId = new Map(fills.map((fill) => [fill.id, fill]));
      if (prior && rows(JSON.parse(prior.fills)).some((fill) => JSON.stringify(byId.get(String(fill.id))) !== JSON.stringify(fill))) {
        throw new Error("Previously reconciled Spot Production fills changed.");
      }
      next = next.minus(prior?.delta ?? "0").plus(trade.quoteChange);
      const data = JSON.stringify(fills);
      if (!prior || prior.fills !== data || prior.delta !== trade.quoteChange) writeReceipt.run(id, trade.quoteChange, data);
    }
    if (!new D(baseline).plus(next).eq(available)) throw new Error("Spot Production cash does not reconcile to owned fills and fees.");
    if (!next.eq(previousDelta)) writeDelta.run(next.toFixed());
  });

  async function inventory(signal: AbortSignal) {
    const observedAt = now();
    const [account, openOrders, permissions] = await Promise.all([
      get("/api/v3/account", {}, signal).then(record), get("/api/v3/openOrders", {}, signal).then(rows),
      get("/sapi/v1/account/apiRestrictions", {}, signal),
    ]);
    validatePermission(permissions);
    const uid = account.uid;
    const identity = typeof uid === "string" && /^[1-9]\d{0,19}$/.test(uid) ||
      typeof uid === "number" && Number.isSafeInteger(uid) && uid > 0 ? String(uid) : undefined;
    if (!identity || account.accountType !== "SPOT" || typeof account.canTrade !== "boolean") {
      throw new Error("Spot Production account identity or permission evidence is incomplete.");
    }
    const owner = createHash("sha256").update(`arbix:spot-production:${identity}`).digest("hex");
    const balances = walletRows(account, "spot", spotAsset).map(({ asset, available, total }) => ({
      asset, available, locked: decimal(total).minus(decimal(available)).toFixed(),
    }));
    const quote = balances.find(({ asset }) => asset === "USDT");
    if (!quote || !decimal(quote.locked).isZero()) throw new Error("Spot Production quote cash is unavailable or partially locked.");
    let accountBaseline = anchor.get() as { owner: string; baseline: string; delta: string } | undefined;
    if (!accountBaseline) {
      if (db.prepare("SELECT 1 FROM binance_execution_intents LIMIT 1").get() || openOrders.length ||
          balances.some((row) => !decimal(row.locked).isZero() || row.asset !== "USDT" && !decimal(row.available).isZero())) {
        throw new Error("Spot Production baseline requires a dedicated, flat USDT account.");
      }
      db.prepare("INSERT INTO spot_native_cash VALUES(1,?,?, '0')").run(owner, quote.available);
      accountBaseline = { owner, baseline: quote.available, delta: "0" };
    }
    if (accountBaseline.owner !== owner) throw new Error("The account does not own this Spot Production journal.");
    const open = journal.open();
    const proofs = new Map<string, Owned>();
    for (const receipt of open) {
      signal.throwIfAborted();
      proofs.set(receipt.intent.id, await readSpotNativeHistory(request, receipt, signal));
    }
    const owned = new Map(open.map(({ intent }) => [intent.symbol.slice(0, -4), proofs.get(intent.id)!.quantity]));
    for (const balance of balances) {
      if (balance.asset === "USDT") continue;
      if (!decimal(balance.available).plus(decimal(balance.locked)).eq(owned.get(balance.asset) ?? "0")) {
        throw new Error("Spot Production owns no matching inventory for an exchange balance.");
      }
      owned.delete(balance.asset);
    }
    if ([...owned.values()].some((size) => !decimal(size).isZero())) throw new Error("Owned Spot Production balances were not returned.");
    signal.throwIfAborted();
    if (now() - observedAt > age) throw new Error("Spot Production reconciliation evidence expired.");
    persist.immediate(proofs, accountBaseline.delta, accountBaseline.baseline, quote.available);
    return { observedAt, balances, openOrders, quote, canTrade: account.canTrade, proofs };
  }

  async function readStartup(product: "spot" | "usdm", reference: string, signal: AbortSignal) {
    if (product !== "spot" || reference !== spotProductionReference) throw new Error("Spot Production scope is required.");
    const state = await inventory(signal);
    return { product, observedAt: state.observedAt, historyThrough: state.observedAt,
      balances: state.balances, openOrders: state.openOrders, positions: [] };
  }

  async function readEvidence(intent: BinanceExecutionIntent, reference: string, signal: AbortSignal) {
    if (intent.product !== "spot" || reference !== spotProductionReference) throw new Error("Spot Production scope is required.");
    const current = journal.get(intent.id);
    const [state, view] = await Promise.all([inventory(signal), market(intent.symbol, signal)]);
    const fill = state.proofs.get(intent.id);
    const owned = journal.open();
    const allowedOrders = new Map<string | undefined, { row: typeof owned[number]; id: string | undefined; type: string }>(owned.flatMap((row) => [
      [row.clientIds?.stop, { row, id: row.exchangeIds?.stop, type: "STOP_LOSS" }],
      [row.clientIds?.target, { row, id: row.exchangeIds?.target, type: "LIMIT_MAKER" }],
    ] as const));
    const seen = new Set<string>();
    const unexpected = state.openOrders.filter((order) => {
      if (typeof order.clientOrderId !== "string" || seen.has(order.clientOrderId)) return true;
      const expected = allowedOrders.get(order.clientOrderId);
      if (!expected || order.symbol !== expected.row.intent.symbol || order.side !== "SELL" || order.type !== expected.type ||
          expected.id !== undefined && String(order.orderId) !== expected.id ||
          expected.row.exchangeIds?.list !== undefined && String(order.orderListId) !== expected.row.exchangeIds.list) return true;
      seen.add(order.clientOrderId);
      return false;
    });
    const protectedUnchanged = owned.every((row) => {
      if (row.status !== "PROTECTED") return false;
      const held = state.balances.find((balance) => balance.asset === row.intent.symbol.slice(0, -4));
      return !!held && !!row.quantity && !!row.clientIds && seen.has(row.clientIds.stop) && seen.has(row.clientIds.target) &&
        decimal(held.locked).eq(decimal(row.quantity).minus(row.residue ?? "0")) && decimal(held.available).eq(row.residue ?? "0");
    });
    let capital: Awaited<ReturnType<BinanceSpotProductionTransport["readEvidence"]>>["account"]["capital"] = undefined;
    let allowed = false;
    if (!current) {
      const [feeBody, filters] = await Promise.all([
        get("/api/v3/account/commission", { symbol: intent.symbol }, signal),
        get("/api/v3/myFilters", { symbol: intent.symbol }, signal),
      ]);
      const asset = intent.symbol.slice(0, -4);
      const fees = commissionEstimate(feeBody, 200, intent.symbol);
      const maxPosition = verifyAccountFilters(filters, view, intent.quantity, intent.limit, intent.target, asset);
      const base = state.balances.find((balance) => balance.asset === asset);
      if (maxPosition !== undefined && decimal(base?.available ?? "0").plus(decimal(intent.quantity)).gt(decimal(maxPosition))) {
        throw new Error("Spot Production account position filter exceeded.");
      }
      const risk = spotRisk(view, intent, fees);
      const policy = capitalPolicy(intent);
      const nativeGross = owned.reduce((total, row) => total.plus(decimal(row.quantity ?? "0").mul(row.intent.limit)), new D(0));
      const markedSpot = D.max(nativeGross, decimal(policy.markedSpotGross));
      const gross = markedSpot.plus(decimal(policy.otherGross));
      const correlated = markedSpot.plus(D.max(decimal(policy.otherGross), decimal(policy.otherCorrelated)));
      const target = decimal(intent.target);
      const targetNet = D.min(decimal(risk.conservativeSellable).mul(target),
        decimal(intent.quantity).mul(target).minus(risk.entryFee)).minus(risk.principal).minus(target.mul(intent.quantity).mul(fees.makerSell));
      const policyAge = now() - policy.observedAt;
      allowed = policy.allowed && policyAge >= 0 && policyAge <= age && targetNet.gt(0) &&
        Number.isSafeInteger(policy.maximumPositions) && policy.maximumPositions > 0 && policy.maximumPositions <= 10 &&
        Number.isSafeInteger(policy.otherPositions) && policy.otherPositions >= 0 &&
        owned.length + policy.otherPositions < policy.maximumPositions && !policy.otherUnderlyings.includes(asset);
      capital = { observedAt: state.observedAt, available: state.quote.available, allocation: policy.allocation, committed: "0",
        pendingReserved: "0", pendingOrders: unexpected.length, entryFee: risk.entryFee, exitFee: risk.exitFee, adverseFunding: "0",
        slippage: risk.slippage, initialMargin: "0", stressedLoss: risk.stressedLoss, remainingLoss: policy.remainingLoss,
        gross: gross.toFixed(), correlated: correlated.toFixed(), maximumGross: policy.maximumGross, maximumCorrelated: policy.maximumCorrelated };
    } else if (current.status === "ENTRY_PENDING" && fill && decimal(fill.quantity).gt(0)) {
      validateSpotOrder(view, intent, floorGrid(decimal(fill.quantity), view.step), false);
    }
    const prefix = `arb-${intent.id}-`;
    return { rules: view.rule, account: { product: "spot" as const, symbol: intent.symbol, observedAt: state.observedAt,
      authorizedRisk: allowed, feesVerified: !!capital, canTrade: state.canTrade, withdrawalsDisabled: true, oneWayIsolated: true,
      quantity: fill?.quantity ?? "0", netEntry: fill?.netEntry ?? "0", entryGross: fill?.entryGross ?? "0", netExit: fill?.netExit ?? "0",
      noOtherOrdersOrExposure: unexpected.length === 0 && (!!current || protectedUnchanged),
      openProtectionIds: state.openOrders.filter((order) => order.symbol === intent.symbol && typeof order.clientOrderId === "string" &&
        order.clientOrderId.startsWith(prefix)).map((order) => String(order.clientOrderId)),
      ...(capital && { capital }),
    } };
  }
  const transport: BinanceSpotProductionTransport = {
    kind: "spot-production",
    readStartup, readEvidence,
    request(order, reference, signal) {
      if (order.product !== "spot" || reference !== spotProductionReference) throw new Error("Spot Production scope is required.");
      if (order.method === "POST") requireSpotProductionOrders();
      if (order.path !== "/api/v3/order" && order.path !== "/api/v3/orderList" && order.path !== "/api/v3/orderList/oco") {
        throw new Error("Spot Production order endpoint is outside scope.");
      }
      return request(order.method, order.path, order.params, signal);
    },
  };
  return { journal, transport, settlement(id: string) {
    const receipt = journal.get(id);
    const verified = readReceipt.get(id) as { delta: string } | undefined;
    return receipt?.status === "FLAT" && verified ? { quoteChange: verified.delta, residue: receipt.residue ?? "0" } : null;
  } };
}
