import { closeSync, existsSync, fstatSync, openSync, readSync } from "node:fs";
import { freemem } from "node:os";
import { Decimal } from "decimal.js";
import { RESEARCH_STRATEGIES, terminalInstrumentId } from "@arbix/shared-types";
import { readOnlyPreviewEnabled } from "../api/server-config.js";
import { futuresFeeSymbol, type FuturesFeeResolver } from "../config/futures-fees.js";
import { expandedResearchCapital, validateMaximumSafetyCapitalLimit, validatePaperResearchCapital } from "../portfolio/paper-capital-limit.js";
import type { FuturesRiskPolicy, GuardedFuturesLeverageReview } from "../risk/futures-risk-and-leverage-manager.js";
import { binanceFuturesPaperData, type ReviewedFuturesTerms } from "./futures-paper-data.js";
import { FuturesPaperLedger, openFuturesPaperDatabase } from "./futures-paper-ledger.js";
import { paperAmount, type FuturesPlan } from "./futures-paper-model.js";
import { FuturesPaperRuntime } from "./futures-paper-runtime.js";

export function paperRiskPolicy(ceiling: string, maxLoss: string, correlatedLimit = ceiling, expandedPaper = false): FuturesRiskPolicy {
  return {
    version: expandedPaper ? "expanded-paper-risk-v1" : "binance-paper-risk-v1", grossExposureLimit: ceiling, correlatedExposureLimit: correlatedLimit,
    ...(expandedPaper && { expandedPaper }),
    positionLossLimit: Decimal.min("0.50", maxLoss).toFixed(), drawdownLimit: maxLoss, minimumLiquidationBufferBps: "100",
    maxMarketAgeMs: 5_000, maxRulesAgeMs: 300_000, maxEvidenceAgeMs: 30 * 86_400_000,
    tiers: {
      NORMAL: { maxLeverage: 2, minBacktestSamples: 20, minOutOfSampleSamples: 10, minPaperSamples: 5,
        maxVolatilityBps: "100", maxSpreadBps: "25", maxFundingCost: "0.15", minSignalScore: "1" },
      MEDIUM: { maxLeverage: expandedPaper ? 3 : 4, minBacktestSamples: 100, minOutOfSampleSamples: 40, minPaperSamples: 20,
        maxVolatilityBps: "65", maxSpreadBps: "15", maxFundingCost: "0.10", minSignalScore: "1" },
      HIGH: { maxLeverage: expandedPaper ? 5 : 6, minBacktestSamples: 250, minOutOfSampleSamples: 100, minPaperSamples: 50,
        maxVolatilityBps: "40", maxSpreadBps: "8", maxFundingCost: "0.06", minSignalScore: "1" },
    },
  };
}

export function paperPortfolioLimits(environment: NodeJS.ProcessEnv, expanded = false) {
  const validate = expanded ? validatePaperResearchCapital : validateMaximumSafetyCapitalLimit;
  const ceiling = expanded ? expandedResearchCapital.ceiling : validate(environment.MAX_SAFETY_CAPITAL_LIMIT ?? "50").toFixed();
  const correlated = validate(environment.ARBIX_PAPER_CORRELATED_LIMIT ?? ceiling).toFixed();
  if (new Decimal(correlated).gt(ceiling)) throw new Error("Correlated paper exposure limit exceeds the hard capital ceiling.");
  return { ceiling, correlated, maxLoss: decimal(environment.ARBIX_PAPER_MAX_LOSS ?? "2", 0, expanded ? 2 : 5) };
}

function record(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("Futures manifest requires an object.");
  return input as Record<string, unknown>;
}
function label(input: unknown): string {
  if (typeof input !== "string" || !input.trim() || input.length > 160) throw new Error("Invalid Futures evidence label.");
  return input;
}
function number(input: unknown, min: number, max: number): number {
  if (typeof input !== "number" || !Number.isSafeInteger(input) || input < min || input > max) throw new Error("Invalid Futures integer bound.");
  return input;
}
function decimal(input: unknown, min: number, max: number, inclusive = false): string {
  const value = paperAmount(input);
  if ((inclusive ? value.lt(min) : value.lte(min)) || value.gt(max)) throw new Error("Futures decimal exceeds its allowed range.");
  return value.toFixed();
}
type LeverageReview = GuardedFuturesLeverageReview & { highApprovalId?: string };

