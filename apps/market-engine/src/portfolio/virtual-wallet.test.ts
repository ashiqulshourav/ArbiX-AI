import { describe, expect, it } from "vitest";
import { VirtualWallet } from "./virtual-wallet.js";

describe("VirtualWallet", () => {
  it("initializes exchange balances", () => {
    const wallet = new VirtualWallet({
      binance: {
        USDT: "1000",
        BTC: "0.5",
      },
    });

    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("binance", "BTC")).toBe("0.5");
  });

  it("returns zero for an unknown balance", () => {
    const wallet = new VirtualWallet();

    expect(wallet.getBalance("binance", "USDT")).toBe("0");
  });

  it("keeps exchange balances separate", () => {
    const wallet = new VirtualWallet({
      binance: { USDT: "1000" },
      bybit: { USDT: "500" },
    });

    expect(wallet.getBalance("binance", "USDT")).toBe("1000");
    expect(wallet.getBalance("bybit", "USDT")).toBe("500");
  });

  it("deposits an asset", () => {
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
    });

    const balance = wallet.deposit("binance", "USDT", "50");

    expect(balance).toBe("150");
    expect(wallet.getBalance("binance", "USDT")).toBe("150");
  });

  it("withdraws an asset", () => {
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
    });

    const balance = wallet.withdraw("binance", "USDT", "30");

    expect(balance).toBe("70");
  });

  it("does not allow withdrawal beyond available balance", () => {
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
    });

    expect(() => wallet.withdraw("binance", "USDT", "101")).toThrow(
      "Insufficient USDT balance on binance",
    );

    expect(wallet.getBalance("binance", "USDT")).toBe("100");
  });

  it("rejects zero and negative transaction amounts", () => {
    const wallet = new VirtualWallet();

    expect(() => wallet.deposit("binance", "USDT", "0")).toThrow(
      "Amount must be greater than zero",
    );

    expect(() => wallet.deposit("binance", "USDT", "-10")).toThrow(
      "Amount must be greater than zero",
    );
  });

  it("rejects invalid amounts", () => {
    const wallet = new VirtualWallet();

    expect(() => wallet.deposit("binance", "USDT", "invalid")).toThrow(
      "Invalid amount: invalid",
    );
  });

  it("normalizes asset names", () => {
    const wallet = new VirtualWallet();

    wallet.deposit("binance", "usdt", "100");

    expect(wallet.getBalance("binance", "USDT")).toBe("100");
  });

  it("returns all balances for an exchange", () => {
    const wallet = new VirtualWallet({
      binance: {
        USDT: "1000",
        BTC: "0.5",
      },
    });

    expect(wallet.getExchangeBalances("binance")).toEqual({
      USDT: "1000",
      BTC: "0.5",
    });
  });

  it("rejects negative initial balances", () => {
    expect(
      () =>
        new VirtualWallet({
          binance: { USDT: "-100" },
        }),
    ).toThrow("Initial balance cannot be negative");
  });

  it("records successful deposits and withdrawals", () => {
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
    });

    wallet.deposit("binance", "USDT", "50");
    wallet.withdraw("binance", "USDT", "30");

    const transactions = wallet.getTransactions();

    expect(transactions).toHaveLength(2);

    expect(transactions[0]).toMatchObject({
      id: "tx-1",
      exchange: "binance",
      asset: "USDT",
      type: "deposit",
      amount: "50",
      balanceAfter: "150",
    });

    expect(transactions[1]).toMatchObject({
      id: "tx-2",
      exchange: "binance",
      asset: "USDT",
      type: "withdrawal",
      amount: "30",
      balanceAfter: "120",
    });

    expect(transactions[0].timestamp).toBeGreaterThan(0);
  });

  it("does not record failed transactions", () => {
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
    });

    expect(() => wallet.withdraw("binance", "USDT", "200")).toThrow();

    expect(wallet.getTransactions()).toHaveLength(0);
  });

  it("filters transaction history by exchange", () => {
    const wallet = new VirtualWallet();

    wallet.deposit("binance", "USDT", "100");
    wallet.deposit("bybit", "USDT", "200");

    expect(wallet.getTransactions("binance")).toHaveLength(1);
    expect(wallet.getTransactions("bybit")).toHaveLength(1);
  });

  it("does not allow returned transaction records to mutate internal history", () => {
    const wallet = new VirtualWallet();

    wallet.deposit("binance", "USDT", "100");

    const transactions = wallet.getTransactions();

    Object.assign(transactions[0], {
      amount: "999999",
    });

    expect(wallet.getTransactions()[0].amount).toBe("100");
  });

  it("records precise decimal balance changes", () => {
    const wallet = new VirtualWallet();

    wallet.deposit("binance", "BTC", "0.1");
    wallet.deposit("binance", "BTC", "0.2");

    expect(wallet.getBalance("binance", "BTC")).toBe("0.3");
    expect(wallet.getTransactions()[1].balanceAfter).toBe("0.3");
  });

  it("summarizes balances per exchange and aggregates asset quantities", () => {
    const wallet = new VirtualWallet({
      binance: {
        BTC: "0.1",
        USDT: "100",
      },
      bybit: {
        BTC: "0.2",
        ETH: "1.5",
        USDT: "50",
      },
      okx: {
        ETH: "0.5",
      },
    });

    expect(wallet.getPortfolioSummary()).toEqual({
      exchanges: {
        binance: {
          BTC: "0.1",
          USDT: "100",
        },
        bybit: {
          BTC: "0.2",
          ETH: "1.5",
          USDT: "50",
        },
        okx: {
          ETH: "0.5",
        },
      },
      totalBalances: {
        BTC: "0.3",
        USDT: "150",
        ETH: "2",
      },
    });
  });

  it("returns an empty summary for an empty wallet", () => {
    const wallet = new VirtualWallet();

    expect(wallet.getPortfolioSummary()).toEqual({
      exchanges: {},
      totalBalances: {},
    });
  });

  it("does not expose internal balances through portfolio summary", () => {
    const wallet = new VirtualWallet({
      binance: {
        BTC: "0.5",
      },
    });

    const summary = wallet.getPortfolioSummary();

    summary.exchanges.binance!.BTC = "999";
    summary.totalBalances.BTC = "999";

    expect(wallet.getPortfolioSummary()).toEqual({
      exchanges: {
        binance: {
          BTC: "0.5",
        },
      },
      totalBalances: {
        BTC: "0.5",
      },
    });
  });

  it("executes a batch and records all transactions", () => {
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
      bybit: { BTC: "2" },
    });

    wallet.executeBatch([
      {
        exchange: "binance",
        asset: "USDT",
        type: "withdrawal",
        amount: "10",
      },
      {
        exchange: "binance",
        asset: "BTC",
        type: "deposit",
        amount: "0.1",
      },
      {
        exchange: "bybit",
        asset: "BTC",
        type: "withdrawal",
        amount: "0.5",
      },
      {
        exchange: "bybit",
        asset: "USDT",
        type: "deposit",
        amount: "20",
      },
    ]);

    expect(wallet.getBalance("binance", "USDT")).toBe("90");
    expect(wallet.getBalance("binance", "BTC")).toBe("0.1");
    expect(wallet.getBalance("bybit", "BTC")).toBe("1.5");
    expect(wallet.getBalance("bybit", "USDT")).toBe("20");

    const transactions = wallet.getTransactions();

    expect(transactions).toHaveLength(4);
    expect(transactions.map((tx) => tx.id)).toEqual([
      "tx-1",
      "tx-2",
      "tx-3",
      "tx-4",
    ]);
  });

  it("does not modify balances or history when a batch operation fails", () => {
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
      bybit: { BTC: "0.4" },
    });

    expect(() =>
      wallet.executeBatch([
        {
          exchange: "binance",
          asset: "USDT",
          type: "withdrawal",
          amount: "10",
        },
        {
          exchange: "bybit",
          asset: "BTC",
          type: "withdrawal",
          amount: "1",
        },
      ]),
    ).toThrow("Insufficient BTC balance on bybit");

    expect(wallet.getBalance("binance", "USDT")).toBe("100");
    expect(wallet.getBalance("bybit", "BTC")).toBe("0.4");
    expect(wallet.getTransactions()).toHaveLength(0);
  });

  it("rejects an empty batch without modifying wallet state", () => {
    const wallet = new VirtualWallet({
      binance: { USDT: "100" },
    });

    expect(() => wallet.executeBatch([])).toThrow(
      "Batch must contain at least one operation",
    );

    expect(wallet.getBalance("binance", "USDT")).toBe("100");
    expect(wallet.getTransactions()).toHaveLength(0);
  });
});
