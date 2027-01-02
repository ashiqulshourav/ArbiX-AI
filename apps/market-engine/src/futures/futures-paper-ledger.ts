import { Decimal } from "decimal.js";
import { TERMINAL_PAGE_SIZE, type TerminalDailyActivity, type TerminalPaperOverview, type TerminalPaperFillPage } from "@arbix/shared-types";
import { fillPage, paperPerformance, performanceDayKey } from "../portfolio/paper-performance.js";
import { EngineDatabase } from "../persistence/database.js";
import { expandedResearchCapital, validateMaximumSafetyCapitalLimit, validatePaperResearchCapital } from "../portfolio/paper-capital-limit.js";
import { auditPaperCapitalContribution, createPaperCapitalAudit, recordPaperCapitalContribution } from "../portfolio/paper-capital-contribution.js";
import { futuresTakerFee, usableFuturesFee } from "../config/futures-fees.js";
import { closePnl, paperAmount, positionCollateral, sideSign, type FundingReceipt, type FuturesFill, type FuturesPosition } from "./futures-paper-model.js";
import { createProfitAudit, partialProfitReason, recordProfitDecision, verifyProfitState,
  type PositionStructureReview, type ProfitDecision, type ProfitDecisionSession } from "../portfolio/paper-profit-management.js";

const applicationId = 1_095_918_170;
const guardedApplicationId = 1_095_918_173;
export function openFuturesPaperDatabase(path: string, guardedResearch = false) {
  const id = guardedResearch ? guardedApplicationId : applicationId;
  return new EngineDatabase({ path, schema: { applicationId: id, migrations: [{
    version: 1, name: "isolated_futures_paper", up(db) {
      db.pragma(`application_id = ${id}`);
      db.exec(`
        CREATE TABLE futures_account (id INTEGER PRIMARY KEY CHECK(id = 1), payload TEXT NOT NULL CHECK(json_valid(payload))) STRICT;
        CREATE TABLE futures_positions (
          id INTEGER PRIMARY KEY, plan TEXT NOT NULL UNIQUE, symbol TEXT NOT NULL, open INTEGER NOT NULL CHECK(open IN (0,1)),
          payload TEXT NOT NULL CHECK(json_valid(payload))
        ) STRICT;
        CREATE UNIQUE INDEX futures_one_open_instrument ON futures_positions(symbol) WHERE open = 1;
        CREATE TABLE futures_receipts (
          key TEXT PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('entry','exit','liquidation','funding')),
          position_id INTEGER NOT NULL REFERENCES futures_positions(id), quantity TEXT NOT NULL, net TEXT NOT NULL,
          fee TEXT NOT NULL, price TEXT NOT NULL, closed_pnl TEXT, evidence TEXT
        ) STRICT;
        CREATE INDEX futures_receipt_time ON futures_receipts(at);
        CREATE INDEX futures_receipt_position ON futures_receipts(position_id, at);
      `);
    },
  }, { version: 2, name: "futures_profit_decisions", up: createProfitAudit },
  { version: 3, name: "futures_capital_contributions", up: createPaperCapitalAudit }] } });
}

interface Account {
  budget: string;
  wallet: string;
  realized: string;
  fees: string;
  funding: string;
  control: "stopped" | "armed" | "latched";
}
type Receipt = {
  key: string; at: number; kind: "entry" | "exit" | "liquidation" | "funding";
  quantity: string; net: string; fee: string; price: string; closedPnl?: string; evidence?: string;
};

