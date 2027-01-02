import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openSpotPaperDatabase } from "../spot/spot-paper-ledger.js";
import { openFuturesPaperDatabase } from "../futures/futures-paper-ledger.js";
import { paperAdmissionJournal } from "./paper-admission-journal.js";
import { paperDecisionTimeline } from "./paper-decision-timeline.js";
import { recordProfitDecision } from "./paper-profit-management.js";
import { buildApiApp } from "../api/app.js";

const first = Date.UTC(2026, 11, 30, 13);
const cleanup: (() => void)[] = [];
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close(); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "arbix-paper-timeline-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const spot = openSpotPaperDatabase(join(dir, "spot.sqlite"), "integrated");
  const futures = openFuturesPaperDatabase(join(dir, "futures.sqlite"), true);
  cleanup.push(() => { spot.close(); futures.close(); });
  const journal = paperAdmissionJournal(futures);
  const timeline = paperDecisionTimeline(futures, spot, futures, () => first);
  return { spot, futures, journal, timeline };
}

it("keeps distinct experimental interval admissions at a shared confirmation and deduplicates retries", () => {
  const { journal, futures } = fixture();
  for (const signalId of ["a/1m", "a/3m", "a/1m"]) journal.record({ product:"spot", signalId,
    instrument:"binance:spot:ETHUSDT", strategy:"research:breakout@1", confirmation:first, at:first+1,
    reason:"drift", detail:()=>({}) });
  expect(paperAdmissionJournal(futures).recent().map(r=>r.signalId)).toEqual(["a/3m","a/1m"]);
});

it("combines recorded decisions, exact admission reasons and preserved fills with independent filters", async () => {
  const { spot, futures, timeline, journal } = fixture();
  const instrument = "binance:spot:PUMPUSDT";
  spot.connection.prepare("INSERT INTO spot_positions VALUES (1, 'PUMP/USDT', 0, ?)").run(JSON.stringify({
    strategyId: "research:trend-following@1", researchInterval: "15m", realized: "-0.12", exitedAt: first + 2, entryPrice: "1.1",
  }));
  spot.connection.prepare("INSERT INTO spot_fills VALUES (1,1,'sell',?,5,'receipt','2','2','USDT','0.02','0.02','hard stop-loss')").run(first + 2);
  spot.connection.prepare("INSERT INTO spot_research_fill_receipts VALUES (1,?)").run(JSON.stringify({ bookObservedAt: first + 1, source: "websocket" }));
  futures.connection.prepare("INSERT INTO futures_positions VALUES (1,'fixture','SOLUSDT',0,?)").run(JSON.stringify({ strategy: "research:smc@1" }));
  futures.connection.prepare("INSERT INTO futures_receipts VALUES ('reduce:1:6',?,'exit',1,'0.01','-0.03','0.01','100','-0.04',?)")
    .run(first + 3, JSON.stringify({ reason: "operator recovery", decisionSession: first, timeframe: "15m" }));
  journal.record({ product: "spot", instrument, strategy: "research:trend-following@1", confirmation: first, at: first + 1,
    reason: "No funded legal size.", session: first, detail: () => ({ interval: "15m" }) });
  const observation = { kind: "strategy" as const, at: first, instrument, strategy: "trend-following@1", timeframe: "15m" as const,
    summary: "abstain: no confirmed setup", detail: { structure: [], direction: "up" }, repeatKey: "same signal" };
  timeline.record([observation, observation, { kind: "screen", at: first, scope: [instrument], summary: "One instrument screened.", detail: null }]);
  expect(timeline.page({ date: "2026-12-30", instrument: "PUMPUSDT" }).rows.map(({ kind }) => kind)).toEqual(["exit", "admission", "screen", "strategy"]);
  expect(timeline.page({ strategy: "trend-following", timeframe: "15m", session: String(first) }).rows.map(({ kind }) => kind)).toEqual(["admission", "strategy"]);
  expect(timeline.page({ session: "unknown" }).rows[0]).toMatchObject({ kind: "exit", summary: "hard stop-loss", session: null,
    detail: { price: "1", depthSource: "websocket", settledPositionNet: "-0.12" } });
  expect(timeline.page({ instrument: "SOLUSDT" }).rows[0]).toMatchObject({ kind: "exit", session: first,
    summary: "operator recovery", detail: { settledPositionNet: "-0.04" } });
  const app = buildApiApp(undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, timeline.page);
  try {
    expect((await app.inject({ url: "/terminal/decision-timeline", headers: { host: "outside.test" } })).statusCode).toBe(403);
    expect((await app.inject({ url: "/terminal/decision-timeline?date=2026-02-30", headers: { host: "127.0.0.1" } })).statusCode).toBe(400);
    expect((await app.inject({ url: "/terminal/decision-timeline?instrument=PUMPUSDT", headers: { host: "127.0.0.1" } })).json().rows).toHaveLength(4);
  } finally { await app.close(); }
});

