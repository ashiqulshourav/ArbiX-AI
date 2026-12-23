import { createHash } from "node:crypto";
import { Decimal } from "decimal.js";
import type { BinanceInstrumentId, ResearchStrategyId } from "@arbix/shared-types";
import { spotResearchReplay, type ShadowFill } from "./backtest.js";
import { amount, instrument, integer, limited, object, text } from "./research-input.js";
import { dataset, type readOperatorShadowTape } from "./shadow-session.js";
import { bookedMetrics } from "./validation-progress.js";

type Tape = Awaited<ReturnType<typeof readOperatorShadowTape>>;
const minute = 60_000;
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const idPattern = /^[a-f0-9]{64}$/;
const money = (value: unknown) => amount(value, -1_000_000);

function reconcileRoundTrips(fills: readonly ShadowFill[], tape: Tape, instrumentId: BinanceInstrumentId, strategy: ResearchStrategyId) {
  const cases = [];
  let entry: ShadowFill | undefined;
  let exits: ShadowFill[] = [];
  for (const fill of fills) {
    if (fill.action === "BUY") {
      if (entry) throw new Error("An open shadow round trip cannot receive a second entry.");
      entry = fill;
      exits = [];
      continue;
    }
    if (!entry) throw new Error("A shadow exit has no preceding entry.");
    exits.push(fill);
    if (!new Decimal(fill.remaining).isZero()) continue;
    const first = tape.bars.findIndex((bar) => bar.book.updateId === entry!.updateId);
    const last = tape.bars.findIndex((bar) => bar.book.updateId === fill.updateId);
    if (first < 1 || last <= first) throw new Error("Shadow round trip cannot be traced to its original books.");
    const observations = tape.bars.slice(first - 1, last + 1);
    const gaps = observations.slice(1).reduce((sum, bar, i) => sum + (bar.time - observations[i]!.time) / minute - 1, 0);
    const boundaries = observations.slice(1).filter((bar) => bar.newSession).length;
    const evidenceHash = fingerprint({ instrumentId, strategy, version: "1", interval: "1m", rules: tape.rules,
      prefix: tape.bars.slice(0, last + 1) });
    const blockers = ["Quote-valued buy fee model cannot establish guarded base-fee settlement.",
      "Minute snapshots cannot establish continuous protective observation or a durable paper fill."];
    if (gaps > 0 || boundaries > 0) blockers.push("Round trip crosses unsampled minutes or an operator session boundary.");
    cases.push({ id: fingerprint({ evidenceHash, entry: entry.updateId, exit: fill.updateId }),
      instrumentId, strategy, version: "1", interval: "1m", evidenceHash, entry, exits, closedAt: fill.at, gaps, boundaries,
      quantity: entry.quantity, net: [entry, ...exits].reduce((total, item) => total.plus(item.realizedDelta), new Decimal(0)).toFixed(),
      fees: [entry, ...exits].reduce((total, item) => total.plus(item.fee), new Decimal(0)).toFixed(),
      paperEvidenceEligible: false, blockers });
    entry = undefined;
    exits = [];
  }
  return cases;
}

export async function reconcileOperatorTape(tape: Tape, signal: AbortSignal) {
  const series = dataset(tape);
  const result = await spotResearchReplay(series, signal, { maximum: tape.rules.maximum, maximumNotional: tape.rules.rules.marketMaxNotional });
  const start = tape.bars[0]!;
  const through = tape.bars.at(-1)!;
  const cases = result.results.flatMap((row) => reconcileRoundTrips(row.shadow?.fills ?? [], tape, series.instrumentId, row.strategy));
  const closures = result.results.reduce((sum, row) => sum + (row.shadow?.metrics.trades ?? 0), 0);
  if (closures !== cases.length) throw new Error("Individual evidence does not reconcile to the closed trade total.");
  const samples = new Map<number, number>();
  for (const bar of tape.bars) samples.set(bar.sessionStartedAt, (samples.get(bar.sessionStartedAt) ?? 0) + 1);
  return { version: 1, evidenceClass: "isolated-forward-shadow-simulation", instrumentId: series.instrumentId, interval: series.interval,
    datasetFingerprint: series.fingerprint, tapeFingerprint: fingerprint(tape), observations: tape.bars.length,
    evaluationFrom: new Date(start.availableAt).toISOString(), evaluationThrough: new Date(through.availableAt).toISOString(),
    sessionSamples: [...samples].map(([startedAt, saved]) => ({ startedAt, saved })),
    cases, ...result,
    closedSummary: result.results.map((row) => ({
      strategy: row.strategy, ...bookedMetrics(row.shadow?.metrics, row.shadow?.fills, row.shadow?.closedNetPnl),
    })) };
}

export interface ForwardReviewDecision {
  caseId: string;
  evidenceHash: string;
  decision: "supporting-only" | "reject";
  reviewer: string;
  reason: string;
  at: number;
}

export function readForwardReviewLedger(value: unknown): ForwardReviewDecision[] {
  const ledger = object(value);
  if (ledger.version !== 1) throw new Error("Unknown evidence review schema.");
  const seen = new Set<string>();
  return limited(ledger.decisions, 1_000, (value) => {
    const row = object(value);
    const caseId = text(row.caseId, 64);
    const evidenceHash = text(row.evidenceHash, 64);
    if (!idPattern.test(caseId) || !idPattern.test(evidenceHash) || seen.has(caseId) ||
        (row.decision !== "supporting-only" && row.decision !== "reject")) throw new Error("Invalid or duplicate individual evidence decision.");
    seen.add(caseId);
    return { caseId, evidenceHash, decision: row.decision, reviewer: text(row.reviewer, 80),
      reason: text(row.reason, 500), at: integer(row.at, 1, 8.64e15) };
  });
}

export function reviewCases(report: ReturnType<typeof object>, decisions: readonly ForwardReviewDecision[]) {
  if (report.version !== 1 || report.evidenceClass !== "isolated-forward-shadow-simulation" ||
      report.interval !== "1m") throw new Error("Expected an isolated forward shadow report.");
  const id = instrument(report.instrumentId);
  return limited(report.cases, 360, (input) => {
    const item = object(input);
    const caseId = text(item.id, 64);
    const evidenceHash = text(item.evidenceHash, 64);
    if (!idPattern.test(caseId) || !idPattern.test(evidenceHash) || item.instrumentId !== id || item.paperEvidenceEligible !== false) {
      throw new Error("Invalid isolated shadow case.");
    }
    const review = decisions.find((row) => row.caseId === caseId);
    if (review && review.evidenceHash !== evidenceHash) throw new Error("The reviewed evidence fingerprint differs from the saved case.");
    return { ...item, id: caseId, evidenceHash, net: money(item.net), review: review ?? null, paperEvidenceEligible: false as const };
  });
}
