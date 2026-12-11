import { discoverMarkets } from "./market-discovery.js";
import { mapMarkets } from "./market-mapper.js";

async function testMarketMapping(): Promise<void> {
  console.log("\n========================================");
  console.log("      ARBIX AI MARKET MAPPING");
  console.log("========================================");

  const discovery = await discoverMarkets();

  const mapping = mapMarkets(discovery.markets);

  console.log("\n========== MAPPING SUMMARY ==========");
  console.log("Unique USDT markets:", mapping.totalMarkets);

  console.log("\n========== EXCHANGE COVERAGE ==========");
  console.log("Binance:", mapping.exchangeCoverage.binance);
  console.log("Bybit:", mapping.exchangeCoverage.bybit);
  console.log("OKX:", mapping.exchangeCoverage.okx);

  console.log("\n========== CROSS-EXCHANGE COVERAGE ==========");
  console.log("Markets on 2+ exchanges:", mapping.coverage.twoOrMoreExchanges);
  console.log(
    "Markets on all 3 exchanges:",
    mapping.coverage.allThreeExchanges,
  );

  console.log("\n========== MAPPED MARKET SAMPLES ==========");

  for (const market of mapping.markets
    .filter((item) => Object.keys(item.exchanges).length >= 2)
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
    .slice(0, 15)) {
    console.log(`\n${market.symbol}`);

    for (const [exchange, details] of Object.entries(market.exchanges)) {
      console.log(`  ${exchange}: ${details?.exchangeSymbol}`);
    }
  }

  const eth = mapping.markets.find((market) => market.symbol === "ETH/USDT");

  if (eth) {
    console.log("\n========== ETH/USDT VALIDATION ==========");
    console.log("Symbol:", eth.symbol);
    console.log("Available exchanges:", Object.keys(eth.exchanges).join(", "));
  }

  console.log("\nMarket mapping test completed.");
  console.log("Research only | No orders placed");
}

testMarketMapping().catch((error: unknown) => {
  console.error("[MARKET MAPPING FAILED]", error);
  process.exitCode = 1;
});
