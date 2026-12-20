import assert from "node:assert/strict";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { withBtcCapture } from "./paper-capture-lock.js";
import {
  claimResearchWindow, loadResearchPlan, planResearchStudy, researchStudyReport, saveResearchPlan, saveResearchReceipt,
} from "./paper-research-study.js";
import { runPaperWindow } from "./paper-validation-runner.js";

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    study: { type: "string" }, date: { type: "string" }, seconds: { type: "string" }, window: { type: "string" },
  } });
  const command = positionals[0];
  assert(positionals.length === 1 && values.study && (command === "plan" || command === "capture" || command === "report"),
    "Use paper:research plan, capture, or report with --study DIRECTORY.");
  const root = resolve(values.study);
  if (command === "plan") {
    assert(values.date && !values.window, "Use --date YYYY-MM-DD and optionally --seconds when planning.");
    const plan = planResearchStudy(values.date, Number(values.seconds ?? "30"), process.env.MAX_SAFETY_CAPITAL_LIMIT ?? "48");
    saveResearchPlan(root, plan);
    process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    return;
  }
  assert(!values.date && !values.seconds, "The study manifest fixes the date and capture duration.");
  const plan = loadResearchPlan(root);
  if (command === "report") {
    assert(!values.window, "Report reads all four preselected windows.");
    process.stdout.write(`${JSON.stringify(await researchStudyReport(root, plan), null, 2)}\n`);
    return;
  }
  const id = values.window;
  assert(id, "Select --window asia, europe, us, or quiet.");
  await withBtcCapture(async (signal) => {
    const { output, scope } = claimResearchWindow(root, plan, id);
    let result: Awaited<ReturnType<typeof runPaperWindow>>;
    try {
      result = await runPaperWindow(output, plan.seconds, signal, scope);
    } catch (error) {
      await saveResearchReceipt(output, id, undefined, error instanceof Error ? error.message : String(error));
      throw error;
    }
    const receipt = await saveResearchReceipt(output, id, result);
    process.stdout.write(`${JSON.stringify({ directory: output, status: receipt.status, captureSha256: receipt.captureSha256 })}\n`);
    if (receipt.status !== "complete") process.exitCode = 1;
  });
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
