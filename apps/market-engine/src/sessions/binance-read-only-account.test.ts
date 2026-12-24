import { createHmac } from "node:crypto";
import { expect, it, vi } from "vitest";
import { buildApiApp } from "../api/app.js";
import { takeBinanceReadOnlyAccount } from "./binance-read-only-account.js";
import { loadFuturesFees } from "../config/futures-fees.js";

const fakeKey = "unit_fixture_api_key_v1";
const fakeSecret = "unit_fixture_secret_v1";
const options = () => ({ ARBIX_BINANCE_ACCOUNT_READ_ONLY: "1", ARBIX_BINANCE_READ_ONLY_API_KEY: fakeKey, ARBIX_BINANCE_READ_ONLY_API_SECRET: fakeSecret });
const restrictions = { enableReading: true, enableFutures: false, enableMargin: false, enableSpotAndMarginTrading: false,
  enableWithdrawals: false, enableInternalTransfer: false, permitsUniversalTransfer: false, enableVanillaOptions: false,
  enableFixApiTrade: false, enablePortfolioMarginTrading: false, ipRestrict: true, createTime: 1798010000000 };
const spot = { accountType: "SPOT", uid: 123456, canTrade: true, canWithdraw: true,
  commissionRates: { maker: "0.001", taker: "0.002", buyer: "0", seller: "0" },
  balances: [{ asset: "USDT", free: "12.0001", locked: "1.1234" }, { asset: "BTC", free: "0", locked: "0.01" },
    { asset: "币安人生", free: "0.25", locked: "0.75" }] };
const future = { totalWalletBalance: "190", availableBalance: "110", totalMarginBalance: "197", totalInitialMargin: "30", totalMaintMargin: "12",
  totalOpenOrderInitialMargin: "1", totalUnrealizedProfit: "7", assets: [
    { asset: "USDT", availableBalance: "40", walletBalance: "190", initialMargin: "30" },
    { asset: "BTC", availableBalance: "0.000000000000000000000001", walletBalance: "0.000000000000000000000002", initialMargin: "0" },
  ],
  positions: [{ symbol: "ETHUSDT", positionSide: "SHORT", positionAmt: "-0.2", notional: "-40", initialMargin: "20", maintMargin: "5",
    isolatedWallet: "21", unrealizedProfit: "7" }] };
const egressLookup = (ip = "203.0.113.10") => vi.fn<typeof fetch>(async (input, init) => {
  expect(String(input)).toBe("https://api64.ipify.org?format=json");
  expect(init).toMatchObject({ method: "GET", redirect: "error" });
  expect(new Headers(init?.headers).get("Accept")).toBe("application/json");
  expect(new Headers(init?.headers).has("X-MBX-APIKEY")).toBe(false);
  return Response.json({ ip });
});

it("uses signed GETs only, erases inherited credentials and projects fresh then stale Spot balances without account identifiers", async () => {
  let time = 1798010000000;
  const dispatch = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe("https://api.binance.com");
    expect(init).toMatchObject({ method: "GET", redirect: "error" });
    expect(new Headers(init?.headers).get("X-MBX-APIKEY")).toBe(fakeKey);
    expect(init?.body).toBeUndefined();
    const signed = url.searchParams.get("signature");
    url.searchParams.delete("signature");
    expect(Object.fromEntries(url.searchParams)).toEqual({ timestamp: String(time), recvWindow: "3000" });
    expect(signed).toBe(createHmac("sha256", fakeSecret).update(url.searchParams.toString()).digest("hex"));
    if (url.pathname.endsWith("/apiRestrictions")) return Response.json(restrictions);
    expect(url.pathname).toBe("/api/v3/account");
    return Response.json(spot);
  });
  const environment = options();
  const account = takeBinanceReadOnlyAccount(environment, true, dispatch, () => time);
  expect(environment).toEqual({ ARBIX_BINANCE_ACCOUNT_READ_ONLY: "1" });
  expect(account.view("spot").state).toBe("unavailable");
  expect(dispatch).not.toHaveBeenCalled();
  const view = await account.refresh("spot");
  expect(view).toMatchObject({ state: "fresh", executionEligible: false, snapshot: { product: "spot", availableUsdt: "12.0001",
    assets: [{ asset: "USDT", available: "12.0001", locked: "1.1234", total: "13.1235" }, { asset: "BTC", locked: "0.01" },
      { asset: "币安人生", available: "0.25", locked: "0.75", total: "1" }],
    commission: { standard: { maker: "0.001", taker: "0.002" } } } });
  expect(JSON.stringify(view)).not.toMatch(/123456|fixture_api|fixture_secret|signature|canTrade/);
  expect(account.availableUsdt("spot")).toBe("12.0001");
  await expect(account.refresh("spot")).rejects.toThrow(/cooldown/);
  expect(dispatch).toHaveBeenCalledTimes(2);
  time += 60_000;
  expect(account.view("spot").state).toBe("stale");
  expect(account.availableUsdt("spot")).toBeNull();
  expect(account.view("usdm").state).toBe("unavailable");
  await account.close();
});

