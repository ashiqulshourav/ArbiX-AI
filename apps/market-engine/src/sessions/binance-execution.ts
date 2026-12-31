import { Decimal } from "decimal.js";
import type { EngineDatabase } from "../persistence/database.js";
import { requireSpotProductionOrders, spotProductionReference } from "./spot-production-lock.js";

type Product = "spot" | "usdm";
type Side = "BUY" | "SELL";
type HedgeSide = "LONG" | "SHORT";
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
  positionSide?: HedgeSide;
}

export interface OrderRequest {
  product: Product;
  method: "GET" | "POST";
  path: string;
  params: Params;
}

export interface ExecutionRules {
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

export interface AccountEvidence {
  observedAt: number;
  product: Product;
  symbol: string;
  authorizedRisk: boolean;
  feesVerified: boolean;
  canTrade: boolean;
  withdrawalsDisabled: boolean;
  oneWayIsolated: boolean;
  isolatedHedgeSide?: HedgeSide;
  /** Current net position owned by this intent, after base commissions. */
  quantity: string;
  /** Net base acquired by the entry, independently reconciled against exchange trades. */
  netEntry: string;
  entryGross: string;
  netExit: string;
  noOtherOrdersOrExposure: boolean;
  openProtectionIds: readonly string[];
  capital?: {
    observedAt: number; available: string; allocation: string; committed: string; pendingReserved: string; pendingOrders: number;
    entryFee: string; exitFee: string; adverseFunding: string; slippage: string; initialMargin: string;
    stressedLoss: string; remainingLoss: string; gross: string; correlated: string; maximumGross: string; maximumCorrelated: string;
    liquidationPrice?: string;
  };
}

interface ExecutionTransport {
  request(order: OrderRequest, credentialRef: string, signal: AbortSignal): Promise<unknown>;
  readEvidence(intent: BinanceExecutionIntent, credentialRef: string, signal: AbortSignal): Promise<{ rules: ExecutionRules; account: AccountEvidence }>;
  readStartup(product: Product, credentialRef: string, signal: AbortSignal): Promise<{
    product: Product; observedAt: number; historyThrough: number;
    balances: readonly { asset: string; available: string; locked: string }[];
    positions: readonly { symbol: string; side: "BOTH" | HedgeSide; quantity: string }[];
    openOrders: readonly Record<string, unknown>[];
  }>;
}

export interface BinanceFixtureTransport extends ExecutionTransport { readonly kind: "deterministic-fixture"; readonly products?: "spot" }
export interface BinanceSpotTestnetTransport extends ExecutionTransport { readonly kind: "spot-testnet" }
export interface BinanceSpotProductionTransport extends ExecutionTransport { readonly kind: "spot-production" }

type EntryLimits = { maxPositions: number; cooldownMs: number };
const defaultLimits: EntryLimits = { maxPositions: 10, cooldownMs: 5_000 };

type ExchangeIds = { entry?: string; list?: string; stop?: string; target?: string };
interface Receipt {
  intent: BinanceExecutionIntent;
  clientIds?: { entry: string; list?: string; stop: string; target: string };
  status: Status;
  quantity: string | null;
  issue: string | null;
  protectionAttempted?: boolean;
  repairAttempted?: boolean;
  protectedQuantity?: string;
  exchangeIds?: ExchangeIds;
  residue?: string;
  reservedQuote?: string;
}

/** Separate native journal. Paper execution uses its own product ledgers. */
export class BinanceExecutionJournal {
  constructor(private readonly storage: EngineDatabase) {
    storage.connection.exec(`CREATE TABLE IF NOT EXISTS binance_execution_intents (
      id TEXT PRIMARY KEY, active INTEGER NOT NULL CHECK(active IN (0,1)), receipt TEXT NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS binance_execution_open_symbol ON binance_execution_intents(json_extract(receipt, '$.intent.symbol')) WHERE active = 1;
    DROP INDEX IF EXISTS binance_execution_active;
    CREATE TABLE IF NOT EXISTS binance_execution_pacing (id INTEGER PRIMARY KEY CHECK(id = 1), last_at INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS binance_execution_controls (
      id INTEGER PRIMARY KEY, at INTEGER NOT NULL, action TEXT NOT NULL, intent_id TEXT
    ) STRICT;`);
  }

  get(id: string): Receipt | undefined {
    const row = this.storage.connection.prepare("SELECT receipt FROM binance_execution_intents WHERE id = ?").get(id) as { receipt: string } | undefined;
    return row ? JSON.parse(row.receipt) as Receipt : undefined;
  }

