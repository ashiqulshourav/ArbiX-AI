import { Decimal } from "decimal.js";
import type { EngineDatabase } from "../persistence/database.js";

type Product = "spot" | "usdm";
type Side = "BUY" | "SELL";
type Status = "ENTRY_PENDING" | "PROTECTION_PENDING" | "PROTECTED" | "RECOVERY_REQUIRED" | "FLAT";
type Params = Readonly<Record<string, string>>;

export interface BinanceExecutionIntent {
  id: string;
  product: Product;
  symbol: string;
  side: Side;
  quantity: string;
  limit: string;
  stop: string;
  target: string;
}

interface OrderRequest {
  product: Product;
  method: "GET" | "POST";
  path: string;
  params: Params;
}

interface ExecutionRules {
  observedAt: number;
  step: string;
  tick: string;
  minimum: string;
  maxQuantity: string;
  minNotional: string;
  maxNotional: string;
  reference: string;
  ocoAllowed: boolean;
}

interface AccountEvidence {
  observedAt: number;
  product: Product;
  symbol: string;
  authorizedRisk: boolean;
  feesVerified: boolean;
  canTrade: boolean;
  withdrawalsDisabled: boolean;
  oneWayIsolated: boolean;
  /** Current net position owned by this intent, after base commissions. */
  quantity: string;
  /** Net base acquired by the entry, independently reconciled against exchange trades. */
  netEntry: string;
  entryGross: string;
  netExit: string;
  noOtherOrdersOrExposure: boolean;
  openProtectionIds: readonly string[];
}

export interface BinanceFixtureTransport {
  readonly kind: "deterministic-fixture";
  request(order: OrderRequest, credentialRef: string, signal: AbortSignal): Promise<unknown>;
  readEvidence(intent: BinanceExecutionIntent, credentialRef: string, signal: AbortSignal): Promise<{ rules: ExecutionRules; account: AccountEvidence }>;
}

interface Receipt {
  intent: BinanceExecutionIntent;
  status: Status;
  quantity: string | null;
  issue: string | null;
  protectionAttempted?: boolean;
  repairAttempted?: boolean;
}

/** Separate journal. Only deterministic fixtures open it in this release. */
export class BinanceExecutionJournal {
  constructor(private readonly storage: EngineDatabase) {
    storage.connection.exec(`CREATE TABLE IF NOT EXISTS binance_execution_intents (
      id TEXT PRIMARY KEY, active INTEGER NOT NULL CHECK(active IN (0,1)), receipt TEXT NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS binance_execution_active ON binance_execution_intents(active) WHERE active = 1;`);
  }

  get(id: string): Receipt | undefined {
    const row = this.storage.connection.prepare("SELECT receipt FROM binance_execution_intents WHERE id = ?").get(id) as { receipt: string } | undefined;
    return row ? JSON.parse(row.receipt) as Receipt : undefined;
  }

  reserve(intent: BinanceExecutionIntent): Receipt {
    const receipt: Receipt = { intent, status: "ENTRY_PENDING", quantity: null, issue: null };
    this.storage.connection.prepare("INSERT INTO binance_execution_intents VALUES (?,1,?)").run(intent.id, JSON.stringify(receipt));
    return receipt;
  }

  store(previous: Receipt, status: Status, quantity: string | null, issue: string | null = null,
    attempt?: "protectionAttempted" | "repairAttempted"): Receipt {
    const next = { ...previous, status, quantity, issue, ...(attempt && { [attempt]: true }) };
    if (this.storage.connection.prepare("UPDATE binance_execution_intents SET active = ?, receipt = ? WHERE id = ? AND receipt = ?")
      .run(status === "FLAT" ? 0 : 1, JSON.stringify(next), next.intent.id, JSON.stringify(previous)).changes !== 1) {
      throw new Error("Execution journal changed before reconciliation.");
    }
    return next;
  }
}

const maxAge = 5_000;
const terminalEntry = new Set(["FILLED", "EXPIRED", "EXPIRED_IN_MATCH", "CANCELED", "REJECTED"]);
const key = (id: string, suffix: string) => `arb-${id}-${suffix}`;
const reverse = (side: Side): Side => side === "BUY" ? "SELL" : "BUY";

