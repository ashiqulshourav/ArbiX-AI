import { buildApiApp } from "./app.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { finalizeServerShutdown } from "./server-shutdown.js";
import { loadCapitalAllocationConfigFromEnvironment } from "../config/capital-allocation-config.js";
import { resolveApiHost } from "./server-config.js";
import { EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";

let engineDatabase: EngineDatabase | undefined;
let executionPersistence: ExecutionPersistenceRepository | undefined;
let persistenceStartupError: string | undefined;
try {
  engineDatabase = new EngineDatabase();
  executionPersistence = new ExecutionPersistenceRepository(engineDatabase);
} catch (error) {
  persistenceStartupError = error instanceof Error ? error.message : String(error);
}
const runtime = new MarketEngineRuntime({
  capital: loadCapitalAllocationConfigFromEnvironment(),
  executionPersistence,
  persistenceStartupError,
});
const app = buildApiApp(runtime);

const port = Number(process.env.API_PORT ?? 3001);
const host = resolveApiHost();

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid API_PORT: ${process.env.API_PORT}`);
}

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;

  shuttingDown = true;

  app.log.info(`Received ${signal}. Shutting down...`);

  const result = await finalizeServerShutdown(
    () => runtime.stop(),
    async () => {
      try {
        await app.close();
      } finally {
        engineDatabase?.close();
      }
    },
  );
  for (const error of result.failures) {
    app.log.error(error, "Shutdown failed");
  }
  process.exitCode = result.exitCode;
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});

try {
  try {
    await runtime.start();
  } catch (error) {
    app.log.error(error, "Engine startup blocked; diagnostic API will remain available");
  }

  await app.listen({ port, host });

  console.log(`ArbiX API listening on http://${host}:${port}`);
} catch (error) {
  const result = await finalizeServerShutdown(
    () => runtime.stop(),
    async () => {
      try {
        await app.close();
      } finally {
        engineDatabase?.close();
      }
    },
  );
  for (const shutdownError of result.failures) {
    app.log.error(shutdownError, "Shutdown failed");
  }
  app.log.error(error);
  process.exitCode = 1;
}
