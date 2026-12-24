import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { openSpotPaperDatabase, SpotPaperLedger } from "../spot/spot-paper-ledger.js";

async function main() {
  const [directory, number, mode, ...extra] = process.argv.slice(2);
  if (!directory || !number || !/^[1-9][0-9]{0,11}$/.test(number) || mode !== undefined && mode !== "--continuous" || extra.length) {
    throw new Error("Supply <guarded-research-directory> <position-id> [--continuous].");
  }
  const path = resolve(directory);
  const databasePath = join(path, mode ? "continuous-research-spot.sqlite" : "spot-research.sqlite");
  if (!existsSync(databasePath)) throw new Error("The guarded research ledger does not exist.");
  const database = openSpotPaperDatabase(databasePath, mode ? "integrated" : true);
  try {
    const report = new SpotPaperLedger(database, "20", true).guardedEvidence(Number(number));
    const proof = report.position.guardedResearch!;
    const receipt = await readFile(join(path, "catalogue", proof.receipt));
    if (createHash("sha256").update(receipt).digest("hex") !== proof.sha256) throw new Error("The Binance preflight receipt has changed.");
    console.info(JSON.stringify({ evidenceClass: "isolated-guarded-spot-paper", review: "required",
      ...report, catalogue: JSON.parse(receipt.toString("utf8")) }, null, 2));
  } finally {
    database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
