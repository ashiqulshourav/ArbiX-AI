import { createHmac, type KeyObject } from "node:crypto";
import { Decimal } from "decimal.js";

type Product = "spot" | "usdm";
type Method = "GET" | "POST" | "DELETE";
type Parameters = Readonly<Record<string, string>>;
const walletDecimal = Decimal.clone({ precision: 50 });

export interface BinanceCredentialProvider {
  resolve(reference: string, product: Product, signal: AbortSignal): Promise<{ apiKey: string; signingKey: KeyObject }>;
}

const endpoints = {
  spot: {
    origin: "https://api.binance.com", GET: ["/api/v3/account", "/api/v3/order", "/api/v3/orderList", "/api/v3/openOrders",
      "/api/v3/myTrades", "/api/v3/account/commission", "/sapi/v1/account/apiRestrictions"],
    POST: ["/api/v3/order", "/api/v3/orderList/oco"], DELETE: ["/api/v3/orderList"],
  },
  usdm: {
    origin: "https://fapi.binance.com", GET: ["/fapi/v3/account", "/fapi/v3/positionRisk", "/fapi/v1/positionSide/dual",
      "/fapi/v1/order", "/fapi/v1/algoOrder", "/fapi/v1/openOrders", "/fapi/v1/openAlgoOrders",
      "/fapi/v1/userTrades", "/fapi/v1/commissionRate"],
    POST: ["/fapi/v1/order", "/fapi/v1/algoOrder"], DELETE: ["/fapi/v1/algoOrder"],
  },
} as const;

const accountPaths = {
  spot: ["/sapi/v1/account/apiRestrictions", "/api/v3/account", "/api/v3/account/commission"],
  usdm: ["/fapi/v3/account", "/fapi/v1/multiAssetsMargin", "/fapi/v1/commissionRate", "/fapi/v1/leverageBracket"],
} as const;
type AccountPath = typeof accountPaths[Product][number];
const usdtSymbol = /^[A-Z0-9]{1,24}USDT$/;

/** Execution-fixture transport uses an explicitly injected dispatcher. */
export function binancePrivateRest(provider: BinanceCredentialProvider, dispatch: typeof fetch, now = Date.now) {
  return privateRest(provider, dispatch, now, false);
}

export function binanceReadOnlyRest(provider: BinanceCredentialProvider, dispatch: typeof fetch, now = Date.now) {
  const request = privateRest(provider, dispatch, now, true);
  return (product: Product, path: AccountPath, signal: AbortSignal, symbol?: string) => {
    const symbolRequired = path === "/api/v3/account/commission" || path === "/fapi/v1/commissionRate" || path === "/fapi/v1/leverageBracket";
    if (symbolRequired ? !symbol || !usdtSymbol.test(symbol) : symbol !== undefined) throw new Error("Invalid Binance account symbol scope.");
    return request(product, "GET", path, symbol ? { symbol } : {}, "vault:binance-account-read-only", signal);
  };
}

