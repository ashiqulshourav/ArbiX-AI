import { Decimal } from "decimal.js";
import { findTakerFeeInfo, paperTakerRate, type ExchangeFee, type PaperFeeModel } from "../config/trading-fees.js";
import type { SpotFeeLookup } from "../config/spot-fee-config.js";
import { CORE_MARKET_VENUES, type ExchangeId, type MarketExchangeId } from "../market/market-discovery.js";
import type { MappedMarket } from "../market/market-mapper.js";
import type { MarketMetadataIssue } from "../market/market-rule-metadata.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import {
  MultiCoinOrderBookManager,
  orderBookManager,
} from "../orderbook/multi-coin-orderbook-manager.js";
import type { OrderBook, PriceLevel } from "../orderbook/order-book.js";
import { calculateDepthProfit } from "./depth-profit-calculator.js";

const GATE_SPOT_FEE_ESTIMATE: ExchangeFee = {
  maker: 0.001, taker: 0.001, status: "estimated", source: "Gate global published spot VIP 0 rate",
  paperFeeAsset: { kind: "quote" },
};

export const DEFAULT_SCANNER_BOOK_AGE_MS = 2_000;

export interface ArbitrageOpportunity<Venue extends MarketExchangeId = ExchangeId> {
  symbol: string;
  buyExchange: Venue;
  sellExchange: Venue;
  quantity: string;
  buyBookAgeMs: number;
  sellBookAgeMs: number;
  feeVerification: "estimated" | "verified";
  result: NonNullable<ReturnType<typeof calculateDepthProfit>>;
  detectedAt: number;
  executionReady: false;
  tradingRulesComplete: boolean;
  /** Detached, timestamped data used to revalidate conservative paper fills. */
  orderBooks: {
    buy: ExecutionBookSnapshot<Venue>;
    sell: ExecutionBookSnapshot<Venue>;
    maxAgeMs: number;
  };
}

export interface ExecutionBookSnapshot<Venue extends MarketExchangeId = ExchangeId> {
  readonly exchange: Venue;
  readonly symbol: string;
  readonly observedAt: number;
  readonly valid: boolean;
  readonly connected: boolean;
  readonly asks: readonly PriceLevel[];
  readonly bids: readonly PriceLevel[];
}

export interface ScannerDiagnostics {
  missingQuantity: number;
  insufficientExchangeCoverage: number;
  missingOrderBook: number;
  disconnected: number;
  invalidOrderBook: number;
  invalidTimestamp: number;
  staleOrderBook: number;
  staleMarketMetadata: number;
  unavailableMarketMetadata: number;
  unavailableTradingFees: number;
  depthCalculationFailed: number;
  tradingRulesIncomplete: number;
  tradingRulesRejected: number;
  nonProfitable: number;
}

export type TradingRuleFailure = {
  symbol: string;
  buyExchange: MarketExchangeId;
  sellExchange: MarketExchangeId;
  quantity: string;
  buyNotional: string;
  sellNotional: string;
  buyMinNotional: string | undefined;
  sellMinNotional: string | undefined;
  buyFailures: ReturnType<typeof validateMarketOrderRules>["checks"];
  sellFailures: ReturnType<typeof validateMarketOrderRules>["checks"];
};

export interface ArbitrageScanResult<Venue extends MarketExchangeId = ExchangeId> {
  opportunities: ArbitrageOpportunity<Venue>[];
  evaluatedDirections: number;
  rejectedDirections: number;
  skippedMarkets: number;
  diagnostics: ScannerDiagnostics;
  ruleFailures: TradingRuleFailure[];
}

type ScannerObservationInput = Pick<ArbitrageScanResult, "diagnostics" | "evaluatedDirections" | "rejectedDirections" | "skippedMarkets"> & {
  opportunities: readonly unknown[];
};

export function describeScannerObservation(scan: ScannerObservationInput, observedAt: number, symbol: string | null) {
  return {
    observedAt, symbol, diagnostics: scan.diagnostics, evaluatedDirections: scan.evaluatedDirections,
    rejectedDirections: scan.rejectedDirections, skippedMarkets: scan.skippedMarkets,
    positiveCandidates: scan.opportunities.length,
  };
}

export interface ArbitrageScannerConfig {
  markets: MappedMarket[];
  quantities: Record<string, string>;
  manager?: MultiCoinOrderBookManager;
  maxBookAgeMs?: number;
  now?: number;
  marketMetadataIssue?: (exchange: MarketExchangeId, symbol: string) => MarketMetadataIssue | undefined;
  onQuote?: ScanQuoteObserver;
  paperFeeModel?: PaperFeeModel;
  spotFees?: SpotFeeLookup;
}