it("keeps exact Spot dust and separates missing fee evidence from authoritative balances", async () => {
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/apiRestrictions")) return Response.json(restrictions);
    return Response.json({ accountType: "SPOT", balances: [
      { asset: "USDT", free: "0.000000000000000000000001", locked: "0.000000000000000000000002" },
      { asset: "BTC", free: "0", locked: "0.000000000000000000000001" },
      { asset: "BNB", free: "123456789123456789123456.123456789123456789123456", locked: "0.000000000000000000000001" },
    ] });
  });
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch);
  try {
    expect(await account.refresh("spot")).toMatchObject({ state: "fresh", snapshot: {
      availableUsdt: "0.000000000000000000000001",
      assets: [
        { asset: "USDT", available: "0.000000000000000000000001", locked: "0.000000000000000000000002", total: "0.000000000000000000000003" },
        { asset: "BTC", available: "0", locked: "0.000000000000000000000001", total: "0.000000000000000000000001" },
        { asset: "BNB", total: "123456789123456789123456.123456789123456789123457" },
      ],
      commission: null,
      notes: ["Binance omitted Spot account-default commission rates."],
    } });
    expect(account.availableUsdt("spot")).toBe("0.000000000000000000000001");
    expect(dispatch).toHaveBeenCalledTimes(2);
  } finally { await account.close(); }
});

it.each([
  { status: 400, code: -1021, reason: "Sync the Windows clock" },
  { status: 400, code: -1022, reason: "Signature rejected" },
  { status: 400, code: -2015, reason: "Binance IP allowlist" },
  { status: 401, code: -2015, reason: "Binance IP allowlist" },
])("keeps sanitized Spot rejection metadata after a verified permission read (code $code)", async ({ status, code, reason }) => {
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    return path.endsWith("/apiRestrictions") ? Response.json(restrictions) :
      Response.json({ code, msg: `sensitive ${fakeKey} ${fakeSecret} signature=hidden` }, { status });
  });
  const egress = egressLookup();
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => 1798010000000, egress);
  try {
    const view = await account.refresh("spot");
    expect(view).toMatchObject({ state: "unavailable", snapshot: null, executionEligible: false });
    expect(view.reason).toContain("after the read-only permission check passed");
    expect(view.reason).toContain(`HTTP ${status}, Binance code ${code}`);
    expect(view.reason).toContain(reason);
    expect(JSON.stringify(view)).not.toMatch(/sensitive|fixture_api|fixture_secret|signature=hidden/);
    expect(dispatch).toHaveBeenCalledTimes(2);
    if (code === -2015) {
      expect(egress).toHaveBeenCalledTimes(1);
      expect(view.connectivity).toMatchObject({ trigger: "binance-2015", egressIp: "203.0.113.10", issue: null,
        warning: expect.stringMatching(/possible Binance API key, credential, permission or IP allowlist mismatch/i) });
    } else {
      expect(egress).not.toHaveBeenCalled();
      expect(view.connectivity).toBeNull();
    }
  } finally { await account.close(); }
});

