import { Decimal } from "decimal.js";
import type { ArbitrageOpportunity } from "../arbitrage/arbitrage-scanner.js";
import { TradeCooldown } from "./trade-cooldown.js";

export interface RiskManagerConfig {
  readonly maxTradeExposure: string;
  readonly maxDailyLoss: string;
  readonly minNetProfit: string;
  readonly maxConsecutiveFailedTrades: number;
  readonly cooldownMs?: number;
  readonly maxDailyTrades?: number;
}

export interface RiskCheckResult {
  readonly allowed: boolean;
  readonly reasons: string[];
}

export interface RiskManagerStatus {
  readonly dailyNetProfit: string;
  readonly consecutiveFailedTrades: number;
  readonly paused: boolean;
  readonly date: string;
  readonly coolingDown: boolean;
  readonly cooldownUntil: number | null;
  readonly remainingCooldownMs: number;
  readonly dailyTradeCount: number;
  readonly maxDailyTrades: number | null;
}

export interface PersistedRiskDailyState {
  readonly date: string;
  readonly dailyNetProfit: string;
  readonly dailyTradeCount: number;
  readonly consecutiveFailedTrades: number;
  readonly cooldownUntil: number | null;
}

export class RiskManager {
  private dailyNetProfit = new Decimal(0);
  private dailyTradeCount = 0;
  private currentDate: string;

  private readonly maxTradeExposure: Decimal;
  private readonly maxDailyLoss: Decimal;
  private readonly minNetProfit: Decimal;
  private readonly tradeCooldown: TradeCooldown;
  private readonly maxDailyTrades: number | null;
  private persistentStateRestored = false;

  constructor(config: RiskManagerConfig) {
    this.maxTradeExposure = this.parsePositiveConfig(
      config.maxTradeExposure,
      "maxTradeExposure",
    );

    this.maxDailyLoss = this.parsePositiveConfig(
      config.maxDailyLoss,
      "maxDailyLoss",
    );

    this.minNetProfit = this.parseNonNegativeConfig(
      config.minNetProfit,
      "minNetProfit",
    );

    if (
      !Number.isInteger(config.maxConsecutiveFailedTrades) ||
      config.maxConsecutiveFailedTrades <= 0
    ) {
      throw new Error("Invalid maxConsecutiveFailedTrades");
    }

    if (
      config.maxDailyTrades !== undefined &&
      (!Number.isInteger(config.maxDailyTrades) || config.maxDailyTrades <= 0)
    ) {
      throw new Error("Invalid maxDailyTrades");
    }

    this.maxDailyTrades = config.maxDailyTrades ?? null;

    this.tradeCooldown = new TradeCooldown({
      maxConsecutiveFailures: config.maxConsecutiveFailedTrades,
      cooldownMs: config.cooldownMs ?? 60_000,
    });

    this.currentDate = this.getUtcDate(Date.now());
  }

  evaluate(
    opportunity: ArbitrageOpportunity,
    now = Date.now(),
  ): RiskCheckResult {
    this.refreshDailyState(now);
    return this.checkLimits(opportunity, true, this.tradeCooldown.getStatus(now));
  }

  check(opportunity: ArbitrageOpportunity, now = Date.now()): RiskCheckResult {
    const cooldownStatus = this.tradeCooldown.peekStatus(now);
    return this.checkLimits(opportunity, this.getUtcDate(now) === this.currentDate, cooldownStatus);
  }

  private checkLimits(
    opportunity: ArbitrageOpportunity,
    sameDay: boolean,
    cooldownStatus: ReturnType<TradeCooldown["getStatus"]>,
  ): RiskCheckResult {
    const reasons: string[] = [];

    if (
      sameDay && this.maxDailyTrades !== null &&
      this.dailyTradeCount >= this.maxDailyTrades
    ) {
      reasons.push("Maximum daily trade limit reached.");
    }

    if (cooldownStatus.coolingDown) {
      reasons.push(
        `Trade cooldown active. Retry in ${cooldownStatus.remainingMs}ms.`,
      );
    }

    if (sameDay && this.dailyNetProfit.lte(this.maxDailyLoss.negated())) {
      reasons.push("Maximum daily loss limit reached.");
    }

    let exposure: Decimal;
    let buyFee: Decimal;
    let netProfit: Decimal;

    try {
      const buyCost = new Decimal(opportunity.result.buyCost);
      buyFee = new Decimal(opportunity.result.buyFee);
      netProfit = new Decimal(opportunity.result.netProfit);

      exposure = buyCost.plus(buyFee);
    } catch {
      return {
        allowed: false,
        reasons: ["Invalid opportunity risk values."],
      };
    }

    if (
      !exposure.isFinite() ||
      !buyFee.isFinite() ||
      !netProfit.isFinite() ||
      exposure.lte(0) ||
      buyFee.lt(0)
    ) {
      return {
        allowed: false,
        reasons: ["Invalid opportunity risk values."],
      };
    }

    if (exposure.gt(this.maxTradeExposure)) {
      reasons.push("Maximum trade exposure exceeded.");
    }

    if (netProfit.lt(this.minNetProfit)) {
      reasons.push("Minimum net profit requirement not met.");
    }

    if (opportunity.result.profitable !== true || !netProfit.gt(0)) {
      reasons.push("Opportunity is not profitable.");
    }

    return {
      allowed: reasons.length === 0,
      reasons,
    };
  }

