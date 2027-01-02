import { createHash } from "node:crypto";
import { Decimal } from "decimal.js";
import { TERMINAL_INTERVALS, type DecisionSessionIdentity, type StrategySettlement, type TerminalInterval,
  type TradingDecisionEvent, type TradingDecisionPage } from "@arbix/shared-types";
import type { EngineDatabase } from "../persistence/database.js";
import { exitCategory } from "./paper-performance.js";

const retention = 1024;
const preAdmissionRetention = 512;
const pageSize = 24;
const settlementLimit = 1024;
const dayMs = 86_400_000;
export type PaperDecisionCapture = Omit<TradingDecisionEvent, "key" | "session" | "sessionId" | "instrument" | "strategy" | "timeframe"> & {
  instrument?: string;
  strategy?: string;
  timeframe?: TerminalInterval;
  scope?: readonly string[];
  repeatKey?: unknown;
};

const decisionRows = `SELECT 'capture-' || id AS key, kind, at, session, session_id AS sessionId, instrument, strategy, timeframe, summary,
  payload AS detail, scope FROM paper_decision_timeline`;
const admissionRows = `SELECT 'admission-' || id AS key, 'admission' AS kind, at, json_extract(payload,'$.session') AS session,
  json_extract(payload,'$.sessionId') AS sessionId,
  json_extract(payload,'$.instrument') AS instrument,
  replace(json_extract(payload,'$.strategy'),'research:','') AS strategy,
  json_extract(payload,'$.detail.interval') AS timeframe, json_extract(payload,'$.reason') AS summary,
  CASE WHEN json_type(payload,'$.detail')='object' THEN json_set(json_extract(payload,'$.detail'),'$.confirmation',json_extract(payload,'$.confirmation'))
    ELSE json_object('recorded',json_extract(payload,'$.detail'),'confirmation',json_extract(payload,'$.confirmation')) END AS detail,
  NULL AS scope FROM paper_admission_journal`;
const spotRows = `SELECT 'spot-' || f.id AS key, CASE f.side WHEN 'buy' THEN 'entry' ELSE 'exit' END AS kind, f.observed_at AS at,
  json_extract(r.payload,'$.decisionSession') AS session, 'binance:spot:' || replace(p.symbol,'/','') AS instrument,
  json_extract(r.payload,'$.decisionSessionId') AS sessionId,
  replace(CASE WHEN instr(json_extract(p.payload,'$.strategyId'),'@')=0 AND json_extract(p.payload,'$.strategyVersion') IS NOT NULL
    THEN json_extract(p.payload,'$.strategyId') || '@' || json_extract(p.payload,'$.strategyVersion') ELSE json_extract(p.payload,'$.strategyId') END,
    'research:','') AS strategy, json_extract(p.payload,'$.researchInterval') AS timeframe,
  COALESCE(json_extract(r.payload,'$.reason'),f.reason) AS summary, json_object('positionId',p.id,'quantity',f.quantity,'notional',f.notional,
    'feeAsset',f.fee_asset,'fee',f.fee_amount,'feeInQuote',f.fee_quote,'bookRevision',f.book_update,
    'depthAt',json_extract(r.payload,'$.bookObservedAt'),'depthSource',json_extract(r.payload,'$.source'),
    'levels',json_extract(r.payload,'$.levels'),'partial',json_extract(r.payload,'$.partial'),
    'entryPrice',json_extract(p.payload,'$.entryPrice'),'stop',json_extract(p.payload,'$.stopLoss'),
    'target',json_extract(p.payload,'$.takeProfit'),'entryAudit',json_extract(r.payload,'$.entryAudit'),'executionReason',f.reason,'entryEvidence',
      CASE WHEN f.side='buy' THEN json_extract(p.payload,'$.guardedResearch.evidence') END,
    'settledPositionNet',CASE WHEN p.open=0 AND f.side='sell' AND f.observed_at=json_extract(p.payload,'$.exitedAt') AND f.id=(
      SELECT latest.id FROM spot_fills latest WHERE latest.position_id=p.id AND latest.side='sell' ORDER BY latest.id DESC LIMIT 1
    ) THEN json_extract(p.payload,'$.realized') END)
    AS detail, NULL AS scope FROM spot_fills f JOIN spot_positions p ON p.id=f.position_id
    LEFT JOIN spot_research_fill_receipts r ON r.fill_id=f.id`;