it("fails closed on invalid Spot account shape and distinguishes permission failures from product failures", async () => {
  let time = 1798010000000;
  let failPermissions = false;
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/apiRestrictions")) {
      return failPermissions ? Response.json({ code: -2015, msg: "sensitive detail" }, { status: 401 }) : Response.json(restrictions);
    }
    return Response.json({ ...spot, balances: [...spot.balances, { ...spot.balances[0] }] });
  });
  const egress = egressLookup();
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => time, egress);
  try {
    expect(await account.refresh("spot")).toMatchObject({ state: "unavailable", snapshot: null,
      reason: expect.stringContaining("returned account balances or position fields failed validation") });
    expect(egress).not.toHaveBeenCalled();
    failPermissions = true;
    time += 15_000;
    const view = await account.refresh("spot");
    expect(view.reason).toContain("Permission check: HTTP 401, Binance code -2015");
    expect(view.reason).not.toContain("sensitive detail");
    expect(dispatch).toHaveBeenCalledTimes(3);
    expect(egress).toHaveBeenCalledTimes(1);
    expect(view.connectivity).toMatchObject({ trigger: "binance-2015", egressIp: "203.0.113.10", issue: null });
    expect(JSON.stringify(view)).not.toMatch(/sensitive detail|fixture_api|fixture_secret/);
  } finally { await account.close(); }
});

it("fails closed on writer permissions, missing restrictions and unknown enabled capabilities before any balance read", async () => {
  let time = 1798010000000;
  let value: unknown = restrictions;
  const dispatch = vi.fn<typeof fetch>(async (input) => Response.json(String(input).includes("apiRestrictions") ? value : spot));
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => time);
  expect((await account.refresh("spot")).state).toBe("fresh");
  for (const variant of [{ ...restrictions, enableFutures: true }, { ...restrictions, permitsUniversalTransfer: true },
    { ...restrictions, enableWithdrawals: true }, { ...restrictions, enableOtherTrade: true }, { enableReading: true }]) {
    dispatch.mockClear();
    value = variant;
    time += 15_000;
    expect(await account.refresh("usdm")).toMatchObject({ state: "unavailable", snapshot: null, reason: expect.stringMatching(/verified as read-only/) });
    expect(dispatch).toHaveBeenCalledOnce();
    expect(account.view("spot").snapshot).toBeNull();
  }
  expect(takeBinanceReadOnlyAccount(options(), false, dispatch).view("spot").refreshEnabled).toBe(false);
  expect(takeBinanceReadOnlyAccount({ ARBIX_BINANCE_ACCOUNT_READ_ONLY: "1" }, true, dispatch).view("spot").reason).toMatch(/missing/);
  expect(() => takeBinanceReadOnlyAccount({ ...options(), ARBIX_SPOT_PAPER_AUTOMATION: "1" }, true, dispatch)).toThrow(/automation flags off/);
});

it("shows structured Spot commissions only for the requested symbol and keeps account defaults if the optional read fails", async () => {
  let time = 1798010000000;
  let responseSymbol = "BTCUSDT";
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/apiRestrictions")) return Response.json(restrictions);
    if (url.pathname === "/api/v3/account") return Response.json(spot);
    expect(url.pathname).toBe("/api/v3/account/commission");
    expect(url.searchParams.get("symbol")).toBe("BTCUSDT");
    return Response.json({ symbol: responseSymbol, standardCommission: spot.commissionRates,
      specialCommission: { maker: "0", taker: "0", buyer: "0", seller: "0" },
      taxCommission: { maker: "0.0001", taker: "0.0002", buyer: "0", seller: "0" },
      discount: { enabledForAccount: true, enabledForSymbol: false, discountAsset: "BNB", discount: "0.25" } });
  });
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => time);
  try {
    await expect(account.refresh("spot", "BTCUSDT&path=/api/v3/order")).rejects.toThrow(/USDT symbol/);
    expect(dispatch).not.toHaveBeenCalled();
    expect((await account.refresh("spot", "BTCUSDT")).snapshot?.commission).toMatchObject({ symbol: "BTCUSDT", tax: { taker: "0.0002" },
      discount: { asset: "BNB", rate: "0.25", enabledForSymbol: false } });
    time += 15_000;
    responseSymbol = "ETHUSDT";
    expect(await account.refresh("spot", "BTCUSDT")).toMatchObject({ state: "fresh", snapshot: { availableUsdt: "12.0001",
      commission: { symbol: null, discount: null }, notes: [expect.stringMatching(/Symbol commission unavailable/)] } });
  } finally { await account.close(); }
});

