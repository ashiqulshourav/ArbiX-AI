import { createHmac, createSecretKey } from "node:crypto";
import { expect, it, vi } from "vitest";
import { binancePrivateRest, binanceSpotTestnetPreflightRest, binanceTestnetInventoryRest, isolatedFuturesQuantity, readBinanceAccountInventory,
  readBinanceFundingHistory, readBinancePrivateSnapshot, reconcileTrades, walletRows } from "./binance-private-rest.js";
import { readSpotTestnetProtectionPreflight } from "./spot-testnet-protection-preflight.js";

const secret = createSecretKey(Buffer.from("fixture-secret-at-least-sixteen-bytes"));
const credentials = { resolve: vi.fn(async () => ({ apiKey: "test_only_fixture_key", signingKey: secret })) };
const now = 1_800_000_000_000;
const signal = () => new AbortController().signal;

it("signs exactly the encoded bytes, scopes permitted paths, and never retries ambiguous writes", async () => {
  const dispatch = vi.fn<typeof fetch>(async () => new Response("{}", { status: 503 }));
  const request = binancePrivateRest(credentials, dispatch, () => now);
  await expect(request("spot", "POST", "/sapi/v1/capital/withdraw/apply", {}, "vault:fixture", signal())).rejects.toThrow(/scope/);
  expect(dispatch).not.toHaveBeenCalled();
  await expect(request("spot", "POST", "/api/v3/order", { symbol: "BTCUSDT", newClientOrderId: "test:+/" }, "vault:fixture", signal()))
    .rejects.toThrow(/reconciliation/);
  const [url, options] = dispatch.mock.calls[0]!;
  const payload = `symbol=BTCUSDT&newClientOrderId=test%3A%2B%2F&recvWindow=3000&timestamp=${now}`;
  expect(String(url)).toBe("https://api.binance.com/api/v3/order");
  expect(options?.body).toBe(`${payload}&signature=${createHmac("sha256", secret).update(payload).digest("hex")}`);
  expect(dispatch).toHaveBeenCalledOnce();
  await expect(request("usdm", "GET", "/fapi/v3/positionRisk", { symbol: "ETHUSDT" }, "raw-secret", signal())).rejects.toThrow(/scope/);
});

it("reconciles base-denominated Spot fees against balance and rejects contradictory account evidence", async () => {
  let locked = "0.05";
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/account")) return Response.json({ balances: [{ asset: "BTC", free: "0", locked }] });
    if (url.pathname.endsWith("/openOrders")) return Response.json([{ symbol: "BTCUSDT", orderId: 2 }]);
    if (url.pathname.endsWith("/order")) return Response.json({ symbol: "BTCUSDT", orderId: 1, status: "EXPIRED", side: "BUY", executedQty: "0.06" });
    expect(url.searchParams.get("orderId")).toBe("1");
    return Response.json([{ id: 1, orderId: 1, symbol: "BTCUSDT", isBuyer: true, qty: "0.06", commission: "0.01", commissionAsset: "BTC" }]);
  });
  const request = binancePrivateRest(credentials, dispatch, () => now);
  const read = () => readBinancePrivateSnapshot(request, "spot", "BTCUSDT", "BUY", "1", new Set(), "vault:fixture", signal());
  expect(await read()).toMatchObject({ position: "0.05", reconciled: { entryGross: "0.06", netEntry: "0.05", netExit: "0" } });
  locked = "0.06";
  await expect(read()).rejects.toThrow(/conflict/);
});

it("matches signed Futures exposure and rejects duplicate, foreign or lossy order evidence", () => {
  expect(walletRows({ assets: [{ asset: "USDT", walletBalance: "20", availableBalance: "14" }] }, "usdm"))
    .toEqual([{ asset: "USDT", total: "20", available: "14" }]);
  expect(isolatedFuturesQuantity([{ symbol: "ETHUSDT", positionSide: "BOTH", positionAmt: "-0.04", isolatedWallet: "12" }],
    "ETHUSDT", "SELL")).toBe("0.04");
  const fill = { id: 2, orderId: 12, side: "SELL", qty: "0.05", commission: "0.001", commissionAsset: "USDT" };
  expect(reconcileTrades("usdm", [fill, { ...fill, id: 3, orderId: 13, side: "BUY", qty: "0.01" }],
    "12", new Set(["13"]), "ETH", "SELL").quantity).toBe("0.04");
  expect(() => reconcileTrades("usdm", [fill, fill], "12", new Set(), "ETH", "SELL")).toThrow(/duplicate/);
  expect(() => reconcileTrades("usdm", [{ ...fill, orderId: 2 ** 55 }], "12", new Set(), "ETH", "SELL")).toThrow(/Lossy/);
});

