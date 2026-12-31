import { isAbsolute, join, relative } from "node:path";
import { readOnlyPreviewEnabled } from "../api/server-config.js";

export const standaloneResearchSessionDefaults = { maxMinutes: null, maxEntries: 5 } as const;

export function continuousResearchPaths(directory: string) {
  return {
    spot: join(directory, "continuous-research-spot.sqlite"),
    futures: join(directory, "continuous-research-futures.sqlite"),
    terms: join(directory, "futures-research.json"),
  };
}

export function continuousResearchProfile(environment: NodeJS.ProcessEnv, production: boolean, packagedState?: string) {
  const directory = environment.ARBIX_CONTINUOUS_RESEARCH_DIR;
  if (directory === undefined) return undefined;
  const state = environment.ARBIX_PRODUCTION_STATE;
  const isolated = production
    ? !!packagedState && !!state && isAbsolute(state) && relative(packagedState, state) === "" &&
      relative(join(packagedState, "continuous-guarded-research"), directory) === ""
    : state === undefined;
  if (!isAbsolute(directory) || !isolated || readOnlyPreviewEnabled(environment) ||
      ["ARBIX_GUARDED_SPOT_RESEARCH_DIR", "ARBIX_GUARDED_INTEGRATED_RESEARCH_DIR", "ARBIX_RESEARCH_SHADOW_DIR",
        "ARBIX_RESEARCH_SHADOW_PREVIEW_DIR", "ARBIX_SPOT_PAPER_DB", "ARBIX_FUTURES_PAPER_DB",
        "ARBIX_FUTURES_PAPER_MANIFEST", "ARBIX_BINANCE_CATALOGUE_PATH", "ARBIX_SPOT_PAPER_BUDGET", "ARBIX_FUTURES_PAPER_BUDGET"]
        .some((key) => environment[key] !== undefined) ||
      ["ARBIX_CONTINUOUS_PAPER", "ARBIX_BINANCE_ACCOUNT_READ_ONLY", "ARBIX_SPOT_PAPER", "ARBIX_SPOT_PAPER_AUTOMATION",
        "ARBIX_FUTURES_PAPER", "ARBIX_FUTURES_PAPER_AUTOMATION"].some((key) => environment[key] !== undefined && environment[key] !== "0")) {
    throw new Error("Continuous guarded research requires an exclusive Development or explicitly selected standalone research directory, with no approved or account profile.");
  }
  const paths = continuousResearchPaths(directory);
  return { directory, environment: { ...environment,
    ARBIX_SPOT_PAPER: "1", ARBIX_SPOT_PAPER_AUTOMATION: "1", ARBIX_SPOT_PAPER_BUDGET: "20",
    ARBIX_SPOT_FEES: environment.ARBIX_SPOT_FEES ?? "standard-estimate",
    ARBIX_SPOT_PAPER_DB: paths.spot,
    ARBIX_FUTURES_PAPER: "1", ARBIX_FUTURES_PAPER_AUTOMATION: "1", ARBIX_FUTURES_PAPER_BUDGET: "20",
    ARBIX_FUTURES_PAPER_DB: paths.futures,
    ARBIX_FUTURES_PAPER_MANIFEST: paths.terms,
  } };
}
