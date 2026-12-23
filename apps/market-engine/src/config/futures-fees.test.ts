import { Decimal } from "decimal.js";
import type { BinanceFuturesFee } from "@arbix/shared-types";
import { expect, it } from "vitest";
import { futuresFeeIdentity, futuresTakerFee, loadFuturesFees } from "./futures-fees.js";

const override = { symbol: "BTCUSDT", kind: "operator-estimate", maker: "0.0003", taker: "0.0006",
  source: "Reviewed operator paper assumption", version: "operator-v1" };
const config = (overrides: unknown[]) => JSON.stringify({ version: 1, standardEstimate: true, overrides });

it("selects current account rates, then sourced operator estimates, then the explicit standard schedule", () => {
  const now = Date.UTC(2026, 11, 23);
  const verified: BinanceFuturesFee = { ...override, kind: "account-verified", source: "Binance commission endpoint",
    version: "commission-v1", taker: "0.0004", expiresAt: now + 60_000 };
  const select = loadFuturesFees(config([override]), () => verified);
  expect(select("BTCUSDT", now)).toEqual(verified);
  expect(select("BTCUSDT", verified.expiresAt!)).toEqual(override);
  const standard = select("ETHUSDT", now)!;
  expect(standard).toMatchObject({ kind: "standard-estimate", maker: "0.0002", taker: "0.0005",
    version: "binance-usdt-perpetual-regular-v1",
    source: "https://www.binance.com/en/vip-institutional-services?tab=trader" });
  expect(select("BTCUSDC", now)).toBeNull();
  expect(loadFuturesFees(undefined)("BTCUSDT", now)).toBeNull();
  expect(futuresFeeIdentity(standard)).not.toBe(futuresFeeIdentity(verified));
  expect(futuresTakerFee(new Decimal("13.0000000001"), standard.taker).toFixed()).toBe("0.006500000001");
});

it("rejects ambiguous operator provenance, rates and repeated symbols without silently falling back", () => {
  for (const rows of [[override, override], [{ ...override, source: "" }], [{ ...override, kind: "account-verified" }],
    [{ ...override, taker: "0.05" }], [{ ...override, maker: 0.0002 }], [{ ...override, version: undefined }]]) {
    expect(() => loadFuturesFees(config(rows))).toThrow(/operator fee estimates/);
  }
  expect(() => loadFuturesFees("unspecified")).toThrow(/fee configuration/);
});