  recordExecution(
    success: boolean,
    netProfit?: string,
    now = Date.now(),
  ): void {
    this.refreshDailyState(now);

    if (!success) {
      this.tradeCooldown.recordFailure(now);
      return;
    }

    if (netProfit === undefined) {
      throw new Error("Net profit is required for successful execution.");
    }

    let profit: Decimal;

    try {
      profit = new Decimal(netProfit);
    } catch {
      throw new Error("Invalid execution net profit.");
    }

    if (!profit.isFinite()) {
      throw new Error("Invalid execution net profit.");
    }

    this.dailyNetProfit = this.dailyNetProfit.plus(profit);
    this.dailyTradeCount += 1;
    this.tradeCooldown.recordSuccess(now);
  }

  /** Add realized paper P&L from an incomplete paired cycle without counting a completed trade. */
  recordRealizedPnl(amount: string, now = Date.now()): void {
    this.refreshDailyState(now);
    let realized: Decimal;
    try {
      realized = new Decimal(amount);
    } catch {
      throw new Error("Invalid realized P&L.");
    }
    if (!realized.isFinite()) throw new Error("Invalid realized P&L.");
    this.dailyNetProfit = this.dailyNetProfit.plus(realized);
  }

  /** Undo staged accounting if its synchronous durable transaction fails. */
  createAccountingRollback(): () => void {
    const { currentDate, dailyNetProfit, dailyTradeCount } = this;
    const rollbackCooldown = this.tradeCooldown.createAccountingRollback();
    return () => {
      this.currentDate = currentDate;
      this.dailyNetProfit = dailyNetProfit;
      this.dailyTradeCount = dailyTradeCount;
      rollbackCooldown();
    };
  }

  restorePersistentState(
    state: PersistedRiskDailyState | undefined,
    now = Date.now(),
  ): void {
    if (this.persistentStateRestored) {
      throw new Error("Risk state has already been hydrated.");
    }
    if (!Number.isSafeInteger(now) || now < 0) throw new Error("Invalid risk hydration timestamp.");
    const today = this.getUtcDate(now);
    this.currentDate = today;
    if (state) {
      const stateDateTimestamp = Date.parse(`${state.date}T00:00:00.000Z`);
      if (!Number.isFinite(stateDateTimestamp) ||
          this.getUtcDate(stateDateTimestamp) !== state.date || state.date > today) {
        throw new Error("Invalid persisted risk state date.");
      }
      let profit: Decimal;
      try {
        profit = new Decimal(state.dailyNetProfit);
      } catch {
        throw new Error("Invalid persisted daily net P&L.");
      }
      if (!profit.isFinite() || !Number.isInteger(state.dailyTradeCount) ||
          state.dailyTradeCount < 0) {
        throw new Error("Invalid persisted daily risk state.");
      }
      if (state.date === today) {
        this.dailyNetProfit = profit;
        this.dailyTradeCount = state.dailyTradeCount;
      }
      this.tradeCooldown.restorePersistentState(
        state.consecutiveFailedTrades,
        state.cooldownUntil,
        now,
      );
    }
    this.persistentStateRestored = true;
  }

  getStatus(now = Date.now()): RiskManagerStatus {
    this.refreshDailyState(now);

    const cooldownStatus = this.tradeCooldown.getStatus(now);

    return {
      dailyNetProfit: this.dailyNetProfit.toString(),
      consecutiveFailedTrades: cooldownStatus.consecutiveFailures,
      paused:
        this.dailyNetProfit.lte(this.maxDailyLoss.negated()) ||
        cooldownStatus.coolingDown,
      date: this.currentDate,
      coolingDown: cooldownStatus.coolingDown,
      cooldownUntil: cooldownStatus.cooldownUntil,
      remainingCooldownMs: cooldownStatus.remainingMs,
      dailyTradeCount: this.dailyTradeCount,
      maxDailyTrades: this.maxDailyTrades,
    };
  }

  private refreshDailyState(now: number): void {
    if (!Number.isFinite(now)) {
      throw new Error("Invalid timestamp.");
    }

    const date = this.getUtcDate(now);

    if (date !== this.currentDate) {
      this.currentDate = date;
      this.dailyNetProfit = new Decimal(0);
      this.dailyTradeCount = 0;
    }
  }

  private getUtcDate(timestamp: number): string {
    return new Date(timestamp).toISOString().slice(0, 10);
  }

  private parsePositiveConfig(value: string, name: string): Decimal {
    const decimal = this.parseConfig(value, name);

    if (decimal.lte(0)) {
      throw new Error(`${name} must be greater than zero.`);
    }

    return decimal;
  }

  private parseNonNegativeConfig(value: string, name: string): Decimal {
    const decimal = this.parseConfig(value, name);

    if (decimal.lt(0)) {
      throw new Error(`${name} cannot be negative.`);
    }

    return decimal;
  }

  private parseConfig(value: string, name: string): Decimal {
    let decimal: Decimal;

    try {
      decimal = new Decimal(value);
    } catch {
      throw new Error(`Invalid ${name}.`);
    }

    if (!decimal.isFinite()) {
      throw new Error(`Invalid ${name}.`);
    }

    return decimal;
  }
}
