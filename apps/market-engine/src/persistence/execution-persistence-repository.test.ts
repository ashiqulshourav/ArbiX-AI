import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  VirtualWallet,
  type WalletBatchPlan,
} from "../portfolio/virtual-wallet.js";
import { EngineDatabase } from "./database.js";
import {
  ExecutionPersistenceRepository,
  type CreatePersistedExecution,
  type PersistExecutionLeg,
} from "./execution-persistence-repository.js";

let directory = "";
let database: EngineDatabase | undefined;

afterEach(() => {
  database?.close();
  database = undefined;
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = "";
});

function createRepository(withCapital = false): ExecutionPersistenceRepository {
  directory = mkdtempSync(join(tmpdir(), "arbix-execution-persistence-"));
  database = new EngineDatabase({ path: join(directory, "state.sqlite") });
  const repository = new ExecutionPersistenceRepository(database);
  if (withCapital) {
    repository.initializeCapitalConfiguration({
      maximumSafetyCapitalLimit: "50",
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "25", bybit: "25" },
    });
  }
  return repository;
}

function reservationContext(reservationId: string | undefined, amount = "10") {
  return {
    expectedQuantity: "0.1000",
    quoteAsset: "USDT",
    baseAsset: "BTC",
    reservationId,
    reservationReleased: false,
    initialOpportunity: {
      result: { buyCost: "10", buyFee: "0", sellRevenue: amount, sellFee: "0" },
    },
  };
}

function createExecution(
  cycleId = "cycle-1",
  reservation: CreatePersistedExecution["reservation"] = {
    id: `reservation-${cycleId}`,
    executionId: cycleId,
    buyExchange: "binance",
    sellExchange: "bybit",
    amount: "10",
    quoteAsset: "USDT",
    quantityAsset: "BTC",
    quantity: "0.1",
    status: "ACTIVE",
  },
): CreatePersistedExecution {
  return {
    cycleId,
    symbol: "BTC/USDT",
    expectedQuantity: "0.1",
    startedAt: 1,
    opportunityKey: `opportunity-${cycleId}`,
    contextJson: JSON.stringify({
      ...reservationContext(reservation?.id),
      buyLeg: { filledAmount: "0.000000000000000001" },
    }),
    buyExchange: "binance",
    sellExchange: "bybit",
    reservation,
  };
}

function filledLeg(
  side: "buy" | "sell" = "buy",
  exchange: "binance" | "bybit" = "binance",
): PersistExecutionLeg["leg"] {
  return {
    side,
    exchange,
    status: "filled",
    filledAmount: "0.1",
    residualExposure: "0",
    filledQuoteAmount: "10",
    feeAsset: "USDT",
    feeAmount: "0",
    feeQuoteValue: "0",
    reason: null,
  };
}

function persistenceUpdate(
  cycleId: string,
  walletBatch: WalletBatchPlan | null,
  leg: PersistExecutionLeg["leg"] = filledLeg(),
): PersistExecutionLeg {
  return {
    cycleId,
    opportunityKey: `opportunity-${cycleId}`,
    idempotencyKey: `leg:${cycleId}:${leg.side}:0.1`,
    leg,
    contextJson: JSON.stringify({
      ...reservationContext(`reservation-${cycleId}`),
      buyLeg: leg.side === "buy" ? leg : undefined,
      sellLeg: leg.side === "sell" ? leg : undefined,
      walletChangesCommitted: walletBatch !== null,
    }),
    walletBatch,
    flags: {
      riskFailureRecorded: false,
      realizedPnlRecorded: "0",
      recoveryRealizedPnl: "0",
      walletChangesCommitted: walletBatch !== null,
      reservationReleased: false,
    },
  };
}

