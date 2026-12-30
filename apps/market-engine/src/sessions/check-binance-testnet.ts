import { createSecretKey } from "node:crypto";
import { BinanceTestnetInventoryError, binanceSpotTestnetPreflightRest, binanceTestnetInventoryRest,
  readBinanceAccountInventory } from "./binance-private-rest.js";
import { readSpotTestnetProtectionPreflight } from "./spot-testnet-protection-preflight.js";

function printFailure(error: BinanceTestnetInventoryError) {
  // Stdout is machine-readable so Windows PowerShell can preserve the diagnostic on a nonzero exit.
  console.log(JSON.stringify(error.diagnostic));
  process.exitCode = 1;
}

const product = process.argv[2];
const preflight = product === "spot" && process.argv.length === 4 && process.argv[3] === "--spot-protection-preflight";
if ((!preflight && process.argv.length !== 3) || (product !== "spot" && product !== "usdm") ||
    process.env.ARBIX_LIVE_TRADING !== "0" || process.env.ARBIX_PRODUCTION_STATE ||
    ["ARBIX_SPOT_PAPER", "ARBIX_FUTURES_PAPER", "ARBIX_CONTINUOUS_RESEARCH_DIR", "ARBIX_BINANCE_ACCOUNT_READ_ONLY"]
      .some((key) => process.env[key] !== undefined && process.env[key] !== "0")) {
  printFailure(new BinanceTestnetInventoryError(null, "configuration", "scope"));
} else {
  const apiKey = process.env.ARBIX_TESTNET_INVENTORY_API_KEY;
  const secret = process.env.ARBIX_TESTNET_INVENTORY_SECRET;
  delete process.env.ARBIX_TESTNET_INVENTORY_API_KEY;
  delete process.env.ARBIX_TESTNET_INVENTORY_SECRET;
  if (!apiKey || !secret) {
    printFailure(new BinanceTestnetInventoryError(null, "credentials", "credentials"));
  } else {
    const reference = `vault:binance-testnet/${product}`;
    const transport = preflight ? binanceSpotTestnetPreflightRest : binanceTestnetInventoryRest;
    const request = transport({ resolve: async (requested, selected) => {
      if (requested !== reference || selected !== product) throw new Error("Test credential belongs to a different product.");
      return { apiKey, signingKey: createSecretKey(secret, "utf8") };
    } }, fetch);
    try {
      const deadline = AbortSignal.timeout(6_000);
      if (preflight) console.log(JSON.stringify(await readSpotTestnetProtectionPreflight(request, deadline)));
      else {
        const view = await readBinanceAccountInventory(request, product, reference, deadline);
        console.log(JSON.stringify({ scope: "Binance Testnet read-only inventory", product, observedAt: view.observedAt,
          assetRows: view.balances.length, openOrders: view.openOrders.length, positions: view.positions.length,
          acceptance: "inventory only", orderSubmissionAuthorized: false }));
      }
    } catch (error) {
      printFailure(error instanceof BinanceTestnetInventoryError ? error : new BinanceTestnetInventoryError(null, "inventory", "unexpected"));
    }
  }
}