it("separates USDⓈ-M wallet, available USDT, positions, fees and bracket evidence from eligibility", async () => {
  let time = 1798010000000;
  let mode: boolean | undefined = false;
  let denied = false;
  const dispatch = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    expect(init?.method).toBe("GET");
    if (url.pathname.endsWith("/apiRestrictions")) return Response.json(restrictions);
    if (url.pathname === "/api/v3/account") return Response.json(spot);
    if (url.pathname === "/fapi/v3/account") return denied ? new Response("opaque", { status: 403 }) : Response.json(future);
    if (url.pathname.endsWith("/multiAssetsMargin")) return mode === undefined ? new Response(null, { status: 403 }) : Response.json({ multiAssetsMargin: mode });
    expect(url.searchParams.get("symbol")).toBe("ETHUSDT");
    if (url.pathname.endsWith("/commissionRate")) return Response.json({ symbol: "ETHUSDT", makerCommissionRate: "0.0002", takerCommissionRate: "0.0004" });
    expect(url.pathname).toBe("/fapi/v1/leverageBracket");
    return Response.json({ symbol: "ETHUSDT", notionalCoef: 1.5, brackets: [{ bracket: 1, initialLeverage: 20,
      notionalFloor: 0, notionalCap: 1000, maintMarginRatio: 0.005, cum: 0 }] });
  });
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => time);
  expect(await account.refresh("usdm", "ETHUSDT")).toMatchObject({ executionEligible: false, state: "fresh", snapshot: { product: "usdm",
    walletBalance: "190", availableMargin: "110", availableUsdt: "40", marginMode: "single-asset",
    assets: [{ asset: "USDT", total: "190", available: "40", initialMargin: "30" },
      { asset: "BTC", total: "0.000000000000000000000002", available: "0.000000000000000000000001", initialMargin: "0" }],
    positions: [{ symbol: "ETHUSDT", positionSide: "SHORT", positionAmount: "-0.2", initialMargin: "20" }],
    commission: { standard: { taker: "0.0004" } }, bracket: { notionalCoefficient: "1.5", tiers: [{ maxInitialLeverage: 20 }] } } });
  expect(dispatch).toHaveBeenCalledTimes(5);
  time += 15_000;
  mode = true;
  expect((await account.refresh("usdm")).snapshot?.availableUsdt).toBeNull();
  time += 15_000;
  mode = undefined;
  expect(await account.refresh("usdm")).toMatchObject({ state: "fresh", snapshot: { marginMode: "unknown", availableUsdt: null } });
  time += 15_000;
  await account.refresh("spot");
  time += 15_000;
  denied = true;
  expect(await account.refresh("usdm")).toMatchObject({ state: "stale", executionEligible: false });
  expect(account.availableUsdt("usdm")).toBeNull();
  expect(account.view("spot").state).toBe("fresh");
});

it("keeps fresh Futures balances when contract fee evidence is rate limited and skips the second contract lookup", async () => {
  let time = 1798010000000;
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/apiRestrictions")) return Response.json(restrictions);
    if (url.pathname === "/fapi/v3/account") return Response.json({ ...future, multiAssetsMargin: false });
    expect(url.pathname).toBe("/fapi/v1/commissionRate");
    expect(url.searchParams.get("symbol")).toBe("BTCUSDT");
    return Response.json({ code: -1003, msg: "do not display" }, { status: 429, headers: { "Retry-After": "45" } });
  });
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => time);
  try {
    expect(await account.refresh("usdm", "BTCUSDT")).toMatchObject({ state: "fresh", executionEligible: false, snapshot: {
      walletBalance: "190", commission: null, bracket: null, notes: [
        expect.stringContaining("HTTP 429, Binance code -1003"), expect.stringContaining("Lookup skipped"),
      ],
    } });
    time += 15_000;
    await expect(account.refresh("spot")).rejects.toThrow("Local account cooldown. Wait 30 seconds");
    expect(dispatch).toHaveBeenCalledTimes(3);
  } finally { await account.close(); }
});

