import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import type { ExchangeId } from "../market/market-discovery.js";
import type { VirtualWallet } from "./virtual-wallet.js";

const HARD_MAXIMUM_CAPITAL_LIMIT = "50";
// Capital totals are nonnegative. Round upward if a sum exceeds the arithmetic precision.
const ExposureDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_UP });

function parseDecimal(value: string, name: string): Decimal {
  const literal = typeof value === "string" ? value.trim() : "";
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:e[+-]?\d+)?$/i.exec(literal);
  if (!match) throw new Error(`Invalid ${name}.`);
  const decimal = new Decimal(literal);
  if (!decimal.isFinite() || (decimal.isZero() && /[1-9]/.test(match[1]!))) {
    throw new Error(`Invalid ${name}.`);
  }
  return decimal;
}

function parsePositive(value: string, name: string): Decimal {
  const decimal = parseDecimal(value, name);
  if (decimal.lte(0)) throw new Error(`${name} must be greater than zero.`);
  return decimal;
}

export function validateMaximumSafetyCapitalLimit(value: string): Decimal {
  const maximum = parsePositive(value, "maximumSafetyCapitalLimit");
  if (maximum.gt(HARD_MAXIMUM_CAPITAL_LIMIT)) {
    throw new Error(`Maximum safety capital limit cannot exceed the USD ${HARD_MAXIMUM_CAPITAL_LIMIT} hard maximum.`);
  }
  return maximum;
}

export function paperCapitalCharge(notional: string, fee: string): Decimal {
  return new ExposureDecimal(notional).plus(fee);
}

export function paperReservationAmount(result: {
  buyCost: string;
  buyFee: string;
  sellRevenue: string;
  sellFee: string;
}): string {
  const buy = paperCapitalCharge(result.buyCost, result.buyFee);
  const sell = paperCapitalCharge(result.sellRevenue, result.sellFee);
  return (buy.gte(sell) ? buy : sell).toString();
}

export interface CapitalAllocationConfig {
  /** Protected startup setting. MAX_SAFETY_CAPITAL_LIMIT can lower the USD 50 maximum. */
  readonly maximumSafetyCapitalLimit?: string;
  /** Active global limit, retaining the existing API/config field name. */
  readonly globalMaxCapitalAllocation?: string;
  readonly exchangeAllocations?: Partial<Record<ExchangeId, string>>;
}

export type CapitalAllocationUpdateConfig = Pick<
  CapitalAllocationConfig,
  "globalMaxCapitalAllocation" | "exchangeAllocations"
>;

export type CapitalConfigurationSnapshot = Required<CapitalAllocationConfig>;

export type CapitalReservationStatus = "ACTIVE" | "RELEASED";

/** A paired-cycle request: `amount` is reserved on each participating exchange. */
export interface CapitalReservation {
  readonly buyExchange: ExchangeId;
  readonly sellExchange: ExchangeId;
  readonly amount: string;
  readonly quoteAsset: string;
  readonly quantityAsset: string;
  readonly quantity: string;
  /** Venue-local debits can differ from the common capital bound. */
  readonly buyQuoteRequired?: string;
  readonly sellBaseRequired?: string;
  readonly executionId?: string;
}

export interface CapitalReservationRecord extends Omit<CapitalReservation, "executionId"> {
  readonly id: string;
  readonly executionId: string | null;
  readonly status: CapitalReservationStatus;
}

export interface CapitalReservationOwnership {
  readonly buyExchange?: ExchangeId;
  readonly sellExchange?: ExchangeId;
  readonly executionId?: string;
}

export type CapitalReservationAssociationResult =
  | { readonly associated: true; readonly reservationId: string }
  | {
      readonly associated: false;
      readonly reservationId: string;
      readonly reason: "unknown_reservation" | "reservation_not_active" | "execution_mismatch";
    };

