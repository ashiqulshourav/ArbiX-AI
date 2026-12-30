import { createHmac, type KeyObject } from "node:crypto";
import { Decimal } from "decimal.js";
import { requireSpotProductionOrders, spotProductionReference } from "./spot-production-lock.js";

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
      "/fapi/v1/userTrades", "/fapi/v1/commissionRate", "/fapi/v1/multiAssetsMargin", "/fapi/v1/income"],
    POST: ["/fapi/v1/order", "/fapi/v1/algoOrder"], DELETE: ["/fapi/v1/algoOrder"],
  },
} as const;

export const spotTestnetOrigin = "https://testnet.binance.vision";
const testnetOrigins = { spot: spotTestnetOrigin, usdm: "https://demo-fapi.binance.com" } as const;
const testnetInventoryPaths = {
  spot: ["/api/v3/account", "/api/v3/openOrders"],
  usdm: ["/fapi/v3/account", "/fapi/v3/positionRisk", "/fapi/v1/openOrders", "/fapi/v1/openAlgoOrders", "/fapi/v1/multiAssetsMargin"],
} as const;
type TestnetInventoryPath = typeof testnetInventoryPaths[Product][number];
const spotTestnetCommissionPath = "/api/v3/account/commission";
export const spotTestnetProtectionSymbol = "ETHUSDT";
const spotExecutionGets = ["/api/v3/account", "/api/v3/openOrders", "/api/v3/order", "/api/v3/orderList", "/api/v3/myTrades",
  "/api/v3/myFilters", spotTestnetCommissionPath] as const;
const spotExecutionPosts = ["/api/v3/order", "/api/v3/orderList/oco"] as const;
export type NativeSpotPath = typeof spotExecutionGets[number] | typeof spotExecutionPosts[number] | "/sapi/v1/account/apiRestrictions";
type TestnetReadPath = TestnetInventoryPath | typeof spotExecutionGets[number] | typeof spotExecutionPosts[number];
export const spotTestnetReference = "vault:binance-testnet/spot";
type TestnetFailureStage = "configuration" | "credentials" | "timestamp" | "request" | "http" | "response" | "inventory";
type TestnetFailureCategory = "scope" | "credentials" | "clock" | "connectivity" | "timeout" | "authentication" |
  "permission" | "key-ip-or-permission" | "rate-limit" | "parsing" | "missing-quote-balance" | "exchange" | "unexpected";

type InventoryFieldDiagnostic = { field: string; issue: "missing" | "invalid" | "duplicate" };

class InventoryFieldError extends Error {
  constructor(readonly detail: InventoryFieldDiagnostic) { super("Invalid Binance Testnet inventory field."); }
}

type InventoryFieldReader = <T>(field: string, input: unknown, decode: (value: unknown) => T) => T;
const testnetField: InventoryFieldReader = (field, input, decode) => {
  try { return decode(input); }
  catch { throw new InventoryFieldError({ field, issue: input == null ? "missing" : "invalid" }); }
};

export class BinanceTestnetInventoryError extends Error {
  readonly diagnostic: { endpoint: TestnetReadPath | null; stage: TestnetFailureStage; category: TestnetFailureCategory;
    httpStatus: number | null; binanceCode: number | null } & Partial<InventoryFieldDiagnostic>;

  constructor(endpoint: TestnetReadPath | null, stage: TestnetFailureStage, category: TestnetFailureCategory,
    httpStatus: number | null = null, binanceCode: number | null = null, field?: InventoryFieldDiagnostic) {
    super(`Binance Testnet ${stage} failure (${category}).`);
    this.diagnostic = { endpoint, stage, category, httpStatus, binanceCode, ...field };
  }
}

const accountPaths = {
  spot: ["/sapi/v1/account/apiRestrictions", "/api/v3/account", "/api/v3/account/commission"],
  usdm: ["/fapi/v3/account", "/fapi/v1/multiAssetsMargin", "/fapi/v1/commissionRate", "/fapi/v1/leverageBracket"],
} as const;
type AccountPath = typeof accountPaths[Product][number];
const usdtSymbol = /^[A-Z0-9]{1,24}USDT$/;

