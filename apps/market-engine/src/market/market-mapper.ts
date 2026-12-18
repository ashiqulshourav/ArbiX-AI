import { CORE_MARKET_VENUES, type MarketExchangeCounts, type MarketExchangeId, type SpotMarket } from "./market-discovery.js";

export interface MappedMarket {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  exchanges: Partial<Record<MarketExchangeId, SpotMarket>>;
}

export interface MarketMappingResult {
  markets: MappedMarket[];
  totalMarkets: number;
  exchangeCoverage: MarketExchangeCounts;
  coverage: {
    twoOrMoreExchanges: number;
    allThreeExchanges: number;
  };
}

export function mapMarkets(markets: SpotMarket[]): MarketMappingResult {
  const marketMap = new Map<string, MappedMarket>();

  const exchangeCoverage: MarketExchangeCounts = {
    binance: 0,
    bybit: 0,
    okx: 0,
  };

  for (const market of markets) {
    // First version supports USDT spot markets only.
    if (market.quoteAsset !== "USDT") {
      continue;
    }

    const symbol = `${market.baseAsset}/${market.quoteAsset}`;

    let mappedMarket = marketMap.get(symbol);

    if (!mappedMarket) {
      mappedMarket = {
        symbol,
        baseAsset: market.baseAsset,
        quoteAsset: market.quoteAsset,
        exchanges: {},
      };

      marketMap.set(symbol, mappedMarket);
    }

    // Avoid accidentally counting duplicate exchange entries.
    if (mappedMarket.exchanges[market.exchange]) {
      continue;
    }

    mappedMarket.exchanges[market.exchange] = market;
    exchangeCoverage[market.exchange] = (exchangeCoverage[market.exchange] ?? 0) + 1;
  }

  const allMarkets = [...marketMap.values()];

  const twoOrMoreExchanges = allMarkets.filter(
    (market) => Object.keys(market.exchanges).length >= 2,
  ).length;

  const allThreeExchanges = allMarkets.filter(
    (market) => CORE_MARKET_VENUES.every((venue) => Boolean(market.exchanges[venue])),
  ).length;

  return {
    markets: allMarkets,
    totalMarkets: allMarkets.length,
    exchangeCoverage,
    coverage: {
      twoOrMoreExchanges,
      allThreeExchanges,
    },
  };
}

// Optional helper to retrieve a mapped market.
export function getMappedMarket(
  markets: MappedMarket[],
  symbol: string,
): MappedMarket | undefined {
  return markets.find((market) => market.symbol === symbol);
}