export type CapitalReleaseResult =
  | {
      readonly status: "released";
      readonly reservationId: string;
      readonly amount: string;
    }
  | { readonly status: "already_released"; readonly reservationId: string }
  | { readonly status: "unknown"; readonly reservationId: string }
  | {
      readonly status: "rejected";
      readonly reservationId: string;
      readonly reason: string;
    };

export interface CapitalAllocationStatus {
  readonly activeGlobalCapitalLimit: string;
  /** Backward-compatible alias for `activeGlobalCapitalLimit`. */
  readonly globalMaxCapitalAllocation: string;
  readonly exchangeAllocations: Partial<Record<ExchangeId, string>>;
  readonly activeGlobalExposure: string;
  readonly activeExchangeExposure: Partial<Record<ExchangeId, string>>;
  readonly reservations: CapitalReservationRecord[];
  readonly mode: "paper-only";
  readonly executionReady: false;
}

export type CapitalCheckResult =
  | {
      readonly allowed: true;
      readonly effectiveAmount: string;
      readonly reservationId: string;
    }
  | { readonly allowed: false; readonly reason: string };

type ReservationValidation =
  | { allowed: true; amount: Decimal; quantity: Decimal; quoteAsset: string; quantityAsset: string;
      buyQuoteRequired: Decimal; sellBaseRequired: Decimal }
  | { allowed: false; reason: string; funding: "unfunded" | "unknown" };

interface ExposureSnapshot {
  readonly global: Decimal;
  readonly exchanges: Map<ExchangeId, Decimal>;
}

export interface CapitalReservationAuthority {
  getWriteBlockReason(): string | null;
  getCommittedReservationStatus(reservationId: string, executionId: string | null): CapitalReservationStatus | null;
}

export class CapitalAllocationManager {
  private readonly maximumSafetyCapitalLimit: Decimal;
  private activeGlobalCapitalLimit: Decimal;
  private exchangeAllocations = new Map<ExchangeId, Decimal>();
  private readonly reservations = new Map<string, CapitalReservationRecord>();
  private committingConfiguration = false;
  private reservationsRestored = false;

  constructor(
    config: CapitalAllocationConfig = {},
    private readonly hasOngoingExecutions: () => boolean = () => false,
    private readonly commitConfiguration?: (
      next: CapitalConfigurationSnapshot,
      current: CapitalConfigurationSnapshot,
    ) => void,
    private readonly mutationBlockedReason: () => string | null = () => null,
    private readonly reservationAuthority?: CapitalReservationAuthority,
  ) {
    this.maximumSafetyCapitalLimit = validateMaximumSafetyCapitalLimit(
      config.maximumSafetyCapitalLimit === undefined ? HARD_MAXIMUM_CAPITAL_LIMIT : config.maximumSafetyCapitalLimit,
    );
    const activeGlobal = config.globalMaxCapitalAllocation === undefined
      ? this.maximumSafetyCapitalLimit
      : parsePositive(config.globalMaxCapitalAllocation, "globalMaxCapitalAllocation");
    this.assertUnderSafetyLimit(activeGlobal, this.maximumSafetyCapitalLimit);
    this.activeGlobalCapitalLimit = activeGlobal;

    const allocations = config.exchangeAllocations ?? {};
    for (const [exchange, value] of Object.entries(allocations)) {
      if (value === undefined) continue;
      this.assertKnownExchange(exchange);
      const amount = this.parseNonNegative(value, `exchangeAllocations.${exchange}`);
      this.exchangeAllocations.set(exchange, amount);
    }

    this.validateAllocationSum(this.activeGlobalCapitalLimit, this.exchangeAllocations);
  }

