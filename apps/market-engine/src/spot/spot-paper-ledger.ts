import { Decimal } from "decimal.js";
import { GUARDED_RESEARCH_STRATEGIES, TERMINAL_PAGE_SIZE, type TerminalDailyActivity, type TerminalInterval, type TerminalPaperOverview, type TerminalPaperFillPage } from "@arbix/shared-types";
import { fillPage, paperPerformance, performanceDayKey } from "../portfolio/paper-performance.js";
import type { SpotFeeRecord } from "../config/spot-fee-config.js";
import { restoreBinanceSpotFee } from "../config/spot-fee-config.js";
import { expandedResearchCapital, validateMaximumSafetyCapitalLimit, validatePaperResearchCapital } from "../portfolio/paper-capital-limit.js";
import { auditPaperCapitalContribution, createPaperCapitalAudit, recordPaperCapitalContribution } from "../portfolio/paper-capital-contribution.js";
import { EngineDatabase } from "../persistence/database.js";
import type { SpotMarket } from "../market/market-discovery.js";
import type { PriceLevel } from "../orderbook/order-book.js";
import { calculateBuyVwap, calculateSellVwap } from "../market/depth-vwap.js";
import { validateMarketOrderRules } from "../market/trading-rules.js";
import { spotFee } from "./spot-paper-pricing.js";
import { guardedSpotScope } from "../research/guarded-spot-profile.js";
import { createProfitAudit, partialProfitReason, recordProfitDecision, verifyProfitState, type PaperProfitState,
  type PositionStructureReview, type ProfitDecision, type ProfitDecisionSession } from "../portfolio/paper-profit-management.js";

const applicationId = 1_095_918_169;
const researchApplicationId = 1_095_918_171;
const integratedApplicationId = 1_095_918_172;
const spotSchema = (applicationId: number) => ({ applicationId, migrations: [{
  version: 1, name: "spot_paper_positions", up(database: EngineDatabase["connection"]) {
    database.pragma(`application_id = ${applicationId}`);
    database.exec(`
      CREATE TABLE spot_account (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        budget TEXT NOT NULL, cash TEXT NOT NULL, realized TEXT NOT NULL, fees TEXT NOT NULL,
        control TEXT NOT NULL CHECK(control IN ('stopped', 'armed', 'latched'))
      ) STRICT;
      CREATE TABLE spot_positions (
        id INTEGER PRIMARY KEY, symbol TEXT NOT NULL, open INTEGER NOT NULL CHECK(open IN (0, 1)),
        payload TEXT NOT NULL CHECK(json_valid(payload))
      ) STRICT;
      CREATE UNIQUE INDEX open_spot_instrument ON spot_positions(symbol) WHERE open = 1;
      CREATE TABLE spot_fills (
        id INTEGER PRIMARY KEY, position_id INTEGER NOT NULL REFERENCES spot_positions(id),
        side TEXT NOT NULL CHECK(side IN ('buy', 'sell')), observed_at INTEGER NOT NULL,
        book_update INTEGER NOT NULL, book_session TEXT NOT NULL, quantity TEXT NOT NULL, notional TEXT NOT NULL,
        fee_asset TEXT NOT NULL, fee_amount TEXT NOT NULL, fee_quote TEXT NOT NULL, reason TEXT NOT NULL,
        UNIQUE(position_id, side, book_session, book_update)
      ) STRICT;
    `);
  },
}, {
  version: 2, name: "spot_daily_fill_index", up(database: EngineDatabase["connection"]) {
    database.exec("CREATE INDEX spot_sell_time ON spot_fills(observed_at, position_id) WHERE side = 'sell'");
  },
}, {
  version: 3, name: "spot_research_confirmation_identity", up(database: EngineDatabase["connection"]) {
    database.exec(`CREATE UNIQUE INDEX spot_research_signal ON spot_positions(
      symbol, json_extract(payload, '$.strategyId'), json_extract(payload, '$.researchAt')
    ) WHERE json_extract(payload, '$.researchAt') IS NOT NULL`);
  },
}] });
const schema = spotSchema(applicationId);
const researchSchema = spotSchema(researchApplicationId);
researchSchema.migrations.push({ version: 4, name: "guarded_spot_fill_evidence", up(database) {
  database.exec(`CREATE TABLE spot_research_fill_receipts (
    fill_id INTEGER PRIMARY KEY REFERENCES spot_fills(id),
    payload TEXT NOT NULL CHECK(json_valid(payload))
  ) STRICT;`);
} });
const integratedSchema = spotSchema(integratedApplicationId);
integratedSchema.migrations.push(researchSchema.migrations.at(-1)!);
schema.migrations.push(researchSchema.migrations.at(-1)!);
for (const profile of [schema, researchSchema, integratedSchema]) {
  profile.migrations.push({ version: 5, name: "spot_profit_decisions", up: createProfitAudit });
  profile.migrations.push({ version: 6, name: "spot_capital_contributions", up: createPaperCapitalAudit });
}

