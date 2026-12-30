import { Decimal } from "decimal.js";
import { BinanceTestnetInventoryError, quantity, readBinanceAccountInventory, spotTestnetProtectionSymbol,
  type binanceSpotTestnetPreflightRest } from "./binance-private-rest.js";

const reference = "vault:binance-testnet/spot";
const commissionPath = "/api/v3/account/commission";
const Exact = Decimal.clone({ precision: 50 });

export function commissionEstimate(body: unknown, status: number, symbol = spotTestnetProtectionSymbol) {
  const check = <T>(field: string, input: unknown, decode: (value: unknown) => T) => {
    try { return decode(input); }
    catch {
      throw new BinanceTestnetInventoryError(commissionPath, "inventory", "parsing", status, null,
        { field, issue: input == null ? "missing" : "invalid" });
    }
  };
  function object(input: unknown) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid commission object.");
    return input as Record<string, unknown>;
  }
  const root = check("commission", body, object);
  check("commission.symbol", root.symbol, (value) => {
    if (value !== symbol) throw new Error("Commission symbol mismatch.");
  });
  const roles = ["maker", "taker", "buyer", "seller"] as const;
  const components = ["standardCommission", "specialCommission", "taxCommission"].map((name) => {
    const rates = check(`commission.${name}`, root[name], object);
    return Object.fromEntries(roles.map((role) => [role, check(`commission.${name}.${role}`, rates[role], (value) => {
      const rate = quantity(value, true);
      if (rate.abs().gt(1)) throw new Error("Invalid commission rate.");
      return Exact.max(0, rate);
    })] as const));
  });
  const combined = (liquidity: "maker" | "taker", side: "buyer" | "seller") => {
    const rate = components.reduce((total, rates) => total.plus(rates[liquidity]!).plus(rates[side]!), new Exact(0));
    if (rate.gte(1)) throw new BinanceTestnetInventoryError(commissionPath, "inventory", "parsing", status, null,
      { field: "commission", issue: "invalid" });
    return rate.toFixed();
  };
  // Ignore any discount or rebate in the planning ceiling. Actual fill fees still require reconciliation.
  return { source: commissionPath, discountAssumed: false, makerSell: combined("maker", "seller"),
    takerBuy: combined("taker", "buyer"), takerSell: combined("taker", "seller") };
}

/** Reports only the two virtual balances and account evidence needed for the proposed test. */
export async function readSpotTestnetProtectionPreflight(request: ReturnType<typeof binanceSpotTestnetPreflightRest>,
  signal: AbortSignal, now = Date.now) {
  const inventory = await readBinanceAccountInventory(request, "spot", reference, signal, now);
  const symbol = spotTestnetProtectionSymbol;
  const baseAsset = symbol.slice(0, -4);
  const scopedBalance = (asset: string) => {
    const row = inventory.balances.find((balance) => balance.asset === asset);
    return row ? { asset, free: row.available, locked: new Exact(row.total).minus(row.available).toFixed() } : null;
  };
  const base = scopedBalance(baseAsset);
  const quote = scopedBalance("USDT");
  let commission = null;
  let commissionFailure = null;
  try {
    const result = await request("spot", "GET", commissionPath, { symbol }, reference, signal);
    commission = commissionEstimate(result.body, result.status);
  } catch (error) {
    commissionFailure = error instanceof BinanceTestnetInventoryError ? error.diagnostic :
      new BinanceTestnetInventoryError(commissionPath, "inventory", "unexpected").diagnostic;
  }
  const nonQuoteInventoryRows = inventory.balances.filter(({ asset, total }) => asset !== "USDT" && new Exact(total).gt(0)).length;
  return { scope: "Binance Spot Testnet read-only protection preflight", observedAt: inventory.observedAt,
    symbol, base, quote, canTrade: inventory.canTrade, openOrders: inventory.openOrders.length,
    nonQuoteInventoryRows, commission, commissionFailure, acceptance: "evidence only", orderSubmissionAuthorized: false };
}
