import { createHash } from "node:crypto";
import { createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import { validateMaximumSafetyCapitalLimit } from "../portfolio/capital-allocation-manager.js";
import type { ResearchWindow, runPaperWindow } from "./paper-validation-runner.js";

const planName = "prof-02.json";
const ledgerName = "paper.sqlite";
const captureName = "capture.jsonl";
const receiptName = "receipt.json";
const labels = [["asia", 2], ["europe", 8], ["us", 14], ["quiet", 22]] as const;

export function planResearchStudy(date: string, seconds: number, capital: string, createdAt = Date.now()) {
  const day = Date.parse(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) {
    throw new Error("Supply a real UTC date in YYYY-MM-DD format.");
  }
  if (!Number.isInteger(seconds) || seconds < 10 || seconds > 45) throw new Error("Use a 10–45 second capture.");
  const budget = Decimal.min(48, validateMaximumSafetyCapitalLimit(capital));
  const windows = labels.map(([id, hour]) => {
    const opensAt = day + hour * 3_600_000;
    return { id, opensAt, closesAt: opensAt + 300_000 };
  });
  if (!Number.isSafeInteger(createdAt) || createdAt <= 0 || createdAt >= windows[0]!.opensAt) {
    throw new Error("Preselect the study before its first UTC window opens.");
  }
  return { version: 1, study: "PROF-02", date, createdAt, seconds, capital: budget.toFixed(), windows } as const;
}

export type ResearchPlan = ReturnType<typeof planResearchStudy>;
type WindowResult = Awaited<ReturnType<typeof runPaperWindow>>;
type Receipt = {
  id: string;
  status: "complete" | "incomplete";
  captureSha256: string | null;
  result?: WindowResult;
  error?: string;
};

function writeNewJson(path: string, value: unknown) {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}

export function saveResearchPlan(root: string, plan: ResearchPlan) {
  mkdirSync(root);
  writeNewJson(join(root, planName), plan);
}

export function loadResearchPlan(root: string): ResearchPlan {
  const input = JSON.parse(readFileSync(join(root, planName), "utf8")) as ResearchPlan;
  const expected = planResearchStudy(input.date, input.seconds, input.capital, input.createdAt);
  if (input.version !== 1 || input.study !== "PROF-02" || input.capital !== expected.capital ||
      JSON.stringify(input.windows) !== JSON.stringify(expected.windows)) {
    throw new Error("Invalid PROF-02 study manifest.");
  }
  return expected;
}

export function claimResearchWindow(root: string, plan: ResearchPlan, id: string, at = Date.now()) {
  const window = plan.windows.find((item) => item.id === id);
  if (!window) throw new Error("Choose a preselected window from the study manifest.");
  if (at < window.opensAt || at + plan.seconds * 1_000 > window.closesAt) {
    const opens = new Date(window.opensAt).toISOString();
    const closes = new Date(window.closesAt).toISOString();
    throw new Error(`Run ${id} between ${opens} and ${closes}, leaving time for startup and the full capture.`);
  }
  const databasePath = join(root, ledgerName);
  const seen = plan.windows.filter((item) => existsSync(join(root, item.id)));
  let previousLedger: ResearchWindow["previousLedger"];
  for (const prior of seen) {
    if (prior.opensAt >= window.opensAt) throw new Error("A claim already exists for this or a later window.");
    const path = join(root, prior.id, receiptName);
    if (!existsSync(path)) throw new Error("Review the unfinished prior window and its paper store.");
    if (existsSync(join(root, prior.id, captureName)) && !existsSync(databasePath)) {
      throw new Error("The earlier capture requires its original study paper ledger.");
    }
    const receipt = JSON.parse(readFileSync(path, "utf8")) as Receipt;
    if (receipt.status === "complete") {
      if (!receipt.result?.ledgerTotals || !receipt.result.cleanShutdown) throw new Error("Invalid prior study ledger receipt.");
      previousLedger = { ...receipt.result.ledgerTotals, inventory: receipt.result.endingInventory };
    }
  }
  if (existsSync(databasePath) && (!seen.length || !lstatSync(databasePath).isFile())) throw new Error("Invalid study ledger path.");
  const output = join(root, window.id);
  mkdirSync(output);
  const scope: ResearchWindow = { databasePath, capital: plan.capital, opensAt: window.opensAt, closesAt: window.closesAt, previousLedger };
  return { output, scope };
}

async function captureHash(output: string): Promise<string | null> {
  const path = join(output, captureName);
  if (!existsSync(path)) return null;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function saveResearchReceipt(output: string, id: string, result?: WindowResult, error?: string) {
  const receipt: Receipt = {
    id, status: result?.cleanShutdown && !error ? "complete" : "incomplete",
    captureSha256: await captureHash(output), result, error,
  };
  const pending = join(output, "receipt.pending.json");
  writeNewJson(pending, receipt);
  renameSync(pending, join(output, receiptName));
  return receipt;
}

export async function researchStudyReport(root: string, plan: ResearchPlan) {
  const windows = [];
  let net = new Decimal(0);
  let fees = new Decimal(0);
  let settled = 0;
  let completed = 0;
  for (const window of plan.windows) {
    const output = join(root, window.id);
    const path = join(output, receiptName);
    const utcHour = new Date(window.opensAt).toISOString();
    if (!existsSync(path)) {
      windows.push({ ...window, utcHour, status: existsSync(output) ? "unfinished" : "unrecorded" });
      continue;
    }
    const receipt = JSON.parse(readFileSync(path, "utf8")) as Receipt;
    if (receipt.id !== window.id || (receipt.status !== "complete" && receipt.status !== "incomplete") ||
        receipt.captureSha256 !== await captureHash(output)) {
      throw new Error(`The ${window.id} receipt does not match its capture.`);
    }
    const result = receipt.result;
    if (receipt.status === "complete") {
      if (!result?.cleanShutdown || result.mode !== "paper-only" || result.executionReady !== false ||
          result.start < window.opensAt || result.end > window.closesAt || result.end - result.start !== plan.seconds * 1_000 ||
          result.hourly?.utcHour !== utcHour || !receipt.captureSha256) {
        throw new Error(`The ${window.id} receipt is outside the preselected study window.`);
      }
      completed++;
      net = net.plus(result.netProfitUsdt);
      fees = fees.plus(result.feesUsdt);
      settled += result.settled.length;
    }
    windows.push({ ...window, utcHour, status: receipt.status, captureSha256: receipt.captureSha256, result, error: receipt.error });
  }
  return { version: 1, mode: "paper-only", plan, completed, windows,
    totals: completed ? { settled, netProfitUsdt: net.toFixed(), feesUsdt: fees.toFixed() } : null };
}