const futuresRows = `SELECT 'futures-' || r.rowid AS key, CASE r.kind WHEN 'entry' THEN 'entry' WHEN 'funding' THEN 'funding' ELSE 'exit' END AS kind,
  r.at, CASE WHEN json_valid(r.evidence) THEN json_extract(r.evidence,'$.decisionSession') END AS session,
  CASE WHEN json_valid(r.evidence) THEN json_extract(r.evidence,'$.decisionSessionId') END AS sessionId,
  'binance:usdm:' || p.symbol AS instrument, replace(json_extract(p.payload,'$.strategy'),'research:','') AS strategy,
  COALESCE(CASE WHEN json_valid(r.evidence) THEN json_extract(r.evidence,'$.timeframe') END,json_extract(p.payload,'$.researchInterval')) AS timeframe,
  CASE WHEN r.kind='liquidation' THEN 'isolated liquidation' WHEN r.kind='funding' THEN 'Funding receipt'
    ELSE COALESCE(CASE WHEN json_valid(r.evidence) THEN json_extract(r.evidence,'$.reason')
      WHEN r.kind!='entry' THEN r.evidence END,
      CASE WHEN r.kind='entry' THEN 'Paper entry settled' WHEN r.closed_pnl IS NOT NULL THEN json_extract(p.payload,'$.exitReason') END) END AS summary,
  json_object('positionId',p.id,'direction',json_extract(p.payload,'$.side'),'quantity',r.quantity,'price',r.price,'fee',r.fee,'fillNet',r.net,'settledPositionNet',r.closed_pnl,
    'stop',json_extract(p.payload,'$.stop'),'target',json_extract(p.payload,'$.takeProfit'),
    'entryAudit',CASE WHEN r.kind='entry' THEN json_extract(p.payload,'$.entryAudit') END,
    'receipt',CASE WHEN json_valid(r.evidence) THEN json(r.evidence) END) AS detail, NULL AS scope
  FROM futures_receipts r JOIN futures_positions p ON p.id=r.position_id`;

function profitRows(product: "spot" | "futures") {
  return `SELECT '${product}-profit-' || d.id AS key, 'continuation' AS kind, d.at,
    json_extract(d.detail,'$.decisionSession') AS session, json_extract(d.detail,'$.decisionSessionId') AS sessionId,
    'binance:${product === "spot" ? "spot" : "usdm"}:' || replace(p.symbol,'/','') AS instrument,
    replace(json_extract(p.payload,'$.${product === "spot" ? "strategyId" : "strategy"}'),'research:','') AS strategy,
    json_extract(p.payload,'$.researchInterval') AS timeframe,
    CASE d.kind WHEN 'trailing' THEN 'Trailing protection tightened' WHEN 'breakeven' THEN 'Fee-aware breakeven protection tightened'
      ELSE json_extract(d.detail,'$.reason') END AS summary,
    json_set(d.detail,'$.positionId',p.id,'$.managementDecision',d.kind) AS detail, NULL AS scope
    FROM paper_profit_decisions d JOIN ${product}_positions p ON p.id=d.position_id WHERE d.kind!='partial'`;
}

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
  const session = field("session", /^(?:\d{13}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|unknown)$/);
  const before = field("before", /^\d{13}:(?:spot(?:-profit)?|futures(?:-profit)?|capture|admission)-\d{1,12}$/);
  const [boundary, boundaryKey] = before?.split(":") ?? [];
  return { from, until: date ? from + dayMs : Number.MAX_SAFE_INTEGER,
    instrument: field("instrument", /^(?:(?:binance:(?:spot|usdm):)?[a-z0-9]{2,30})$/i)?.toUpperCase() ?? null,
    strategy: field("strategy", /^[a-z0-9-]{2,32}$/i)?.toLowerCase() ?? null, timeframe,
    session: session && /^\d+$/.test(session) ? Number(session) : null,
    sessionId: session?.includes("-") ? session : null, unknownSession: session === "unknown" ? 1 : 0,
    beforeAt: boundary ? Number(boundary) : Number.MAX_SAFE_INTEGER, beforeKey: boundaryKey ?? "", limit: pageSize + 1 };
}

/** Observational data shares the paper database. Financial rows are projected from their original receipts. */
import { exitModel } from "../research/experimental-exits.js";
import { experimentNames, type Variant } from "../research/experimental-paper.js";