/** Only fixed descriptions and bounded numeric response metadata reach the account view. */
export class BinanceAccountReadError extends Error {
  constructor(message: string, readonly backoffMs = 0, readonly status?: number, readonly code?: number) { super(message); }
}

export async function readBoundedJson(stream: ReadableStream<Uint8Array>, signal: AbortSignal, limit: number,
  preserveTestnetOrderIds = false): Promise<unknown> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) throw new Error("Response budget exceeded.");
      body += decoder.decode(chunk.value, { stream: true });
    }
    signal.throwIfAborted();
    return JSON.parse(body + decoder.decode(), preserveTestnetOrderIds ? (key: string, value: unknown, context?: { source?: string }) => {
      if ((key === "orderId" || key === "orderListId" || key === "id") && typeof value === "number" &&
          !Number.isSafeInteger(value) && context?.source && /^\d{1,20}$/.test(context.source)) return context.source;
      return value;
    } : undefined) as unknown;
  } finally { await reader.cancel().catch(() => {}); }
}

async function accountHttpFailure(response: Response, signal: AbortSignal) {
  let code: number | undefined;
  if (response.body) {
    try {
      const result = record(await readBoundedJson(response.body, signal, 8 * 1024));
      if (typeof result.code === "number" && Number.isSafeInteger(result.code) && result.code >= -99_999 && result.code <= -1_000) {
        code = result.code;
      }
    } catch { /* HTTP status is still usable when the response has no supported error envelope. */ }
  }
  const status = response.status;
  const metadata = `HTTP ${status}${code === undefined ? "" : `, Binance code ${code}`}. `;
  let guidance = "Binance rejected the read.";
  if (status === 418 || status === 429 || code === -1003) {
    const retryAfter = response.headers.get("Retry-After");
    const seconds = retryAfter && /^[1-9]\d{0,7}$/.test(retryAfter) ? Number(retryAfter) : 60;
    return new BinanceAccountReadError(`${metadata}Binance rate limit. Wait at least ${seconds} seconds and until the exchange limit clears.`,
      seconds * 1000, status, code);
  } else if (code === -1021) guidance = "Timestamp rejected. Sync the Windows clock and retry once when permitted.";
  else if (code === -1022) guidance = "Signature rejected. Check the local HMAC key and secret pairing.";
  else if (code === -2015 || code === -2014 || status === 401 || status === 403) {
    guidance = "Access rejected. Check the dedicated read-only key, its permissions, the Binance IP allowlist and current egress IP. Keep trading permissions off.";
  } else if (code === -1121) guidance = "Unknown symbol. Select a current Binance contract or pair for this product.";
  return new BinanceAccountReadError(metadata + guidance, 0, status, code);
}

function testnetHttpFailure(endpoint: TestnetReadPath, status: number, code: number | null) {
  let category: TestnetFailureCategory = "exchange";
  if (code === -1021) category = "clock";
  else if (code === -1022 || code === -2014) category = "authentication";
  else if (code === -2015 || code === -1099) category = "key-ip-or-permission";
  else if (code === -1002) category = "permission";
  else if (status === 418 || status === 429 || code === -1003) category = "rate-limit";
  else if (status === 401 || status === 403) category = "key-ip-or-permission";
  else if (status === 408 || status === 504) category = "timeout";
  return new BinanceTestnetInventoryError(endpoint, "http", category, status, code);
}

/** Execution-fixture transport uses an explicitly injected dispatcher. */
export function binancePrivateRest(provider: BinanceCredentialProvider, dispatch: typeof fetch, now = Date.now) {
  const request = privateRest(provider, dispatch, now, "fixture");
  return async (product: Product, method: Method, path: string, params: Parameters, reference: string, signal: AbortSignal) =>
    (await request(product, method, path, params, reference, signal)).body;
}

