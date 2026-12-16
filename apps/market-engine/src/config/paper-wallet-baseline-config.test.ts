import { describe, expect, it } from "vitest";
import {
  loadPaperWalletBaselineFromEnvironment,
  PAPER_WALLET_BASELINE_ENV,
} from "./paper-wallet-baseline-config.js";

function load(raw: string) {
  return loadPaperWalletBaselineFromEnvironment({ [PAPER_WALLET_BASELINE_ENV]: raw });
}

describe("paper wallet baseline environment configuration", () => {
  it("distinguishes omission from an explicit empty array", () => {
    expect(loadPaperWalletBaselineFromEnvironment({})).toBeUndefined();
    expect(load("[]")).toEqual({});
  });

  it("normalizes and sorts inventory without converting decimals to JavaScript numbers", () => {
    const entries = [
      { exchange: "okx", asset: "1000sats", balance: "0.00000000000000001234567890123456789" },
      { exchange: "bybit", asset: "BTC", balance: "2.0" },
      { exchange: "binance", asset: "  btc  ", balance: " +1.2345678901234567890 " },
      { exchange: "binance", asset: "usdt", balance: "0e3" },
    ];
    const balances = load(JSON.stringify(entries));
    expect(balances).toEqual({
      binance: { BTC: "1.234567890123456789", USDT: "0" },
      bybit: { BTC: "2" },
      okx: { "1000SATS": "1.234567890123456789e-17" },
    });
    expect(JSON.stringify(balances)).toBe(JSON.stringify(load(JSON.stringify(entries.reverse()))));
  });

  it.each([
    ["", /Set it to a JSON array/],
    ["  ", /Set it to a JSON array/],
    ["[", /Expected valid JSON/],
    ["{}", /Expected a JSON array/],
    ["null", /Expected a JSON array/],
    ["[null]", /must contain exchange, asset, and balance/],
    ['[{"exchange":"binance","asset":"BTC"}]', /must contain exchange, asset, and balance/],
    ['[{"exchange":"binance","asset":"BTC","balance":"1","extra":true}]', /must contain exchange, asset, and balance/],
    ['[{"exchange":"kraken","asset":"BTC","balance":"1"}]', /unsupported exchange/],
    ['[{"exchange":"Binance","asset":"BTC","balance":"1"}]', /unsupported exchange/],
  ])("rejects malformed configuration %j", (raw, expected) => {
    expect(() => load(raw)).toThrow(expected);
  });

  it.each(["", "BTC/USDT", "US DT", "K", "012345678901234567890123456789012"])(
    "rejects invalid asset symbol %j",
    (asset) => {
      expect(() => load(JSON.stringify([{ exchange: "bybit", asset, balance: "1" }]))).toThrow(/invalid asset symbol/);
    },
  );

  it.each(["BTC", " btc "])("rejects duplicate exchange/asset key %j", (asset) => {
    expect(() => load(JSON.stringify([
      { exchange: "binance", asset: "BTC", balance: "1" },
      { exchange: "binance", asset, balance: "2" },
    ]))).toThrow(/Duplicate configured initial balance for binance:BTC/);
  });

  it.each([1, null, "", "-0.01", "NaN", "Infinity", "0x10", "1_000", "1e9000000000000001", "1e-9000000000000001"])(
    "rejects invalid decimal balance %j",
    (balance) => {
      expect(() => load(JSON.stringify([{ exchange: "okx", asset: "ETH", balance }]))).toThrow(/Initial balance for okx:ETH/);
    },
  );
});
