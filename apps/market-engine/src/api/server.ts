import { buildApiApp } from "./app.js";
import { createServerShutdown } from "./server-shutdown.js";
import { resolveApiHost } from "./server-config.js";
import { createApiRuntime } from "./server-runtime.js";

const development = process.argv.includes("--development");
const port = Number(process.env.API_PORT ?? 3001);
const host = resolveApiHost();

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid API_PORT: ${process.env.API_PORT}`);
}

const { runtime, engineDatabase } = createApiRuntime();
const app = buildApiApp(runtime);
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
  if (result.exitCode === 0) console.info("ArbiX API and paper database closed.");
  if (process.connected) process.disconnect?.();
}

function requestShutdown(reason: string): void {
  if (shutdownTask) return;
  console.info(`${reason}. Shutting down.`);
  shutdownTask = shutdown();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => requestShutdown(`Received ${signal}`));
}
if (development && process.send) {
  const onDisconnect = () => requestShutdown("Development supervisor requested shutdown");
  process.once("disconnect", onDisconnect);
  if (!process.connected) onDisconnect();
}

try {
  if (!shutdownTask && !development) {
    try {
      await runtime.start();
    } catch (error) {
      console.error("Engine startup blocked. The diagnostic API will remain available.", error);
    }
  }

  if (shutdownTask) {
    await shutdownTask;
  } else {
    await app.listen({ port, host });
    if (!shutdownTask) {
      console.log(`ArbiX API listening on http://${host}:${port}`);
      if (development) {
        const status = runtime.getStatus();
        if (status.startupError) console.error(status.startupError);
        if (status.emergencyStop) console.warn(status.shutdownReason);
        if (status.canStart) console.info("Paper engine is stopped. Use Start to connect public feeds.");
      }
    }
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
