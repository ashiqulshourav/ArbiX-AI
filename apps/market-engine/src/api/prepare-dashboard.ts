import { prepareDashboard, verifyDashboard } from "./local-dashboard.js";
import { acquireLocalSession } from "./local-session-lock.js";

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--verify")) {
  throw new Error("Dashboard preparation accepts only the optional --verify flag.");
}
const session = acquireLocalSession();
try {
  const output = args.length ? verifyDashboard() : await prepareDashboard();
  console.info(`Verified dashboard in ${output}`);
} finally {
  session.close();
}
