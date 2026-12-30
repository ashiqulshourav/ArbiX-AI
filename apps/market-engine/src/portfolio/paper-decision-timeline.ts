import { createHash } from "node:crypto";
import { Decimal } from "decimal.js";
import { TERMINAL_INTERVALS, type TerminalInterval, type TradingDecisionEvent, type TradingDecisionPage } from "@arbix/shared-types";
import type { EngineDatabase } from "../persistence/database.js";

const retention = 1024;
const pageSize = 24;
const dayMs = 86_400_000;
export type PaperDecisionCapture = Omit<TradingDecisionEvent, "key" | "session" | "instrument" | "strategy" | "timeframe"> & {
  instrument?: string;
  strategy?: string;
  timeframe?: TerminalInterval;
  scope?: readonly string[];
  repeatKey?: unknown;
};

const decisionRows = `SELECT 'capture-' || id AS key, kind, at, session, instrument, strategy, timeframe, summary,
  payload AS detail, scope FROM paper_decision_timeline`;
const admissionRows = `SELECT 'admission-' || id AS key, 'admission' AS kind, at, json_extract(payload,'$.session') AS session,
  json_extract(payload,'$.instrument') AS instrument,
  replace(json_extract(payload,'$.strategy'),'research:','') AS strategy,
  json_extract(payload,'$.detail.interval') AS timeframe, json_extract(payload,'$.reason') AS summary,
  CASE WHEN json_type(payload,'$.detail')='object' THEN json_set(json_extract(payload,'$.detail'),'$.confirmation',json_extract(payload,'$.confirmation'))
    ELSE json_object('recorded',json_extract(payload,'$.detail'),'confirmation',json_extract(payload,'$.confirmation')) END AS detail,
  NULL AS scope FROM paper_admission_journal`;
const spotRows = `SELECT 'spot-' || f.id AS key, CASE f.side WHEN 'buy' THEN 'entry' ELSE 'exit' END AS kind, f.observed_at AS at,
  json_extract(r.payload,'$.decisionSession') AS session, 'binance:spot:' || replace(p.symbol,'/','') AS instrument,
  replace(json_extract(p.payload,'$.strategyId'),'research:','') AS strategy, json_extract(p.payload,'$.researchInterval') AS timeframe,
  f.reason AS summary, json_object('positionId',p.id,'quantity',f.quantity,'notional',f.notional,
    'feeAsset',f.fee_asset,'fee',f.fee_amount,'feeInQuote',f.fee_quote,'bookRevision',f.book_update,
    'depthAt',json_extract(r.payload,'$.bookObservedAt'),'depthSource',json_extract(r.payload,'$.source'),
    'levels',json_extract(r.payload,'$.levels'),'partial',json_extract(r.payload,'$.partial'),
    'entryPrice',json_extract(p.payload,'$.entryPrice'),'stop',json_extract(p.payload,'$.stopLoss'),
    'target',json_extract(p.payload,'$.takeProfit'),'entryEvidence',
      CASE WHEN f.side='buy' THEN json_extract(p.payload,'$.guardedResearch.evidence') END,
    'settledPositionNet',CASE WHEN f.side='sell' AND f.observed_at=json_extract(p.payload,'$.exitedAt') AND f.id=(
      SELECT latest.id FROM spot_fills latest WHERE latest.position_id=p.id AND latest.side='sell' ORDER BY latest.id DESC LIMIT 1
    ) THEN json_extract(p.payload,'$.realized') END)
    AS detail, NULL AS scope FROM spot_fills f JOIN spot_positions p ON p.id=f.position_id
    LEFT JOIN spot_research_fill_receipts r ON r.fill_id=f.id`;