export interface SpotPosition {
  id: number;
  symbol: string;
  strategyId: string;
  strategyName: string;
  strategyVersion: string;
  fee: SpotFeeRecord;
  entryPrice: string;
  quantity: string;
  costBasis: string;
  entryCost: string;
  proceeds: string;
  realized: string;
  fees: string;
  stopLoss: string;
  takeProfit: string;
  enteredAt: number;
  exitedAt: number | null;
  expiresAt: number;
  exitReason: string | null;
  researchAt?: number;
  researchInterval?: TerminalInterval;
  guardedResearch?: { receipt: string; sha256: string; conditionalPrice: string; evidence: string };
  dust?: { quantity: string; costBasis: string; step: string };
  profit?: PaperProfitState;
}

export interface SpotFill {
  side: "buy" | "sell";
  quantity: string;
  notional: string;
  fee: { asset: string; amount: string; quoteValue: string };
  time: number;
  update: number;
  session: string;
  reason: string;
  proof?: { bookObservedAt: number; market: SpotMarket; levels: readonly PriceLevel[]; partial: boolean;
    source?: "websocket" | "rest"; decisionSession?: number | null; decisionSessionId?: string | null;
    reason?: string; entryAudit?: object };
}

export interface SpotState { budget: string; cash: string; realized: string; fees: string; control: "stopped" | "armed" | "latched" }

function exitAmounts(base: string, before: Decimal, basis: Decimal, fill: Pick<SpotFill, "quantity" | "notional" | "fee">) {
  const sold = new Decimal(fill.quantity).plus(fill.fee.asset === base ? fill.fee.amount : "0");
  const remaining = before.minus(sold);
  const proceeds = new Decimal(fill.notional).minus(fill.fee.asset === "USDT" ? fill.fee.amount : "0");
  if (sold.lte(0) || remaining.lt(0) || proceeds.lte(0)) throw new Error("Spot exit would overdraw inventory or receive no proceeds.");
  const basisUsed = remaining.isZero() ? basis : basis.mul(sold).div(before).toDecimalPlaces(12, Decimal.ROUND_DOWN);
  return { remaining, proceeds, basisUsed };
}

export function openSpotPaperDatabase(path: string, research: boolean | "integrated" = false): EngineDatabase {
  if (!path.trim() || path.trim() === ":memory:") throw new Error("Spot paper requires an isolated file-backed ledger.");
  return new EngineDatabase({ path, schema: research === "integrated" ? integratedSchema : research ? researchSchema : schema });
}

export class SpotPaperLedger {
  private readonly active = new Map<string, SpotPosition>();
  private state: SpotState;
  private total: number;
  private daily?: ReturnType<typeof paperPerformance>;
  private localDaily?: ReturnType<typeof paperPerformance>;
  private dust = new Decimal(0);
  private closedCount = 0;
  private closedNet = new Decimal(0);
  private readonly research: boolean;
  private readonly integrated: boolean;

