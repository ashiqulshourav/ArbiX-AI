import { createHash, createSecretKey } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import Database from "better-sqlite3";
import { EngineDatabase } from "../persistence/database.js";
import { BinanceExecutionAdapter } from "./binance-execution.js";
import { BinanceTestnetInventoryError, binanceSpotTestnetExecutionRest, spotTestnetReference } from "./binance-private-rest.js";
import { createSpotTestnetExecution, inspectSpotTestnetOrders, spotTestnetApprovalCode, spotTestnetSchema } from "./spot-testnet-execution.js";
import { spotTestnetMarket } from "./spot-testnet-market.js";

const [mode, home] = process.argv.slice(2);
const activeProfiles = ["ARBIX_SPOT_PAPER", "ARBIX_FUTURES_PAPER", "ARBIX_BINANCE_ACCOUNT_READ_ONLY",
  "ARBIX_CONTINUOUS_RESEARCH_DIR", "ARBIX_PRODUCTION_STATE", "ARBIX_BINANCE_READ_ONLY_API_KEY", "ARBIX_BINANCE_READ_ONLY_API_SECRET"];
const apiKey = process.env.ARBIX_SPOT_TESTNET_KEY;
const secret = process.env.ARBIX_SPOT_TESTNET_SECRET;
delete process.env.ARBIX_SPOT_TESTNET_KEY;
delete process.env.ARBIX_SPOT_TESTNET_SECRET;

function statePath(root: string, existing = false) {
  let path = realpathSync(root);
  for (const dir of ["ArbiX-Testnet", "spot", "native-protection"]) {
    path = join(path, dir);
    if (!existing && !lstatSync(path, { throwIfNoEntry: false })) mkdirSync(path);
    const details = lstatSync(path);
    if (!details.isDirectory() || details.isSymbolicLink() ||
        realpathSync(path).toLowerCase() !== path.toLowerCase()) throw new Error("Unsafe Testnet journal directory.");
  }
  const file = join(path, "acceptance.sqlite");
  const details = lstatSync(file, { throwIfNoEntry: false });
  if (details && (!details.isFile() || details.isSymbolicLink() || details.nlink !== 1)) throw new Error("Unsafe Testnet journal file.");
  return file;
}

async function main() {
  if (process.argv.length !== 4 || !["Plan", "Execute", "Reconcile", "Inspect"].includes(mode ?? "") ||
      !home || !isAbsolute(home) || resolve(home).toLowerCase() !== resolve(process.env.LOCALAPPDATA ?? ".").toLowerCase() ||
      process.env.ARBIX_LIVE_TRADING !== "0" || activeProfiles.some((name) => !!process.env[name] && process.env[name] !== "0") ||
      !apiKey || !secret || mode === "Execute" && !process.stdin.isTTY) {
    throw new Error("Use the isolated Testnet launcher in a clean interactive operator shell.");
  }
  let writesAuthorized = false;
  const key = createSecretKey(secret, "utf8");
  const api = binanceSpotTestnetExecutionRest({ resolve: async (reference, product) => {
    if (reference !== spotTestnetReference || product !== "spot") throw new Error("Testnet credential scope denied.");
    return { apiKey, signingKey: key };
  } }, fetch, () => mode === "Execute" && writesAuthorized);
  if (mode === "Inspect") {
    const db = new Database(statePath(home, true), { readonly: true, fileMustExist: true });
    let receipt: unknown;
    try {
      if (db.pragma("application_id", { simple: true }) !== spotTestnetSchema.applicationId) throw new Error("Wrong Testnet journal.");
      const receipts = db.prepare("SELECT receipt FROM binance_execution_intents LIMIT 2").pluck().all() as string[];
      if (receipts.length !== 1) throw new Error("Inspect requires one existing Testnet intent.");
      receipt = JSON.parse(receipts[0]!);
    } finally { db.close(); }
    console.log(JSON.stringify(await inspectSpotTestnetOrders(api, receipt, AbortSignal.timeout(8_000)), null, 2));
    return;
  }
  const db = new EngineDatabase({ path: statePath(home), schema: spotTestnetSchema });
  try {
    const keyFingerprint = createHash("sha256").update(`arbix:spot-testnet:key:${apiKey}`).digest("hex");
    const scenario = createSpotTestnetExecution(db, api, spotTestnetMarket(fetch), Date.now, keyFingerprint);
    const adapter = new BinanceExecutionAdapter(scenario.journal, scenario.transport, spotTestnetReference);
    if (mode === "Reconcile") {
      const state = await adapter.reconcileStartup();
      const receipt = scenario.previous();
      console.log(JSON.stringify({ environment: "Binance Spot Testnet", state, issue: adapter.startupIssue,
        receipt, orderSubmissionAuthorized: false }, null, 2));
      if (state === "RECOVERY_REQUIRED") process.exitCode = 2;
      else adapter.shutdown();
      return;
    }
    if (scenario.previous()) throw new Error("The one allowed Testnet attempt already has a receipt. Use Reconcile.");
    if (await adapter.reconcileStartup() !== "FLAT") throw new Error(`Testnet startup blocked. ${adapter.startupIssue ?? "Reconciliation is required."}`);
    const plan = await scenario.plan(AbortSignal.timeout(8_000));
    console.log(JSON.stringify({ environment: "Binance Spot Testnet only", plan,
      ...(mode === "Execute" && { approvalRequired: spotTestnetApprovalCode(plan) }),
      orderSubmissionAuthorized: false }, null, 2));
    if (mode === "Plan") { adapter.shutdown(); return; }
    const input = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const code = await input.question("To authorize this single virtual entry and its protective OCO, type the exact approval code: ",
        { signal: AbortSignal.timeout(90_000) });
      scenario.authorize(plan, code);
      writesAuthorized = true;
    } finally { input.close(); }
    adapter.enableTrading();
    const receipt = await adapter.submit(plan.intent);
    adapter.disableTrading();
    console.log(JSON.stringify({ environment: "Binance Spot Testnet", receipt, furtherEntriesAuthorized: false }, null, 2));
    if (receipt.status === "RECOVERY_REQUIRED") process.exitCode = 2;
    else adapter.shutdown();
  } finally {
    writesAuthorized = false;
    db.close();
  }
}

try { await main(); }
catch (error) {
  if (error instanceof BinanceTestnetInventoryError) console.error(JSON.stringify(error.diagnostic));
  else console.error(error instanceof Error ? error.message : "Testnet scenario failed.");
  process.exitCode = 1;
}
