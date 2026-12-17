import { Decimal } from "decimal.js";
import type { ExchangeId } from "../market/market-discovery.js";

export type ExchangeBalances = Record<string, string>;

export type InitialWalletBalances = Partial<
  Record<ExchangeId, ExchangeBalances>
>;

export interface WalletTransaction {
  readonly id: string;
  readonly exchange: ExchangeId;
  readonly asset: string;
  readonly type: "deposit" | "withdrawal";
  readonly amount: string;
  readonly balanceAfter: string;
  readonly timestamp: number;
}

export interface WalletBatchOperation {
  readonly exchange: ExchangeId;
  readonly asset: string;
  readonly type: "deposit" | "withdrawal";
  readonly amount: string;
}

export interface WalletBalanceChange {
  readonly exchange: ExchangeId;
  readonly asset: string;
  readonly balanceBefore: string;
  readonly balanceAfter: string;
}

export interface WalletBatchPlan {
  readonly transactions: readonly WalletTransaction[];
  readonly balanceChanges: readonly WalletBalanceChange[];
}

export interface PortfolioSummary {
  exchanges: Partial<Record<ExchangeId, ExchangeBalances>>;
  totalBalances: ExchangeBalances;
}

export class VirtualWallet {
  private readonly balances = new Map<ExchangeId, Map<string, Decimal>>();

  private readonly transactions: WalletTransaction[] = [];
  private nextTransactionId = 1;

  constructor(initialBalances: InitialWalletBalances = {}) {
    for (const [exchange, assets] of Object.entries(initialBalances)) {
      if (!assets) continue;

      const exchangeId = exchange as ExchangeId;
      const exchangeBalances = new Map<string, Decimal>();

      for (const [asset, amount] of Object.entries(assets)) {
        const normalizedAsset = this.normalizeAsset(asset);
        const balance = this.parseAmount(amount);

        if (balance.lt(0)) {
          throw new Error("Initial balance cannot be negative");
        }

        exchangeBalances.set(normalizedAsset, balance);
      }

      this.balances.set(exchangeId, exchangeBalances);
    }
  }

  getBalance(exchange: ExchangeId, asset: string): string {
    const normalizedAsset = this.normalizeAsset(asset);

    return this.balances.get(exchange)?.get(normalizedAsset)?.toString() ?? "0";
  }

  getExchangeBalances(exchange: ExchangeId): ExchangeBalances {
    const exchangeBalances = this.balances.get(exchange);
    const result: ExchangeBalances = {};

    if (!exchangeBalances) return result;

    for (const [asset, balance] of exchangeBalances) {
      result[asset] = balance.toString();
    }

    return result;
  }

  getPortfolioSummary(): PortfolioSummary {
    const exchanges: Partial<Record<ExchangeId, ExchangeBalances>> = {};
    const totals = new Map<string, Decimal>();

    for (const [exchange, balances] of this.balances) {
      const exchangeBalances: ExchangeBalances = {};

      for (const [asset, amount] of balances) {
        exchangeBalances[asset] = amount.toString();

        const currentTotal = totals.get(asset) ?? new Decimal(0);
        totals.set(asset, currentTotal.plus(amount));
      }

      exchanges[exchange] = exchangeBalances;
    }

    const totalBalances: ExchangeBalances = {};

    for (const [asset, amount] of totals) {
      totalBalances[asset] = amount.toString();
    }

    return {
      exchanges,
      totalBalances,
    };
  }

  getTransactions(exchange?: ExchangeId): WalletTransaction[] {
    return this.transactions
      .filter(
        (transaction) =>
          exchange === undefined || transaction.exchange === exchange,
      )
      .map((transaction) => ({ ...transaction }));
  }

