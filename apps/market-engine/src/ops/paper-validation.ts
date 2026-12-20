import { Decimal } from "decimal.js";
import type { ArbitrageOpportunity, ScannedQuote } from "../arbitrage/arbitrage-scanner.js";
import type { ExchangeId, MarketExchangeId } from "../market/market-discovery.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { paperReservationAmount } from "../portfolio/capital-allocation-manager.js";
import type { PersistedRuntimeState } from "../persistence/execution-persistence-repository.js";
import type { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";

export const PAPER_VALIDATION_MIN_NET = "0.01";

interface DirectionMetrics {
  executableQuotes: number;
  episodes: number;
  fundedEpisodes: number;
  budgetBlockedSamples: number;
  quoteBlockedSamples: number;
  baseBlockedSamples: number;
  lostBeforeAttempt: number;
  attempts: number;
  settled: number;
  bestQuote: (ScannedQuote & { depthImpact: string; pairedHoldUsdt: string; quoteAvailable: string; baseAvailable: string }) | null;
}

interface Episode {
  funded: boolean;
  attempted: boolean;
  signals: Map<string, { at: number; gross: string }>;
}

export type PaperDecision = {
  at: number;
  direction: string;
  quantity: string;
  outcome: "rechecked" | "lostBeforeRecheck" | "settled" | "guardRejected";
  delayedSlippageUsdt?: string;
  reason?: string;
  tradeId?: string;
};

interface FillMeasurement {
  id: string;
  direction: string;
  delayMs: number;
  delayedSlippage: string;
  fillDepthImpact: string;
}

export function createPaperValidation(
  runtime: Pick<MarketEngineRuntime, "capitalManager" | "paperExecutor" | "wallet">,
  market: MappedMarket,
  venues: readonly [ExchangeId, ExchangeId],
  delayMs: number,
  onDecision?: (event: PaperDecision) => void,
) {
  const metrics = new Map<string, DirectionMetrics>();
  for (const [buy, sell] of [venues, [...venues].reverse()]) {
    metrics.set(`${buy}->${sell}`, { executableQuotes: 0, episodes: 0, fundedEpisodes: 0,
      budgetBlockedSamples: 0, quoteBlockedSamples: 0, baseBlockedSamples: 0,
      lostBeforeAttempt: 0, attempts: 0, settled: 0, bestQuote: null });
  }
  const episodes = new Map<string, Episode>();
  const rejections: Record<string, number> = Object.create(null);
  const fills: FillMeasurement[] = [];

  function onQuote(quote: ScannedQuote) {
    const { buyExchange, sellExchange } = quote;
    const direction = metrics.get(`${quote.buyExchange}->${quote.sellExchange}`);
    if (!direction) return;
    direction.executableQuotes++;
    if (!direction.bestQuote || new Decimal(quote.netProfit).gt(direction.bestQuote.netProfit)) {
      const depthImpact = new Decimal(quote.bestBid).minus(quote.bestAsk).mul(quote.quantity).minus(quote.grossProfit);
      direction.bestQuote = { ...quote, depthImpact: depthImpact.toString(),
        pairedHoldUsdt: new Decimal(paperReservationAmount(quote)).mul(2).toString(),
        quoteAvailable: runtime.wallet.getBalance(buyExchange as ExchangeId, market.quoteAsset),
        baseAvailable: runtime.wallet.getBalance(sellExchange as ExchangeId, market.baseAsset) };
    }
  }

  function fundingBlock({ buyExchange, sellExchange, quantity, result }: ArbitrageOpportunity) {
    const { globalMaxCapitalAllocation, exchangeAllocations } = runtime.capitalManager.getConfiguration();
    const hold = new Decimal(paperReservationAmount(result));
    if (hold.mul(2).gt(globalMaxCapitalAllocation) ||
        hold.gt(exchangeAllocations[buyExchange] ?? "0") || hold.gt(exchangeAllocations[sellExchange] ?? "0")) {
      return "budgetBlockedSamples";
    }
    const buyDebit = new Decimal(result.buyCost).plus(result.buyFeeAsset === market.quoteAsset ? result.buyFeeAmount : "0");
    if (buyDebit.gt(runtime.wallet.getBalance(buyExchange, market.quoteAsset))) return "quoteBlockedSamples";
    const sellDebit = new Decimal(quantity).plus(result.sellFeeAsset === market.baseAsset ? result.sellFeeAmount : "0");
    if (sellDebit.gt(runtime.wallet.getBalance(sellExchange, market.baseAsset))) return "baseBlockedSamples";
  }

  function observe(at: number, opportunities: readonly ArbitrageOpportunity<MarketExchangeId>[]) {
    const routes = new Map<string, Map<string, ArbitrageOpportunity>>();
    for (const candidate of opportunities) {
      const { buyExchange, sellExchange, result } = candidate;
      if (!venues.some((venue) => venue === buyExchange) || !venues.some((venue) => venue === sellExchange) ||
          new Decimal(result.netProfit).lt(PAPER_VALIDATION_MIN_NET)) continue;
      const key = `${buyExchange}->${sellExchange}`;
      if (!metrics.has(key)) continue;
      let route = routes.get(key);
      if (!route) routes.set(key, route = new Map());
      route.set(candidate.quantity, candidate as ArbitrageOpportunity);
    }
    for (const [key, direction] of metrics) {
      const route = routes.get(key);
      let episode = episodes.get(key);
      if (!route) {
        for (const quantity of episode?.signals.keys() ?? []) {
          direction.lostBeforeAttempt++;
          onDecision?.({ at, direction: key, quantity, outcome: "lostBeforeRecheck" });
        }
        episodes.delete(key);
        continue;
      }
      if (!episode) {
        episode = { funded: false, attempted: false, signals: new Map() };
        episodes.set(key, episode);
        direction.episodes++;
      }
      const funded = new Set<string>();
      let selection: { opportunity: ArbitrageOpportunity; at: number; gross: string } | undefined;
      for (const opportunity of route.values()) {
        const block = fundingBlock(opportunity);
        if (block) {
          direction[block]++;
          continue;
        }
        const { quantity, result } = opportunity;
        funded.add(quantity);
        if (!episode.funded) direction.fundedEpisodes++;
        episode.funded = true;
        if (episode.attempted) continue;
        const signal = episode.signals.get(quantity);
        if (!signal) episode.signals.set(quantity, { at, gross: result.grossProfit });
        else if (at - signal.at >= delayMs) {
          onDecision?.({ at, direction: key, quantity, outcome: "rechecked",
            delayedSlippageUsdt: new Decimal(signal.gross).minus(result.grossProfit).toString() });
          if (!selection || new Decimal(result.netProfit).gt(selection.opportunity.result.netProfit)) {
            selection = { opportunity, ...signal };
          }
        }
      }
      for (const quantity of episode.signals.keys()) {
        if (funded.has(quantity)) continue;
        episode.signals.delete(quantity);
        direction.lostBeforeAttempt++;
        onDecision?.({ at, direction: key, quantity, outcome: "lostBeforeRecheck" });
      }
      if (!selection) continue;
      const { opportunity, at: signalledAt, gross: signalGross } = selection;
      episode.signals.clear();
      episode.attempted = true;
      direction.attempts++;
      const outcome = runtime.paperExecutor.execute(opportunity, market);
      if (!outcome.success) {
        rejections[outcome.reason] = (rejections[outcome.reason] ?? 0) + 1;
        onDecision?.({ at, direction: key, quantity: opportunity.quantity, outcome: "guardRejected", reason: outcome.reason });
        // An uncertain commit or active exposure ends the sample. The executor owns its holds.
        if ("unresolved" in outcome || runtime.paperExecutor.getMutationBlockReason()) return false;
        continue;
      }
      const { trade } = outcome;
      const gross = new Decimal(trade.sellRevenue).minus(trade.buyCost);
      const bestAsk = opportunity.orderBooks.buy.asks[0]!.price;
      const bestBid = opportunity.orderBooks.sell.bids[0]!.price;
      fills.push({ id: trade.id, direction: key, delayMs: at - signalledAt,
        delayedSlippage: new Decimal(signalGross).minus(gross).toString(),
        fillDepthImpact: new Decimal(bestBid).minus(bestAsk).mul(trade.quantity).minus(gross).toString() });
      direction.settled++;
      onDecision?.({ at, direction: key, quantity: trade.quantity, outcome: "settled", tradeId: trade.id });
    }
    return true;
  }

  function report(state: PersistedRuntimeState, prior?: PersistedRuntimeState) {
    const priorIds = new Set(prior?.executions.map(({ cycleId }) => cycleId));
    const recorded = state.executions.filter(({ cycleId }) => !priorIds.has(cycleId));
    const settled = recorded.flatMap((cycle) => cycle.trade ? [cycle.trade] : []);
    if (settled.length !== fills.length || settled.some(({ id }) => !fills.some((fill) => fill.id === id))) {
      throw new Error("Paper fill measurements do not match the reloaded settlement ledger.");
    }
    const sum = (values: readonly string[]) => values.reduce((total, value) => total.plus(value), new Decimal(0)).toString();
    return {
      directions: Object.fromEntries(metrics),
      pendingAtEnd: [...episodes.values()].filter(({ signals }) => signals.size > 0).length,
      rejections,
      settled,
      netProfitUsdt: sum(settled.map(({ netProfit }) => netProfit)),
      feesUsdt: sum(settled.map(({ totalFees }) => totalFees)),
      delayedSlippageUsdt: fills.length ? sum(fills.map(({ delayedSlippage }) => delayedSlippage)) : null,
      fillDepthImpactUsdt: fills.length ? sum(fills.map(({ fillDepthImpact }) => fillDepthImpact)) : null,
      fillMeasurements: fills,
      durableCycles: recorded.length,
      activeHolds: state.executions.filter(({ reservation }) => reservation?.status === "ACTIVE").length,
      walletMovements: state.walletTransactions.length - (prior?.walletTransactions.length ?? 0),
    };
  }

  return { observe, fundingBlock, onQuote, report };
}
