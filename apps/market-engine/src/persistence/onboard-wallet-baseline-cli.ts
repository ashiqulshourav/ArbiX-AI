import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadCapitalAllocationConfigFromEnvironment } from "../config/capital-allocation-config.js";
import {
  loadPaperWalletBaselineFromEnvironment,
  PAPER_WALLET_BASELINE_ENV,
} from "../config/paper-wallet-baseline-config.js";
import { onboardLegacyWalletBaseline } from "./legacy-wallet-baseline-onboarding.js";

try {
  const { values } = parseArgs({
    options: {
      db: { type: "string" },
      baseline: { type: "string" },
      "dry-run": { type: "boolean" },
      apply: { type: "boolean" },
      approve: { type: "string" },
      backup: { type: "string" },
    },
  });
  const dryRun = values["dry-run"] === true;
  const apply = values.apply === true;
  if (!values.db || !values.baseline || dryRun === apply ||
      (apply && (!values.approve || !values.backup)) ||
      (dryRun && (values.approve !== undefined || values.backup !== undefined))) {
    throw new Error("Use --dry-run --db PATH --baseline JSON_FILE, or --apply --db PATH --baseline JSON_FILE --approve TOKEN --backup NEW_PATH.");
  }

  const initialBalances = loadPaperWalletBaselineFromEnvironment({
    [PAPER_WALLET_BASELINE_ENV]: readFileSync(values.baseline, "utf8"),
  });
  if (initialBalances === undefined) throw new Error("An explicit original wallet baseline is required.");
  const approval = values.approve && values.backup ? { token: values.approve, backupPath: values.backup } : undefined;
  const result = onboardLegacyWalletBaseline({
    databasePath: values.db,
    initialBalances,
    capital: loadCapitalAllocationConfigFromEnvironment(),
    approval,
  });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