export function binanceReadOnlyRest(provider: BinanceCredentialProvider, dispatch: typeof fetch, now = Date.now) {
  const request = privateRest(provider, dispatch, now, "account");
  return (product: Product, path: AccountPath, signal: AbortSignal, symbol?: string) => {
    const symbolRequired = path === "/api/v3/account/commission" || path === "/fapi/v1/commissionRate" || path === "/fapi/v1/leverageBracket";
    if (symbolRequired ? !symbol || !usdtSymbol.test(symbol) : symbol !== undefined) throw new Error("Invalid Binance account symbol scope.");
    return request(product, "GET", path, symbol ? { symbol } : {}, "vault:binance-account-read-only", signal).then(({ body }) => body);
  };
}

export function binanceTestnetInventoryRest(provider: BinanceCredentialProvider, dispatch: typeof fetch, now = Date.now) {
  return privateRest(provider, dispatch, now, "testnet-inventory");
}

export function binanceSpotTestnetPreflightRest(provider: BinanceCredentialProvider, dispatch: typeof fetch, now = Date.now) {
  return privateRest(provider, dispatch, now, "testnet-spot-preflight");
}

export function binanceSpotTestnetExecutionRest(provider: BinanceCredentialProvider, dispatch: typeof fetch, allowWrites: () => boolean, now = Date.now) {
  const request = privateRest(provider, dispatch, now, "testnet-spot-execution");
  return async (method: "GET" | "POST", path: typeof spotExecutionGets[number] | typeof spotExecutionPosts[number],
    params: Parameters, signal: AbortSignal) => {
    if (method !== "GET" && !allowWrites()) throw new BinanceTestnetInventoryError(null, "configuration", "scope");
    return (await request("spot", method, path, params, spotTestnetReference, signal)).body;
  };
}

/** Production account reads require separate operator authorisation. Writes also require a reviewed build. */
export function binanceSpotProductionRest(provider: BinanceCredentialProvider, accountReadAuthorized: () => boolean, now = Date.now) {
  const request = privateRest(provider, fetch, now, "spot-production");
  return async (method: "GET" | "POST", path: NativeSpotPath, params: Parameters, signal: AbortSignal) => {
    if (!accountReadAuthorized()) throw new Error("Production account access requires separate approval.");
    if (method !== "GET") requireSpotProductionOrders();
    return (await request("spot", method, path, params, spotProductionReference, signal)).body;
  };
}

