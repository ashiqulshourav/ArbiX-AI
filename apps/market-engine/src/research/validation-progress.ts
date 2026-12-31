import { basename, dirname, join } from "node:path";
import { Decimal } from "decimal.js";
import { GUARDED_RESEARCH_STRATEGIES, type BinanceInstrumentId, type ResearchStrategyId, type StrategyValidation,
  type ValidationMetrics } from "@arbix/shared-types";
import { amount, instrument, integer, limited, object, readResearchFile, text } from "./research-input.js";
import { archiveMinutes } from "./spot-depth-archive.js";

const maximum = 256 * 1024;
const scope = (value: unknown) => {
  const id = instrument(value);
  if (!id.startsWith("binance:spot:")) throw new Error("Validation requires Binance Spot USDT.");
  return id;
};
const time = (value: unknown) => {
  const label = text(value, 40);
  const parsed = Date.parse(label);
  if (!Number.isFinite(parsed)) throw new Error("Invalid validation timestamp.");
  return parsed;
};
const count = (value: unknown) => integer(value, 0, 10_000);
const hash = (value: unknown) => {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) throw new Error("Invalid report fingerprint.");
  return value;
};
const decimal = (value: unknown) => amount(value, -1_000_000);
const strategy = (value: unknown) => {
  const id = GUARDED_RESEARCH_STRATEGIES.find((item) => item === value);
  if (!id) throw new Error("Invalid validation strategy.");
  return id;
};
const totals = (): ValidationMetrics => ({ windows: 0, closed: 0, net: "0", expectancy: null, worstDrawdown: null, unresolved: 0 });
const timestamp = (value: unknown) => integer(value, 1, 8.64e15);

function metrics(value: unknown): ValidationMetrics {
  const row = object(value);
  return { windows: count(row.windows), closed: count(row.closed), net: decimal(row.net),
    expectancy: row.expectancy === null ? null : decimal(row.expectancy),
    worstDrawdown: row.worstDrawdown === null ? null : amount(row.worstDrawdown, 0), unresolved: count(row.unresolved) };
}

function counts(value: unknown) {
  const row = object(value);
  const planned = count(row.planned);
  return { planned, complete: integer(row.complete, 0, planned) };
}

interface ShadowWindow {
  instrumentId: BinanceInstrumentId;
  strategyId: ResearchStrategyId;
  from: number;
  through: number;
  closed: number;
  net: string;
}
export type SavedValidation = StrategyValidation & {
  shadowRanges?: { instrumentId: BinanceInstrumentId; from: number; through: number }[];
  shadowWindows?: ShadowWindow[];
};

export async function loadValidation(path: string | undefined, signal = new AbortController().signal): Promise<SavedValidation | { reason: string } | undefined> {
  if (!path) return undefined;
  try {
    // The operator's campaign is the source of truth. Rebuild on launch from its declared inputs, without rewriting evidence.
    if (basename(path) === "validation-index.json" && await optionalReport(join(dirname(path), "validation-plan.json"))) {
      return buildValidation(dirname(path), signal).then((index) => ({
        ...index, shadowRanges: index.receipts.flatMap((receipt) => receipt.kind === "shadow" &&
          receipt.from !== undefined && receipt.through !== undefined
          ? [{ instrumentId: receipt.instrumentId, from: receipt.from, through: receipt.through }] : []),
      })).catch(() => ({ reason: "Saved strategy validation plan is unavailable or invalid." }));
    }
    const row = object(await readResearchFile(path, maximum));
    if (row.version !== 1) throw new Error("Unknown validation version.");
    const shadowRanges = row.receipts === undefined ? undefined : limited(row.receipts, 40, object).flatMap((receipt) =>
      receipt.kind === "shadow" && receipt.state === "complete"
        ? [{ instrumentId: scope(receipt.instrumentId), from: timestamp(receipt.from), through: timestamp(receipt.through) }] : []);
    return { asOf: timestamp(row.asOf), windows: counts(row.windows), shadowSessions: counts(row.shadowSessions),
      rows: limited(row.rows, 48, (value) => {
        const item = object(value);
        if (item.version !== undefined && item.version !== "1" || item.interval !== undefined && item.interval !== "1m") {
          throw new Error("Unexpected validation version or timeframe.");
        }
        return { instrumentId: scope(item.instrumentId), strategyId: strategy(item.strategyId), version: "1" as const, interval: "1m" as const,
          heldOut: metrics(item.heldOut),
          shadow: metrics(item.shadow), priorityScore: item.priorityScore === null ? null : amount(item.priorityScore, 0) };
      }), shadowRanges, shadowWindows: row.shadowWindows === undefined ? undefined : limited(row.shadowWindows, 96, (value) => {
        const item = object(value);
        const from = timestamp(item.from);
        const through = timestamp(item.through);
        if (through < from) throw new Error("Invalid saved shadow window.");
        return { instrumentId: scope(item.instrumentId), strategyId: strategy(item.strategyId), from, through,
          closed: count(item.closed), net: decimal(item.net) };
      }) } satisfies SavedValidation;
  } catch {
    return { reason: "Saved strategy validation evidence is unavailable or invalid." };
  }
}