it("bounds captured timeline rows and paginates equal observation times without losing later rows", () => {
  const { futures, timeline } = fixture();
  timeline.record(Array.from({ length: 1026 }, (_, index) => ({ kind: "screen" as const, at: first,
    summary: `Screen ${index}`, detail: null, repeatKey: index })));
  expect(futures.connection.prepare("SELECT count(*) FROM paper_decision_timeline").pluck().get()).toBe(1024);
  const page = timeline.page({});
  expect(page.rows).toHaveLength(24);
  expect(page.next).not.toBeNull();
  expect(timeline.page({ before: page.next! }).rows.every((row) => !page.rows.some(({ key }) => key === row.key))).toBe(true);
});

it("retains deduplicated pre-admission outcomes separately from routine observations", () => {
  const { futures, timeline } = fixture();
  const outcome = { kind: "pre-admission" as const, at: first - 1, instrument: "binance:usdm:HOMEUSDT", timeframe: "15m" as const,
    summary: "Futures SHORT expired before executor selection.", detail: { side: "SHORT", outcome: "expired" } };
  timeline.record([outcome, outcome]);
  timeline.record(Array.from({ length: 1026 }, (_, index) => ({ kind: "screen" as const, at: first,
    summary: `Screen ${index}`, detail: null, repeatKey: index })));
  expect(futures.connection.prepare("SELECT count(*) FROM paper_decision_timeline").pluck().get()).toBe(1025);
  expect(timeline.page({ instrument: "HOMEUSDT" }).rows).toMatchObject([{ kind: "pre-admission", detail: outcome.detail }]);
});