export class FuturesPaperLedger {
  private readonly guardedResearch: boolean;
  constructor(readonly database: EngineDatabase, budget: string, private readonly expanded = false) {
    const verified = (expanded ? validatePaperResearchCapital : validateMaximumSafetyCapitalLimit)(budget).toFixed();
    this.guardedResearch = this.db.pragma("application_id", { simple: true }) === guardedApplicationId;
    if (expanded && (!this.guardedResearch || verified !== expandedResearchCapital.wallet)) throw new Error("Expanded Futures paper requires an isolated 100 USDT wallet.");
    if (!expanded && this.guardedResearch && verified !== "20") throw new Error("Guarded Futures ledger requires exactly 20 USDT.");
    const initial: Account = { budget: verified, wallet: verified, realized: "0", fees: "0", funding: "0", control: "stopped" };
    this.db.prepare("INSERT OR IGNORE INTO futures_account VALUES(1, ?)").run(JSON.stringify(initial));
    const state = this.account();
    if (state.budget !== verified || !["stopped", "armed", "latched"].includes(state.control) ||
        !paperAmount(state.budget).plus(paperAmount(state.realized)).eq(paperAmount(state.wallet)) || paperAmount(state.wallet).lt(0) ||
        paperAmount(state.fees).lt(0)) throw new Error("Futures ledger balance, budget or lifecycle is inconsistent.");
    paperAmount(state.funding);
    auditPaperCapitalContribution(this.db, verified);
    this.reconcileReceipts(state);
    let reserved = new Decimal(0);
    for (const position of this.openPositions()) {
      this.verifyResearch(position);
      if (paperAmount(position.quantity).lte(0) || paperAmount(position.initialMargin).lte(0) ||
          paperAmount(position.exitReserve).lt(0) || position.closedAt !== null ||
          position.decision.audit.stopProtectionId !== position.planId || !this.validProtection(position) ||
          !Number.isSafeInteger(position.nextFundingAt) || position.nextFundingAt <= position.enteredAt ||
          position.instrumentId !== `binance:usdm:${position.symbol}` ||
          position.terms.feeEvidence !== undefined && (!usableFuturesFee(position.terms.feeEvidence, position.symbol, position.enteredAt) ||
            position.terms.fee !== position.terms.feeEvidence.taker) ||
          !["LONG", "SHORT"].includes(position.side)) {
        throw new Error("Futures ledger position or durable protection is inconsistent.");
      }
      reserved = reserved.plus(positionCollateral(position)).plus(position.exitReserve);
    }
    if (reserved.gt(state.wallet)) throw new Error("Futures ledger reservations exceed the wallet.");
  }

  private validProtection(position: FuturesPosition): boolean {
    const direction = sideSign(position.side), original = position.decision.audit.stopPrice;
    if (position.forwardRisk !== undefined) {
      const stress = paperAmount(position.forwardRisk?.stressBps);
      const funding = paperAmount(position.forwardRisk?.fundingRate);
      if (stress.lte(0) || stress.gt(500) || funding.lt(0) || funding.gt("0.1")) return false;
    }
    return paperAmount(original).minus(position.entry).mul(direction).lt(0) &&
      paperAmount(position.takeProfit).minus(position.stop).mul(direction).gt(0) &&
      paperAmount(position.takeProfit).minus(position.entry).mul(direction).gt(0) &&
      (position.trailing ? !!position.research && Number.isSafeInteger(position.trailing.at) && position.trailing.at >= position.enteredAt &&
        paperAmount(position.stop).minus(original).mul(direction).gt(0) : position.stop === original);
  }