const futuresRows = `SELECT 'futures-' || r.rowid AS key, CASE r.kind WHEN 'entry' THEN 'entry' WHEN 'funding' THEN 'funding' ELSE 'exit' END AS kind,
  r.at, CASE WHEN json_valid(r.evidence) THEN json_extract(r.evidence,'$.decisionSession') END AS session,
  'binance:usdm:' || p.symbol AS instrument, replace(json_extract(p.payload,'$.strategy'),'research:','') AS strategy,
  CASE WHEN json_valid(r.evidence) THEN json_extract(r.evidence,'$.timeframe') END AS timeframe,
  CASE WHEN r.kind='liquidation' THEN 'isolated liquidation' WHEN r.kind='entry' THEN 'Paper entry settled' WHEN r.kind='funding' THEN 'Funding receipt'
    WHEN json_valid(r.evidence) THEN json_extract(r.evidence,'$.reason') ELSE r.evidence END AS summary,
  json_object('positionId',p.id,'quantity',r.quantity,'price',r.price,'fee',r.fee,'fillNet',r.net,'settledPositionNet',r.closed_pnl,
    'stop',json_extract(p.payload,'$.stop'),'target',json_extract(p.payload,'$.takeProfit'),
    'receipt',CASE WHEN json_valid(r.evidence) THEN json(r.evidence) END) AS detail, NULL AS scope
  FROM futures_receipts r JOIN futures_positions p ON p.id=r.position_id`;

function parseQuery(value: Record<string, unknown>) {
  function field(key: string, pattern: RegExp): string | null {
    const item = value[key];
    if (item === undefined || item === "") return null;
    if (typeof item !== "string" || !pattern.test(item)) throw new Error(`Invalid timeline ${key}.`);
    return item;
  }
  const date = field("date", /^\d{4}-\d{2}-\d{2}$/);
  const from = date === null ? 0 : Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(from) || date && new Date(from).toISOString().slice(0, 10) !== date) throw new Error("Invalid timeline date.");
  const timeframe = field("timeframe", /^[a-z0-9]{2,3}$/i);
  if (timeframe && !TERMINAL_INTERVALS.includes(timeframe as TerminalInterval)) throw new Error("Invalid timeline timeframe.");
  const session = field("session", /^(?:\d{13}|unknown)$/);
  const before = field("before", /^\d{13}:(?:spot|futures|capture|admission)-\d{1,12}$/);
  const [boundary, boundaryKey] = before?.split(":") ?? [];
  return { from, until: date ? from + dayMs : Number.MAX_SAFE_INTEGER,
    instrument: field("instrument", /^(?:(?:binance:(?:spot|usdm):)?[a-z0-9]{2,30})$/i)?.toUpperCase() ?? null,
    strategy: field("strategy", /^[a-z0-9-]{2,32}$/i)?.toLowerCase() ?? null, timeframe,
    session: session === null || session === "unknown" ? null : Number(session), unknownSession: session === "unknown" ? 1 : 0,
    beforeAt: boundary ? Number(boundary) : Number.MAX_SAFE_INTEGER, beforeKey: boundaryKey ?? "", limit: pageSize + 1 };
}