it("reconciles only the owned isolated hedge leg and rejects conflicting position mode", async () => {
  let hedge = true;
  let otherLeg = "0";
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/account")) return Response.json({ assets: [{ asset: "USDT", walletBalance: "20", availableBalance: "14" }] });
    if (path.endsWith("/dual")) return Response.json({ dualSidePosition: hedge });
    if (path.endsWith("/order")) return Response.json({ symbol: "ETHUSDT", orderId: 12, status: "FILLED", side: "SELL", positionSide: "SHORT", executedQty: "0.04" });
    if (path.endsWith("/positionRisk")) return Response.json([
      { symbol: "ETHUSDT", positionSide: "SHORT", positionAmt: "-0.04", isolatedWallet: "6" },
      { symbol: "ETHUSDT", positionSide: "LONG", positionAmt: otherLeg, isolatedWallet: "0" },
    ]);
    if (path.endsWith("/userTrades")) return Response.json([{ id: 2, orderId: 12, positionSide: "SHORT", symbol: "ETHUSDT",
      side: "SELL", qty: "0.04", commission: "0.001", commissionAsset: "USDT" }]);
    return Response.json([]);
  });
  const request = binancePrivateRest(credentials, dispatch, () => now);
  const claim = () => readBinancePrivateSnapshot(request, "usdm", "ETHUSDT", "SELL", "12", new Set(), "vault:fixture", signal(), "SHORT");
  expect(await claim()).toMatchObject({ position: "0.04" });
  hedge = false;
  await expect(claim()).rejects.toThrow(/position mode/);
  hedge = true;
  otherLeg = "0.01";
  await expect(claim()).rejects.toThrow(/scope/);
});

it("isolates both Testnet inventory transports and includes every regular and algorithmic open order", async () => {
  let duplicate = false;
  const dispatch = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    expect(init?.method).toBe("GET");
    expect(init?.redirect).toBe("error");
    if (url.pathname.startsWith("/api/")) expect(url.origin).toBe("https://testnet.binance.vision");
    else expect(url.origin).toBe("https://demo-fapi.binance.com");
    if (url.pathname === "/api/v3/account") return Response.json({ balances: [{ asset: "USDT", free: "9", locked: "2" }] });
    if (url.pathname.endsWith("/account")) return Response.json({ availableBalance: "11",
      assets: [{ asset: "USDT", walletBalance: "20", availableBalance: "12" }] });
    if (url.pathname.endsWith("/multiAssetsMargin")) return Response.json({ multiAssetsMargin: false });
    if (url.pathname.endsWith("/positionRisk")) return Response.json([{ symbol: "ETHUSDT", positionSide: "SHORT", positionAmt: "-0.04", isolatedWallet: "6" }]);
    if (url.pathname.endsWith("/openAlgoOrders")) return Response.json([{ symbol: "ETHUSDT", clientAlgoId: duplicate ? "pending" : "protective", algoId: 3 }]);
    expect(url.searchParams.has("symbol")).toBe(false);
    return Response.json([{ symbol: "BTCUSDT", clientOrderId: "pending", orderId: 12 }]);
  });
  const request = binanceTestnetInventoryRest(credentials, dispatch, () => now);
  await expect(request("spot", "POST", "/api/v3/order", {}, "vault:binance-testnet/spot", signal())).rejects.toThrow(/scope/);
  await expect(request("spot", "GET", "/sapi/v1/account/apiRestrictions", {}, "vault:binance-testnet/spot", signal())).rejects.toThrow(/scope/);
  await expect(request("usdm", "GET", "/fapi/v3/account", {}, "vault:binance-testnet/spot", signal())).rejects.toThrow(/scope/);
  expect(dispatch).not.toHaveBeenCalled();
  const snapshot = (product: "spot" | "usdm") => readBinanceAccountInventory(request, product, `vault:binance-testnet/${product}`, signal(), () => now);
  expect(await snapshot("spot")).toMatchObject({ availableUsdt: "9", openOrders: [{ symbol: "BTCUSDT", clientId: "pending" }], positions: [] });
  for (const [i, path] of ["/api/v3/account", "/api/v3/openOrders"].entries()) {
    const [input, init] = dispatch.mock.calls[i]!;
    const payload = `recvWindow=3000&timestamp=${now}`;
    expect(String(input)).toBe(`https://testnet.binance.vision${path}?${payload}&signature=${createHmac("sha256", secret).update(payload).digest("hex")}`);
    expect((init?.headers as Record<string, string>)["X-MBX-APIKEY"]).toBe("test_only_fixture_key");
    expect(init?.body).toBeUndefined();
  }
  expect(await snapshot("usdm")).toMatchObject({ availableUsdt: "11", openOrders: [{ conditional: false }, { clientId: "protective", conditional: true }],
    positions: [{ side: "SHORT", quantity: "0.04" }] });
  duplicate = true;
  await expect(snapshot("usdm")).rejects.toMatchObject({ diagnostic: { endpoint: "/fapi/v1/openAlgoOrders", stage: "inventory", category: "parsing" } });
});

