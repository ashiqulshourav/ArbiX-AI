import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance, FastifyReply } from "fastify";
import { TERMINAL_PAGE_PATHS } from "@arbix/shared-types";
import { readOnlyPreviewEnabled } from "./server-config.js";

export const LOCAL_DASHBOARD_PORT = 5173;

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
const assetTypes: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const prebuiltDirectory = "arbix-dashboard";
const receiptFile = "build-receipt.json";
const buildDirectoryPattern = /^build-[a-zA-Z0-9]{6}$/;
const preparationCommand = "pnpm --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts";
const dashboardInputs = [
  "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.base.json",
  "apps/dashboard/package.json", "apps/dashboard/index.html", "apps/dashboard/tsconfig.json",
  "apps/dashboard/vite.config.ts", "apps/dashboard/src", "packages/shared-types/src/terminal.ts",
  "packages/shared-types/src/binance-catalogue.ts",
  "packages/shared-types/src/market-intelligence.ts",
  "packages/shared-types/src/futures-observation.ts",
  "packages/shared-types/src/technical-indicators.ts",
  "packages/shared-types/src/market-regime.ts",
  "packages/shared-types/src/market-structure.ts",
  "packages/shared-types/src/smc-zones.ts",
  "packages/shared-types/src/strategy-research.ts",
  "packages/shared-types/src/operator-time.ts",
];

function dashboardDirectory(root: string, create: boolean, ...parts: string[]): string {
  let directory = root;
  for (const part of parts) {
    directory = join(directory, part);
    if (create) mkdirSync(directory, { recursive: true });
    if (!lstatSync(directory).isDirectory() || relative(root, realpathSync(directory)) !== relative(root, directory)) {
      throw new Error("Local dashboard output must be a directory inside the checkout scratch directory.");
    }
  }
  return directory;
}

async function buildLocalDashboard(root: string, output: string): Promise<void> {
  const dashboard = join(root, "apps", "dashboard");
  const require = createRequire(join(dashboard, "package.json"));
  const vite = join(dirname(require.resolve("vite/package.json")), "bin", "vite.js");
  await new Promise<void>((resolve, reject) => {
    const builder = spawn(process.execPath, [vite, "build", "--outDir", output, "--emptyOutDir"], {
      cwd: dashboard,
      // The combined listener serves its own same-origin API.
      env: {
        ...process.env,
        NODE_ENV: "production",
        VITE_API_BASE_URL: "/api",
        VITE_LIGHTWEIGHT_POLLING: "1",
      },
      stdio: ["ignore", "inherit", "inherit"],
      windowsHide: true,
    });
    builder.once("error", reject);
    builder.once("close", (code, signal) => code === 0
      ? resolve()
      : reject(new Error(`Local dashboard build ended with ${signal ?? `exit code ${code}`}.`)));
  });
}

function fingerprint(directory: string, paths: readonly string[]): string {
  const hash = createHash("sha256");
  function add(path: string): void {
    const file = join(directory, path);
    const stat = lstatSync(file);
    if (stat.isDirectory()) {
      for (const name of readdirSync(file).sort()) add(`${path}/${name}`);
      return;
    }
    if (!stat.isFile()) throw new Error(`Unexpected file type for ${path}.`);
    hash.update(`${path}\0${createHash("sha256").update(readFileSync(file)).digest("hex")}\0`);
  }
  for (const path of paths) add(path);
  return hash.digest("hex");
}

function inputFingerprint(root: string): string {
  const optionalInputs = ["public", ".env", ".env.local", ".env.production", ".env.production.local"]
    .map((name) => `apps/dashboard/${name}`).filter((path) => lstatSync(join(root, path), { throwIfNoEntry: false }));
  return fingerprint(root, [...dashboardInputs, ...optionalInputs]);
}

function outputFingerprint(output: string): string {
  const hash = fingerprint(output, ["index.html", "assets"]);
  const html = readFileSync(join(output, "index.html"), "utf8");
  const references = [...html.matchAll(/\b(?:src|href)=["']\/assets\/([^"']+)["']/g)].map((match) => match[1]!);
  if (!references.some((file) => file.endsWith(".js")) || references.some((file) =>
    !/^[\w-]+\.[a-z]+$/.test(file) || !Object.hasOwn(assetTypes, extname(file)) ||
    !lstatSync(join(output, "assets", file)).isFile())) {
    throw new Error("Dashboard entry bundle or a referenced asset is missing.");
  }
  return hash;
}

function verifyReceipt(root: string, cache: string, receipt: string, inputs: string, stagedBuild?: string): string {
  if (!lstatSync(receipt).isFile()) throw new Error("Invalid build receipt.");
  const { version, checkout, inputs: recordedInputs, artifacts, directory } = JSON.parse(readFileSync(receipt, "utf8"));
  if ((version !== 1 && version !== 2) || checkout !== root) throw new Error("Build receipt does not match this checkout.");
  if (recordedInputs !== inputs) throw new Error("Dashboard build inputs changed.");
  if ((version === 2 && (typeof directory !== "string" || !buildDirectoryPattern.test(directory))) ||
      (stagedBuild !== undefined && (version !== 2 || directory !== stagedBuild))) {
    throw new Error("Invalid dashboard build directory in receipt.");
  }
  const output = version === 1 ? cache : dashboardDirectory(root, false, "tmp", prebuiltDirectory, directory);
  if (artifacts !== outputFingerprint(output)) throw new Error("Dashboard build artifacts changed.");
  return output;
}