  open(): Receipt[] {
    const rows = this.storage.connection.prepare("SELECT receipt FROM binance_execution_intents WHERE active = 1 ORDER BY id LIMIT 11").pluck().all() as string[];
    if (rows.length > 10) throw new Error("Execution journal exceeds its supported position capacity.");
    return rows.map((row) => JSON.parse(row) as Receipt);
  }

  control(at: number, action: string, intentId?: string): void {
    this.storage.connection.transaction(() => {
      this.storage.connection.prepare("INSERT INTO binance_execution_controls(at,action,intent_id) VALUES (?,?,?)").run(at, action, intentId ?? null);
      this.storage.connection.exec("DELETE FROM binance_execution_controls WHERE id <= (SELECT id FROM binance_execution_controls ORDER BY id DESC LIMIT 1 OFFSET 256)");
    })();
  }

  reserve(intent: BinanceExecutionIntent, reservedQuote: string, at: number, limits: EntryLimits, reviewed: readonly Receipt[]): Receipt {
    if (!Number.isSafeInteger(at) || at <= 0 || amount(reservedQuote).lte(0) || limits.maxPositions > defaultLimits.maxPositions) {
      throw new Error("Invalid durable execution reservation.");
    }
    const receipt: Receipt = { intent, status: "ENTRY_PENDING", quantity: null, issue: null, reservedQuote,
      clientIds: { entry: key(intent.id, "i"), stop: key(intent.id, "sl"), target: key(intent.id, "tp"),
        ...(intent.product === "spot" && { list: key(intent.id, "oco") }) } };
    const db = this.storage.connection;
    return db.transaction(() => {
      const open = this.open();
      if (JSON.stringify(open) !== JSON.stringify(reviewed) || open.some(({ status }) => status !== "PROTECTED")) {
        throw new Error("Open execution or protection changed after reconciliation.");
      }
      if (open.length >= limits.maxPositions || open.some((row) => row.intent.symbol === intent.symbol)) {
        throw new Error("Position capacity reached or the instrument already has open exposure.");
      }
      const last = db.prepare("SELECT last_at FROM binance_execution_pacing WHERE id=1").pluck().get() as number | undefined;
      if (last !== undefined && at - last < limits.cooldownMs) throw new Error("Shared exchange entry cooldown is active.");
      db.prepare("INSERT INTO binance_execution_intents VALUES (?,1,?)").run(intent.id, JSON.stringify(receipt));
      db.prepare("INSERT INTO binance_execution_pacing VALUES (1,?) ON CONFLICT(id) DO UPDATE SET last_at=excluded.last_at").run(at);
      return receipt;
    }).immediate();
  }

  store(previous: Receipt, status: Status, quantity: string | null, issue: string | null = null,
    attempt?: "protectionAttempted" | "repairAttempted", identity?: ExchangeIds, residue?: string): Receipt {
    const protectedQuantity = attempt && quantity !== null ? amount(quantity).minus(residue ?? previous.residue ?? "0").toFixed() : undefined;
    const next = { ...previous, status, quantity, issue, ...(status === "FLAT" && { reservedQuote: "0" }), ...(attempt && { [attempt]: true }),
      ...(protectedQuantity !== undefined && { protectedQuantity }),
      ...(identity && { exchangeIds: { ...previous.exchangeIds, ...identity } }), ...(residue !== undefined && { residue }) };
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

function exchangeId(value: unknown): string {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === "string" && /^(?:0|[1-9]\d{0,19})$/.test(value)) return value;
  throw new Error("Missing or invalid Binance order identity.");
}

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
      intent.product === "spot" && intent.side !== "BUY" || intent.positionSide !== undefined &&
      (intent.product !== "usdm" || intent.positionSide !== (intent.side === "BUY" ? "LONG" : "SHORT"))) {
    throw new Error("Unsupported Binance entry intent.");
  }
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
  private tradingEnabled = false;
  private reconciled = false;
  private startup?: AbortController;
  private startupFailure?: string;

  constructor(private readonly journal: BinanceExecutionJournal, private readonly transport: BinanceFixtureTransport | BinanceSpotTestnetTransport | BinanceSpotProductionTransport,
    private readonly credentialRef: string, private readonly now = Date.now, private readonly limits = defaultLimits) {
    if (!(transport.kind === "deterministic-fixture" && /^vault:[A-Za-z0-9/_-]{1,100}$/.test(credentialRef) ||
        transport.kind === "spot-testnet" && credentialRef === "vault:binance-testnet/spot" ||
        transport.kind === "spot-production" && credentialRef === spotProductionReference)) {
      throw new Error("Binance execution requires a scoped credential reference.");
    }
    if (!Number.isSafeInteger(limits.maxPositions) || limits.maxPositions < 1 || limits.maxPositions > 10 ||
        !Number.isSafeInteger(limits.cooldownMs) || limits.cooldownMs < 1_000 || limits.cooldownMs > 300_000) {
      throw new Error("Invalid native position limit or entry cooldown.");
    }
  }