/** Observational data shares the paper database. Financial rows are projected from their original receipts. */
export function paperDecisionTimeline(db: EngineDatabase, spot: EngineDatabase | undefined, futures: EngineDatabase | undefined,
  sessionAt: () => number | null) {
  const { connection } = db;
  connection.exec(`CREATE TABLE IF NOT EXISTS paper_decision_timeline (
    id INTEGER PRIMARY KEY, digest TEXT UNIQUE, kind TEXT NOT NULL, at INTEGER NOT NULL, session INTEGER NOT NULL,
    instrument TEXT, strategy TEXT, timeframe TEXT, summary TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)),
    scope TEXT NOT NULL CHECK(json_valid(scope))
  ) STRICT;
  CREATE INDEX IF NOT EXISTS paper_decision_time ON paper_decision_timeline(at DESC,id DESC);`);
  const known = new Set<string>((connection.prepare("SELECT digest FROM paper_decision_timeline").pluck().all()) as string[]);
  const insert = connection.prepare(`INSERT INTO paper_decision_timeline
    (digest,kind,at,session,instrument,strategy,timeframe,summary,payload,scope) VALUES (?,?,?,?,?,?,?,?,?,?)`);
  const trim = connection.prepare(`DELETE FROM paper_decision_timeline WHERE id <=
    (SELECT id FROM paper_decision_timeline ORDER BY id DESC LIMIT 1 OFFSET ${retention}) RETURNING digest`);
  const save = connection.transaction((items: readonly PaperDecisionCapture[], session: number) => {
    const added: string[] = [];
    for (const item of items) {
      const identity = JSON.stringify([session, item.kind, item.instrument, item.strategy, item.timeframe, item.repeatKey ?? [item.at, item.summary]]);
      const digest = createHash("sha256").update(identity).digest("hex");
      if (known.has(digest) || added.includes(digest)) continue;
      const payload = JSON.stringify(item.detail ?? null);
      const bounded = Buffer.byteLength(payload) <= 12_288 ? payload : JSON.stringify({ unavailable: "Detail exceeds the timeline byte budget." });
      insert.run(digest, item.kind, item.at, session, item.instrument ?? null, item.strategy ?? null, item.timeframe ?? null,
        item.summary, bounded, JSON.stringify(item.scope ?? []));
      added.push(digest);
    }
    return { added, expired: added.length ? trim.pluck().all() as string[] : [] };
  });
  function pageQuery(database: EngineDatabase, source: string) {
    return database.connection.prepare(`SELECT key,kind,at,session,instrument,strategy,timeframe,summary,detail FROM (${source})
      WHERE at>=@from AND at<@until AND (at<@beforeAt OR at=@beforeAt AND key<@beforeKey)
      AND (@session IS NULL OR session=@session) AND (@unknownSession=0 OR session IS NULL)
      AND (@strategy IS NULL OR strategy=@strategy OR strategy LIKE @strategy || '@%')
      AND (@timeframe IS NULL OR timeframe=@timeframe)
      AND (@instrument IS NULL OR upper(instrument)=@instrument OR upper(instrument) LIKE '%:' || @instrument OR EXISTS
        (SELECT 1 FROM json_each(scope) WHERE upper(value)=@instrument OR upper(value) LIKE '%:' || @instrument))
      ORDER BY at DESC,key DESC LIMIT @limit`);
  }
  const queries = [pageQuery(db, decisionRows), pageQuery(db, admissionRows)];
  if (spot) queries.push(pageQuery(spot, spotRows));
  if (futures) queries.push(pageQuery(futures, futuresRows));
  const sessions = connection.prepare("SELECT DISTINCT session FROM paper_decision_timeline ORDER BY session DESC LIMIT 32").pluck();
  let dropped = 0;
  return {
    record(items: readonly PaperDecisionCapture[]): void {
      const session = sessionAt();
      if (!session || !items.length) return;
      try {
        const result = save(items, session);
        for (const key of result.added) known.add(key);
        for (const key of result.expired) known.delete(key);
      } catch {
        if (!dropped) console.warn("Paper decision timeline could not persist an observation.");
        dropped += items.length;
      }
    },
    page(input: Record<string, unknown>): TradingDecisionPage {
      const query = parseQuery(input);
      const candidates = queries.flatMap((stmt) => stmt.all(query) as (TradingDecisionEvent & { detail: string | null })[])
        .sort((a, b) => b.at - a.at || (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
      const rows = candidates.slice(0, pageSize).map((item) => {
        const detail = item.detail === null ? null : JSON.parse(item.detail) as Record<string, unknown> | null;
        if (item.key.startsWith("spot-") && typeof detail?.quantity === "string" && typeof detail.notional === "string") {
          detail.price = new Decimal(detail.notional).div(detail.quantity).toFixed();
        }
        return { ...item, summary: item.summary ?? "Recorded detail unavailable.", detail };
      });
      const last = rows.at(-1);
      return { available: true, rows, next: candidates.length > pageSize && last ? `${last.at}:${last.key}` : null,
        sessions: sessions.all() as number[], dropped };
    },
  };
}
