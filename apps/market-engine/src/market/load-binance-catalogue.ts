import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { createBinanceCatalogue } from "./binance-catalogue.js";
import { readResearchFile } from "../research/research-input.js";
import type { BinanceCatalogueQuery } from "@arbix/shared-types";
import { MARKET_METADATA_MAX_AGE_MS } from "./market-rule-metadata.js";
import type { FuturesFeeResolver } from "../config/futures-fees.js";

const maximumSnapshotBytes = 16 * 1024 * 1024;

export function loadBinanceCatalogue(path: string | undefined, futuresFee?: FuturesFeeResolver) {
  if (!path) return createBinanceCatalogue();
  try {
    const file = openSync(path, "r");
    let snapshot: unknown;
    try {
      const stat = fstatSync(file);
      if (!stat.isFile() || stat.size === 0 || stat.size > maximumSnapshotBytes) throw new Error("Invalid snapshot file size.");
      const buffer = Buffer.allocUnsafe(stat.size + 1);
      let bytes = 0;
      while (bytes < buffer.length) {
        const chunk = readSync(file, buffer, bytes, buffer.length - bytes, null);
        if (!chunk) break;
        bytes += chunk;
      }
      if (bytes !== stat.size) throw new Error("Snapshot size changed during read.");
      snapshot = JSON.parse(buffer.toString("utf8", 0, bytes)) as unknown;
    } finally {
      closeSync(file);
    }
    return createBinanceCatalogue({ source: "cached", snapshot }, futuresFee);
  } catch {
    return createBinanceCatalogue();
  }
}

export function createReloadableBinanceCatalogue(path: string, futuresFee?: FuturesFeeResolver) {
  let current = loadBinanceCatalogue(path, futuresFee);
  let pending: Promise<void> | undefined;
  const products = ["spot", "usdm"] as const;
  const emptyQuery = { page: 1, search: "", eligibility: "all", product: "all" } as const;
  const read = (query: BinanceCatalogueQuery, now?: number) => current(query, now);
  const catalogue = Object.assign(read, {
    source: current.source,
    find: (id: string, now?: number) => current.find(id, now),
    isEligible: (id: string, now?: number) => current.isEligible(id, now),
    refresh(signal: AbortSignal): Promise<void> {
      return pending ??= (async () => {
        const next = createBinanceCatalogue({ source: "cached", snapshot: await readResearchFile(path, maximumSnapshotBytes) }, futuresFee);
        signal.throwIfAborted();
        const now = Date.now();
        const prior = current(emptyQuery, now);
        const updated = next(emptyQuery, now);
        if (updated.source !== "cached" || updated.total === 0 || products.some((product) => {
          const old = prior.observedAt[product];
          const at = updated.observedAt[product];
          return at === null ? old !== null : at > now || now - at >= MARKET_METADATA_MAX_AGE_MS || old !== null && at < old;
        })) throw new Error("Catalogue refresh requires a current, non-regressive snapshot for every configured product.");
        current = next;
      })().finally(() => { pending = undefined; });
    },
  });
  return Object.defineProperty(catalogue, "source", { get: () => current.source });
}
