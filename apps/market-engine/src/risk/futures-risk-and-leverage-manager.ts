import { Decimal } from "decimal.js";
import type { TerminalInstrumentId } from "@arbix/shared-types";
import { validateMaximumSafetyCapitalLimit, validatePaperResearchCapital } from "../portfolio/paper-capital-limit.js";

const tiers = ["NORMAL", "MEDIUM", "HIGH"] as const;
export type FuturesRiskTier = typeof tiers[number];
export const expandedPaperLeverages = [1, 2, 3, 5] as const;

export interface FuturesRiskPolicy {
  version: string;
  grossExposureLimit: string;
  correlatedExposureLimit: string;
  positionLossLimit: string;
  drawdownLimit: string;
  minimumLiquidationBufferBps: string;
  maxMarketAgeMs: number;
  maxRulesAgeMs: number;
  maxEvidenceAgeMs: number;
  expandedPaper?: boolean;
  tiers: Readonly<Record<FuturesRiskTier, {
    maxLeverage: number;
    minBacktestSamples: number;
    minOutOfSampleSamples: number;
    minPaperSamples: number;
    maxVolatilityBps: string;
    maxSpreadBps: string;
    maxFundingCost: string;
    minSignalScore: string;
  }>>;
}

export interface FuturesRiskInput {
  requestedTier?: FuturesRiskTier;
  instrumentId: TerminalInstrumentId;
  strategyId: string;
  side: "LONG" | "SHORT";
  quantity: string;
  entryPrice: string;
  stopPrice: string;
  stressedExitPrice: string;
  stopProtectionId?: string;
  roundTripFees: string;
  adverseFundingCost: string;
  now: number;
  evidence: {
    version: string; observedAt: number;
    backtest: { samples: number; netAfterCosts: string };
    outOfSample: { samples: number; netAfterCosts: string };
    paper: { samples: number; netAfterCosts: string };
  };
  market: {
    revision: string; observedAt: number; synchronized: boolean; regime: "normal" | "elevated" | "blocked";
    volatilityBps: string; spreadBps: string; signalScore: string; executableDepth: string;
    derivatives?: { observedAt: number; openInterestNotional: string; basisBps: string };
  };
  instrument: {
    rulesVersion: string; observedAt: number; maxLeverage: number; minNotional: string; maxNotional: string;
    quantityStep: string; minQuantity: string; maxQuantity: string;
    /** Projected from the supplied instrument and margin rules for this exact size. */
    scenarios: readonly { leverage: number; initialMargin: string; maintenanceMargin: string; liquidationPrice: string | null }[];
  };
  portfolio: {
    revision: string; observedAt: number; availableMargin: string; grossExposure: string; correlatedExposure: string;
    remainingLossBudget: string; drawdown: string; hasProcessingCapacity: boolean;
  };
  highApproval?: {
    id: string; policyVersion: string; strategyId: string; instrumentId: TerminalInstrumentId; expiresAt: number;
  };
}

export type GuardedFuturesRiskEvidence = {
  kind: "guarded-paper-research";
  version: "guarded-paper-research-v1";
  observedAt: number;
  confirmedAt: number;
  expiresAt: number;
};
export interface GuardedFuturesLeverageReview {
  id: string;
  expiresAt: number;
  maximumLeverage: 2 | 3 | 5;
  minimumOpenInterestNotional: string;
  takerFee: string;
  evidence: FuturesRiskInput["evidence"];
}
type FuturesRiskEvaluation = Omit<FuturesRiskInput, "evidence"> & { evidence: FuturesRiskInput["evidence"] | GuardedFuturesRiskEvidence;
  leverageReview?: GuardedFuturesLeverageReview };

function amount(value: string, positive = false): Decimal {
  if (!/^\d+(?:\.\d+)?$/.test(value)) throw new Error("Invalid risk amount.");
  const parsed = new Decimal(value);
  if (!parsed.isFinite() || (positive && parsed.lte(0))) throw new Error("Invalid risk amount.");
  return parsed;
}

function positiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function freshAt(observedAt: number, now: number, maximumAge: number): boolean {
  return positiveInteger(observedAt) && positiveInteger(now) && observedAt <= now && now - observedAt <= maximumAge;
}

