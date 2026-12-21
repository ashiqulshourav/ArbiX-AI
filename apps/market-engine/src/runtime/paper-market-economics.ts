import { Decimal } from "decimal.js";
import type { ScannedQuote, ScanQuoteObserver } from "../arbitrage/arbitrage-scanner.js";
import { getTakerFeeInfo } from "../config/trading-fees.js";
import type { ExchangeId } from "../market/market-discovery.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { paperCapitalCharge, paperReservationAmount, type CapitalAllocationManager } from "../portfolio/capital-allocation-manager.js";
import type { VirtualWallet } from "../portfolio/virtual-wallet.js";

const directions = [
  { buyExchange: "binance", sellExchange: "bybit" },
  { buyExchange: "bybit", sellExchange: "binance" },
] as const;

type Direction = typeof directions[number];
type Funding = ReturnType<CapitalAllocationManager["getFundingStatus"]>;

interface EconomicsQuote extends ScannedQuote {
  evaluatedAt: number;
  topOfBookSpreadBps: string;
  feeBreakEvenSpreadBps: string | null;
  minimumNetShortfall: string;
  funding: Funding;
}

export class PaperMarketEconomics {
  private readonly minimumNet: Decimal;
  private readonly latest = directions.map((direction) => ({
    direction, lastEvaluatedAt: null as number | null,
    observation: null as { quote: EconomicsQuote; booksValidUntil: number } | null,
  }));
  private bestFunded: { quote: EconomicsQuote; net: Decimal } | null = null;

  constructor(
    private readonly symbol: string,
    minimumNet: string,
    private readonly capital: Pick<CapitalAllocationManager, "getFundingStatus">,
    private readonly wallet: Pick<VirtualWallet, "getBalance">,
  ) {
    this.minimumNet = new Decimal(minimumNet);
  }

  reset(): void {
    for (const row of this.latest) {
      row.lastEvaluatedAt = null;
      row.observation = null;
    }
    this.bestFunded = null;
  }

  observeScan(market: MappedMarket, venues: readonly ExchangeId[], evaluatedAt: number): ScanQuoteObserver | undefined {
    if (market.symbol !== this.symbol || !venues.includes("binance") || !venues.includes("bybit")) return undefined;

    for (const row of this.latest) {
      row.lastEvaluatedAt = evaluatedAt;
      row.observation = null;
    }
    return (quote, booksValidUntil) => {
      const row = this.latest.find(({ direction }) =>
        direction.buyExchange === quote.buyExchange && direction.sellExchange === quote.sellExchange);
      if (!row) return;

      // A diagnostic calculation must never alter the result of the underlying scan.
      try {
        const { feeBreakEvenSpreadBps, funding } = this.getFeeEconomics(quote, market, row.direction);
        const net = new Decimal(quote.netProfit);
        const economics: EconomicsQuote = {
          ...quote, evaluatedAt, feeBreakEvenSpreadBps, funding,
          topOfBookSpreadBps: new Decimal(quote.bestBid).minus(quote.bestAsk).div(quote.bestAsk).mul(10_000).toString(),
          minimumNetShortfall: this.minimumNet.minus(net).toString(),
        };
        row.observation = { quote: economics, booksValidUntil };
        if (funding === "funded" && (!this.bestFunded || net.gt(this.bestFunded.net))) {
          this.bestFunded = { quote: economics, net };
        }
      } catch {
        // The row remains unavailable for this evaluation.
      }
    };
  }

  getSnapshot(now: number, booksFresh: boolean) {
    return {
      minimumNetProfit: this.minimumNet.toString(),
      directions: this.latest.map(({ direction, lastEvaluatedAt, observation }) => {
        const freshness = !observation ? "unavailable" : !booksFresh || now < observation.quote.evaluatedAt ||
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