export function paperDecisionTimeline(db: EngineDatabase, spot: EngineDatabase | undefined, futures: EngineDatabase | undefined,
  sessionAt: () => number | null, sessionId: () => string | null = () => null, experiment?: string, exits?: string) {
  const { connection } = db;
  connection.exec(`CREATE TABLE IF NOT EXISTS paper_decision_timeline (
    id INTEGER PRIMARY KEY, digest TEXT UNIQUE, kind TEXT NOT NULL, at INTEGER NOT NULL, session INTEGER NOT NULL,
    instrument TEXT, strategy TEXT, timeframe TEXT, summary TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)),
    scope TEXT NOT NULL CHECK(json_valid(scope)), session_id TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS paper_decision_sessions (
    id TEXT PRIMARY KEY, startedAt INTEGER NOT NULL, mode TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS paper_decision_time ON paper_decision_timeline(at DESC,id DESC);`);
  if (!connection.prepare("SELECT 1 FROM pragma_table_info('paper_decision_timeline') WHERE name='session_id'").get()) {
    connection.exec("ALTER TABLE paper_decision_timeline ADD COLUMN session_id TEXT");
  }
  const startSession = connection.prepare("INSERT INTO paper_decision_sessions VALUES (?, ?, ?)");
  const known = new Set<string>((connection.prepare("SELECT digest FROM paper_decision_timeline").pluck().all()) as string[]);
  const insert = connection.prepare(`INSERT INTO paper_decision_timeline
    (digest,kind,at,session,instrument,strategy,timeframe,summary,payload,scope,session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const trim = (filter: string, limit: number) => connection.prepare(`DELETE FROM paper_decision_timeline WHERE ${filter} AND id <=
    (SELECT id FROM paper_decision_timeline WHERE ${filter} ORDER BY id DESC LIMIT 1 OFFSET ${limit}) RETURNING digest`);
  const trimObservations = trim("kind <> 'pre-admission'", retention);
  const trimPreAdmissions = trim("kind = 'pre-admission'", preAdmissionRetention);
  const save = connection.transaction((items: readonly PaperDecisionCapture[], session: number, id: string | null) => {
    const added: string[] = [];
    let observed = false, preAdmission = false;
    for (const item of items) {
      const identity = JSON.stringify([id ?? session, item.kind, item.instrument, item.strategy, item.timeframe, item.repeatKey ?? [item.at, item.summary]]);
      const digest = createHash("sha256").update(identity).digest("hex");
      if (known.has(digest) || added.includes(digest)) continue;
      const payload = JSON.stringify(item.detail ?? null);
      const bounded = Buffer.byteLength(payload) <= 12_288 ? payload : JSON.stringify({ unavailable: "Detail exceeds the timeline byte budget." });
      insert.run(digest, item.kind, item.at, session, item.instrument ?? null, item.strategy ?? null, item.timeframe ?? null,
        item.summary, bounded, JSON.stringify(item.scope ?? []), id);
      added.push(digest);
      if (item.kind === "pre-admission") preAdmission = true;
      else observed = true;
    }
    const expired = [...(observed ? trimObservations.pluck().all() as string[] : []),
      ...(preAdmission ? trimPreAdmissions.pluck().all() as string[] : [])];
    return { added, expired };
  });
  const filters = `at>=@from AND at<@until
      AND (@session IS NULL OR session=@session AND sessionId IS NULL) AND (@sessionId IS NULL OR sessionId=@sessionId)
      AND (@unknownSession=0 OR session IS NULL AND sessionId IS NULL)
      AND (@strategy IS NULL OR strategy=@strategy OR strategy LIKE @strategy || '@%')
      AND (@timeframe IS NULL OR timeframe=@timeframe)
      AND (@instrument IS NULL OR upper(instrument)=@instrument OR upper(instrument) LIKE '%:' || @instrument OR EXISTS
        (SELECT 1 FROM json_each(scope) WHERE upper(value)=@instrument OR upper(value) LIKE '%:' || @instrument))`;
  function pageQuery(database: EngineDatabase, source: string) {
    return database.connection.prepare(`SELECT key,kind,at,session,sessionId,instrument,strategy,timeframe,summary,detail FROM (${source})
      WHERE ${filters} AND (at<@beforeAt OR at=@beforeAt AND key<@beforeKey) ORDER BY at DESC,key DESC LIMIT @limit`);
  }
  const queries = [pageQuery(db, decisionRows), pageQuery(db, admissionRows)];
  if (spot) queries.push(pageQuery(spot, spotRows));
  if (futures) queries.push(pageQuery(futures, futuresRows));
  for (const [product, ledger] of [["spot", spot], ["futures", futures]] as const) {
    if (ledger?.connection.prepare("SELECT 1 FROM sqlite_master WHERE name='paper_profit_decisions' AND type='table'").get()) {
      queries.push(pageQuery(ledger, profitRows(product)));
    }
  }
  const sessions = connection.prepare("SELECT DISTINCT session FROM paper_decision_timeline WHERE session_id IS NULL ORDER BY session DESC LIMIT 32").pluck();
  const identities = connection.prepare("SELECT id, startedAt, mode FROM paper_decision_sessions ORDER BY startedAt DESC, rowid DESC LIMIT 32");
  const closes = [spot && [spot, spotRows], futures && [futures, futuresRows]].flatMap((item) => {
    if (!item) return [];
    const [database, source] = item as [EngineDatabase, string];
    return [database.connection.prepare(`SELECT key, at, instrument, strategy, json_extract(detail,'$.direction') AS direction, json_extract(detail,'$.settledPositionNet') AS net FROM (${source})
      WHERE ${filters} AND kind='exit' AND net IS NOT NULL ORDER BY at DESC,key DESC LIMIT ${settlementLimit + 1}`)];
  });
  function settlements(query: ReturnType<typeof parseQuery>) {
    const all = closes.flatMap((stmt) => stmt.all(query) as { key: string; at: number; instrument: string; strategy: string | null; direction: string | null; net: string }[])
      .sort(compareEvents);
    const groups = new Map<string, { row: StrategySettlement; net: Decimal; peak: Decimal; drawdown: Decimal }>();
    for (const close of all.slice(0, settlementLimit).reverse()) {
      const product = close.instrument.startsWith("binance:spot:") ? "spot" : "usdm";
      const direction = experiment ? product === "spot" ? "BUY" : close.direction ?? "Unrecorded" : null;
      const key = JSON.stringify([product, close.strategy, direction]);
      const result = groups.get(key) ?? { row: { product, strategy: close.strategy, sampleSize: 0, net: "0", expectancy: "0", drawdown: "0" },
        net: new Decimal(0), peak: new Decimal(0), drawdown: new Decimal(0) };
      result.row.sampleSize++;
      if (experiment) {
        const name = close.strategy?.split("@")[0] as Variant;
        result.row.variant = (experimentNames[name] ?? close.strategy ?? "Unrecorded") + " " + direction + " RR " + experiment + (exits && name in experimentNames ? " / " + exitModel(exits,name) : "");
        const net = new Decimal(close.net);
        result.row.wins = (result.row.wins ?? 0) + Number(net.gt(0));
        result.row.losses = (result.row.losses ?? 0) + Number(net.lt(0));
      }
      result.net = result.net.plus(close.net);
      result.peak = Decimal.max(result.peak, result.net);
      result.drawdown = Decimal.max(result.drawdown, result.peak.minus(result.net));
      groups.set(key, result);
    }
    return { limited: all.length > settlementLimit, rows: [...groups.values()].map(({ row, net, drawdown }) =>
      ({ ...row, net: net.toFixed(), expectancy: net.div(row.sampleSize).toFixed(), drawdown: drawdown.toFixed() })) };
  }
  let dropped = 0;
  return {
    register(session: DecisionSessionIdentity): void {
      startSession.run(session.id, session.startedAt, session.mode);
    },
    record(items: readonly PaperDecisionCapture[]): void {
      const session = sessionAt();
      if (!session || !items.length) return;
      try {
        const result = save(items, session, sessionId());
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
        .sort(compareEvents);
      const rows = candidates.slice(0, pageSize).map((item) => {
        const detail = item.detail === null ? null : JSON.parse(item.detail) as Record<string, unknown> | null;
        if (item.key.startsWith("spot-") && typeof detail?.quantity === "string" && typeof detail.notional === "string") {
          detail.price = new Decimal(detail.notional).div(detail.quantity).toFixed();
        }
        return { ...item, summary: item.summary ?? "Recorded detail unavailable.", detail,
          ...(item.kind === "exit" && { exitCategory: exitCategory(item.summary) }) };
      });
      const last = rows.at(-1);
      return { available: true, rows, next: candidates.length > pageSize && last ? `${last.at}:${last.key}` : null,
        sessions: sessions.all() as number[], sessionIdentities: identities.all() as DecisionSessionIdentity[], settlements: settlements(query), dropped };
    },
  };
}

function compareEvents(a: { at: number; key: string }, b: { at: number; key: string }) {
  return b.at - a.at || (a.key < b.key ? 1 : a.key > b.key ? -1 : 0);
}
