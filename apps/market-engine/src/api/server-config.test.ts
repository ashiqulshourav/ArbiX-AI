import { describe, expect, it } from "vitest";
import { buildApiApp } from "./app.js";
import { assertTerminalProductEnvironment, DEFAULT_API_HOST, resolveApiHost, resolveMarketSymbols } from "./server-config.js";

describe("API server binding", () => {
  it("defaults to IPv4 loopback", () => {
    expect(resolveApiHost(undefined)).toBe("127.0.0.1");
    expect(DEFAULT_API_HOST).toBe("127.0.0.1");
  });

  it.each(["127.0.0.1", "::1"])("allows loopback host %s", (host) => {
    expect(resolveApiHost(host)).toBe(host);
  });

  it.each(["0.0.0.0", "::", "192.168.1.10", "localhost"])(
    "rejects non-literal loopback host %s",
    (host) => {
      expect(() => resolveApiHost(host)).toThrow("API_HOST must be set");
    },
  );

  it("binds the default API address only to IPv4 loopback", async () => {
    const app = buildApiApp();
    try {
      await app.listen({ port: 0, host: resolveApiHost(undefined) });
      const address = app.server.address();
      expect(typeof address).not.toBe("string");
      if (!address || typeof address === "string") throw new Error("Expected an IP socket address.");
      expect(address.address).toBe("127.0.0.1");
    } finally {
      await app.close();
    }
  });
});

describe("local market workload configuration", () => {
  it("preserves the default universe or normalizes an explicit allowlist", () => {
    expect(resolveMarketSymbols(undefined)).toBeUndefined();
    expect(resolveMarketSymbols(" btc ,ETH ")).toEqual(["BTC", "ETH"]);
  });

  it.each(["", "BTC,", "BTC,btc", "BTC/USDT", Array.from({ length: 16 }, (_, index) => `T${index}`).join(",")])(
    "rejects malformed or excessive input %s", (value) => {
      expect(() => resolveMarketSymbols(value)).toThrow(/ARBIX_MARKET_SYMBOLS/);
    },
  );
});

it("refuses archived trading configuration and live opt-in before canonical startup", () => {
  for (const env of [{ ARBIX_PAPER_03_PAIR: "ETH/USDT" }, { ARBIX_ENABLE_GATE_PUBLIC_SPOT: "1" }, { ARBIX_SOAK_API_PORT: "5175" },
    { ARBIX_DATABASE_PATH: "old-ledger.sqlite" }, { ARBIX_LIVE_TRADING: "1" }]) {
    expect(() => assertTerminalProductEnvironment(env)).toThrow();
  }
  expect(() => assertTerminalProductEnvironment({ ARBIX_LIVE_TRADING: "0" })).not.toThrow();
});
