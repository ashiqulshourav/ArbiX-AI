import { createHash } from "node:crypto";
import { link, mkdir, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { marketCandleStart } from "../market/candle-window.js";
import { spotResearchReplay } from "./backtest.js";
import { readResearchFile } from "./research-input.js";
import { defaultResearchSymbol, feeAssumptions, historyLimit, makeHistoricalDepthDataset, makeSpotResearchDataset,
  readHistory, readShadow, shadowLimit } from "./shadow-paper.js";
import { archiveMinutes, readSpotDepthArchive } from "./spot-depth-archive.js";
import { dataset as savedTapeDataset, readOperatorShadowTape } from "./shadow-session.js";
import { buildValidation } from "./validation-progress.js";

const publicOrigin = "https://data-api.binance.vision";
const byteLimit = 256 * 1024;
const controller = new AbortController();
process.once("SIGINT", () => controller.abort(new Error("Research interrupted.")));

async function acquire(symbol: string, endpoint: string, parameters: Record<string, string> = {}) {
  const url = new URL(`/api/v3/${endpoint}`, publicOrigin);
  url.search = new URLSearchParams({ symbol, ...parameters }).toString();
  const requestedAt = Date.now();
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new Error(`Binance public ${endpoint} returned HTTP ${response.status}.`);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.length;
    if (bytes > byteLimit) {
      await reader.cancel();
      throw new Error("Public response exceeded the research byte limit.");
    }
    chunks.push(chunk.value);
  }
  const receivedAt = Date.now();
  const body: unknown = JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));
  return { url: url.href, status: response.status, requestedAt, receivedAt, body };
}

const candles = (symbol: string, limit: number, cutoff = marketCandleStart(Date.now(), "1m") - 1) => acquire(symbol, "klines", {
  interval: "1m", limit: String(limit), endTime: String(cutoff),
});