  private reconcileReceipts(state: Account): void {
    type Totals = { quantity: Decimal; entry: boolean; net: Decimal; fees: Decimal; fundingAt: number | null;
      initialQuantity: Decimal; entryFee: Decimal; partialAt?: number };
    const totals = new Map<number, Totals>();
    let realized = new Decimal(0), fees = new Decimal(0), funding = new Decimal(0);
    const evidence = this.guardedResearch ? "evidence" : "NULL AS evidence";
    for (const row of this.db.prepare(`SELECT r.position_id,r.at,r.kind,r.quantity,r.net,r.fee,${evidence},
      CASE WHEN r.kind='exit' AND json_valid(r.evidence) THEN json_extract(r.evidence, '$.reason') END AS reason
      FROM futures_receipts r
      ORDER BY r.rowid`).iterate() as Iterable<{ position_id: number; at: number; kind: Receipt["kind"]; quantity: string;
        net: string; fee: string; evidence: string | null; reason: string | null }>) {
      if (row.kind !== "funding") this.verifyDepthEvidence(row.evidence, row.at);
      const sum = totals.get(row.position_id) ?? { quantity: new Decimal(0), entry: false,
        net: new Decimal(0), fees: new Decimal(0), fundingAt: null, initialQuantity: new Decimal(0), entryFee: new Decimal(0) };
      const quantity = paperAmount(row.quantity);
      const net = paperAmount(row.net);
      const fee = paperAmount(row.fee);
      if (quantity.lte(0) || fee.lt(0) || (row.kind === "entry") === sum.entry) {
        throw new Error("Futures receipt ordering does not reconcile.");
      }
      if (row.kind === "entry") { sum.quantity = sum.initialQuantity = quantity; sum.entryFee = fee; }
      else if (row.kind !== "funding") sum.quantity = sum.quantity.minus(quantity);
      else {
        if (sum.fundingAt !== null && row.at <= sum.fundingAt) throw new Error("Futures funding is out of sequence.");
        sum.fundingAt = row.at;
        funding = funding.plus(net);
      }
      if (sum.quantity.lt(0)) throw new Error("Futures receipts exceed the position quantity.");
      if (row.reason === partialProfitReason) {
        if (sum.partialAt !== undefined || quantity.gt(sum.initialQuantity.div(2))) throw new Error("Futures profit slice does not reconcile.");
        sum.partialAt = row.at;
      }
      sum.entry = true;
      sum.net = sum.net.plus(net);
      sum.fees = sum.fees.plus(fee);
      totals.set(row.position_id, sum);
      realized = realized.plus(net);
      fees = fees.plus(fee);
    }
    for (const row of this.db.prepare("SELECT id,payload,open FROM futures_positions").iterate() as Iterable<{ id: number; payload: string; open: number }>) {
      const position = this.unpack(row);
      this.verifyResearch(position);
      const sum = totals.get(row.id);
      if (!sum || !sum.quantity.eq(position.quantity) || !sum.net.eq(position.realized) || !sum.fees.eq(position.fees) ||
          !!row.open !== sum.quantity.gt(0) || (position.closedAt === null) !== !!row.open ||
          sum.fundingAt !== null && position.nextFundingAt !== sum.fundingAt + position.terms.fundingIntervalMs) {
        throw new Error("Futures receipts and persisted position disagree.");
      }
      if (position.profit) verifyProfitState(position.profit, { entry: position.entry, stop: position.stop, sign: sideSign(position.side),
        initialQuantity: sum.initialQuantity, entryFee: sum.entryFee, enteredAt: position.enteredAt, partialAt: sum.partialAt });
      totals.delete(row.id);
    }
    if (totals.size || !realized.eq(state.realized) || !fees.eq(state.fees) || !funding.eq(state.funding)) {
      throw new Error("Futures receipts and persisted wallet disagree.");
    }
  }

  private get db() { return this.database.connection; }

  capitalContribution() { return auditPaperCapitalContribution(this.db, this.account().budget); }

  expandReconciledResearchWallet(at: number, migrationId: string): void {
    this.db.transaction(() => {
      const state = this.account();
      if (!this.guardedResearch || state.budget !== "20" || state.control !== "stopped" || this.openCount) {
        throw new Error("Futures expansion requires the original 20 USDT research wallet stopped, flat and reconciled.");
      }
      this.writeAccount({ ...state, budget: expandedResearchCapital.wallet,
        wallet: paperAmount(state.wallet).plus(expandedResearchCapital.contribution).toFixed() });
      recordPaperCapitalContribution(this.db, at, migrationId);
    }).immediate();
  }
  private unpack(row: { id: number; payload: string }): FuturesPosition {
    return { ...JSON.parse(row.payload) as FuturesPosition, id: row.id };
  }

