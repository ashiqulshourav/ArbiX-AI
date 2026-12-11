import { Decimal } from "decimal.js";
import type { ArbitrageOpportunity } from "../arbitrage/arbitrage-scanner.js";
import { getTakerFeeInfo } from "../config/trading-fees.js";
import type { ExchangeId } from "../market/market-discovery.js";
import type { MappedMarket } from "../market/market-mapper.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import type { RiskManager } from "../risk/risk-manager.js";
import type { ExecutionTracker } from "../runtime/execution-tracker.js";
import {
  CapitalAllocationManager,
  type CapitalReservation,
  type CapitalReservationOwnership,
} from "./capital-allocation-manager.js";
import { VirtualWallet } from "./virtual-wallet.js";

export interface PaperTrade {
  readonly id: string;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly buyExchange: ExchangeId;
  readonly sellExchange: ExchangeId;
  readonly quantity: string;
  readonly buyPrice: string;
  readonly sellPrice: string;
  readonly buyCost: string;
  readonly sellRevenue: string;
  readonly buyFee: string;
  readonly sellFee: string;
  readonly totalFees: string;
  readonly netProfit: string;
  readonly feeVerification: "estimated" | "verified";
  readonly executedAt: number;
  readonly executionReady: false;
}

export type PaperTradeExecutionResult =
  | {
      success: true;
      trade: PaperTrade;
    }
  | {
      success: false;
      reason: string;
    };

export class PaperTradeExecutor {
  private readonly trades: PaperTrade[] = [];
  private readonly executedOpportunityKeys = new Set<string>();
  private readonly maxRememberedOpportunities = 1_000;
  private nextTradeId = 1;

  constructor(
    private readonly wallet: VirtualWallet,
    private readonly riskManager?: RiskManager,
    private readonly capitalManager?: CapitalAllocationManager,
    private readonly executionTracker?: ExecutionTracker,
  ) {}

  getTrades(): PaperTrade[] {
    return this.trades.map((trade) => ({ ...trade }));
  }

  private createOpportunityKey(opportunity: ArbitrageOpportunity): string {
    return JSON.stringify([
      opportunity.detectedAt,
      opportunity.symbol,
      opportunity.buyExchange,
      opportunity.sellExchange,
      opportunity.quantity,
      opportunity.result.buyCost,
      opportunity.result.sellRevenue,
      opportunity.result.buyAveragePrice,
      opportunity.result.sellAveragePrice,
    ]);
  }

  private rememberExecutedOpportunity(key: string): void {
    this.executedOpportunityKeys.add(key);

    if (this.executedOpportunityKeys.size > this.maxRememberedOpportunities) {
      const oldestKey = this.executedOpportunityKeys.values().next().value;

      if (oldestKey !== undefined) {
        this.executedOpportunityKeys.delete(oldestKey);
      }
    }
  }