async function save(path: string, value: unknown, replace = false) {
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  try {
    if (replace) await rename(temporary, path);
    else await link(temporary, path);
  } finally {
    if (!replace) await unlink(temporary);
  }
  process.stdout.write(path + "\n");
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const utc = (time: number) => new Date(time).toISOString();

async function run() {
  const [mode, directory, symbol = defaultResearchSymbol, day, file, ...extra] = process.argv.slice(2);
  if (mode === "index" && directory && process.argv.length === 4) {
    const folder = resolve(directory);
    await save(join(folder, "validation-index.json"), await buildValidation(folder, controller.signal), true);
    return;
  }
  if (!directory || extra.length || !/^[A-Z0-9]{2,15}USDT$/.test(symbol) ||
      !["capture-history", "capture-shadow", "historical", "shadow", "archive-inputs", "archive", "compare-breakout"].includes(mode ?? "") ||
      (mode === "archive-inputs" || mode === "archive" || mode === "compare-breakout" ? !day || mode !== "archive-inputs" && !file : day !== undefined)) {
    throw new Error("Usage: shadow-paper-cli.ts <mode> <isolated-research-folder> [BINANCE_USDT_SYMBOL] [archive UTC day] [archive gzip file]");
  }
  const folder = resolve(directory);
  if (day) {
    const start = Date.parse(`${day}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(start) || utc(start).slice(0, 10) !== day) throw new Error("Use a valid UTC archive day.");
    const end = start + archiveMinutes * 60_000;
    const prefix = join(folder, `${symbol}-${day}`);
    if (mode === "archive-inputs") {
      await mkdir(folder, { recursive: true });
      const receipts = { rules: await acquire(symbol, "exchangeInfo"), candles: await candles(symbol, archiveMinutes, end - 1) };
      makeHistoricalDepthDataset(receipts.candles, receipts.rules, symbol, end, new Map());
      await save(`${prefix}-archive-inputs.json`, receipts);
      return;
    }
    if (!file) throw new Error("Missing recorded archive.");
    const { rules: ruleInput, candles: candleInput } = await readResearchFile(`${prefix}-archive-inputs.json`, byteLimit) as { rules: unknown; candles: unknown };
    const { books, ...archive } = await readSpotDepthArchive(resolve(file), symbol, start, controller.signal);
    const { dataset, rules } = makeHistoricalDepthDataset(candleInput, ruleInput, symbol, end, books);
    const compare = mode === "compare-breakout";
    const result = await spotResearchReplay(dataset, controller.signal, { maximum: rules.maximum, maximumNotional: rules.rules.marketMaxNotional }, true, false, compare);
    const shadowFolder = compare ? process.env.ARBIX_BREAKOUT_COMPARISON_SHADOW_FOLDER : undefined;
    const tape = shadowFolder ? await readOperatorShadowTape(resolve(shadowFolder), symbol) : undefined;
    const diagnostic = tape ? await spotResearchReplay(savedTapeDataset(tape), controller.signal,
      { maximum: tape.rules.maximum, maximumNotional: tape.rules.rules.marketMaxNotional }, false, false, true) : null;
    await save(`${prefix}-${compare ? "breakout-comparison" : "archive-report"}.json`, {
      version: 1, evidenceClass: "historical-depth-replay", instrumentId: dataset.instrumentId, interval: dataset.interval,
      from: utc(start), through: utc(end - 1), trainingPercent: dataset.trainPercent, modeledCapitalUsdt: "20",
      archive: { file: basename(file), provider: "Tardis public Binance book_snapshot_5 sample", ...archive },
      provenance: "Use a verified provider file. Candle availability is modeled at close + 2 ms. Depth availability uses recorder receipt time. Current rules are retrospective assumptions.",
      modeledFees: feeAssumptions, modeledAdverseSlippageBps: dataset.slippageBps, ruleSnapshot: rules,
      datasetFingerprint: dataset.fingerprint, operatorApproval: null, ...result,
      ...(compare && { experimentalVersions: ["breakout:v2"], savedForwardDiagnostic: diagnostic && tape && {
        evidenceClass: "replayed previously recorded shadow tape; not an independent forward trial",
        tapeFingerprint: digest(tape), ...diagnostic,
        results: diagnostic.results.filter(({ strategy }) => strategy === "breakout") } }),
    });
    return;
  }
  const historyPath = join(folder, "history.json");
  if (mode === "capture-history") {
    await mkdir(folder, { recursive: true });
    const capture = { version: 1, rules: await acquire(symbol, "exchangeInfo"), candles: await candles(symbol, historyLimit) };
    readHistory(capture, symbol);
    await save(historyPath, capture);
    return;
  }
  const historyInput = await readResearchFile(historyPath, byteLimit);
  const filenames = mode === "historical" ? [] : (await readdir(folder)).filter((name) => /^shadow-\d{13}\.json$/.test(name)).sort();
  if (filenames.length > shadowLimit) throw new Error("Forward receipt limit exceeded.");
  if (mode === "capture-shadow") {
    if (filenames.length === shadowLimit) throw new Error("Forward receipt limit reached.");
    const earliest = marketCandleStart(Date.now(), "1m", -1);
    if (filenames.includes(`shadow-${earliest}.json`)) throw new Error("This closed candle already has a forward observation.");
    if (earliest <= readHistory(historyInput, symbol).bars.at(-1)!.time) throw new Error("Wait for the next newly closed minute.");
    const capture = { version: 1, rules: await acquire(symbol, "exchangeInfo"), candles: await candles(symbol, 1),
      depth: await acquire(symbol, "depth", { limit: "20" }) };
    const { bar } = readShadow(capture, symbol);
    const previous = filenames.at(-1);
    const prior = previous ? await readResearchFile(join(folder, previous), byteLimit) : undefined;
    makeSpotResearchDataset(historyInput, prior === undefined ? [capture] : [prior, capture], symbol);
    await save(join(folder, `shadow-${bar.time}.json`), capture);
    return;
  }
  const receipts: unknown[] = [];
  for (const filename of filenames) receipts.push(await readResearchFile(join(folder, filename), byteLimit));
  const { dataset, history, forward } = makeSpotResearchDataset(historyInput, receipts, symbol);
  const shadow = mode === "shadow" ? { maximum: history.rules.maximum, maximumNotional: history.rules.rules.marketMaxNotional } : undefined;
  const result = await spotResearchReplay(dataset, controller.signal, shadow);
  const from = forward[0]?.bar.availableAt ?? (!shadow ? dataset.depth[Math.floor(dataset.depth.length * dataset.trainPercent / 100)]!.availableAt : null);
  const reportName = shadow ? `shadow-report-${forward.at(-1)?.bar.time ?? "empty"}.json` : "historical-report.json";
  const report = {
    version: 1, mode, instrumentId: dataset.instrumentId, interval: dataset.interval,
    recordedAt: utc(Date.now()), modeledCapitalUsdt: "20", oneOpenPositionPerStrategy: true, operatorApproval: null,
    evidenceClass: shadow ? "isolated-forward-shadow-simulation" : "retrospective-closed-candles-only",
    candleAvailability: "Historical availability is modeled at close + 1 ms; forward availability uses actual local HTTP receipts.",
    executionModel: "Recorded depth, later than the decision and in the next bar for entry. No actual executions or account reconciliation.",
    modeledFees: feeAssumptions, modeledAdverseSlippageBps: dataset.slippageBps, newsEvidence: "unavailable",
    ruleSnapshot: history.rules, historyCaptureAt: utc(history.receivedAt), historyFingerprint: digest(historyInput),
    historicalCandlesFrom: utc(history.bars[0]!.time), historicalCandlesThrough: utc(history.bars.at(-1)!.closeTime),
    evaluationFrom: from === null ? null : utc(from), evaluationThrough: from === null ? null : utc(dataset.depth.at(-1)!.availableAt),
    forwardReceipts: forward.map(({ bar }, i) => ({ filename: filenames[i], availableAt: utc(bar.availableAt), fingerprint: digest(receipts[i]) })),
    datasetFingerprint: dataset.fingerprint, trainPercent: shadow ? null : dataset.trainPercent,
    ...result,
    resources: { peakProcessRssKiB: process.resourceUsage().maxRSS, processCpu: process.cpuUsage() },
  };
  try {
    await save(join(folder, reportName), report);
  } catch (error) {
    if (!shadow || (error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const existing = await readResearchFile(join(folder, reportName), byteLimit) as Partial<typeof report>;
    if (existing.datasetFingerprint !== report.datasetFingerprint || digest(existing.results) !== digest(report.results)) {
      throw new Error("Existing shadow report disagrees with the replay. Preserve the receipts and review the discrepancy.");
    }
  }
  if (shadow) {
    await save(join(folder, "shadow-latest.json"), { version: 1, instrumentId: dataset.instrumentId, report: reportName,
      datasetFingerprint: dataset.fingerprint, strategies: result.results.map(({ strategy, shadow: state }) => ({
        strategy, openPosition: state?.openPosition ?? null, trades: state?.metrics.trades ?? 0,
      })) }, true);
  }
}

run().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
