import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { withBtcCapture } from "./paper-capture-lock.js";
import { runPaperWindow } from "./paper-validation-runner.js";

async function main() {
  const { values } = parseArgs({ options: { "out-dir": { type: "string" }, seconds: { type: "string", default: "30" } } });
  const seconds = Number(values.seconds);
  assert(values["out-dir"], "Supply --out-dir with a new scratch directory.");
  assert(Number.isInteger(seconds) && seconds >= 10 && seconds <= 45, "Use a 10–45 second capture.");
  const output = resolve(values["out-dir"]);
  await withBtcCapture(async (signal) => {
    mkdirSync(output);
    const file = join(output, "report.json");
    try {
      const report = await runPaperWindow(output, seconds, signal);
      writeFileSync(file, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
      process.stdout.write(`${file}\n`);
      if (!report.cleanShutdown) process.exitCode = 1;
    } catch (error) {
      writeFileSync(file, JSON.stringify({ mode: "paper-only", status: "incomplete", executionReady: false,
        error: error instanceof Error ? error.message : String(error) }, null, 2) + "\n", { flag: "wx" });
      throw error;
    }
  });
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