  execute(
    opportunity: ArbitrageOpportunity,
    market: MappedMarket,
  ): PaperTradeExecutionResult {
    let executionAttempted = false;
    let executionCommitted = false;
    let capitalReservationId: string | undefined;
    let capitalReservationOwnership: CapitalReservationOwnership | undefined;
    let capitalReservationReleaseAttempted = false;
    let cycleId: string | undefined;
    let riskSuccessBookkeepingAttempted = false;

    let committedTrade: PaperTrade | undefined;
    let committedOpportunityKey: string | undefined;

    const releaseCapitalReservation = (): void => {
      if (!capitalReservationId || capitalReservationReleaseAttempted) return;
      capitalReservationReleaseAttempted = true;
      try {
        const result = this.capitalManager?.release(
          capitalReservationId,
          capitalReservationOwnership,
        );
        if (!result) {
          throw new Error("Capital manager is unavailable for reservation release.");
        }
        if (result.status === "rejected" || result.status === "unknown") {
          throw new Error(
            `Reservation ${result.status}: ${"reason" in result ? result.reason : result.reservationId}`,
          );
        }
      } catch (error) {
        this.reportCleanupFailure("Capital reservation release", error);
      }
    };

    try {
      if (opportunity.executionReady !== false) {
        return { success: false, reason: "Live execution is not supported." };
      }

      if (
        opportunity.symbol !== market.symbol ||
        !market.symbol ||
        !market.baseAsset ||
        !market.quoteAsset
      ) {
        return { success: false, reason: "Market mismatch." };
      }

      if (
        !market.exchanges[opportunity.buyExchange] ||
        !market.exchanges[opportunity.sellExchange] ||
        opportunity.buyExchange === opportunity.sellExchange
      ) {
        return { success: false, reason: "Invalid exchange configuration." };
      }

      const quantity = new Decimal(opportunity.quantity);
      const buyCost = new Decimal(opportunity.result.buyCost);
      const sellRevenue = new Decimal(opportunity.result.sellRevenue);
      const buyPrice = new Decimal(opportunity.result.buyAveragePrice);
      const sellPrice = new Decimal(opportunity.result.sellAveragePrice);

      if (
        !quantity.isFinite() ||
        !buyCost.isFinite() ||
        !sellRevenue.isFinite() ||
        !buyPrice.isFinite() ||
        !sellPrice.isFinite() ||
        quantity.lte(0) ||
        buyCost.lte(0) ||
        sellRevenue.lte(0) ||
        buyPrice.lte(0) ||
        sellPrice.lte(0) ||
        opportunity.result.quantity !== opportunity.quantity ||
        !opportunity.result.fullyFilled
      ) {
        return { success: false, reason: "Invalid trade calculation." };
      }

      const buyFeeInfo = getTakerFeeInfo(opportunity.buyExchange);
      const sellFeeInfo = getTakerFeeInfo(opportunity.sellExchange);

      const buyFee = buyCost.mul(String(buyFeeInfo.taker));
      const sellFee = sellRevenue.mul(String(sellFeeInfo.taker));

      const totalFees = buyFee.plus(sellFee);
      const grossProfit = sellRevenue.minus(buyCost);
      const netProfit = grossProfit.minus(totalFees);

      const reportedBuyFee = new Decimal(opportunity.result.buyFee);
      const reportedSellFee = new Decimal(opportunity.result.sellFee);
      const reportedTotalFees = new Decimal(opportunity.result.totalFees);
      const reportedGrossProfit = new Decimal(opportunity.result.grossProfit);
      const reportedNetProfit = new Decimal(opportunity.result.netProfit);
      const reportedNetRoi = new Decimal(opportunity.result.netRoi);

      const reportedValues = [
        reportedBuyFee,
        reportedSellFee,
        reportedTotalFees,
        reportedGrossProfit,
        reportedNetProfit,
        reportedNetRoi,
      ];

      if (reportedValues.some((value) => !value.isFinite())) {
        return {
          success: false,
          reason: "Invalid opportunity calculation values.",
        };
      }

      const expectedNetRoi = netProfit.div(buyCost).mul(100);

      const calculationsMatch =
        reportedBuyFee.eq(buyFee) &&
        reportedSellFee.eq(sellFee) &&
        reportedTotalFees.eq(totalFees) &&
        reportedGrossProfit.eq(grossProfit) &&
        reportedNetProfit.eq(netProfit) &&
        reportedNetRoi.eq(expectedNetRoi) &&
        opportunity.result.profitable === netProfit.gt(0);

      if (!calculationsMatch) {
        return {
          success: false,
          reason: "Opportunity calculations are inconsistent.",
        };
      }

      if (!netProfit.gt(0)) {
        return {
          success: false,
          reason: "Trade is not profitable after fees.",
        };
      }

      const buyExchange = opportunity.buyExchange;
      const sellExchange = opportunity.sellExchange;

      const buyMarket = market.exchanges[buyExchange];
      const sellMarket = market.exchanges[sellExchange];

      if (!buyMarket || !sellMarket) {
        return { success: false, reason: "Market metadata unavailable." };
      }

      if (
        buyMarket.exchange !== buyExchange ||
        sellMarket.exchange !== sellExchange ||
        buyMarket.symbol !== market.symbol ||
        sellMarket.symbol !== market.symbol ||
        buyMarket.baseAsset !== market.baseAsset ||
        sellMarket.baseAsset !== market.baseAsset ||
        buyMarket.quoteAsset !== market.quoteAsset ||
        sellMarket.quoteAsset !== market.quoteAsset
      ) {
        return {
          success: false,
          reason: "Exchange market metadata mismatch.",
        };
      }

      const buyRules = validateMarketOrderRules(
        buyMarket,
        quantity.toString(),
        buyCost.toString(),
      );

      const sellRules = validateMarketOrderRules(
        sellMarket,
        quantity.toString(),
        sellRevenue.toString(),
      );

      if (
        !buyRules.valid ||
        !buyRules.complete ||
        !sellRules.valid ||
        !sellRules.complete
      ) {
        return {
          success: false,
          reason: "Trading rules validation failed.",
        };
      }

      const requiredQuoteBalance = buyCost.plus(buyFee);
      const availableQuoteBalance = new Decimal(
        this.wallet.getBalance(buyExchange, market.quoteAsset),
      );

      const availableBaseBalance = new Decimal(
        this.wallet.getBalance(sellExchange, market.baseAsset),
      );

      if (availableQuoteBalance.lt(requiredQuoteBalance)) {
        return {
          success: false,
          reason: `Insufficient ${market.quoteAsset} balance on ${buyExchange}.`,
        };
      }

      if (availableBaseBalance.lt(quantity)) {
        return {
          success: false,
          reason: `Insufficient ${market.baseAsset} balance on ${sellExchange}.`,
        };
      }

      // Risk validation happens after trade validation and before wallet mutation.
      if (this.riskManager) {
        const riskCheck = this.riskManager.evaluate(opportunity);

        if (!riskCheck.allowed) {
          return {
            success: false,
            reason: `Risk check failed: ${riskCheck.reasons.join(" ")}`,
          };
        }
      }

      if (this.executionTracker && !this.executionTracker.canAcceptExecution()) {
        return {
          success: false,
          reason: "Bot is stopped or stopping; no new paper trade cycle is accepted.",
        };
      }

      const opportunityKey = this.createOpportunityKey(opportunity);

      if (this.executedOpportunityKeys.has(opportunityKey)) {
        return {
          success: false,
          reason: "Duplicate opportunity already executed.",
        };
      }

      if (this.capitalManager) {
        const capitalReservation: CapitalReservation = {
          buyExchange,
          sellExchange,
          amount: requiredQuoteBalance.toString(),
          quoteAsset: market.quoteAsset,
          quantityAsset: market.baseAsset,
          quantity: quantity.toString(),
        };

        const capitalCheck = this.capitalManager.reserve(
          capitalReservation,
          this.wallet,
        );

        if (!capitalCheck.allowed) {
          return {
            success: false,
            reason: `Capital allocation rejected: ${capitalCheck.reason}`,
          };
        }
        capitalReservationId = capitalCheck.reservationId;
        capitalReservationOwnership = { buyExchange, sellExchange };
      }

      if (this.executionTracker) {
        cycleId = this.executionTracker.beginCycle(
          market.symbol,
          buyExchange,
          sellExchange,
          quantity.toString(),
        ) ?? undefined;

        if (!cycleId) {
          releaseCapitalReservation();
          return {
            success: false,
            reason: "Bot is stopped or stopping; no new paper trade cycle is accepted.",
          };
        }

        if (capitalReservationId) {
          const association = this.capitalManager?.associateExecution(
            capitalReservationId,
            cycleId,
          );
          if (!association?.associated) {
            throw new Error("Capital reservation could not be associated with its execution cycle.");
          }
          capitalReservationOwnership = {
            buyExchange,
            sellExchange,
            executionId: cycleId,
          };
        }
      }

      const netSellRevenue = sellRevenue.minus(sellFee);

      const trade: PaperTrade = Object.freeze({
        id: `paper-${this.nextTradeId}`,
        symbol: market.symbol,
        baseAsset: market.baseAsset,
        quoteAsset: market.quoteAsset,
        buyExchange,
        sellExchange,
        quantity: quantity.toString(),
        buyPrice: buyPrice.toString(),
        sellPrice: sellPrice.toString(),
        buyCost: buyCost.toString(),
        sellRevenue: sellRevenue.toString(),
        buyFee: buyFee.toString(),
        sellFee: sellFee.toString(),
        totalFees: totalFees.toString(),
        netProfit: netProfit.toString(),
        feeVerification:
          buyFeeInfo.status === "verified" && sellFeeInfo.status === "verified"
            ? "verified"
            : "estimated",
        executedAt: Date.now(),
        executionReady: false,
      });

      committedTrade = trade;
      committedOpportunityKey = opportunityKey;

      // The wallet batch is the only operation treated as an execution attempt.
      executionAttempted = true;

      this.wallet.executeBatch([
        {
          exchange: buyExchange,
          asset: market.quoteAsset,
          type: "withdrawal",
          amount: requiredQuoteBalance.toString(),
        },
        {
          exchange: buyExchange,
          asset: market.baseAsset,
          type: "deposit",
          amount: quantity.toString(),
        },
        {
          exchange: sellExchange,
          asset: market.baseAsset,
          type: "withdrawal",
          amount: quantity.toString(),
        },
        {
          exchange: sellExchange,
          asset: market.quoteAsset,
          type: "deposit",
          amount: netSellRevenue.toString(),
        },
      ]);

      executionCommitted = true;
      if (cycleId) {
        this.executionTracker?.reconcile(
          cycleId,
          {
            status: "filled",
            filledAmount: quantity.toString(),
            residualExposure: "0",
          },
          {
            status: "filled",
            filledAmount: quantity.toString(),
            residualExposure: "0",
          },
        );
      }
      if (capitalReservationId) {
        releaseCapitalReservation();
      }

      // The wallet commit is the definitive execution success boundary.
      // Record the trade before performing additional bookkeeping.
      this.trades.push(trade);
      this.nextTradeId++;

      this.rememberExecutedOpportunity(opportunityKey);

      if (this.riskManager) {
        riskSuccessBookkeepingAttempted = true;
        this.riskManager.recordExecution(true, netProfit.toString());
      }

      return {
        success: true,
        trade: { ...trade },
      };
    } catch (error) {
      if (executionCommitted && committedTrade) {
        this.reportCleanupFailure("Post-commit bookkeeping", error);

        // The wallet is authoritative after commit. Finish remaining bookkeeping
        // independently, while preserving any unresolved tracker state.
        releaseCapitalReservation();
        if (this.riskManager && !riskSuccessBookkeepingAttempted) {
          riskSuccessBookkeepingAttempted = true;
          try {
            this.riskManager.recordExecution(true, committedTrade.netProfit);
          } catch (bookkeepingError) {
            this.reportCleanupFailure("Post-commit risk bookkeeping", bookkeepingError);
          }
        }

        const trade = committedTrade;

        if (!this.trades.some((item) => item.id === trade.id)) {
          this.trades.push(trade);
          this.nextTradeId++;
        }
        if (committedOpportunityKey) {
          this.rememberExecutedOpportunity(committedOpportunityKey);
        }

        return {
          success: true,
          trade: { ...trade },
        };
      }

      if (cycleId && !executionCommitted) {
        try {
          this.executionTracker?.reconcile(
            cycleId,
            {
              status: "failed",
              filledAmount: "0",
              residualExposure: "0",
            },
            {
              status: "failed",
              filledAmount: "0",
              residualExposure: "0",
            },
          );
        } catch (cleanupError) {
          this.reportCleanupFailure("Execution tracker cleanup", cleanupError);
        }
      }
      releaseCapitalReservation();

      if (executionAttempted && !executionCommitted && this.riskManager) {
        try {
          this.riskManager.recordExecution(false);
        } catch (cleanupError) {
          this.reportCleanupFailure("Risk failure bookkeeping", cleanupError);
        }
      }

      return {
        success: false,
        reason:
          error instanceof Error ? error.message : "Unknown paper trade error.",
      };
    }
  }

  private reportCleanupFailure(operation: string, error: unknown): void {
    console.error(`[PaperTradeExecutor] ${operation} failed:`, error);
  }
}