export type ScanQuoteObserver = (quote: ScannedQuote, booksValidUntil: number, symbol: string) => void;

export interface ScannedQuote {
  readonly buyExchange: MarketExchangeId;
  readonly sellExchange: MarketExchangeId;
  readonly bestAsk: string;
  readonly bestBid: string;
  readonly quantity: string;
  readonly buyCost: string;
  readonly sellRevenue: string;
  readonly buyFee: string;
  readonly sellFee: string;
  readonly grossProfit: string;
  readonly netProfit: string;
  readonly fees: string;
  readonly buyFeeAsset?: string;
  readonly buyFeeAmount?: string;
  readonly sellFeeAsset?: string;
  readonly sellFeeAmount?: string;
}

export function emptyArbitrageScan<Venue extends MarketExchangeId>(): ArbitrageScanResult<Venue> {
  return {
    opportunities: [],
    evaluatedDirections: 0,
    rejectedDirections: 0,
    skippedMarkets: 0,
    diagnostics: {
      missingQuantity: 0,
      insufficientExchangeCoverage: 0,
      missingOrderBook: 0,
      disconnected: 0,
      invalidOrderBook: 0,
      invalidTimestamp: 0,
      staleOrderBook: 0,
      staleMarketMetadata: 0,
      unavailableMarketMetadata: 0,
      unavailableTradingFees: 0,
      depthCalculationFailed: 0,
      tradingRulesIncomplete: 0,
      tradingRulesRejected: 0,
      nonProfitable: 0,
    },
    ruleFailures: [],
  };
}

export function scanArbitrage(config: ArbitrageScannerConfig & { exchanges?: undefined }): ArbitrageScanResult;
export function scanArbitrage<Venue extends MarketExchangeId>(
  config: ArbitrageScannerConfig & { exchanges: readonly Venue[] },
): ArbitrageScanResult<Venue>;
export function scanArbitrage(
  config: ArbitrageScannerConfig & { exchanges?: readonly MarketExchangeId[] },
): ArbitrageScanResult<MarketExchangeId> {
  return scan({ ...config, exchanges: config.exchanges ?? CORE_MARKET_VENUES }, new Map());
}

export function scanArbitrageBatch<Venue extends MarketExchangeId>(
  config: Omit<ArbitrageScannerConfig, "quantities" | "onQuote"> & { exchanges: readonly Venue[] },
  variants: readonly Pick<ArbitrageScannerConfig, "quantities" | "onQuote">[],
): ArbitrageScanResult<Venue>[] {
  const depth: ScanDepth = new Map();
  const now = config.now ?? Date.now();
  return variants.map((variant) => scan({ ...config, ...variant, now }, depth));
}

export function combineArbitrageScans<Venue extends MarketExchangeId>(
  scans: readonly ArbitrageScanResult<Venue>[],
): ArbitrageScanResult<Venue> {
  const combined = emptyArbitrageScan<Venue>();
  for (const scan of scans) {
    combined.opportunities.push(...scan.opportunities);
    combined.ruleFailures.push(...scan.ruleFailures);
    combined.evaluatedDirections += scan.evaluatedDirections;
    combined.rejectedDirections += scan.rejectedDirections;
    combined.skippedMarkets += scan.skippedMarkets;
    for (const key of Object.keys(scan.diagnostics) as (keyof ScannerDiagnostics)[]) combined.diagnostics[key] += scan.diagnostics[key];
  }
  combined.opportunities.sort((a, b) => new Decimal(b.result.netProfit).comparedTo(a.result.netProfit));
  return combined;
}

type ScanDepth = Map<OrderBook, { asks?: PriceLevel[]; bids?: PriceLevel[] }>;