function privateRest(provider: BinanceCredentialProvider, dispatch: typeof fetch, now: () => number,
  scope: "fixture" | "account" | "testnet-inventory" | "testnet-spot-preflight" | "testnet-spot-execution" | "spot-production") {
  const accountOnly = scope !== "fixture";
  const spotExecution = scope === "testnet-spot-execution";
  const testnet = spotExecution || scope === "testnet-inventory" || scope === "testnet-spot-preflight";
  const spotPreflight = scope === "testnet-spot-preflight";
  return async (product: Product, method: Method, path: string, params: Parameters, reference: string,
    signal: AbortSignal): Promise<{ body: unknown; status: number }> => {
    const bound = endpoints[product];
    const production = scope === "spot-production";
    const allowed = production ? product === "spot" && reference === spotProductionReference &&
      (method === "GET" ? (spotExecutionGets as readonly string[]).includes(path) || path === "/sapi/v1/account/apiRestrictions" :
        method === "POST" && (spotExecutionPosts as readonly string[]).includes(path)) &&
      (params.symbol === undefined ? ["/api/v3/account", "/api/v3/openOrders", "/api/v3/orderList", "/sapi/v1/account/apiRestrictions"].includes(path) :
        usdtSymbol.test(params.symbol))
      : spotExecution ? product === "spot" && reference === spotTestnetReference &&
      (method === "GET" ? (spotExecutionGets as readonly string[]).includes(path) :
        method === "POST" && (spotExecutionPosts as readonly string[]).includes(path)) &&
      (params.symbol === spotTestnetProtectionSymbol || params.symbol === undefined &&
        (path === "/api/v3/account" || path === "/api/v3/openOrders" || path === "/api/v3/orderList"))
      : testnet ? method === "GET" && (!spotPreflight || product === "spot") &&
      reference === `vault:binance-testnet/${product}` &&
      (path === spotTestnetCommissionPath ? spotPreflight && Object.keys(params).length === 1 && params.symbol === spotTestnetProtectionSymbol
        : (testnetInventoryPaths[product] as readonly string[] | undefined)?.includes(path) && !Object.keys(params).length)
      : accountOnly ? method === "GET" && (accountPaths[product] as readonly string[] | undefined)?.includes(path)
      : (bound?.[method] as readonly string[] | undefined)?.includes(path);
    if (!bound || !allowed ||
        !/^vault:[a-zA-Z0-9/_-]{1,100}$/.test(reference) ||
        Object.keys(params).some((field) => !/^[A-Za-z][A-Za-z0-9]*$/.test(field) || /^(signature|timestamp|recvWindow|apiKey)$/i.test(field))) {
      if (testnet) throw new BinanceTestnetInventoryError(null, "configuration", "scope");
      throw new Error("Binance private request is outside the allowed scope.");
    }
    const endpoint = path as TestnetReadPath;
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(4500)]);
    if (testnet && deadline.aborted) throw new BinanceTestnetInventoryError(endpoint, "request", "timeout");
    deadline.throwIfAborted();
    let response: Response;
    let stage: "credentials" | "timestamp" | "request" = "credentials";
    try {
      const { apiKey, signingKey } = await provider.resolve(reference, product, deadline);
      deadline.throwIfAborted();
      if (!/^[\w-]{16,128}$/.test(apiKey) || signingKey.type !== "secret" || (signingKey.symmetricKeySize ?? 0) < 16) {
        throw new Error("Invalid credential.");
      }
      stage = "timestamp";
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp <= 0) throw new Error("Clock unavailable.");
      const payload = new URLSearchParams({ ...params, recvWindow: "3000", timestamp: String(timestamp) }).toString();
      stage = "credentials";
      const signature = createHmac("sha256", signingKey).update(payload).digest("hex");
      const signed = `${payload}&signature=${signature}`;
      const url = new URL(path, testnet ? testnetOrigins[product] : bound.origin);
      if (method !== "POST") url.search = signed;
      stage = "request";
      response = await dispatch(url, { method, redirect: "error", signal: deadline,
        headers: { "X-MBX-APIKEY": apiKey, ...(method === "POST" && { "Content-Type": "application/x-www-form-urlencoded" }) },
        ...(method === "POST" && { body: signed }) });
    } catch {
      if (testnet) throw new BinanceTestnetInventoryError(endpoint, stage, deadline.aborted ? "timeout" :
        stage === "credentials" ? "credentials" : stage === "timestamp" ? "clock" : "connectivity");
      if (accountOnly) throw new BinanceAccountReadError(deadline.aborted ? "Request cancelled or timed out." :
        "Request could not be sent. Check local configuration and connectivity.");
      throw new Error("Binance private request unavailable. Reconcile unknown order outcomes before retrying.");
    }
    if (!response.ok || !response.body) {
      if (testnet) {
        if (response.ok) throw new BinanceTestnetInventoryError(endpoint, "response", "parsing", response.status);
        const failure = await accountHttpFailure(response, deadline);
        throw testnetHttpFailure(endpoint, response.status, failure.code ?? null);
      }
      if (accountOnly) throw response.ok ? new BinanceAccountReadError(`HTTP ${response.status}. Account response has no body.`, 0, response.status)
        : await accountHttpFailure(response, deadline);
      await response.body?.cancel().catch(() => {});
      throw new Error(`Binance private request HTTP ${response.status}. Confirm the outcome using order reconciliation.`);
    }
    try {
      return { body: await readBoundedJson(response.body, deadline, 512 * 1024, spotExecution || production), status: response.status };
    } catch {
      if (testnet) throw new BinanceTestnetInventoryError(endpoint, "response", deadline.aborted ? "timeout" : "parsing", response.status);
      if (accountOnly) throw new BinanceAccountReadError(deadline.aborted ? "Response cancelled or timed out." :
        `HTTP ${response.status}. Account response was unreadable or exceeded the response limit.`, 0, response.status);
      throw new Error("Binance private response is unavailable or invalid. Reconcile the order outcome.");
    }
  };
}

