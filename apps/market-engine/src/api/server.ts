import { createInterface, type Interface } from "node:readline";
import { buildApiApp } from "./app.js";
import { loadLocalDashboard, LOCAL_DASHBOARD_PORT } from "./local-dashboard.js";
import { acquireLocalSession } from "./local-session-lock.js";
import { createServerShutdown } from "./server-shutdown.js";
import { assertTerminalProductEnvironment, resolveApiHost } from "./server-config.js";
import { createSpotPaperSession } from "../spot/create-spot-paper-session.js";
import { loadBinanceCatalogue } from "../market/load-binance-catalogue.js";

const local = process.argv.includes("--local-dashboard");
const port = local ? LOCAL_DASHBOARD_PORT : Number(process.env.API_PORT ?? 3001);
const host = local ? "127.0.0.1" : resolveApiHost();

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid API_PORT: ${process.env.API_PORT}`);
}
assertTerminalProductEnvironment(process.env);

let session: ReturnType<typeof acquireLocalSession> | undefined;
type SpotSession = NonNullable<ReturnType<typeof createSpotPaperSession>>;
let spotRuntime: SpotSession["spotRuntime"] | undefined;
let engineDatabase: SpotSession["engineDatabase"] | undefined;
let app: ReturnType<typeof buildApiApp> | undefined;
let preparation: ReturnType<typeof loadLocalDashboard> | undefined;
let terminal: Interface | undefined;
let shutdownTask: Promise<void> | undefined;

const finishShutdown = createServerShutdown(async () => spotRuntime ? spotRuntime.stopForProcessExit()
  : { state: "STOPPED" }, async () => {
  try {
    // Retain the startup guard until a cancelled build stops writing its assets.
    await preparation?.catch(() => undefined);
    await app?.close();
  } finally {
    try {
      engineDatabase?.close();
    } finally {
      session?.close();
    }
  }
});

async function shutdown(startupFailed = false): Promise<void> {
  const result = await finishShutdown();
  for (const error of result.failures) {
    console.error("Shutdown failed:", error);
  }
  process.exitCode = startupFailed ? 1 : result.exitCode;
  if (result.exitCode === 0 && !startupFailed && app) {
    console.info(engineDatabase ? "ArbiX API and paper database closed." : "ArbiX API closed. No paper ledger was opened.");
  }
  if (process.connected) process.disconnect?.();
}

function requestShutdown(reason: string): void {
  if (shutdownTask) return;
  console.info(`${reason}. Shutting down.`);
  shutdownTask = shutdown();
  terminal?.close();
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => requestShutdown(`Received ${signal}`));
}
if (process.send) {
  const onDisconnect = () => requestShutdown("API supervisor requested shutdown");
  process.once("disconnect", onDisconnect);
  if (!process.connected) onDisconnect();
}

try {
  if (!shutdownTask) {
    session = acquireLocalSession();
    if (local) preparation = loadLocalDashboard();
  }
  const dashboardDirectory = await preparation;
  if (shutdownTask) {
    await shutdownTask;
  } else {
    const environment = local ? { ...process.env, ARBIX_MARKET_SYMBOLS: process.env.ARBIX_MARKET_SYMBOLS ?? "BTC" } : process.env;
    const spot = createSpotPaperSession(environment);
    if (spot) ({ spotRuntime, engineDatabase } = spot);
    const cataloguePath = environment.ARBIX_BINANCE_CATALOGUE_PATH;
    app = buildApiApp(undefined, dashboardDirectory, spotRuntime, true, cataloguePath === undefined ? undefined : loadBinanceCatalogue(cataloguePath));
    await app.listen({ port, host });
    if (!shutdownTask) {
      console.log(`ArbiX ${local ? "dashboard and API" : "API"} listening on http://${host}:${port}`);
      if (spotRuntime) console.info(`Spot paper is stopped. Open http://${host}:${port}/terminal.`);
      else console.info("Read-only demo. Paper automation and exchange feeds are disabled.");
      if (local && process.stdin.isTTY) {
        console.info("Press Enter in this terminal to close the local session.");
        terminal = createInterface({ input: process.stdin, terminal: false });
        terminal.once("line", () => requestShutdown("Operator requested session exit"));
        terminal.once("close", () => requestShutdown("Session input closed"));
      }
    }
  }
} catch (error) {
  if (shutdownTask) {
    await shutdownTask;
  } else {
    console.error(error);
    shutdownTask = shutdown(true);
    await shutdownTask;
  }
}
