import { describe, expect, it } from "vitest";
import { TradeCooldown } from "./trade-cooldown.js";

describe("TradeCooldown", () => {
  const createCooldown = () =>
    new TradeCooldown({
      maxConsecutiveFailures: 3,
      cooldownMs: 60_000,
    });

  it("allows trading before the failure limit", () => {
    const cooldown = createCooldown();

    cooldown.recordFailure(1_000);
    cooldown.recordFailure(2_000);

    expect(cooldown.canTrade(3_000)).toBe(true);
    expect(cooldown.getStatus(3_000).consecutiveFailures).toBe(2);
  });

  it("starts cooldown after reaching the failure limit", () => {
    const cooldown = createCooldown();

    cooldown.recordFailure(1_000);
    cooldown.recordFailure(2_000);
    const status = cooldown.recordFailure(3_000);

    expect(status.coolingDown).toBe(true);
    expect(status.consecutiveFailures).toBe(3);
    expect(status.cooldownUntil).toBe(63_000);
    expect(status.remainingMs).toBe(60_000);
    expect(cooldown.canTrade(3_001)).toBe(false);
  });

  it("does not extend cooldown for additional failures", () => {
    const cooldown = createCooldown();

    cooldown.recordFailure(1_000);
    cooldown.recordFailure(2_000);
    cooldown.recordFailure(3_000);

    const status = cooldown.recordFailure(10_000);

    expect(status.cooldownUntil).toBe(63_000);
    expect(status.remainingMs).toBe(53_000);
  });

  it("allows trading after cooldown expires", () => {
    const cooldown = createCooldown();

    cooldown.recordFailure(1_000);
    cooldown.recordFailure(2_000);
    cooldown.recordFailure(3_000);

    expect(cooldown.canTrade(62_999)).toBe(false);
    expect(cooldown.canTrade(63_000)).toBe(true);

    expect(cooldown.getStatus(63_000)).toMatchObject({
      coolingDown: false,
      consecutiveFailures: 0,
      cooldownUntil: null,
      remainingMs: 0,
    });
  });

  it("blocks trading exactly 1ms before cooldown expiry", () => {
    const cooldown = createCooldown();

    cooldown.recordFailure(1_000);
    cooldown.recordFailure(2_000);
    cooldown.recordFailure(3_000);

    const status = cooldown.getStatus(62_999);

    expect(status).toMatchObject({
      coolingDown: true,
      cooldownUntil: 63_000,
      remainingMs: 1,
    });

    expect(cooldown.canTrade(62_999)).toBe(false);
  });

  it("allows trading exactly at cooldown expiry", () => {
    const cooldown = createCooldown();

    cooldown.recordFailure(1_000);
    cooldown.recordFailure(2_000);
    cooldown.recordFailure(3_000);

    const status = cooldown.getStatus(63_000);

    expect(status).toMatchObject({
      coolingDown: false,
      consecutiveFailures: 0,
      cooldownUntil: null,
      remainingMs: 0,
    });

    expect(cooldown.canTrade(63_000)).toBe(true);
  });

  it("continues allowing trading 1ms after cooldown expiry", () => {
    const cooldown = createCooldown();

    cooldown.recordFailure(1_000);
    cooldown.recordFailure(2_000);
    cooldown.recordFailure(3_000);

    expect(cooldown.canTrade(63_001)).toBe(true);

    expect(cooldown.getStatus(63_001)).toMatchObject({
      coolingDown: false,
      consecutiveFailures: 0,
      cooldownUntil: null,
      remainingMs: 0,
    });
  });

  it("resets failures after a successful trade", () => {
    const cooldown = createCooldown();

    cooldown.recordFailure(1_000);
    cooldown.recordFailure(2_000);

    const status = cooldown.recordSuccess(3_000);

    expect(status.consecutiveFailures).toBe(0);
    expect(status.coolingDown).toBe(false);
    expect(cooldown.canTrade(4_000)).toBe(true);
  });

  it("validates configuration", () => {
    expect(
      () =>
        new TradeCooldown({
          maxConsecutiveFailures: 0,
          cooldownMs: 60_000,
        }),
    ).toThrow();

    expect(
      () =>
        new TradeCooldown({
          maxConsecutiveFailures: 3,
          cooldownMs: 0,
        }),
    ).toThrow();
  });

  it("rejects invalid timestamps", () => {
    const cooldown = createCooldown();

    expect(() => cooldown.canTrade(Number.NaN)).toThrow();
    expect(() => cooldown.recordFailure(-1)).toThrow();
  });
});
