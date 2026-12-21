export interface TradeCooldownConfig {
  maxConsecutiveFailures: number;
  cooldownMs: number;
}

export interface TradeCooldownStatus {
  coolingDown: boolean;
  consecutiveFailures: number;
  cooldownUntil: number | null;
  remainingMs: number;
}

export class TradeCooldown {
  private consecutiveFailures = 0;
  private cooldownUntil: number | null = null;

  constructor(private readonly config: TradeCooldownConfig) {
    if (
      !Number.isInteger(config.maxConsecutiveFailures) ||
      config.maxConsecutiveFailures <= 0
    ) {
      throw new Error("maxConsecutiveFailures must be a positive integer");
    }

    if (!Number.isFinite(config.cooldownMs) || config.cooldownMs <= 0) {
      throw new Error("cooldownMs must be a positive finite number");
    }
  }

  private validateTimestamp(now: number): void {
    if (!Number.isFinite(now) || now < 0) {
      throw new Error("Timestamp must be a non-negative finite number");
    }
  }

  private refresh(now: number): void {
    this.validateTimestamp(now);

    if (this.cooldownUntil !== null && now >= this.cooldownUntil) {
      this.cooldownUntil = null;
      this.consecutiveFailures = 0;
    }
  }

  canTrade(now = Date.now()): boolean {
    return !this.getStatus(now).coolingDown;
  }

  recordFailure(now = Date.now()): TradeCooldownStatus {
    this.refresh(now);

    if (this.cooldownUntil !== null) {
      return this.getStatus(now);
    }

    this.consecutiveFailures += 1;

    if (this.consecutiveFailures >= this.config.maxConsecutiveFailures) {
      this.cooldownUntil = now + this.config.cooldownMs;
    }

    return this.getStatus(now);
  }

  recordSuccess(now = Date.now()): TradeCooldownStatus {
    this.validateTimestamp(now);

    this.consecutiveFailures = 0;
    this.cooldownUntil = null;

    return this.getStatus(now);
  }

  createAccountingRollback(): () => void {
    const { consecutiveFailures, cooldownUntil } = this;
    return () => {
      this.consecutiveFailures = consecutiveFailures;
      this.cooldownUntil = cooldownUntil;
    };
  }

  restorePersistentState(
    consecutiveFailures: number,
    cooldownUntil: number | null,
    now = Date.now(),
  ): void {
    if (this.consecutiveFailures !== 0 || this.cooldownUntil !== null) {
      throw new Error("Cannot hydrate trade cooldown after risk activity has begun.");
    }
    if (!Number.isInteger(consecutiveFailures) || consecutiveFailures < 0 ||
        (cooldownUntil !== null && (!Number.isSafeInteger(cooldownUntil) || cooldownUntil < 0))) {
      throw new Error("Invalid persisted trade cooldown state.");
    }
    this.consecutiveFailures = consecutiveFailures;
    this.cooldownUntil = cooldownUntil;
    this.refresh(now);
  }

  getStatus(now = Date.now()): TradeCooldownStatus {
    this.refresh(now);
    return this.peekStatus(now);
  }

  peekStatus(now: number): TradeCooldownStatus {
    this.validateTimestamp(now);
    const expired = this.cooldownUntil !== null && now >= this.cooldownUntil;
    const cooldownUntil = expired ? null : this.cooldownUntil;

    return Object.freeze({
      coolingDown: cooldownUntil !== null,
      consecutiveFailures: expired ? 0 : this.consecutiveFailures,
      cooldownUntil,
      remainingMs: cooldownUntil === null ? 0 : cooldownUntil - now,
    });
  }
}