  connectionLost(): void {
    this.tradingEnabled = this.reconciled = false;
    this.disconnected = true;
    this.startup?.abort();
    this.controller.abort();
  }

  get startupIssue() { return this.startupFailure; }

  async reconcileStartup(): Promise<"FLAT" | "PROTECTED" | "RECOVERY_REQUIRED"> {
    if (this.active || this.startup) throw new Error("Wait for the existing exchange operation.");
    this.tradingEnabled = this.reconciled = false;
    this.startupFailure = undefined;
    const startup = this.startup = new AbortController();
    const signal = AbortSignal.any([startup.signal, AbortSignal.timeout(15_000)]);
    try {
      for (const previous of this.journal.open()) {
        signal.throwIfAborted();
        await this.reconcileOwned(previous.intent.id, signal);
      }
      const open = this.journal.open();
      await this.verifyPortfolio(open, signal);
      this.journal.control(this.now(), "startup reconciled");
      this.reconciled = true;
      this.disconnected = false;
      return open.length ? "PROTECTED" : "FLAT";
    } catch (error) {
      this.disconnected = true;
      this.startupFailure = error instanceof Error ? error.message : "Exchange startup evidence is unavailable.";
      this.journal.control(this.now(), "startup reconciliation blocked");
      return "RECOVERY_REQUIRED";
    } finally { this.startup = undefined; }
  }

  private async verifyPortfolio(open: readonly Receipt[], signal: AbortSignal) {
    if (open.some(({ status }) => status !== "PROTECTED")) throw new Error("Unresolved execution or protection.");
    const cash: Partial<Record<Product, { at: number; quote: Decimal }>> = {};
    const products: readonly Product[] = this.spotOnly ? ["spot"] : ["spot", "usdm"];
    if (open.some(({ intent }) => !products.includes(intent.product))) throw new Error("Journal contains an out-of-scope product.");
    for (const product of products) {
      const state = await this.transport.readStartup(product, this.credentialRef, signal);
      signal.throwIfAborted();
      const now = this.now();
      const balances = new Map(state.balances.map((balance) => [balance.asset, balance]));
      const quote = balances.get("USDT");
      if (state.product !== product || !Number.isSafeInteger(state.observedAt) || state.observedAt > now || now - state.observedAt > maxAge ||
          !Number.isSafeInteger(state.historyThrough) || state.historyThrough > state.observedAt || state.observedAt - state.historyThrough > maxAge ||
          balances.size !== state.balances.length || balances.size > 2_000 || !quote) throw new Error("Incomplete exchange account snapshot.");
      const owned = open.filter(({ intent }) => intent.product === product);
      const orders = new Map(state.openOrders.map((order) => [order[product === "spot" ? "clientOrderId" : "clientAlgoId"], order]));
      if (state.openOrders.length !== owned.length * 2 || orders.size !== state.openOrders.length) {
        throw new Error("Unmatched or duplicate exchange orders.");
      }
      for (const row of owned) {
        const { intent, exchangeIds } = row;
        const size = amount(row.quantity).minus(row.residue ?? "0");
        if (!exchangeIds?.stop || !exchangeIds.target || size.lte(0)) throw new Error("Missing accepted protection identities or quantity.");
        for (const [leg, id, price] of [["sl", exchangeIds.stop, intent.stop], ["tp", exchangeIds.target, intent.target]] as const) {
          const clientId = key(intent.id, leg);
          const order = record(orders.get(clientId));
          if (product === "spot") {
            this.verifySpotLeg(intent, order, clientId, size, leg === "sl", price);
            if (exchangeId(order.orderId) !== id || exchangeId(order.orderListId) !== exchangeIds.list) throw new Error("Spot protection identity changed.");
          } else {
            this.verifyConditional(intent, order, clientId, size, leg === "sl" ? "STOP_MARKET" : "TAKE_PROFIT_MARKET", price);
            if (exchangeId(order.algoId) !== id) throw new Error("Futures protection identity changed.");
          }
        }
      }
      if (product === "spot") {
        const expectedBalances = new Map(owned.map((row) => [row.intent.symbol.slice(0, -4), row]));
        for (const { asset, available, locked } of state.balances) {
          const held = expectedBalances.get(asset);
          if (asset === "USDT" ? !amount(locked).isZero() : held ?
            !amount(locked).eq(amount(held.quantity!).minus(held.residue ?? "0")) || !amount(available).eq(held.residue ?? "0") :
            !amount(available).plus(amount(locked)).isZero()) throw new Error("Unmatched or unlocked Spot exposure.");
          expectedBalances.delete(asset);
        }
        if (state.positions.length || expectedBalances.size) throw new Error("Missing Binance Spot inventory.");
      } else if (state.positions.length !== owned.length || (!owned.length && !amount(quote.locked).isZero()) ||
          !owned.every((row) => state.positions.some(({ symbol, side, quantity }) => symbol === row.intent.symbol &&
            side === (row.intent.positionSide ?? "BOTH") && amount(quantity).eq(row.quantity!)))) {
        throw new Error("Unmatched USD-M Futures positions or margin.");
      }
      cash[product] = { at: state.observedAt, quote: amount(quote.available) };
    }
    if (Object.values(cash).some(({ at }) => this.now() - at > maxAge)) throw new Error("Account-wide evidence expired during reconciliation.");
    return cash;
  }