/** Pure policy evaluation. Its result has no authority to size, reserve, or change leverage on a position. */
export class FuturesRiskAndLeverageManager {
  private readonly grossLimit: Decimal;
  private readonly policy: FuturesRiskPolicy;

  constructor(policy: FuturesRiskPolicy, private readonly guardedResearch = false) {
    if (policy.expandedPaper && !guardedResearch) throw new Error("Expanded leverage applies only to isolated guarded paper research.");
    this.grossLimit = (policy.expandedPaper ? validatePaperResearchCapital : validateMaximumSafetyCapitalLimit)(policy.grossExposureLimit);
    if (!policy.version || ![policy.maxMarketAgeMs, policy.maxRulesAgeMs, policy.maxEvidenceAgeMs].every(positiveInteger) ||
        amount(policy.correlatedExposureLimit, true).gt(this.grossLimit)) throw new Error("Invalid Futures risk policy.");
    amount(policy.positionLossLimit, true);
    amount(policy.drawdownLimit, true);
    amount(policy.minimumLiquidationBufferBps, true);
    for (const tier of tiers) {
      const limits = policy.tiers[tier];
      if (![limits.maxLeverage, limits.minBacktestSamples, limits.minOutOfSampleSamples, limits.minPaperSamples].every(positiveInteger)) {
        throw new Error("Invalid leverage or evidence bounds.");
      }
      [limits.maxVolatilityBps, limits.maxSpreadBps, limits.maxFundingCost, limits.minSignalScore].forEach((value) => amount(value));
    }
    for (const [lower, higher] of [["NORMAL", "MEDIUM"], ["MEDIUM", "HIGH"]] as const) {
      const low = policy.tiers[lower];
      const high = policy.tiers[higher];
      if (high.maxLeverage <= low.maxLeverage || high.minBacktestSamples <= low.minBacktestSamples ||
          high.minOutOfSampleSamples <= low.minOutOfSampleSamples || high.minPaperSamples <= low.minPaperSamples ||
          amount(high.maxVolatilityBps).gt(low.maxVolatilityBps) || amount(high.maxSpreadBps).gt(low.maxSpreadBps) ||
          amount(high.maxFundingCost).gt(low.maxFundingCost) || amount(high.minSignalScore).lt(low.minSignalScore)) {
        throw new Error("Higher risk tiers require stronger evidence thresholds.");
      }
    }
    this.policy = { ...policy, tiers: {
      NORMAL: { ...policy.tiers.NORMAL }, MEDIUM: { ...policy.tiers.MEDIUM }, HIGH: { ...policy.tiers.HIGH },
    } };
  }