/** Read all open account inventory. This snapshot has no fill-history completeness claim. */
export async function readBinanceAccountInventory(request: ReturnType<typeof binanceTestnetInventoryRest>, product: Product,
  reference: string, signal: AbortSignal, now = Date.now) {
  const observedAt = now();
  const scoped = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
  const get = async <T>(path: TestnetInventoryPath, parse: (body: unknown, status: number) => T) => {
    const { body, status } = await request(product, "GET", path, {}, reference, scoped);
    try { return parse(body, status); }
    catch (error) {
      if (error instanceof BinanceTestnetInventoryError) throw error;
      throw new BinanceTestnetInventoryError(path, "inventory", "parsing", status, null,
        error instanceof InventoryFieldError ? error.detail : undefined);
    }
  };
  const accountPath = product === "spot" ? "/api/v3/account" : "/fapi/v3/account";
  const { balances, quote, canTrade } = await get(accountPath, (body, status) => {
    const account = testnetField("account", body, record);
    const balances = walletRows(account, product, product === "spot" ? spotAsset : label, testnetField);
    const usdt = balances.find(({ asset }) => asset === "USDT");
    if (!usdt) throw new BinanceTestnetInventoryError(accountPath, "inventory", "missing-quote-balance", status, null,
      { field: product === "spot" ? "balances.USDT" : "assets.USDT", issue: "missing" });
    const quote = quantity(usdt.available);
    return { balances, quote: product === "usdm" ? Decimal.min(quote, quantity(account.availableBalance)) : quote,
      canTrade: typeof account.canTrade === "boolean" ? account.canTrade : null };
  });
  const normalize = (input: unknown, conditional: boolean, index: number) => {
    const path = `${conditional ? "openAlgoOrders" : "openOrders"}[${index}]`;
    const item = testnetField(path, input, record);
    const clientKey = conditional ? "clientAlgoId" : "clientOrderId";
    const orderKey = conditional ? "algoId" : "orderId";
    const clientId = testnetField(`${path}.${clientKey}`, item[clientKey], (value) => {
      if (typeof value !== "string" || !/^[A-Za-z0-9_:./-]{1,64}$/.test(value)) throw new Error("Invalid client ID.");
      return value;
    });
    return { symbol: testnetField(`${path}.symbol`, item.symbol, product === "spot" ? spotAsset : label), clientId,
      exchangeId: testnetField(`${path}.${orderKey}`, item[orderKey], identifier), conditional };
  };
  const openOrders = await get(product === "spot" ? "/api/v3/openOrders" : "/fapi/v1/openOrders",
    (body) => {
      const orders = testnetField("openOrders", body, boundedRows).map((order, index) => normalize(order, false, index));
      if (new Set(orders.map(({ clientId }) => clientId)).size !== orders.length) {
        throw new InventoryFieldError({ field: "openOrders", issue: "duplicate" });
      }
      return orders;
    });
  const positions: { symbol: string; side: "LONG" | "SHORT" | "BOTH"; quantity: string; isolatedWallet: string }[] = [];
  if (product === "usdm") {
    await get("/fapi/v1/multiAssetsMargin", (body, status) => {
      if (record(body).multiAssetsMargin !== false) {
        throw new BinanceTestnetInventoryError("/fapi/v1/multiAssetsMargin", "inventory", "scope", status);
      }
    });
    await get("/fapi/v3/positionRisk", (body) => {
      const seen = new Set<string>();
      for (const position of rows(body)) {
        const { positionSide } = position;
        const symbol = label(position.symbol);
        const signed = quantity(position.positionAmt, true);
        if (positionSide !== "LONG" && positionSide !== "SHORT" && positionSide !== "BOTH" ||
            positionSide === "LONG" && signed.lt(0) || positionSide === "SHORT" && signed.gt(0) || seen.has(`${symbol}:${positionSide}`)) {
          throw new Error("Ambiguous Binance USD-M position quantity or side.");
        }
        seen.add(`${symbol}:${positionSide}`);
        if (!signed.isZero()) positions.push({ symbol, side: positionSide, quantity: signed.abs().toFixed(),
          isolatedWallet: quantity(position.isolatedWallet).toFixed() });
      }
    });
    await get("/fapi/v1/openAlgoOrders", (body) => {
      openOrders.push(...testnetField("openAlgoOrders", body, boundedRows).map((item, index) => normalize(item, true, index)));
      if (openOrders.length > 2_000 || new Set(openOrders.map(({ clientId }) => clientId)).size !== openOrders.length) {
        throw new Error("Duplicate or unbounded Binance open order evidence.");
      }
    });
  }
  const elapsed = now() - observedAt;
  if (scoped.aborted || elapsed > 5_000) throw new BinanceTestnetInventoryError(null, "inventory", "timeout");
  if (elapsed < 0) throw new BinanceTestnetInventoryError(null, "inventory", "clock");
  return { product, observedAt, availableUsdt: quote.toFixed(), balances, openOrders, positions, canTrade };
}