  enableTrading(): void {
    if (this.transport.kind === "spot-production") requireSpotProductionOrders();
    if (!this.reconciled || this.active || this.startup || this.disconnected) throw new Error("Trading requires completed startup reconciliation.");
    this.journal.control(this.now(), "trading enabled");
    this.tradingEnabled = true;
  }

  private get spotOnly() { return this.transport.kind !== "deterministic-fixture" || this.transport.products === "spot"; }

  disableTrading(): void {
    this.tradingEnabled = false;
    this.journal.control(this.now(), "trading disabled");
  }

  shutdown(): void {
    this.disableTrading();
    const open = this.journal.open();
    if (this.active || this.startup || open.length && (!this.reconciled || this.disconnected || open.some(({ status }) => status !== "PROTECTED"))) {
      throw new Error("Resolve the current operation before confirming graceful shutdown.");
    }
    this.reconciled = false;
    this.journal.control(this.now(), "graceful shutdown");
  }

  requestOperatorResolution(action: "reconcile and drain" | "emergency protection", confirm: true): void {
    if (confirm !== true || action !== "reconcile and drain" && action !== "emergency protection") throw new Error("Explicit confirmation is required.");
    this.disableTrading();
    this.reconciled = false;
    this.startup?.abort();
    const open = this.journal.open();
    if (!open.length) this.journal.control(this.now(), action);
    for (const { intent } of open) this.journal.control(this.now(), action, intent.id);
  }