  constructor(private readonly database: EngineDatabase, budget: string, private readonly readOnly = false, private readonly expanded = false, private readonly experimentalFrames = false) {
    const amount = (expanded ? validatePaperResearchCapital : validateMaximumSafetyCapitalLimit)(budget).toFixed();
    const identity = database.connection.pragma("application_id", { simple: true });
    this.integrated = identity === integratedApplicationId;
    this.research = this.integrated || identity === researchApplicationId;
    if (expanded && (!this.integrated || amount !== expandedResearchCapital.wallet)) throw new Error("Expanded Spot paper requires an isolated 100 USDT wallet.");
    if (!expanded && this.research && amount !== guardedSpotScope.budget) throw new Error("Guarded research ledger requires exactly 20 USDT.");
    const existing = database.connection.prepare("SELECT budget, cash, realized, fees, control FROM spot_account").get() as SpotState | undefined;
    if (!existing && readOnly) throw new Error("Spot paper ledger has no existing account to preview.");
    if (!existing) {
      database.connection.prepare("INSERT INTO spot_account VALUES (1, ?, ?, '0', '0', 'stopped')").run(amount, amount);
    }
    this.state = existing ?? { budget: amount, cash: amount, realized: "0", fees: "0", control: "stopped" };
    if (this.state.budget !== amount) throw new Error("Spot paper budget must match the existing ledger.");
    auditPaperCapitalContribution(database.connection, amount);
    let cash = new Decimal(amount);
    let realized = new Decimal(0);
    let fees = new Decimal(0);
    let count = 0;
    const fillHistory = database.connection.prepare(`SELECT side, quantity, notional, fee_asset, fee_amount, fee_quote, observed_at, reason
      FROM spot_fills WHERE position_id = ? ORDER BY id`);
    for (const raw of database.connection.prepare("SELECT id, symbol, open, payload FROM spot_positions ORDER BY id").iterate() as Iterable<{
      id: number; symbol: string; open: number; payload: string;
    }>) {
      const position = JSON.parse(raw.payload) as SpotPosition;
      const { quantity, costBasis, entryCost, proceeds, enteredAt, exitedAt, exitReason, stopLoss, takeProfit } = position;
      if (raw.id !== position.id || raw.symbol !== position.symbol || !Number.isSafeInteger(enteredAt) || enteredAt <= 0 ||
          !Number.isSafeInteger(position.expiresAt) || position.expiresAt <= enteredAt || !new Decimal(entryCost).gt(0) ||
          !new Decimal(stopLoss).gt(0) || !new Decimal(takeProfit).gt(stopLoss) ||
          ![quantity, costBasis, entryCost, proceeds, position.realized, position.fees].every((value) => new Decimal(value).isFinite()) ||
          new Decimal(quantity).lt(0) || new Decimal(costBasis).lt(0) || new Decimal(proceeds).lt(0) || new Decimal(position.fees).lt(0) ||
          new Decimal(costBasis).gt(entryCost) || !new Decimal(proceeds).minus(new Decimal(entryCost).minus(costBasis)).eq(position.realized) ||
          Boolean(raw.open) !== new Decimal(quantity).gt(0) ||
          (raw.open ? exitedAt !== null || !new Decimal(costBasis).gt(0) :
            !Number.isSafeInteger(exitedAt) || exitedAt! < enteredAt || !exitReason || !new Decimal(costBasis).isZero())) {
        throw new Error("Spot position accounting failed restart validation.");
      }
      this.verifyResearchPosition(position);
      if (position.dust) {
        const residual = new Decimal(position.dust.quantity);
        const basis = new Decimal(position.dust.costBasis);
        if (raw.open || !this.canRetainDust(residual, new Decimal(position.dust.step)) ||
            !basis.isFinite() || basis.lte(0) || basis.gte(entryCost)) throw new Error("Guarded research residual did not reconcile.");
        if (position.symbol === "BTC/USDT") this.dust = this.dust.plus(residual);
      }
      restoreBinanceSpotFee(position.fee, position.symbol);
      const base = position.symbol.split("/")[0];
      let inventory = new Decimal(0);
      let debit = new Decimal(0);
      let credits = new Decimal(0);
      let feeTotal = new Decimal(0);
      let priorTime = 0;
      let initialQuantity = new Decimal(0);
      let entryFee = new Decimal(0);
      let partialAt: number | undefined;
      for (const fill of fillHistory.iterate(raw.id) as Iterable<{
        side: "buy" | "sell"; quantity: string; notional: string; fee_asset: string; fee_amount: string; fee_quote: string;
        observed_at: number; reason: string;
      }>) {
        const buy = fill.side === "buy";
        const feeAsset = (buy ? position.fee.buy : position.fee.sell).asset === "base" ? base : "USDT";
        const lot = new Decimal(fill.quantity);
        const value = new Decimal(fill.notional);
        const charge = new Decimal(fill.fee_amount);
        const quotedFee = new Decimal(fill.fee_quote);
        if (buy !== (priorTime === 0) || !lot.isFinite() || !lot.gt(0) || !value.isFinite() || !value.gt(0) ||
            !charge.isFinite() || charge.lt(0) || !quotedFee.isFinite() || quotedFee.lt(0) || fill.fee_asset !== feeAsset ||
            (feeAsset === "USDT" && !charge.eq(quotedFee)) || !Number.isSafeInteger(fill.observed_at) ||
            (buy ? fill.observed_at !== enteredAt : fill.observed_at < priorTime)) throw new Error("Spot fill history failed restart validation.");
        priorTime = fill.observed_at;
        feeTotal = feeTotal.plus(quotedFee);
        const baseFee = feeAsset === base ? charge : 0;
        const quoteFee = feeAsset === "USDT" ? charge : 0;
        if (buy) {
          debit = value.plus(quoteFee);
          inventory = lot.minus(baseFee);
          initialQuantity = inventory;
          entryFee = quotedFee;
        } else {
          if (fill.reason === partialProfitReason) {
            if (!position.profit || partialAt !== undefined || lot.plus(baseFee).gt(initialQuantity.div(2))) {
              throw new Error("Spot profit slice does not reconcile.");
            }
            partialAt = fill.observed_at;
          }
          credits = credits.plus(value.minus(quoteFee));
          inventory = inventory.minus(lot).minus(baseFee);
        }
        if (inventory.lt(0)) throw new Error("Spot fill history overdraws inventory.");
      }
      if (position.profit) verifyProfitState(position.profit, { entry: position.entryPrice, stop: position.stopLoss, sign: 1,
        initialQuantity, entryFee, enteredAt, partialAt });
      if (!debit.eq(entryCost) || !credits.eq(proceeds) || !feeTotal.eq(position.fees) ||
          !inventory.eq(new Decimal(quantity).plus(position.dust?.quantity ?? 0)) ||
          (exitedAt !== null && priorTime !== exitedAt)) throw new Error("Spot fills and position accounting disagree on restart.");
      if (raw.open) this.active.set(position.symbol, position);
      else {
        this.closedCount++;
        this.closedNet = this.closedNet.plus(position.realized);
      }
      cash = cash.minus(entryCost).plus(proceeds);
      realized = realized.plus(position.realized);
      fees = fees.plus(position.fees);
      count++;
    }
    if (cash.lt(0) || !cash.eq(this.state.cash) || !realized.eq(this.state.realized) || !fees.eq(this.state.fees)) {
      throw new Error("Spot account failed restart reconciliation.");
    }
    if (this.research && database.connection.prepare(`SELECT 1 FROM spot_fills f LEFT JOIN spot_research_fill_receipts r
      ON r.fill_id=f.id WHERE r.fill_id IS NULL LIMIT 1`).get()) throw new Error("Guarded research ledger has a missing fill receipt.");
    this.total = count;
  }