function amount(value: unknown): Decimal {
  if (typeof value !== "string" || !/^\d{1,20}(?:\.\d{1,20})?$/.test(value)) throw new Error("Invalid exchange amount evidence.");
  return new Decimal(value);
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Missing Binance order evidence.");
  return value as Record<string, unknown>;
}

function validateIntent(intent: BinanceExecutionIntent) {
  if (!/^[A-Za-z0-9-]{1,24}$/.test(intent.id) || !/^[A-Z0-9]{1,16}USDT$/.test(intent.symbol) ||
      intent.product !== "spot" && intent.product !== "usdm" || intent.side !== "BUY" && intent.side !== "SELL" ||
      intent.product === "spot" && intent.side !== "BUY") throw new Error("Unsupported Binance entry intent.");
  const sign = intent.side === "BUY" ? 1 : -1;
  if (amount(intent.quantity).lte(0) || amount(intent.stop).lte(0) || amount(intent.target).lte(0) ||
      amount(intent.limit).minus(intent.stop).mul(sign).lte(0) || amount(intent.target).minus(intent.limit).mul(sign).lte(0)) {
    throw new Error("Directional entry and hard protection levels are required.");
  }
}

function validateSize(intent: BinanceExecutionIntent, rules: ExecutionRules, quantity: Decimal) {
  const prices = [intent.limit, intent.stop, intent.target].map(amount);
  if (amount(rules.step).lte(0) || amount(rules.tick).lte(0) || amount(rules.minimum).lte(0) || amount(rules.minNotional).lte(0) ||
      quantity.lt(rules.minimum) || quantity.gt(rules.maxQuantity) || !quantity.mod(rules.step).isZero() ||
      prices.some((price) => !price.mod(rules.tick).isZero() || price.mul(quantity).lt(rules.minNotional) || price.mul(quantity).gt(rules.maxNotional))) {
    throw new Error("Quantity or protection fails authoritative exchange filters.");
  }
}

const spotOrders = {
  entry: "/api/v3/order", list: "/api/v3/orderList", bracket: "/api/v3/orderList/oco",
};

const futuresOrders = {
  entry: "/fapi/v1/order", conditional: "/fapi/v1/algoOrder",
};

/**
 * Binance request and reconciliation contract. The server never instantiates this adapter.
 * The release has no credential resolver, signer or network transport for real money.
 */
export class BinanceExecutionAdapter {
  private controller = new AbortController();
  private active = false;
  private disconnected = false;

  constructor(private readonly journal: BinanceExecutionJournal, private readonly transport: BinanceFixtureTransport,
    private readonly credentialRef: string, private readonly now = Date.now) {
    if (transport.kind !== "deterministic-fixture" || !/^vault:[A-Za-z0-9/_-]{1,100}$/.test(credentialRef)) {
      throw new Error("Only a fixture transport and an external credential reference are permitted in this build.");
    }
  }

  connectionLost(): void {
    this.disconnected = true;
    this.controller.abort();
  }

  private async call(intent: BinanceExecutionIntent, method: "GET" | "POST", path: string, params: Params, signal: AbortSignal) {
    const bounded = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
    bounded.throwIfAborted();
    const response = await this.transport.request({ product: intent.product, method, path, params }, this.credentialRef, bounded);
    bounded.throwIfAborted();
    return record(response);
  }

  private async evidence(intent: BinanceExecutionIntent, signal: AbortSignal) {
    const bounded = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
    bounded.throwIfAborted();
    const { account, rules } = await this.transport.readEvidence(intent, this.credentialRef, bounded);
    bounded.throwIfAborted();
    const now = this.now();
    if ([account.observedAt, rules.observedAt].some((at) => !Number.isSafeInteger(at) || at <= 0 || at > now || now - at > maxAge) ||
        account.symbol !== intent.symbol || account.product !== intent.product || !account.noOtherOrdersOrExposure ||
        !account.withdrawalsDisabled || intent.product === "usdm" && !account.oneWayIsolated) {
      throw new Error("Fresh, exclusively scoped exchange account and rule evidence is required.");
    }
    return { account, rules };
  }