  updateConfig(
    config: CapitalAllocationUpdateConfig,
  ): CapitalAllocationStatus {
    this.assertMutationAllowed();
    if (this.committingConfiguration) throw new Error("A capital configuration update is already committing.");
    if (Object.hasOwn(config, "maximumSafetyCapitalLimit")) {
      throw new Error("Maximum safety capital limit is startup-only configuration.");
    }
    if (
      config.globalMaxCapitalAllocation === undefined &&
      config.exchangeAllocations === undefined
    ) {
      throw new Error("Capital configuration update is empty.");
    }

    const nextGlobal = config.globalMaxCapitalAllocation === undefined
      ? this.activeGlobalCapitalLimit
      : parsePositive(config.globalMaxCapitalAllocation, "globalMaxCapitalAllocation");
    this.assertUnderSafetyLimit(nextGlobal, this.maximumSafetyCapitalLimit);

    const nextAllocations = new Map(this.exchangeAllocations);
    if (config.exchangeAllocations !== undefined) {
      for (const [exchange, value] of Object.entries(config.exchangeAllocations)) {
        if (value === undefined) continue;
        this.assertKnownExchange(exchange);
        const amount = this.parseNonNegative(value, `exchangeAllocations.${exchange}`);
        nextAllocations.set(exchange, amount);
      }
    }

    const lowersGlobalLimit = nextGlobal.lt(this.activeGlobalCapitalLimit);
    const lowersExchangeLimit = [...this.exchangeAllocations].some(
      ([exchange, current]) => (nextAllocations.get(exchange) ?? new Decimal(0)).lt(current),
    );
    if (this.hasOngoingExecutions() && (lowersGlobalLimit || lowersExchangeLimit)) {
      throw new Error("Capital limits cannot be reduced while executions are active or unresolved.");
    }

    this.validateAllocationSum(nextGlobal, nextAllocations);
    const exposures = this.getActiveExposureSnapshot();
    if (exposures.global.gt(nextGlobal)) {
      throw new Error("Global capital allocation cannot be reduced below active reservations.");
    }
    for (const [exchange, exposure] of exposures.exchanges) {
      const allocation = nextAllocations.get(exchange) ?? new Decimal(0);
      if (exposure.gt(allocation)) {
        throw new Error(`Capital allocation for ${exchange} cannot be reduced below active reservations.`);
      }
    }

    this.committingConfiguration = true;
    try {
      this.commitConfiguration?.(this.configurationSnapshot(nextGlobal, nextAllocations), this.getConfiguration());
      this.activeGlobalCapitalLimit = nextGlobal;
      this.exchangeAllocations = nextAllocations;
    } finally {
      this.committingConfiguration = false;
    }
    return this.getStatus();
  }

  reserve(
    reservation: CapitalReservation,
    wallet: Pick<VirtualWallet, "getBalance">,
  ): CapitalCheckResult {
    const validation = this.validateReservation(reservation, wallet);
    if (!validation.allowed) return { allowed: false, reason: validation.reason };
    const { amount, quantity, quoteAsset, quantityAsset, buyQuoteRequired, sellBaseRequired } = validation;

    let reservationId: string;
    try {
      reservationId = randomUUID();
    } catch {
      return { allowed: false, reason: "Could not generate a capital reservation ID." };
    }
    if (this.reservations.has(reservationId)) {
      return { allowed: false, reason: "Generated capital reservation ID is not unique." };
    }

    const record = this.freezeReservation({
      id: reservationId,
      buyExchange: reservation.buyExchange,
      sellExchange: reservation.sellExchange,
      amount: amount.toString(),
      quoteAsset,
      quantityAsset,
      quantity: quantity.toString(),
      ...(reservation.buyQuoteRequired === undefined ? {} : { buyQuoteRequired: buyQuoteRequired.toString() }),
      ...(reservation.sellBaseRequired === undefined ? {} : { sellBaseRequired: sellBaseRequired.toString() }),
      executionId: reservation.executionId ?? null,
      status: "ACTIVE",
    });

    // The reservation record is the source of truth for exposure, so one map
    // insertion commits identity and accounting together.
    this.reservations.set(reservationId, record);

    return {
      allowed: true,
      effectiveAmount: amount.toString(),
      reservationId,
    };
  }

  getFundingStatus(reservation: CapitalReservation, wallet: Pick<VirtualWallet, "getBalance">): "funded" | "unfunded" | "unknown" {
    const result = this.validateReservation(reservation, wallet);
    return result.allowed ? "funded" : result.funding;
  }

