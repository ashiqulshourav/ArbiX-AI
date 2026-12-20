import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const lockPath = fileURLToPath(new URL("../../../../tmp/.arbix-local-session.sqlite", import.meta.url));

export function acquireLocalSession(path = lockPath) {
  mkdirSync(dirname(path), { recursive: true });
  const guard = new Database(path, { timeout: 0 });
  try {
    // This OS-held lock serializes the checkout's interactive engines. The paper
    // database has its own durable writer marker and recovery procedure.
    guard.exec("BEGIN IMMEDIATE");
    if (guard.pragma("application_id", { simple: true }) !== 0 ||
        guard.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
      throw new Error("The local-session guard contains unrelated database data.");
    }
  } catch (error) {
    guard.close();
    if (error instanceof Error && "code" in error && error.code === "SQLITE_BUSY") {
      throw new Error("An ArbiX API, scanner, or paper capture is already running in this checkout. Stop its existing session first.", { cause: error });
    }
    throw error;
  }
  return { close: () => { if (guard.open) guard.close(); } };
}
