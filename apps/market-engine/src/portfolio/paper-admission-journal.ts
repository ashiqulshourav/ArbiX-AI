import type { EngineDatabase } from "../persistence/database.js";

export interface PaperAdmissionEvidence {
  product: "spot" | "usdm";
  instrument: string;
  strategy: string;
  confirmation: number;
  signalId?: string;
  at: number;
  session?: number | null;
  sessionId?: string | null;
  reason: string;
  detail: () => unknown;
}

const retention = 512;

/** Candidate diagnostics only. Position and fill tables remain the financial source of truth. */
export function paperAdmissionJournal({ connection }: EngineDatabase) {
  connection.exec(`CREATE TABLE IF NOT EXISTS paper_admission_journal (
    id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, at INTEGER NOT NULL,
    payload TEXT NOT NULL CHECK(json_valid(payload))
  ) STRICT`);
  const known = new Set((connection.prepare("SELECT key FROM paper_admission_journal").all() as { key: string }[]).map(({ key }) => key));
  const insert = connection.prepare("INSERT OR IGNORE INTO paper_admission_journal (key, at, payload) VALUES (?, ?, ?)");
  const trim = connection.prepare(`DELETE FROM paper_admission_journal WHERE id <= (
    SELECT id FROM paper_admission_journal ORDER BY id DESC LIMIT 1 OFFSET ${retention}) RETURNING key`);
  const save = connection.transaction((key: string, item: PaperAdmissionEvidence) => {
    const payload = JSON.stringify({ ...item, detail: item.detail() });
    if (Buffer.byteLength(payload) > 16_384) throw new Error("Paper admission diagnostic exceeds its byte budget.");
    insert.run(key, item.at, payload);
    return trim.all() as { key: string }[];
  });
  const recent = connection.prepare("SELECT payload FROM paper_admission_journal ORDER BY id DESC LIMIT 32");
  const latest = connection.prepare(`SELECT at, json_extract(payload,'$.instrument') AS instrument,
    json_extract(payload,'$.reason') AS reason FROM paper_admission_journal
    WHERE json_extract(payload,'$.product')=? ORDER BY id DESC LIMIT 1`);
  return {
    record(item: PaperAdmissionEvidence) {
      const key = JSON.stringify(item.signalId ? [item.sessionId, item.signalId, item.reason] : item.sessionId ? [item.sessionId, item.product, item.instrument, item.strategy, item.confirmation, item.reason]
        : [item.product, item.instrument, item.strategy, item.confirmation, item.reason]);
      if (known.has(key)) return;
      for (const { key: expired } of save(key, item)) known.delete(expired);
      known.add(key);
    },
    recent: () => (recent.all() as { payload: string }[]).map(({ payload }) => JSON.parse(payload) as
      Omit<PaperAdmissionEvidence, "detail"> & { detail: unknown }),
    latest: () => (["spot", "usdm"] as const).flatMap((product) => {
      const row = latest.get(product) as Pick<PaperAdmissionEvidence, "at" | "instrument" | "reason"> | undefined;
      return row ? [{ ...row, product }] : [];
    }),
  };
}
