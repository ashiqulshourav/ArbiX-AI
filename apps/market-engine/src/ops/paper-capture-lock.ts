import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const captureLock = fileURLToPath(new URL("../../../../tmp/.btc-paper-capture.sqlite", import.meta.url));

export async function withBtcCapture<T>(run: (signal: AbortSignal) => Promise<T>, path = captureLock): Promise<T> {
  mkdirSync(dirname(path), { recursive: true });
  const lock = new Database(path, { timeout: 0 });
  const abort = new AbortController();
  const cancel = () => abort.abort(new Error("Operator cancelled paper capture."));
  try {
    try {
      // A process-held SQLite lock excludes both BTC research entry points and releases on exit.
      lock.exec("BEGIN IMMEDIATE");
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "SQLITE_BUSY") {
        throw new Error("Another BTC paper capture is already running in this checkout.", { cause: error });
      }
      throw error;
    }
    process.once("SIGINT", cancel);
    process.once("SIGTERM", cancel);
    return await run(abort.signal);
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
    lock.close();
  }
}