  account(): Readonly<SpotState> { return this.state; }
  capitalContribution() { return auditPaperCapitalContribution(this.database.connection, this.state.budget); }

  expandReconciledResearchWallet(at: number, migrationId: string): void {
    if (!this.integrated || this.readOnly || this.state.budget !== "20" || this.state.control !== "stopped" || this.active.size) {
      throw new Error("Spot expansion requires the original 20 USDT research wallet stopped, flat and reconciled.");
    }
    const next = { ...this.state, budget: expandedResearchCapital.wallet,
      cash: new Decimal(this.state.cash).plus(expandedResearchCapital.contribution).toFixed() };
    this.database.transaction((db) => {
      const changed = db.prepare("UPDATE spot_account SET budget=?,cash=? WHERE id=1 AND budget=? AND cash=? AND control='stopped' AND NOT EXISTS (SELECT 1 FROM spot_positions WHERE open=1)")
        .run(next.budget, next.cash, this.state.budget, this.state.cash);
      if (changed.changes !== 1) throw new Error("Spot account changed during contribution.");
      recordPaperCapitalContribution(db, at, migrationId);
    });
    this.state = next;
  }
  get(symbol: string): SpotPosition | undefined { return this.active.get(symbol); }
  openPositions(): Iterable<SpotPosition> { return this.active.values(); }
  get openCount(): number { return this.active.size; }

  recordResidualReview(entries: readonly { position: SpotPosition; decision: ProfitDecision }[]): void {
    this.requireResidualInventory(entries, "residual-review");
    this.database.transaction((db) => {
      for (const { position, decision } of entries) recordProfitDecision(db, position.id, decision);
    });
  }

  /** The scoped simulator commits fills synchronously; there is no submitted-order queue to abandon. */
  quarantineResiduals(entries: readonly { position: SpotPosition; decision: ProfitDecision }[], preflight: () => void,
    session: () => ProfitDecisionSession): void {
    this.requireResidualInventory(entries, "residual-quarantine");
    const dataVersion = this.database.connection.pragma("data_version", { simple: true });
    this.database.transaction(() => {
      const reconciled = new SpotPaperLedger(this.database, this.state.budget, true, this.expanded);
      const account = reconciled.account();
      if (Object.keys(account).some((key) => account[key as keyof SpotState] !== this.state[key as keyof SpotState]) ||
          reconciled.count !== this.count || reconciled.openCount !== this.openCount) {
        throw new Error("Spot paper account changed during residual reconciliation.");
      }
      for (const { position } of entries) {
        const evidence = reconciled.guardedEvidence(position.id);
        if (JSON.stringify(evidence.position) !== JSON.stringify(position) || !evidence.fills.length) {
          throw new Error("Retained Spot inventory does not reconcile to the current paper ledger.");
        }
        const model = restoreBinanceSpotFee(position.fee, position.symbol);
        for (const { depthReceipt: proof, side, observed_at, quantity, notional, fee_asset, fee_amount, fee_quote } of evidence.fills) {
          if (!proof || proof.market?.symbol !== position.symbol || proof.market.exchange !== "binance" ||
              proof.market.quoteAsset !== "USDT" || proof.market.baseAsset + "/USDT" !== position.symbol ||
              !Array.isArray(proof.levels) || !proof.levels.length || proof.levels.length > 12 || typeof proof.partial !== "boolean" ||
              !Number.isSafeInteger(proof.bookObservedAt) || typeof observed_at !== "number" ||
              proof.bookObservedAt > observed_at || observed_at - proof.bookObservedAt > 2_000 ||
              (side !== "buy" && side !== "sell") || typeof quantity !== "string" || typeof notional !== "string") {
            throw new Error("Retained Spot fill has incomplete or ambiguous execution evidence.");
          }
          const fill = (side === "buy" ? calculateBuyVwap : calculateSellVwap)([...proof.levels], quantity);
          const rules = validateMarketOrderRules(proof.market, quantity, fill.totalCost, proof.levels.map(({ price }) => price));
          const fee = spotFee(side, proof.market, model, new Decimal(quantity), new Decimal(notional));
          if (!fill.fullyFilled || !new Decimal(fill.totalCost).eq(notional) || !rules.complete || !rules.valid ||
              fee.asset !== fee_asset || typeof fee_amount !== "string" || !new Decimal(fee.amount).eq(fee_amount) ||
              typeof fee_quote !== "string" || !new Decimal(fee.quoteValue).eq(fee_quote)) {
            throw new Error("Retained Spot fill, venue rules or fees did not reconcile to its receipt.");
          }
        }
      }
    });
    // Keep any portfolio-loss latch written by preflight durable even if authorization is denied.
    preflight();
    this.database.transaction((db) => {
      if (db.pragma("data_version", { simple: true }) !== dataVersion) throw new Error("Spot paper ledger changed during residual review.");
      const ids = session();
      if (!ids.decisionSessionId) throw new Error("Residual quarantine requires a durable operator authorization session.");
      for (const { position, decision } of entries) recordProfitDecision(db, position.id, { ...decision, ...ids });
      if (db.prepare("UPDATE spot_account SET control='armed' WHERE id=1 AND control='latched'").run().changes !== 1) {
        throw new Error("Spot recovery control changed during residual authorization.");
      }
    });
    this.state = { ...this.state, control: "armed" };
  }

