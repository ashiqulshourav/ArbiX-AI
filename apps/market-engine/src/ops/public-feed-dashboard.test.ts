import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { dashboardCheckpoints, launchDashboardEvidence } from "./public-feed-dashboard.js";

it("covers the short and full workload checkpoint plans", () => {
  expect(dashboardCheckpoints([])).toEqual(["running", "stopped"]);
  expect(dashboardCheckpoints(["stale", "socket-drop", "graceful", "emergency"])).toEqual([
    "running", "stale", "stale-recovered", "socket-drop-recovered", "graceful-stopped", "graceful-recovered",
    "emergency-latched", "emergency-reset", "emergency-recovered", "stopped",
  ]);
});

it("reports a missing browser explicitly and closes the isolated proxy", async () => {
  const root = mkdtempSync(join(tmpdir(), "arbix-dashboard-missing-"));
  vi.stubEnv("ARBIX_SOAK_BROWSER", join(root, "missing-browser"));
  const dashboard = launchDashboardEvidence(join(root, "evidence"), "http://127.0.0.1:65534", ["BTC"],
    dashboardCheckpoints([]));
  try {
    const ready = await dashboard.ready;
    const report = await dashboard.close();
    expect(ready).toBe(false);
    expect(report).toMatchObject({
      status: "failed", cleanShutdown: true, missing: ["running", "stopped"],
      teardown: { browserClosed: true, proxyClosed: true, scratchRemoved: true },
    });
    expect(report.errors.join(" ")).toContain("ARBIX_SOAK_BROWSER");
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
}, 25_000);
