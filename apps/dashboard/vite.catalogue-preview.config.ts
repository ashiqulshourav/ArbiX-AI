import { defineConfig, type UserConfig } from "vite";
import terminalConfig from "./vite.config.ts";
import { readBinanceCatalogueQuery } from "../market-engine/src/market/binance-catalogue.ts";
import { binanceCatalogueFixture } from "../market-engine/src/market/binance-catalogue-fixture.ts";

// A separate listener keeps an existing terminal preview on port 5174 undisturbed.
export default defineConfig(async (environment): Promise<UserConfig> => {
  const terminal = await terminalConfig({ ...environment, mode: "terminal-preview" });
  return { ...terminal, cacheDir: "node_modules/.vite-catalogue-preview", server: { ...terminal.server, port: 5175 }, plugins: [{
    name: "binance-catalogue-fixture-preview",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        if (request.method !== "GET" || url.pathname !== "/api/terminal/catalogue") return next();
        const query = readBinanceCatalogueQuery(url.searchParams);
        response.statusCode = query ? 200 : 400;
        response.setHeader("Content-Type", "application/json");
        response.setHeader("Cache-Control", "no-store");
        response.end(JSON.stringify(query ? binanceCatalogueFixture(query) : { error: "Invalid catalogue page or filters." }));
      });
    },
  }, ...(terminal.plugins ?? [])] };
});