  private requireResidualInventory(entries: readonly { position: SpotPosition; decision: ProfitDecision }[], kind: ProfitDecision["kind"]): void {
    if (!this.integrated || this.readOnly || this.state.control !== "latched" || !entries.length ||
        entries.length !== this.active.size || new Set(entries.map(({ position }) => position.id)).size !== entries.length ||
        entries.some(({ position, decision }) => this.active.get(position.symbol) !== position || !position.exitReason ||
          decision.kind !== kind || decision.at < position.enteredAt)) {
      throw new Error("Residual review requires the current latched guarded paper inventory and pending exits.");
    }
  }

  lastEntryAt(): number {
    return (this.database.connection.prepare("SELECT observed_at FROM spot_fills WHERE side='buy' ORDER BY id DESC LIMIT 1").pluck().get() as number | undefined) ?? 0;
  }
  get count(): number { return this.total; }
  get researchDust(): string { return this.dust.toFixed(); }
  closedResults() { return { closed: this.closedCount, net: this.closedNet.toFixed() }; }

  guardedEvidence(id: number) {
    if (!this.research) throw new Error("This ledger is not guarded research.");
    const position = this.position(id);
    if (!position?.guardedResearch) throw new Error("No guarded research position with that ID.");
    const fills = this.database.connection.prepare(`SELECT f.side, f.observed_at, f.book_update, f.book_session,
      f.quantity, f.notional, f.fee_asset, f.fee_amount, f.fee_quote, f.reason, r.payload
      FROM spot_fills f JOIN spot_research_fill_receipts r ON r.fill_id=f.id WHERE f.position_id=? ORDER BY f.id`)
      .all(id) as ({ payload: string } & Record<"side" | "observed_at" | "book_update" | "book_session" | "quantity" | "notional" |
        "fee_asset" | "fee_amount" | "fee_quote" | "reason", unknown>)[];
    return { position, fills: fills.map(({ payload, ...fill }) => ({ ...fill, depthReceipt: JSON.parse(payload) as SpotFill["proof"] })),
      account: this.account(), results: this.closedResults(), dustBtc: this.researchDust };
  }

  canRetainDust(residual: Decimal, step: Decimal): boolean {
    return this.research && residual.isFinite() && residual.gt(0) && step.isFinite() && step.gt(0) && residual.lt(step);
  }

  private verifyResearchPosition(position: Omit<SpotPosition, "id">): void {
    const evidence = position.guardedResearch;
    const scoped = this.integrated ? /^[A-Z0-9]{1,16}\/USDT$/.test(position.symbol) &&
      GUARDED_RESEARCH_STRATEGIES.some((strategy) => position.strategyId === `research:${strategy}@1`) :
      position.symbol === guardedSpotScope.symbol && position.strategyId === "research:breakout@1";
    if (this.research !== Boolean(evidence) || (!this.research && position.dust) || (this.research && (
      !scoped ||
      position.strategyVersion !== "1" || (position.researchInterval !== "1m" && !(this.integrated && (position.researchInterval === "15m" || this.experimentalFrames && (position.researchInterval === "3m" || position.researchInterval === "5m")))) ||
      !Number.isSafeInteger(position.researchAt) || position.researchAt! > position.enteredAt || position.researchAt! <= 0 ||
      !evidence || !/^spot-catalogue-[\dTZ-]+\.receipts\.json$/.test(evidence.receipt) ||
      !/^[a-f0-9]{64}$/.test(evidence.sha256) || !new Decimal(evidence.conditionalPrice).gt(0) || !evidence.evidence))) {
      throw new Error("Spot position evidence does not match its ledger profile.");
    }
  }

