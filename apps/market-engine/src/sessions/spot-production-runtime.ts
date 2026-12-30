import { createHash, createSecretKey } from "node:crypto";
import type { ResearchSignal } from "@arbix/shared-types";
import type { EngineDatabase } from "../persistence/database.js";
import type { ResearchWorkspace } from "../research/research-workspace.js";
import { paperDecisionTimeline, type PaperDecisionCapture } from "../portfolio/paper-decision-timeline.js";
import { paperAdmissionJournal } from "../portfolio/paper-admission-journal.js";
import { BinanceExecutionAdapter, type BinanceExecutionIntent } from "./binance-execution.js";
import { type BinanceCredentialProvider, binanceSpotProductionRest } from "./binance-private-rest.js";
import { createSpotProductionAccount } from "./spot-production-account.js";
import { requireSpotProductionOrders, spotProductionReference } from "./spot-production-lock.js";
import { decimal, floorGrid, spotOrderMarket } from "./spot-testnet-market.js";

type Research = Pick<ResearchWorkspace, "screen" | "shortlist" | "approvedSpot" | "snapshot">;
type Execution = Pick<BinanceExecutionAdapter, "submit" | "reconcileStartup" | "enableTrading" | "disableTrading" | "shutdown" | "connectionLost">;
type LiveApproval = (signal: ResearchSignal, now: number) => boolean;
const maxDecisionAge = 15_000;
const protectionRecheckMs = 30_000;

/** Consume only secrets provisioned to this process by a separately approved local launcher or vault. */
export function takeSpotProductionCredential(environment: NodeJS.ProcessEnv, authorized: () => boolean): BinanceCredentialProvider {
  const apiKey = environment.ARBIX_SPOT_PRODUCTION_API_KEY;
  const secret = environment.ARBIX_SPOT_PRODUCTION_API_SECRET;
  delete environment.ARBIX_SPOT_PRODUCTION_API_KEY;
  delete environment.ARBIX_SPOT_PRODUCTION_API_SECRET;
  const signingKey = secret && authorized() ? createSecretKey(secret, "utf8") : undefined;
  return { async resolve(reference, product, signal) {
    signal.throwIfAborted();
    if (!authorized() || reference !== spotProductionReference || product !== "spot" || !apiKey || !signingKey) {
      throw new Error("Local Spot Production credential access is unavailable.");
    }
    return { apiKey, signingKey };
  } };
}

function currentDecision(research: Research, now: number, approved: LiveApproval) {
  const shortlist = new Set(research.shortlist("spot", now));
  const signal = research.snapshot(false).screen?.signals.find((candidate) =>
    candidate.instrumentId.startsWith("binance:spot:") && shortlist.has(candidate.instrumentId) &&
    candidate.side === "BUY" && candidate.decision === "conditional" &&
    candidate.analysis?.source === "recorded" && !!candidate.entry && !!candidate.stop && !!candidate.target &&
    candidate.confirmedAt !== null && candidate.confirmedAt <= candidate.at &&
    now >= candidate.at && now - candidate.at <= maxDecisionAge && (candidate.expiresAt ?? 0) > now &&
    approved(candidate, now) && research.approvedSpot(candidate.instrumentId, now).some((reviewed) =>
      reviewed.strategy === candidate.strategyId && reviewed.interval === candidate.interval && reviewed.confirmedAt === candidate.confirmedAt));
  return signal;
}

function sameDecision(reviewed: ResearchSignal, latest: ResearchSignal | undefined) {
  return !!latest && latest.instrumentId === reviewed.instrumentId && latest.confirmedAt === reviewed.confirmedAt &&
    latest.strategyId === reviewed.strategyId && latest.version === reviewed.version && latest.interval === reviewed.interval &&
    latest.entry === reviewed.entry && latest.stop === reviewed.stop && latest.target === reviewed.target;
}