  checkReservation(reservation: CapitalReservation, wallet: Pick<VirtualWallet, "getBalance">):
    { allowed: true } | Extract<ReservationValidation, { allowed: false }> {
    const result = this.validateReservation(reservation, wallet);
    return result.allowed ? { allowed: true } : result;
  }

  private validateReservation(
    reservation: CapitalReservation,
    wallet: Pick<VirtualWallet, "getBalance">,
  ): ReservationValidation {
    const blocked = this.getMutationBlockReason();
    if (blocked !== null) return { allowed: false, reason: blocked, funding: "unknown" };
    if (this.committingConfiguration) {
      return { allowed: false, reason: "A capital configuration update is committing.", funding: "unknown" };
    }
    let amount: Decimal;
    let quantity: Decimal;
    let quoteAsset: string;
    let quantityAsset: string;
    let buyQuoteRequired: Decimal;
    let sellBaseRequired: Decimal;

    try {
      amount = parsePositive(reservation.amount, "reservation amount");
      quantity = parsePositive(reservation.quantity, "reservation quantity");
      quoteAsset = this.parseAsset(reservation.quoteAsset, "quote asset");
      quantityAsset = this.parseAsset(reservation.quantityAsset, "quantity asset");
      if (quoteAsset !== "USDT") throw new Error("Paper capital reservations require a USDT quote.");
      buyQuoteRequired = parsePositive(reservation.buyQuoteRequired ?? reservation.amount, "buy quote requirement");
      sellBaseRequired = parsePositive(reservation.sellBaseRequired ?? reservation.quantity, "sell base requirement");
      if (buyQuoteRequired.gt(amount) || sellBaseRequired.lt(quantity)) {
        throw new Error("Wallet requirements do not match the capital reservation.");
      }
    } catch (error) {
      return {
        allowed: false,
        reason: error instanceof Error ? error.message : "Invalid capital reservation.",
        funding: "unknown",
      };
    }

    if (reservation.buyExchange === reservation.sellExchange) {
      return { allowed: false, reason: "Buy and sell exchanges must be different.", funding: "unknown" };
    }
    if (
      reservation.executionId !== undefined &&
      (typeof reservation.executionId !== "string" || !reservation.executionId.trim())
    ) {
      return { allowed: false, reason: "Invalid execution ID.", funding: "unknown" };
    }

    const buyAllocation = this.exchangeAllocations.get(reservation.buyExchange);
    const sellAllocation = this.exchangeAllocations.get(reservation.sellExchange);
    if (!buyAllocation || buyAllocation.lte(0) || !sellAllocation || sellAllocation.lte(0)) {
      return {
        allowed: false,
        reason: "Per-exchange capital allocation is missing or zero.",
        funding: "unfunded",
      };
    }

    let buyBalance: Decimal;
    let sellBalance: Decimal;
    try {
      buyBalance = new Decimal(wallet.getBalance(reservation.buyExchange, quoteAsset));
      sellBalance = new Decimal(wallet.getBalance(reservation.sellExchange, quantityAsset));
    } catch {
      return { allowed: false, reason: "Unable to validate available wallet balances.", funding: "unknown" };
    }
    if (!buyBalance.isFinite() ||
        this.getReservedWalletBalance(reservation.buyExchange, quoteAsset).plus(buyQuoteRequired).gt(buyBalance)) {
      return {
        allowed: false,
        reason: `Insufficient available ${quoteAsset} balance on ${reservation.buyExchange}.`,
        funding: buyBalance.isFinite() ? "unfunded" : "unknown",
      };
    }
    if (!sellBalance.isFinite() ||
        this.getReservedWalletBalance(reservation.sellExchange, quantityAsset).plus(sellBaseRequired).gt(sellBalance)) {
      return {
        allowed: false,
        reason: `Insufficient available ${quantityAsset} balance on ${reservation.sellExchange}.`,
        funding: sellBalance.isFinite() ? "unfunded" : "unknown",
      };
    }

    const exposures = this.getActiveExposureSnapshot();
    const buyExposure = exposures.exchanges.get(reservation.buyExchange) ?? new ExposureDecimal(0);
    const sellExposure = exposures.exchanges.get(reservation.sellExchange) ?? new ExposureDecimal(0);
    if (exposures.global.plus(new ExposureDecimal(amount).mul(2)).gt(this.activeGlobalCapitalLimit) ||
        buyExposure.plus(amount).gt(buyAllocation) || sellExposure.plus(amount).gt(sellAllocation)) {
      return {
        allowed: false,
        reason: "Effective usable capital is below the requested paired-cycle amount.",
        funding: "unfunded",
      };
    }

    return { allowed: true, amount, quantity, quoteAsset, quantityAsset, buyQuoteRequired, sellBaseRequired };
  }