  saveControl(control: SpotState["control"]): void {
    if (control === this.state.control) return;
    this.database.connection.prepare("UPDATE spot_account SET control = ? WHERE id = 1").run(control);
    this.state = { ...this.state, control };
  }

  lastExitRevision(positionId: number): number {
    const row = this.database.connection.prepare("SELECT MAX(book_update) AS revision FROM spot_fills WHERE position_id = ? AND side = 'sell'")
      .get(positionId) as { revision: number | null };
    return row.revision ?? 0;
  }

  requestExit(position: SpotPosition, reason: string): SpotPosition {
    if (position.exitReason) return position;
    const next = { ...position, exitReason: reason };
    this.database.connection.prepare("UPDATE spot_positions SET payload = ? WHERE id = ? AND open = 1")
      .run(JSON.stringify(next), position.id);
    this.active.set(next.symbol, next);
    return next;
  }

  tightenStop(position: SpotPosition, stopLoss: string, decision?: ProfitDecision): SpotPosition {
    if (position.exitReason || !new Decimal(stopLoss).gt(position.stopLoss) || !new Decimal(stopLoss).lt(position.takeProfit)) return position;
    return this.saveProtection(position, { ...position, stopLoss }, decision);
  }

  reviewStructure(position: SpotPosition, review: PositionStructureReview, at: number, session?: ProfitDecisionSession): SpotPosition {
    if (!position.profit || position.exitReason || position.profit.structureKey === review.key) return position;
    return this.saveProtection(position, { ...position, profit: { ...position.profit, structureKey: review.key } },
      { at, kind: "structure", detail: review, ...session });
  }

  private saveProtection(position: SpotPosition, next: SpotPosition, decision?: ProfitDecision): SpotPosition {
    if (this.active.get(position.symbol) !== position) throw new Error("Cannot change a stale Spot position.");
    this.database.transaction((db) => {
      const changed = db.prepare("UPDATE spot_positions SET payload=? WHERE id=? AND open=1").run(JSON.stringify(next), next.id);
      if (changed.changes !== 1) throw new Error("Cannot update protection for a closed Spot position.");
      if (decision) recordProfitDecision(db, next.id, decision);
    });
    this.active.set(next.symbol, next);
    return next;
  }

