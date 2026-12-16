import { CapitalAllocationManager, validateMaximumSafetyCapitalLimit, type CapitalAllocationConfig } from "../portfolio/capital-allocation-manager.js";

export const CAPITAL_ALLOCATIONS_ENV = "ARBIX_CAPITAL_ALLOCATIONS";

export function loadCapitalAllocationConfigFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): CapitalAllocationConfig {
  const maximumSafetyCapitalLimit = environment.MAX_SAFETY_CAPITAL_LIMIT;
  const ceiling = maximumSafetyCapitalLimit === undefined ? {} : { maximumSafetyCapitalLimit };
  if (maximumSafetyCapitalLimit !== undefined) validateMaximumSafetyCapitalLimit(maximumSafetyCapitalLimit);
  const raw = environment[CAPITAL_ALLOCATIONS_ENV];
  if (raw === undefined) return ceiling;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || Object.keys(parsed).length !== 2 ||
        !("globalMaxCapitalAllocation" in parsed) || typeof parsed.globalMaxCapitalAllocation !== "string" ||
        !("exchangeAllocations" in parsed) || !parsed.exchangeAllocations ||
        typeof parsed.exchangeAllocations !== "object" || Array.isArray(parsed.exchangeAllocations) ||
        Object.values(parsed.exchangeAllocations).some((amount) => typeof amount !== "string")) {
      throw new Error("Supply the active global limit and exchange allocations as decimal strings.");
    }
    const configuration = {
      ...ceiling,
      globalMaxCapitalAllocation: parsed.globalMaxCapitalAllocation,
      exchangeAllocations: parsed.exchangeAllocations as CapitalAllocationConfig["exchangeAllocations"],
    };
    new CapitalAllocationManager(configuration);
    return configuration;
  } catch (error) {
    throw new Error(`Invalid ${CAPITAL_ALLOCATIONS_ENV}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
