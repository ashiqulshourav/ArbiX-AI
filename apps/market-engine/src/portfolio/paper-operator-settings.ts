import { Decimal } from "decimal.js";
import type { PaperOperatorPolicy, PaperOperatorSettingsView, TerminalInstrumentId, TerminalProduct } from "@arbix/shared-types";
import type { EngineDatabase } from "../persistence/database.js";

const defaults: PaperOperatorPolicy = {
  spotBudget: null, futuresBudget: null, spotEntries: true, futuresEntries: true,
  allowOnly: false, allow: [], block: [], monthlyLoss: null, maxExposure: null, maxPositionLoss: null,
  maxMinutes: null, maxEntries: null, maxOpenPositions: null, entryCooldownSeconds: null, maxLeverage: null, maxTier: null, disabledStrategies: [],
  mutedNewsSources: [], maxBookAgeMs: null,
  binanceSpotAllocation: null, binanceFuturesAllocation: null,
};
export type PaperSessionDefaults = Pick<PaperOperatorPolicy, "maxMinutes" | "maxEntries">;
const tiers = ["NORMAL", "MEDIUM", "HIGH"] as const;
const keys = Object.keys(defaults) as (keyof PaperOperatorPolicy)[];
const allocations = [["binanceSpotAllocation", "spot"], ["binanceFuturesAllocation", "usdm"]] as const;
const optionalKeys = new Set<keyof PaperOperatorPolicy>([...allocations.map(([key]) => key), "maxOpenPositions", "entryCooldownSeconds"]);
type Balances = PaperOperatorSettingsView["balances"];
type Monthly = NonNullable<PaperOperatorSettingsView["monthly"]>;

function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an operator policy object.");
  return value as Record<string, unknown>;
}

