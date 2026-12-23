import { join } from "node:path";
import type { BinanceCatalogueQuery } from "@arbix/shared-types";
import { createBinanceCatalogue } from "../market/binance-catalogue.js";
import { captureSpotCatalogue } from "./spot-catalogue-evidence.js";
import { guardedSpotScope } from "./guarded-spot-profile.js";

export function guardedSpotCatalogue(directory: string, request = fetch) {
  let snapshot = createBinanceCatalogue();
  let receipt: Awaited<ReturnType<typeof captureSpotCatalogue>>["evidence"] | undefined;
  const catalogue = Object.assign((query: BinanceCatalogueQuery, now?: number) => snapshot(query, now), {
    source: snapshot.source,
    find: (id: string) => snapshot.find(id),
    isEligible: (id: string, now?: number) => snapshot.isEligible(id, now),
  });
  Object.defineProperty(catalogue, "source", { get: () => snapshot.source });
  return { catalogue, evidence: () => receipt, async prepare(signal: AbortSignal) {
    const captured = await captureSpotCatalogue(join(directory, "catalogue"), signal, ["BTCUSDT"], request);
    signal.throwIfAborted();
    if (!captured.catalogue.isEligible(guardedSpotScope.instrumentId, Date.now())) {
      throw new Error("BTC/USDT failed fresh Binance rule, fee or liquidity eligibility.");
    }
    snapshot = captured.catalogue;
    receipt = captured.evidence;
  } };
}
