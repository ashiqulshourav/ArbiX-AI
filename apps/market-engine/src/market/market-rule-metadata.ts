import { Decimal } from "decimal.js";
import { CORE_MARKET_VENUES, type MarketExchangeId, type MarketDiscoveryResult, type SpotMarket } from "./market-discovery.js";
import { isOkxRuleEvidenceCurrent } from "./okx-spot-rules.js";

export const MARKET_METADATA_REFRESH_MS = 60_000;
export const MARKET_METADATA_MAX_AGE_MS = 300_000;
const MARKET_VENUES = [...CORE_MARKET_VENUES, "gate"] as const;

const ruleFields = [
  "minPrice", "maxPrice", "priceTickSize", "quantityStepSize", "marketQuantityStepSize",
  "minQuantity", "marketMinQuantity", "maxQuantity", "marketMaxQuantity", "minNotional", "maxNotional",
] as const satisfies readonly (keyof SpotMarket)[];
const numericRule = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function hasValidRules(market: SpotMarket): boolean {
  const values = new Map<(typeof ruleFields)[number], Decimal>();
  for (const field of ruleFields) {
    const value = market[field];
    if (value === undefined) continue;
    if (typeof value !== "string" || !numericRule.test(value) || !Number.isFinite(Number(value))) return false;
    const parsed = new Decimal(value);
    if (!parsed.isFinite() || !parsed.gt(0)) return false;
    values.set(field, parsed);
  }
  return ([
    ["minPrice", "maxPrice"], ["minQuantity", "maxQuantity"], ["minNotional", "maxNotional"],
    ["marketMinQuantity", "marketMaxQuantity"], ["minQuantity", "marketMaxQuantity"],
    ["marketMinQuantity", "maxQuantity"],
  ] as const).every(([min, max]) => {
    const minimum = values.get(min);
    const maximum = values.get(max);
    return !minimum || !maximum || minimum.lte(maximum);
  });
}

export function canReplaceMarketRules(previous: SpotMarket, next: SpotMarket): boolean {
  return hasValidRules(next) && (!previous.okxRuleEvidence || !!next.okxRuleEvidence) && ruleFields.every((field) =>
    previous[field] === undefined || next[field] !== undefined);
}

export type MarketMetadataIssue = "staleMarketMetadata" | "unavailableMarketMetadata";

interface VenueMetadata {
  markets: Map<string, SpotMarket>;
  unavailable: Set<string>;
  observedAt: string | null;
  observedTick: number | null;
  lastError: string | null;
}

function emptyVenue(): VenueMetadata {
  return { markets: new Map(), unavailable: new Set(), observedAt: null, observedTick: null, lastError: null };
}

export class MarketRuleMetadata {
  private seeded = false;
  private readonly venues: Record<MarketExchangeId, VenueMetadata> = {
    binance: emptyVenue(), bybit: emptyVenue(), okx: emptyVenue(), gate: emptyVenue(),
  };

  accept(discovery: MarketDiscoveryResult, scopedVenues?: readonly MarketExchangeId[]) {
    const observedAt = new Date().toISOString();
    const observedTick = performance.now();
    for (const exchange of MARKET_VENUES) {
      if (scopedVenues && !scopedVenues.includes(exchange)) continue;
      const current = this.venues[exchange];
      const received = discovery.markets.filter((market) => market.exchange === exchange);
      // A scoped catalogue can be successfully read after its selected symbol is withdrawn.
      if (discovery.failedExchanges.includes(exchange) || (!scopedVenues && received.length === 0)) {
        current.lastError = "No usable venue catalogue was received.";
        continue;
      }

      const markets = new Map(current.markets);
      const unavailable = new Set(current.markets.keys());
      const nativeSymbols = new Set<string>();
      const duplicateNativeSymbols = new Set<string>();
      for (const { exchangeSymbol } of received) {
        if (nativeSymbols.has(exchangeSymbol)) duplicateNativeSymbols.add(exchangeSymbol);
        nativeSymbols.add(exchangeSymbol);
      }
      const seen = new Set<string>();
      for (const market of received) {
        const { symbol, exchangeSymbol, baseAsset, quoteAsset } = market;
        const previous = current.markets.get(symbol);
        // A new listing or native identity must wait for explicit stop and start.
        if (this.seeded && !previous) continue;
        if (seen.has(symbol)) {
          if (previous) markets.set(symbol, previous);
          else markets.delete(symbol);
          unavailable.add(symbol);
          continue;
        }
        seen.add(symbol);
        if (!baseAsset || !exchangeSymbol || duplicateNativeSymbols.has(exchangeSymbol) ||
            quoteAsset !== "USDT" || symbol !== `${baseAsset}/${quoteAsset}` ||
            (previous && previous.exchangeSymbol !== exchangeSymbol)) {
          unavailable.add(symbol);
          continue;
        }
        // A retained row has already passed validation. Keep it when its rules match.
        if (previous && previous.okxRuleEvidence === market.okxRuleEvidence &&
            ruleFields.every((field) => previous[field] === market[field])) {
          unavailable.delete(symbol);
          continue;
        }
        if (!(previous ? canReplaceMarketRules(previous, market) : hasValidRules(market))) {
          unavailable.add(symbol);
          continue;
        }
        markets.set(symbol, { ...market });
        unavailable.delete(symbol);
      }
      this.venues[exchange] = { markets, unavailable, observedAt, observedTick, lastError: null };
    }
    this.seeded = true;
  }

  failed(message: string) {
    for (const venue of MARKET_VENUES) this.venues[venue].lastError = message;
  }

  lastKnown(exchange: MarketExchangeId, symbol: string): SpotMarket | undefined {
    const market = this.venues[exchange].markets.get(symbol);
    return market && { ...market };
  }

  issue(exchange: MarketExchangeId, symbol: string): MarketMetadataIssue | undefined {
    const venue = this.venues[exchange];
    const market = venue.markets.get(symbol);
    if (!market || venue.unavailable.has(symbol)) return "unavailableMarketMetadata";
    if (this.isStale(venue) || (market.okxRuleEvidence && !isOkxRuleEvidenceCurrent(market.okxRuleEvidence))) return "staleMarketMetadata";
  }

  private isStale(venue: VenueMetadata) {
    return venue.observedTick === null || performance.now() - venue.observedTick >= MARKET_METADATA_MAX_AGE_MS;
  }

  status(exchange: MarketExchangeId) {
    const venue = this.venues[exchange];
    const state = venue.observedAt === null ? "unavailable"
      : this.isStale(venue) ? "stale" : venue.lastError ? "retained" : "fresh";
    return { state, lastSuccessfulAt: venue.observedAt, lastError: venue.lastError };
  }
}