  private async entryQuantity(intent: BinanceExecutionIntent, signal: AbortSignal): Promise<Decimal> {
    const path = intent.product === "spot" ? spotOrders.entry : futuresOrders.entry;
    const id = key(intent.id, "i");
    const order = await this.call(intent, "GET", path, { symbol: intent.symbol, origClientOrderId: id }, signal);
    const filled = amount(order.executedQty);
    if (order.symbol !== intent.symbol || order.clientOrderId !== id || order.side !== intent.side ||
        !terminalEntry.has(String(order.status)) || !amount(order.origQty).eq(intent.quantity) || filled.gt(intent.quantity) ||
        (order.status === "FILLED" && !filled.eq(intent.quantity)) || (order.status === "REJECTED" && !filled.isZero())) {
      throw new Error("The IOC is pending or cannot be reconciled by its client ID.");
    }
    return filled;
  }

  async submit(intent: BinanceExecutionIntent): Promise<Receipt> {
    if (this.disconnected || this.active) throw new Error("Execution is locked pending reconciliation.");
    validateIntent(intent);
    if (this.journal.get(intent.id)) throw new Error("The execution intent has already been recorded.");
    this.active = true;
    const signal = this.controller.signal;
    let receipt: Receipt | undefined;
    try {
      const { account, rules } = await this.evidence(intent, signal);
      if (!account.authorizedRisk || !account.feesVerified || !account.canTrade || !amount(account.quantity).isZero() ||
          account.openProtectionIds.length || intent.product === "spot" && !rules.ocoAllowed) {
        throw new Error("Exchange entry preflight blocked by account, fees, exposure or protection rules.");
      }
      validateSize(intent, rules, amount(intent.quantity));
      this.protectionLevels(intent, rules);
      receipt = this.journal.reserve(intent);
      const futures = intent.product === "usdm";
      await this.call(intent, "POST", futures ? futuresOrders.entry : spotOrders.entry, {
        symbol: intent.symbol, side: intent.side, type: "LIMIT", timeInForce: "IOC", price: intent.limit, quantity: intent.quantity,
        newClientOrderId: key(intent.id, "i"), ...(futures && { positionSide: "BOTH", newOrderRespType: "RESULT" }),
      }, signal);
      const filled = await this.entryQuantity(intent, signal);
      const current = await this.evidence(intent, signal);
      const size = this.reconciledQuantity(intent, filled, current.account);
      if (size.isZero()) {
        if (!filled.isZero() || current.account.openProtectionIds.length) throw new Error("Filled exposure changed before protective order placement.");
        return this.journal.store(receipt, "FLAT", "0");
      }
      if (!size.eq(current.account.netEntry) || current.account.openProtectionIds.length) throw new Error("Unexpected exchange exposure before protection.");
      validateSize(intent, current.rules, size);
      this.protectionLevels(intent, current.rules);
      receipt = this.journal.store(receipt, "PROTECTION_PENDING", size.toFixed(), null, "protectionAttempted");
      await this.protect(intent, size.toFixed(), signal);
      const verified = await this.evidence(intent, signal);
      if (!this.reconciledQuantity(intent, filled, verified.account).eq(size)) throw new Error("Exposure changed while protection was staged.");
      await this.confirmProtection(intent, size, verified.account, signal);
      return this.journal.store(receipt, "PROTECTED", size.toFixed());
    } catch (error) {
      if (!receipt) throw error;
      this.disconnected = true;
      return this.journal.store(receipt, "RECOVERY_REQUIRED", receipt.quantity, "Order or protection outcome needs exchange reconciliation.");
    } finally { this.active = false; }
  }

  private protectionLevels(intent: BinanceExecutionIntent, rules: ExecutionRules) {
    const mark = amount(rules.reference);
    const sign = intent.side === "BUY" ? 1 : -1;
    if (mark.minus(intent.stop).mul(sign).lte(0) || amount(intent.target).minus(mark).mul(sign).lte(0)) {
      throw new Error("Current exchange reference is outside the intended protection band.");
    }
  }

  private reconciledQuantity(intent: BinanceExecutionIntent, filled: Decimal, account: AccountEvidence): Decimal {
    const actual = amount(account.quantity);
    const netEntry = amount(account.netEntry);
    if (!filled.eq(account.entryGross) || !actual.plus(amount(account.netExit)).eq(netEntry) || netEntry.gt(filled) ||
        intent.product === "usdm" && !netEntry.eq(filled)) throw new Error("Exchange fills, positions or commissions do not reconcile.");
    return actual;
  }

