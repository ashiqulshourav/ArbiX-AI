import { describe, expect, it } from "vitest";
import { loadCapitalAllocationConfigFromEnvironment } from "./capital-allocation-config.js";
import { CapitalAllocationManager } from "../portfolio/capital-allocation-manager.js";

describe("capital allocation environment configuration", () => {
  it("uses the manager's USD 50 default when the environment variable is absent", () => {
    const config = loadCapitalAllocationConfigFromEnvironment({});
    const manager = new CapitalAllocationManager(config);

    expect(config).toEqual({});
    expect(manager.getStatus().activeGlobalCapitalLimit).toBe("50");
  });

  it.each([["50", "50"], ["12.50", "12.5"]])("uses a startup ceiling of %s as the active default", (setting, expected) => {
    const config = loadCapitalAllocationConfigFromEnvironment({ MAX_SAFETY_CAPITAL_LIMIT: setting });
    expect(new CapitalAllocationManager(config).getStatus().activeGlobalCapitalLimit).toBe(expected);
  });

  it.each(["50.0001", "100", "1e100000"])("rejects an environment ceiling of %s", (setting) => {
    expect(() => loadCapitalAllocationConfigFromEnvironment({ MAX_SAFETY_CAPITAL_LIMIT: setting }))
      .toThrow(/USD 50 hard maximum/);
  });

  it.each(["", "0", "-1", "NaN", "Infinity", "bad"])("rejects invalid environment value %j", (setting) => {
    expect(() => loadCapitalAllocationConfigFromEnvironment({ MAX_SAFETY_CAPITAL_LIMIT: setting }))
      .toThrow(/maximumSafetyCapitalLimit/);
  });
});
