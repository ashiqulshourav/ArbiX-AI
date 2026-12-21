import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAPER03_ETH_MARK_ENV, PAPER03_MARK_ENV, PAPER03_PAIR_ENV } from "../ops/paper03-profile.js";
import { loadLocalDashboard, preparePaper03Dashboard } from "./local-dashboard.js";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

const spawnBuild = vi.mocked(spawn);
const preview = { ARBIX_READ_ONLY_PREVIEW: "1" };
const paper03 = { [PAPER03_MARK_ENV]: "100000" };
const ethTrial = { [PAPER03_PAIR_ENV]: "ETH/USDT", [PAPER03_ETH_MARK_ENV]: "2500" };
const cachePath = join("tmp", "arbix-paper-03-dashboard");
const bundlePath = join("assets", "index-fixture.js");

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function mockBuild(exitCode = 0): void {
  spawnBuild.mockImplementationOnce((_node, args) => {
    const argv = args as string[];
    const output = argv[argv.indexOf("--outDir") + 1]!;
    write(join(output, "index.html"), '<script type="module" src="/assets/index-fixture.js"></script>');
    write(join(output, bundlePath), "// fixture dashboard bundle");
    const child = new EventEmitter();
    queueMicrotask(() => child.emit("close", exitCode, null));
    return child as ReturnType<typeof spawn>;
  });
}

describe("local PAPER-03 dashboard artifacts", () => {
  let temp: string;
  let checkout: string;

  beforeEach(() => {
    temp = realpathSync(mkdtempSync(join(tmpdir(), "arbix-dashboard-test-")));
    checkout = join(temp, "checkout");
    for (const file of [
      "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.base.json",
      "apps/dashboard/package.json", "apps/dashboard/index.html", "apps/dashboard/tsconfig.json",
      "apps/dashboard/vite.config.ts", "apps/dashboard/src/main.tsx",
      "apps/dashboard/node_modules/vite/package.json",
    ]) write(join(checkout, file), "{}");
    spawnBuild.mockReset();
  });

  afterEach(() => rmSync(temp, { recursive: true, force: true }));

  it("builds only during preparation and reuses the verified output on launch and reopen", async () => {
    mockBuild();
    const output = await preparePaper03Dashboard(checkout);
    expect(spawnBuild).toHaveBeenCalledExactlyOnceWith(process.execPath, expect.arrayContaining(["build"]),
      expect.objectContaining({ env: expect.objectContaining({ NODE_ENV: "production", VITE_API_BASE_URL: "/api", VITE_LIGHTWEIGHT_POLLING: "1" }) }));
    expect(output).toBe(join(checkout, cachePath));

    await expect(loadLocalDashboard(paper03, checkout)).resolves.toBe(output);
    await expect(loadLocalDashboard(ethTrial, checkout)).resolves.toBe(output);
    await expect(loadLocalDashboard(preview, checkout)).resolves.toBe(output);
    expect(spawnBuild).toHaveBeenCalledOnce();

    mockBuild(1);
    await expect(preparePaper03Dashboard(checkout)).rejects.toThrow("exit code 1");
    await expect(loadLocalDashboard(paper03, checkout)).resolves.toBe(output);
    expect(spawnBuild).toHaveBeenCalledTimes(2);
  });

  it("refuses a missing prebuild and reports the separate preparation command", async () => {
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("src/api/prepare-paper03-dashboard.ts");
    await expect(loadLocalDashboard(ethTrial, checkout)).rejects.toThrow("src/api/prepare-paper03-dashboard.ts");
    await expect(loadLocalDashboard(preview, checkout)).rejects.toThrow("Read-only preview requires a verified prebuilt dashboard");
    await expect(loadLocalDashboard({ [PAPER03_PAIR_ENV]: "ETH/USDT" }, checkout)).rejects.toThrow("matching reference mark");
    expect(spawnBuild).not.toHaveBeenCalled();
  });

  it("refuses stale, mismatched and incomplete builds without rebuilding", async () => {
    mockBuild();
    const output = await preparePaper03Dashboard(checkout);
    spawnBuild.mockClear();

    const otherCheckout = join(temp, "other-checkout");
    cpSync(checkout, otherCheckout, { recursive: true });
    await expect(loadLocalDashboard(paper03, otherCheckout)).rejects.toThrow("does not match this checkout");

    write(join(output, bundlePath), "// tampered bundle");
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("build artifacts changed");
    rmSync(join(output, bundlePath));
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("verified prebuilt dashboard");

    write(join(checkout, "apps/dashboard/src/main.tsx"), "// uncommitted change");
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("build inputs changed");
    await expect(loadLocalDashboard(preview, checkout)).rejects.toThrow("build inputs changed");
    expect(spawnBuild).not.toHaveBeenCalled();
  });

  it("preserves regular development builds outside PAPER-03", async () => {
    mockBuild();
    await expect(loadLocalDashboard({ VITE_LIGHTWEIGHT_POLLING: "0" }, checkout))
      .resolves.toBe(join(checkout, "tmp", "arbix-local-dashboard"));
    expect(spawnBuild).toHaveBeenCalledExactlyOnceWith(process.execPath, expect.arrayContaining(["build"]),
      expect.objectContaining({ env: expect.objectContaining({ VITE_LIGHTWEIGHT_POLLING: "0" }) }));
  });
});
