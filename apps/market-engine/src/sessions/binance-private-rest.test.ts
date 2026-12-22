import { createHmac, createSecretKey } from "node:crypto";
import { expect, it, vi } from "vitest";
import { binancePrivateRest, isolatedFuturesQuantity, readBinancePrivateSnapshot, reconcileTrades, walletRows } from "./binance-private-rest.js";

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
  const fill = { id: 2, orderId: 12, side: "SELL", qty: "0.05", commission: "0.001" };
  expect(reconcileTrades("usdm", [fill, { ...fill, id: 3, orderId: 13, side: "BUY", qty: "0.01" }],
    "12", new Set(["13"]), "ETH", "SELL").quantity).toBe("0.04");
  expect(() => reconcileTrades("usdm", [fill, fill], "12", new Set(), "ETH", "SELL")).toThrow(/duplicate/);
  expect(() => reconcileTrades("usdm", [{ ...fill, orderId: 2 ** 55 }], "12", new Set(), "ETH", "SELL")).toThrow(/Lossy/);
});
