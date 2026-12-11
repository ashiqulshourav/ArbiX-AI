import { Decimal } from "decimal.js";
import type { ExchangeId } from "../market/market-discovery.js";
import type { VirtualWallet } from "./virtual-wallet.js";

export interface CapitalAllocationConfig {
  readonly globalMaxCapitalAllocation?: string;
  readonly exchangeAllocations?: Partial<Record<ExchangeId, string>>;
}

export interface CapitalAllocationStatus {
  readonly globalMaxCapitalAllocation: string;
  readonly exchangeAllocations: Partial<Record<ExchangeId, string>>;
  readonly activeGlobalExposure: string;
  readonly activeExchangeExposure: Partial<Record<ExchangeId, string>>;
  readonly mode: "paper-only";
  readonly executionReady: false;
}

export interface CapitalReservation {
  readonly buyExchange: ExchangeId;
  readonly sellExchange: ExchangeId;
  readonly amount: string;
  readonly quoteAsset: string;
  readonly quantityAsset: string;
  readonly quantity: string;
}

export type CapitalCheckResult =
  | { allowed: true; effectiveAmount: string }
  | { allowed: false; reason: string };

export class CapitalAllocationManager {
  private globalMaxCapitalAllocation: Decimal;
  private exchangeAllocations = new Map<ExchangeId, Decimal>();
  private activeGlobalExposure = new Decimal(0);
  private readonly activeExchangeExposure = new Map<ExchangeId, Decimal>();

  constructor(config: CapitalAllocationConfig = {}) {
    const global = config.globalMaxCapitalAllocation ?? "50";
    this.globalMaxCapitalAllocation = this.parsePositive(global, "globalMaxCapitalAllocation");

    const allocations = config.exchangeAllocations ?? {};
    for (const [exchange, value] of Object.entries(allocations)) {
      if (value === undefined) continue;
      const amount = this.parseNonNegative(value, `exchangeAllocations.${exchange}`);
      this.exchangeAllocations.set(exchange as ExchangeId, amount);
    }

    this.validateAllocationSum();
  }

  updateConfig(config: CapitalAllocationConfig): CapitalAllocationStatus {
    if (config.globalMaxCapitalAllocation === undefined &&
        config.exchangeAllocations === undefined) {
      throw new Error("Capital configuration update is empty.");
    }

    const nextGlobal = config.globalMaxCapitalAllocation === undefined
      ? this.globalMaxCapitalAllocation
      : this.parsePositive(config.globalMaxCapitalAllocation, "globalMaxCapitalAllocation");

    const nextAllocations = new Map(this.exchangeAllocations);
    if (config.exchangeAllocations !== undefined) {
      for (const [exchange, value] of Object.entries(config.exchangeAllocations)) {
        if (value === undefined) continue;
        const amount = this.parseNonNegative(value, `exchangeAllocations.${exchange}`);
        nextAllocations.set(exchange as ExchangeId, amount);
      }
    }

    let sum = new Decimal(0);
    for (const amount of nextAllocations.values()) sum = sum.plus(amount);
    if (sum.gt(nextGlobal)) {
      throw new Error("Combined exchange allocations exceed the global capital cap.");
    }

    this.globalMaxCapitalAllocation = nextGlobal;
    this.exchangeAllocations = nextAllocations;
    return this.getStatus();
  }