export function walletRows(value: unknown, product: Product, assetLabel = label, readField?: InventoryFieldReader) {
  const account = record(value);
  const balanceKey = product === "spot" ? "balances" : "assets";
  const availableKey = product === "spot" ? "free" : "availableBalance";
  const heldKey = product === "spot" ? "locked" : "walletBalance";
  const read: InventoryFieldReader = readField ?? ((_field, input, decode) => decode(input));
  const balances = read(balanceKey, account[balanceKey], boundedRows);
  const seen = new Set<string>();
  return balances.map((input, index) => {
    const path = `${balanceKey}[${index}]`;
    const item = read(path, input, record);
    const asset = read(`${path}.asset`, item.asset, assetLabel);
    if (seen.has(asset)) {
      if (readField) throw new InventoryFieldError({ field: `${path}.asset`, issue: "duplicate" });
      throw new Error("Ambiguous Binance balance.");
    }
    seen.add(asset);
    const available = read(`${path}.${availableKey}`, item[availableKey], quantity);
    const heldOrTotal = read(`${path}.${heldKey}`, item[heldKey], (amount) => quantity(amount, product === "usdm"));
    const held = product === "spot" ? heldOrTotal : heldOrTotal.minus(available);
    return { asset, available: available.toFixed(), total: new walletDecimal(available.toFixed()).plus(held).toFixed() };
  });
}

export function reconcileTrades(product: Product, data: unknown, entryOrder: string, exitOrders: ReadonlySet<string>, asset: string,
  side: "BUY" | "SELL", hedgeSide?: "LONG" | "SHORT") {
  const trades = rows(data);
  const seen = new Set<string>();
  const commissions = new Map<string, Decimal>();
  let gross = new Decimal(0), net = new Decimal(0), exit = new Decimal(0);
  for (const row of trades) {
    const id = identifier(row.id);
    const order = identifier(row.orderId);
    if (seen.has(id) || order !== entryOrder && !exitOrders.has(order)) throw new Error("Unmatched or duplicate Binance fill.");
    seen.add(id);
    const expectedSide = order === entryOrder ? side : side === "BUY" ? "SELL" : "BUY";
    const actualSide = product === "spot" && typeof row.isBuyer === "boolean" ? row.isBuyer ? "BUY" : "SELL" : row.side;
    if (actualSide !== expectedSide || hedgeSide && row.positionSide !== hedgeSide) throw new Error("Conflicting Binance fill side.");
    const size = quantity(row.qty);
    const fee = quantity(row.commission, product === "usdm");
    const feeAsset = label(row.commissionAsset);
    commissions.set(feeAsset, (commissions.get(feeAsset) ?? new Decimal(0)).plus(fee));
    const baseFee = product === "spot" && feeAsset === asset ? fee : new Decimal(0);
    if (size.lte(0) || baseFee.gte(size)) throw new Error("Invalid net fill quantity.");
    if (order === entryOrder) {
      gross = gross.plus(size);
      net = net.plus(size.minus(baseFee));
    } else exit = exit.plus(size.plus(baseFee));
  }
  if (exit.gt(net)) throw new Error("Protective fills exceed owned inventory.");
  return { entryGross: gross.toFixed(), netEntry: net.toFixed(), netExit: exit.toFixed(), quantity: net.minus(exit).toFixed(),
    commissions: Object.fromEntries([...commissions].map(([asset, amount]) => [asset, amount.toFixed()])) };
}

