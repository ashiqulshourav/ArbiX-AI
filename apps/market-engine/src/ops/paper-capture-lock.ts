import { acquireLocalSession } from "../api/local-session-lock.js";

export async function withBtcCapture<T>(run: (signal: AbortSignal) => Promise<T>, path?: string): Promise<T> {
  const lock = acquireLocalSession(path);
  const abort = new AbortController();
  const cancel = () => abort.abort(new Error("Operator cancelled paper capture."));
  try {
    process.once("SIGINT", cancel);
    process.once("SIGTERM", cancel);
    return await run(abort.signal);
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
    lock.close();
  }
}
