import { describe, expect, it } from "vitest";
import {
  CapitalAllocationManager,
  type CapitalAllocationConfig,
  type CapitalReservation,
  type CapitalReservationRecord,
} from "./capital-allocation-manager.js";
import { VirtualWallet } from "./virtual-wallet.js";

function reservation(amount = "10"): CapitalReservation {
  return {
    buyExchange: "binance" as const,
    sellExchange: "bybit" as const,
    amount,
    quoteAsset: "USDT",
    quantityAsset: "BTC",
    quantity: "1",
  };
}

function createManager(global = "50") {
  return new CapitalAllocationManager({
    globalMaxCapitalAllocation: global,
    exchangeAllocations: { binance: "30", bybit: "20" },
  });
}

function createWallet(): VirtualWallet {
  return new VirtualWallet({
    binance: { USDT: "100" },
    bybit: { BTC: "10" },
  });
}

function reserveId(
  manager: CapitalAllocationManager,
  wallet: VirtualWallet,
  request = reservation(),
): string {
  const result = manager.reserve(request, wallet);
  if (!result.allowed) throw new Error(result.reason);
  return result.reservationId;
}

describe("CapitalAllocationManager", () => {
  it("reports read-only quote funding under active holds without allocating capital", () => {
    const manager = createManager();
    const wallet = createWallet();
    expect(manager.getFundingStatus(reservation(), wallet)).toBe("funded");
    expect(manager.getReservations()).toEqual([]);
    reserveId(manager, wallet, reservation("15"));
    const held = manager.getStatus();
    expect(manager.getFundingStatus(reservation(), wallet)).toBe("unfunded");
    expect(manager.getFundingStatus(reservation(), { getBalance: () => { throw new Error("Wallet unavailable"); } })).toBe("unknown");
    expect(manager.getStatus()).toEqual(held);
  });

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

  it("assigns unique immutable IDs and preserves reservation diagnostics", () => {
    const manager = createManager();
    const wallet = createWallet();
    const first = manager.reserve({ ...reservation("5"), executionId: "paired-1" }, wallet);
    const second = manager.reserve(reservation("3"), wallet);

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    if (!first.allowed || !second.allowed) return;
    expect(first.reservationId).not.toBe(second.reservationId);
    expect(manager.getStatus().reservations).toEqual([
      expect.objectContaining({
        id: first.reservationId,
        buyExchange: "binance",
        sellExchange: "bybit",
        amount: "5",
        quoteAsset: "USDT",
        quantityAsset: "BTC",
        executionId: "paired-1",
        status: "ACTIVE",
      }),
      expect.objectContaining({ id: second.reservationId, amount: "3", status: "ACTIVE" }),
    ]);
    const status = manager.getStatus();
    expect(Object.isFrozen(status.reservations[0])).toBe(true);
    status.reservations.pop();
    expect(manager.getReservations()).toHaveLength(2);
  });

  it("releases only the identified reservation while other reservations remain active", () => {
    const manager = createManager();
    const wallet = createWallet();
    const firstId = reserveId(manager, wallet, reservation("5"));
    const secondId = reserveId(manager, wallet, reservation("3"));

    expect(manager.getStatus().activeGlobalExposure).toBe("16");
    expect(manager.getStatus().activeExchangeExposure).toEqual({
      binance: "8",
      bybit: "8",
    });
    expect(manager.release(firstId)).toEqual({
      status: "released",
      reservationId: firstId,
      amount: "5",
    });
    expect(manager.getStatus().activeGlobalExposure).toBe("6");
    expect(manager.getStatus().activeExchangeExposure).toEqual({
      binance: "3",
      bybit: "3",
    });
    expect(manager.getReservations().find(({ id }) => id === firstId)?.status).toBe("RELEASED");
    expect(manager.getReservations().find(({ id }) => id === secondId)?.status).toBe("ACTIVE");
  });

  it("makes duplicate and unknown releases observable without changing accounting", () => {
    const manager = createManager();
    const wallet = createWallet();
    const id = reserveId(manager, wallet, reservation("5"));
    const firstRelease = manager.release(id);
    const afterFirst = manager.getStatus();

    expect(manager.release(id)).toEqual({ status: "already_released", reservationId: id });
    expect(manager.release("missing-reservation")).toEqual({
      status: "unknown",
      reservationId: "missing-reservation",
    });
    expect(manager.getStatus()).toEqual(afterFirst);
    expect(firstRelease.status).toBe("released");
  });

  it("rejects release ownership mismatches without releasing another reservation", () => {
    const manager = createManager();
    const wallet = createWallet();
    const id = reserveId(manager, wallet, { ...reservation("5"), executionId: "paired-4" });
    const before = manager.getStatus();

    expect(manager.release(id, { buyExchange: "okx" })).toMatchObject({
      status: "rejected",
      reservationId: id,
    });
    expect(manager.release(id, { executionId: "paired-5" })).toMatchObject({
      status: "rejected",
      reservationId: id,
    });
    expect(manager.getStatus()).toEqual(before);
    expect(manager.release(id, {
      buyExchange: "binance",
      sellExchange: "bybit",
      executionId: "paired-4",
    }).status).toBe("released");
  });

  it("associates a reservation with one execution and rejects conflicting association", () => {
    const manager = createManager();
    const wallet = createWallet();
    const id = reserveId(manager, wallet);

    expect(manager.associateExecution(id, "paired-10")).toEqual({
      associated: true,
      reservationId: id,
    });
    expect(manager.associateExecution(id, "paired-10")).toEqual({
      associated: true,
      reservationId: id,
    });
    expect(manager.associateExecution(id, "paired-11")).toEqual({
      associated: false,
      reservationId: id,
      reason: "execution_mismatch",
    });
    expect(manager.getReservations()[0]?.executionId).toBe("paired-10");
  });

  it("does not allow an execution association after release", () => {
    const manager = createManager();
    const id = reserveId(manager, createWallet());
    expect(manager.release(id).status).toBe("released");

    expect(manager.associateExecution(id, "paired-20")).toEqual({
      associated: false,
      reservationId: id,
      reason: "reservation_not_active",
    });
    expect(manager.getReservations()[0]?.executionId).toBeNull();
  });

  it("leaves accounting unchanged when reservation creation fails", () => {
    const manager = createManager();
    const wallet = createWallet();
    const before = manager.getStatus();

    expect(manager.reserve(reservation("NaN"), wallet).allowed).toBe(false);
    expect(manager.reserve(reservation("100"), wallet).allowed).toBe(false);
    expect(manager.reserve({ ...reservation("5"), buyExchange: "bybit" }, wallet).allowed).toBe(false);
    expect(manager.getStatus()).toEqual(before);
  });

  it("does not reserve the same exchange wallet balance for multiple active reservations", () => {
    const manager = createManager();
    const wallet = new VirtualWallet({
      binance: { USDT: "15" },
      bybit: { BTC: "1.5" },
    });
    const first = manager.reserve(reservation("10"), wallet);
    expect(first.allowed).toBe(true);
    const beforeRejectedAttempt = manager.getStatus();

    const second = manager.reserve({ ...reservation("6"), quantity: "0.6" }, wallet);

    expect(second).toMatchObject({
      allowed: false,
      reason: "Insufficient available USDT balance on binance.",
    });
    expect(manager.getStatus()).toEqual(beforeRejectedAttempt);
  });

  it("serializes concurrent duplicate releases and never makes exposure negative", async () => {
    const manager = createManager();
    const id = reserveId(manager, createWallet(), reservation("5"));

    const results = await Promise.all([
      Promise.resolve().then(() => manager.release(id)),
      Promise.resolve().then(() => manager.release(id)),
    ]);

    expect(results.map(({ status }) => status).sort()).toEqual([
      "already_released",
      "released",
    ]);
    const status = manager.getStatus();
    expect(status.activeGlobalExposure).toBe("0");
    expect(status.activeExchangeExposure).toEqual({});
    expect(status.reservations.filter(({ status: state }) => state === "ACTIVE")).toHaveLength(0);
  });

  it("defaults both safety and active global limits to USD 50", () => {
    const manager = new CapitalAllocationManager();
    const status = manager.getStatus();

    expect(status.activeGlobalCapitalLimit).toBe("50");
    expect(status.globalMaxCapitalAllocation).toBe("50");
    expect(status).not.toHaveProperty("maximumSafetyCapitalLimit");
    expect(() => manager.updateConfig({ globalMaxCapitalAllocation: "50.0001" })).toThrow(/maximum safety capital limit/);
    expect(manager.getStatus()).toEqual(status);
  });

  it("accepts the exact USD 50 boundary for the ceiling, active limit and total exposure", () => {
    const manager = new CapitalAllocationManager({
      maximumSafetyCapitalLimit: "50.0000",
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "25", bybit: "15", okx: "10" },
    });
    const wallet = new VirtualWallet({ binance: { USDT: "100" }, bybit: { BTC: "10" }, okx: { BTC: "10" } });
    reserveId(manager, wallet, reservation("15"));
    reserveId(manager, wallet, { ...reservation("10"), sellExchange: "okx" });
    expect(manager.getStatus()).toMatchObject({
      activeGlobalCapitalLimit: "50",
      activeGlobalExposure: "50",
      activeExchangeExposure: { binance: "25", bybit: "15", okx: "10" },
    });
    expect(manager.reserve(reservation("0.01"), wallet).allowed).toBe(false);
  });

  it.each(["50.0001", "100", "1e100000", "50.000000000000000000000000000000000000000001"])(
    "rejects a programmatic safety ceiling of %s",
    (maximumSafetyCapitalLimit) => {
      expect(() => new CapitalAllocationManager({ maximumSafetyCapitalLimit })).toThrow(/USD 50 hard maximum/);
      expect(() => new CapitalAllocationManager({ globalMaxCapitalAllocation: maximumSafetyCapitalLimit }))
        .toThrow(/maximum safety capital limit/);
    },
  );

  it("uses a lower startup ceiling as the default active limit", () => {
    const manager = new CapitalAllocationManager({ maximumSafetyCapitalLimit: "25.50" });
    expect(manager.getStatus().activeGlobalCapitalLimit).toBe("25.5");
    expect(manager.updateConfig({ globalMaxCapitalAllocation: "20", exchangeAllocations: { binance: "10", bybit: "10" } }))
      .toMatchObject({ activeGlobalCapitalLimit: "20", exchangeAllocations: { binance: "10", bybit: "10" } });
  });

  it("rejects an active global limit above the safety ceiling without mutating config", () => {
    const manager = new CapitalAllocationManager({
      maximumSafetyCapitalLimit: "25",
      globalMaxCapitalAllocation: "20",
      exchangeAllocations: { binance: "10", bybit: "10" },
    });
    const before = manager.getStatus();

    expect(() => manager.updateConfig({ globalMaxCapitalAllocation: "25.0001" })).toThrow(
      "Active global capital limit cannot exceed the maximum safety capital limit.",
    );
    expect(() => new CapitalAllocationManager({
      maximumSafetyCapitalLimit: "25",
      globalMaxCapitalAllocation: "25.01",
    })).toThrow("Active global capital limit cannot exceed the maximum safety capital limit.");
    expect(manager.getStatus()).toEqual(before);
  });

  it.each(["", "0", "-1", "NaN", "Infinity", "not-a-decimal", "0x32", "1e-9000000000000001"])(
    "rejects invalid safety and active limit value %j",
    (value) => {
      expect(() => new CapitalAllocationManager({ maximumSafetyCapitalLimit: value })).toThrow(/maximumSafetyCapitalLimit/);
      expect(() => new CapitalAllocationManager({ globalMaxCapitalAllocation: value })).toThrow(/globalMaxCapitalAllocation/);
    },
  );

  it("does not round tiny allocations or reservations away at the hard boundary", () => {
    expect(() => new CapitalAllocationManager({
      exchangeAllocations: { binance: "50", bybit: "1e-45" },
    })).toThrow(/Combined exchange allocations exceed/);
    const manager = new CapitalAllocationManager({ exchangeAllocations: { binance: "25", bybit: "25" } });
    const wallet = createWallet();
    reserveId(manager, wallet, reservation("1e-45"));
    const before = manager.getStatus();
    expect(before.activeGlobalExposure).toBe("2e-45");
    expect(manager.reserve(reservation("25"), wallet).allowed).toBe(false);
    expect(manager.getStatus()).toEqual(before);
  });

  it("rejects excessive persisted exposure without installing partial reservations", () => {
    const manager = new CapitalAllocationManager({ exchangeAllocations: { binance: "25", bybit: "25" } });
    const reservations: CapitalReservationRecord[] = ["25", "1e-45"].map((amount, index) => ({
      ...reservation(amount), id: `reservation-${index}`, executionId: `execution-${index}`, status: "ACTIVE",
    }));
    const before = manager.getStatus();
    expect(() => manager.restoreReservations(reservations)).toThrow(/Persisted reservations exceed the active global capital limit/);
    expect(manager.getStatus()).toEqual(before);
    manager.restoreReservations(reservations.slice(0, 1));
    expect(manager.getStatus().activeGlobalExposure).toBe("50");
  });

  it("blocks a new reservation while its validated configuration is being committed", () => {
    const wallet = createWallet();
    const manager = new CapitalAllocationManager({
      exchangeAllocations: { binance: "25", bybit: "25" },
    }, undefined, () => {
      expect(manager.getStatus().activeGlobalCapitalLimit).toBe("50");
      expect(manager.reserve(reservation("25"), wallet)).toMatchObject({ allowed: false });
    });
    manager.updateConfig({ globalMaxCapitalAllocation: "20", exchangeAllocations: { binance: "10", bybit: "10" } });
    expect(manager.getStatus()).toMatchObject({ activeGlobalCapitalLimit: "20", activeGlobalExposure: "0" });
    expect(manager.reserve(reservation("10"), wallet).allowed).toBe(true);
  });

  it("rejects unknown exchange allocation names without changing existing limits", () => {
    const manager = createManager();
    const before = manager.getStatus();
    const exchangeAllocations: NonNullable<CapitalAllocationConfig["exchangeAllocations"]> = {};
    Object.assign(exchangeAllocations, { kraken: "10" });
    const invalidConfig: CapitalAllocationConfig = { exchangeAllocations };

    expect(() => new CapitalAllocationManager(invalidConfig)).toThrow(
      "Unknown exchange capital allocation: kraken.",
    );
    expect(() => manager.updateConfig(invalidConfig)).toThrow(
      "Unknown exchange capital allocation: kraken.",
    );
    expect(manager.getStatus()).toEqual(before);
  });

  it("does not allow the protected safety ceiling to be changed through active config updates", () => {
    const manager = createManager();
    const before = manager.getStatus();
    const update = {
      maximumSafetyCapitalLimit: "1000",
      globalMaxCapitalAllocation: "40",
    };

    expect(() => manager.updateConfig(update)).toThrow(
      "Maximum safety capital limit is startup-only configuration.",
    );
    expect(manager.getStatus()).toEqual(before);
  });

  it("allows safe limit reductions but rejects reductions below active reservations atomically", () => {
    const manager = createManager();
    const id = reserveId(manager, createWallet(), reservation("5"));

    const safe = manager.updateConfig({
      globalMaxCapitalAllocation: "10",
      exchangeAllocations: { binance: "5", bybit: "5" },
    });
    expect(safe.activeGlobalCapitalLimit).toBe("10");
    expect(safe.activeExchangeExposure).toEqual({ binance: "5", bybit: "5" });
    const beforeUnsafeUpdate = manager.getStatus();

    expect(() => manager.updateConfig({ globalMaxCapitalAllocation: "9.99" })).toThrow();
    expect(() => manager.updateConfig({ exchangeAllocations: { binance: "4.99" } })).toThrow(
      "Capital allocation for binance cannot be reduced below active reservations.",
    );
    expect(manager.getStatus()).toEqual(beforeUnsafeUpdate);
    expect(manager.release(id).status).toBe("released");
  });

  it("blocks capital limit reductions while an execution remains active or unresolved", () => {
    let hasOngoingExecutions = true;
    const manager = new CapitalAllocationManager({
      globalMaxCapitalAllocation: "50",
      exchangeAllocations: { binance: "30", bybit: "20" },
    }, () => hasOngoingExecutions);
    const before = manager.getStatus();

    const reduction = {
      globalMaxCapitalAllocation: "40",
      exchangeAllocations: { binance: "20", bybit: "20" },
    };
    expect(() => manager.updateConfig(reduction)).toThrow(
      "Capital limits cannot be reduced while executions are active or unresolved.",
    );
    expect(manager.getStatus()).toEqual(before);
    hasOngoingExecutions = false;
    expect(manager.updateConfig(reduction).activeGlobalCapitalLimit).toBe("40");
  });

  it("keeps decimal reservation accounting exact across limit changes and releases", () => {
    const manager = createManager();
    const wallet = createWallet();
    const firstId = reserveId(manager, wallet, reservation("0.1"));
    const secondId = reserveId(manager, wallet, reservation("0.2"));

    expect(manager.getStatus().activeGlobalExposure).toBe("0.6");
    manager.updateConfig({
      globalMaxCapitalAllocation: "49.4",
      exchangeAllocations: { binance: "29.4", bybit: "20" },
    });
    expect(manager.release(firstId).status).toBe("released");
    expect(manager.getStatus().activeGlobalExposure).toBe("0.4");
    expect(manager.release(secondId).status).toBe("released");
    expect(manager.getStatus().activeGlobalExposure).toBe("0");
  });

  it("does not permit lowering allocations below active reservation totals", () => {
    const manager = createManager();
    const id = reserveId(manager, createWallet(), reservation("5"));

    expect(() => manager.updateConfig({ exchangeAllocations: { binance: "4" } })).toThrow(
      "cannot be reduced below active reservations",
    );
    expect(manager.getStatus().activeGlobalExposure).toBe("10");
    expect(manager.release(id).status).toBe("released");
  });
});