it("exposes a paper-only standard estimate when Binance denies Futures commission without losing Spot or bracket reads", async () => {
  let time = 1798010000000;
  let denied = true;
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/apiRestrictions")) return Response.json(restrictions);
    if (url.pathname === "/api/v3/account") return Response.json(spot);
    if (url.pathname === "/fapi/v3/account") return Response.json({ ...future, multiAssetsMargin: false });
    if (url.pathname === "/fapi/v1/commissionRate") {
      return denied ? Response.json({ code: -2015, msg: "discard this" }, { status: 401 }) :
        Response.json({ symbol: "BTCUSDT", makerCommissionRate: "0.0002", takerCommissionRate: "0.0004" });
    }
    return Response.json({ symbol: "BTCUSDT", brackets: [{ bracket: 1, initialLeverage: 20,
      notionalFloor: 0, notionalCap: 1000, maintMarginRatio: 0.005, cum: 0 }] });
  });
  const egress = egressLookup();
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => time, egress);
  const fees = loadFuturesFees("standard-estimate", (symbol) => account.futuresFee(symbol, time));
  const app = buildApiApp(undefined, undefined, undefined, undefined, undefined, undefined, undefined, account, fees);
  const headers = { host: "127.0.0.1:5173", origin: "http://127.0.0.1:5173", "content-type": "application/json", "x-arbix-account": "read-only" };
  const request = { method: "POST" as const, url: "/terminal/binance-account/usdm/refresh", headers, payload: { symbol: "BTCUSDT" } };
  const clock = vi.spyOn(Date, "now").mockImplementation(() => time);
  try {
    await account.refresh("spot");
    time += 15_000;
    const fallback = (await app.inject(request)).json();
    expect(fallback).toMatchObject({ state: "fresh", executionEligible: false, snapshot: {
      commission: null, bracket: { symbol: "BTCUSDT" }, notes: [expect.stringContaining("HTTP 401, Binance code -2015")],
    }, futuresPaperFee: { kind: "standard-estimate", taker: "0.0005" },
      connectivity: { trigger: "binance-2015", egressIp: "203.0.113.10", issue: null } });
    expect(egress).toHaveBeenCalledTimes(1);
    expect(account.view("spot").snapshot?.commission).not.toBeNull();
    denied = false;
    time += 15_000;
    expect((await app.inject(request)).json()).toMatchObject({ snapshot: { commission: { symbol: "BTCUSDT" } },
      futuresPaperFee: { kind: "account-verified", taker: "0.0004" }, futuresFallbackFee: { kind: "standard-estimate", taker: "0.0005" } });
    expect(egress).toHaveBeenCalledTimes(1);
  } finally { clock.mockRestore(); await app.close(); }
});

it("rejects foreign Futures fee and leverage scope while preserving the account snapshot", async () => {
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/apiRestrictions")) return Response.json(restrictions);
    if (url.pathname === "/fapi/v3/account") return Response.json({ ...future, multiAssetsMargin: false });
    expect(url.searchParams.get("symbol")).toBe("BTCUSDT");
    return Response.json({ symbol: "ETHUSDT", makerCommissionRate: "0.0002", takerCommissionRate: "0.0004", brackets: [] });
  });
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch);
  try {
    expect(await account.refresh("usdm", "BTCUSDT")).toMatchObject({ state: "fresh", snapshot: {
      commission: null, bracket: null, notes: ["Futures symbol commission unavailable. Response failed validation.",
        "Futures symbol leverage brackets unavailable. Response failed validation."],
    } });
    expect(dispatch).toHaveBeenCalledTimes(4);
  } finally { await account.close(); }
});

