import { validateMaximumSafetyCapitalLimit, type CapitalAllocationConfig } from "../portfolio/capital-allocation-manager.js";

export function loadCapitalAllocationConfigFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): CapitalAllocationConfig {
  const maximumSafetyCapitalLimit = environment.MAX_SAFETY_CAPITAL_LIMIT;
  if (maximumSafetyCapitalLimit === undefined) return {};
  validateMaximumSafetyCapitalLimit(maximumSafetyCapitalLimit);
  return { maximumSafetyCapitalLimit };
}
