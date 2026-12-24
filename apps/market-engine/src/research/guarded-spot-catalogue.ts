import { join } from "node:path";
import type { BinanceCatalogueQuery } from "@arbix/shared-types";
import { createBinanceCatalogue } from "../market/binance-catalogue.js";
import { fetchBinanceMarkets } from "../market/market-discovery.js";
import { captureSpotCatalogue } from "./spot-catalogue-evidence.js";

export function guardedSpotCatalogue(directory: string, request = fetch, symbol = "BTCUSDT") {
  const id = `binance:spot:${symbol}`;
  let snapshot = createBinanceCatalogue();
  let receipt: Awaited<ReturnType<typeof captureSpotCatalogue>>["evidence"] | undefined;
  let last: Pick<Awaited<ReturnType<typeof captureSpotCatalogue>>, "markets" | "expiresAt"> | undefined;
  const catalogue = Object.assign((query: BinanceCatalogueQuery, now?: number) => snapshot(query, now), {
    source: snapshot.source,
    find: (id: string) => snapshot.find(id),
    isEligible: (id: string, now?: number) => snapshot.isEligible(id, now),
  });
  Object.defineProperty(catalogue, "source", { get: () => snapshot.source });
  return { catalogue, evidence: () => receipt, discover(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const prepared = last;
    last = undefined;
    return prepared && prepared.expiresAt > Date.now() ? Promise.resolve(prepared.markets) : fetchBinanceMarkets(signal, symbol);
  }, async prepare(signal: AbortSignal) {
    const captured = await captureSpotCatalogue(join(directory, "catalogue"), signal, [symbol], request);
    signal.throwIfAborted();
    if (!captured.catalogue.isEligible(id, Date.now())) {
      throw new Error(`${symbol} failed fresh Binance Spot rule, fee or liquidity eligibility.`);
    }
    snapshot = captured.catalogue;
    receipt = captured.evidence;
    last = { markets: captured.markets, expiresAt: captured.expiresAt };
  } };
}