function validated(value: unknown, ceiling: string): PaperOperatorPolicy {
  const row = record(value);
  if (Object.keys(row).some((key) => !Object.hasOwn(defaults, key)) ||
      !keys.every((key) => optionalKeys.has(key) || Object.hasOwn(row, key))) throw new Error("Operator policy fields are incomplete or unknown.");
  const amount = (field: keyof PaperOperatorPolicy, zero = false) => {
    const value = row[field];
    if (value === null || value === undefined && optionalKeys.has(field)) return null;
    if (typeof value !== "string" || !/^\d{1,3}(\.\d{1,8})?$/.test(value) || new Decimal(value).gt(ceiling) || !zero && new Decimal(value).lte(0)) {
      throw new Error(`${field} must be ${zero ? "nonnegative" : "positive"} and at most the ${ceiling} USDT paper ceiling.`);
    }
    return new Decimal(value).toFixed();
  };
  const integer = (field: keyof PaperOperatorPolicy, min: number, max: number) => {
    const value = row[field];
    if (value === null || value === undefined && optionalKeys.has(field)) return null;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${field} must be a whole number from ${min} to ${max}.`);
    return value;
  };
  const flag = (field: keyof PaperOperatorPolicy) => {
    const value = row[field];
    if (typeof value !== "boolean") throw new Error(`${field} must be true or false.`);
    return value;
  };
  const list = (field: keyof PaperOperatorPolicy, pattern: RegExp) => {
    const value = row[field];
    if (!Array.isArray(value) || value.length > 64 || value.some((item) => typeof item !== "string" || !pattern.test(item))) {
      throw new Error(`${field} supports up to 64 valid, case-sensitive identifiers.`);
    }
    return [...new Set(value as string[])].sort();
  };
  const instrument = /^(?:binance:(?:spot|usdm):)?[\p{L}\p{N}][\p{L}\p{N}_-]{0,63}$/u;
  const allow = list("allow", instrument);
  const allowOnly = flag("allowOnly");
  if (allowOnly && !allow.length) throw new Error("Allowlist mode requires at least one instrument or base asset.");
  const maxTier = tiers.find((tier) => row.maxTier === tier) ?? null;
  if (row.maxTier !== null && maxTier === null) throw new Error("Unknown Futures risk tier.");
  return { spotBudget: amount("spotBudget", true), futuresBudget: amount("futuresBudget", true),
    spotEntries: flag("spotEntries"), futuresEntries: flag("futuresEntries"), allowOnly, allow, block: list("block", instrument),
    monthlyLoss: amount("monthlyLoss"), maxExposure: amount("maxExposure"), maxPositionLoss: amount("maxPositionLoss"),
    maxMinutes: integer("maxMinutes", 1, 480), maxEntries: integer("maxEntries", 1, 1000),
    maxOpenPositions: integer("maxOpenPositions", 1, 50), entryCooldownSeconds: integer("entryCooldownSeconds", 1, 300),
    maxLeverage: integer("maxLeverage", 1, 125), maxTier, maxBookAgeMs: integer("maxBookAgeMs", 250, 15_000),
    disabledStrategies: list("disabledStrategies", /^[a-zA-Z0-9@_.:-]{1,64}$/), mutedNewsSources: list("mutedNewsSources", /^[a-z0-9-]{1,40}$/),
    binanceSpotAllocation: amount("binanceSpotAllocation", true), binanceFuturesAllocation: amount("binanceFuturesAllocation", true) };
}

export class PaperOperatorSettings {
  policy: PaperOperatorPolicy;
  private revision = 0;
  private trippedMonth: string | null = null;
  private monthlyWriteFailed = false;

  constructor(private readonly db: EngineDatabase["connection"], private readonly profile: string, readonly ceiling: string,
    initial?: PaperSessionDefaults) {
    this.policy = initial ? validated({ ...defaults, ...initial }, ceiling) : defaults;
    db.exec(`CREATE TABLE IF NOT EXISTS paper_operator_policy (
      profile TEXT NOT NULL, revision INTEGER NOT NULL, at INTEGER NOT NULL, value TEXT NOT NULL CHECK(json_valid(value)),
      changed TEXT NOT NULL CHECK(json_valid(changed)), PRIMARY KEY(profile,revision)) STRICT;
      CREATE TABLE IF NOT EXISTS paper_operator_month_lock (
      profile TEXT NOT NULL, month TEXT NOT NULL, at INTEGER NOT NULL, loss TEXT NOT NULL, PRIMARY KEY(profile,month)) STRICT;`);
    const saved = db.prepare("SELECT revision,value FROM paper_operator_policy WHERE profile=? ORDER BY revision DESC LIMIT 1")
      .get(profile) as { revision: number; value: string } | undefined;
    if (saved) { this.policy = validated(JSON.parse(saved.value), ceiling); this.revision = saved.revision; }
    const lock = db.prepare("SELECT month FROM paper_operator_month_lock WHERE profile=? ORDER BY month DESC LIMIT 1").get(profile) as { month: string } | undefined;
    this.trippedMonth = lock?.month ?? null;
  }

  view(reason: string | null, balances: Balances, sources: PaperOperatorSettingsView["sources"], monthly: Monthly | null): PaperOperatorSettingsView {
    const audit = this.db.prepare("SELECT revision,at,changed FROM paper_operator_policy WHERE profile=? ORDER BY revision DESC LIMIT 24")
      .all(this.profile) as { revision: number; at: number; changed: string }[];
    return { editable: reason === null, reason, revision: this.revision, policy: this.policy, ceiling: this.ceiling, balances, sources, monthly,
      audit: audit.map(({ changed, ...row }) => ({ ...row, changed: JSON.parse(changed) as string[] })) };
  }

  save(input: unknown, at: number, balances: Balances, sources: PaperOperatorSettingsView["sources"],
    binanceBalances: Balances = { spot: null, usdm: null }) {
    const row = record(input);
    if (Object.keys(row).length !== 2 || row.revision !== this.revision) throw new Error("Settings changed. Reload the current revision before saving.");
    const supplied = record(row.policy);
    const next = validated({ binanceSpotAllocation: this.policy.binanceSpotAllocation,
      binanceFuturesAllocation: this.policy.binanceFuturesAllocation, maxOpenPositions: this.policy.maxOpenPositions,
      entryCooldownSeconds: this.policy.entryCooldownSeconds, ...supplied }, this.ceiling);
    for (const [field, product] of [["spotBudget", "spot"], ["futuresBudget", "usdm"]] as const) {
      const value = next[field];
      const available = balances[product];
      if (value !== null && value !== this.policy[field] && (available === null || new Decimal(value).gt(available))) {
        throw new Error(`${product === "spot" ? "Spot cash" : "Futures available margin"} does not cover the requested paper entry budget.`);
      }
    }
    if (new Decimal(next.spotBudget ?? 0).plus(next.futuresBudget ?? 0).gt(this.ceiling)) throw new Error("Combined paper budgets exceed the hard ceiling.");
    for (const [field, product] of allocations) {
      const value = next[field];
      if (value == null || value === this.policy[field]) continue;
      const available = binanceBalances[product];
      if (available === null) throw new Error(`Refresh and verify available Binance ${product === "spot" ? "Spot USDT" : "Futures USDT margin"} before saving an allocation.`);
      if (new Decimal(value).gt(available)) throw new Error(`Binance ${product === "spot" ? "Spot" : "Futures"} allocation exceeds fresh available USDT.`);
    }
    if (new Decimal(next.binanceSpotAllocation ?? 0).plus(next.binanceFuturesAllocation ?? 0).gt(this.ceiling)) {
      throw new Error("Combined Binance planning allocations exceed the configured planning ceiling.");
    }
    if (next.mutedNewsSources.some((id) => !sources.some((source) => source.id === id) && !this.policy.mutedNewsSources.includes(id))) {
      throw new Error("Select only news sources configured for this profile.");
    }
    const changed = keys.filter((key) => JSON.stringify(next[key]) !== JSON.stringify(this.policy[key]));
    if (!changed.length) return;
    const revision = this.revision + 1;
    this.db.prepare("INSERT INTO paper_operator_policy VALUES(?,?,?,?,?)")
      .run(this.profile, revision, at, JSON.stringify(next), JSON.stringify(changed));
    this.policy = next;
    this.revision = revision;
  }

  permits(id: TerminalInstrumentId, base?: string): boolean {
    const symbol = id.split(":")[2]!;
    const asset = base ?? (symbol.endsWith("USDT") ? symbol.slice(0, -4) : undefined);
    const has = (entries: string[]) => entries.includes(id) || entries.includes(symbol) || asset !== undefined && entries.includes(asset);
    return !has(this.policy.block) && (!this.policy.allowOnly || has(this.policy.allow));
  }

  strategyEnabled(key: string): boolean {
    const unscoped = key.replace(/^research:/, "");
    return !this.policy.disabledStrategies.some((id) => id === key || id === unscoped || id === unscoped.split("@")[0]);
  }

  entryGate(input: { product: TerminalProduct; id: TerminalInstrumentId; strategy: string; now: number; observedAt: number;
    committed: string; exposure: string; loss: string; leverage?: number; tier?: typeof tiers[number] }): string | null {
    const policy = this.policy;
    if (!(input.product === "spot" ? policy.spotEntries : policy.futuresEntries)) return "Operator policy blocks new entries for this product.";
    if (!this.permits(input.id)) return "Operator instrument policy blocks this entry.";
    if (!this.strategyEnabled(input.strategy)) return "Operator policy disables this strategy.";
    if (policy.maxBookAgeMs !== null && (input.observedAt > input.now || input.now - input.observedAt >= policy.maxBookAgeMs)) return "Price evidence exceeds the operator freshness limit.";
    const budget = input.product === "spot" ? policy.spotBudget : policy.futuresBudget;
    if (budget !== null && new Decimal(input.committed).gt(budget)) return "Fee-inclusive commitment exceeds the operator paper budget.";
    if (policy.maxExposure !== null && new Decimal(input.exposure).gt(policy.maxExposure)) return "Combined exposure exceeds the operator limit.";
    if (policy.maxPositionLoss !== null && new Decimal(input.loss).gt(policy.maxPositionLoss)) return "Stressed position loss exceeds the operator limit.";
    if (policy.maxLeverage !== null && input.leverage !== undefined && input.leverage > policy.maxLeverage ||
        policy.maxTier !== null && input.tier !== undefined && tiers.indexOf(input.tier) > tiers.indexOf(policy.maxTier)) return "Futures leverage or risk tier exceeds the operator limit.";
    return null;
  }

  monthLocked(utcMonth: string): boolean { return this.monthlyWriteFailed || this.trippedMonth !== null && this.trippedMonth >= utcMonth; }

  lockMonth(month: string, at: number, loss: string): void {
    if (this.monthLocked(month)) return;
    try {
      this.db.prepare("INSERT OR IGNORE INTO paper_operator_month_lock VALUES(?,?,?,?)").run(this.profile, month, at, loss);
      this.trippedMonth = month;
    } catch { this.monthlyWriteFailed = true; }
  }
}
