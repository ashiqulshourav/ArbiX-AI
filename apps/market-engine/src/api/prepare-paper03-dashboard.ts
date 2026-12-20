import { preparePaper03Dashboard } from "./local-dashboard.js";
import { acquireLocalSession } from "./local-session-lock.js";

const session = acquireLocalSession();
try {
  const output = await preparePaper03Dashboard();
  console.info(`Verified PAPER-03 dashboard prepared in ${output}`);
} finally {
  session.close();
}