  associateExecution(
    reservationId: string,
    executionId: string,
  ): CapitalReservationAssociationResult {
    this.assertMutationAllowed();
    const current = this.reservations.get(reservationId);
    if (!current) {
      return { associated: false, reservationId, reason: "unknown_reservation" };
    }
    if (current.status !== "ACTIVE") {
      return { associated: false, reservationId, reason: "reservation_not_active" };
    }
    if (typeof executionId !== "string" || !executionId.trim()) {
      return { associated: false, reservationId, reason: "execution_mismatch" };
    }
    if (current.executionId !== null) {
      return current.executionId === executionId
        ? { associated: true, reservationId }
        : { associated: false, reservationId, reason: "execution_mismatch" };
    }

    this.reservations.set(reservationId, this.freezeReservation({
      ...current,
      executionId,
    }));
    return { associated: true, reservationId };
  }

  rollbackReservationCreation(reservationId: string, executionId?: string): void {
    // A rolled-back SQLite creation can poison writes while its absence can still be read.
    const blocked = this.mutationBlockedReason();
    if (blocked !== null) throw new Error(blocked);
    const current = this.reservations.get(reservationId);
    if (!current && this.reservationAuthority) return;
    if (!current || current.status !== "ACTIVE" ||
        (current.executionId !== null && current.executionId !== executionId)) {
      throw new Error("Only a new active reservation associated with this execution can be rolled back.");
    }
    if (this.reservationAuthority?.getCommittedReservationStatus(reservationId, current.executionId)) {
      throw new Error("A durably recorded or active execution reservation cannot be rolled back.");
    }
    this.reservations.delete(reservationId);
  }

  release(
    reservationId: string,
    owner?: CapitalReservationOwnership,
    beforeRelease?: () => void,
  ): CapitalReleaseResult {
    const blocked = this.getMutationBlockReason();
    if (blocked !== null) return { status: "rejected", reservationId, reason: blocked };
    const current = this.reservations.get(reservationId);
    if (!current) return { status: "unknown", reservationId };

    if (owner && !this.matchesOwner(current, owner)) {
      return {
        status: "rejected",
        reservationId,
        reason: "Reservation ownership does not match the supplied execution context.",
      };
    }

    if (current.status === "RELEASED") {
      return { status: "already_released", reservationId };
    }

    if (this.reservationAuthority &&
        this.reservationAuthority.getCommittedReservationStatus(reservationId, current.executionId) !== "RELEASED") {
      return { status: "rejected", reservationId, reason: "Capital release requires committed execution settlement." };
    }
    beforeRelease?.();
    this.reservations.set(reservationId, this.freezeReservation({
      ...current,
      status: "RELEASED",
    }));
    return {
      status: "released",
      reservationId,
      amount: current.amount,
    };
  }

  getReservations(): CapitalReservationRecord[] {
    return [...this.reservations.values()].map((reservation) =>
      this.freezeReservation(reservation),
    );
  }