  reserve(
    reservation: CapitalReservation,
    wallet: VirtualWallet,
  ): CapitalCheckResult {
    let amount: Decimal;
    let quantity: Decimal;

    try {
      amount = new Decimal(reservation.amount);
      quantity = new Decimal(reservation.quantity);
    } catch {
      return { allowed: false, reason: "Invalid capital reservation amount." };
    }

    if (!amount.isFinite() || amount.lte(0) ||
        !quantity.isFinite() || quantity.lte(0)) {
      return { allowed: false, reason: "Invalid capital reservation amount." };
    }

    const buyAllocation = this.exchangeAllocations.get(reservation.buyExchange);
    const sellAllocation = this.exchangeAllocations.get(reservation.sellExchange);
    if (!buyAllocation || buyAllocation.lte(0) ||
        !sellAllocation || sellAllocation.lte(0)) {
      return { allowed: false, reason: "Per-exchange capital allocation is missing or zero." };
    }

    const buyAvailable = new Decimal(
      wallet.getBalance(reservation.buyExchange, reservation.quoteAsset),
    );
    if (!buyAvailable.isFinite() || buyAvailable.lt(amount)) {
      return {
        allowed: false,
        reason: `Insufficient available ${reservation.quoteAsset} balance on ${reservation.buyExchange}.`,
      };
    }

    const sellAvailable = new Decimal(
      wallet.getBalance(reservation.sellExchange, reservation.quantityAsset),
    );
    if (!sellAvailable.isFinite() || sellAvailable.lt(quantity)) {
      return {
        allowed: false,
        reason: `Insufficient available ${reservation.quantityAsset} balance on ${reservation.sellExchange}.`,
      };
    }

    const buyExposure = this.activeExchangeExposure.get(reservation.buyExchange) ?? new Decimal(0);
    const sellExposure = this.activeExchangeExposure.get(reservation.sellExchange) ?? new Decimal(0);
    const buyEffective = Decimal.min(
      this.globalMaxCapitalAllocation.minus(this.activeGlobalExposure).div(2),
      buyAllocation.minus(buyExposure),
      buyAvailable,
    );
    const sellEffective = Decimal.min(
      this.globalMaxCapitalAllocation.minus(this.activeGlobalExposure).div(2),
      sellAllocation.minus(sellExposure),
      amount,
    );

    if (buyEffective.lt(amount) || sellEffective.lt(amount)) {
      return { allowed: false, reason: "Effective usable capital is below the requested paired-cycle amount." };
    }

    this.activeGlobalExposure = this.activeGlobalExposure.plus(amount).plus(amount);
    this.activeExchangeExposure.set(
      reservation.buyExchange,
      buyExposure.plus(amount),
    );
    this.activeExchangeExposure.set(
      reservation.sellExchange,
      sellExposure.plus(amount),
    );

    return { allowed: true, effectiveAmount: Decimal.min(buyEffective, sellEffective).toString() };
  }

  release(reservation: CapitalReservation): void {
    let amount: Decimal;
    try {
      amount = new Decimal(reservation.amount);
    } catch {
      return;
    }
    if (!amount.isFinite() || amount.lte(0)) return;

    this.activeGlobalExposure = Decimal.max(
      new Decimal(0),
      this.activeGlobalExposure.minus(amount).minus(amount),
    );
    this.releaseExchange(reservation.buyExchange, amount);
    this.releaseExchange(reservation.sellExchange, amount);
  }

  getStatus(): CapitalAllocationStatus {
    const exchangeAllocations: Partial<Record<ExchangeId, string>> = {};
    for (const [exchange, amount] of this.exchangeAllocations) {
      exchangeAllocations[exchange] = amount.toString();
    }
    const activeExchangeExposure: Partial<Record<ExchangeId, string>> = {};
    for (const [exchange, amount] of this.activeExchangeExposure) {
      activeExchangeExposure[exchange] = amount.toString();
    }

    return {
      globalMaxCapitalAllocation: this.globalMaxCapitalAllocation.toString(),
      exchangeAllocations,
      activeGlobalExposure: this.activeGlobalExposure.toString(),
      activeExchangeExposure,
      mode: "paper-only",
      executionReady: false,
    };
  }

  private releaseExchange(exchange: ExchangeId, amount: Decimal): void {
    const current = this.activeExchangeExposure.get(exchange) ?? new Decimal(0);
    const next = Decimal.max(new Decimal(0), current.minus(amount));
    if (next.eq(0)) this.activeExchangeExposure.delete(exchange);
    else this.activeExchangeExposure.set(exchange, next);
  }

  private validateAllocationSum(): void {
    let sum = new Decimal(0);
    for (const amount of this.exchangeAllocations.values()) sum = sum.plus(amount);
    if (sum.gt(this.globalMaxCapitalAllocation)) {
      throw new Error("Combined exchange allocations exceed the global capital cap.");
    }
  }

  private parsePositive(value: string, name: string): Decimal {
    const decimal = this.parseDecimal(value, name);
    if (decimal.lte(0)) throw new Error(`${name} must be greater than zero.`);
    return decimal;
  }

  private parseNonNegative(value: string, name: string): Decimal {
    const decimal = this.parseDecimal(value, name);
    if (decimal.lt(0)) throw new Error(`${name} cannot be negative.`);
    return decimal;
  }

  private parseDecimal(value: string, name: string): Decimal {
    if (typeof value !== "string" || !value.trim()) {
      throw new Error(`Invalid ${name}.`);
    }
    let decimal: Decimal;
    try {
      decimal = new Decimal(value);
    } catch {
      throw new Error(`Invalid ${name}.`);
    }
    if (!decimal.isFinite()) throw new Error(`Invalid ${name}.`);
    return decimal;
  }
}
