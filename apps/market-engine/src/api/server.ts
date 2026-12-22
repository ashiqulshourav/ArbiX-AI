import { createInterface, type Interface } from "node:readline";
import { buildApiApp } from "./app.js";
import { loadLocalDashboard, LOCAL_DASHBOARD_PORT } from "./local-dashboard.js";
import { acquireLocalSession } from "./local-session-lock.js";
import { createServerShutdown } from "./server-shutdown.js";
import { assertTerminalProductEnvironment, DEFAULT_API_HOST, readOnlyPreviewEnabled, terminalLaunchEnvironment } from "./server-config.js";
import { createSpotPaperSession } from "../spot/create-spot-paper-session.js";
import { loadBinanceCatalogue } from "../market/load-binance-catalogue.js";
import { binanceCatalogueFixture } from "../market/binance-catalogue-fixture.js";
import { BinanceMarketIntelligence } from "../market/binance-market-intelligence.js";

const port = LOCAL_DASHBOARD_PORT;
const host = DEFAULT_API_HOST;
const environment = terminalLaunchEnvironment(process.env, process.argv.includes("--preview"));
assertTerminalProductEnvironment(environment);

let session: ReturnType<typeof acquireLocalSession> | undefined;
type SpotSession = NonNullable<ReturnType<typeof createSpotPaperSession>>;
let spotRuntime: SpotSession["spotRuntime"] | undefined;
let engineDatabase: SpotSession["engineDatabase"] | undefined;
let app: ReturnType<typeof buildApiApp> | undefined;
let terminal: Interface | undefined;
let shutdownTask: Promise<void> | undefined;

const finishShutdown = createServerShutdown(async () => spotRuntime ? spotRuntime.stopForProcessExit()
  : { state: "STOPPED" }, async () => {
  try {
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
  if (!shutdownTask) session = acquireLocalSession();
  const dashboardDirectory = shutdownTask ? undefined : await loadLocalDashboard(environment);
  if (shutdownTask) {
    await shutdownTask;
  } else {
    const spot = createSpotPaperSession(environment);
    if (spot) ({ spotRuntime, engineDatabase } = spot);
    const cataloguePath = environment.ARBIX_BINANCE_CATALOGUE_PATH;
    const catalogue = cataloguePath === undefined && !spotRuntime ? binanceCatalogueFixture : loadBinanceCatalogue(cataloguePath);
    const intelligence = new BinanceMarketIntelligence(catalogue, {
      publicReads: environment.ARBIX_MARKET_INTELLIGENCE_PUBLIC === "1" && !readOnlyPreviewEnabled(environment),
      charts: spotRuntime?.marketChartCache(),
      sharedBook: (row) => row.product === "spot" ? spotRuntime?.marketBook(`${row.baseAsset}/${row.quoteAsset}`) : undefined,
      openPositions: () => spotRuntime?.marketWatchPositions() ?? [],
    });
    app = buildApiApp(undefined, dashboardDirectory, spotRuntime, true, catalogue, intelligence);
    await app.listen({ port, host });
    if (!shutdownTask) {
      console.log(`ArbiX dashboard and API listening on http://${host}:${port}/`);
      if (spotRuntime) console.info("Spot paper is stopped.");
      else console.info("Read-only demo. Paper automation and exchange feeds are disabled.");
      if (process.stdin.isTTY) {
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