  page(offset: number, limit: number): SpotPosition[] {
    return (this.database.connection.prepare("SELECT payload FROM spot_positions ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(limit, offset) as { payload: string }[]).map(({ payload }) => JSON.parse(payload) as SpotPosition);
  }

  consumedResearch(symbol: string, strategy: string, at: number): boolean {
    return !!this.database.connection.prepare(`SELECT 1 FROM spot_positions WHERE symbol=?
      AND json_extract(payload, '$.strategyId')=? AND json_extract(payload, '$.researchAt')=?`).get(symbol, strategy, at);
  }

  recent(limit = 12): TerminalPaperOverview["recent"] {
    return (this.database.connection.prepare(`SELECT f.position_id,f.observed_at,f.side,f.quantity,p.symbol
      FROM spot_fills f JOIN spot_positions p ON p.id=f.position_id ORDER BY f.id DESC LIMIT ?`)
      .all(limit) as { position_id: number; observed_at: number; side: string; quantity: string; symbol: string }[])
      .map((row) => ({ positionId: `spot-${row.position_id}`, instrumentId: `binance:spot:${row.symbol.replace("/", "")}`,
        at: row.observed_at, kind: row.side, quantity: row.quantity, net: null }));
  }

  position(id: number): SpotPosition | undefined {
    const row = this.database.connection.prepare("SELECT payload FROM spot_positions WHERE id = ?").get(id) as { payload: string } | undefined;
    return row && JSON.parse(row.payload) as SpotPosition;
  }

  exitMarkers(id: number, limit: number) {
    const fills = this.database.connection.prepare(`SELECT observed_at, notional, quantity FROM spot_fills
      WHERE position_id = ? AND side = 'sell' ORDER BY id DESC LIMIT ?`).all(id, limit) as {
        observed_at: number; notional: string; quantity: string;
      }[];
    return fills.reverse().map((fill) => ({
      kind: "exit" as const, time: fill.observed_at, price: new Decimal(fill.notional).div(fill.quantity).toFixed(),
    }));
  }

  dailyActivity(now: number, timeZone = "UTC"): TerminalDailyActivity {
    return this.performance(now, timeZone).days[0]!;
  }

  sessionCloses(start: number): Iterable<string> {
    const rows = this.database.connection.prepare(`SELECT payload FROM spot_positions WHERE open=0 AND id IN
      (SELECT position_id FROM spot_fills WHERE side='sell' AND observed_at>=?)`).iterate(start) as Iterable<{ payload: string }>;
    return (function* () {
      for (const { payload } of rows) {
        const position = JSON.parse(payload) as SpotPosition;
        if (position.exitedAt !== null && position.exitedAt >= start) yield position.realized;
      }
    })();
  }

  performance(now: number, timeZone = "UTC") {
    const cached = timeZone === "UTC" ? this.daily : this.localDaily;
    if (cached?.timeZone === timeZone && cached.today === performanceDayKey(now, timeZone)) return cached;
    const db = this.database.connection;
    const positions = db.prepare(`SELECT payload FROM spot_positions WHERE id IN (
      SELECT position_id FROM spot_fills WHERE side = 'sell' AND observed_at >= ? AND observed_at < ?)`);
    const receipts = db.prepare(`SELECT side, observed_at, quantity, notional, fee_asset, fee_amount, fee_quote
      FROM spot_fills WHERE position_id = ? AND observed_at < ? ORDER BY id`);
    const activity = paperPerformance(now, (start, end, record) => {
    for (const { payload } of positions.iterate(start, end) as Iterable<{ payload: string }>) {
      const position = JSON.parse(payload) as SpotPosition;
      if (position.exitedAt !== null && position.exitedAt >= start && position.exitedAt < end) {
        record(position.exitedAt, "0", position.realized, position.exitReason);
      }
      const base = position.symbol.split("/")[0]!;
      let inventory = new Decimal(0);
      let basis = new Decimal(position.entryCost);
      for (const fill of receipts.iterate(position.id, end) as Iterable<{
        side: string; observed_at: number; quantity: string; notional: string; fee_asset: string; fee_amount: string; fee_quote: string;
      }>) {
        if (fill.side === "buy") {
          inventory = new Decimal(fill.quantity).minus(fill.fee_asset === base ? fill.fee_amount : "0");
          continue;
        }
        const { remaining, proceeds, basisUsed } = exitAmounts(base, inventory, basis, {
          ...fill, fee: { asset: fill.fee_asset, amount: fill.fee_amount, quoteValue: fill.fee_quote },
        });
        inventory = remaining;
        basis = basis.minus(basisUsed);
        if (fill.observed_at >= start) record(fill.observed_at, proceeds.minus(basisUsed));
      }
      if (position.dust && position.exitedAt !== null && position.exitedAt >= start && position.exitedAt < end) {
        record(position.exitedAt, new Decimal(position.dust.costBasis).neg());
      }
    }
    }, timeZone);
    if (timeZone === "UTC") this.daily = activity;
    else this.localDaily = activity;
    return activity;
  }

  fills(offset: number): TerminalPaperFillPage {
    const rows = this.database.connection.prepare(`SELECT f.position_id,f.observed_at,f.side,f.quantity,f.notional,f.fee_asset,f.fee_amount,p.symbol
      FROM spot_fills f JOIN spot_positions p ON p.id=f.position_id ORDER BY f.id DESC LIMIT ? OFFSET ?`)
      .all(TERMINAL_PAGE_SIZE + 1, offset) as { position_id: number; observed_at: number; side: string; quantity: string;
        notional: string; fee_asset: string; fee_amount: string; symbol: string }[];
    return fillPage(offset, rows.map((row) => ({ positionId: `spot-${row.position_id}`, instrumentId: `binance:spot:${row.symbol.replace("/", "")}`,
      at: row.observed_at, kind: row.side, quantity: row.quantity, price: new Decimal(row.notional).div(row.quantity).toFixed(),
      fee: row.fee_amount, feeAsset: row.fee_asset, net: null })));
  }

  enter(position: Omit<SpotPosition, "id">, fill: SpotFill, exposure: Decimal): void {
    this.verifyResearchPosition(position);
    let committed = new Decimal(position.entryCost);
    for (const { costBasis } of this.active.values()) committed = committed.plus(costBasis);
    if (fill.side !== "buy" || this.state.control !== "armed" || this.active.has(position.symbol) ||
        committed.gt(this.state.budget) || exposure.gt(this.state.budget) || new Decimal(position.entryCost).gt(this.state.cash)) {
      throw new Error("Spot entry exceeded its durable account or exposure budget.");
    }
    this.commit({ ...position, id: 0 }, fill, new Decimal(position.entryCost).neg());
  }

  exit(position: SpotPosition, fill: SpotFill, step?: Decimal, partial?: ProfitDecision): void {
    if (fill.side !== "sell" || this.state.control === "stopped" || this.active.get(position.symbol) !== position) {
      throw new Error("Spot exit requires the current open position and active protection.");
    }
    const basis = new Decimal(position.costBasis);
    const { remaining, proceeds, basisUsed } = exitAmounts(position.symbol.split("/")[0]!, new Decimal(position.quantity), basis, fill);
    if (Boolean(partial) !== (fill.reason === partialProfitReason) || partial && (!position.profit || position.profit.partialAt !== undefined || position.exitReason ||
        this.state.control !== "armed" || fill.reason !== partialProfitReason || partial.kind !== "partial" || !fill.proof ||
        fill.time <= position.enteredAt || fill.update <= this.lastExitRevision(position.id) || remaining.lte(0) || proceeds.lte(basisUsed) ||
        new Decimal(position.quantity).minus(remaining).gt(new Decimal(position.profit.initialQuantity).div(2)))) {
      throw new Error("Spot partial take-profit must be a fresh, profitable reduction of the current open position.");
    }
    // A completed legal sell may leave only sub-grid base commission residue. Retain it at zero realizable value.
    const dust = !partial && step && fill.proof?.partial === false && this.canRetainDust(remaining, step)
      ? { quantity: remaining.toFixed(), costBasis: basis.minus(basisUsed).toFixed(), step: step.toFixed() } : undefined;
    const used = dust ? basis : basisUsed;
    const closed = remaining.isZero() || Boolean(dust);
    this.commit({ ...position, quantity: closed ? "0" : remaining.toFixed(), costBasis: basis.minus(used).toFixed(),
      proceeds: new Decimal(position.proceeds).plus(proceeds).toFixed(),
      realized: new Decimal(position.realized).plus(proceeds).minus(used).toFixed(),
      fees: new Decimal(position.fees).plus(fill.fee.quoteValue).toFixed(),
      exitReason: partial ? null : fill.reason, exitedAt: closed ? fill.time : null, ...(dust && { dust }),
      ...(partial && { profit: { ...position.profit!, partialAt: fill.time } }),
    }, fill, proceeds, proceeds.minus(used), partial);
    if (dust && position.symbol === "BTC/USDT") this.dust = this.dust.plus(dust.quantity);
  }

  private commit(position: SpotPosition, fill: SpotFill, cashDelta: Decimal, pnl = new Decimal(0), decision?: ProfitDecision): void {
    const open = new Decimal(position.quantity).gt(0);
    const isEntry = position.id === 0;
    const next = { ...this.state, cash: new Decimal(this.state.cash).plus(cashDelta).toFixed(),
      realized: new Decimal(this.state.realized).plus(pnl).toFixed(), fees: new Decimal(this.state.fees).plus(fill.fee.quoteValue).toFixed() };
    const saved = this.database.transaction((db) => {
      if (isEntry) {
        position.id = Number(db.prepare("INSERT INTO spot_positions(symbol, open, payload) VALUES (?, 1, '{}')").run(position.symbol).lastInsertRowid);
      }
      db.prepare("UPDATE spot_positions SET open = ?, payload = ? WHERE id = ?").run(Number(open), JSON.stringify(position), position.id);
      const result = db.prepare(`INSERT INTO spot_fills (position_id, side, observed_at, book_update, book_session, quantity, notional,
        fee_asset, fee_amount, fee_quote, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(position.id, fill.side, fill.time, fill.update, fill.session, fill.quantity, fill.notional,
          fill.fee.asset, fill.fee.amount, fill.fee.quoteValue, fill.reason);
      const proof = fill.proof;
      if (this.research) {
        if (!proof || proof.market.symbol !== position.symbol || !proof.levels.length || proof.levels.length > 12 ||
            !Number.isSafeInteger(proof.bookObservedAt) || proof.bookObservedAt > fill.time || fill.time - proof.bookObservedAt > 2_000) {
          throw new Error("Guarded research fill requires a fresh scoped depth receipt.");
        }
      }
      if (proof) db.prepare("INSERT INTO spot_research_fill_receipts VALUES (?, ?)").run(result.lastInsertRowid, JSON.stringify(proof));
      if (decision) recordProfitDecision(db, position.id, decision);
      db.prepare("UPDATE spot_account SET cash = ?, realized = ?, fees = ? WHERE id = 1").run(next.cash, next.realized, next.fees);
      return position;
    });
    this.state = next;
    if (!isEntry) this.daily = this.localDaily = undefined;
    if (open) this.active.set(saved.symbol, saved);
    else {
      this.active.delete(saved.symbol);
      this.closedCount++;
      this.closedNet = this.closedNet.plus(saved.realized);
    }
    if (isEntry) this.total++;
  }
}