it("persists unique session IDs at equal timestamps and reports each position once from settled fills", () => {
  const { spot, futures } = fixture();
  const one = "9db5b4b5-3e5f-4138-af55-ae1567590ee1";
  const two = "9db5b4b5-3e5f-4138-af55-ae1567590ee2";
  let id = one;
  const timeline = paperDecisionTimeline(futures, spot, futures, () => first, () => id);
  const event = { kind: "session" as const, at: first, summary: "Paper entry session opened.", detail: null };
  for (const sessionId of [one, two]) {
    id = sessionId;
    timeline.register({ id, startedAt: first, mode: "paper" });
    timeline.record([event, event]);
  }
  const addPosition = spot.connection.prepare("INSERT INTO spot_positions VALUES (?, 'ETH/USDT', 0, ?)");
  const fill = spot.connection.prepare("INSERT INTO spot_fills VALUES (?,?, 'sell',?,?, 'fixture','0.1','10','USDT','0','0',?)");
  const proof = spot.connection.prepare("INSERT INTO spot_research_fill_receipts VALUES (?,?)");
  for (const [positionId, at, net, reason] of [[1, first + 2, "1", "take-profit"], [2, first + 3, "-0.6", "session drain"],
    [3, first + 4, "-0.2", "operator recovery"]] as const) {
    addPosition.run(positionId, JSON.stringify({ strategyId: "research:smc@1", realized: net, exitedAt: at, researchInterval: "15m" }));
    if (positionId === 1) {
      fill.run(1, 1, first + 1, 1, "take-profit");
      proof.run(1, JSON.stringify({ decisionSession: first, decisionSessionId: two, partial: true }));
    }
    fill.run(positionId + 1, positionId, at, positionId + 1, reason);
    proof.run(positionId + 1, JSON.stringify({ decisionSession: first, decisionSessionId: two }));
  }
  const reopened = paperDecisionTimeline(futures, spot, futures, () => null);
  expect(reopened.page({ session: one }).rows).toMatchObject([{ sessionId: one, kind: "session" }]);
  const comparison = paperDecisionTimeline(futures, spot, futures, () => null, () => null, "1.0");
  expect(comparison.page({ session: two }).settlements?.rows).toMatchObject([
    { variant: "Liquidity sweep BUY RR 1.0", sampleSize: 3, wins: 1, losses: 2, net: "0.2" }
  ]);
  const variant = paperDecisionTimeline(futures,spot,futures,()=>null,()=>null,"1.0","asitt");
  expect(variant.page({session:two}).settlements?.rows).toMatchObject([{variant:"Liquidity sweep BUY RR 1.0 / ATR-Signal",sampleSize:3,net:"0.2"}]);
  const result = reopened.page({ session: two });
  expect(result.sessionIdentities?.map(({ id }) => id)).toEqual([two, one]);
  expect(result.rows.filter(({ kind }) => kind === "exit").map(({ exitCategory }) => exitCategory))
    .toEqual(["operator-recovery", "session-drain", "take-profit", "take-profit"]);
  expect(result.settlements?.rows).toEqual([{ product: "spot", strategy: "smc@1", sampleSize: 3, net: "0.2",
    expectancy: "0.066666666666666666667", drawdown: "0.8" }]);
});

it("projects durable profit-management reasons and session filters without duplicating a partial exit", () => {
  const { spot, futures, timeline } = fixture();
  const sessionId = "9db5b4b5-3e5f-4138-af55-ae1567590ee3";
  const scope = { decisionSession: first, decisionSessionId: sessionId };
  timeline.register({ id: sessionId, startedAt: first, mode: "guarded-research" });
  spot.connection.prepare("INSERT INTO spot_positions VALUES(1,'BTC/USDT',1,?)")
    .run(JSON.stringify({ strategyId: "research:smc@1", researchInterval: "15m", stopLoss: "104", takeProfit: "112" }));
  futures.connection.prepare("INSERT INTO futures_positions VALUES(1,'test','SOLUSDT',1,?)")
    .run(JSON.stringify({ strategy: "research:breakout@1", researchInterval: "15m" }));
  recordProfitDecision(spot.connection, 1, { ...scope, at: first + 1, kind: "partial", detail: { filled: "0.07" } });
  spot.connection.prepare("INSERT INTO spot_fills VALUES(1,1,'sell',?,5,'receipt','0.07','7.35','USDT','0.00735','0.00735','partial take-profit')")
    .run(first + 1);
  spot.connection.prepare("INSERT INTO spot_research_fill_receipts VALUES(1,?)").run(JSON.stringify(scope));
  recordProfitDecision(futures.connection, 1, { ...scope, at: first + 2, kind: "breakeven", detail: { from: "98", to: "101" } });
  for (let i = 0; i < 24; ++i) recordProfitDecision(spot.connection, 1,
    { ...scope, at: first + 3, kind: "trailing", detail: { from: String(101 + i), to: String(102 + i) } });
  const top = timeline.page({ session: sessionId });
  expect(top.rows).toHaveLength(24);
  expect(top.rows[0]).toMatchObject({ sessionId, kind: "continuation", summary: "Trailing protection tightened",
    detail: { positionId: 1, managementDecision: "trailing" } });
  const next = timeline.page({ session: sessionId, before: top.next! });
  expect(next.rows.map(({ summary }) => summary)).toEqual(["Fee-aware breakeven protection tightened", "partial take-profit"]);
  expect(next.settlements?.rows).toEqual([]);
});
