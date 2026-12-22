import { createBinanceCatalogue } from "./binance-catalogue.js";

const observedAt = Date.UTC(2026, 11, 22);
const fee = { source: "Demo fee assumption", buyTaker: "0.001", sellTaker: "0.001" };
const ready = { fee, liquidity: { observedAt, sampledNotional: "200", minimumNotional: "50" }, resourceAllowed: true };

function listing(baseAsset: string, quoteAsset: string, futures = false, symbol = baseAsset + quoteAsset) {
  return { symbol, baseAsset, quoteAsset, status: "TRADING", isSpotTradingAllowed: true, orderTypes: ["LIMIT", "MARKET"],
    ...(futures ? { contractType: symbol.includes("_") ? "CURRENT_QUARTER" : "PERPETUAL", marginAsset: quoteAsset,
      pricePrecision: 8, quantityPrecision: 8 } : {}),
    filters: [
      { filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "1000000", tickSize: "0.01" },
      { filterType: "LOT_SIZE", minQty: "0.001", maxQty: "10000", stepSize: "0.001" },
      { filterType: "MARKET_LOT_SIZE", minQty: futures ? "0.01" : "0", maxQty: "1000", stepSize: futures ? "0.01" : "0" },
      futures ? { filterType: "MIN_NOTIONAL", notional: "20" }
        : { filterType: "NOTIONAL", minNotional: "5", maxNotional: "50000", applyMinToMarket: true, applyMaxToMarket: false },
    ] };
}

const spot = [listing("SOL", "USDT"), listing("BNB", "USDC"), listing("ETH", "BTC"),
  { ...listing("LINK", "USDT"), status: "BREAK" }, { ...listing("XRP", "USDT"), filters: [] }];
const usdm = [listing("SOL", "USDT", true), listing("ETH", "USDC", true),
  listing("BTC", "USDT", true, "BTCUSDT_261225"),
  { ...listing("TON", "USDT", true), orderTypes: ["LIMIT"] }];

export const binanceCatalogueFixture = createBinanceCatalogue({ source: "fixture", snapshot: {
  spot: { observedAt, exchangeInfo: { symbols: spot } },
  usdm: { observedAt, exchangeInfo: { symbols: usdm } },
  evidence: {
    "binance:spot:SOLUSDT": ready, "binance:usdm:SOLUSDT": ready,
    "binance:spot:BNBUSDC": { ...ready, fee: null },
    "binance:spot:ETHBTC": { ...ready, liquidity: { ...ready.liquidity, sampledNotional: "0.25", minimumNotional: "0.1" } },
    "binance:spot:LINKUSDT": ready, "binance:spot:XRPUSDT": ready,
    "binance:usdm:ETHUSDC": { ...ready, liquidity: { ...ready.liquidity, sampledNotional: "10" } },
    "binance:usdm:BTCUSDT_261225": { ...ready, resourceAllowed: false }, "binance:usdm:TONUSDT": ready,
  },
} });
