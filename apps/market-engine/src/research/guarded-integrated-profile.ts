import { isAbsolute, join } from "node:path";
import { readOnlyPreviewEnabled } from "../api/server-config.js";

export function guardedIntegratedProfile(environment: NodeJS.ProcessEnv, production: boolean) {
  const directory = environment.ARBIX_GUARDED_INTEGRATED_RESEARCH_DIR;
  if (directory === undefined) return undefined;
  const spot = environment.ARBIX_GUARDED_RESEARCH_SPOT;
  const futures = environment.ARBIX_GUARDED_RESEARCH_FUTURES;
  if (!isAbsolute(directory) || production || readOnlyPreviewEnabled(environment) || !spot || !futures ||
      !/^[A-Z0-9]{1,16}$/.test(spot) || !/^[A-Z0-9]{1,16}$/.test(futures) ||
      ["ARBIX_GUARDED_SPOT_RESEARCH_DIR", "ARBIX_RESEARCH_SHADOW_DIR", "ARBIX_RESEARCH_SHADOW_PREVIEW_DIR",
        "ARBIX_PRODUCTION_STATE", "ARBIX_SPOT_PAPER_DB", "ARBIX_FUTURES_PAPER_DB", "ARBIX_FUTURES_PAPER_MANIFEST",
        "ARBIX_SPOT_FEES", "ARBIX_MARKET_SYMBOLS", "ARBIX_SPOT_PAPER_BUDGET", "ARBIX_FUTURES_PAPER_BUDGET",
        "ARBIX_BINANCE_CATALOGUE_PATH"].some((key) => environment[key] !== undefined) ||
      ["ARBIX_SPOT_PAPER", "ARBIX_SPOT_PAPER_AUTOMATION", "ARBIX_FUTURES_PAPER", "ARBIX_FUTURES_PAPER_AUTOMATION",
        "ARBIX_BINANCE_ACCOUNT_READ_ONLY"].some((key) => environment[key] !== undefined && environment[key] !== "0")) {
    throw new Error("Integrated guarded research requires an exclusive Development directory, one base symbol per product and no private reader.");
  }
  return { directory, spot: `${spot}USDT`, futures: `${futures}USDT`, maxMinutes: 3, maxEntries: 1,
    environment: { ...environment, ARBIX_SPOT_PAPER: "1", ARBIX_SPOT_PAPER_AUTOMATION: "1",
      ARBIX_SPOT_PAPER_DB: join(directory, "integrated-spot.sqlite"), ARBIX_MARKET_SYMBOLS: spot, ARBIX_SPOT_PAPER_BUDGET: "20",
      ARBIX_SPOT_FEES: "standard-estimate", ARBIX_FUTURES_PAPER: "1", ARBIX_FUTURES_PAPER_AUTOMATION: "1",
      ARBIX_FUTURES_PAPER_DB: join(directory, "integrated-futures.sqlite"), ARBIX_FUTURES_PAPER_BUDGET: "20",
      ARBIX_FUTURES_PAPER_MANIFEST: join(directory, "futures-research.json"),
      ARBIX_BINANCE_CATALOGUE_PATH: join(directory, "catalogue.json") } };
}