function privateRest(provider: BinanceCredentialProvider, dispatch: typeof fetch, now: () => number, accountOnly: boolean) {
  return async (product: Product, method: Method, path: string, params: Parameters, reference: string,
    signal: AbortSignal): Promise<unknown> => {
    const bound = endpoints[product];
    const allowed = accountOnly ? method === "GET" && (accountPaths[product] as readonly string[] | undefined)?.includes(path)
      : (bound?.[method] as readonly string[] | undefined)?.includes(path);
    if (!bound || !allowed ||
        !/^vault:[a-zA-Z0-9/_-]{1,100}$/.test(reference) ||
        Object.keys(params).some((field) => !/^[A-Za-z][A-Za-z0-9]*$/.test(field) || /^(signature|timestamp|recvWindow|apiKey)$/i.test(field))) {
      throw new Error("Binance private request is outside the allowed scope.");
    }
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(4500)]);
    deadline.throwIfAborted();
    let response: Response;
    try {
      const { apiKey, signingKey } = await provider.resolve(reference, product, deadline);
      deadline.throwIfAborted();
      if (!/^[\w-]{16,128}$/.test(apiKey) || signingKey.type !== "secret" || (signingKey.symmetricKeySize ?? 0) < 16) {
        throw new Error("Invalid credential.");
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp <= 0) throw new Error("Clock unavailable.");
      const payload = new URLSearchParams({ ...params, recvWindow: "3000", timestamp: String(timestamp) }).toString();
      const signature = createHmac("sha256", signingKey).update(payload).digest("hex");
      const signed = `${payload}&signature=${signature}`;
      const url = new URL(path, bound.origin);
      if (method !== "POST") url.search = signed;
      response = await dispatch(url, { method, redirect: "error", signal: deadline,
        headers: { "X-MBX-APIKEY": apiKey, ...(method === "POST" && { "Content-Type": "application/x-www-form-urlencoded" }) },
        ...(method === "POST" && { body: signed }) });
    } catch {
      throw new Error(accountOnly ? "Binance account request unavailable." : "Binance private request unavailable. Reconcile unknown order outcomes before retrying.");
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw new Error(accountOnly ? `Binance account request HTTP ${response.status}.` :
        `Binance private request HTTP ${response.status}. Confirm the outcome using order reconciliation.`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0;
    let body = "";
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 512 * 1024) throw new Error("Response budget exceeded.");
        body += decoder.decode(chunk.value, { stream: true });
      }
      deadline.throwIfAborted();
      return JSON.parse(body + decoder.decode()) as unknown;
    } catch {
      throw new Error(accountOnly ? "Binance account response is unavailable or invalid." :
        "Binance private response is unavailable or invalid. Reconcile the order outcome.");
    } finally { await reader.cancel().catch(() => {}); }
  };
}

export function walletRows(value: unknown, product: Product) {
  const account = record(value);
  const balances = rows(product === "spot" ? account.balances : account.assets);
  const seen = new Set<string>();
  return balances.map((item) => {
    const asset = label(item.asset);
    if (seen.has(asset)) throw new Error("Ambiguous Binance balance.");
    seen.add(asset);
    const available = quantity(product === "spot" ? item.free : item.availableBalance);
    const held = product === "spot" ? quantity(item.locked) : quantity(item.walletBalance, true).minus(available);
    return { asset, available: available.toFixed(), total: new walletDecimal(available.toFixed()).plus(held).toFixed() };
  });
}

export function reconcileTrades(product: Product, data: unknown, entryOrder: string, exitOrders: ReadonlySet<string>, asset: string,
  side: "BUY" | "SELL") {
  const trades = rows(data);
  const seen = new Set<string>();
  let gross = new Decimal(0), net = new Decimal(0), exit = new Decimal(0);
  for (const row of trades) {
    const id = identifier(row.id);
    const order = identifier(row.orderId);
    if (seen.has(id) || order !== entryOrder && !exitOrders.has(order)) throw new Error("Unmatched or duplicate Binance fill.");
    seen.add(id);
    const expectedSide = order === entryOrder ? side : side === "BUY" ? "SELL" : "BUY";
    const actualSide = product === "spot" && typeof row.isBuyer === "boolean" ? row.isBuyer ? "BUY" : "SELL" : row.side;
    if (actualSide !== expectedSide) throw new Error("Conflicting Binance fill side.");
    const size = quantity(row.qty);
    const fee = quantity(row.commission, product === "usdm");
    const baseFee = product === "spot" && label(row.commissionAsset) === asset ? fee : new Decimal(0);
    if (size.lte(0) || baseFee.gte(size)) throw new Error("Invalid net fill quantity.");
    if (order === entryOrder) {
      gross = gross.plus(size);
      net = net.plus(size.minus(baseFee));
    } else exit = exit.plus(size.plus(baseFee));
  }
  if (exit.gt(net)) throw new Error("Protective fills exceed owned inventory.");
  return { entryGross: gross.toFixed(), netEntry: net.toFixed(), netExit: exit.toFixed(), quantity: net.minus(exit).toFixed() };
}

