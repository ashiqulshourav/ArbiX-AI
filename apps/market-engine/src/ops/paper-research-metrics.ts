import { Decimal } from "decimal.js";
import type { ArbitrageOpportunity, ArbitrageScanResult, ScannedQuote } from "../arbitrage/arbitrage-scanner.js";
import type { MarketExchangeId } from "../market/market-discovery.js";
import { PAPER_VALIDATION_MIN_NET, type createPaperValidation, type PaperDecision } from "./paper-validation.js";
import type { ResearchSize, ResearchTarget } from "./paper-research-sizes.js";

type Counters = Record<string, number>;
type Best = ScannedQuote & { depthImpactUsdt: string };

function count(counters: Counters, key: string, amount = 1) {
  if (amount) counters[key] = (counters[key] ?? 0) + amount;
}

export function researchMetrics(sizes: readonly ResearchSize[]) {
  const stats = sizes.map((size) => ({ size, scans: 0, episodes: 0, fundedEpisodes: 0, rechecks: 0, settled: 0,
    worstRecheckSlippageUsdt: null as string | null, rejections: Object.create(null) as Counters,
    ruleFailures: Object.create(null) as Counters, bestQuotes: Object.create(null) as Record<string, Best>,
    active: new Map<string, boolean>() }));
  let pairedBooksUnavailableSamples = 0;

  function scan(
    targetUsdt: ResearchTarget,
    result: ArbitrageScanResult<MarketExchangeId>,
    quotes: readonly ScannedQuote[],
    fundingBlock: ReturnType<typeof createPaperValidation>["fundingBlock"],
  ) {
    const size = stats.find((row) => row.size.targetUsdt === targetUsdt)!;
    size.scans++;
    for (const [reason, total] of Object.entries(result.diagnostics)) count(size.rejections, reason, total);
    for (const failure of result.ruleFailures) {
      for (const check of [...failure.buyFailures, ...failure.sellFailures]) count(size.ruleFailures, check.rule);
    }
    for (const quote of quotes) {
      const key = `${quote.buyExchange}->${quote.sellExchange}`;
      const prior = size.bestQuotes[key];
      if (!prior || new Decimal(quote.netProfit).gt(prior.netProfit)) {
        const impact = new Decimal(quote.bestBid).minus(quote.bestAsk).mul(quote.quantity).minus(quote.grossProfit);
        size.bestQuotes[key] = { ...quote, depthImpactUsdt: impact.toString() };
      }
    }
    const next = new Map<string, boolean>();
    const blocks: Record<string, string> = {};
    for (const opportunity of result.opportunities) {
      const key = `${opportunity.buyExchange}->${opportunity.sellExchange}`;
      if (new Decimal(opportunity.result.netProfit).lt(PAPER_VALIDATION_MIN_NET)) {
        count(size.rejections, "belowMinimumNet");
        blocks[key] = "belowMinimumNet";
        continue;
      }
      if (!size.active.has(key)) size.episodes++;
      const block = fundingBlock(opportunity as ArbitrageOpportunity);
      const wasFunded = size.active.get(key) ?? false;
      if (block) {
        count(size.rejections, block);
        blocks[key] = block;
      } else if (!wasFunded) size.fundedEpisodes++;
      next.set(key, wasFunded || !block);
    }
    size.active = next;
    return { targetUsdt, quotes, diagnostics: result.diagnostics, ruleFailures: result.ruleFailures, blocks };
  }

  function gap() {
    pairedBooksUnavailableSamples++;
    for (const row of stats) row.active.clear();
  }

  function decision(event: PaperDecision) {
    for (const row of stats) {
      if (!("quantity" in row.size) || row.size.quantity !== event.quantity) continue;
      if (event.outcome === "rechecked") {
        row.rechecks++;
        const slippage = event.delayedSlippageUsdt!;
        if (row.worstRecheckSlippageUsdt === null || new Decimal(slippage).gt(row.worstRecheckSlippageUsdt)) {
          row.worstRecheckSlippageUsdt = slippage;
        }
      } else if (event.outcome === "settled") {
        row.settled++;
        break;
      }
      else count(row.rejections, event.outcome === "guardRejected" ? `guard: ${event.reason}` : event.outcome);
    }
  }

  function report(at: number) {
    return { utcHour: new Date(Math.floor(at / 3_600_000) * 3_600_000).toISOString(), pairedBooksUnavailableSamples,
      sizes: stats.map(({ size, active: _active, ...metrics }) => ({ ...size, ...metrics,
        sameQuantityAsUsdt: "quantity" in size ? sizes.find((alternative) => alternative.targetUsdt < size.targetUsdt &&
          "quantity" in alternative && alternative.quantity === size.quantity)?.targetUsdt : undefined })) };
  }

  return { scan, gap, decision, report };
}
