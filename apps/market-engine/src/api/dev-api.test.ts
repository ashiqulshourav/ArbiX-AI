import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { EngineDatabase } from "../persistence/database.js";
import { watchDevelopmentApi } from "./dev-api.js";

async function availableLocalPort(): Promise<number> {
  const listener = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const address = listener.address();
  await new Promise<void>((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  if (!address || typeof address === "string") throw new Error("Expected a loopback port.");
  return address.port;
}

it("stops before each watched restart and keeps durable emergency reset separate from Start", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-dev-api-"));
  const dbPath = join(directory, "paper.sqlite");
  const lockPath = `${dbPath}.writer.lock`;
  const entry = join(directory, "server.mts");
  const watched = join(directory, "watch.ts");
  const port = await availableLocalPort();
  const api = `http://127.0.0.1:${port}`;
  const priorExitCode = process.exitCode;
  const snapshot = () => JSON.parse(readFileSync(lockPath, "utf8")) as { pid: number; token: string };
  const status = async () => (await fetch(`${api}/status`, { signal: AbortSignal.timeout(2_000) })).json();
  const post = async (action: string) => fetch(`${api}/control/${action}`, {
    method: "POST", signal: AbortSignal.timeout(3_000),
  });
  writeFileSync(entry, `
    import { fetchSpotFixture } from ${JSON.stringify(new URL("../ops/spot-rest-fixture.ts", import.meta.url).href)};
    globalThis.fetch = async (input) => {
      const path = new URL(String(input)).pathname;
      // One venue is sufficient for discovery and leaves no external socket subscriptions.
      if (path === "/v5/market/instruments-info") return Response.json({ retCode: 0, result: { list: [] } });
      if (path === "/api/v5/public/instruments") return Response.json({ code: "0", data: [] });
      return fetchSpotFixture(input);
    };
    await import(${JSON.stringify(new URL("./server.ts", import.meta.url).href)});
  `);
  writeFileSync(watched, "");
  vi.stubEnv("API_HOST", "127.0.0.1");
  vi.stubEnv("API_PORT", String(port));
  vi.stubEnv("ARBIX_DATABASE_PATH", dbPath);
  vi.stubEnv("ARBIX_CAPITAL_ALLOCATIONS", undefined);
  vi.stubEnv("ARBIX_PAPER_WALLET_BASELINE", undefined);
  vi.stubEnv("MAX_SAFETY_CAPITAL_LIMIT", "30");
  const watcher = watchDevelopmentApi(directory, entry);
  const waitFor = { timeout: 12_000, interval: 100 };
  try {
    await vi.waitFor(async () => expect(await status()).toMatchObject({
      masterState: "STOPPED", canStart: true, emergencyStop: null, markets: { discovered: 0 },
    }), waitFor);
    expect((await post("start")).status).toBe(200);
    expect(await status()).toMatchObject({ masterState: "RUNNING", markets: { discovered: 1 } });
    const first = snapshot();
    expect(() => new EngineDatabase({ path: dbPath })).toThrow(/writer lock/);
    writeFileSync(watched, "// first edit");
    await vi.waitFor(async () => {
      expect(snapshot().token).not.toBe(first.token);
      expect(await status()).toMatchObject({ masterState: "STOPPED", emergencyStop: null, canStart: true });
    }, waitFor);
    const second = snapshot();
    expect(second.pid).not.toBe(first.pid);
    expect((await post("start")).status).toBe(200);
    expect((await post("emergency-stop")).status).toBe(200);
    writeFileSync(watched, "// second edit");
    await vi.waitFor(async () => {
      expect(snapshot().token).not.toBe(second.token);
      expect(await status()).toMatchObject({
        masterState: "ERROR", emergencyStop: { trigger: "operator", persisted: true }, canResetEmergencyStop: true,
      });
    }, waitFor);
    expect((await post("start")).status).toBe(409);
    expect((await post("reset-emergency-stop")).status).toBe(200);
    expect(await status()).toMatchObject({ masterState: "STOPPED", canStart: true, emergencyStop: null, markets: { discovered: 0 } });
    expect((await post("start")).status).toBe(200);
    await watcher.stop();
    expect(process.exitCode).toBe(0);
    expect(existsSync(lockPath)).toBe(false);
    const store = new EngineDatabase({ path: dbPath });
    try {
      expect(store.connection.prepare("SELECT master_state, shutdown_confirmed FROM runtime_state").get())
        .toEqual({ master_state: "STOPPED", shutdown_confirmed: 1 });
      expect(store.connection.prepare("SELECT COUNT(*) AS n FROM execution_cycles").get()).toEqual({ n: 0 });
    } finally {
      store.close();
    }
  } finally {
    await watcher.stop();
    process.exitCode = priorExitCode;
    vi.unstubAllEnvs();
    rmSync(directory, { recursive: true, force: true });
  }
}, 45_000);
