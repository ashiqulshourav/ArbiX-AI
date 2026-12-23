import { captureSpotCatalogue } from "./spot-catalogue-evidence.js";

const symbols = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT"] as const;
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());

async function main() {
  const [directory, ...extra] = process.argv.slice(2);
  if (!directory || extra.length) throw new Error("Use spot-catalogue-evidence-cli.ts <output-directory>.");
  const { snapshotPath, receiptPath, expiresAt, results } = await captureSpotCatalogue(directory, controller.signal, symbols);
  console.info(JSON.stringify({ snapshotPath, receiptPath, expiresAt: new Date(expiresAt).toISOString(),
    results: results.map(({ id, tradingStatus, rules, fee, reasons, catalogueEligible }) => ({
      id, tradingStatus, minNotional: rules.marketMinNotional, fee, reasons, catalogueEligible,
    })) }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not refresh the public Spot catalogue.");
  process.exitCode = 1;
});