it("scopes loopback account endpoints and never refreshes from reads, preview or browser cross-origin calls", async () => {
  const dispatch = vi.fn<typeof fetch>(async (url) => Response.json(String(url).includes("apiRestrictions") ? restrictions : spot));
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch);
  const app = buildApiApp(undefined, undefined, undefined, undefined, undefined, undefined, undefined, account);
  const headers = { host: "127.0.0.1:5173", origin: "http://127.0.0.1:5173", "content-type": "application/json", "x-arbix-account": "read-only" };
  try {
    expect((await app.inject({ url: "/terminal/binance-account/spot", headers: { ...headers, host: "remote.example" } })).statusCode).toBe(403);
    expect((await app.inject({ url: "/terminal/binance-account/spot", headers })).json().state).toBe("unavailable");
    const request = { method: "POST" as const, url: "/terminal/binance-account/spot/refresh", headers, payload: {} };
    expect((await app.inject({ ...request, headers: { ...headers, origin: "https://remote.example" } })).statusCode).toBe(403);
    expect((await app.inject({ ...request, payload: { path: "/api/v3/order" } })).statusCode).toBe(400);
    expect(dispatch).not.toHaveBeenCalled();
    const result = await app.inject(request);
    expect(result.headers["cache-control"]).toBe("no-store, private");
    expect(result.json().snapshot.availableUsdt).toBe("12.0001");
    expect((await app.inject({ url: "/terminal", headers })).body).not.toContain("12.0001");
    expect(dispatch).toHaveBeenCalledTimes(2);
    const preview = buildApiApp();
    try { expect((await preview.inject(request)).statusCode).toBe(409); } finally { await preview.close(); }
  } finally { await app.close(); }
});

it("checks the public egress IP only on explicit operator request and applies a local diagnostic cooldown", async () => {
  let time = 1798010000000;
  const dispatch = vi.fn<typeof fetch>(async () => { throw new Error("Signed transport must not run for the public lookup."); });
  const egress = egressLookup();
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => time, egress);
  try {
    expect(account.view("spot").connectivity).toBeNull();
    expect(egress).not.toHaveBeenCalled();
    const view = await account.diagnose("spot");
    expect(dispatch).not.toHaveBeenCalled();
    expect(egress).toHaveBeenCalledTimes(1);
    expect(view).toMatchObject({ state: "unavailable", executionEligible: false, connectivity: {
      trigger: "operator", egressIp: "203.0.113.10", checkedAt: time, issue: null,
      warning: expect.stringMatching(/possible Binance API key, credential, permission or IP allowlist mismatch/i) } });
    expect(view.connectivity?.warning).toMatch(/never changes Binance permissions or IP restrictions automatically/);
    expect(JSON.stringify(view)).not.toMatch(/fixture_api|fixture_secret|X-MBX-APIKEY|signature/);
    await expect(account.diagnose("usdm")).rejects.toThrow("Local connectivity cooldown. Wait 15 seconds");
    expect(egress).toHaveBeenCalledTimes(1);
    time += 15_000;
    expect((await account.diagnose("usdm")).connectivity).toMatchObject({ trigger: "operator", egressIp: "203.0.113.10",
      checkedAt: time });
    expect(egress).toHaveBeenCalledTimes(2);
    expect(dispatch).not.toHaveBeenCalled();
  } finally { await account.close(); }
});

it("triggers one egress diagnostic on structured -2015 rejection without retrying signed requests", async () => {
  let time = 1798010000000;
  const dispatch = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    expect(url.origin).toBe(url.pathname.startsWith("/api/") || url.pathname.startsWith("/sapi/") ?
      "https://api.binance.com" : "https://fapi.binance.com");
    if (url.pathname === "/sapi/v1/account/apiRestrictions") return Response.json(restrictions);
    if (url.pathname === "/fapi/v3/account") {
      return Response.json({ code: -2015, msg: `sensitive ${fakeKey} ${fakeSecret}` }, { status: 400 });
    }
    throw new Error("A signed TRADE endpoint was requested.");
  });
  const egress = egressLookup("2001:db8::10");
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => time, egress);
  try {
    const view = await account.refresh("usdm");
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(egress).toHaveBeenCalledTimes(1);
    expect(view).toMatchObject({ state: "unavailable", snapshot: null, executionEligible: false,
      reason: expect.stringContaining("HTTP 400, Binance code -2015"), connectivity: {
        trigger: "binance-2015", egressIp: "2001:db8::10", checkedAt: time, issue: null,
        warning: expect.stringMatching(/possible Binance API key, credential, permission or IP allowlist mismatch/i) } });
    expect(JSON.stringify(view)).not.toMatch(/fixture_api|fixture_secret|sensitive/);
    await expect(account.refresh("spot")).rejects.toThrow(/cooldown/);
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(egress).toHaveBeenCalledTimes(1);
  } finally { await account.close(); }
});

