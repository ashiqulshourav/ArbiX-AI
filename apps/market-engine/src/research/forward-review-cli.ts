import { randomUUID } from "node:crypto";
import { link, mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readForwardReviewLedger, reconcileOperatorTape, reviewCases, type ForwardReviewDecision } from "./forward-evidence-review.js";
import { object, readResearchFile, text } from "./research-input.js";
import { readOperatorShadowTape } from "./shadow-session.js";

const fileLimit = 256 * 1024;
const controller = new AbortController();
process.once("SIGINT", () => controller.abort(new Error("Forward review cancelled.")));

async function publish(path: string, data: unknown) {
  const output = JSON.stringify(data, null, 2) + "\n";
  if (Buffer.byteLength(output) > fileLimit) throw new Error("Forward review evidence exceeds its byte budget.");
  const staged = `${path}.${randomUUID()}.tmp`;
  await writeFile(staged, output, { flag: "wx" });
  try { await link(staged, path); }
  finally { await unlink(staged); }
  console.info(path);
}

async function casesIn(folder: string) {
  const reports = (await readdir(folder)).filter((name) => /^[A-Z0-9]{2,15}USDT-operator-shadow\.json$/.test(name));
  if (!reports.length || reports.length > 8) throw new Error("Expected one to eight reconciled operator tape reports.");
  const cases = [];
  for (const report of reports) {
    controller.signal.throwIfAborted();
    const evidence = object(await readResearchFile(join(folder, report), fileLimit));
    for (const item of reviewCases(evidence, [])) {
      let decisions: ForwardReviewDecision[] = [];
      try { decisions = readForwardReviewLedger(await readResearchFile(join(folder, "reviews", `${item.id}.json`), fileLimit)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      if (decisions.length && (decisions.length !== 1 || decisions[0]!.caseId !== item.id || decisions[0]!.evidenceHash !== item.evidenceHash)) {
        throw new Error("Saved review receipt does not match its evidence.");
      }
      cases.push({ ...item, review: decisions[0] ?? null });
    }
  }
  if (new Set(cases.map((item) => item.id)).size !== cases.length) throw new Error("Duplicate shadow case.");
  return cases;
}

async function main() {
  const [mode, first, ...args] = process.argv.slice(2);
  if (mode === "reconcile" && first && args.length >= 2 && args.length <= 9) {
    const [destination, ...symbols] = args;
    if (new Set(symbols).size !== symbols.length) throw new Error("Choose unique tape symbols.");
    const folder = resolve(destination!);
    await mkdir(folder, { recursive: true });
    for (const symbol of symbols) {
      const report = await reconcileOperatorTape(await readOperatorShadowTape(resolve(first), symbol), controller.signal);
      await publish(join(folder, `${symbol}-operator-shadow.json`), report);
    }
    return;
  }
  if (first && (mode === "list" && args.length === 0 || mode === "record" && args.length === 4)) {
    const folder = resolve(first);
    const cases = await casesIn(folder);
    if (mode === "list") { console.info(JSON.stringify(cases, null, 2)); return; }
    const [caseId, modeDecision, reviewer, reason] = args;
    const item = cases.find((candidate) => candidate.id === caseId);
    if (!item) throw new Error("No saved closed shadow case matches that ID.");
    if (item.review) throw new Error("This evidence case already has an immutable review receipt.");
    if (modeDecision !== "supporting-only" && modeDecision !== "reject") {
      throw new Error("These shadow observations cannot be credited as reviewed forward paper fills.");
    }
    const decision = { caseId, evidenceHash: item.evidenceHash, decision: modeDecision, reviewer: text(reviewer, 80),
      reason: text(reason, 500), at: Date.now() };
    const directory = join(folder, "reviews");
    await mkdir(directory, { recursive: true });
    await publish(join(directory, `${caseId}.json`), { version: 1, decisions: [decision] });
    return;
  }
  throw new Error("Use reconcile <tape-directory> <output-directory> <symbols...>, list <output-directory>, or record <output-directory> <case-id> <supporting-only|reject> <reviewer> <reason>.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
