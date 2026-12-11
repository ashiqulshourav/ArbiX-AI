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

  it("passes the externally configured safety ceiling to runtime construction", () => {
    const config = loadCapitalAllocationConfigFromEnvironment({
      MAX_SAFETY_CAPITAL_LIMIT: "125.50",
    });
    const manager = new CapitalAllocationManager({
      ...config,
      globalMaxCapitalAllocation: "100",
      exchangeAllocations: { binance: "50", bybit: "50" },
    });

    expect(config.maximumSafetyCapitalLimit).toBe("125.50");
    expect(manager.getStatus().activeGlobalCapitalLimit).toBe("100");
  });

  it("preserves invalid environment values for clear manager validation", () => {
    const config = loadCapitalAllocationConfigFromEnvironment({
      MAX_SAFETY_CAPITAL_LIMIT: "NaN",
    });

    expect(() => new CapitalAllocationManager(config)).toThrow(
      "Invalid maximumSafetyCapitalLimit.",
    );
  });
});
