import { afterEach, describe, expect, it } from "vitest";
import { orderBookManager } from "../../orderbook/multi-coin-orderbook-manager.js";
import { OkxOrderBookClient } from "./okx-orderbook-client.js";

describe("OkxOrderBookClient", () => {
  let client: OkxOrderBookClient | undefined;

  afterEach(async () => {
    await client?.stop();
    client = undefined;
    orderBookManager.clear();
  });

  it("should register multiple OKX order books", () => {
    client = new OkxOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTC-USDT" },
      { symbol: "ETH/USDT", exchangeSymbol: "ETH-USDT" },
    ]);

    expect(orderBookManager.getCount()).toBe(2);
    expect(orderBookManager.get("okx", "BTC/USDT")).toBeDefined();
    expect(orderBookManager.get("okx", "ETH/USDT")).toBeDefined();
  });

  it("should keep different symbols in separate order books", () => {
    client = new OkxOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTC-USDT" },
      { symbol: "ETH/USDT", exchangeSymbol: "ETH-USDT" },
    ]);

    const btc = orderBookManager.get("okx", "BTC/USDT");
    const eth = orderBookManager.get("okx", "ETH/USDT");

    expect(btc).toBeDefined();
    expect(eth).toBeDefined();
    expect(btc).not.toBe(eth);
  });

  it("should reject an empty configuration", () => {
    expect(() => new OkxOrderBookClient([])).toThrow(
      "At least one OKX symbol is required",
    );
  });

  it("should reject duplicate symbols in configuration", () => {
    expect(
      () =>
        new OkxOrderBookClient([
          { symbol: "BTC/USDT", exchangeSymbol: "BTC-USDT" },
          { symbol: "BTC/USDT", exchangeSymbol: "BTC-USDT" },
        ]),
    ).toThrow("Duplicate symbol: BTC/USDT");
  });

  it("should remove registered books when stopped", async () => {
    client = new OkxOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTC-USDT" },
    ]);

    expect(orderBookManager.getCount()).toBe(1);

    await client.stop();

    expect(orderBookManager.getCount()).toBe(0);
  });
});
