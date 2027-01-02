import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import type { TerminalPaperRiskScope } from "@arbix/shared-types";
import { Decimal } from "decimal.js";
import type { PaperPeerRisk } from "../futures/futures-paper-runtime.js";
import type { EngineDatabase } from "../persistence/database.js";
import { exitAssignment } from "../research/experimental-exits.js";
import { experimentalRatio, cohortPercentKeys, cohortReceiptName, continuousResearchPaths } from "../research/continuous-research-profile.js";
import { expandedResearchCapital } from "./paper-capital-limit.js";

const scopes = ["spot", "usdm", "combined"] as const;
type Scope = typeof scopes[number];
const capital = { spot: expandedResearchCapital.wallet, usdm: expandedResearchCapital.wallet, combined: expandedResearchCapital.ceiling };
const labels = { spot: "Spot", usdm: "Futures", combined: "Combined" };
type Sides = Record<"spot" | "futures", PaperPeerRisk>;
type Values = Record<Scope, Decimal | null>;
type RiskRow = { scope: Scope; peak: string; lockedAt: number | null };

function physicalFile(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1 || relative(path, realpathSync(path)))) {
    throw new Error("Paper cohort requires physical receipt and ledger files.");
  }
  return stat;
}

export function preparePaperCohort(directory: string, environment: NodeJS.ProcessEnv, at: number) {
  const percent = (key: typeof cohortPercentKeys[number]) => {
    const value = environment[key] ?? "";
    if (!/^\d(?:\.\d{1,4})?$/.test(value) || new Decimal(value).lte(0) || new Decimal(value).gt(5)) {
      throw new Error(`Invalid ${key}. The isolated research limit must be greater than 0 and at most 5 percent.`);
    }
    return new Decimal(value).toFixed();
  };
  const percentages = { spot: percent(cohortPercentKeys[0]), usdm: percent(cohortPercentKeys[1]), combined: percent(cohortPercentKeys[2]) };
  const experiment = experimentalRatio(basename(directory));
  const exits = exitAssignment(basename(directory));
  const path = join(directory, cohortReceiptName);
  const { spot, futures } = continuousResearchPaths(directory);
  const receipt = physicalFile(path);
  const existing = [spot, futures].map((file) => {
    const ledger = physicalFile(file);
    if (!ledger && ["-wal", "-shm", ".writer.lock", ".writer.lock.recovery"].some((suffix) => physicalFile(file + suffix))) {
      throw new Error("Paper cohort ledger is missing while its writer or SQLite sidecars remain.");
    }
    return ledger;
  });
  if (receipt ? !existing.every(Boolean) : existing.some(Boolean)) {
    throw new Error("Paper cohort receipt and both ledgers must stay together. Restore the reconciled pair before launching.");
  }
  let id = randomUUID();
  let createdAt = at;
  if (receipt) {
    if (receipt.size > 4096) throw new Error("Invalid paper cohort receipt size.");
    const saved = JSON.parse(readFileSync(path, "utf8"));
    if (saved?.version !== 1 || saved.experiment !== experiment || saved.exits !== exits || typeof saved.id !== "string" || !/^[a-f0-9-]{36}$/.test(saved.id) ||
        !Number.isSafeInteger(saved.createdAt) || saved.createdAt <= 0 || saved.createdAt > at ||
        scopes.some((scope) => saved.percentages?.[scope] !== percentages[scope])) {
      throw new Error("Paper cohort configuration differs from its durable receipt. Restore the original settings.");
    }
    id = saved.id;
    createdAt = saved.createdAt;
  }
  return { id, createdAt, percentages, ...(experiment && { experiment, exits }), existing: !!receipt, path };
}

export type PaperCohortDefinition = ReturnType<typeof preparePaperCohort>;
export const paperCohortLimit = (definition: PaperCohortDefinition, scope: Scope) =>
  new Decimal(capital[scope]).mul(definition.percentages[scope]).div(100).toFixed();

export class PaperCohortRisk {
  private readonly rows = new Map<Scope, RiskRow>();
  readonly limits: Record<Scope, string>;
  issue: string | null = null;