it("restricts the protection preflight to Spot Testnet GETs and returns scoped virtual balances and fees", async () => {
  const dispatch = vi.fn<typeof fetch>();
  const request = binanceSpotTestnetPreflightRest(credentials, dispatch, () => now);
  const reference = "vault:binance-testnet/spot";
  const commissionPath = "/api/v3/account/commission";
  await expect(request("spot", "POST", "/api/v3/orderList/oco", {}, reference, signal())).rejects.toThrow(/scope/);
  await expect(request("usdm", "GET", "/fapi/v3/account", {}, "vault:binance-testnet/usdm", signal())).rejects.toThrow(/scope/);
  await expect(request("spot", "GET", commissionPath, { symbol: "BTCUSDT" }, reference, signal())).rejects.toThrow(/scope/);
  await expect(request("spot", "GET", commissionPath, { symbol: "ETHUSDT" }, "vault:production", signal())).rejects.toThrow(/scope/);
  expect(dispatch).not.toHaveBeenCalled();
  const balances = [{ asset: "ETH", free: "0.00000001", locked: "0" }, { asset: "USDT", free: "49.99999999", locked: "0.01" },
    { asset: "UNRELATED", free: "30", locked: "0" }];
  const fee = (maker: string, taker: string, buyer: string, seller: string) => ({ maker, taker, buyer, seller });
  dispatch.mockResolvedValueOnce(Response.json({ canTrade: true, balances })).mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ symbol: "ETHUSDT", standardCommission: fee("0.0005", "0.001", "0.0001", "0.0002"),
      specialCommission: fee("0", "0.0001", "0", "0"), taxCommission: fee("0", "0", "0", "0.00002"),
      discount: { enabledForAccount: false, enabledForSymbol: false, discountAsset: "", discount: "0" } }));
  const view = await readSpotTestnetProtectionPreflight(request, signal(), () => now);
  expect(view).toMatchObject({ base: { free: "0.00000001", locked: "0" }, quote: { free: "49.99999999", locked: "0.01" },
    nonQuoteInventoryRows: 2, openOrders: 0, canTrade: true, orderSubmissionAuthorized: false,
    commission: { discountAssumed: false, takerBuy: "0.0012", takerSell: "0.00132", makerSell: "0.00072" } });
  expect(JSON.stringify(view)).not.toContain("UNRELATED");
  expect(dispatch.mock.calls.map(([input, init]) => {
    const url = new URL(String(input));
    return [url.origin, init?.method, url.pathname, url.searchParams.get("symbol")];
  })).toEqual([
    ["https://testnet.binance.vision", "GET", "/api/v3/account", null],
    ["https://testnet.binance.vision", "GET", "/api/v3/openOrders", null],
    ["https://testnet.binance.vision", "GET", commissionPath, "ETHUSDT"],
  ]);
  dispatch.mockResolvedValueOnce(Response.json({ balances })).mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ code: -2015, msg: "private" }, { status: 401 }));
  expect(await readSpotTestnetProtectionPreflight(request, signal(), () => now)).toMatchObject({
    quote: { free: "49.99999999" }, commission: null, canTrade: null,
    commissionFailure: { endpoint: commissionPath, httpStatus: 401, binanceCode: -2015 }, orderSubmissionAuthorized: false,
  });
  dispatch.mockResolvedValueOnce(Response.json({ balances })).mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ symbol: "ETHUSDT", standardCommission: fee("0", "0", "0", "0") }));
  expect(await readSpotTestnetProtectionPreflight(request, signal(), () => now)).toMatchObject({
    commission: null, commissionFailure: { field: "commission.specialCommission", issue: "missing", httpStatus: 200 },
  });
});

