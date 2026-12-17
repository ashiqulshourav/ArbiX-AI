export async function fetchSpotFixture(input: RequestInfo | URL): Promise<Response> {
  switch (new URL(String(input)).pathname) {
    case "/api/v3/exchangeInfo":
      return Response.json({ symbols: [{
        symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", isSpotTradingAllowed: true,
        filters: [
          { filterType: "PRICE_FILTER", tickSize: "0.01" },
          { filterType: "LOT_SIZE", minQty: "0.001", stepSize: "0.001" },
          { filterType: "MIN_NOTIONAL", minNotional: "5", applyToMarket: "true" },
        ],
      }] });
    case "/api/v3/depth":
      return Response.json({ lastUpdateId: 10, bids: [["98", "2"]], asks: [["99", "2"]] });
    case "/v5/market/instruments-info":
      return Response.json({ retCode: 0, result: { list: [{
        symbol: "BTCUSDT", status: "Trading", baseCoin: "BTC", quoteCoin: "USDT",
        priceFilter: { tickSize: "0.01" }, lotSizeFilter: { qtyStep: "0.001", minOrderQty: "0.001", minOrderAmt: "5" },
      }] } });
    case "/api/v5/public/instruments":
      return Response.json({ code: "0", data: [{
        instId: "BTC-USDT", state: "live", baseCcy: "BTC", quoteCcy: "USDT", tickSz: "0.01", lotSz: "0.001", minSz: "0.001",
      }] });
    default:
      throw new Error(`Unexpected fixture request ${input}`);
  }
}
