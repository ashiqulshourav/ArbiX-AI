import { Decimal } from "decimal.js";

export const strategyFamilies = ["trend-following", "mean-reversion", "breakout", "momentum", "volatility", "order-book"] as const;
export interface SpotFeatures {
  trend: "bullish" | "bearish" | "sideways";
  volatility: "high" | "low";
  liquidity: "thin" | "adequate";
  volume: "unavailable" | "low" | "high";
  changeBps: string;
}

export interface SpotStrategy {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly family: typeof strategyFamilies[number];
  readonly instruments: readonly string[];
  readonly timeframeMs: number;
  readonly indicators: readonly string[];
  readonly entryRule?: string;
  readonly continuationRule?: string;
  readonly regimes: readonly SpotFeatures["trend"][];
  readonly risk: { readonly budget: string; readonly stopBps: number; readonly targetBps: number; readonly maxHoldMs: number };
  readonly performance: { readonly source: "research" | "fixture"; readonly samples: number; readonly netAfterCosts: string | null };
  readonly enter: (features: Readonly<SpotFeatures>) => boolean;
  readonly hold: (features: Readonly<SpotFeatures>) => boolean;
}

export class SpotStrategyRegistry {
  private readonly strategies = new Map<string, SpotStrategy>();

  register(strategy: SpotStrategy): void {
    const key = `${strategy.id}@${strategy.version}`;
    const { budget, stopBps, targetBps, maxHoldMs } = strategy.risk;
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(strategy.id) || !/^[a-zA-Z0-9._-]{1,32}$/.test(strategy.version) ||
        this.strategies.has(key) || !strategyFamilies.includes(strategy.family) ||
        !Number.isSafeInteger(strategy.timeframeMs) || strategy.timeframeMs < 1_000 || !strategy.instruments.length ||
        !strategy.indicators.length || !strategy.regimes.length || !Number.isSafeInteger(strategy.performance.samples) ||
        strategy.performance.samples < 0 || !new Decimal(budget).isFinite() || !new Decimal(budget).gt(0) ||
        !Number.isSafeInteger(stopBps) || stopBps <= 0 || stopBps >= 10_000 ||
        !Number.isSafeInteger(targetBps) || targetBps <= 0 || targetBps >= 10_000 ||
        !Number.isSafeInteger(maxHoldMs) || maxHoldMs < strategy.timeframeMs) throw new Error("Invalid or duplicate Spot strategy.");
    this.strategies.set(key, Object.freeze({ ...strategy, risk: Object.freeze({ ...strategy.risk }),
      performance: Object.freeze({ ...strategy.performance }), instruments: Object.freeze([...strategy.instruments]),
      indicators: Object.freeze([...strategy.indicators]), regimes: Object.freeze([...strategy.regimes]) }));
  }

  get(id: string, version: string): SpotStrategy | undefined {
    return this.strategies.get(`${id}@${version}`);
  }

  entries(symbol: string, timeframeMs: number, features: SpotFeatures): SpotStrategy[] {
    const snapshot = Object.freeze({ ...features });
    return [...this.strategies.values()].filter((strategy) => {
      if (features.liquidity !== "adequate" || !strategy.instruments.includes(symbol) ||
          strategy.timeframeMs !== timeframeMs || !strategy.regimes.includes(features.trend)) return false;
      try { return strategy.enter(snapshot) === true; } catch { return false; }
    }).sort((a, b) => a.id.localeCompare(b.id) || a.version.localeCompare(b.version));
  }
}

/** Regime from a bounded sequence of mid samples. Visible depth is liquidity, not executed volume. */
export function spotRegime(mids: readonly Decimal[], spreadBps: Decimal, visibleQuoteDepth: Decimal,
  observedVolume?: { latest: Decimal; baseline: Decimal }): SpotFeatures {
  const first = mids[0];
  const last = mids.at(-1);
  if (!first || !last || mids.length < 2) throw new Error("Insufficient observations for a market regime.");
  const change = last.minus(first).div(first).mul(10_000);
  const range = Decimal.max(...mids).minus(Decimal.min(...mids)).div(first).mul(10_000);
  return {
    changeBps: change.toFixed(),
    trend: change.gte(12) ? "bullish" : change.lte(-12) ? "bearish" : "sideways",
    volatility: range.gte(100) ? "high" : "low",
    liquidity: spreadBps.lte(20) && visibleQuoteDepth.gte(20) ? "adequate" : "thin",
    volume: observedVolume === undefined ? "unavailable" : observedVolume.latest.gte(observedVolume.baseline) ? "high" : "low",
  };
}

export function createSpotStrategies(): SpotStrategyRegistry {
  const registry = new SpotStrategyRegistry();
  registry.register({
    id: "spot-trend", name: "Spot trend following", version: "1", family: "trend-following",
    instruments: ["BTC/USDT", "ETH/USDT"], timeframeMs: 1_000,
    indicators: ["sampled mid return", "price range", "spread", "visible quote depth"],
    entryRule: "Bullish sampled trend, low volatility, adequate visible liquidity, and at least 30 bps sampled return.",
    continuationRule: "Sampled trend is not bearish and volatility is low.",
    regimes: ["bullish"], risk: { budget: "12", stopBps: 100, targetBps: 180, maxHoldMs: 300_000 },
    performance: { source: "research", samples: 0, netAfterCosts: null },
    enter: (features) => features.trend === "bullish" && features.volatility === "low" &&
      new Decimal(features.changeBps).gte(30),
    hold: (features) => features.trend !== "bearish" && features.volatility === "low",
  });
  return registry;
}