it.each([
  [400, -1021, "clock"], [400, -1022, "authentication"], [401, -2014, "authentication"],
  [401, -2015, "key-ip-or-permission"], [401, -1002, "permission"], [429, -1003, "rate-limit"], [503, null, "exchange"],
] as const)("reports only allowlisted Spot Testnet HTTP metadata for %i / %s", async (status, code, category) => {
  const dispatch = vi.fn<typeof fetch>(async () => Response.json({ code, msg: "fixture-private-response-marker" }, { status }));
  const request = binanceTestnetInventoryRest(credentials, dispatch, () => now);
  const failure = await readBinanceAccountInventory(request, "spot", "vault:binance-testnet/spot", signal(), () => now).catch((error) => error);
  expect(failure.diagnostic).toEqual({ endpoint: "/api/v3/account", stage: "http", category, httpStatus: status, binanceCode: code });
  expect(JSON.stringify(failure)).not.toContain("fixture-private-response-marker");
  expect(dispatch).toHaveBeenCalledOnce();
});

it("distinguishes Spot Testnet transport and credential failures before an HTTP response", async () => {
  const dispatch = vi.fn<typeof fetch>(async () => { throw new Error("fixture-private-transport-marker"); });
  const request = binanceTestnetInventoryRest(credentials, dispatch, () => now);
  const read = (rest = request, abort = signal()) => readBinanceAccountInventory(rest, "spot", "vault:binance-testnet/spot", abort, () => now);
  const failure = await read().catch((error) => error);
  expect(failure.diagnostic).toEqual({ endpoint: "/api/v3/account", stage: "request", category: "connectivity", httpStatus: null, binanceCode: null });
  expect(String(failure)).not.toContain("fixture-private-transport-marker");
  const badCredentials = binanceTestnetInventoryRest({ resolve: async () => ({ apiKey: "invalid", signingKey: secret }) }, dispatch, () => now);
  await expect(read(badCredentials)).rejects.toMatchObject({ diagnostic: { stage: "credentials", category: "credentials", httpStatus: null } });
  await expect(read(request, AbortSignal.abort())).rejects.toMatchObject({ diagnostic: { stage: "request", category: "timeout", httpStatus: null } });
  expect(dispatch).toHaveBeenCalledOnce();
});

it("reports the exact Spot Testnet endpoint and HTTP status for JSON and inventory parsing failures", async () => {
  const dispatch = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ balances: [{ asset: "USDT", free: "9", locked: "0" }] }))
    .mockResolvedValueOnce(new Response("fixture-private-non-json-marker", { status: 200 }));
  const request = binanceTestnetInventoryRest(credentials, dispatch, () => now);
  const read = () => readBinanceAccountInventory(request, "spot", "vault:binance-testnet/spot", signal(), () => now);
  const failure = await read().catch((error) => error);
  expect(failure.diagnostic).toEqual({ endpoint: "/api/v3/openOrders", stage: "response", category: "parsing", httpStatus: 200, binanceCode: null });
  expect(JSON.stringify(failure)).not.toContain("fixture-private-non-json-marker");
  dispatch.mockResolvedValueOnce(Response.json({ balances: [{ asset: "USDT", free: "fixture-private-invalid-decimal", locked: "0" }] }));
  const invalid = await read().catch((error) => error);
  expect(invalid.diagnostic).toMatchObject({ endpoint: "/api/v3/account", stage: "inventory", category: "parsing", httpStatus: 200,
    field: "balances[0].free", issue: "invalid" });
  expect(JSON.stringify(invalid)).not.toContain("fixture-private-invalid-decimal");
  dispatch.mockResolvedValueOnce(Response.json({ balances: [] }));
  await expect(read()).rejects.toMatchObject({ diagnostic: { endpoint: "/api/v3/account", stage: "inventory", category: "missing-quote-balance", httpStatus: 200 } });
  expect(dispatch).toHaveBeenCalledTimes(4);
});

