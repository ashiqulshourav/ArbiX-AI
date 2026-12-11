import { afterEach, describe, expect, it } from "vitest";
import { orderBookManager } from "../../orderbook/multi-coin-orderbook-manager.js";
import { BybitOrderBookClient } from "./bybit-orderbook-client.js";

describe("BybitOrderBookClient", () => {
  let client: BybitOrderBookClient | undefined;

  afterEach(async () => {
    await client?.stop();
    client = undefined;
    orderBookManager.clear();
  });

  it("should register multiple Bybit order books", () => {
    client = new BybitOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
      { symbol: "ETH/USDT", exchangeSymbol: "ETHUSDT" },
    ]);

    expect(orderBookManager.getCount()).toBe(2);
    expect(orderBookManager.get("bybit", "BTC/USDT")).toBeDefined();
    expect(orderBookManager.get("bybit", "ETH/USDT")).toBeDefined();
  });

  it("should keep different symbols in separate order books", () => {
    client = new BybitOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
      { symbol: "ETH/USDT", exchangeSymbol: "ETHUSDT" },
    ]);

    const btc = orderBookManager.get("bybit", "BTC/USDT");
    const eth = orderBookManager.get("bybit", "ETH/USDT");

    expect(btc).toBeDefined();
    expect(eth).toBeDefined();
    expect(btc).not.toBe(eth);
  });

  it("should reject an empty configuration", () => {
    expect(() => new BybitOrderBookClient([])).toThrow(
      "At least one Bybit symbol is required",
    );
  });

  it("should reject duplicate symbols in configuration", () => {
    expect(
      () =>
        new BybitOrderBookClient([
          { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
          { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
        ]),
    ).toThrow("Duplicate symbol: BTC/USDT");
  });

  it("should remove registered books when stopped", async () => {
    client = new BybitOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
    ]);

    expect(orderBookManager.getCount()).toBe(1);

    await client.stop();

    expect(orderBookManager.getCount()).toBe(0);
  });
});
