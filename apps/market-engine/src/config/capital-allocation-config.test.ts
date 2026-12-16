import { describe, expect, it } from "vitest";
import { CAPITAL_ALLOCATIONS_ENV, loadCapitalAllocationConfigFromEnvironment } from "./capital-allocation-config.js";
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

  it("loads explicit startup allocations under a separate protected ceiling", () => {
    const configuration = loadCapitalAllocationConfigFromEnvironment({
      MAX_SAFETY_CAPITAL_LIMIT: "45",
      [CAPITAL_ALLOCATIONS_ENV]: '{"globalMaxCapitalAllocation":"40","exchangeAllocations":{"binance":"20","bybit":"20.0"}}',
    });
    expect(new CapitalAllocationManager(configuration).getConfiguration()).toEqual({
      maximumSafetyCapitalLimit: "45",
      globalMaxCapitalAllocation: "40",
      exchangeAllocations: { binance: "20", bybit: "20" },
    });
  });

  it.each([
    "{",
    '{"globalMaxCapitalAllocation":40,"exchangeAllocations":{}}',
    '{"globalMaxCapitalAllocation":"40","exchangeAllocations":{"binance":20}}',
    '{"globalMaxCapitalAllocation":"40","exchangeAllocations":{"unknown":"10"}}',
    '{"globalMaxCapitalAllocation":"40","exchangeAllocations":{"binance":"30","bybit":"20"}}',
    '{"globalMaxCapitalAllocation":"40","exchangeAllocations":{},"maximumSafetyCapitalLimit":"100"}',
  ])("rejects unsafe startup allocation input %j", (raw) => {
    expect(() => loadCapitalAllocationConfigFromEnvironment({ [CAPITAL_ALLOCATIONS_ENV]: raw }))
      .toThrow(new RegExp(CAPITAL_ALLOCATIONS_ENV));
  });
});