it("accepts documented Spot Testnet Unicode identities and fails closed on ambiguous balances", async () => {
  const asset = "这是测试币";
  const symbol = "这是测试币456";
  const quote = { asset: "USDT", free: "9", locked: "0" };
  const token = { asset, free: "123456789012345678901234.000000000000000000000001", locked: "0.000000000000000000000002" };
  const dispatch = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ balances: [quote, token] }))
    .mockResolvedValueOnce(Response.json([{ symbol, clientOrderId: "fixture-order", orderId: 7 }]));
  const request = binanceTestnetInventoryRest(credentials, dispatch, () => now);
  const read = () => readBinanceAccountInventory(request, "spot", "vault:binance-testnet/spot", signal(), () => now);
  expect(await read()).toMatchObject({ availableUsdt: "9", balances: [{ asset: "USDT" }, { asset,
    available: token.free, total: "123456789012345678901234.000000000000000000000003" }],
    openOrders: [{ symbol, exchangeId: "7" }] });
  for (const [row, field, issue] of [
    [{ asset, free: token.free }, "balances[1].locked", "missing"],
    [{ asset, locked: token.locked }, "balances[1].free", "missing"],
    [{ ...token, asset: "private\nasset" }, "balances[1].asset", "invalid"],
    [quote, "balances[1].asset", "duplicate"],
  ] as const) {
    dispatch.mockResolvedValueOnce(Response.json({ balances: [quote, row] }));
    await expect(read()).rejects.toMatchObject({ diagnostic: { field, issue, httpStatus: 200 } });
  }
  expect(dispatch).toHaveBeenCalledTimes(6);
});

it("paginates owned Spot commissions and blocks missing fills against the exchange execution total", async () => {
  let extra = true;
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/account")) return Response.json({ balances: [{ asset: "BTC", free: "101", locked: "0" }] });
    if (url.pathname.endsWith("/openOrders")) return Response.json([]);
    if (url.pathname.endsWith("/order")) return Response.json({ symbol: "BTCUSDT", orderId: 1, side: "BUY", executedQty: "101", status: "FILLED" });
    const from = url.searchParams.get("fromId");
    const trade = (id: number) => ({ id, orderId: 1, symbol: "BTCUSDT", isBuyer: true, qty: "1", commission: "0.0001", commissionAsset: "BNB" });
    if (from === "0") return Response.json(Array.from({ length: 100 }, (_, i) => trade(i + 1)));
    expect(from).toBe("101");
    return Response.json(extra ? [trade(101)] : []);
  });
  const request = binancePrivateRest(credentials, dispatch, () => now);
  const read = () => readBinancePrivateSnapshot(request, "spot", "BTCUSDT", "BUY", "1", new Set(), "vault:fixture", signal());
  expect(await read()).toMatchObject({ position: "101", reconciled: { commissions: { BNB: "0.0101" } } });
  extra = false;
  await expect(read()).rejects.toThrow(/incomplete/);
});

it("reconciles bounded paid and received Futures funding and rejects a repeated income identity", async () => {
  let duplicate = false;
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    expect(url.searchParams.get("incomeType")).toBe("FUNDING_FEE");
    const row = (id: number, income: string) => ({ tranId: id, asset: "USDT", time: now + id, symbol: "ETHUSDT", incomeType: "FUNDING_FEE", income });
    if (url.searchParams.get("page") === "1") return Response.json(Array.from({ length: 100 }, (_, i) => row(i + 1, "-0.01")));
    return Response.json([row(duplicate ? 100 : 101, "0.02")]);
  });
  const request = binancePrivateRest(credentials, dispatch, () => now);
  const read = () => readBinanceFundingHistory(request, "ETHUSDT", now, now + 150, "vault:fixture", signal());
  const entries = await read();
  expect(entries).toHaveLength(101);
  expect(entries.at(-1)).toMatchObject({ id: "101", amount: "0.02", asset: "USDT" });
  duplicate = true;
  await expect(read()).rejects.toThrow(/duplicate/);
});
