import { afterEach, describe, expect, it } from "vitest";
import { orderBookManager } from "../../orderbook/multi-coin-orderbook-manager.js";
import { BinanceOrderBookClient } from "./binance-orderbook-client.js";

describe("BinanceOrderBookClient", () => {
  let client: BinanceOrderBookClient | undefined;

  afterEach(async () => {
    await client?.stop();
    client = undefined;
    orderBookManager.clear();
  });

  it("should register multiple Binance order books", () => {
    client = new BinanceOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
      { symbol: "ETH/USDT", exchangeSymbol: "ETHUSDT" },
    ]);

    expect(orderBookManager.getCount()).toBe(2);
    expect(orderBookManager.get("binance", "BTC/USDT")).toBeDefined();
    expect(orderBookManager.get("binance", "ETH/USDT")).toBeDefined();
  });

  it("should keep different symbols in separate order books", () => {
    client = new BinanceOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
      { symbol: "ETH/USDT", exchangeSymbol: "ETHUSDT" },
    ]);

    const btc = orderBookManager.get("binance", "BTC/USDT");
    const eth = orderBookManager.get("binance", "ETH/USDT");

    expect(btc).toBeDefined();
    expect(eth).toBeDefined();
    expect(btc).not.toBe(eth);
  });

  it("should reject an empty configuration", () => {
    expect(() => new BinanceOrderBookClient([])).toThrow(
      "At least one Binance symbol is required",
    );
  });

  it("should reject duplicate symbols in configuration", () => {
    expect(
      () =>
        new BinanceOrderBookClient([
          { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
          { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
        ]),
    ).toThrow("Duplicate symbol: BTC/USDT");
  });

  it("should remove registered books when stopped", async () => {
    client = new BinanceOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
    ]);

    expect(orderBookManager.getCount()).toBe(1);

    await client.stop();

    expect(orderBookManager.getCount()).toBe(0);
  });
});