function leverageReviews(input: unknown, terms: ReadonlyMap<string, ReviewedFuturesTerms>, expanded: boolean) {
  const reviews = new Map<string, LeverageReview>();
  if (input === undefined) return reviews;
  if (!expanded || !Array.isArray(input) || input.length > 48) throw new Error("Leverage reviews require expanded guarded paper research.");
  for (const row of input) {
    const value = record(row);
    const symbol = label(value.symbol), strategy = label(value.strategy);
    const side = value.side, maximumLeverage = value.maximumLeverage;
    const key = `${symbol}:${strategy}:${side}`;
    if (!terms.has(symbol) || !RESEARCH_STRATEGIES.some((id) => strategy === `research:${id}@1`) ||
        side !== "LONG" && side !== "SHORT" || maximumLeverage !== 2 && maximumLeverage !== 3 && maximumLeverage !== 5 || reviews.has(key)) {
      throw new Error("Invalid or duplicate directional Futures leverage review.");
    }
    const evidence = record(value.evidence);
    const sample = (name: string) => {
      const item = record(evidence[name]);
      return { samples: number(item.samples, 1, 1_000_000), netAfterCosts: paperAmount(item.netAfterCosts).toFixed() };
    };
    const observedAt = number(evidence.observedAt, 1, Date.now());
    reviews.set(key, { id: label(value.id), expiresAt: number(value.expiresAt, observedAt + 1, Number.MAX_SAFE_INTEGER), maximumLeverage,
      minimumOpenInterestNotional: decimal(value.minimumOpenInterestNotional, 0, 1_000_000_000_000),
      takerFee: decimal(value.takerFee, 0, 0.01, true), evidence: { version: label(evidence.version), observedAt,
        backtest: sample("backtest"), outOfSample: sample("outOfSample"), paper: sample("paper") },
      ...(maximumLeverage === 5 && { highApprovalId: label(value.highApprovalId) }) });
  }
  return reviews;
}

function manifest(path: string, expanded: boolean) {
  const handle = openSync(path, "r");
  let root: Record<string, unknown>;
  try {
    const stat = fstatSync(handle);
    if (!stat.isFile() || stat.size <= 0 || stat.size > 262_144) throw new Error("Invalid Futures paper manifest size.");
    const buffer = Buffer.alloc(stat.size + 1);
    if (readSync(handle, buffer, 0, buffer.length, null) !== stat.size) throw new Error("Futures manifest changed during read.");
    root = record(JSON.parse(buffer.toString("utf8", 0, stat.size)));
  } finally { closeSync(handle); }
  if (root.version !== 1 || !Array.isArray(root.terms) || !Array.isArray(root.plans)) throw new Error("Invalid Futures paper manifest version.");
  const observationSymbol = root.observationSymbol;
  if (observationSymbol !== undefined && (!futuresFeeSymbol(observationSymbol) || root.terms.length || root.plans.length)) {
    throw new Error("Futures observation requires one USDT contract and empty terms and plans.");
  }
  const terms = new Map<string, ReviewedFuturesTerms>();
  for (const input of root.terms) {
    const value = record(input);
    const symbol = label(value.symbol);
    terminalInstrumentId("usdm", symbol);
    if (terms.has(symbol)) throw new Error("Duplicate reviewed Futures contract.");
    terms.set(symbol, { symbol, source: label(value.source), observedAt: number(value.observedAt, 1, Date.now()),
      maxNotional: decimal(value.maxNotional, 0, 1_000_000_000),
      maintenance: decimal(value.maintenance, 0, 0.25), maxLeverage: number(value.maxLeverage, 1, 125),
      fundingIntervalMs: number(value.fundingIntervalHours, 1, 8) * 3_600_000 });
  }
  const ids = new Set<string>();
  const plans: FuturesPlan[] = root.plans.map((input: unknown) => {
    const value = record(input);
    const id = label(value.id);
    const symbol = label(value.symbol);
    const strategy = label(value.strategy);
    if (ids.has(id) || !terms.has(symbol) || (value.side !== "LONG" && value.side !== "SHORT")) throw new Error("Invalid Futures plan scope.");
    ids.add(id);
    const entry = decimal(value.entry, 0, 10_000_000);
    const stop = decimal(value.stop, 0, 10_000_000);
    const takeProfit = decimal(value.takeProfit, 0, 10_000_000);
    const sign = value.side === "LONG" ? 1 : -1;
    if (new Decimal(entry).minus(stop).mul(sign).lte(0) || new Decimal(takeProfit).minus(entry).mul(sign).lte(0)) {
      throw new Error("Futures plan needs directional stop-loss and take-profit.");
    }
    const tier = value.requestedTier ?? "NORMAL";
    if (tier !== "NORMAL" && tier !== "MEDIUM" && tier !== "HIGH") throw new Error("Invalid requested Futures tier.");
    const raw = value.evidence === undefined ? undefined : record(value.evidence);
    const sample = (key: string) => {
      const item = record(raw?.[key]);
      return { samples: number(item.samples, 1, 1_000_000), netAfterCosts: paperAmount(item.netAfterCosts).toFixed() };
    };
    const approval = value.highApproval === undefined ? undefined : record(value.highApproval);
    return { id, symbol, strategy, side: value.side, entry, stop, takeProfit, requestedTier: tier,
      notional: decimal(value.notional, 0, 50), stressBps: decimal(value.stressBps, 0, 500),
      maxFundingRate: decimal(value.maxFundingRate, 0, 0.1, true), maxHoldingMs: number(value.maxHoldingMs, 1000, 86_400_000),
      evidence: raw && { version: label(raw.version), observedAt: number(raw.observedAt, 1, Date.now()),
        ...(raw.takerFee !== undefined && { takerFee: decimal(raw.takerFee, 0, 0.01, true) }),
        backtest: sample("backtest"), outOfSample: sample("outOfSample"), paper: sample("paper") },
      highApproval: approval && { id: label(approval.id), policyVersion: label(approval.policyVersion),
        strategyId: label(approval.strategyId), instrumentId: label(approval.instrumentId) as ReturnType<typeof terminalInstrumentId>,
        expiresAt: number(approval.expiresAt, 1, Number.MAX_SAFE_INTEGER) } };
  });
  const guardedFunding = root.guardedMaxFundingRate === undefined ? undefined : decimal(root.guardedMaxFundingRate, 0, 0.0015, true);
  return { terms, plans, observationSymbol, guardedFunding, reviews: leverageReviews(root.leverageReviews, terms, expanded) };
}