/** Run from the existing continuous screening cadence. There is one outstanding tick and no session deadline. */
export function spotProductionCycle(research: Research, execution: Execution, approved: LiveApproval,
  formIntent: (signal: ResearchSignal, abort: AbortSignal) => Promise<BinanceExecutionIntent | null>,
  report: (item: PaperDecisionCapture) => void, now = Date.now,
  verifyProtection?: (signal: AbortSignal) => Promise<boolean>) {
  let enabled = false;
  let reconciling = false;
  let stopping = false;
  let closed = false;
  let active: Promise<void> | undefined;
  let lastProtectionCheck = -Infinity;
  let controller = new AbortController();
  const disable = () => { enabled = false; execution.disableTrading(); };
  async function reconcile() {
    if (closed || stopping || active || reconciling) throw new Error("A Spot Production operation is in progress.");
    disable();
    reconciling = true;
    try {
      const state = await execution.reconcileStartup();
      report({ kind: "session", at: now(), summary: "Spot Production reconciliation.", detail: { state } });
      return state;
    } finally { reconciling = false; }
  }
  return {
    reconcile,
    enable() {
      if (closed || stopping || active || reconciling) throw new Error("Spot Production cannot enable during another operation.");
      execution.enableTrading();
      controller = new AbortController();
      enabled = true;
    },
    disable,
    disconnect() { enabled = false; controller.abort(); execution.connectionLost(); },
    tick() {
      if (!enabled || stopping || closed || reconciling) return Promise.resolve();
      if (active) return active;
      const signal = controller.signal;
      return active = (async () => {
        if (verifyProtection && now() - lastProtectionCheck >= protectionRecheckMs) {
          const at = now();
          if (!await verifyProtection(signal)) {
            disable();
            report({ kind: "connectivity", at, summary: "Spot Production protection needs reconciliation.", detail: null });
            return;
          }
          lastProtectionCheck = at;
        }
        if (!enabled || signal.aborted) return;
        await research.screen();
        if (!enabled || signal.aborted) return;
        const decision = currentDecision(research, now(), approved);
        if (!decision) return;
        const intent = await formIntent(decision, signal);
        const at = now();
        const latest = currentDecision(research, at, approved);
        if (!enabled || signal.aborted || !intent || intent.product !== "spot" || intent.side !== "BUY" ||
            `binance:spot:${intent.symbol}` !== decision.instrumentId ||
            !sameDecision(decision, latest)) return;
        const outcome = await execution.submit(intent);
        report({ kind: "admission", at, instrument: decision.instrumentId, strategy: `${decision.strategyId}@${decision.version}`,
          timeframe: decision.interval, summary: "Spot Production native order outcome.", detail: { status: outcome.status, intentId: intent.id } });
        if (outcome.status === "RECOVERY_REQUIRED") disable();
      })().catch(() => {
        enabled = false;
        execution.connectionLost();
        report({ kind: "connectivity", at: now(), summary: "Spot Production entries paused for reconciliation.", detail: null });
      }).finally(() => { active = undefined; });
    },
    async shutdown() {
      if (closed || stopping || reconciling) throw new Error("A Spot Production operation is in progress.");
      stopping = true;
      try {
        disable();
        await active; // Allow protection already in progress to finish. Accepted orders stay on Binance.
        execution.shutdown();
        closed = true;
      } finally { stopping = false; }
    },
  };
}

/** Assembly for a reviewed release. The build gate is checked before credentials, storage or exchange access. */
export function buildSpotProductionRuntime(options: {
  openStorage: () => EngineDatabase;
  localCredentials: () => BinanceCredentialProvider;
  authorizeAccountReads: () => boolean;
  research: Research;
  allowLiveStrategy: LiveApproval;
  allocationPerEntry: (signal: ResearchSignal) => string;
  crossProductRisk: Parameters<typeof createSpotProductionAccount>[3];
  entryLimits?: ConstructorParameters<typeof BinanceExecutionAdapter>[4];
}) {
  requireSpotProductionOrders();
  const storage = options.openStorage();
  try {
    const market = (symbol: string, signal: AbortSignal) => spotOrderMarket(fetch, "production", symbol).snapshot(signal);
    const request = binanceSpotProductionRest(options.localCredentials(), options.authorizeAccountReads);
    let review: { id: string; signal: ResearchSignal } | undefined;
    const account = createSpotProductionAccount(storage, request, market, (intent) => {
      const policy = options.crossProductRisk(intent);
      const decision = currentDecision(options.research, Date.now(), options.allowLiveStrategy);
      return { ...policy, allowed: policy.allowed && review?.id === intent.id && sameDecision(review.signal, decision) };
    });
    const execution = new BinanceExecutionAdapter(account.journal, account.transport, spotProductionReference, Date.now, options.entryLimits);
    const startedAt = Date.now();
    paperAdmissionJournal(storage);
    const timeline = paperDecisionTimeline(storage, undefined, undefined, () => startedAt);
    let protectionIndex = 0;
    const cycle = spotProductionCycle(options.research, execution, options.allowLiveStrategy, async (decision, signal) => {
      const symbol = decision.instrumentId.split(":")[2]!;
      const view = await market(symbol, AbortSignal.any([signal, AbortSignal.timeout(5_000)]));
      const limit = floorGrid(decimal(decision.entry), view.tick);
      if (limit.isZero() || view.ask.gt(limit)) return null;
      const quantity = floorGrid(decimal(options.allocationPerEntry(decision)).div(limit), view.step);
      if (quantity.lt(view.minimum)) return null;
      const id = createHash("sha256").update(JSON.stringify([decision.instrumentId, decision.interval, decision.strategyId,
        decision.version, decision.confirmedAt])).digest("hex").slice(0, 24);
      if (account.journal.get(id)) return null;
      review = { id, signal: decision };
      return { id, product: "spot", side: "BUY", symbol, quantity: quantity.toFixed(), limit: limit.toFixed(),
        stop: floorGrid(decimal(decision.stop), view.tick).toFixed(), target: floorGrid(decimal(decision.target), view.tick).toFixed() };
    }, (item) => timeline.record([item]), Date.now, async (signal) => {
      const open = account.journal.open();
      if (!open.length) return true;
      const index = protectionIndex % open.length;
      protectionIndex = index + 1;
      const { intent } = open[index]!;
      signal.throwIfAborted();
      const receipt = await execution.reconcile(intent.id);
      if (receipt.status === "RECOVERY_REQUIRED") return false;
      if (receipt.status === "FLAT") timeline.record([{ kind: "exit", at: Date.now(), instrument: `binance:spot:${intent.symbol}`,
        summary: "Spot Production reconciled a native exit.", detail: { intentId: intent.id, settlement: account.settlement(intent.id) } }]);
      return true;
    });
    return { ...cycle, timeline: timeline.page, async shutdown() { await cycle.shutdown(); storage.close(); } };
  } catch (error) { storage.close(); throw error; }
}