export function isolatedFuturesQuantity(input: unknown, symbol: string, side: "BUY" | "SELL") {
  const positions = rows(input);
  if (positions.some((position) => position.symbol !== symbol) || positions.length > 1) throw new Error("Ambiguous Futures position scope.");
  if (!positions.length) return "0";
  const position = positions[0]!;
  const signed = quantity(position.positionAmt, true);
  if (position.positionSide !== "BOTH" || signed.mul(side === "BUY" ? 1 : -1).lt(0) ||
      !signed.isZero() && quantity(position.isolatedWallet).lte(0)) throw new Error("Unverified one-way isolated Futures position.");
  return signed.abs().toFixed();
}

/** Reads one explicitly scoped account snapshot. The caller supplies journal-owned exchange order IDs. */
export async function readBinancePrivateSnapshot(request: ReturnType<typeof binancePrivateRest>, product: Product, symbol: string,
  side: "BUY" | "SELL", entryId: string, exitIds: ReadonlySet<string>, reference: string, signal: AbortSignal) {
  if (!/^[A-Z0-9]{1,16}USDT$/.test(symbol) || !/^\d{1,20}$/.test(entryId) ||
      exitIds.size > 4 || exitIds.has(entryId) || [...exitIds].some((id) => !/^\d{1,20}$/.test(id)) ||
      product === "spot" && side !== "BUY") throw new Error("Unsupported Binance reconciliation scope.");
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  const get = (path: string, params: Parameters = {}) => request(product, "GET", path, params, reference, bounded);
  const account = await get(product === "spot" ? "/api/v3/account" : "/fapi/v3/account");
  const balances = walletRows(account, product);
  const normalOrders = rows(await get(product === "spot" ? "/api/v3/openOrders" : "/fapi/v1/openOrders", { symbol }));
  if (normalOrders.some((row) => row.symbol !== symbol)) throw new Error("Unexpected account order scope.");
  const base = symbol.slice(0, -4);
  const fills = [];
  for (const orderId of [entryId, ...exitIds]) {
    const trades = rows(await get(product === "spot" ? "/api/v3/myTrades" : "/fapi/v1/userTrades", { symbol, orderId, limit: "100" }));
    if (trades.length >= 100 || trades.some((row) => row.symbol !== symbol || identifier(row.orderId) !== orderId)) {
      throw new Error("Trade evidence is truncated or conflicts with the requested order.");
    }
    fills.push(...trades);
  }
  const reconciled = reconcileTrades(product, fills, entryId, exitIds, base, side);
  const position = product === "spot" ? balances.find((row) => row.asset === base)?.total ?? "0"
    : isolatedFuturesQuantity(await get("/fapi/v3/positionRisk", { symbol }), symbol, side);
  if (!quantity(position).eq(reconciled.quantity)) throw new Error("Binance balances or position conflict with journal-owned trade receipts.");
  const protective = product === "spot" ? [] : rows(await get("/fapi/v1/openAlgoOrders", { symbol }));
  if (protective.some((row) => row.symbol !== symbol)) throw new Error("Unexpected algorithmic order scope.");
  return { balances, normalOrders, protective, position, reconciled };
}

export function rows(input: unknown): Record<string, unknown>[] {
  if (!Array.isArray(input) || input.length > 2000) throw new Error("Binance account evidence exceeds request scope.");
  return input.map(record);
}

export function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid Binance account evidence.");
  return input as Record<string, unknown>;
}

export function quantity(input: unknown, signed = false): Decimal {
  if (typeof input !== "string" || !/^-?\d{1,24}(?:\.\d{1,24})?$/.test(input)) throw new Error("Invalid Binance account decimal.");
  const value = new Decimal(input);
  if (!signed && value.lt(0)) throw new Error("Unexpected negative Binance amount.");
  return value;
}

export function label(input: unknown): string {
  if (typeof input !== "string" || !/^[A-Z0-9]{1,24}$/.test(input)) throw new Error("Invalid Binance account asset.");
  return input;
}

function identifier(input: unknown): string {
  if (typeof input === "number" && Number.isSafeInteger(input) && input >= 0) return String(input);
  if (typeof input === "string" && /^\d{1,20}$/.test(input)) return input;
  throw new Error("Lossy or invalid Binance order identifier.");
}
