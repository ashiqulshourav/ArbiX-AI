import { defineConfig, type UserConfig } from "vite";
import { TERMINAL_INTERVALS } from "../../packages/shared-types/src/terminal.ts";

const soakApiPort = process.env.ARBIX_SOAK_API_PORT;
if (soakApiPort !== undefined && (!/^\d{1,5}$/.test(soakApiPort) || Number(soakApiPort) < 1024 || Number(soakApiPort) > 65535)) {
  throw new Error("ARBIX_SOAK_API_PORT must be a loopback API port between 1024 and 65535");
}

export default defineConfig(async ({ mode }): Promise<UserConfig> => {
  if (mode === "terminal-preview") {
    const { terminalFixture } = await import("../market-engine/src/api/terminal-fixture.ts");
    return {
      define: { "import.meta.env.VITE_API_BASE_URL": JSON.stringify("/api") },
      server: { host: "127.0.0.1", port: 5174, strictPort: true, hmr: false },
      plugins: [{
        name: "terminal-fixture-preview",
        configureServer(server) {
          server.middlewares.use((request, response, next) => {
            const url = new URL(request.url ?? "/", "http://127.0.0.1");
            if (!url.pathname.startsWith("/api/") && url.pathname !== "/api") return next();
            response.setHeader("Content-Type", "application/json");
            response.setHeader("Cache-Control", "no-store");
            const send = (status: number, data: unknown) => {
              response.statusCode = status;
              response.end(JSON.stringify(data));
            };
            if (request.method !== "GET") return send(405, { error: "Read-only fixture preview." });
            if (url.pathname === "/api/terminal") {
              const rawOffset = url.searchParams.get("offset");
              const chart = url.searchParams.get("chart");
              const interval = TERMINAL_INTERVALS.find((value) => value === (url.searchParams.get("interval") ?? "1m"));
              if ((rawOffset !== null && (!/^\d+$/.test(rawOffset) || !Number.isSafeInteger(Number(rawOffset)))) ||
                  !interval || (chart !== null && !/^fixture-\d{1,12}$/.test(chart))) return send(400, { error: "Invalid preview page or chart." });
              return send(200, terminalFixture(Date.now(), rawOffset === null ? undefined : Number(rawOffset), chart ?? undefined, interval));
            }
            if (url.pathname === "/api/status") return send(200, {
              status: "stopped", masterState: "STOPPED", mode: "paper-only", executionReady: false,
              canStart: false, canEmergencyStop: false, readOnlyPreview: true, adapters: { configured: 0 },
              activeExecutionCount: 0, unresolvedExecutionCount: 0,
              paperAutomation: { state: "disabled", submissions: 0, lastEstimatedNetProfit: null, lastOutcome: null },
            });
            return send(404, { error: "Unknown preview route." });
          });
        },
      }],
    };
  }
  return {
    cacheDir: soakApiPort === undefined ? undefined : `node_modules/.vite-ops02-${soakApiPort}`,
    server: {
      host: "127.0.0.1",
      strictPort: true,
      proxy: {
        "/api": {
          target: `http://127.0.0.1:${soakApiPort ?? "3001"}`,
          changeOrigin: false,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
  };
});