  private async protect(intent: BinanceExecutionIntent, quantity: string, signal: AbortSignal, onlyTarget = false) {
    const { id, symbol, stop, target } = intent;
    if (intent.product === "spot") {
      const receipt = await this.call(intent, "POST", spotOrders.bracket, { symbol, side: "SELL", quantity, aboveType: "LIMIT_MAKER",
        abovePrice: target, belowType: "STOP_LOSS", belowStopPrice: stop, listClientOrderId: key(id, "oco"),
        aboveClientOrderId: key(id, "tp"), belowClientOrderId: key(id, "sl") }, signal);
      if (receipt.symbol !== symbol || receipt.listClientOrderId !== key(id, "oco") || receipt.listOrderStatus !== "EXECUTING") {
        throw new Error("Binance did not acknowledge the protective OCO.");
      }
      return;
    }
    for (const [kind, type, triggerPrice] of [["sl", "STOP_MARKET", stop], ["tp", "TAKE_PROFIT_MARKET", target]] as const) {
      if (onlyTarget && kind === "sl") continue;
      const receipt = await this.call(intent, "POST", futuresOrders.conditional, { symbol, side: reverse(intent.side), positionSide: "BOTH",
        algoType: "CONDITIONAL", type, triggerPrice, workingType: "MARK_PRICE", quantity, reduceOnly: "true", clientAlgoId: key(id, kind) }, signal);
      this.verifyConditional(intent, receipt, key(id, kind), new Decimal(quantity), type, triggerPrice);
    }
  }

  private async confirmProtection(intent: BinanceExecutionIntent, size: Decimal, account: AccountEvidence, signal: AbortSignal) {
    const { id, symbol, product, stop, target } = intent;
    const stopId = key(id, "sl");
    const targetId = key(id, "tp");
    const known = new Set(account.openProtectionIds);
    if (known.size !== 2 || !known.has(stopId) || !known.has(targetId)) throw new Error("Both protective orders require exchange confirmation.");
    if (product === "spot") {
      const list = await this.call(intent, "GET", spotOrders.list, { origClientOrderId: key(id, "oco") }, signal);
      if (list.symbol !== symbol || list.listClientOrderId !== key(id, "oco") || list.contingencyType !== "OCO" ||
          list.listOrderStatus !== "EXECUTING" || !Array.isArray(list.orders) || list.orders.length !== 2 ||
          list.orders.some((order: unknown) => !known.has(String(record(order).clientOrderId))) ||
          new Set(list.orders.map((order: unknown) => record(order).clientOrderId)).size !== 2) {
        throw new Error("Binance did not confirm the required Spot OCO.");
      }
    }
    for (const [clientId, isStop, price] of [[stopId, true, stop], [targetId, false, target]] as const) {
      if (product === "spot") {
        const order = await this.call(intent, "GET", spotOrders.entry, { symbol, origClientOrderId: clientId }, signal);
        if (order.symbol !== symbol || order.clientOrderId !== clientId || order.side !== "SELL" || order.status !== "NEW" ||
            !amount(order.executedQty).isZero() || !amount(order.origQty).eq(size) ||
            order.type !== (isStop ? "STOP_LOSS" : "LIMIT_MAKER") || !amount(isStop ? order.stopPrice : order.price).eq(price)) {
          throw new Error("Spot protection size, status or trigger could not be reconciled.");
        }
      } else {
        const order = await this.call(intent, "GET", futuresOrders.conditional, { clientAlgoId: clientId }, signal);
        this.verifyConditional(intent, order, clientId, size, isStop ? "STOP_MARKET" : "TAKE_PROFIT_MARKET", price);
      }
    }
  }

  private verifyConditional(intent: BinanceExecutionIntent, order: Record<string, unknown>, id: string, size: Decimal, type: string, price: string) {
    if (order.symbol !== intent.symbol || order.clientAlgoId !== id || order.side !== reverse(intent.side) || order.algoStatus !== "NEW" ||
        order.positionSide !== "BOTH" || order.reduceOnly !== true || order.workingType !== "MARK_PRICE" ||
        order.orderType !== type || !amount(order.quantity).eq(size) || !amount(order.triggerPrice).eq(price)) {
      throw new Error("Futures reduce-only protection could not be reconciled.");
    }
  }