export function verifyDashboard(repositoryPath = repository): string {
  const root = realpathSync(repositoryPath);
  const cache = dashboardDirectory(root, false, "tmp", prebuiltDirectory);
  return verifyReceipt(root, cache, join(cache, receiptFile), inputFingerprint(root));
}

function publishDashboardReceipt(build: string, cache: string): string {
  try {
    // Only the receipt moves. A refused rename preserves both the active receipt and the staged build.
    renameSync(join(build, receiptFile), join(cache, receiptFile));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Dashboard receipt publication failed. Verified build retained in ${build}. Rerun the preparation command to publish it. ${reason}`, { cause: error });
  }
  return build;
}

export async function prepareDashboard(repositoryPath = repository): Promise<string> {
  const root = realpathSync(repositoryPath);
  const cache = dashboardDirectory(root, true, "tmp", prebuiltDirectory);
  const inputs = inputFingerprint(root);
  try {
    return verifyReceipt(root, cache, join(cache, receiptFile), inputs);
  } catch {
    // Only a verified receipt for the current inputs can be reused.
  }

  for (const entry of readdirSync(cache, { withFileTypes: true })) {
    if (!entry.isDirectory() || !buildDirectoryPattern.test(entry.name)) continue;
    let prepared: string;
    try {
      const staged = dashboardDirectory(root, false, "tmp", prebuiltDirectory, entry.name);
      prepared = verifyReceipt(root, cache, join(staged, receiptFile), inputs, entry.name);
    } catch {
      continue;
    }
    return publishDashboardReceipt(prepared, cache);
  }

  // Vite owns this new directory. No launcher sees it until the verified receipt is published.
  const build = mkdtempSync(join(cache, "build-"));
  try {
    await buildLocalDashboard(root, build);
    if (inputFingerprint(root) !== inputs) throw new Error("Dashboard inputs changed during preparation. Run preparation again.");
    const artifacts = outputFingerprint(build);
    writeFileSync(join(build, receiptFile), JSON.stringify({
      version: 2, checkout: root, inputs, artifacts, directory: basename(build),
    }), { flag: "wx" });
  } catch (error) {
    if (lstatSync(build, { throwIfNoEntry: false })) {
      const incomplete = dashboardDirectory(root, false, "tmp", prebuiltDirectory, basename(build));
      rmSync(incomplete, { recursive: true, force: true });
    }
    throw error;
  }
  return publishDashboardReceipt(build, cache);
}

export async function loadLocalDashboard(environment = process.env, repositoryPath = repository): Promise<string> {
  const release = join(repositoryPath, "production-release.json");
  if (lstatSync(release, { throwIfNoEntry: false })) {
    const receipt = JSON.parse(readFileSync(release, "utf8")) as { format?: number; dashboard?: string };
    const directory = dashboardDirectory(realpathSync(repositoryPath), false, "dashboard");
    if (receipt.format !== 1 || receipt.dashboard !== outputFingerprint(directory)) throw new Error("Production dashboard verification failed.");
    return directory;
  }
  const preview = readOnlyPreviewEnabled(environment);
  try {
    return verifyDashboard(repositoryPath);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const mode = preview ? "Read-only preview" : environment.ARBIX_SPOT_PAPER === "1" ? "Spot paper" : "ArbiX";
    throw new Error(`${mode} requires a verified prebuilt dashboard. ${reason} Close other ArbiX sessions, then run separately from the repository root: ${preparationCommand}`, { cause: error });
  }
}

export function dashboardReleaseFingerprint(path: string): string { return outputFingerprint(path); }

function sendFile(reply: FastifyReply, path: string, type: string, cache: string) {
  const metadata = lstatSync(path, { throwIfNoEntry: false });
  if (!metadata?.isFile()) return reply.code(404).send({ error: "Dashboard file unavailable." });
  return reply.type(type).header("Cache-Control", cache).send(createReadStream(path));
}

export function mountLocalDashboard(app: FastifyInstance, directory: string): void {
  for (const page of Object.values(TERMINAL_PAGE_PATHS)) {
    app.get(page, async (_request, reply) =>
      sendFile(reply, join(directory, "index.html"), "text/html; charset=utf-8", "no-cache"));
  }
  app.get<{ Params: { file: string } }>("/assets/:file", async ({ params: { file } }, reply) => {
    const type = assetTypes[extname(file)];
    if (!type || !/^[\w-]+\.[a-z]+$/.test(file)) return reply.code(404).send({ error: "Dashboard asset unavailable." });
    return sendFile(reply, join(directory, "assets", file), type, "public, max-age=31536000, immutable");
  });
}
