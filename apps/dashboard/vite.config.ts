import { defineConfig } from "vite";

const soakApiPort = process.env.ARBIX_SOAK_API_PORT;
if (soakApiPort !== undefined && (!/^\d{1,5}$/.test(soakApiPort) || Number(soakApiPort) < 1024 || Number(soakApiPort) > 65535)) {
  throw new Error("ARBIX_SOAK_API_PORT must be a loopback API port between 1024 and 65535");
}

export default defineConfig({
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
});