async function optionalReport(path: string) {
  try { return object(await readResearchFile(path, maximum)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

export function bookedMetrics(input: unknown, fills: unknown, closedNetPnl?: unknown) {
  const row = object(input);
  const closed = count(row.trades);
  if (typeof row.unresolved !== "boolean") throw new Error("Missing position reconciliation.");
  let net = new Decimal(0);
  let roundingTolerance = new Decimal(0);
  if (closed) {
    if (!row.unresolved) net = new Decimal(decimal(row.netPnl));
    else {
      let accumulated = new Decimal(0);
      let completed = 0;
      const rows = limited(fills, 360, object);
      for (const fill of rows) {
        accumulated = accumulated.plus(decimal(fill.realizedDelta));
        if (fill.action === "SELL" && new Decimal(amount(fill.remaining, 0)).isZero()) {
          net = accumulated;
          completed++;
        }
      }
      if (closed !== completed) throw new Error("Closed trade count cannot be reconciled from fills.");
      // Older receipts only carry rounded per-fill deltas. A new replay also supplies the rounded sum of the exact complete trades.
      roundingTolerance = new Decimal("0.0000000000005").mul(rows.length + 1);
    }
  }
  if (closedNetPnl !== undefined) {
    const reconciled = new Decimal(decimal(closedNetPnl));
    if (reconciled.minus(net).abs().gt(roundingTolerance)) throw new Error("Closed net does not reconcile to the recorded fills.");
    net = reconciled;
  }
  return { closed, net, unresolved: Number(row.unresolved), drawdown: new Decimal(amount(row.drawdown, 0)) };
}

export async function buildValidation(folder: string, signal: AbortSignal) {
  const plan = object(await readResearchFile(join(folder, "validation-plan.json"), maximum));
  if (plan.version !== 1) throw new Error("Invalid validation plan version.");
  const planned = limited(plan.instruments, 8, scope);
  if (planned.length === 0 || new Set(planned).size !== planned.length) throw new Error("Invalid validation instrument list.");
  const sameScope = (value: unknown) => {
    const id = scope(value);
    if (!planned.includes(id)) throw new Error("Report instrument was outside the validation plan.");
    return id;
  };
  const historical = limited(plan.historical, 24, object);
  const shadow = limited(plan.shadow, 16, object);
  const rows = planned.flatMap((instrumentId) => GUARDED_RESEARCH_STRATEGIES.map((strategyId) => ({
    instrumentId, strategyId, version: "1" as const, interval: "1m" as const, heldOut: totals(), shadow: totals(), priorityScore: null as string | null,
  })));
  const ranges = new Map<string, [number, number][]>();
  const fingerprints = new Set<string>();
  const receipts: { instrumentId: BinanceInstrumentId; kind: "historical" | "shadow"; path: string; state: "complete" | "missing";
    fingerprint?: string; from?: number; through?: number }[] = [];
  const targets = new Set<string>();
  const shadowWindows: ShadowWindow[] = [];
  async function add(target: Record<string, unknown>, kind: "historical" | "shadow") {
    signal.throwIfAborted();
    const instrumentId = sameScope(target.instrumentId);
    const path = text(target.path, 1_000);
    const unique = `${kind}:${path}`;
    if (targets.has(unique)) throw new Error("Duplicate validation report reference.");
    targets.add(unique);
    let report = await optionalReport(join(folder, path));
    if (report && kind === "shadow" && target.source !== "operator-shadow") {
      const pointer = report;
      const name = text(pointer.report);
      if (pointer.instrumentId !== instrumentId || !/^shadow-report-\d{13}\.json$/.test(name)) throw new Error("Invalid shadow checkpoint.");
      report = await optionalReport(join(folder, path, "..", name));
      if (report?.datasetFingerprint !== pointer.datasetFingerprint) throw new Error("Shadow checkpoint differs from saved report.");
    }
    if (!report) { receipts.push({ instrumentId, kind, path, state: "missing" }); return; }
    if (report.version !== 1 || report.instrumentId !== instrumentId || report.interval !== "1m" ||
        report.evidenceClass !== (kind === "historical" ? "historical-depth-replay" : "isolated-forward-shadow-simulation")) {
      throw new Error("Unexpected validation report scope or evidence class.");
    }
    const from = time(kind === "historical" ? report.from : report.evaluationFrom);
    const through = time(kind === "historical" ? report.through : report.evaluationThrough);
    if (kind === "historical" && (from !== time(`${text(target.day, 10)}T00:00:00.000Z`) ||
        through !== from + archiveMinutes * 60_000 - 1)) throw new Error("Archive does not match the predeclared UTC window.");
    const fingerprint = hash(report.datasetFingerprint);
    if (kind === "shadow" && target.source === "operator-shadow") hash(report.tapeFingerprint);
    const key = `${instrumentId}/${kind}`;
    const periods = ranges.get(key) ?? [];
    if (through < from || fingerprints.has(fingerprint) || periods.some(([start, end]) => from <= end && through >= start)) {
      throw new Error("Validation reports overlap or reuse the same dataset.");
    }
    fingerprints.add(fingerprint);
    periods.push([from, through]);
    ranges.set(key, periods);
    const results = new Map<ResearchStrategyId, ReturnType<typeof bookedMetrics>>();
    for (const result of limited(report.results, 6, object)) {
      const id = strategy(result.strategy);
      if (results.has(id) || result.version !== "1") throw new Error("Duplicate or unsupported strategy version.");
      const simulated = kind === "shadow" ? object(result.shadow) : undefined;
      results.set(id, bookedMetrics(simulated?.metrics ?? result.heldOut, simulated?.fills ?? result.heldOutFills, simulated?.closedNetPnl));
    }
    if (results.size !== GUARDED_RESEARCH_STRATEGIES.length) throw new Error("Validation report is missing strategy results.");
    for (const row of rows.filter((item) => item.instrumentId === instrumentId)) {
      const next = results.get(row.strategyId)!;
      const current = kind === "historical" ? row.heldOut : row.shadow;
      current.windows++;
      current.closed += next.closed;
      current.net = next.net.plus(current.net).toFixed();
      current.unresolved += next.unresolved;
      current.worstDrawdown = Decimal.max(next.drawdown, current.worstDrawdown ?? 0).toFixed();
      current.expectancy = current.closed ? new Decimal(current.net).div(current.closed).toFixed(12) : null;
      if (kind === "shadow") shadowWindows.push({ instrumentId, strategyId: row.strategyId, from, through,
        closed: next.closed, net: next.net.toFixed() });
    }
    receipts.push({ instrumentId, kind, path, state: "complete", fingerprint, from, through });
  }
  for (const target of historical) await add(target, "historical");
  for (const target of shadow) await add(target, "shadow");
  for (const row of rows) {
    const evidence = row.heldOut;
    if (evidence.windows >= 2 && evidence.closed >= 10 && !evidence.unresolved && new Decimal(evidence.net).gt(0)) {
      row.priorityScore = new Decimal(evidence.net).div(evidence.closed).div(Decimal.max("0.01", evidence.worstDrawdown ?? 0)).toFixed(12);
    }
  }
  const complete = (kind: "historical" | "shadow") => receipts.filter((row) => row.kind === kind && row.state === "complete").length;
  rows.sort((left, right) => new Decimal(right.priorityScore ?? -1).cmp(left.priorityScore ?? -1));
  return { version: 1, asOf: Date.now(), windows: { complete: complete("historical"), planned: historical.length },
    shadowSessions: { complete: complete("shadow"), planned: shadow.length }, rows, receipts, shadowWindows };
}
