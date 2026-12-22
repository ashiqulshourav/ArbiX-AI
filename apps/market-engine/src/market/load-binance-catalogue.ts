import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { createBinanceCatalogue } from "./binance-catalogue.js";

const maximumSnapshotBytes = 16 * 1024 * 1024;

export function loadBinanceCatalogue(path: string | undefined) {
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
    return createBinanceCatalogue({ source: "cached", snapshot });
  } catch {
    return createBinanceCatalogue();
  }
}