  private async call(intent: BinanceExecutionIntent, method: "GET" | "POST", path: string, params: Params, signal: AbortSignal) {
    if (method === "POST" && this.transport.kind === "spot-production") requireSpotProductionOrders();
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
        !account.withdrawalsDisabled || intent.product === "usdm" && (intent.positionSide ?
          account.oneWayIsolated || account.isolatedHedgeSide !== intent.positionSide : !account.oneWayIsolated || account.isolatedHedgeSide !== undefined)) {
      throw new Error("Fresh, exclusively scoped exchange account and rule evidence is required.");
    }
    return { account, rules };
  }

  private async entryQuantity(intent: BinanceExecutionIntent, signal: AbortSignal) {
    const path = intent.product === "spot" ? spotOrders.entry : futuresOrders.entry;
    const id = key(intent.id, "i");
    const order = await this.call(intent, "GET", path, { symbol: intent.symbol, origClientOrderId: id }, signal);
    const filled = amount(order.executedQty);
    if (order.symbol !== intent.symbol || order.clientOrderId !== id || order.side !== intent.side ||
        !terminalEntry.has(String(order.status)) || !amount(order.origQty).eq(intent.quantity) || filled.gt(intent.quantity) ||
        (order.status === "FILLED" && !filled.eq(intent.quantity)) || (order.status === "REJECTED" && !filled.isZero()) ||
        intent.product === "usdm" && order.positionSide !== (intent.positionSide ?? "BOTH")) {
      throw new Error("The IOC is pending or cannot be reconciled by its client ID.");
    }
    return { filled, id: exchangeId(order.orderId) };
  }

  async submit(intent: BinanceExecutionIntent): Promise<Receipt> {
    if (this.disconnected || this.active || this.startup || !this.tradingEnabled) throw new Error("Execution is locked pending reconciliation and operator enablement.");
    validateIntent(intent);
    if (this.spotOnly && intent.product !== "spot") throw new Error("A Spot-only transport requires a Spot intent.");
    if (this.journal.get(intent.id)) throw new Error("The execution intent has already been recorded.");
    const open = this.journal.open();
    if (open.length >= this.limits.maxPositions || open.some((row) => row.status !== "PROTECTED" || row.intent.symbol === intent.symbol)) {
      throw new Error("Position capacity reached or an existing exchange intent must be resolved first.");
    }
    this.active = true;
    this.controller = new AbortController();
    const signal = this.controller.signal;
    let receipt: Receipt | undefined;
    try {
      let cash: Awaited<ReturnType<BinanceExecutionAdapter["verifyPortfolio"]>>;
      try { cash = await this.verifyPortfolio(open, AbortSignal.any([signal, AbortSignal.timeout(8_000)])); }
      catch (error) {
        this.tradingEnabled = this.reconciled = false;
        this.journal.control(this.now(), "entry reconciliation blocked");
        throw error;
      }
      const { account, rules } = await this.evidence(intent, signal);
      if (!account.authorizedRisk || !account.feesVerified || !account.canTrade || !amount(account.quantity).isZero() ||
          account.openProtectionIds.length || intent.product === "spot" && !rules.ocoAllowed) {
        throw new Error("Exchange entry preflight blocked by account, fees, exposure or protection rules.");
      }
      validateSize(intent, rules, amount(intent.quantity));
      this.protectionLevels(intent, rules);
      const capital = this.capitalForEntry(intent, account, cash[intent.product]!, open);
      if (!this.tradingEnabled) throw new Error("Trading was disabled before submission.");
      receipt = this.journal.reserve(intent, capital, this.now(), this.limits, open);
      const futures = intent.product === "usdm";
      await this.call(intent, "POST", futures ? futuresOrders.entry : spotOrders.entry, {
        symbol: intent.symbol, side: intent.side, type: "LIMIT", timeInForce: "IOC", price: intent.limit, quantity: intent.quantity,
        newClientOrderId: key(intent.id, "i"), ...(futures && { positionSide: intent.positionSide ?? "BOTH", newOrderRespType: "RESULT" }),
      }, signal);
      const { filled, id } = await this.entryQuantity(intent, signal);
      receipt = this.journal.store(receipt, receipt.status, receipt.quantity, null, undefined, { entry: id });
      const current = await this.evidence(intent, signal);
      const size = this.reconciledQuantity(intent, filled, current.account);
      if (size.isZero()) {
        if (!filled.isZero() || current.account.openProtectionIds.length) throw new Error("Filled exposure changed before protective order placement.");
        return this.journal.store(receipt, "FLAT", "0");
      }
      if (!size.eq(current.account.netEntry) || current.account.openProtectionIds.length) throw new Error("Unexpected exchange exposure before protection.");
      const protectable = this.protectable(intent, size, current.rules);
      validateSize(intent, current.rules, protectable);
      this.protectionLevels(intent, current.rules);
      receipt = this.journal.store(receipt, "PROTECTION_PENDING", size.toFixed(), null, "protectionAttempted", undefined, size.minus(protectable).toFixed());
      await this.protect(intent, protectable.toFixed(), signal, (ids) => {
        receipt = this.journal.store(receipt!, "PROTECTION_PENDING", size.toFixed(), null, undefined, ids);
      });
      const verified = await this.evidence(intent, signal);
      if (!this.reconciledQuantity(intent, filled, verified.account).eq(size)) throw new Error("Exposure changed while protection was staged.");
      const ids = await this.confirmProtection(intent, protectable, verified.account, signal, receipt.exchangeIds);
      return this.journal.store(receipt, "PROTECTED", size.toFixed(), null, undefined, ids);
    } catch (error) {
      if (!receipt) throw error;
      this.tradingEnabled = this.reconciled = false;
      this.disconnected = true;
      return this.journal.store(receipt, "RECOVERY_REQUIRED", receipt.quantity, "Order or protection outcome needs exchange reconciliation.");
    } finally { this.active = false; }
  }

  private capitalForEntry(intent: BinanceExecutionIntent, account: AccountEvidence, cash: { at: number; quote: Decimal }, open: readonly Receipt[]): string {
    const capital = account.capital;
    const at = this.now();
    if (!capital || !Number.isSafeInteger(capital.observedAt) || capital.observedAt > at || at - capital.observedAt > maxAge ||
        at - cash.at > maxAge || capital.pendingOrders !== 0) throw new Error("Fresh capital and reconciled pending orders are required.");
    const notional = amount(intent.quantity).mul(intent.limit);
    const costs = amount(capital.entryFee).plus(amount(capital.exitFee)).plus(amount(capital.adverseFunding)).plus(amount(capital.slippage));
    const margin = amount(capital.initialMargin);
    const stressed = amount(capital.stressedLoss);
    const stopLoss = amount(intent.limit).minus(intent.stop).abs().mul(intent.quantity);
    const reserved = amount(capital.pendingReserved);
    const required = (intent.product === "spot" ? notional : margin).plus(costs);
    const journalCommitted = open.filter((row) => row.intent.product === intent.product)
      .reduce((used, row) => used.plus(amount(row.reservedQuote)), new Decimal(0));
    const journalExposure = open.reduce((used, row) => used.plus(amount(row.quantity).mul(row.intent.limit)), new Decimal(0));
    if (required.plus(reserved).gt(Decimal.min(cash.quote, amount(capital.available))) ||
        required.plus(reserved).plus(Decimal.max(journalCommitted, amount(capital.committed))).gt(amount(capital.allocation)) ||
        Decimal.max(journalExposure, amount(capital.gross)).plus(notional).gt(amount(capital.maximumGross)) ||
        Decimal.max(journalExposure, amount(capital.correlated)).plus(notional).gt(amount(capital.maximumCorrelated)) ||
        stressed.lt(stopLoss.plus(costs)) || stressed.gt(amount(capital.remainingLoss)) ||
        intent.product === "usdm" && (margin.lte(0) || !capital.liquidationPrice ||
          amount(intent.stop).minus(amount(capital.liquidationPrice)).mul(intent.side === "BUY" ? 1 : -1).lte(0))) {
      throw new Error("Fee-inclusive capital, exposure, margin or stressed loss validation failed.");
    }
    return required.toFixed();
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

  private protectable(intent: BinanceExecutionIntent, actual: Decimal, rules: ExecutionRules): Decimal {
    const step = amount(rules.step);
    if (step.lte(0)) throw new Error("Invalid protective lot.");
    return intent.product === "spot" ? actual.div(step).floor().mul(step) : actual;
  }

  private async protect(intent: BinanceExecutionIntent, quantity: string, signal: AbortSignal,
    acknowledge: (ids: ExchangeIds) => void, onlyTarget = false) {
    const { id, symbol, stop, target } = intent;
    if (intent.product === "spot") {
      const receipt = await this.call(intent, "POST", spotOrders.bracket, { symbol, side: "SELL", quantity, aboveType: "LIMIT_MAKER",
        abovePrice: target, belowType: "STOP_LOSS", belowStopPrice: stop, listClientOrderId: key(id, "oco"),
        aboveClientOrderId: key(id, "tp"), belowClientOrderId: key(id, "sl") }, signal);
      if (receipt.symbol !== symbol || receipt.listClientOrderId !== key(id, "oco") || receipt.listOrderStatus !== "EXECUTING") {
        throw new Error("Binance did not acknowledge the protective OCO.");
      }
      acknowledge({ list: exchangeId(receipt.orderListId) });
      return;
    }
    for (const [kind, type, triggerPrice] of [["sl", "STOP_MARKET", stop], ["tp", "TAKE_PROFIT_MARKET", target]] as const) {
      if (onlyTarget && kind === "sl") continue;
      const receipt = await this.call(intent, "POST", futuresOrders.conditional, { symbol, side: reverse(intent.side), positionSide: intent.positionSide ?? "BOTH",
        algoType: "CONDITIONAL", type, triggerPrice, workingType: "MARK_PRICE",
        ...(intent.positionSide ? { closePosition: "true" } : { quantity, reduceOnly: "true" }), clientAlgoId: key(id, kind) }, signal);
      this.verifyConditional(intent, receipt, key(id, kind), new Decimal(quantity), type, triggerPrice);
      acknowledge({ [kind === "sl" ? "stop" : "target"]: exchangeId(receipt.algoId) });
    }
  }

  private async confirmProtection(intent: BinanceExecutionIntent, size: Decimal, account: AccountEvidence, signal: AbortSignal,
    expected: ExchangeIds = {}): Promise<ExchangeIds> {
    const { id, symbol, product, stop, target } = intent;
    const stopId = key(id, "sl");
    const targetId = key(id, "tp");
    const known = new Set(account.openProtectionIds);
    if (account.openProtectionIds.length !== 2 || known.size !== 2 || !known.has(stopId) || !known.has(targetId)) {
      throw new Error("Both protective orders require exchange confirmation.");
    }
    const ids: ExchangeIds = {};
    const listed: Record<string, string> = {};
    if (product === "spot") {
      const list = await this.call(intent, "GET", spotOrders.list, { origClientOrderId: key(id, "oco") }, signal);
      if (list.symbol !== symbol || list.listClientOrderId !== key(id, "oco") || list.contingencyType !== "OCO" ||
          list.listOrderStatus !== "EXECUTING" || !Array.isArray(list.orders) || list.orders.length !== 2 ||
          list.orders.some((order: unknown) => !known.has(String(record(order).clientOrderId))) ||
          new Set(list.orders.map((order: unknown) => record(order).clientOrderId)).size !== 2) {
        throw new Error("Binance did not confirm the required Spot OCO.");
      }
      ids.list = exchangeId(list.orderListId);
      for (const leg of list.orders) {
        const order = record(leg);
        listed[String(order.clientOrderId)] = exchangeId(order.orderId);
      }
    }
    for (const [clientId, isStop, price] of [[stopId, true, stop], [targetId, false, target]] as const) {
      if (product === "spot") {
        const order = await this.call(intent, "GET", spotOrders.entry, { symbol, origClientOrderId: clientId }, signal);
        this.verifySpotLeg(intent, order, clientId, size, isStop, price);
        const id = exchangeId(order.orderId);
        if (id !== listed[clientId] || exchangeId(order.orderListId) !== ids.list) throw new Error("Spot order identity conflicts with the OCO.");
        ids[isStop ? "stop" : "target"] = id;
      } else {
        const order = await this.call(intent, "GET", futuresOrders.conditional, { clientAlgoId: clientId }, signal);
        this.verifyConditional(intent, order, clientId, size, isStop ? "STOP_MARKET" : "TAKE_PROFIT_MARKET", price);
        ids[isStop ? "stop" : "target"] = exchangeId(order.algoId);
      }
    }
    if (ids.stop === ids.target || (["list", "stop", "target"] as const).some((key) => expected[key] && ids[key] !== expected[key])) {
      throw new Error("Exchange reported inconsistent native protection identities.");
    }
    return ids;
  }

  private verifySpotLeg(intent: BinanceExecutionIntent, order: Record<string, unknown>, id: string, size: Decimal, isStop: boolean, price: string) {
    if (order.symbol !== intent.symbol || order.clientOrderId !== id || order.side !== "SELL" || order.status !== "NEW" ||
        !amount(order.executedQty).isZero() || !amount(order.origQty).eq(size) ||
        order.type !== (isStop ? "STOP_LOSS" : "LIMIT_MAKER") || !amount(isStop ? order.stopPrice : order.price).eq(price)) {
      throw new Error("Spot protection size, status or trigger could not be reconciled.");
    }
  }

  private verifyConditional(intent: BinanceExecutionIntent, order: Record<string, unknown>, id: string, size: Decimal, type: string, price: string) {
    if (order.symbol !== intent.symbol || order.clientAlgoId !== id || order.side !== reverse(intent.side) || order.algoStatus !== "NEW" ||
        order.positionSide !== (intent.positionSide ?? "BOTH") || order.workingType !== "MARK_PRICE" ||
        order.orderType !== type || !amount(order.triggerPrice).eq(price) || (intent.positionSide ?
          order.closePosition !== true || order.reduceOnly === true || !amount(order.quantity ?? "0").isZero() :
          order.closePosition === true || order.reduceOnly !== true || !amount(order.quantity).eq(size))) {
      throw new Error("Futures reduce-only protection could not be reconciled.");
    }
  }

  /** Read-only recovery. A missing order or an ambiguous cancel never releases the journal slot. */
  async reconcile(id: string): Promise<Receipt> {
    if (this.startup) throw new Error("Startup reconciliation is active.");
    return this.reconcileOwned(id);
  }

  /** Verify the existing orders before considering a replacement. The current transport has no verified handoff. */
  async reviewProtectionReplacement(id: string, stop: string): Promise<{ allowed: false; issue: string; receipt: Receipt }> {
    amount(stop);
    const receipt = await this.reconcile(id);
    const issue = receipt.status === "PROTECTED" ?
      "No verified Binance-native protection handoff is available. Preserve the accepted orders." :
      "Replacement requires reconciled exposure and accepted protection.";
    this.journal.control(this.now(), "protection-replacement-blocked", id);
    return { allowed: false, issue, receipt };
  }

  private async reconcileOwned(id: string, startupSignal?: AbortSignal): Promise<Receipt> {
    if (this.active) throw new Error("An execution operation is already active.");
    const previous = this.journal.get(id);
    if (!previous) throw new Error("Unknown execution intent.");
    if (previous.status === "FLAT") return previous;
    this.active = true;
    this.controller = new AbortController();
    const signal = startupSignal ? AbortSignal.any([startupSignal, this.controller.signal]) : this.controller.signal;
    try {
      const { filled, id: entry } = await this.entryQuantity(previous.intent, signal);
      if (previous.exchangeIds?.entry && previous.exchangeIds.entry !== entry) throw new Error("Entry identity changed.");
      const { account, rules } = await this.evidence(previous.intent, signal);
      const size = this.reconciledQuantity(previous.intent, filled, account);
      if (!account.openProtectionIds.length && (size.isZero() || previous.intent.product === "spot" &&
          size.eq(previous.residue ?? "0") && amount(account.netExit).gt(0) && this.protectable(previous.intent, size, rules).isZero())) {
        return this.journal.store(previous, "FLAT", "0", null, undefined, { entry }, size.toFixed());
      }
      const protectable = this.protectable(previous.intent, size, rules);
      if (protectable.isZero()) throw new Error("Remaining exposure does not have a confirmed legal protective quantity.");
      const ids = await this.confirmProtection(previous.intent, protectable, account, signal, previous.exchangeIds);
      return this.journal.store(previous, "PROTECTED", size.toFixed(), null, undefined, { ...ids, entry }, size.minus(protectable).toFixed());
    } catch {
      this.tradingEnabled = this.reconciled = false;
      this.disconnected = true;
      return this.journal.store(previous, "RECOVERY_REQUIRED", previous.quantity, "Exposure or protective orders still need reconciliation.");
    } finally { this.active = false; }
  }

  /** Explicit repair in the offline contract. Preserve any valid existing stop. */
  async repair(id: string): Promise<Receipt> {
    const initial = this.journal.get(id);
    if (this.active || this.startup || initial?.status !== "RECOVERY_REQUIRED" || initial.repairAttempted) {
      throw new Error("Protection repair requires an idle, unresolved intent without a prior repair.");
    }
    let receipt = initial;
    const { intent } = receipt;
    this.active = true;
    this.controller = new AbortController();
    const signal = this.controller.signal;
    try {
      const { filled, id: entry } = await this.entryQuantity(intent, signal);
      if (receipt.exchangeIds?.entry && receipt.exchangeIds.entry !== entry) throw new Error("Entry identity changed.");
      const { account, rules } = await this.evidence(intent, signal);
      const size = this.reconciledQuantity(intent, filled, account);
      if (!account.canTrade || size.isZero() || amount(account.netExit).gt(0) || intent.product === "spot" && !rules.ocoAllowed) {
        throw new Error("Partial protective fills or absent exposure require operator reconciliation.");
      }
      const protectable = this.protectable(intent, size, rules);
      validateSize(intent, rules, protectable);
      this.protectionLevels(intent, rules);
      const stopId = key(id, "sl");
      const onlyTarget = intent.product === "usdm" && account.openProtectionIds.length === 1 && account.openProtectionIds[0] === stopId;
      if (onlyTarget) {
        const stop = await this.call(intent, "GET", futuresOrders.conditional, { clientAlgoId: stopId }, signal);
        this.verifyConditional(intent, stop, stopId, protectable, "STOP_MARKET", intent.stop);
        if (receipt.exchangeIds?.stop !== exchangeId(stop.algoId)) throw new Error("Accepted stop identity changed.");
        // A previous target request can still be in flight. A transport error cannot prove absence.
        const priorTarget = await this.call(intent, "GET", futuresOrders.conditional, { clientAlgoId: key(id, "tp") }, signal);
        if (priorTarget.clientAlgoId !== key(id, "tp") || priorTarget.symbol !== intent.symbol || priorTarget.algoStatus !== "REJECTED" ||
            priorTarget.actualOrderId !== "") throw new Error("Target rejection is not known with certainty.");
      } else if (initial.protectionAttempted || account.openProtectionIds.length) {
        throw new Error("Protection outcome is unknown. Retain the existing orders and reconcile.");
      }
      receipt = this.journal.store(receipt, "PROTECTION_PENDING", size.toFixed(), null, "repairAttempted", { entry }, size.minus(protectable).toFixed());
      await this.protect(intent, protectable.toFixed(), signal, (ids) => {
        receipt = this.journal.store(receipt, "PROTECTION_PENDING", size.toFixed(), null, undefined, ids);
      }, onlyTarget);
      const confirmed = await this.evidence(intent, signal);
      if (!this.reconciledQuantity(intent, filled, confirmed.account).eq(size)) throw new Error("Exposure changed while repair was staged.");
      const ids = await this.confirmProtection(intent, protectable, confirmed.account, signal, receipt.exchangeIds);
      return this.journal.store(receipt, "PROTECTED", size.toFixed(), null, undefined, ids);
    } catch {
      this.disconnected = true;
      return this.journal.store(receipt, "RECOVERY_REQUIRED", receipt.quantity, "Protection repair could not confirm the remaining order state.");
    } finally { this.active = false; }
  }
}
