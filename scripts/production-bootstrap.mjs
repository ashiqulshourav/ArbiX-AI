import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const release = realpathSync(dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(readFileSync(join(release, "production-release.json"), "utf8"));
const result = (name) => lstatSync(name, { throwIfNoEntry: false });
if (manifest.format !== 1 || !/^[0-9]+\.[0-9]+\.[0-9]+(?:[-.][a-z0-9]+)*$/i.test(manifest.version) || manifest.live !== false ||
    manifest.platform !== process.platform || manifest.arch !== process.arch || manifest.nodeAbi !== process.versions.modules ||
    !Array.isArray(manifest.files) || !manifest.files.length || manifest.files.length > 6000) {
  throw new Error("Release manifest or installed Node runtime is incompatible.");
}
const expected = new Set();
for (const entry of manifest.files) {
  if (!/^[A-Za-z0-9_.@+ /-]+$/.test(entry.path) || entry.path.split("/").some((part) => !part || part === "." || part === "..") ||
      !/^[a-f0-9]{64}$/.test(entry.sha256) || expected.has(entry.path)) throw new Error("Invalid release manifest path.");
  const file = join(release, entry.path);
  if (relative(release, realpathSync(file)).split(sep).join("/") !== entry.path || !lstatSync(file).isFile() ||
      createHash("sha256").update(readFileSync(file)).digest("hex") !== entry.sha256) throw new Error(`Release verification failed for ${entry.path}.`);
  expected.add(entry.path);
}
function checkFiles(directory) {
  for (const item of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, item.name);
    if (item.isDirectory() && !item.isSymbolicLink()) checkFiles(file);
    else {
      const path = relative(release, file).split(sep).join("/");
      if (path !== "production-release.json" && !expected.has(path)) throw new Error(`Unexpected release file ${path}.`);
    }
  }
}
checkFiles(release);

