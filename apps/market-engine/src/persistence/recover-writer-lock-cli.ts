import { recoverStandaloneWriterLocks, recoverStaleWriterLock } from "./database.js";

const [local, path, ...extra] = process.argv.slice(2);
if (local === "--standalone-local" && path?.trim() && extra.length <= 1 && extra.every((item) => item.trim())) {
  try {
    const paths = [path, ...extra];
    for (const pid of recoverStandaloneWriterLocks(paths)) {
      console.info(pid === null ? "No writer lock is present." : `Recovered stale local writer lock for absent PID ${pid}.`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
} else if (local !== "--local" || !path?.trim() || extra.length > 0) {
  console.error("Usage: recover:writer-lock --local <database-path>");
  console.error("Use --local after verifying the database is on its original writer host.");
  process.exitCode = 1;
} else {
  try {
    const pid = recoverStaleWriterLock(path);
    console.info(pid === null ? "No writer lock is present." : `Recovered stale writer lock for absent PID ${pid}.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
