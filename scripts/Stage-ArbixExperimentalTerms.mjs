// One-off, offline rc.23 importer. Read only the three sanitized FuturesTermsOnly
// JSON lines on stdin. Never prompt for a key, open a paper ledger or start an engine.
import { existsSync, lstatSync, realpathSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { acquireLocalSession } from "../tmp/rc12-consolidated-acceptance/standalone/releases/0.1.0-rc.23/apps/market-engine/src/api/local-session-lock.js";

const state = fileURLToPath(new URL("../tmp/rc12-consolidated-acceptance/standalone/state", import.meta.url));
const directory = join(state, "experimental-paper-1.0");
const destination = join(directory, "futures-research.json");
const symbols = ["STRKUSDT", "HOMEUSDT", "ICNTUSDT"];
const day = 86400000;
function check(ok, message) {
  if (!ok) throw new Error(message);
}

export function reviewedTerms(rows, funding, now) {
  check(rows.length === symbols.length, "Expected three complete JSON lines.");
  const terms = symbols.map(symbol => {
    const row = rows.find(item => item?.symbol === symbol);
    const observedAt = row?.observedAt;
    check(row?.state === "fresh" && row.issue === null && Number.isSafeInteger(observedAt) &&
      observedAt <= now && now - observedAt < day, symbol + " absent, stale or unresolved.");
    const bracket = row.bracket;
    const tier = bracket?.tiers?.[0];
    check(bracket?.symbol === symbol && bracket.notionalCoefficient === null && tier?.bracket === 1 &&
      tier.floor === "0" && tier.cumulative === "0" && tier.cap === "5000" &&
      tier.maintenanceRatio === (symbol === "STRKUSDT" ? "0.01" : "0.015") &&
      tier.maxInitialLeverage === (symbol === "STRKUSDT" ? 75 : 50),
      symbol + " missing or changed tier. Independent review required.");
    check(row.commission?.maker === "0.0002" && row.commission.taker === "0.0005",
      symbol + " commission requires separate review.");
    const cadence = funding.filter(item => item.symbol === symbol);
    check(cadence.length === 1 && cadence[0].fundingIntervalHours === 4, symbol + " funding cadence requires review.");
    return { symbol, observedAt, source: "Binance read-only leverageBracket tier 1 and public fundingInfo",
      maintenance: tier.maintenanceRatio, maxNotional: tier.cap, maxLeverage: tier.maxInitialLeverage,
      fundingIntervalHours: cadence[0].fundingIntervalHours };
  });
  return { version: 1, terms, plans: [], guardedMaxFundingRate: "0.001" };
}

async function stage() {
  const staged = process.argv[2] === "--install-staged";
  check(process.argv.length === 3 && (staged || process.argv[2] === "--reviewed"), "Review the three receipts before using --reviewed.");
  check(!relative(directory, realpathSync(directory)) && lstatSync(directory).isDirectory(), "Expected physical 1.0 state directory.");
  check(!existsSync(destination), "Existing manifest preserved. Review before replacement.");
  const guard = join(state, ".arbix-local-session.sqlite");
  check(!relative(guard, realpathSync(guard)) && lstatSync(guard).nlink === 1, "Unsafe session guard.");
  const lock = acquireLocalSession(guard);
  try {
    for (const product of ["spot", "futures"]) {
      const marker = join(directory, "continuous-research-" + product + ".sqlite.writer.lock");
      check(!existsSync(marker) && !existsSync(marker + ".recovery"), "Writer or recovery marker present. Stop safely first.");
    }
    if (staged) {
      const text = readFileSync(new URL("../tmp/rc23-verification/terms-1798884086345/futures-research.json", import.meta.url));
      check(createHash("sha256").update(text).digest("hex") === "bd202987cb3ee8a5e54ae5d2d6384c2e4983b4f16c4049a7809d50059a7a17a9", "Staged review differs from verified manifest.");
      const now = Date.now();
      for (const term of JSON.parse(text).terms) {
        check(term.observedAt <= now && now - term.observedAt < day, "Review expired. Do not reuse the staged file.");
      }
      writeFileSync(destination, text, { flag: "wx" });
      check(readFileSync(destination).equals(text), "Manifest readback failed.");
      console.log("Verified", destination);
      return;
    }
    let input = "";
    for await (const chunk of process.stdin) {
      input += chunk;
      check(input.length < 65536, "Unexpected input size.");
    }
    let rows;
    try { rows = input.trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)); }
    catch { throw new Error("Paste only the sanitized JSON lines. No prompt text."); }
    const response = await fetch("https://fapi.binance.com/fapi/v1/fundingInfo",
      { redirect: "error", signal: AbortSignal.timeout(8000) });
    check(response.ok, "Public funding check unavailable.");
    const manifest = reviewedTerms(rows, await response.json(), Date.now());
    const text = JSON.stringify(manifest, null, 2);
    writeFileSync(destination, text, { flag: "wx" });
    check(readFileSync(destination, "utf8") === text, "Manifest readback failed.");
    for (const term of manifest.terms) console.log(term.symbol, "4h, review expires UTC", new Date(term.observedAt + day).toISOString());
    console.log("Verified", destination);
  } finally { lock.close(); }
}

if (process.argv[1] && !relative(process.argv[1], fileURLToPath(import.meta.url))) {
  stage().catch(error => {
    console.error(error instanceof SyntaxError ? "Invalid public funding data." : error.message);
    process.exitCode = 1;
  });
}
