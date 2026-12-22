import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAPER03_ETH_MARK_ENV, PAPER03_MARK_ENV, PAPER03_PAIR_ENV } from "../ops/paper03-profile.js";
import { openSpotPaperDatabase } from "../spot/spot-paper-ledger.js";
import { buildApiApp } from "./app.js";
import { loadLocalDashboard, LOCAL_DASHBOARD_PORT, preparePaper03Dashboard, verifyPaper03Dashboard } from "./local-dashboard.js";
import { acquireLocalSession } from "./local-session-lock.js";
import { terminalLaunchEnvironment } from "./server-config.js";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, renameSync: vi.fn(fs.renameSync) };
});

const spawnBuild = vi.mocked(spawn);
const preview = { ARBIX_READ_ONLY_PREVIEW: "1" };
const paper03 = { [PAPER03_MARK_ENV]: "100000" };
const ethTrial = { [PAPER03_PAIR_ENV]: "ETH/USDT", [PAPER03_ETH_MARK_ENV]: "2500" };
const cachePath = join("tmp", "arbix-paper-03-dashboard");
const bundlePath = join("assets", "index-fixture.js");
const dashboardInput = join("apps", "dashboard", "src", "main.tsx");
const rename = vi.mocked(renameSync);

function refusePublication(): void {
  rename.mockImplementationOnce(() => {
    throw Object.assign(new Error("Windows refused to replace the receipt"), { code: "EPERM" });
  });
}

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
      "apps/dashboard/vite.config.ts", "apps/dashboard/src/main.tsx", "packages/shared-types/src/terminal.ts",
      "packages/shared-types/src/binance-catalogue.ts",
      "packages/shared-types/src/market-intelligence.ts",
      "packages/shared-types/src/technical-indicators.ts",
      "packages/shared-types/src/market-regime.ts",
      "packages/shared-types/src/market-structure.ts",
      "packages/shared-types/src/smc-zones.ts",
      "packages/shared-types/src/strategy-research.ts",
      "apps/dashboard/node_modules/vite/package.json",
    ]) write(join(checkout, file), "{}");
    spawnBuild.mockReset();
    rename.mockReset();
  });

  afterEach(() => rmSync(temp, { recursive: true, force: true }));

  it("builds only during preparation and reuses the verified output on launch and reopen", async () => {
    mockBuild();
    const output = await preparePaper03Dashboard(checkout);
    expect(spawnBuild).toHaveBeenCalledExactlyOnceWith(process.execPath, expect.arrayContaining(["build"]),
      expect.objectContaining({ env: expect.objectContaining({ NODE_ENV: "production", VITE_API_BASE_URL: "/api", VITE_LIGHTWEIGHT_POLLING: "1" }) }));
    expect(dirname(output)).toBe(join(checkout, cachePath));

    await expect(loadLocalDashboard(paper03, checkout)).resolves.toBe(output);
    await expect(loadLocalDashboard(ethTrial, checkout)).resolves.toBe(output);
    await expect(loadLocalDashboard(preview, checkout)).resolves.toBe(output);
    expect(verifyPaper03Dashboard(checkout)).toBe(output);
    await expect(preparePaper03Dashboard(checkout)).resolves.toBe(output);
    expect(spawnBuild).toHaveBeenCalledOnce();

    write(join(checkout, dashboardInput), "// changed dashboard input");
    mockBuild(1);
    await expect(preparePaper03Dashboard(checkout)).rejects.toThrow("exit code 1");
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("build inputs changed");
    write(join(checkout, dashboardInput), "{}");
    await expect(loadLocalDashboard(paper03, checkout)).resolves.toBe(output);
    expect(spawnBuild).toHaveBeenCalledTimes(2);
  });

  it("preserves the active receipt on EPERM and publishes the complete staged build without recompiling", async () => {
    mockBuild();
    const first = await preparePaper03Dashboard(checkout);
    const receiptPath = join(checkout, cachePath, "build-receipt.json");
    const originalReceipt = readFileSync(receiptPath, "utf8");
    write(join(checkout, dashboardInput), "// changed dashboard input");

    mockBuild();
    refusePublication();
    await expect(preparePaper03Dashboard(checkout)).rejects.toThrow("Verified build retained");
    expect(readFileSync(receiptPath, "utf8")).toBe(originalReceipt);
    expect(readFileSync(join(first, bundlePath), "utf8")).toBe("// fixture dashboard bundle");
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("build inputs changed");
    expect(spawnBuild).toHaveBeenCalledTimes(2);

    const published = await preparePaper03Dashboard(checkout);
    expect(published).not.toBe(first);
    await expect(loadLocalDashboard(paper03, checkout)).resolves.toBe(published);
    expect(rename.mock.calls.every(([from, to]) =>
      String(from).endsWith("build-receipt.json") && String(to) === receiptPath)).toBe(true);
    expect(spawnBuild).toHaveBeenCalledTimes(2);
  });

  it("rejects a corrupt staged build without exposing it to prebuilt-only launch", async () => {
    mockBuild();
    refusePublication();
    await expect(preparePaper03Dashboard(checkout)).rejects.toThrow("Verified build retained");
    const cache = join(checkout, cachePath);
    const [staged] = readdirSync(cache);
    write(join(cache, staged!, bundlePath), "// modified after preparation");
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("requires a verified prebuilt dashboard");
    expect(spawnBuild).toHaveBeenCalledOnce();

    mockBuild();
    const published = await preparePaper03Dashboard(checkout);
    expect(published).not.toBe(join(cache, staged!));
    expect(verifyPaper03Dashboard(checkout)).toBe(published);
    expect(spawnBuild).toHaveBeenCalledTimes(2);
  });

  it("continues to verify legacy receipts tied to this checkout", async () => {
    mockBuild();
    const current = await preparePaper03Dashboard(checkout);
    const cache = join(checkout, cachePath);
    const receiptPath = join(cache, "build-receipt.json");
    const { checkout: owner, inputs, artifacts } = JSON.parse(readFileSync(receiptPath, "utf8"));
    cpSync(join(current, "index.html"), join(cache, "index.html"));
    cpSync(join(current, "assets"), join(cache, "assets"), { recursive: true });
    write(receiptPath, JSON.stringify({ version: 1, checkout: owner, inputs, artifacts }));
    await expect(loadLocalDashboard(paper03, checkout)).resolves.toBe(cache);
    expect(spawnBuild).toHaveBeenCalledOnce();
  });

  it("refuses a missing prebuild and reports the separate preparation command", async () => {
    await expect(loadLocalDashboard({}, checkout)).rejects.toThrow("ArbiX requires a verified prebuilt dashboard");
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("src/api/prepare-paper03-dashboard.ts");
    await expect(loadLocalDashboard(ethTrial, checkout)).rejects.toThrow("src/api/prepare-paper03-dashboard.ts");
    await expect(loadLocalDashboard(preview, checkout)).rejects.toThrow("Read-only preview requires a verified prebuilt dashboard");
    await expect(loadLocalDashboard({ [PAPER03_PAIR_ENV]: "ETH/USDT" }, checkout)).rejects.toThrow("requires a verified prebuilt dashboard");
    expect(spawnBuild).not.toHaveBeenCalled();
  });

  it("refuses stale, mismatched and incomplete builds without rebuilding", async () => {
    mockBuild();
    const output = await preparePaper03Dashboard(checkout);
    spawnBuild.mockClear();

    const otherCheckout = join(temp, "other-checkout");
    cpSync(checkout, otherCheckout, { recursive: true });
    await expect(loadLocalDashboard(paper03, otherCheckout)).rejects.toThrow("does not match this checkout");

    const receiptPath = join(checkout, cachePath, "build-receipt.json");
    const receipt = readFileSync(receiptPath, "utf8");
    write(receiptPath, JSON.stringify({ ...JSON.parse(receipt), directory: "../unowned" }));
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("Invalid dashboard build directory");
    write(receiptPath, receipt);

    write(join(output, bundlePath), "// tampered bundle");
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("build artifacts changed");
    rmSync(join(output, bundlePath));
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("verified prebuilt dashboard");

    write(join(checkout, "apps/dashboard/src/main.tsx"), "// uncommitted change");
    await expect(loadLocalDashboard(paper03, checkout)).rejects.toThrow("build inputs changed");
    await expect(loadLocalDashboard(preview, checkout)).rejects.toThrow("build inputs changed");
    expect(spawnBuild).not.toHaveBeenCalled();
  });

  it("mounts all canonical UI routes, the Markets catalogue and protected demo controls on one app", async () => {
    mockBuild();
    const prepared = await preparePaper03Dashboard(checkout);
    const environment = terminalLaunchEnvironment({ ARBIX_SPOT_PAPER: "1", ARBIX_SPOT_PAPER_AUTOMATION: "1",
      ARBIX_SPOT_PAPER_DB: "must-not-open.sqlite", ARBIX_BINANCE_CATALOGUE_PATH: "must-not-read.json" }, true);
    expect(environment).toMatchObject({ ARBIX_READ_ONLY_PREVIEW: "1", ARBIX_SPOT_PAPER: "0", ARBIX_SPOT_PAPER_AUTOMATION: "0",
      ARBIX_BINANCE_CATALOGUE_PATH: undefined });
    const dashboard = await loadLocalDashboard(environment, checkout);
    expect(dashboard).toBe(prepared);
    await expect(loadLocalDashboard({}, checkout)).resolves.toBe(dashboard);
    expect(LOCAL_DASHBOARD_PORT).toBe(5173);
    expect(spawnBuild).toHaveBeenCalledOnce();

    const app = buildApiApp(undefined, dashboard, undefined, true);
    try {
      for (const url of ["/", "/markets", "/spot", "/futures", "/positions", "/strategies", "/news", "/backtesting",
        "/performance", "/risk", "/settings"]) {
        const page = await app.inject(url);
        expect(page.statusCode, url).toBe(200);
        expect(page.headers["content-type"]).toMatch(/^text\/html/);
        expect(page.body).toContain("/assets/index-fixture.js");
      }
      expect((await app.inject("/assets/index-fixture.js")).statusCode).toBe(200);
      expect((await app.inject("/api/health")).json()).toMatchObject({ mode: "paper-only", executionReady: false });
      const positions = (await app.inject("/api/terminal?offset=0")).json();
      expect(positions).toMatchObject({ source: "fixture", positions: { total: 100 } });
      expect(positions).not.toHaveProperty("spotControl");
      expect((await app.inject("/api/terminal/catalogue?q=SOL")).json()).toMatchObject({ source: "fixture", total: 2 });
      for (const action of ["start", "recover", "stop", "emergency-stop", "reset"]) {
        const response = await app.inject({ method: "POST", url: `/api/terminal/control/${action}`, payload: {} });
        expect(response.statusCode).toBe(409);
        expect(response.json().error).toMatch(/read-only/);
      }
      for (const url of ["/terminal", "/terminal/positions", "/paper-execution", "/api/status", "/api/orderbooks"]) {
        expect((await app.inject(url)).statusCode, url).toBe(404);
      }
    } finally { await app.close(); }

    write(join(checkout, "packages/shared-types/src/binance-catalogue.ts"), "// changed catalogue contract");
    await expect(loadLocalDashboard({}, checkout)).rejects.toThrow("build inputs changed");
    expect(spawnBuild).toHaveBeenCalledOnce();
  });

  it("excludes duplicate checkout sessions and duplicate Spot ledger writers until each owner closes", () => {
    const sessionPath = join(temp, "checkout-guard.sqlite");
    const first = acquireLocalSession(sessionPath);
    const ledgerPath = join(temp, "spot-paper.sqlite");
    const ledger = openSpotPaperDatabase(ledgerPath);
    try {
      expect(() => acquireLocalSession(sessionPath)).toThrow("already running");
      expect(() => openSpotPaperDatabase(ledgerPath)).toThrow("writer lock");
    } finally {
      ledger.close();
      first.close();
    }
    acquireLocalSession(sessionPath).close();
    openSpotPaperDatabase(ledgerPath).close();
  });
});