function scan<Venue extends MarketExchangeId>(
  config: ArbitrageScannerConfig & { exchanges: readonly Venue[] },
  sortedDepth: ScanDepth,
): ArbitrageScanResult<Venue> {
  const manager = config.manager ?? orderBookManager;
  const exchanges = config.exchanges;
  const maxBookAgeMs = config.maxBookAgeMs ?? DEFAULT_SCANNER_BOOK_AGE_MS;
  const now = config.now ?? Date.now();

  if (!Number.isFinite(maxBookAgeMs) || maxBookAgeMs <= 0) {
    throw new Error("maxBookAgeMs must be greater than zero");
  }

  if (!Number.isFinite(now) || now <= 0) {
    throw new Error("Invalid scan timestamp");
  }

  const { opportunities, ruleFailures, diagnostics } = emptyArbitrageScan<Venue>();

  let evaluatedDirections = 0;
  let rejectedDirections = 0;
  let skippedMarkets = 0;

  function readDepth(book: OrderBook, side: "asks" | "bids"): PriceLevel[] {
    let depth = sortedDepth.get(book);
    if (!depth) {
      depth = {};
      sortedDepth.set(book, depth);
    }
    return depth[side] ??= side === "asks" ? book.getAsks() : book.getBids();
  }

  const reject = (reason: keyof ScannerDiagnostics) => {
    diagnostics[reason]++;
    rejectedDirections++;
  };

  for (const market of config.markets) {
    const quantity = config.quantities[market.symbol];

    if (!quantity) {
      skippedMarkets++;
      diagnostics.missingQuantity++;
      continue;
    }

    const quantityDecimal = new Decimal(quantity);

    if (!quantityDecimal.isFinite() || quantityDecimal.lte(0)) {
      throw new Error(`Invalid quantity for ${market.symbol}`);
    }

    const availableExchanges = exchanges.filter(
      (exchange) => market.exchanges[exchange] !== undefined,
    );

    if (availableExchanges.length < 2) {
      skippedMarkets++;
      diagnostics.insufficientExchangeCoverage++;
      continue;
    }

    for (const buyExchange of availableExchanges) {
      for (const sellExchange of availableExchanges) {
        if (buyExchange === sellExchange) continue;

        const metadataIssue = config.marketMetadataIssue?.(buyExchange, market.symbol) ??
          config.marketMetadataIssue?.(sellExchange, market.symbol);
        if (metadataIssue) {
          reject(metadataIssue);
          continue;
        }

        const buyBook = manager.get(buyExchange, market.symbol);
        const sellBook = manager.get(sellExchange, market.symbol);

        if (!buyBook || !sellBook) {
          reject("missingOrderBook");
          continue;
        }

        const buyConnection = manager.getConnectionState(
          buyExchange,
          market.symbol,
        );

        const sellConnection = manager.getConnectionState(
          sellExchange,
          market.symbol,
        );

        if (buyConnection !== "connected" || sellConnection !== "connected") {
          reject("disconnected");
          continue;
        }

        if (!buyBook.isValid() || !sellBook.isValid()) {
          reject("invalidOrderBook");
          continue;
        }

        const buyUpdatedAt = buyBook.getLastUpdatedAt();
        const sellUpdatedAt = sellBook.getLastUpdatedAt();

        if (buyUpdatedAt <= 0 || sellUpdatedAt <= 0) {
          reject("invalidTimestamp");
          continue;
        }

        const buyBookAgeMs = now - buyUpdatedAt;
        const sellBookAgeMs = now - sellUpdatedAt;

        if (
          buyBookAgeMs < 0 ||
          sellBookAgeMs < 0 ||
          buyBookAgeMs > maxBookAgeMs ||
          sellBookAgeMs > maxBookAgeMs
        ) {
          reject("staleOrderBook");
          continue;
        }

        const buyFee = buyExchange === "gate" ? GATE_SPOT_FEE_ESTIMATE : config.spotFees
          ? config.spotFees(buyExchange, market.symbol) : findTakerFeeInfo(buyExchange, config.paperFeeModel);
        const sellFee = sellExchange === "gate" ? GATE_SPOT_FEE_ESTIMATE : config.spotFees
          ? config.spotFees(sellExchange, market.symbol) : findTakerFeeInfo(sellExchange, config.paperFeeModel);
        if (!buyFee?.paperFeeAsset || !sellFee?.paperFeeAsset) {
          reject("unavailableTradingFees");
          continue;
        }

        evaluatedDirections++;

        const buyAsks = readDepth(buyBook, "asks");
        const sellBids = readDepth(sellBook, "bids");
        let result: ReturnType<typeof calculateDepthProfit>;
        try {
          result = calculateDepthProfit({ buyAsks, sellBids, quantity, buyFeeRate: paperTakerRate(buyFee, "buy"),
            sellFeeRate: paperTakerRate(sellFee, "sell"), buyFeeInfo: buyFee, sellFeeInfo: sellFee,
            buyExchange, sellExchange, baseAsset: market.baseAsset, quoteAsset: market.quoteAsset });
        } catch {
          reject("unavailableTradingFees");
          continue;
        }

        if (!result) {
          reject("depthCalculationFailed");
          continue;
        }

        const buyMarket = market.exchanges[buyExchange];
        const sellMarket = market.exchanges[sellExchange];

        if (!buyMarket || !sellMarket) {
          reject("tradingRulesIncomplete");
          continue;
        }

        const buyRules = validateMarketOrderRules(
          buyMarket,
          quantity,
          result.buyCost,
          buyAsks.map(({ price }) => price),
        );

        const sellRules = validateMarketOrderRules(
          sellMarket,
          quantity,
          result.sellRevenue,
          sellBids.map(({ price }) => price),
        );

        const tradingRulesComplete = buyRules.complete && sellRules.complete;

        if (!tradingRulesComplete) {
          diagnostics.tradingRulesIncomplete++;
        }

        // Known rule violations must always reject the direction.
        const buyFailures = buyRules.checks.filter(
          (check) => check.status === "failed",
        );

        const sellFailures = sellRules.checks.filter(
          (check) => check.status === "failed",
        );

        if (buyFailures.length > 0 || sellFailures.length > 0) {
          ruleFailures.push({
            symbol: market.symbol,
            buyExchange,
            sellExchange,
            quantity,
            buyNotional: result.buyCost,
            sellNotional: result.sellRevenue,
            buyMinNotional: buyMarket.minNotional,
            sellMinNotional: sellMarket.minNotional,
            buyFailures,
            sellFailures,
          });

          reject("tradingRulesRejected");
          continue;
        }
        if (!tradingRulesComplete) {
          reject("tradingRulesIncomplete");
          continue;
        }
        config.onQuote?.({ buyExchange, sellExchange, bestAsk: buyAsks[0]!.price, bestBid: sellBids[0]!.price,
          quantity, buyCost: result.buyCost, sellRevenue: result.sellRevenue, buyFee: result.buyFee, sellFee: result.sellFee,
          ...(config.paperFeeModel && { buyFeeAsset: result.buyFeeAsset, buyFeeAmount: result.buyFeeAmount, sellFeeAsset: result.sellFeeAsset,
            sellFeeAmount: result.sellFeeAmount }),
          grossProfit: result.grossProfit, netProfit: result.netProfit, fees: result.totalFees },
        Math.min(buyUpdatedAt, sellUpdatedAt) + maxBookAgeMs, market.symbol);
        if (!result.profitable) {
          reject("nonProfitable");
          continue;
        }

        opportunities.push({
          symbol: market.symbol,
          buyExchange,
          sellExchange,
          quantity,
          buyBookAgeMs,
          sellBookAgeMs,
          // The scanner only uses configured estimates; it has no account fee data.
          feeVerification: buyFee.status === "verified" && sellFee.status === "verified" ? "verified" : "estimated",
          result,
          detectedAt: now,
          executionReady: false,
          tradingRulesComplete,
          orderBooks: {
            buy: freezeExecutionBookSnapshot({
              exchange: buyExchange,
              symbol: market.symbol,
              observedAt: buyUpdatedAt,
              valid: buyBook.isValid(),
              connected: buyConnection === "connected",
              asks: buyAsks,
              bids: readDepth(buyBook, "bids"),
            }),
            sell: freezeExecutionBookSnapshot({
              exchange: sellExchange,
              symbol: market.symbol,
              observedAt: sellUpdatedAt,
              valid: sellBook.isValid(),
              connected: sellConnection === "connected",
              asks: readDepth(sellBook, "asks"),
              bids: sellBids,
            }),
            maxAgeMs: maxBookAgeMs,
          },
        });
      }
    }
  }

  opportunities.sort((a, b) =>
    new Decimal(b.result.netProfit).comparedTo(new Decimal(a.result.netProfit)),
  );

  return {
    opportunities,
    evaluatedDirections,
    rejectedDirections,
    skippedMarkets,
    diagnostics,
    ruleFailures,
  };
}

function freezeExecutionBookSnapshot<Venue extends MarketExchangeId>(
  snapshot: ExecutionBookSnapshot<Venue>,
): ExecutionBookSnapshot<Venue> {
  const asks = snapshot.asks.map((level) => Object.freeze({ ...level }));
  const bids = snapshot.bids.map((level) => Object.freeze({ ...level }));
  return Object.freeze({
    ...snapshot,
    asks: Object.freeze(asks),
    bids: Object.freeze(bids),
  });
}