  restorePersistentState(
    balances: readonly { exchange: ExchangeId; asset: string; balance: string }[],
    transactions: readonly WalletTransaction[],
  ): void {
    if (this.transactions.length > 0) {
      throw new Error("Cannot hydrate a wallet after transactions have been applied.");
    }
    const restoredBalances = new Map<string, Decimal>();
    for (const item of balances) {
      const asset = this.normalizeAsset(item.asset);
      const key = `${item.exchange}:${asset}`;
      const balance = this.parseAmount(item.balance);
      if (balance.isNegative() || restoredBalances.has(key)) {
        throw new Error(`Invalid or duplicate persisted wallet balance for ${key}.`);
      }
      restoredBalances.set(key, balance);
    }
    const restoredTransactions: WalletTransaction[] = [];
    const transactionIds = new Set<string>();
    let highestLocalId = 0;
    for (const item of transactions) {
      const amount = this.parsePositiveAmount(item.amount);
      const balanceAfter = this.parseAmount(item.balanceAfter);
      if (balanceAfter.isNegative() || transactionIds.has(item.id) ||
          (item.type !== "deposit" && item.type !== "withdrawal")) {
        throw new Error(`Invalid persisted wallet transaction ${item.id}.`);
      }
      transactionIds.add(item.id);
      const localId = /^tx-(\d+)$/.exec(item.id);
      if (localId) highestLocalId = Math.max(highestLocalId, Number(localId[1]));
      restoredTransactions.push(Object.freeze({
        ...item,
        asset: this.normalizeAsset(item.asset),
        amount: amount.toString(),
        balanceAfter: balanceAfter.toString(),
      }));
    }
    for (const [exchangeAsset, balance] of restoredBalances) {
      const separator = exchangeAsset.indexOf(":");
      const exchange = exchangeAsset.slice(0, separator) as ExchangeId;
      const asset = exchangeAsset.slice(separator + 1);
      this.getOrCreateExchange(exchange).set(asset, balance);
    }
    this.transactions.push(...restoredTransactions);
    this.nextTransactionId = highestLocalId + 1;
  }

  executeBatch(operations: readonly WalletBatchOperation[]): void {
    this.executeBatchWithCommit(operations, () => {});
  }

  executeBatchWithCommit(
    operations: readonly WalletBatchOperation[],
    beforeMemoryCommit: (plan: WalletBatchPlan) => readonly string[] | void,
  ): void {
    if (!Array.isArray(operations) || operations.length === 0) {
      throw new Error("Batch must contain at least one operation");
    }

    const stagedBalances = new Map<ExchangeId, Map<string, Decimal>>();
    const balancesBefore = new Map<string, WalletBalanceChange>();
    const pendingTransactions: WalletTransaction[] = [];
    let transactionId = this.nextTransactionId;

    for (const operation of operations) {
      const { exchange, type } = operation;
      const asset = this.normalizeAsset(operation.asset);
      const amount = this.parsePositiveAmount(operation.amount);

      if (type !== "deposit" && type !== "withdrawal") {
        throw new Error("Invalid transaction type");
      }

      let exchangeBalances = stagedBalances.get(exchange);

      if (!exchangeBalances) {
        exchangeBalances = new Map<string, Decimal>();
        stagedBalances.set(exchange, exchangeBalances);
      }

      const currentBalance =
        exchangeBalances.get(asset) ??
        this.balances.get(exchange)?.get(asset) ??
        new Decimal(0);
      const balanceKey = `${exchange}:${asset}`;
      if (!balancesBefore.has(balanceKey)) {
        balancesBefore.set(balanceKey, {
          exchange,
          asset,
          balanceBefore: currentBalance.toString(),
          balanceAfter: currentBalance.toString(),
        });
      }

      const updatedBalance =
        type === "deposit"
          ? currentBalance.plus(amount)
          : currentBalance.minus(amount);

      if (updatedBalance.lt(0)) {
        throw new Error(`Insufficient ${asset} balance on ${exchange}`);
      }

      exchangeBalances.set(asset, updatedBalance);

      pendingTransactions.push(
        Object.freeze({
          id: `tx-${transactionId++}`,
          exchange,
          asset,
          type,
          amount: amount.toString(),
          balanceAfter: updatedBalance.toString(),
          timestamp: Date.now(),
        }),
      );
    }

    const balanceChanges = [...balancesBefore.values()].map((change) => ({
      ...change,
      balanceAfter: stagedBalances.get(change.exchange)!.get(change.asset)!.toString(),
    }));
    const committedIds = beforeMemoryCommit({
      transactions: pendingTransactions.map((transaction) => ({ ...transaction })),
      balanceChanges,
    });
    const committedTransactions = committedIds
      ? pendingTransactions.map((transaction, index) => Object.freeze({ ...transaction, id: committedIds[index]! }))
      : pendingTransactions;

    for (const [exchange, assets] of stagedBalances) {
      const exchangeBalances = this.getOrCreateExchange(exchange);

      for (const [asset, balance] of assets) {
        exchangeBalances.set(asset, balance);
      }
    }

    this.transactions.push(...committedTransactions);
    this.nextTransactionId = transactionId;
  }

