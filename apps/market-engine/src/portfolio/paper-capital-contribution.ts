import type { EngineDatabase } from "../persistence/database.js";
import { Decimal } from "decimal.js";
import { expandedResearchCapital } from "./paper-capital-limit.js";

export function createPaperCapitalAudit(db: EngineDatabase["connection"]) {
  db.exec(`CREATE TABLE paper_capital_contributions (
    id INTEGER PRIMARY KEY CHECK(id=1), at INTEGER NOT NULL CHECK(at>0), migration_id TEXT NOT NULL,
    before_capital TEXT NOT NULL CHECK(before_capital='20'), contribution TEXT NOT NULL CHECK(contribution='80'),
    after_capital TEXT NOT NULL CHECK(after_capital='100')
  ) STRICT;`);
}

export function auditPaperCapitalContribution(db: EngineDatabase["connection"], budget: string) {
  const row = db.prepare("SELECT at, migration_id, contribution, after_capital FROM paper_capital_contributions").get() as
    { at: number; migration_id: string; contribution: string; after_capital: string } | undefined;
  if (row && (row.after_capital !== budget || !/^[a-f0-9-]{36}$/.test(row.migration_id))) {
    throw new Error("Simulated capital contribution does not reconcile with the configured wallet.");
  }
  return row && { at: row.at, migrationId: row.migration_id, contribution: row.contribution };
}

export function recordPaperCapitalContribution(db: EngineDatabase["connection"], at: number, id: string) {
  if (!Number.isSafeInteger(at) || at <= 0 || !/^[a-f0-9-]{36}$/.test(id)) throw new Error("Invalid simulated capital migration identity.");
  db.prepare("INSERT INTO paper_capital_contributions VALUES(1,?,?,'20',?,?)")
    .run(at, id, expandedResearchCapital.contribution, expandedResearchCapital.wallet);
}

export function relocateExpandedPaperPortfolio(db: EngineDatabase["connection"], targetSpot: string, targetFutures: string, migrationId: string) {
  db.transaction(() => {
    const origin = db.prepare("SELECT profile FROM futures_portfolio_binding WHERE id=1").pluck().get();
    const contribution = auditPaperCapitalContribution(db, expandedResearchCapital.wallet);
    if (typeof origin !== "string" || !origin.startsWith("combined:") || origin === `combined:${targetSpot}` ||
        contribution?.migrationId !== migrationId) throw new Error("A reconciled isolated portfolio copy is required for relocation.");
    db.exec(`CREATE TABLE paper_portfolio_relocation (
      id INTEGER PRIMARY KEY CHECK(id=1), original_profile TEXT NOT NULL, spot_path TEXT NOT NULL,
      futures_path TEXT NOT NULL, migration_id TEXT NOT NULL, prior_peak TEXT
    ) STRICT;`);
    const peak = db.prepare("SELECT equity FROM paper_terminal_peak WHERE profile=?").pluck().get(origin) as string | undefined;
    db.prepare("INSERT INTO paper_portfolio_relocation VALUES(1,?,?,?,?,?)").run(origin, targetSpot, targetFutures, migrationId, peak ?? null);
    // Shift only the risk baseline. Previously sampled equity and all trading P&L stay unchanged.
    if (peak !== undefined) db.prepare("UPDATE paper_terminal_peak SET equity=? WHERE profile=?")
      .run(new Decimal(peak).plus(new Decimal(expandedResearchCapital.contribution).mul(2)).toFixed(), origin);
  }).immediate();
}