const experiment = /^--(backup-|recover-)?experimental-paper-(0\.75|1\.0|1\.25)(-[sait]{5})?$/.exec(process.argv[2]);
const mode = experiment ? "--" + (experiment[1] ?? "") + "cohort-guarded-research" : process.argv[2];
if (process.argv.length !== 3) throw new Error("Pass one Production launcher action.");
const require = createRequire(import.meta.url);
const Database = require("better-sqlite3");
const state = resolve(release, "..", "..", "state");
function ensureDirectory(folder) {
  mkdirSync(folder, { recursive: true });
  if (!lstatSync(folder).isDirectory() || realpathSync(folder).toLowerCase() !== folder.toLowerCase()) {
    throw new Error("Production state must use physical directories.");
  }
}
function assertLiveLocked() {
  if (process.env.ARBIX_LIVE_TRADING !== undefined && process.env.ARBIX_LIVE_TRADING !== "0") throw new Error("Live trading is locked.");
}
function clearLaunchEnvironment() {
  for (const key of Object.keys(process.env)) {
    if (/^ARBIX_/i.test(key) || key === "API_HOST" || key === "API_PORT" || key === "MAX_SAFETY_CAPITAL_LIMIT") delete process.env[key];
  }
}
if (mode === "--verify") {
  const db = new Database(":memory:");
  try {
    if (db.pragma("quick_check", { simple: true }) !== "ok") throw new Error("Packaged SQLite verification failed.");
  } finally { db.close(); }
  console.info(`Verified ArbiX release ${manifest.version} with native SQLite.`);
} else if (mode === "--pattern-shadow-research") {
  assertLiveLocked();
  ensureDirectory(state);
  ensureDirectory(join(state, "pattern-shadow-research"));
  clearLaunchEnvironment();
  Object.assign(process.env, { ARBIX_PRODUCTION_STATE: state, ARBIX_LIVE_TRADING: "0",
    ARBIX_SPOT_FEES: "standard-estimate", ARBIX_FUTURES_FEES: "standard-estimate" });
  await import("./apps/market-engine/src/api/server.js");
} else {
  const fastEntry = mode === "--cohort-guarded-fast-research";
  const cohort = fastEntry || ["--cohort-guarded-research", "--backup-cohort-guarded-research", "--recover-cohort-guarded-research"].includes(mode);
  const expanded = cohort || ["--expanded-guarded-research", "--backup-expanded-guarded-research", "--recover-expanded-guarded-research"].includes(mode);
  const research = expanded || ["--continuous-guarded-research", "--backup-continuous-guarded-research", "--recover-continuous-guarded-research"].includes(mode);
  const backupMode = ["--backup", "--backup-continuous-guarded-research", "--backup-expanded-guarded-research", "--backup-cohort-guarded-research"].includes(mode);
  const recoverMode = ["--recover-paper", "--recover-expanded-guarded-research", "--recover-continuous-guarded-research", "--recover-cohort-guarded-research"].includes(mode);
  if (!research && !recoverMode && !["--run", "--preview", "--backup"].includes(mode)) throw new Error("Invalid Production launcher action.");
  assertLiveLocked();
  const refuseLinks = (path) => {
    const stat = result(path);
    if (stat && (!stat.isFile() || stat.nlink !== 1 || realpathSync(path).toLowerCase() !== path.toLowerCase())) {
      throw new Error(`Invalid Production path ${basename(path)}.`);
    }
  };
  for (const folder of [state, ...["config", "database", "logs", "backups"].map((name) => join(state, name))]) ensureDirectory(folder);
  const { cohortResearchDirectory, cohortPercentKeys, cohortReceiptName, continuousResearchPaths } =
    await import("./apps/market-engine/src/research/continuous-research-profile.js");
  const researchProfile = experiment ? "experimental-paper-" + experiment[2] + (experiment[3] ?? "") : cohort ? cohortResearchDirectory : expanded ? "expanded-guarded-research" : "continuous-guarded-research";
  const configPath = join(state, "config", research ? `${researchProfile}.json` : "paper.json");
  refuseLinks(configPath);
  const configStat = result(configPath);
  if (research && !experiment && !configStat) throw new Error(`Guarded research requires state/config/${researchProfile}.json.`);
  if (configStat && (!configStat.isFile() || configStat.size > 32768)) throw new Error("Invalid Production paper configuration.");
  const config = configStat ? JSON.parse(readFileSync(configPath, "utf8")) : experiment ? {
    ARBIX_SPOT_FEES: "standard-estimate", ARBIX_FUTURES_FEES: "standard-estimate",
    ...Object.fromEntries(cohortPercentKeys.map(key => [key, "5"]))
  } : {};
  if (experiment && cohortPercentKeys.some(key => config?.[key] !== "5")) throw new Error("Experimental cohort requires three 5% limits.");
  const names = new Set(research ? ["ARBIX_SPOT_FEES", "ARBIX_FUTURES_FEES", "ARBIX_MARKET_SYMBOLS", ...(cohort ? cohortPercentKeys : [])] :
    ["ARBIX_SPOT_PAPER", "ARBIX_FUTURES_PAPER", "ARBIX_SPOT_PAPER_AUTOMATION", "ARBIX_FUTURES_PAPER_AUTOMATION",
      "ARBIX_SPOT_PAPER_BUDGET", "ARBIX_FUTURES_PAPER_BUDGET", "ARBIX_SPOT_FEES", "ARBIX_FUTURES_FEES", "ARBIX_MARKET_SYMBOLS", "ARBIX_PAPER_MAX_LOSS",
      "ARBIX_PAPER_CORRELATED_LIMIT", "MAX_SAFETY_CAPITAL_LIMIT", "ARBIX_MARKET_INTELLIGENCE_PUBLIC"]);
  if (!config || typeof config !== "object" || Array.isArray(config) ||
      Object.entries(config).some(([key, value]) => !names.has(key) || typeof value !== "string" ||
        value.length > (research && key === "ARBIX_SPOT_FEES" ? 24576 : 8192))) {
    throw new Error("Production paper configuration contains an unsupported setting.");
  }
  const researchDirectory = join(state, researchProfile);
  let paths = { spot: join(state, "database", "spot.sqlite"), futures: join(state, "database", "futures.sqlite") };
  if (research) {
    ensureDirectory(researchDirectory);
    if (result(join(researchDirectory, "catalogue"))) ensureDirectory(join(researchDirectory, "catalogue"));
    paths = continuousResearchPaths(researchDirectory);
    refuseLinks(paths.terms);
  }
  const { spot, futures } = paths;
  const cohortReceipt = join(researchDirectory, cohortReceiptName);
  if (cohort) refuseLinks(cohortReceipt);
  for (const file of [spot, futures]) {
    for (const suffix of ["", "-wal", "-shm", ".writer.lock", ".writer.lock.recovery"]) refuseLinks(file + suffix);
  }
  if (recoverMode) {
    if (process.platform !== "win32") throw new Error("This recovery launcher requires Windows deny-write file handles.");
    const lockPath = join(state, ".arbix-local-session.sqlite");
    for (const suffix of ["", "-journal", "-wal", "-shm"]) refuseLinks(lockPath + suffix);
    const { acquireLocalSession } = await import("./apps/market-engine/src/api/local-session-lock.js");
    const lock = acquireLocalSession(lockPath);
    try {
      const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      const child = spawnSync(powershell, ["-NoProfile", "-NonInteractive", "-File", join(release, "production-writer-recovery.ps1"),
        process.execPath, join(release, "apps/market-engine/src/persistence/recover-writer-lock-cli.js"), spot, futures],
      { stdio: "inherit", windowsHide: true });
      if (child.status !== 0) throw new Error("Writer-lock recovery refused or did not finish. Inspect the diagnostic before launching.");
    } finally { lock.close(); }
  } else if (backupMode) {
    const { acquireLocalSession } = await import("./apps/market-engine/src/api/local-session-lock.js");
    const lock = acquireLocalSession(join(state, ".arbix-local-session.sqlite"));
    try {
      if ([spot, futures].some((file) => result(`${file}.writer.lock`))) throw new Error("Resolve existing SQLite writer markers using the matching profile with -RecoverWriterLocks before backup.");
      if (cohort) {
        const { preparePaperCohort } = await import("./apps/market-engine/src/portfolio/paper-cohort-risk.js");
        if (!preparePaperCohort(researchDirectory, config, Date.now()).existing) throw new Error("Start the stopped cohort dashboard before backing up its ledgers.");
      }
      const staging = mkdtempSync(join(state, "backups", "working-"));
      const files = [];
      for (const file of [spot, futures].filter((name) => result(name))) {
        const db = new Database(file, { readonly: true, fileMustExist: true });
        try {
          if (db.pragma("quick_check", { simple: true }) !== "ok") throw new Error("Source SQLite integrity check failed.");
          await db.backup(join(staging, basename(file)));
        } finally { db.close(); }
        const copy = new Database(join(staging, basename(file)), { readonly: true, fileMustExist: true });
        try { if (copy.pragma("quick_check", { simple: true }) !== "ok") throw new Error("Copied SQLite integrity check failed."); }
        finally { copy.close(); }
        files.push(basename(file));
      }
      const backup = join(state, "backups", `backup-${research ? `${researchProfile}-` : ""}${new Date().toISOString().replace(/[^0-9]/g, "")}-${basename(staging).slice(-6)}`);
      const receipts = [];
      if (cohort) copyFileSync(cohortReceipt, join(staging, cohortReceiptName));
      if (research && result(paths.terms)) copyFileSync(paths.terms, join(staging, basename(paths.terms)));
      const catalogue = join(researchDirectory, "catalogue");
      if (research && result(catalogue)) {
        ensureDirectory(join(staging, "catalogue"));
        for (const name of readdirSync(catalogue)) {
          if (!/^spot-catalogue-[\dTZ-]+\.receipts\.json$/.test(name)) continue;
          const path = join(catalogue, name);
          refuseLinks(path);
          copyFileSync(path, join(staging, "catalogue", name));
          receipts.push(name);
        }
      }
      writeFileSync(join(staging, "backup.json"), JSON.stringify({ version: manifest.version, at: new Date().toISOString(),
        ...(research && { profile: researchProfile, receipts }), ...(cohort && { cohortReceipt: cohortReceiptName }), ledgers: files, config },
        null, 2), { flag: "wx" });
      renameSync(staging, backup);
      console.info(`Verified backup saved at ${backup}`);
    } finally { lock.close(); }
  } else {
    clearLaunchEnvironment();
    if (!research || expanded) {
      const staticFiles = expanded ? { ARBIX_RESEARCH_CONFIG: experiment ? researchProfile + "-workspace.json" : cohort ? "cohort-research-workspace.json" : "expanded-research-workspace.json" } :
        { ARBIX_FUTURES_PAPER_MANIFEST: "futures.json", ARBIX_RESEARCH_CONFIG: "research.json", ARBIX_BINANCE_CATALOGUE_PATH: "catalogue.json" };
      for (const [key, name] of Object.entries(staticFiles)) {
        const path = join(state, "config", name);
        refuseLinks(path);
        if (result(path)) process.env[key] = path;
      }
    }
    Object.assign(process.env, config, {
      ARBIX_PRODUCTION_STATE: state, ARBIX_LIVE_TRADING: "0",
      ...(fastEntry && { ARBIX_COHORT_FAST_ENTRY_RESEARCH: "1" }),
      ...(expanded && { ARBIX_EXPANDED_GUARDED_PAPER: "1" }),
      ...(research ? { ARBIX_CONTINUOUS_RESEARCH_DIR: researchDirectory } : { ARBIX_SPOT_PAPER_DB: spot, ARBIX_FUTURES_PAPER_DB: futures }),
    });
    if (mode === "--preview" || (!configStat && !experiment)) process.argv.push("--preview");
    await import("./apps/market-engine/src/api/server.js");
  }
}