describe("ExecutionPersistenceRepository", () => {
  it("requires a matching reservation and saved configuration before admitting a durable cycle", () => {
    const repository = createRepository();
    const before = database!.connection.serialize();
    const execution = createExecution();
    expect(() => repository.createExecution({ ...execution, reservation: null })).toThrow(/reservation does not match/);
    expect(() => repository.createExecution({ ...execution, sellExchange: "okx" })).toThrow(/reservation does not match/);
    expect(() => repository.createExecution(execution)).toThrow(/Durable capital configuration is required/);
    expect(database!.connection.serialize()).toEqual(before);
  });

  it("rejects aggregate durable exposure above the limits", () => {
    const repository = createRepository(true);
    repository.createExecution(createExecution("first"));
    repository.createExecution(createExecution("second"));
    const before = database!.connection.serialize();
    expect(() => repository.createExecution(createExecution("third"))).toThrow(/exceed the active global capital limit/);
    expect(database!.connection.serialize()).toEqual(before);
  });

  it("rejects an unallocated venue and underquoted sell-side capital at creation", () => {
    const repository = createRepository(true);
    const execution = createExecution();
    const before = database!.connection.serialize();
    expect(() => repository.createExecution({
      ...execution, contextJson: JSON.stringify(reservationContext(execution.reservation!.id, "12")),
    })).toThrow(/reservation amounts do not match/);
    expect(() => repository.createExecution({
      ...execution, sellExchange: "okx", reservation: { ...execution.reservation!, sellExchange: "okx" },
    })).toThrow(/explicit okx capital allocation/);
    expect(database!.connection.serialize()).toEqual(before);
  });

  it("refuses a nested creation even if the caller catches the error and commits the outer transaction", () => {
    const repository = createRepository(true);
    const before = database!.connection.serialize();
    database!.connection.transaction(() => {
      expect(() => repository.createExecution(createExecution())).toThrow(/top-level SQLite transaction/);
    })();
    expect(database!.connection.serialize()).toEqual(before);
    expect(repository.getWriteBlockReason()).toMatch(/fail-closed/);
  });

  it("rejects a first-wallet-write batch funded by a balance different from the durable baseline", () => {
    const repository = createRepository();
    repository.reconcileInitialWalletBaseline({ binance: { USDT: "10" } });
    repository.initializeCapitalConfiguration({
      maximumSafetyCapitalLimit: "50", globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "25", bybit: "25" },
    });
    repository.createExecution(createExecution());
    const before = database!.connection.serialize();
    const wallet = new VirtualWallet({ binance: { USDT: "11" } });
    expect(() => wallet.executeBatchWithCommit([
      { exchange: "binance", asset: "USDT", type: "withdrawal", amount: "10" },
      { exchange: "binance", asset: "BTC", type: "deposit", amount: "0.1" },
    ], (batch) => repository.persistLegUpdate(persistenceUpdate("cycle-1", batch))))
      .toThrow(/balance on binance does not match the wallet/);
    expect(wallet.getTransactions()).toEqual([]);
    expect(database!.connection.serialize()).toEqual(before);
  });

  it("creates a cycle and its reservation atomically, and rejects duplicate cycle IDs", () => {
    const repository = createRepository(true);
    repository.createExecution(createExecution());
    const connection = database!.connection;
    expect(
      connection
        .prepare("SELECT id, status FROM execution_cycles WHERE id = 'cycle-1'")
        .get(),
    ).toEqual({ id: "cycle-1", status: "active" });
    expect(
      connection
        .prepare(
          "SELECT execution_id, amount, status FROM capital_reservations WHERE id = 'reservation-cycle-1'",
        )
        .get(),
    ).toEqual({ execution_id: "cycle-1", amount: "10", status: "ACTIVE" });
    expect(
      connection
        .prepare(
          "SELECT context_json FROM execution_context WHERE cycle_id = 'cycle-1'",
        )
        .get(),
    ).toEqual({
      context_json: JSON.stringify({
        ...reservationContext("reservation-cycle-1"),
        expectedQuantity: "0.1",
        buyLeg: { filledAmount: "1e-18" },
      }),
    });

    expect(() => repository.createExecution(createExecution())).toThrow(
      /duplicate persisted capital reservation/,
    );
    expect(
      connection
        .prepare("SELECT COUNT(*) AS count FROM execution_cycles")
        .get(),
    ).toEqual({ count: 1 });
  });

  it("rejects persisted rows whose execution context cannot be reconciled", () => {
    const repository = createRepository(true);
    repository.createExecution(createExecution());
    expect(() => repository.initializeSession()).toThrow(
      /Persisted execution context does not match records/,
    );
  });

  it("returns an idempotent empty startup snapshot for a pristine database", () => {
    const repository = createRepository();
    const first = repository.initializeSession();
    const second = repository.initializeSession();
    expect(first).toEqual({
      walletBalances: [],
      walletTransactions: [],
      executions: [],
      riskDailyStates: [],
      accountingEvents: [],
    });
    expect(second).toBe(first);
  });

  it("persists the initial wallet baseline and rejects configuration changes", () => {
    const repository = createRepository();
    const initial = {
      binance: { USDT: "1000", BTC: "0.5" },
      bybit: { USDT: "500" },
    };

    expect(repository.reconcileInitialWalletBaseline(initial)).toEqual([
      { exchange: "binance", asset: "BTC", balance: "0.5" },
      { exchange: "binance", asset: "USDT", balance: "1000" },
      { exchange: "bybit", asset: "USDT", balance: "500" },
    ]);

    const secondRepository = new ExecutionPersistenceRepository(database!);
    expect(secondRepository.reconcileInitialWalletBaseline(initial)).toEqual(
      repository.reconcileInitialWalletBaseline(initial),
    );

    expect(() =>
      repository.reconcileInitialWalletBaseline({
        binance: { USDT: "900", BTC: "0.5" },
        bybit: { USDT: "500" },
      }),
    ).toThrow(/does not match the persisted wallet baseline/);

    expect(
      database!.connection
        .prepare(
          "SELECT balance FROM wallet_initial_baseline_balances WHERE exchange = 'binance' AND asset = 'USDT'",
        )
        .get(),
    ).toEqual({ balance: "1000" });
  });

  it("refuses to establish a baseline when financial records already exist", () => {
    const repository = createRepository(true);
    repository.createExecution(createExecution());

    expect(() =>
      repository.reconcileInitialWalletBaseline({
        binance: { USDT: "1000" },
        bybit: { BTC: "2" },
      }),
    ).toThrow(/already contains financial records/);

    expect(
      database!.connection
        .prepare("SELECT COUNT(*) AS count FROM wallet_initial_baseline")
        .get(),
    ).toEqual({ count: 0 });

    expect(
      database!.connection
        .prepare("SELECT COUNT(*) AS count FROM execution_cycles")
        .get(),
    ).toEqual({ count: 1 });
  });

  it("rejects an invalid persisted initial wallet baseline", () => {
    const repository = createRepository();
    repository.reconcileInitialWalletBaseline({
      binance: { USDT: "1000" },
    });

    database!.connection
      .prepare(
        `
      UPDATE wallet_initial_baseline_balances
      SET balance = 'not-a-decimal'
      WHERE exchange = 'binance' AND asset = 'USDT'
    `,
      )
      .run();

    expect(() =>
      repository.reconcileInitialWalletBaseline({
        binance: { USDT: "1000" },
      }),
    ).toThrow(/Persisted initial wallet baseline.*invalid/);
  });

  it("rejects an incomplete persisted initial wallet baseline", () => {
    const repository = createRepository();
    repository.reconcileInitialWalletBaseline({
      binance: { USDT: "1000" },
    });

    database!.connection
      .prepare(
        `
      DELETE FROM wallet_initial_baseline
      WHERE singleton_id = 1
    `,
      )
      .run();

    expect(() =>
      repository.reconcileInitialWalletBaseline({
        binance: { USDT: "1000" },
      }),
    ).toThrow(/baseline is incomplete/);
  });

  it("rolls back cycle and reservation together when reservation data is invalid", () => {
    const repository = createRepository(true);
    const invalidReservation = {
      ...createExecution().reservation!,
      executionId: "cycle-bad",
      amount: "10.00",
    };
    expect(() =>
      repository.createExecution(
        createExecution("cycle-bad", invalidReservation),
      ),
    ).toThrow(/canonical decimal/);
    expect(
      database!.connection
        .prepare("SELECT COUNT(*) AS count FROM execution_cycles")
        .get(),
    ).toEqual({ count: 0 });
    expect(
      database!.connection
        .prepare("SELECT COUNT(*) AS count FROM capital_reservations")
        .get(),
    ).toEqual({ count: 0 });
  });

  it("commits exchange-specific balances, ledger rows, and fill state atomically", () => {
    const repository = createRepository(true);
    repository.createExecution(createExecution());
    const wallet = new VirtualWallet({
      binance: { USDT: "100", BTC: "0" },
      bybit: { BTC: "1", USDT: "200" },
    });
    wallet.executeBatchWithCommit(
      [
        {
          exchange: "binance",
          asset: "USDT",
          type: "withdrawal",
          amount: "10",
        },
        { exchange: "binance", asset: "BTC", type: "deposit", amount: "0.1" },
      ],
      (walletBatch) =>
        repository.persistLegUpdate(persistenceUpdate("cycle-1", walletBatch)),
    );

    expect(wallet.getBalance("binance", "USDT")).toBe("90");
    expect(wallet.getBalance("bybit", "USDT")).toBe("200");
    expect(
      database!.connection
        .prepare(
          `
      SELECT exchange, asset, balance FROM wallet_balances ORDER BY exchange, asset
    `,
        )
        .all(),
    ).toEqual([
      { exchange: "binance", asset: "BTC", balance: "0.1" },
      { exchange: "binance", asset: "USDT", balance: "90" },
    ]);
    expect(
      database!.connection
        .prepare(
          `
      SELECT exchange, asset, COUNT(*) AS count FROM wallet_transactions
      GROUP BY exchange, asset ORDER BY exchange, asset
    `,
        )
        .all(),
    ).toEqual([
      { exchange: "binance", asset: "BTC", count: 1 },
      { exchange: "binance", asset: "USDT", count: 1 },
    ]);
    expect(
      database!.connection
        .prepare(
          `
      SELECT exchange, status, filled_amount, residual_exposure
      FROM execution_legs WHERE cycle_id = 'cycle-1' AND leg = 'buy'
    `,
        )
        .get(),
    ).toEqual({
      exchange: "binance",
      status: "filled",
      filled_amount: "0.1",
      residual_exposure: "0",
    });
  });

  it("rolls back database and wallet changes when any fill-state write fails", () => {
    const repository = createRepository(true);
    repository.createExecution(createExecution());
    const wallet = new VirtualWallet({ binance: { USDT: "100" } });
    const invalidLeg = {
      ...filledLeg(),
      status: "not-a-status",
    } as unknown as PersistExecutionLeg["leg"];
    expect(() =>
      wallet.executeBatchWithCommit(
        [
          {
            exchange: "binance",
            asset: "USDT",
            type: "withdrawal",
            amount: "10",
          },
          { exchange: "binance", asset: "BTC", type: "deposit", amount: "0.1" },
        ],
        (walletBatch) =>
          repository.persistLegUpdate(
            persistenceUpdate("cycle-1", walletBatch, invalidLeg),
          ),
      ),
    ).toThrow(/CHECK constraint failed/);

    expect(wallet.getBalance("binance", "USDT")).toBe("100");
    expect(wallet.getBalance("binance", "BTC")).toBe("0");
    expect(
      database!.connection
        .prepare("SELECT COUNT(*) AS count FROM wallet_balances")
        .get(),
    ).toEqual({ count: 0 });
    expect(
      database!.connection
        .prepare("SELECT COUNT(*) AS count FROM wallet_transactions")
        .get(),
    ).toEqual({ count: 0 });
    expect(
      database!.connection
        .prepare(
          `
      SELECT status FROM execution_legs WHERE cycle_id = 'cycle-1' AND leg = 'buy'
    `,
        )
        .get(),
    ).toEqual({ status: "pending" });
    expect(() =>
      repository.createExecution(createExecution("cycle-after-failure", null)),
    ).toThrow(/fail-closed after a transaction error/);
  });

  it("makes wallet batch retries idempotent and preserves decimal precision", () => {
    const repository = createRepository(true);
    repository.createExecution(createExecution("cycle-precision"));
    const wallet = new VirtualWallet({
      binance: { USDT: "100000000000000000000.000000000000000001" },
    });
    let update: PersistExecutionLeg | undefined;
    wallet.executeBatchWithCommit(
      [
        {
          exchange: "binance",
          asset: "USDT",
          type: "withdrawal",
          amount: "0.000000000000000001",
        },
      ],
      (walletBatch) => {
        update = persistenceUpdate("cycle-precision", walletBatch, {
          ...filledLeg(),
          filledAmount: "1e-18",
          filledQuoteAmount: "0",
          residualExposure: "0.099999999999999999",
        });
        repository.persistLegUpdate(update);
      },
    );
    repository.persistLegUpdate(update!);

    expect(
      database!.connection
        .prepare(
          `
      SELECT balance, typeof(balance) AS storage_type FROM wallet_balances
      WHERE exchange = 'binance' AND asset = 'USDT'
    `,
        )
        .get(),
    ).toEqual({
      balance: "100000000000000000000",
      storage_type: "text",
    });
    expect(
      database!.connection
        .prepare("SELECT COUNT(*) AS count FROM wallet_transactions")
        .get(),
    ).toEqual({ count: 1 });
    expect(
      database!.connection
        .prepare("SELECT amount FROM wallet_transactions")
        .get(),
    ).toEqual({ amount: "1e-18" });
  });

  it("does not resolve a cycle until both exact fills are persisted", () => {
    const repository = createRepository(true);
    repository.createExecution(createExecution("cycle-unresolved"));
    const pending = {
      ...filledLeg(),
      status: "pending" as const,
      filledAmount: "0",
      filledQuoteAmount: "0",
    };
    expect(() =>
      repository.persistExecutionProgress({
        cycleId: "cycle-unresolved",
        status: "resolved",
        resolution: "paired-fill",
        reason: null,
        legs: [pending, { ...pending, side: "sell", exchange: "bybit" }],
        contextJson: "{}",
        expectedQuantity: "0.1",
        flags: {
          riskFailureRecorded: false,
          realizedPnlRecorded: "0",
          recoveryRealizedPnl: "0",
          walletChangesCommitted: false,
          reservationReleased: false,
        },
      }),
    ).toThrow(/cannot resolve before both exact fills/);
    expect(
      database!.connection
        .prepare(
          "SELECT status FROM execution_cycles WHERE id = 'cycle-unresolved'",
        )
        .get(),
    ).toEqual({ status: "active" });
  });
});