export function createFuturesPaperSession(environment: NodeJS.ProcessEnv, spotBudget: string,
  hooks: { portfolio: ConstructorParameters<typeof FuturesPaperRuntime>[1]["portfolio"]; onSample: (now: number) => void;
    cohortMaxLoss?: string;
    entryGuard?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["entryGuard"];
    researchDecision?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["researchDecision"];
    operatorGuard?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["operatorGuard"];
    admissionEvidence?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["admissionEvidence"];
    decisionSession?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["decisionSession"];
    decisionSessionId?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["decisionSessionId"];
    researchEvidence?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["researchEvidence"];
    sessionEntry?: (now: number) => string | null; sessionFault?: (reason: string) => void; onEntry?: () => void;
    continuousEligible?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["continuousEligible"];
    persistentMarketRecovery?: boolean;
    onMarketUnavailable?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["onMarketUnavailable"];
    trailingStop?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["trailingStop"];
    expandedResearch?: boolean;
    positionStructure?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["positionStructure"];
    experimentalRR?: import("../research/structure-entry.js").ExperimentalRR;
  validateGuardedEntry?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["validateGuardedEntry"];
    invalidateGuardedEntry?: ConstructorParameters<typeof FuturesPaperRuntime>[1]["invalidateGuardedEntry"];
    integratedResearch?: Pick<NonNullable<ConstructorParameters<typeof FuturesPaperRuntime>[1]["guardedResearch"]>, "symbol" | "signal">;
    continuousResearch?: { select: (symbols: readonly string[], at: number) => readonly string[];
      signal: NonNullable<ConstructorParameters<typeof FuturesPaperRuntime>[1]["guardedResearch"]>["signal"] };
    fee: FuturesFeeResolver }) {
  if (environment.ARBIX_FUTURES_PAPER === undefined || environment.ARBIX_FUTURES_PAPER === "0" || readOnlyPreviewEnabled(environment)) return undefined;
  if (environment.ARBIX_FUTURES_PAPER !== "1") throw new Error("ARBIX_FUTURES_PAPER must be 0 or 1.");
  const path = environment.ARBIX_FUTURES_PAPER_DB;
  const config = environment.ARBIX_FUTURES_PAPER_MANIFEST;
  const automation = environment.ARBIX_FUTURES_PAPER_AUTOMATION ?? "0";
  if (!path?.trim() || path.trim() === ":memory:" || !config && !hooks.continuousEligible || !["0", "1"].includes(automation)) {
    throw new Error("Futures paper requires an isolated ledger, reviewed manifest and explicit automation setting.");
  }
  const expanded = !!(hooks.continuousResearch && hooks.expandedResearch);
  const { ceiling, correlated, maxLoss } = paperPortfolioLimits(environment, expanded);
  const budget = (expanded ? validatePaperResearchCapital : validateMaximumSafetyCapitalLimit)(environment.ARBIX_FUTURES_PAPER_BUDGET ?? "");
  if (budget.plus(spotBudget).gt(ceiling)) throw new Error("Combined Spot/Futures allocations exceed the paper ceiling.");
  const { terms, plans, observationSymbol, guardedFunding, reviews } = hooks.continuousEligible && (!config || !existsSync(config))
    ? { terms: new Map<string, ReviewedFuturesTerms>(), plans: [], observationSymbol: undefined, guardedFunding: undefined,
      reviews: new Map<string, LeverageReview>() } : manifest(config!, expanded);
  if (hooks.continuousEligible && observationSymbol) throw new Error("Continuous paper requires reviewed Futures plans, not observation settings.");
  if (observationSymbol && automation !== "0") throw new Error("Futures observation requires automation off.");
  const integrated = hooks.integratedResearch;
  const research = hooks.continuousResearch;
  if (hooks.experimentalRR && [...reviews.values()].some(review => !review.id.startsWith("experimental-" + hooks.experimentalRR + "-"))) {
    throw new Error("Use only leverage reviews scoped to this experimental reward/risk cohort.");
  }
  if (integrated ? automation !== "1" || observationSymbol || plans.length || terms.size !== 1 ||
      !terms.has(integrated.symbol!) || guardedFunding === undefined : research ? automation !== "1" || observationSymbol || plans.length ||
      terms.size > 24 || terms.size > 0 && guardedFunding === undefined : guardedFunding !== undefined) {
    throw new Error("Guarded Futures requires one reviewed margin/funding scope, an explicit funding risk limit and no approved execution plans.");
  }
  const database = openFuturesPaperDatabase(path, !!(integrated || research));
  try {
    const ledger = new FuturesPaperLedger(database, budget.toFixed(), expanded);
    if (integrated && database.connection.prepare("SELECT 1 FROM futures_positions WHERE symbol <> ? LIMIT 1").get(integrated.symbol)) {
      throw new Error("Restore the original guarded Futures instrument for this ledger.");
    }
    for (const position of ledger.openPositions()) {
      if (!terms.has(position.symbol)) {
        throw new Error("Restore reviewed terms for all retained Futures positions before recovery.");
      }
    }
    const data = binanceFuturesPaperData(terms);
    const fundingInterval = (symbol: string, now: number) => {
      const reviewed = terms.get(symbol);
      return reviewed && reviewed.observedAt <= now && now - reviewed.observedAt <= 86_400_000 ? reviewed.fundingIntervalMs : undefined;
    };
    const reviewedSymbols = (at: number) => [...terms.keys()].filter((symbol) => fundingInterval(symbol, at) !== undefined);
    const runtime = new FuturesPaperRuntime(ledger, {
      ...hooks, automation: automation === "1", plans, data,
      ...(observationSymbol && { observation: { symbol: observationSymbol, read: data.observe } }),
      ...(integrated && { guardedResearch: { ...integrated, maxFundingRate: guardedFunding! } }),
      ...(research && { guardedResearch: { signal: research.signal, maxFundingRate: guardedFunding ?? "0",
        symbols: (at: number) => research.select(reviewedSymbols(at), at) } }),
      policy: paperRiskPolicy(ceiling, hooks.cohortMaxLoss ?? maxLoss, correlated, expanded), capacity: () => freemem() >= 1.5 * 1024 ** 3,
      ...(expanded && { leverageReview: (symbol: string, strategy: string, side: "LONG" | "SHORT") => reviews.get(`${symbol}:${strategy}:${side}`) }),
    });
    return { runtime, database, observationSymbol, fundingInterval, reviewedSymbols };
  } catch (error) {
    database.close();
    throw error;
  }
}
