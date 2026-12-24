import { isAbsolute, join } from "node:path";
import { readOnlyPreviewEnabled } from "../api/server-config.js";

export function continuousResearchProfile(environment: NodeJS.ProcessEnv, production: boolean) {
  const directory = environment.ARBIX_CONTINUOUS_RESEARCH_DIR;
  if (directory === undefined) return undefined;
  if (!isAbsolute(directory) || production || readOnlyPreviewEnabled(environment) ||
      ["ARBIX_GUARDED_SPOT_RESEARCH_DIR", "ARBIX_GUARDED_INTEGRATED_RESEARCH_DIR", "ARBIX_RESEARCH_SHADOW_DIR",
        "ARBIX_RESEARCH_SHADOW_PREVIEW_DIR", "ARBIX_PRODUCTION_STATE", "ARBIX_SPOT_PAPER_DB", "ARBIX_FUTURES_PAPER_DB",
        "ARBIX_FUTURES_PAPER_MANIFEST", "ARBIX_BINANCE_CATALOGUE_PATH", "ARBIX_SPOT_PAPER_BUDGET", "ARBIX_FUTURES_PAPER_BUDGET"]
        .some((key) => environment[key] !== undefined) ||
      ["ARBIX_CONTINUOUS_PAPER", "ARBIX_BINANCE_ACCOUNT_READ_ONLY", "ARBIX_SPOT_PAPER", "ARBIX_SPOT_PAPER_AUTOMATION",
        "ARBIX_FUTURES_PAPER", "ARBIX_FUTURES_PAPER_AUTOMATION"].some((key) => environment[key] !== undefined && environment[key] !== "0")) {
    throw new Error("Continuous guarded research requires an exclusive Development directory and no approved or account profile.");
  }
  return { directory, environment: { ...environment,
    ARBIX_SPOT_PAPER: "1", ARBIX_SPOT_PAPER_AUTOMATION: "1", ARBIX_SPOT_PAPER_BUDGET: "20",
    ARBIX_SPOT_FEES: environment.ARBIX_SPOT_FEES ?? "standard-estimate",
    ARBIX_SPOT_PAPER_DB: join(directory, "continuous-research-spot.sqlite"),
    ARBIX_FUTURES_PAPER: "1", ARBIX_FUTURES_PAPER_AUTOMATION: "1", ARBIX_FUTURES_PAPER_BUDGET: "20",
    ARBIX_FUTURES_PAPER_DB: join(directory, "continuous-research-futures.sqlite"),
    ARBIX_FUTURES_PAPER_MANIFEST: join(directory, "futures-research.json"),
  } };
}