  hasActiveReservations(): boolean {
    for (const reservation of this.reservations.values()) {
      if (reservation.status === "ACTIVE") return true;
    }
    return false;
  }

  restoreReservations(records: readonly CapitalReservationRecord[]): void {
    this.assertMutationAllowed();
    if (this.committingConfiguration) throw new Error("Cannot restore reservations during a capital configuration update.");
    if (this.reservationsRestored || this.reservations.size > 0) {
      throw new Error("Cannot hydrate capital reservations after allocation has begun.");
    }
    const executionIds = new Set<string>();
    const restored = new Map<string, CapitalReservationRecord>();
    for (const record of records) {
      this.assertKnownExchange(record.buyExchange);
      this.assertKnownExchange(record.sellExchange);
      const amount = parsePositive(record.amount, "reservation amount");
      const quantity = parsePositive(record.quantity, "reservation quantity");
      if (!record.id.trim() || !record.executionId ||
          record.buyExchange === record.sellExchange ||
          (record.status !== "ACTIVE" && record.status !== "RELEASED") ||
          restored.has(record.id) || executionIds.has(record.executionId)) {
        throw new Error(`Invalid or duplicate persisted capital reservation ${record.id}.`);
      }
      executionIds.add(record.executionId);
      restored.set(record.id, this.freezeReservation({
        ...record,
        amount: amount.toString(),
        quantity: quantity.toString(),
        quoteAsset: this.parseAsset(record.quoteAsset, "reservation quote asset"),
        quantityAsset: this.parseAsset(record.quantityAsset, "reservation quantity asset"),
      }));
    }
    const exposure = this.getActiveExposureSnapshot(restored.values());
    if (exposure.global.gt(this.activeGlobalCapitalLimit)) {
      throw new Error("Persisted reservations exceed the active global capital limit.");
    }
    for (const [exchange, amount] of exposure.exchanges) {
      const limit = this.exchangeAllocations.get(exchange);
      if (limit === undefined) {
        throw new Error(`Persisted reservations require an explicit ${exchange} capital allocation.`);
      }
      if (amount.gt(limit)) {
        throw new Error(`Persisted reservations exceed the ${exchange} capital allocation.`);
      }
    }
    for (const [id, reservation] of restored) this.reservations.set(id, reservation);
    this.reservationsRestored = true;
  }

  getStatus(activeReservationLimit?: number): CapitalAllocationStatus {
    const { globalMaxCapitalAllocation, exchangeAllocations } = this.getConfiguration();
    const exposures = this.getActiveExposureSnapshot();
    const activeExchangeExposure: Partial<Record<ExchangeId, string>> = {};
    for (const [exchange, amount] of exposures.exchanges) {
      activeExchangeExposure[exchange] = amount.toString();
    }

    return {
      activeGlobalCapitalLimit: globalMaxCapitalAllocation,
      globalMaxCapitalAllocation,
      exchangeAllocations,
      activeGlobalExposure: exposures.global.toString(),
      activeExchangeExposure,
      reservations: activeReservationLimit === undefined ? this.getReservations() : this.getActiveReservations(activeReservationLimit),
      mode: "paper-only",
      executionReady: false,
    };
  }

  private getActiveReservations(limit: number): CapitalReservationRecord[] {
    const active: CapitalReservationRecord[] = [];
    for (const reservation of this.reservations.values()) {
      if (active.length >= limit) break;
      if (reservation.status === "ACTIVE") active.push(this.freezeReservation(reservation));
    }
    return active;
  }

  getConfiguration(): CapitalConfigurationSnapshot {
    return this.configurationSnapshot(this.activeGlobalCapitalLimit, this.exchangeAllocations);
  }

  usesReservationPersistence(persistence: CapitalReservationAuthority): boolean {
    return this.reservationAuthority === persistence;
  }

  getMutationBlockReason(): string | null {
    return this.mutationBlockedReason() ?? this.reservationAuthority?.getWriteBlockReason() ?? null;
  }