  constructor(readonly definition: PaperCohortDefinition, private readonly storage: EngineDatabase, spot: EngineDatabase) {
    const { id, createdAt, percentages, existing, path } = definition;
    this.limits = { spot: paperCohortLimit(definition, "spot"), usdm: paperCohortLimit(definition, "usdm"),
      combined: paperCohortLimit(definition, "combined") };
    for (const ledger of [spot, storage]) {
      if (!existing) {
        ledger.connection.exec("CREATE TABLE paper_cohort_binding (id TEXT PRIMARY KEY) STRICT");
        ledger.connection.prepare("INSERT INTO paper_cohort_binding VALUES(?)").run(id);
      }
      const bindings = ledger.connection.prepare("SELECT id FROM paper_cohort_binding").all() as { id: string }[];
      if (bindings.length !== 1 || bindings[0]!.id !== id) throw new Error("Paper cohort ledger does not match its durable identity.");
    }
    const db = storage.connection;
    if (!existing) {
      db.transaction(() => {
        db.exec(`CREATE TABLE paper_cohort_risk (
          scope TEXT PRIMARY KEY, risk_percent TEXT NOT NULL, peak TEXT NOT NULL, locked_at INTEGER
        ) STRICT`);
        const insert = db.prepare("INSERT INTO paper_cohort_risk VALUES(?,?,?,NULL)");
        for (const scope of scopes) insert.run(scope, percentages[scope], capital[scope]);
      }).immediate();
    }
    const rows = db.prepare("SELECT scope,risk_percent AS percent,peak,locked_at AS lockedAt FROM paper_cohort_risk").all() as (RiskRow & { percent: string })[];
    for (const row of rows) {
      if (!scopes.includes(row.scope) || row.percent !== percentages[row.scope] || !/^\d{1,24}(?:\.\d{1,30})?$/.test(row.peak) ||
          new Decimal(row.peak).lt(capital[row.scope]) || row.lockedAt !== null &&
          (!Number.isSafeInteger(row.lockedAt) || row.lockedAt < createdAt)) throw new Error("Invalid durable paper cohort risk state.");
      this.rows.set(row.scope, row);
    }
    if (this.rows.size !== scopes.length) throw new Error("Incomplete durable paper cohort risk state.");
    if (!existing) writeFileSync(path, JSON.stringify({ version: 1, id, createdAt, percentages, experiment: definition.experiment, exits: definition.exits }), { flag: "wx" });
  }

  private amounts(sides: Sides, key: "equity" | "loss"): Values {
    const spot = sides.spot[key] === null ? null : new Decimal(sides.spot[key]);
    const usdm = sides.futures[key] === null ? null : new Decimal(sides.futures[key]);
    return { spot, usdm, combined: spot !== null && usdm !== null ? spot.plus(usdm) : null };
  }

  observe(sides: Sides, at: number): void {
    if (this.issue) return;
    try {
      const values = this.amounts(sides, "equity");
      const changed: RiskRow[] = [];
      for (const scope of scopes) {
        const equity = values[scope];
        if (equity === null) continue;
        const before = this.rows.get(scope)!;
        const peak = Decimal.max(before.peak, equity);
        const lockedAt = before.lockedAt ?? (peak.minus(equity).gte(this.limits[scope]) ? at : null);
        if (!peak.eq(before.peak) || lockedAt !== before.lockedAt) changed.push({ scope, peak: peak.toFixed(), lockedAt });
      }
      if (!changed.length) return;
      const db = this.storage.connection;
      db.transaction(() => {
        const update = db.prepare("UPDATE paper_cohort_risk SET peak=?, locked_at=? WHERE scope=?");
        for (const row of changed) {
          if (update.run(row.peak, row.lockedAt, row.scope).changes !== 1) throw new Error("Missing cohort risk row.");
        }
      }).immediate();
      for (const row of changed) this.rows.set(row.scope, row);
    } catch {
      this.issue = "Paper cohort risk journal failed. New entries are blocked.";
    }
  }

  exits(scope: Scope) { return this.rows.get(scope)!.lockedAt !== null; }

  view(sides: Sides): Record<Scope, TerminalPaperRiskScope> {
    const values = this.amounts(sides, "equity");
    const reserves = this.amounts(sides, "loss");
    const project = (scope: Scope): TerminalPaperRiskScope => {
      const equity = values[scope];
      const reserve = reserves[scope];
      const row = this.rows.get(scope)!;
      const drawdown = equity === null ? null : Decimal.max(0, new Decimal(row.peak).minus(equity));
      const remaining = row.lockedAt !== null ? "0" : this.issue || drawdown === null || reserve === null ? null
        : Decimal.max(0, new Decimal(this.limits[scope]).minus(drawdown).minus(reserve)).toFixed();
      return { capital: capital[scope], limitPercent: this.definition.percentages[scope], limit: this.limits[scope],
        pnl: equity?.minus(capital[scope]).toFixed() ?? null, drawdown: drawdown?.toFixed() ?? null,
        reserve: reserve?.toFixed() ?? null, remaining, lockedAt: row.lockedAt };
    };
    return { spot: project("spot"), usdm: project("usdm"), combined: project("combined") };
  }

  blocker(view: Record<Scope, TerminalPaperRiskScope>, scope: Scope, loss = "0") {
    const risk = view[scope];
    if (this.issue) return this.issue;
    if (risk.lockedAt !== null) return `${labels[scope]} cohort loss limit reached. New entries are locked.`;
    if (risk.remaining === null) return `${labels[scope]} cohort loss evidence is unavailable.`;
    if (new Decimal(risk.remaining).lte(0) || new Decimal(risk.remaining).lt(loss)) {
      return `${labels[scope]} cohort loss headroom is ${risk.remaining} USDT. Proposed risk charge is ${loss} USDT.`;
    }
    return null;
  }
}
