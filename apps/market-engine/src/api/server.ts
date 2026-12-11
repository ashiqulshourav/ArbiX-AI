import { buildApiApp } from "./app.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";

const runtime = new MarketEngineRuntime();
const app = buildApiApp(runtime);

const port = Number(process.env.API_PORT ?? 3001);
const host = process.env.API_HOST ?? "127.0.0.1";

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid API_PORT: ${process.env.API_PORT}`);
}

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;

  shuttingDown = true;

  app.log.info(`Received ${signal}. Shutting down...`);

  try {
    const finalStatus = await runtime.stop();
    await app.close();
    process.exitCode = finalStatus.state === "STOPPED" ? 0 : 1;
  } catch (error) {
    app.log.error(error, "Shutdown failed");
    process.exitCode = 1;
  }
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});

try {
  await runtime.start();

  await app.listen({ port, host });

  console.log(`ArbiX API listening on http://${host}:${port}`);
} catch (error) {
  await runtime.stop();
  app.log.error(error);
  process.exitCode = 1;
}