async function readOwnedTrades(get: (path: string, params?: Parameters) => Promise<unknown>, product: Product, symbol: string, orderId: string) {
  const trades: Record<string, unknown>[] = [];
  let from = 0n;
  const limit = product === "spot" ? 100 : 1000;
  for (let page = 0; page < (product === "spot" ? 3 : 1); page++) {
    const batch = rows(await get(product === "spot" ? "/api/v3/myTrades" : "/fapi/v1/userTrades",
      { symbol, orderId, limit: String(limit), ...(product === "spot" && { fromId: String(from) }) }));
    if (batch.length > limit) throw new Error("Binance returned more fills than requested.");
    for (const row of batch) {
      const id = BigInt(identifier(row.id));
      if (id < from || row.symbol !== symbol || identifier(row.orderId) !== orderId) throw new Error("Conflicting or unordered Binance fills.");
      from = id + 1n;
    }
    trades.push(...batch);
    if (batch.length < limit) return trades;
  }
  throw new Error("Binance fills exceed the bounded history window. Reconciliation must stay blocked.");
}

/** Bounded per-symbol funding history. A full final page is incomplete evidence. */
export async function readBinanceFundingHistory(request: ReturnType<typeof binancePrivateRest>, symbol: string, start: number, end: number,
  reference: string, signal: AbortSignal) {
  if (!usdtSymbol.test(symbol) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start <= 0 || end < start || end - start > 7 * 86_400_000) {
    throw new Error("Invalid Binance funding history window.");
  }
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  const result = new Map<string, { id: string; at: number; asset: string; amount: string }>();
  for (let page = 1; page <= 4; page++) {
    const funding = rows(await request("usdm", "GET", "/fapi/v1/income", { symbol, incomeType: "FUNDING_FEE",
      startTime: String(start), endTime: String(end), page: String(page), limit: "100" }, reference, bounded));
    bounded.throwIfAborted();
    if (funding.length > 100) throw new Error("Binance returned more funding rows than requested.");
    for (const row of funding) {
      const id = identifier(row.tranId);
      const at = row.time;
      if (row.symbol !== symbol || row.incomeType !== "FUNDING_FEE" || typeof at !== "number" || !Number.isSafeInteger(at) ||
          at < start || at > end || result.has(id)) throw new Error("Conflicting or duplicate Binance funding evidence.");
      result.set(id, { id, at, asset: label(row.asset), amount: quantity(row.income, true).toFixed() });
    }
    if (funding.length < 100) return [...result.values()].sort((left, right) => left.at - right.at || left.id.localeCompare(right.id));
  }
  throw new Error("Binance funding exceeds the bounded history window. Reconciliation must stay blocked.");
}

export function isolatedFuturesQuantity(input: unknown, symbol: string, side: "BUY" | "SELL", hedgeSide?: "LONG" | "SHORT") {
  const positions = rows(input);
  const expected = hedgeSide ?? "BOTH";
  if (hedgeSide && hedgeSide !== (side === "BUY" ? "LONG" : "SHORT") ||
      positions.some((position) => position.symbol !== symbol || (hedgeSide ? position.positionSide !== "LONG" && position.positionSide !== "SHORT" :
        position.positionSide !== "BOTH") || position.positionSide !== expected && !quantity(position.positionAmt, true).isZero()) ||
      new Set(positions.map(({ positionSide }) => positionSide)).size !== positions.length) throw new Error("Ambiguous Futures position scope.");
  const position = positions.find(({ positionSide }) => positionSide === expected);
  if (!position) return "0";
  const signed = quantity(position.positionAmt, true);
  if (signed.mul(side === "BUY" ? 1 : -1).lt(0) || !signed.isZero() && quantity(position.isolatedWallet).lte(0)) {
    throw new Error("Unverified isolated Futures position.");
  }
  return signed.abs().toFixed();
}

