import { basename, isAbsolute, join, relative } from "node:path";
import { readOnlyPreviewEnabled } from "../api/server-config.js";
import { expandedResearchCapital } from "../portfolio/paper-capital-limit.js";

export const standaloneResearchSessionDefaults = { maxMinutes: null, maxEntries: 5 } as const;
export const expandedResearchSessionDefaults = { maxMinutes: null, maxEntries: null, maxOpenPositions: 10, entryCooldownSeconds: 5, maxLeverage: 5, maxTier: "HIGH" } as const;
export const expandedResearchDirectory = "expanded-guarded-research";
export const cohortResearchDirectory = "cohort-guarded-research";
export const cohortPercentKeys = ["ARBIX_COHORT_SPOT_LOSS_PERCENT", "ARBIX_COHORT_FUTURES_LOSS_PERCENT", "ARBIX_COHORT_COMBINED_LOSS_PERCENT"] as const;
export const cohortReceiptName = "paper-cohort.json";

import { exitAssignment } from "./experimental-exits.js";
export function experimentalRatio(name: string) {
  if (exitAssignment(name)) name = name.slice(0,-6);
  for (const ratio of ["0.75", "1.0", "1.25"] as const) if (name === "experimental-paper-" + ratio) return ratio;
  return undefined;
}

export function continuousResearchPaths(directory: string) {
  return {
    spot: join(directory, "continuous-research-spot.sqlite"),
    futures: join(directory, "continuous-research-futures.sqlite"),
    terms: join(directory, "futures-research.json"),
  };
}

export function continuousResearchProfile(environment: NodeJS.ProcessEnv, production: boolean, packagedState?: string) {
  const directory = environment.ARBIX_CONTINUOUS_RESEARCH_DIR;
  const expanded = environment.ARBIX_EXPANDED_GUARDED_PAPER === "1";
  const ratio = directory && experimentalRatio(basename(directory));
  if (ratio && (!production || process.argv[2] !== "--" + basename(directory!) || environment.ARBIX_LIVE_TRADING !== "0" ||
      cohortPercentKeys.some(key => environment[key] !== "5"))) throw new Error("Invalid isolated experimental launch.");
  const cohort = directory !== undefined && (!!ratio || basename(directory) === cohortResearchDirectory);
  const percents = cohortPercentKeys.map((key) => environment[key]);
  if (cohort ? !expanded || percents.some((value) => value === undefined) || environment.ARBIX_PAPER_MAX_LOSS !== undefined
    : percents.some((value) => value !== undefined)) {
    throw new Error("Paper loss percentages require the separate expanded cohort and all three explicit percentages.");
  }
  if (environment.ARBIX_EXPANDED_GUARDED_PAPER !== undefined && (!expanded || !directory)) {
    throw new Error("Expanded paper capital requires its explicitly isolated guarded research profile.");
  }
  if (directory === undefined) return undefined;
  const state = environment.ARBIX_PRODUCTION_STATE;
  const isolated = production
    ? !!packagedState && !!state && isAbsolute(state) && relative(packagedState, state) === "" &&
      relative(join(packagedState, ratio ? basename(directory) : cohort ? cohortResearchDirectory : expanded ? expandedResearchDirectory : "continuous-guarded-research"), directory) === ""
    : state === undefined;
  if (!isAbsolute(directory) || !isolated || readOnlyPreviewEnabled(environment) ||
      expanded && ((!cohort && basename(directory) !== expandedResearchDirectory) || environment.MAX_SAFETY_CAPITAL_LIMIT !== undefined) ||
      ["ARBIX_GUARDED_SPOT_RESEARCH_DIR", "ARBIX_GUARDED_INTEGRATED_RESEARCH_DIR", "ARBIX_RESEARCH_SHADOW_DIR",
        "ARBIX_RESEARCH_SHADOW_PREVIEW_DIR", "ARBIX_SPOT_PAPER_DB", "ARBIX_FUTURES_PAPER_DB",
        "ARBIX_FUTURES_PAPER_MANIFEST", "ARBIX_BINANCE_CATALOGUE_PATH", "ARBIX_SPOT_PAPER_BUDGET", "ARBIX_FUTURES_PAPER_BUDGET"]
        .some((key) => environment[key] !== undefined) ||
      ["ARBIX_CONTINUOUS_PAPER", "ARBIX_BINANCE_ACCOUNT_READ_ONLY", "ARBIX_SPOT_PAPER", "ARBIX_SPOT_PAPER_AUTOMATION",
        "ARBIX_FUTURES_PAPER", "ARBIX_FUTURES_PAPER_AUTOMATION"].some((key) => environment[key] !== undefined && environment[key] !== "0")) {
    throw new Error("Continuous guarded research requires an exclusive Development or explicitly selected standalone research directory, with no approved or account profile.");
  }
  const paths = continuousResearchPaths(directory);
  const budget = expanded ? expandedResearchCapital.wallet : "20";
  return { directory, expanded, cohort, environment: { ...environment,
    ARBIX_SPOT_PAPER: "1", ARBIX_SPOT_PAPER_AUTOMATION: "1", ARBIX_SPOT_PAPER_BUDGET: budget,
    ARBIX_SPOT_FEES: environment.ARBIX_SPOT_FEES ?? "standard-estimate",
    ARBIX_SPOT_PAPER_DB: paths.spot,
    ARBIX_FUTURES_PAPER: "1", ARBIX_FUTURES_PAPER_AUTOMATION: "1", ARBIX_FUTURES_PAPER_BUDGET: budget,
    ARBIX_FUTURES_PAPER_DB: paths.futures,
    ARBIX_FUTURES_PAPER_MANIFEST: paths.terms,
  } };
}
