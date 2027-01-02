import { Decimal } from "decimal.js";
import type { EngineDatabase } from "../persistence/database.js";

export interface PaperProfitState {
  initialStop: string;
  initialQuantity: string;
  entryFee: string;
  partialAt?: number;
  structureKey?: string;
}

export interface PositionStructureReview {
  key: string;
  reason: string;
  exit: boolean;
  trail: string | null;
  evidence: object | null;
}

export type ProfitDecisionSession = { decisionSession?: number | null; decisionSessionId?: string | null };
export type ProfitDecision = ProfitDecisionSession & { at: number; kind: "structure" | "partial" | "breakeven" | "trailing" |
  "residual-review" | "residual-quarantine"; detail: object };

export const partialProfitReason = "partial take-profit";
export const structuralExitReason = "multi-timeframe structure invalidated";
// The paper Spot entry guard already models 20 bps of adverse execution.
export const profitStress = new Decimal("0.002");

export function profitSlice(entry: string, target: string, management: PaperProfitState, sign: 1 | -1, tick: string, step: Decimal.Value) {
  const risk = new Decimal(entry).minus(management.initialStop).mul(sign);
  if (management.partialAt !== undefined || risk.lte(0)) return null;
  const units = new Decimal(entry).plus(risk.mul(sign)).div(tick);
  const trigger = (sign === 1 ? units.ceil() : units.floor()).mul(tick);
  if (trigger.lte(0) || new Decimal(target).minus(trigger).mul(sign).lte(0)) return null;
  const quantity = new Decimal(management.initialQuantity).div(2).div(step).floor().mul(step);
  return quantity.gt(0) ? { trigger, quantity } : null;
}

export function profitStop(input: { stop: string; target: string; mark: Decimal; executable: Decimal;
  sign: 1 | -1; tick: string; breakeven: Decimal | null; trail: string | null }) {
  const { stop, target, mark, executable, sign, tick, breakeven, trail } = input;
  const units = breakeven?.div(new Decimal(1).minus(profitStress.mul(sign))).div(tick);
  const adjusted = units && (sign === 1 ? units.ceil() : units.floor()).mul(tick);
  const valid = (candidate: Decimal) => candidate.gt(0) && candidate.mod(tick).isZero() &&
    [mark, executable, new Decimal(target)].every((price) => price.minus(candidate).mul(sign).gt(0));
  let best = new Decimal(stop);
  let kind: "breakeven" | "trailing" = "breakeven";
  if (adjusted && valid(adjusted) && adjusted.minus(best).mul(sign).gt(0)) best = adjusted;
  if (trail) {
    const level = new Decimal(trail);
    if (valid(level) && level.minus(best).mul(sign).gt(0)) { best = level; kind = "trailing"; }
  }
  return best.eq(stop) ? null : { stop: best.toFixed(), kind };
}

export function createProfitAudit(db: EngineDatabase["connection"]) {
  db.exec(`CREATE TABLE paper_profit_decisions (
    id INTEGER PRIMARY KEY, position_id INTEGER NOT NULL, at INTEGER NOT NULL,
    kind TEXT NOT NULL, detail TEXT NOT NULL CHECK(json_valid(detail))
  ) STRICT;
  CREATE INDEX paper_profit_decisions_position ON paper_profit_decisions(position_id, id);
  CREATE UNIQUE INDEX paper_profit_one_slice ON paper_profit_decisions(position_id) WHERE kind='partial';`);
}

export function recordProfitDecision(db: EngineDatabase["connection"], id: number, decision: ProfitDecision) {
  db.prepare("INSERT INTO paper_profit_decisions(position_id, at, kind, detail) VALUES(?, ?, ?, ?)")
    .run(id, decision.at, decision.kind, JSON.stringify({ ...decision.detail,
      decisionSession: decision.decisionSession, decisionSessionId: decision.decisionSessionId }));
}

export function verifyProfitState(state: PaperProfitState, input: { entry: string; stop: string; sign: 1 | -1;
  initialQuantity: Decimal; entryFee: Decimal; enteredAt: number; partialAt: number | undefined }) {
  const original = new Decimal(state.initialStop);
  if (!original.isFinite() || original.lte(0) || new Decimal(input.entry).minus(original).mul(input.sign).lte(0) ||
      new Decimal(input.stop).minus(original).mul(input.sign).lt(0) || !input.initialQuantity.eq(state.initialQuantity) ||
      !input.entryFee.eq(state.entryFee) || state.partialAt !== input.partialAt ||
      state.partialAt !== undefined && (!Number.isSafeInteger(state.partialAt) || state.partialAt <= input.enteredAt)) {
    throw new Error("Durable paper profit management does not reconcile with its fills and protection.");
  }
}
