import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { recoverStaleWriterLock } from "../persistence/database.js";

const childPath = fileURLToPath(new URL("./paper-restart-child.ts", import.meta.url));
const count = process.env.ARBIX_OPS02_CYCLES ?? "96";

async function runStage(directory: string, stage: string) {
  const child = spawn(process.execPath, ["--unhandled-rejections=strict", "--expose-gc", "--import", "tsx", childPath, directory, stage, count], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const records: Record<string, unknown>[] = [];
  let log = "";
  let killedAtCheckpoint = false;
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    log = (log + line + "\n").slice(-12_000);
    if (!line.startsWith("OPS02 ")) return;
    const record = JSON.parse(line.slice(6));
    records.push(record);
    if (stage === "crash" && record.boundary === "buy-commit" && record.pid === child.pid) {
      killedAtCheckpoint = child.kill("SIGKILL");
    }
  });
  child.stderr.on("data", (chunk) => { log = (log + String(chunk)).slice(-12_000); });
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, 70_000);
  try {
    const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve({ code, signal }));
    });
    expect(timedOut, log).toBe(false);
    expect(records, `Fixture stage ${stage}\n${log}`).toHaveLength(1);
    expect(records[0]?.stage).toBe(stage);
    if (stage === "crash") {
      expect(killedAtCheckpoint).toBe(true);
      expect(exit).toEqual({ code: null, signal: "SIGKILL" });
      // EngineDatabase intentionally requires explicit stale-lock ownership review.
      const lock = join(directory, "paper.sqlite.writer.lock");
      expect(JSON.parse(readFileSync(lock, "utf8")).pid).toBe(child.pid);
      expect(recoverStaleWriterLock(join(directory, "paper.sqlite"))).toBe(child.pid);
    } else {
      expect(exit, log).toEqual({ code: 0, signal: null });
    }
    return records[0]!;
  } finally {
    clearTimeout(deadline);
    lines.close();
  }
}

it("reconciles sustained paper operation across clean exits, SIGKILL and settlement failure", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-ops02-"));
  const phases = [];
  try {
    for (const stage of ["workload", "crash", "recover", "fail", "settle", "verify"]) {
      phases.push(await runStage(directory, stage));
    }
    console.info(JSON.stringify({ suite: "ops-02-paper-restart", cycles: Number(count), phases }));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 115_000);
