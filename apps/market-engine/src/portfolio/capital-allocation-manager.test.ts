import { describe, expect, it } from "vitest";
import { CapitalAllocationManager } from "./capital-allocation-manager.js";
import { VirtualWallet } from "./virtual-wallet.js";

function reservation(amount = "10") {
  return {
    buyExchange: "binance" as const,
    sellExchange: "bybit" as const,
    amount,
    quoteAsset: "USDT",
    quantityAsset: "BTC",
    quantity: "1",
  };
}

describe("CapitalAllocationManager", () => {
  it("enforces the global capital cap", () => {
    const manager = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "30", bybit: "20" },
    });
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
      bybit: { BTC: "2" },
    });

    expect(manager.reserve(reservation("20"), wallet).allowed).toBe(true);
    expect(manager.reserve(reservation("10"), wallet).allowed).toBe(false);
  });

  it("enforces per-exchange caps", () => {
    const manager = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "10", bybit: "10" },
    });
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
      bybit: { BTC: "2" },
    });

    expect(manager.reserve(reservation("10"), wallet).allowed).toBe(true);
    expect(manager.reserve(reservation("1"), wallet).allowed).toBe(false);
  });

  it("rejects combined exchange allocations above the global cap", () => {
    expect(() => new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "30", bybit: "30" },
    })).toThrow("Combined exchange allocations exceed the global capital cap.");

    const manager = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "20", bybit: "20" },
    });
    expect(() => manager.updateConfig({
      exchangeAllocations: { binance: "40" },
    })).toThrow("Combined exchange allocations exceed the global capital cap.");
  });

  it("rejects insufficient wallet balance", () => {
    const manager = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "30", bybit: "20" },
    });
    const wallet = new VirtualWallet({
      binance: { USDT: "5" },
      bybit: { BTC: "2" },
    });
    expect(manager.reserve(reservation("10"), wallet)).toEqual({
      allowed: false,
      reason: "Insufficient available USDT balance on binance.",
    });
  });

  it("supports safe configuration updates and rejects invalid or missing limits", () => {
    const manager = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "20", bybit: "20" },
    });
    expect(manager.updateConfig({
      globalMaxCapitalAllocation: "40",
      exchangeAllocations: { binance: "20", bybit: "10", okx: "10" },
    }).globalMaxCapitalAllocation).toBe("40");
    expect(() => manager.updateConfig({})).toThrow("Capital configuration update is empty.");
    expect(() => manager.updateConfig({ globalMaxCapitalAllocation: "-1" })).toThrow();
    expect(() => new CapitalAllocationManager({
      globalMaxCapitalAllocation: "NaN",
    })).toThrow();
  });

  it("rejects concurrent reservation attempts atomically", () => {
    const manager = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "20",
      exchangeAllocations: { binance: "10", bybit: "10" },
    });
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
      bybit: { BTC: "2" },
    });

    const results = [
      manager.reserve(reservation("10"), wallet),
      manager.reserve(reservation("10"), wallet),
    ];
    expect(results.filter((result) => result.allowed)).toHaveLength(1);
  });
});
