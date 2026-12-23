import { defineConfig } from "vite";

export default defineConfig(({ command, mode }) => {
  if (command === "serve" && mode !== "test") {
    throw new Error("Launch the dashboard and API together with scripts/Start-Arbix.ps1.");
  }
  return {};
});
