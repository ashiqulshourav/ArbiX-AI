import { Decimal } from "decimal.js";
import type { ScannedQuote, ScanQuoteObserver } from "../arbitrage/arbitrage-scanner.js";
import { getTakerFeeInfo } from "../config/trading-fees.js";
import type { ExchangeId } from "../market/market-discovery.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { paperCapitalCharge, paperReservationAmount, type CapitalAllocationManager } from "../portfolio/capital-allocation-manager.js";
import type { VirtualWallet } from "../portfolio/virtual-wallet.js";

type Direction = { symbol: string; buyExchange: ExchangeId; sellExchange: ExchangeId };
type Funding = ReturnType<CapitalAllocationManager["getFundingStatus"]>;

interface EconomicsQuote extends ScannedQuote {
  symbol: string;
  evaluatedAt: number;
  topOfBookSpreadBps: string;
  feeBreakEvenSpreadBps: string | null;
  minimumNetShortfall: string;
  funding: Funding;
}

interface RouteObservation {
  direction: Direction;
  lastEvaluatedAt: number | null;
  observation: { quote: EconomicsQuote; booksValidUntil: number } | null;
}

function routeKey(symbol: string, buy: string, sell: string): string {
  return `${symbol}:${buy}:${sell}`;
}

export class PaperMarketEconomics {
  private readonly minimumNet: Decimal;
  private readonly latest = new Map<string, RouteObservation>();
  private readonly venues: readonly [ExchangeId, ExchangeId];
  private evaluation = 0;
  private bestFunded: { quote: EconomicsQuote; net: Decimal } | null = null;

  constructor(
    private readonly symbol: string,
    venues: readonly [ExchangeId, ExchangeId],
    minimumNet: string,
    private readonly capital: Pick<CapitalAllocationManager, "getFundingStatus">,
    private readonly wallet: Pick<VirtualWallet, "getBalance">,
  ) {
    this.minimumNet = new Decimal(minimumNet);
    const [first, second] = venues;
    if (first === second) throw new Error("Market Economics requires two distinct venues.");
    this.venues = [first, second];
    this.latest.set(routeKey(symbol, first, second), {
      direction: { symbol, buyExchange: first, sellExchange: second }, lastEvaluatedAt: null, observation: null,
    });
    this.latest.set(routeKey(symbol, second, first), {
      direction: { symbol, buyExchange: second, sellExchange: first }, lastEvaluatedAt: null, observation: null,
    });
  }

  reset(): void {
    this.evaluation++;
    for (const row of this.latest.values()) {
      row.lastEvaluatedAt = null;
      row.observation = null;
    }
    this.bestFunded = null;
  }

  observeScan(market: MappedMarket, venues: readonly ExchangeId[], evaluatedAt: number): ScanQuoteObserver | undefined {
    if (market.symbol !== this.symbol || !this.venues.every((venue) => venues.includes(venue))) return undefined;

    const evaluation = ++this.evaluation;
    for (const row of this.latest.values()) {
      row.lastEvaluatedAt = evaluatedAt;
      row.observation = null;
    }
    return (quote, booksValidUntil, symbol) => {
      if (evaluation !== this.evaluation || booksValidUntil < evaluatedAt || !Number.isFinite(booksValidUntil)) return;
      const row = this.latest.get(routeKey(symbol, quote.buyExchange, quote.sellExchange));
      if (!row) return;

      // A diagnostic calculation must never alter the result of the underlying scan.
      try {
        const { feeBreakEvenSpreadBps, funding } = this.getFeeEconomics(quote, market, row.direction);
        const net = new Decimal(quote.netProfit);
        const economics: EconomicsQuote = Object.freeze({
          ...quote, symbol, evaluatedAt, feeBreakEvenSpreadBps, funding,
          topOfBookSpreadBps: new Decimal(quote.bestBid).minus(quote.bestAsk).div(quote.bestAsk).mul(10_000).toString(),
          minimumNetShortfall: this.minimumNet.minus(net).toString(),
        });
        row.observation = { quote: economics, booksValidUntil };
        if (funding === "funded" && (!this.bestFunded || net.gt(this.bestFunded.net))) {
          this.bestFunded = { quote: economics, net };
        }
      } catch {
        // The row remains unavailable for this evaluation.
      }
    };
  }

  getSnapshot(now: number, isVenueFresh: (exchange: ExchangeId) => boolean) {
    return {
      minimumNetProfit: this.minimumNet.toString(),
      directions: Array.from(this.latest.values(), ({ direction, lastEvaluatedAt, observation }) => {
        const freshness = !observation ? "unavailable" : !isVenueFresh(direction.buyExchange) ||
          !isVenueFresh(direction.sellExchange) || now < observation.quote.evaluatedAt ||
          now > observation.booksValidUntil ? "stale" : "fresh";
        return { ...direction, lastEvaluatedAt, freshness, quote: observation?.quote ?? null };
      }),
      bestFundedQuote: this.bestFunded?.quote ?? null,
    };
  }

  private getFeeEconomics(quote: ScannedQuote, market: MappedMarket, direction: Direction):
    { feeBreakEvenSpreadBps: string | null; funding: Funding } {
    const buy = getTakerFeeInfo(direction.buyExchange);
    const sell = getTakerFeeInfo(direction.sellExchange);
    if (buy.paperFeeAsset?.kind !== "quote" || sell.paperFeeAsset?.kind !== "quote") {
      return { feeBreakEvenSpreadBps: null, funding: "unknown" };
    }
    // At break-even the sell proceeds after the sell fee equal the buy cost with its fee.
    const feeBreakEvenSpreadBps = new Decimal(buy.taker).plus(sell.taker)
      .div(new Decimal(1).minus(sell.taker)).mul(10_000).toString();
    const funding = this.capital.getFundingStatus({
      ...direction, amount: paperReservationAmount(quote), quoteAsset: market.quoteAsset,
      quantityAsset: market.baseAsset, quantity: quote.quantity,
      buyQuoteRequired: paperCapitalCharge(quote.buyCost, quote.buyFee).toString(),
      sellBaseRequired: quote.quantity,
    }, this.wallet);
    return { feeBreakEvenSpreadBps, funding };
  }
}