  account(): Account {
    const row = this.db.prepare("SELECT payload FROM futures_account WHERE id=1").get() as { payload: string };
    return JSON.parse(row.payload) as Account;
  }

  saveControl(control: Account["control"]): void {
    this.writeAccount({ ...this.account(), control });
  }

  get count(): number {
    return (this.db.prepare("SELECT count(*) AS total FROM futures_positions").get() as { total: number }).total;
  }

  get openCount(): number {
    return (this.db.prepare("SELECT count(*) AS total FROM futures_positions WHERE open=1").get() as { total: number }).total;
  }

  *openPositions(): Iterable<FuturesPosition> {
    for (const row of this.db.prepare("SELECT id,payload FROM futures_positions WHERE open=1 ORDER BY id").iterate() as Iterable<{ id: number; payload: string }>) {
      yield this.unpack(row);
    }
  }

  position(id: number): FuturesPosition | undefined {
    const row = this.db.prepare("SELECT id,payload FROM futures_positions WHERE id=?").get(id) as { id: number; payload: string } | undefined;
    return row && this.unpack(row);
  }

  page(offset: number, limit: number): FuturesPosition[] {
    return (this.db.prepare("SELECT id,payload FROM futures_positions ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(limit, offset) as { id: number; payload: string }[]).map((row) => this.unpack(row));
  }

  consumed(id: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM futures_positions WHERE plan=?").get(id);
  }

  reduced(id: number, revision: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM futures_receipts WHERE key=?").get(`reduce:${id}:${revision}`);
  }

  exitMarkers(id: number, limit: number) {
    return (this.db.prepare("SELECT at,price FROM futures_receipts WHERE position_id=? AND kind IN ('exit','liquidation') ORDER BY at DESC LIMIT ?")
      .all(id, limit) as { at: number; price: string }[]).map((row) => ({ kind: "exit" as const, time: row.at, price: row.price }));
  }

  private writeAccount(account: Account) {
    this.db.prepare("UPDATE futures_account SET payload=? WHERE id=1").run(JSON.stringify(account));
  }

  private writeReceipt(position: number, receipt: Receipt) {
    this.db.prepare("INSERT INTO futures_receipts VALUES(?,?,?,?,?,?,?,?,?,?)").run(receipt.key, receipt.at, receipt.kind, position,
      receipt.quantity, receipt.net, receipt.fee, receipt.price, receipt.closedPnl ?? null, receipt.evidence ?? null);
  }

  private accountDelta(account: Account, net: Decimal, fee: Decimal, funding = new Decimal(0)) {
    this.writeAccount({ ...account, wallet: new Decimal(account.wallet).plus(net).toFixed(),
      realized: new Decimal(account.realized).plus(net).toFixed(), fees: new Decimal(account.fees).plus(fee).toFixed(),
      funding: new Decimal(account.funding).plus(funding).toFixed() });
  }

  private verifyResearch(position: Omit<FuturesPosition, "id">) {
    const research = position.research;
    const { leverage, tier, audit } = position.decision;
    const guardedLeverage = leverage === 1 && tier === "NORMAL" || this.expanded && audit.policyVersion === "expanded-paper-risk-v1" &&
      !!audit.leverageReviewId && (leverage === 2 && tier === "NORMAL" || leverage === 3 && tier === "MEDIUM" ||
        leverage === 5 && tier === "HIGH" && !!audit.highApprovalId);
    if (this.guardedResearch !== !!research || research && (!position.planId.startsWith("guarded:") ||
      !guardedLeverage || !position.terms.feeEvidence ||
      research.kind !== "guarded-paper-research" || research.version !== "guarded-paper-research-v1" || research.takerFee !== position.terms.fee ||
      research.confirmedAt > research.observedAt || research.observedAt > position.enteredAt ||
      research.expiresAt <= position.enteredAt || !paperAmount(research.targetNet).gt(0))) {
      throw new Error("Futures research evidence does not match its ledger profile.");
    }
  }

  private verifyDepthEvidence(evidence: string | null | undefined, at: number) {
    if (!this.guardedResearch) return;
    const depth = evidence && evidence.length <= 16_384 ? JSON.parse(evidence) as { depthAt?: number; mark?: string; levels?: unknown[] } : null;
    if (!depth || !Number.isSafeInteger(depth.depthAt) || depth.depthAt! > at || at - depth.depthAt! > 5_000 ||
        !Array.isArray(depth.levels) || !depth.levels.length || depth.levels.length > 20 || !paperAmount(depth.mark).gt(0)) {
      throw new Error("Guarded Futures fill requires timely executable book evidence.");
    }
  }

  enter(next: Omit<FuturesPosition, "id">, fill: FuturesFill, fee: Decimal, evidence?: string): FuturesPosition {
    this.verifyResearch(next);
    this.verifyDepthEvidence(evidence, next.enteredAt);
    return this.db.transaction(() => {
      const account = this.account();
      if (account.control !== "armed") throw new Error("Futures entry requires an armed session.");
      let reserved = new Decimal(0);
      for (const position of this.openPositions()) reserved = reserved.plus(positionCollateral(position)).plus(position.exitReserve);
      const total = reserved.plus(next.initialMargin).plus(next.exitReserve).plus(fee);
      if (total.gt(Decimal.min(account.budget, account.wallet))) throw new Error("Insufficient fee-inclusive Futures capital.");
      const inserted = this.db.prepare("INSERT INTO futures_positions(plan,symbol,open,payload) VALUES(?,?,1,?)")
        .run(next.planId, next.symbol, JSON.stringify(next));
      const id = Number(inserted.lastInsertRowid);
      this.writeReceipt(id, { key: `entry:${next.planId}`, at: next.enteredAt, kind: "entry", quantity: next.quantity,
        price: fill.price.toFixed(), fee: fee.toFixed(), net: fee.neg().toFixed(), evidence });
      this.accountDelta(account, fee.neg(), fee);
      return { ...next, id };
    }).immediate();
  }

  requestExit(position: FuturesPosition, reason: string): FuturesPosition {
    if (position.exitReason) return position;
    const next = { ...position, exitReason: reason };
    this.replace(next);
    return next;
  }

  tightenStop(position: FuturesPosition, stop: string, at: number, decision?: ProfitDecision): FuturesPosition {
    const next = { ...position, stop, trailing: { at } };
    if (position.exitReason || !paperAmount(stop).minus(position.stop).mul(sideSign(position.side)).gt(0) || !this.validProtection(next)) return position;
    this.saveProtection(position, next, decision);
    return next;
  }

  reviewStructure(position: FuturesPosition, review: PositionStructureReview, at: number, session?: ProfitDecisionSession): FuturesPosition {
    if (!position.profit || position.exitReason || position.profit.structureKey === review.key) return position;
    const next = { ...position, profit: { ...position.profit, structureKey: review.key } };
    this.saveProtection(position, next, { at, kind: "structure", detail: review, ...session });
    return next;
  }

  private saveProtection(position: FuturesPosition, next: FuturesPosition, decision?: ProfitDecision): void {
    this.db.transaction(() => {
      if (JSON.stringify(this.position(position.id)) !== JSON.stringify(position)) throw new Error("Cannot change a stale Futures position.");
      this.replace(next);
      if (decision) recordProfitDecision(this.db, position.id, decision);
    }).immediate();
  }

  private replace(next: FuturesPosition): void {
    const result = this.db.prepare("UPDATE futures_positions SET open=?,payload=? WHERE id=? AND open=1")
      .run(next.closedAt === null ? 1 : 0, JSON.stringify(next), next.id);
    if (result.changes !== 1) throw new Error("Futures position is no longer open.");
  }

  fund(id: number, receipt: FundingReceipt, session?: { decisionSession?: number | null; decisionSessionId?: string | null }): FuturesPosition {
    return this.db.transaction(() => {
      const position = this.position(id);
      if (!position || position.closedAt !== null) throw new Error("Funding requires an open position.");
      if (receipt.time !== position.nextFundingAt) throw new Error("Funding receipt is missing or out of sequence.");
      const theoretical = paperAmount(receipt.rate).mul(paperAmount(receipt.mark)).mul(position.quantity).mul(-sideSign(position.side));
      const charge = Decimal.max(theoretical.toDecimalPlaces(12, Decimal.ROUND_DOWN), positionCollateral(position).neg());
      const next = { ...position, funding: new Decimal(position.funding).plus(charge).toFixed(),
        realized: new Decimal(position.realized).plus(charge).toFixed(), nextFundingAt: receipt.time + position.terms.fundingIntervalMs };
      this.writeReceipt(id, { key: `funding:${id}:${receipt.time}`, at: receipt.time, kind: "funding",
        quantity: position.quantity, net: charge.toFixed(), fee: "0", price: receipt.mark, evidence: JSON.stringify({ ...receipt, ...session }) });
      this.replace(next);
      this.accountDelta(this.account(), charge, new Decimal(0), charge);
      return next;
    }).immediate();
  }

  reduce(id: number, fill: FuturesFill, at: number, revision: string, liquidation: boolean, evidence?: string,
    partial?: ProfitDecision): FuturesPosition {
    this.verifyDepthEvidence(evidence, at);
    return this.db.transaction(() => {
      const position = this.position(id);
      if (!position || position.closedAt !== null || (!partial && !position.exitReason) || at >= position.nextFundingAt ||
          fill.quantity.lte(0) || fill.quantity.gt(position.quantity) || !fill.quantity.mod(position.terms.step).isZero()) {
        throw new Error("Futures exit must reduce protected, funding-reconciled exposure.");
      }
      const remaining = new Decimal(position.quantity).minus(fill.quantity);
      const fraction = remaining.div(position.quantity);
      const initial = new Decimal(position.initialMargin).mul(fraction).toDecimalPlaces(12, Decimal.ROUND_DOWN);
      const funding = new Decimal(position.funding).mul(fraction).toDecimalPlaces(12, Decimal.ROUND_DOWN);
      const reserve = new Decimal(position.exitReserve).mul(fraction).toDecimalPlaces(12, Decimal.ROUND_DOWN);
      const cap = positionCollateral(position).plus(position.exitReserve).minus(Decimal.max(0, initial.plus(funding))).minus(reserve);
      const pnl = Decimal.max(closePnl(position.side, position.entry, fill.price, fill.quantity).toDecimalPlaces(12, Decimal.ROUND_DOWN), cap.neg());
      const fee = Decimal.min(futuresTakerFee(fill.notional, position.terms.fee), pnl.plus(cap));
      const net = pnl.minus(fee);
      if (partial && (!position.profit || position.profit.partialAt !== undefined || position.exitReason || liquidation || !evidence ||
          this.account().control !== "armed" || partial.kind !== "partial" || at <= position.enteredAt || remaining.lte(0) || net.lte(0) ||
          fill.quantity.gt(paperAmount(position.profit.initialQuantity).div(2)))) {
        throw new Error("Futures partial take-profit must reduce funded, profitable exposure with existing protection.");
      }
      const next = { ...position, quantity: remaining.toFixed(), closedAt: remaining.isZero() ? at : null,
        initialMargin: initial.toFixed(), exitReserve: reserve.toFixed(), funding: funding.toFixed(),
        fees: new Decimal(position.fees).plus(fee).toFixed(), realized: new Decimal(position.realized).plus(net).toFixed(),
        ...(partial && { profit: { ...position.profit!, partialAt: at } }) };
      this.writeReceipt(id, { key: `reduce:${id}:${revision}`, at, kind: liquidation ? "liquidation" : "exit",
        quantity: fill.quantity.toFixed(), net: net.toFixed(), fee: fee.toFixed(), price: fill.price.toFixed(),
        closedPnl: remaining.isZero() ? next.realized : undefined, evidence: evidence ?? position.exitReason ?? undefined });
      this.replace(next);
      if (partial) recordProfitDecision(this.db, id, partial);
      this.accountDelta(this.account(), net, fee);
      return next;
    }).immediate();
  }

  recent(limit = 12): TerminalPaperOverview["recent"] {
    return (this.db.prepare(`SELECT r.position_id,r.at,r.kind,r.quantity,r.net,p.symbol
      FROM futures_receipts r JOIN futures_positions p ON p.id=r.position_id ORDER BY r.at DESC LIMIT ?`)
      .all(limit) as { position_id: number; at: number; kind: string; quantity: string; net: string; symbol: string }[])
      .map(({ position_id, symbol, ...row }) => ({ ...row, positionId: `future-${position_id}`, instrumentId: `binance:usdm:${symbol}` }));
  }

  private daily?: ReturnType<typeof paperPerformance> & { revision: number };
  private localDaily?: ReturnType<typeof paperPerformance> & { revision: number };

  dailyActivity(now: number, timeZone = "UTC"): TerminalDailyActivity {
    return this.performance(now, timeZone).days[0]!;
  }

  *sessionCloses(start: number): Iterable<string> {
    const rows = this.db.prepare("SELECT closed_pnl FROM futures_receipts WHERE at>=? AND closed_pnl IS NOT NULL").iterate(start) as
      Iterable<{ closed_pnl: string }>;
    for (const row of rows) yield row.closed_pnl;
  }

  lastEntryAt(): number {
    return (this.db.prepare("SELECT at FROM futures_receipts WHERE kind='entry' ORDER BY rowid DESC LIMIT 1").pluck().get() as number | undefined) ?? 0;
  }

  performance(now: number, timeZone = "UTC") {
    const revision = (this.db.prepare("SELECT COALESCE(MAX(rowid),0) AS revision FROM futures_receipts").get() as { revision: number }).revision;
    const cached = timeZone === "UTC" ? this.daily : this.localDaily;
    if (cached?.timeZone === timeZone && cached.revision === revision && cached.today === performanceDayKey(now, timeZone)) return cached;
    const query = this.db.prepare(`SELECT r.at,r.net,r.closed_pnl,CASE
      WHEN r.kind='liquidation' THEN 'isolated liquidation'
      WHEN r.closed_pnl IS NOT NULL THEN json_extract(p.payload, '$.exitReason')
      END AS reason FROM futures_receipts r JOIN futures_positions p ON p.id=r.position_id WHERE r.at>=? AND r.at<?`);
    const activity = paperPerformance(now, (start, end, record) => {
      for (const row of query.iterate(start, end) as Iterable<{ at: number; net: string; closed_pnl: string | null; reason: string | null }>) {
        record(row.at, row.net, row.closed_pnl ?? undefined, row.reason);
      }
    }, timeZone);
    const result = { revision, ...activity };
    if (timeZone === "UTC") this.daily = result;
    else this.localDaily = result;
    return result;
  }

  fills(offset: number): TerminalPaperFillPage {
    const rows = this.db.prepare(`SELECT r.position_id,r.at,r.kind,r.quantity,r.net,r.fee,r.price,p.symbol
      FROM futures_receipts r JOIN futures_positions p ON p.id=r.position_id ORDER BY r.at DESC,r.rowid DESC LIMIT ? OFFSET ?`)
      .all(TERMINAL_PAGE_SIZE + 1, offset) as { position_id: number; symbol: string; at: number; kind: string;
        quantity: string; net: string; fee: string; price: string }[];
    return fillPage(offset, rows.map(({ position_id, symbol, ...row }) => ({ ...row, positionId: `future-${position_id}`,
      instrumentId: `binance:usdm:${symbol}`, feeAsset: "USDT" })));
  }
}