  deposit(exchange: ExchangeId, asset: string, amount: string): string {
    const normalizedAsset = this.normalizeAsset(asset);
    const depositAmount = this.parsePositiveAmount(amount);

    const exchangeBalances = this.getOrCreateExchange(exchange);
    const currentBalance =
      exchangeBalances.get(normalizedAsset) ?? new Decimal(0);

    const updatedBalance = currentBalance.plus(depositAmount);

    exchangeBalances.set(normalizedAsset, updatedBalance);

    this.recordTransaction(
      exchange,
      normalizedAsset,
      "deposit",
      depositAmount,
      updatedBalance,
    );

    return updatedBalance.toString();
  }

  withdraw(exchange: ExchangeId, asset: string, amount: string): string {
    const normalizedAsset = this.normalizeAsset(asset);
    const withdrawalAmount = this.parsePositiveAmount(amount);

    const exchangeBalances = this.getOrCreateExchange(exchange);
    const currentBalance =
      exchangeBalances.get(normalizedAsset) ?? new Decimal(0);

    if (currentBalance.lt(withdrawalAmount)) {
      throw new Error(`Insufficient ${normalizedAsset} balance on ${exchange}`);
    }

    const updatedBalance = currentBalance.minus(withdrawalAmount);

    exchangeBalances.set(normalizedAsset, updatedBalance);

    this.recordTransaction(
      exchange,
      normalizedAsset,
      "withdrawal",
      withdrawalAmount,
      updatedBalance,
    );

    return updatedBalance.toString();
  }

  private recordTransaction(
    exchange: ExchangeId,
    asset: string,
    type: WalletTransaction["type"],
    amount: Decimal,
    balanceAfter: Decimal,
  ): void {
    const transaction: WalletTransaction = Object.freeze({
      id: `tx-${this.nextTransactionId++}`,
      exchange,
      asset,
      type,
      amount: amount.toString(),
      balanceAfter: balanceAfter.toString(),
      timestamp: Date.now(),
    });

    this.transactions.push(transaction);
  }

  private getOrCreateExchange(exchange: ExchangeId): Map<string, Decimal> {
    let exchangeBalances = this.balances.get(exchange);

    if (!exchangeBalances) {
      exchangeBalances = new Map<string, Decimal>();
      this.balances.set(exchange, exchangeBalances);
    }

    return exchangeBalances;
  }

  private normalizeAsset(asset: string): string {
    if (typeof asset !== "string" || !asset.trim()) {
      throw new Error("Invalid asset");
    }

    return asset.trim().toUpperCase();
  }

  private parseAmount(amount: string): Decimal {
    let decimal: Decimal;

    try {
      decimal = new Decimal(amount);
    } catch {
      throw new Error(`Invalid amount: ${amount}`);
    }

    if (!decimal.isFinite()) {
      throw new Error(`Invalid amount: ${amount}`);
    }

    return decimal;
  }

  private parsePositiveAmount(amount: string): Decimal {
    const decimal = this.parseAmount(amount);

    if (decimal.lte(0)) {
      throw new Error("Amount must be greater than zero");
    }

    return decimal;
  }
}