  private assertMutationAllowed(): void {
    const blocked = this.getMutationBlockReason();
    if (blocked !== null) throw new Error(blocked);
  }

  private configurationSnapshot(global: Decimal, allocations: ReadonlyMap<ExchangeId, Decimal>): CapitalConfigurationSnapshot {
    const exchangeAllocations: Partial<Record<ExchangeId, string>> = {};
    for (const [exchange, amount] of allocations) exchangeAllocations[exchange] = amount.toString();
    return {
      maximumSafetyCapitalLimit: this.maximumSafetyCapitalLimit.toString(),
      globalMaxCapitalAllocation: global.toString(),
      exchangeAllocations,
    };
  }

  private matchesOwner(
    reservation: CapitalReservationRecord,
    owner: CapitalReservationOwnership,
  ): boolean {
    return (owner.buyExchange === undefined || owner.buyExchange === reservation.buyExchange) &&
      (owner.sellExchange === undefined || owner.sellExchange === reservation.sellExchange) &&
      (owner.executionId === undefined || owner.executionId === reservation.executionId);
  }

  private getActiveExposureSnapshot(reservations = this.reservations.values()): ExposureSnapshot {
    let global = new ExposureDecimal(0);
    const exchanges = new Map<ExchangeId, Decimal>();
    for (const reservation of reservations) {
      if (reservation.status !== "ACTIVE") continue;
      const amount = new ExposureDecimal(reservation.amount);
      global = global.plus(amount.mul(2));
      exchanges.set(
        reservation.buyExchange,
        (exchanges.get(reservation.buyExchange) ?? new ExposureDecimal(0)).plus(amount),
      );
      exchanges.set(
        reservation.sellExchange,
        (exchanges.get(reservation.sellExchange) ?? new ExposureDecimal(0)).plus(amount),
      );
    }
    return { global, exchanges };
  }

  getReservedWalletBalance(exchange: ExchangeId, asset: string, exceptReservationId?: string): Decimal {
    let reserved = new ExposureDecimal(0);
    for (const reservation of this.reservations.values()) {
      if (reservation.status !== "ACTIVE" || reservation.id === exceptReservationId) continue;
      if (reservation.buyExchange === exchange && reservation.quoteAsset === asset) {
        reserved = reserved.plus(reservation.buyQuoteRequired ?? reservation.amount);
      }
      if (reservation.sellExchange === exchange && reservation.quantityAsset === asset) {
        reserved = reserved.plus(reservation.sellBaseRequired ?? reservation.quantity);
      }
    }
    return reserved;
  }

  private freezeReservation(
    reservation: CapitalReservationRecord,
  ): CapitalReservationRecord {
    return Object.freeze({ ...reservation });
  }

  private assertUnderSafetyLimit(activeGlobal: Decimal, maximumSafety: Decimal): void {
    if (activeGlobal.gt(maximumSafety)) {
      throw new Error("Active global capital limit cannot exceed the maximum safety capital limit.");
    }
  }

  private assertKnownExchange(exchange: string): asserts exchange is ExchangeId {
    if (exchange !== "binance" && exchange !== "bybit" && exchange !== "okx") {
      throw new Error(`Unknown exchange capital allocation: ${exchange}.`);
    }
  }

  private validateAllocationSum(
    global: Decimal,
    allocations: ReadonlyMap<ExchangeId, Decimal>,
  ): void {
    let sum = new ExposureDecimal(0);
    for (const amount of allocations.values()) sum = sum.plus(amount);
    if (sum.gt(global)) {
      throw new Error("Combined exchange allocations exceed the global capital cap.");
    }
  }

  private parseNonNegative(value: string, name: string): Decimal {
    const decimal = parseDecimal(value, name);
    if (decimal.lt(0)) throw new Error(`${name} cannot be negative.`);
    return decimal;
  }

  private parseAsset(value: string, name: string): string {
    if (typeof value !== "string" || !value.trim()) {
      throw new Error(`Invalid ${name}.`);
    }
    return value.trim().toUpperCase();
  }
}
