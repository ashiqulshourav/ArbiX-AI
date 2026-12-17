import { buildApiApp } from "./app.js";
import { createServerShutdown } from "./server-shutdown.js";
import { resolveApiHost } from "./server-config.js";
import { createApiRuntime } from "./server-runtime.js";

const { runtime, engineDatabase } = createApiRuntime();
const app = buildApiApp(runtime);

const port = Number(process.env.API_PORT ?? 3001);
const host = resolveApiHost();

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid API_PORT: ${process.env.API_PORT}`);
}

const finishShutdown = createServerShutdown(() => runtime.stopForProcessExit(), async () => {
  try {
    await app.close();
  } finally {
    engineDatabase?.close();
  }
});
let shutdownTask: Promise<void> | undefined;

async function shutdown(): Promise<void> {
  const result = await finishShutdown();
  for (const error of result.failures) {
    console.error("Shutdown failed:", error);
  }
  process.exitCode = result.exitCode;
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (shutdownTask) return;
    console.info(`Received ${signal}. Shutting down...`);
    shutdownTask = shutdown();
  });
}

try {
  try {
    await runtime.start();
  } catch (error) {
    console.error("Engine startup blocked. The diagnostic API will remain available.", error);
  }

  if (shutdownTask) {
    await shutdownTask;
  } else {
    await app.listen({ port, host });
    if (!shutdownTask) console.log(`ArbiX API listening on http://${host}:${port}`);
  }
} catch (error) {
  if (shutdownTask) {
    await shutdownTask;
  } else {
    console.error(error);
    shutdownTask = shutdown();
    await shutdownTask;
    process.exitCode = 1;
  }
}