it.each([
  { name: "HTTP failure", lookup: async () => new Response(`sensitive ${fakeSecret}`, { status: 503 }),
    issue: "Public egress IP lookup returned HTTP 503." },
  { name: "invalid IP", lookup: async () => Response.json({ ip: `sensitive-${fakeKey}` }),
    issue: "Public egress IP response was not a valid IP address." },
  { name: "oversized response", lookup: async () => Response.json({ ip: "203.0.113.10", padding: "x".repeat(2000) }),
    issue: "Public egress IP response was unreadable or exceeded the response limit." },
  { name: "network failure", lookup: async () => { throw new Error(`sensitive ${fakeSecret}`); },
    issue: "Public egress IP lookup could not be sent." },
])("reports a sanitized public egress diagnostic failure for $name without blocking the account view", async ({ lookup, issue }) => {
  const dispatch = vi.fn<typeof fetch>(async (input) =>
    Response.json(new URL(String(input)).pathname.endsWith("apiRestrictions") ? restrictions : spot));
  const egress = vi.fn<typeof fetch>(lookup);
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => 1798010000000, egress);
  try {
    expect(await account.refresh("spot")).toMatchObject({ state: "fresh", connectivity: null });
    const view = await account.diagnose("spot");
    expect(egress).toHaveBeenCalledTimes(1);
    expect(view).toMatchObject({ state: "fresh", connectivity: { trigger: "operator", egressIp: null, issue,
      checkedAt: 1798010000000, warning: expect.stringMatching(/never changes Binance permissions or IP restrictions automatically/) } });
    expect(JSON.stringify(view)).not.toMatch(/sensitive|fixture_api|fixture_secret/);
  } finally { await account.close(); }
});

it("scopes the loopback connectivity diagnostic endpoint and returns only sanitized diagnostic metadata", async () => {
  const dispatch = vi.fn<typeof fetch>(async () => { throw new Error("Signed transport must not run for the diagnostic endpoint."); });
  const egress = egressLookup();
  const account = takeBinanceReadOnlyAccount(options(), true, dispatch, () => 1798010000000, egress);
  const app = buildApiApp(undefined, undefined, undefined, undefined, undefined, undefined, undefined, account);
  const headers = { host: "127.0.0.1:5173", origin: "http://127.0.0.1:5173", "content-type": "application/json", "x-arbix-account": "read-only" };
  const request = { method: "POST" as const, url: "/terminal/binance-account/spot/diagnostic", headers, payload: {} };
  try {
    expect((await app.inject({ ...request, headers: { ...headers, host: "remote.example" } })).statusCode).toBe(403);
    expect((await app.inject({ ...request, headers: { ...headers, origin: "https://remote.example" } })).statusCode).toBe(403);
    expect((await app.inject({ ...request, headers: { ...headers, "x-arbix-account": "write" } })).statusCode).toBe(403);
    expect((await app.inject({ ...request, headers: { ...headers, "content-type": "text/plain" }, payload: "{}" })).statusCode).toBe(403);
    expect((await app.inject({ ...request, payload: { path: "/api/v3/order" } })).statusCode).toBe(400);
    expect((await app.inject({ ...request, url: "/terminal/binance-account/other/diagnostic" })).statusCode).toBe(400);
    expect(dispatch).not.toHaveBeenCalled();
    expect(egress).not.toHaveBeenCalled();
    const result = await app.inject(request);
    expect(result.statusCode).toBe(200);
    expect(result.headers["cache-control"]).toBe("no-store, private");
    expect(result.json()).toMatchObject({ product: "spot", connectivity: { trigger: "operator", egressIp: "203.0.113.10",
      checkedAt: 1798010000000, issue: null,
      warning: expect.stringMatching(/possible Binance API key, credential, permission or IP allowlist mismatch/i) } });
    expect(dispatch).not.toHaveBeenCalled();
    expect(egress).toHaveBeenCalledTimes(1);
    const empty = buildApiApp();
    try { expect((await empty.inject(request)).statusCode).toBe(409); } finally { await empty.close(); }
  } finally { await app.close(); }
});
