import { existsSync } from "node:fs";
import { freemem } from "node:os";
import { performance } from "node:perf_hooks";
import { assertTerminalProductEnvironment, readOnlyPreviewEnabled, resolveMarketSymbols } from "../api/server-config.js";
import { loadSpotFeeConfig } from "../config/spot-fee-config.js";
import { expandedResearchCapital, validateMaximumSafetyCapitalLimit, validatePaperResearchCapital } from "../portfolio/paper-capital-limit.js";
import { openSpotPaperDatabase, SpotPaperLedger } from "./spot-paper-ledger.js";
import { SpotPaperRuntime } from "./spot-paper-runtime.js";
import { createSpotStrategies } from "./strategies.js";
import { fetchBinanceMarkets } from "../market/market-discovery.js";

export function createSpotPaperSession(environment: NodeJS.ProcessEnv,
  hooks: { entryGuard?: ConstructorParameters<typeof SpotPaperRuntime>[1]["entryGuard"];
    operatorGuard?: ConstructorParameters<typeof SpotPaperRuntime>[1]["operatorGuard"];
    exitProtection?: (now: number) => boolean; onSample?: (now: number) => void;
    researchEntries?: ConstructorParameters<typeof SpotPaperRuntime>[1]["researchEntries"];
    experimentalRR?: import("../research/structure-entry.js").ExperimentalRR;
  validateGuardedEntry?: ConstructorParameters<typeof SpotPaperRuntime>[1]["validateGuardedEntry"];
    invalidateGuardedEntry?: ConstructorParameters<typeof SpotPaperRuntime>[1]["invalidateGuardedEntry"];
    researchManaged?: ConstructorParameters<typeof SpotPaperRuntime>[1]["researchManaged"];
    researchDecision?: ConstructorParameters<typeof SpotPaperRuntime>[1]["researchDecision"];
    guardedResearch?: ConstructorParameters<typeof SpotPaperRuntime>[1]["guardedResearch"];
    discover?: ConstructorParameters<typeof SpotPaperRuntime>[1]["discover"];
    selectSymbols?: ConstructorParameters<typeof SpotPaperRuntime>[1]["selectSymbols"];
    integratedResearch?: boolean;
    continuousResearch?: boolean;
    expandedResearch?: boolean;
    fees?: ConstructorParameters<typeof SpotPaperRuntime>[1]["fees"];
    admissionEvidence?: ConstructorParameters<typeof SpotPaperRuntime>[1]["admissionEvidence"];
    continuousRules?: NonNullable<ConstructorParameters<typeof SpotPaperRuntime>[1]["continuousRules"]>;
    trailingStop?: ConstructorParameters<typeof SpotPaperRuntime>[1]["trailingStop"];
    positionStructure?: ConstructorParameters<typeof SpotPaperRuntime>[1]["positionStructure"];
    decisionSession?: ConstructorParameters<typeof SpotPaperRuntime>[1]["decisionSession"];
    decisionSessionId?: ConstructorParameters<typeof SpotPaperRuntime>[1]["decisionSessionId"];
    researchEvidence?: ConstructorParameters<typeof SpotPaperRuntime>[1]["researchEvidence"];
    recordDecision?: ConstructorParameters<typeof SpotPaperRuntime>[1]["recordDecision"];
    sessionEntry?: (now: number) => string | null; sessionFault?: (reason: string) => void; onEntry?: () => void } = {}) {
  if (environment.ARBIX_SPOT_PAPER === undefined || environment.ARBIX_SPOT_PAPER === "0") return undefined;
  if (environment.ARBIX_SPOT_PAPER !== "1") throw new Error("ARBIX_SPOT_PAPER must be 0 or 1.");
  assertTerminalProductEnvironment(environment);
  const readOnly = readOnlyPreviewEnabled(environment);
  const path = environment.ARBIX_SPOT_PAPER_DB;
  if (!path || readOnly && !existsSync(path)) throw new Error("Specify an isolated Spot paper ledger. Preview requires an existing ledger.");
  const optIn = environment.ARBIX_SPOT_PAPER_AUTOMATION;
  if (optIn !== undefined && optIn !== "0" && optIn !== "1") throw new Error("ARBIX_SPOT_PAPER_AUTOMATION must be 0 or 1.");
  const fees = hooks.fees ?? loadSpotFeeConfig(environment, hooks.continuousResearch);
  const configured = resolveMarketSymbols(environment.ARBIX_MARKET_SYMBOLS) ?? ["BTC"];
  const symbols = hooks.selectSymbols ? configured.slice(0, 2) : configured;
  if (symbols.length > 2) throw new Error("The initial Spot paper session supports up to two enrolled instruments.");
  const expanded = !!(hooks.continuousResearch && hooks.expandedResearch);
  const validate = expanded ? validatePaperResearchCapital : validateMaximumSafetyCapitalLimit;
  const ceiling = validate(expanded ? expandedResearchCapital.ceiling : environment.MAX_SAFETY_CAPITAL_LIMIT ?? "50");
  const budget = validate(environment.ARBIX_SPOT_PAPER_BUDGET ?? ceiling.toFixed()).toFixed();
  if (ceiling.lt(budget)) throw new Error("Spot allocation exceeds the configured hard ceiling.");
  const database = openSpotPaperDatabase(path, hooks.integratedResearch || hooks.continuousResearch ? "integrated" : Boolean(hooks.guardedResearch));
  try {
    const ledger = new SpotPaperLedger(database, budget, readOnly, expanded, !!hooks.experimentalRR);
    if (hooks.integratedResearch && database.connection.prepare("SELECT 1 FROM spot_positions WHERE symbol <> ? LIMIT 1").get(`${symbols[0]}/USDT`)) {
      throw new Error("Restore the original guarded Spot instrument for this ledger.");
    }
    let loop = performance.eventLoopUtilization();
    let checkedAt = -Infinity;
    let capacity = false;
    const spotRuntime = new SpotPaperRuntime(ledger, {
      ...hooks, readOnly, automation: !readOnly && optIn === "1", symbols, fees, strategies: createSpotStrategies(),
      ...(hooks.guardedResearch && !hooks.discover && { discover: (signal?: AbortSignal) => fetchBinanceMarkets(signal, `${symbols[0]}USDT`) }),
      resourceAvailable: () => {
        const now = performance.now();
        if (now - checkedAt >= 1_000) {
          const sample = performance.eventLoopUtilization();
          capacity = freemem() >= 1.5 * 1024 ** 3 && performance.eventLoopUtilization(sample, loop).utilization <= 0.85;
          checkedAt = now;
          loop = sample;
        }
        return capacity;
      },
    });
    return { spotRuntime, engineDatabase: database };
  } catch (error) {
    database.close();
    throw error;
  }
}
