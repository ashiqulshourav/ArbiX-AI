import { isAbsolute, join } from "node:path";
import { readOnlyPreviewEnabled } from "../api/server-config.js";

export const guardedSpotScope = Object.freeze({ instrumentId: "binance:spot:BTCUSDT", symbol: "BTC/USDT",
  strategy: "breakout", version: "1", interval: "1m", budget: "20", maxMinutes: 4, maxEntries: 3 } as const);

export function guardedSpotProfile(environment: NodeJS.ProcessEnv, production: boolean) {
  const directory = environment.ARBIX_GUARDED_SPOT_RESEARCH_DIR;
  if (directory === undefined) return undefined;
  if (!isAbsolute(directory) || production || readOnlyPreviewEnabled(environment) ||
      environment.ARBIX_PRODUCTION_STATE !== undefined ||
      ["ARBIX_SPOT_PAPER", "ARBIX_SPOT_PAPER_AUTOMATION", "ARBIX_FUTURES_PAPER", "ARBIX_FUTURES_PAPER_AUTOMATION",
        "ARBIX_MARKET_INTELLIGENCE_PUBLIC"].some((key) => environment[key] !== undefined && environment[key] !== "0") ||
      ["ARBIX_SPOT_PAPER_DB", "ARBIX_FUTURES_PAPER_DB", "ARBIX_RESEARCH_CONFIG", "ARBIX_RESEARCH_SHADOW_DIR",
        "ARBIX_BINANCE_CATALOGUE_PATH", "ARBIX_SPOT_FEES", "ARBIX_MARKET_SYMBOLS", "ARBIX_SPOT_PAPER_BUDGET"]
        .some((key) => environment[key] !== undefined)) {
    throw new Error("Guarded BTC research requires an absolute, dedicated Development directory and exclusive research configuration.");
  }
  return { directory, environment: { ...environment, ARBIX_SPOT_PAPER: "1", ARBIX_SPOT_PAPER_AUTOMATION: "1",
    ARBIX_SPOT_PAPER_DB: join(directory, "spot-research.sqlite"), ARBIX_MARKET_SYMBOLS: "BTC",
    ARBIX_SPOT_PAPER_BUDGET: guardedSpotScope.budget, ARBIX_SPOT_FEES: "standard-estimate" } };
}