  /** Read-only recovery. A missing order or an ambiguous cancel never releases the journal slot. */
  async reconcile(id: string): Promise<Receipt> {
    if (this.active) throw new Error("An execution operation is already active.");
    const previous = this.journal.get(id);
    if (!previous) throw new Error("Unknown execution intent.");
    if (previous.status === "FLAT") return previous;
    this.active = true;
    this.controller = new AbortController();
    const signal = this.controller.signal;
    try {
      const filled = await this.entryQuantity(previous.intent, signal);
      const { account } = await this.evidence(previous.intent, signal);
      const size = this.reconciledQuantity(previous.intent, filled, account);
      if (size.isZero() && !account.openProtectionIds.length) {
        const result = this.journal.store(previous, "FLAT", "0");
        this.disconnected = false;
        return result;
      }
      await this.confirmProtection(previous.intent, size, account, signal);
      return this.journal.store(previous, "PROTECTED", size.toFixed());
    } catch {
      this.disconnected = true;
      return this.journal.store(previous, "RECOVERY_REQUIRED", previous.quantity, "Exposure or protective orders still need reconciliation.");
    } finally { this.active = false; }
  }

  /** Explicit repair in the offline contract. Preserve any valid existing stop. */
  async repair(id: string): Promise<Receipt> {
    const initial = this.journal.get(id);
    if (this.active || initial?.status !== "RECOVERY_REQUIRED" || initial.repairAttempted) {
      throw new Error("Protection repair requires an idle, unresolved intent without a prior repair.");
    }
    let receipt = initial;
    const { intent } = receipt;
    this.active = true;
    this.controller = new AbortController();
    const signal = this.controller.signal;
    try {
      const filled = await this.entryQuantity(intent, signal);
      const { account, rules } = await this.evidence(intent, signal);
      const size = this.reconciledQuantity(intent, filled, account);
      if (!account.canTrade || size.isZero() || amount(account.netExit).gt(0) || intent.product === "spot" && !rules.ocoAllowed) {
        throw new Error("Partial protective fills or absent exposure require operator reconciliation.");
      }
      validateSize(intent, rules, size);
      this.protectionLevels(intent, rules);
      const stopId = key(id, "sl");
      const onlyTarget = intent.product === "usdm" && account.openProtectionIds.length === 1 && account.openProtectionIds[0] === stopId;
      if (onlyTarget) {
        const stop = await this.call(intent, "GET", futuresOrders.conditional, { clientAlgoId: stopId }, signal);
        this.verifyConditional(intent, stop, stopId, size, "STOP_MARKET", intent.stop);
        // A previous target request can still be in flight. A transport error cannot prove absence.
        const priorTarget = await this.call(intent, "GET", futuresOrders.conditional, { clientAlgoId: key(id, "tp") }, signal);
        if (priorTarget.clientAlgoId !== key(id, "tp") || priorTarget.symbol !== intent.symbol || priorTarget.algoStatus !== "REJECTED" ||
            priorTarget.actualOrderId !== "") throw new Error("Target rejection is not known with certainty.");
      } else if (initial.protectionAttempted || account.openProtectionIds.length) {
        throw new Error("Protection outcome is unknown. Retain the existing orders and reconcile.");
      }
      receipt = this.journal.store(receipt, "PROTECTION_PENDING", size.toFixed(), null, "repairAttempted");
      await this.protect(intent, size.toFixed(), signal, onlyTarget);
      const confirmed = await this.evidence(intent, signal);
      if (!this.reconciledQuantity(intent, filled, confirmed.account).eq(size)) throw new Error("Exposure changed while repair was staged.");
      await this.confirmProtection(intent, size, confirmed.account, signal);
      return this.journal.store(receipt, "PROTECTED", size.toFixed());
    } catch {
      this.disconnected = true;
      return this.journal.store(receipt, "RECOVERY_REQUIRED", receipt.quantity, "Protection repair could not confirm the remaining order state.");
    } finally { this.active = false; }
  }
}