/** Reads one explicitly scoped account snapshot. The caller supplies journal-owned exchange order IDs. */
export async function readBinancePrivateSnapshot(request: ReturnType<typeof binancePrivateRest>, product: Product, symbol: string,
  side: "BUY" | "SELL", entryId: string, exitIds: ReadonlySet<string>, reference: string, signal: AbortSignal, hedgeSide?: "LONG" | "SHORT") {
  if (!/^[A-Z0-9]{1,16}USDT$/.test(symbol) || !/^\d{1,20}$/.test(entryId) ||
      exitIds.size > 4 || exitIds.has(entryId) || [...exitIds].some((id) => !/^\d{1,20}$/.test(id)) ||
      product === "spot" && (side !== "BUY" || hedgeSide)) throw new Error("Unsupported Binance reconciliation scope.");
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  const get = (path: string, params: Parameters = {}) => request(product, "GET", path, params, reference, bounded);
  const account = await get(product === "spot" ? "/api/v3/account" : "/fapi/v3/account");
  const balances = walletRows(account, product);
  const normalOrders = rows(await get(product === "spot" ? "/api/v3/openOrders" : "/fapi/v1/openOrders", { symbol }));
  if (normalOrders.some((row) => row.symbol !== symbol)) throw new Error("Unexpected account order scope.");
  const base = symbol.slice(0, -4);
  const fills = [];
  for (const orderId of [entryId, ...exitIds]) {
    const order = record(await get(product === "spot" ? "/api/v3/order" : "/fapi/v1/order", { symbol, orderId }));
    const filled = await readOwnedTrades(get, product, symbol, orderId);
    const sameSide = orderId === entryId ? side : side === "BUY" ? "SELL" : "BUY";
    if (order.symbol !== symbol || identifier(order.orderId) !== orderId || order.side !== sameSide ||
        product === "usdm" && order.positionSide !== (hedgeSide ?? "BOTH") ||
        orderId === entryId && !["FILLED", "EXPIRED", "EXPIRED_IN_MATCH", "CANCELED", "REJECTED"].includes(String(order.status)) ||
        !filled.reduce((sum, row) => sum.plus(quantity(row.qty)), new Decimal(0)).eq(quantity(order.executedQty))) {
      throw new Error("Binance order fills are incomplete or conflict with the terminal order evidence.");
    }
    fills.push(...filled);
  }
  const reconciled = reconcileTrades(product, fills, entryId, exitIds, base, side, hedgeSide);
  if (product === "usdm" && record(await get("/fapi/v1/positionSide/dual")).dualSidePosition !== Boolean(hedgeSide)) {
    throw new Error("Binance Futures position mode is unavailable or conflicts with the journal.");
  }
  const position = product === "spot" ? balances.find((row) => row.asset === base)?.total ?? "0"
    : isolatedFuturesQuantity(await get("/fapi/v3/positionRisk", { symbol }), symbol, side, hedgeSide);
  if (!quantity(position).eq(reconciled.quantity)) throw new Error("Binance balances or position conflict with journal-owned trade receipts.");
  const protective = product === "spot" ? [] : rows(await get("/fapi/v1/openAlgoOrders", { symbol }));
  if (protective.some((row) => row.symbol !== symbol)) throw new Error("Unexpected algorithmic order scope.");
  return { balances, normalOrders, protective, position, reconciled };
}

function boundedRows(input: unknown): unknown[] {
  if (!Array.isArray(input) || input.length > 2000) throw new Error("Binance account evidence exceeds request scope.");
  return input;
}

export function rows(input: unknown): Record<string, unknown>[] { return boundedRows(input).map(record); }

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

export function spotAsset(value: unknown): string {
  if (typeof value !== "string" || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N}]{0,23}$/u.test(value)) {
    throw new Error("Invalid Spot balance asset identity.");
  }
  return value;
}

function identifier(input: unknown): string {
  if (typeof input === "number" && Number.isSafeInteger(input) && input >= 0) return String(input);
  if (typeof input === "string" && /^\d{1,20}$/.test(input)) return input;
  throw new Error("Lossy or invalid Binance order identifier.");
}
