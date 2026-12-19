import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { version } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(import.meta.url);
const engine = resolve(dirname(script), "../..");
const workspace = resolve(engine, "../..");
const outputRoot = join(workspace, "tmp", "ops-02-background");
const lockPath = join(outputRoot, "active.lock");
const presets = {
  short: { duration: "20", symbols: "BTC" },
  btc30: { duration: "1800", symbols: "BTC" },
  btceth2h: { duration: "7200", symbols: "BTC,ETH" },
  btcethsol24h: { duration: "86400", symbols: "BTC,ETH,SOL" },
};
const stageList = Object.keys(presets).join("|");
type Stage = keyof typeof presets;
type RunRequest = { stage: Stage; requestedAt: string };
type RunOwner = RunRequest & { runId: string; pid: number; startedAt: string };
type RunEvent = { kind: string; at: string; elapsedMs: number } & Record<string, unknown>;

function print(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

function writeJson(path: string, value: unknown) {
  const temporary = path + ".new";
  writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  renameSync(temporary, path);
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function runDirectory(runId: string | undefined) {
  assert(runId && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(runId), "Supply the runId returned by start.");
  return join(outputRoot, runId);
}

function events(directory: string): RunEvent[] {
  const path = join(directory, "events.jsonl");
  if (!existsSync(path)) return [];
  const data = readFileSync(path, "utf8");
  const completeLines = data.slice(0, data.lastIndexOf("\n") + 1).trimEnd();
  return completeLines ? completeLines.split("\n").map((line) => JSON.parse(line) as RunEvent) : [];
}

function pidStatus(pid: number) {
  try {
    process.kill(pid, 0);
    return "present";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH" ? "absent" : "unknown";
  }
}

function stageFrom(value: string | undefined): Stage {
  assert(value && Object.hasOwn(presets, value), `Choose stage ${stageList}.`);
  return value as Stage;
}

async function start(stage: Stage) {
  mkdirSync(outputRoot, { recursive: true });
  assert(!existsSync(lockPath), `A background soak owns the launch lock: ${lockPath}`);
  const runId = randomUUID();
  const directory = runDirectory(runId);
  mkdirSync(directory);
  const scratch = join(directory, "scratch");
  mkdirSync(scratch);
  writeJson(join(directory, "request.json"), { stage, requestedAt: new Date().toISOString() });
  const stdout = openSync(join(directory, "stdout.log"), "wx");
  const stderr = openSync(join(directory, "stderr.log"), "wx");
  const args = ["--unhandled-rejections=strict", "--expose-gc", "--import", "tsx", script, "worker", runId];
  const child = spawn(process.execPath, args, {
    cwd: engine,
    detached: true,
    windowsHide: true,
    stdio: ["ignore", stdout, stderr],
    env: { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch,
      ARBIX_DATABASE_PATH: ":memory:", TSX_DISABLE_CACHE: "1" },
  });
  closeSync(stdout);
  closeSync(stderr);
  let launchError: Error | undefined;
  child.on("error", (error) => { launchError = error; });
  child.unref();

  for (let i = 0; i < 120; i++) {
    if (launchError) throw new Error(`Could not launch run ${runId}: ${launchError.message}`);
    const reportPath = join(directory, "report.json");
    if (existsSync(reportPath)) {
      print(readJson(reportPath));
      process.exitCode = 1;
      return;
    }
    const ownerPath = join(directory, "run.json");
    if (existsSync(ownerPath)) {
      print({ ...readJson<RunOwner>(ownerPath), directory });
      return;
    }
    await sleep(100);
  }
  throw new Error(`Could not confirm background startup. Inspect ${directory} before starting another soak.`);
}

function git(args: string[]) {
  return spawnSync("git", ["-c", `safe.directory=${workspace.replaceAll("\\", "/")}`, ...args], {
    cwd: workspace, encoding: "utf8", windowsHide: true, timeout: 3_000,
  }).stdout?.trim() ?? null;
}

async function worker(runId: string) {
  const directory = runDirectory(runId);
  const request = readJson<RunRequest>(join(directory, "request.json"));
  const stage = stageFrom(request.stage);
  const owner: RunOwner = { ...request, runId, pid: process.pid, startedAt: new Date().toISOString() };
  writeFileSync(join(directory, "worker.json"), JSON.stringify(owner) + "\n", { flag: "wx" });
  const scratch = join(directory, "scratch");
  const { duration, symbols } = presets[stage];
  const preflight = stage === "short";
  const checks = preflight
    ? ["--sample-ms", "1000", "--warmup-s", "2", "--scenarios", "none"]
    : ["--sample-ms", "10000", "--warmup-s", "60", "--scenarios", "stale,socket-drop,graceful,emergency", "--view-s", "20"];
  const runnerArgs = ["--duration-s", duration, "--symbols", symbols, ...checks,
    "--binance-market-data", "--poll-ms", "1000", "--port", "0",
    "--out", join(directory, "events.jsonl"), "--cancel-file", join(directory, "cancel.request"),
    "--dashboard-evidence", join(directory, "dashboard")];
  let ownsLock = false;
  let error: string | undefined;
  try {
    const lock = openSync(lockPath, "wx");
    ownsLock = true;
    try {
      writeFileSync(lock, JSON.stringify(owner) + "\n");
    } finally {
      closeSync(lock);
    }
    // Pin the runner's temp directory even when the worker is invoked outside the launcher.
    process.env.TEMP = process.env.TMP = process.env.TMPDIR = scratch;
    process.env.ARBIX_DATABASE_PATH = ":memory:";
    writeJson(join(directory, "run.json"), {
      ...owner, node: process.version, os: version(), git: git(["rev-parse", "HEAD"]),
      workingTree: git(["status", "--short"]), command: [process.execPath, ...process.execArgv, script, "worker", runId],
      runnerArgs, scratch,
    });
    process.argv = [process.execPath, "public-feed-soak.ts", ...runnerArgs];
    await import("./public-feed-soak.js");
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  } finally {
    try {
      const log = events(directory);
      const result = log.find(({ kind }) => kind === "result");
      const dashboardEvidence = log.find(({ kind }) => kind === "dashboard-result") ?? {
        status: "failed", errors: ["Dashboard evidence result is missing"], cleanShutdown: false,
      };
      const scratchEntries = readdirSync(scratch);
      const cleanShutdown = result?.teardownVerified === true && scratchEntries.length === 0 &&
        dashboardEvidence.cleanShutdown === true;
      const runnerPassed = !error && result?.passed === true;
      const passed = runnerPassed && cleanShutdown && dashboardEvidence.status === "passed";
      const cancelled = !error && cleanShutdown && result?.cancelled === true;
      const reportPath = join(directory, "report.json");
      writeJson(reportPath, {
        ...owner, endedAt: new Date().toISOString(), status: passed ? "passed" : cancelled ? "cancelled" : "failed",
        exitCode: passed ? 0 : 1,
        error: error ?? result?.failure ?? (dashboardEvidence.status === "passed" ? null : "Dashboard evidence failed"),
        cleanShutdown, scratchEntries, runnerStatus: runnerPassed ? "passed" : result?.cancelled ? "cancelled" : "failed",
        result, firstFresh: log.find(({ kind }) => kind === "first-fresh"), drills: log.filter(({ kind }) => kind === "drill-pass"),
        teardown: log.find(({ kind }) => kind === "teardown"), unexpectedErrors: log.filter(({ kind }) => kind === "unhandled-error"),
        resourceComparison: log.find(({ kind }) => kind === "resource-comparison"),
        dashboardEvidence,
      });
      process.exitCode = passed ? 0 : 1;
    } finally {
      if (ownsLock) unlinkSync(lockPath);
    }
  }
}

function status(directory: string) {
  const report = join(directory, "report.json");
  if (existsSync(report)) {
    print(readJson(report));
    return;
  }
  const owner = readJson<RunOwner>(join(directory, "run.json"));
  const log = events(directory);
  const pid = pidStatus(owner.pid);
  print({
    ...owner, pidStatus: pid, status: pid === "absent" ? "missing final report" : "in progress",
    cancellationRequested: existsSync(join(directory, "cancel.request")),
    api: log.find(({ kind }) => kind === "api-listening")?.address,
    dashboard: log.find(({ kind }) => kind === "dashboard-result") ??
      log.filter(({ kind }) => kind === "dashboard-capture" || kind === "dashboard-checkpoint").at(-1),
    firstFresh: log.find(({ kind }) => kind === "first-fresh"),
    latest: log.at(-1), latestSample: log.filter(({ kind }) => kind === "sample").at(-1),
  });
}

const [operation, argument] = process.argv.slice(2);
switch (operation) {
  case "start":
    await start(stageFrom(argument));
    break;
  case "worker":
    await worker(argument!);
    break;
  case "status":
    status(runDirectory(argument));
    break;
  case "report":
    print(readJson(join(runDirectory(argument), "report.json")));
    break;
  case "stop": {
    const directory = runDirectory(argument);
    assert(existsSync(join(directory, "run.json")), "Run has no confirmed worker.");
    if (!existsSync(join(directory, "report.json"))) {
      try {
        writeFileSync(join(directory, "cancel.request"), new Date().toISOString() + "\n", { flag: "wx" });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    status(directory);
    break;
  }
  default:
    throw new Error(`Usage: public-feed-background.ts start ${stageList}, or status|report|stop RUN_ID`);
}