  evaluate(input: FuturesRiskEvaluation) {
    const requestedTier = input.requestedTier ?? "NORMAL";
    const evidence = input.evidence;
    const research = "kind" in evidence;
    const expanded = research && this.policy.expandedPaper;
    const review = expanded ? input.leverageReview : undefined;
    const audit = {
      requestedTier, evaluatedAt: input.now, policyVersion: this.policy.version, strategyId: input.strategyId,
      instrumentId: input.instrumentId, marketRevision: input.market.revision, portfolioRevision: input.portfolio.revision,
      instrumentRulesVersion: input.instrument.rulesVersion, evidenceVersion: input.evidence.version,
      stopProtectionId: input.stopProtectionId ?? null, marketRegime: input.market.regime, marketObservedAt: input.market.observedAt,
    };
    const reject = (reason: string) => ({ allowed: false as const, reason, audit });
    try {
      if (research !== this.guardedResearch || research && ((!expanded && (requestedTier !== "NORMAL" || input.highApproval)) ||
          evidence.kind !== "guarded-paper-research" || evidence.version !== "guarded-paper-research-v1" ||
          !positiveInteger(evidence.confirmedAt) || evidence.confirmedAt > evidence.observedAt ||
          !positiveInteger(evidence.expiresAt) || evidence.expiresAt <= input.now)) {
        return reject("The guarded Futures evidence is expired or outside its isolated NORMAL profile.");
      }
      if (!/^binance:usdm:[A-Z0-9]{1,24}USDT$/.test(input.instrumentId) || !input.strategyId || !tiers.includes(requestedTier) ||
          (input.side !== "LONG" && input.side !== "SHORT") || !audit.marketRevision || !audit.portfolioRevision ||
          !audit.instrumentRulesVersion || !audit.evidenceVersion) return reject("Futures decision inputs are incomplete.");
      if (!input.stopProtectionId) return reject("Durable stop-loss protection is required.");
      if (!input.market.synchronized || !freshAt(input.market.observedAt, input.now, this.policy.maxMarketAgeMs)) {
        return reject("Market data is stale or unsynchronized.");
      }
      if (!freshAt(input.portfolio.observedAt, input.now, this.policy.maxMarketAgeMs) ||
          !freshAt(input.instrument.observedAt, input.now, this.policy.maxRulesAgeMs) ||
          !freshAt(input.evidence.observedAt, input.now, this.policy.maxEvidenceAgeMs)) {
        return reject("Portfolio, instrument rules, or validation evidence is stale.");
      }
      if (!input.portfolio.hasProcessingCapacity || (input.market.regime !== "normal" && input.market.regime !== "elevated")) {
        return reject("Processing capacity or market regime blocks new risk.");
      }
      const derivatives = input.market.derivatives;
      if (expanded && (!derivatives || !freshAt(derivatives.observedAt, input.now, 60_000) || !amount(derivatives.openInterestNotional).gt(0) ||
          !new Decimal(derivatives.basisBps).isFinite())) return reject("Fresh Futures open interest and mark/index evidence are required.");

      const entry = amount(input.entryPrice, true);
      const stop = amount(input.stopPrice, true);
      const stressedExit = amount(input.stressedExitPrice, true);
      const quantity = amount(input.quantity, true);
      const sign = input.side === "LONG" ? 1 : -1;
      if (entry.minus(stop).mul(sign).lte(0) || stop.minus(stressedExit).mul(sign).lt(0)) {
        return reject("Stop or stressed exit is inconsistent with the position direction.");
      }
      const funding = amount(input.adverseFundingCost);
      const charges = amount(input.roundTripFees).plus(funding);
      const stressedLoss = entry.minus(stressedExit).mul(sign).mul(quantity).plus(charges);
      const notional = entry.mul(quantity);
      if (amount(input.portfolio.drawdown).gte(this.policy.drawdownLimit) ||
          stressedLoss.gt(this.policy.positionLossLimit) || stressedLoss.gt(amount(input.portfolio.remainingLossBudget)) ||
          notional.plus(amount(input.portfolio.grossExposure)).gt(this.grossLimit) ||
          notional.plus(amount(input.portfolio.correlatedExposure)).gt(this.policy.correlatedExposureLimit)) {
        return reject("Portfolio exposure, drawdown, or stressed loss limit exceeded.");
      }
      if (!positiveInteger(input.instrument.maxLeverage) || notional.lt(amount(input.instrument.minNotional, true)) ||
          notional.gt(amount(input.instrument.maxNotional, true)) ||
          quantity.lt(amount(input.instrument.minQuantity, true)) || quantity.gt(amount(input.instrument.maxQuantity, true)) ||
          !quantity.mod(amount(input.instrument.quantityStep, true)).isZero() ||
          notional.gt(amount(input.market.executableDepth))) return reject("Instrument or executable depth limit exceeded.");

      const approval = input.highApproval;
      const highApproved = !!approval?.id && approval.policyVersion === audit.policyVersion &&
        approval.strategyId === audit.strategyId && approval.instrumentId === audit.instrumentId &&
        Number.isSafeInteger(approval.expiresAt) && approval.expiresAt > input.now;
      const qualifiesSample = (validation: FuturesRiskInput["evidence"], band: FuturesRiskPolicy["tiers"][FuturesRiskTier]) =>
        [validation.backtest, validation.outOfSample, validation.paper].every((sample, i) => positiveInteger(sample.samples) &&
          sample.samples >= [band.minBacktestSamples, band.minOutOfSampleSamples, band.minPaperSamples][i]! &&
          new Decimal(sample.netAfterCosts).isFinite() && new Decimal(sample.netAfterCosts).gt(0));
      const reviewed = !!(review && derivatives && review.id && review.expiresAt > input.now &&
        freshAt(review.evidence.observedAt, input.now, this.policy.maxEvidenceAgeMs) &&
        new Decimal(derivatives.basisBps).abs().lte(100) &&
        amount(derivatives.openInterestNotional).gte(amount(review.minimumOpenInterestNotional, true)));
      const qualifies = (tier: FuturesRiskTier) => {
        const band = this.policy.tiers[tier];
        return (tier !== "HIGH" || highApproved) && (research ? tier === "NORMAL" || reviewed && qualifiesSample(review!.evidence, band) :
          qualifiesSample(evidence, band)) &&
          amount(input.market.volatilityBps).lte(band.maxVolatilityBps) && amount(input.market.spreadBps).lte(band.maxSpreadBps) &&
          funding.lte(band.maxFundingCost) && amount(input.market.signalScore).gte(band.minSignalScore);
      };
      const eligibleTiers = tiers.slice(0, input.market.regime === "elevated" ? 1 : tiers.indexOf(requestedTier) + 1).filter(qualifies);
      if (!eligibleTiers.length) return reject("Validation evidence or market conditions do not qualify.");

      let selected: FuturesRiskInput["instrument"]["scenarios"][number] | undefined;
      let selectedTier: FuturesRiskTier | undefined;
      let liquidationBufferBps: string | undefined;
      const available = amount(input.portfolio.availableMargin);
      const seen = new Set<number>();
      for (const scenario of input.instrument.scenarios) {
        if (!positiveInteger(scenario.leverage) || seen.has(scenario.leverage)) return reject("Invalid or duplicate leverage evidence.");
        seen.add(scenario.leverage);
        if (expanded && !expandedPaperLeverages.some((level) => level === scenario.leverage) ||
            research && scenario.leverage !== 1 && (!reviewed || scenario.leverage > review!.maximumLeverage || input.market.regime !== "normal") ||
            scenario.leverage > input.instrument.maxLeverage ||
            (selected && scenario.leverage >= selected.leverage)) continue;
        const tier = tiers.find((name, i) => scenario.leverage <= this.policy.tiers[name].maxLeverage &&
          (i === 0 || scenario.leverage > this.policy.tiers[tiers[i - 1]!].maxLeverage));
        if (!tier || !eligibleTiers.includes(tier)) continue;
        if (research && scenario.leverage > 1 && !qualifiesSample(review!.evidence, this.policy.tiers[tier])) continue;
        const initial = amount(scenario.initialMargin, true);
        const maintenance = amount(scenario.maintenanceMargin, true);
        if (scenario.liquidationPrice === null && (input.side !== "LONG" || initial.lt(notional))) continue;
        const liquidation = scenario.liquidationPrice === null ? new Decimal(0) : amount(scenario.liquidationPrice, true);
        const stopBufferBps = stop.minus(liquidation).mul(sign).div(entry).mul(10_000);
        if (initial.mul(scenario.leverage).lt(notional) || initial.plus(charges).gt(available) ||
            initial.minus(stressedLoss).lte(maintenance) ||
            stressedExit.minus(liquidation).mul(sign).lte(0) ||
            stopBufferBps.lt(this.policy.minimumLiquidationBufferBps)) continue;
        selected = scenario;
        selectedTier = tier;
        liquidationBufferBps = stopBufferBps.toFixed();
      }
      if (!selected || !selectedTier) return reject("No eligible leverage meets margin and liquidation protection.");
      return { allowed: true as const, leverage: selected.leverage, tier: selectedTier, audit: {
        ...audit, highApprovalId: selectedTier === "HIGH" ? approval!.id : null, stopPrice: input.stopPrice,
        ...(expanded && { leverageReviewId: selected.leverage > 1 ? review!.id : null, derivatives }),
        notional: notional.toFixed(), stressedLoss: stressedLoss.toFixed(),
        initialMargin: selected.initialMargin, maintenanceMargin: selected.maintenanceMargin,
        liquidationPrice: selected.liquidationPrice, liquidationBufferBps, eligibleTiers,
      } };
    } catch {
      return reject("Risk inputs are invalid.");
    }
  }
}
