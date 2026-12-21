import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance, FastifyReply } from "fastify";
import { resolvePaper03Selection } from "../ops/paper03-profile.js";
import { readOnlyPreviewEnabled } from "./server-config.js";

export const LOCAL_DASHBOARD_PORT = 5173;

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
const pages = ["/", "/markets", "/scanner", "/order-books", "/paper-trading", "/paper-execution", "/risk", "/system"];
const assetTypes: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const prebuiltDirectory = "arbix-paper-03-dashboard";
const receiptFile = "build-receipt.json";
const preparationCommand = "pnpm --filter @arbix/market-engine exec node --import tsx src/api/prepare-paper03-dashboard.ts";
const dashboardInputs = [
  "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.base.json",
  "apps/dashboard/package.json", "apps/dashboard/index.html", "apps/dashboard/tsconfig.json",
  "apps/dashboard/vite.config.ts", "apps/dashboard/src",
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

async function buildLocalDashboard(root: string, output: string, lightweight: string, production = false): Promise<void> {
  const dashboard = join(root, "apps", "dashboard");
  const require = createRequire(join(dashboard, "package.json"));
  const vite = join(dirname(require.resolve("vite/package.json")), "bin", "vite.js");
  await new Promise<void>((resolve, reject) => {
    const builder = spawn(process.execPath, [vite, "build", "--outDir", output, "--emptyOutDir"], {
      cwd: dashboard,
      // The combined listener serves its own same-origin API.
      env: {
        ...process.env,
        ...(production ? { NODE_ENV: "production" } : {}),
        VITE_API_BASE_URL: "/api",
        VITE_LIGHTWEIGHT_POLLING: lightweight,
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

export async function preparePaper03Dashboard(repositoryPath = repository): Promise<string> {
  const root = realpathSync(repositoryPath);
  const scratch = dashboardDirectory(root, true, "tmp");
  const output = join(scratch, prebuiltDirectory);
  const inputs = inputFingerprint(root);
  // A build interrupted before publication can only leave files in its own scratch directory.
  const staging = mkdtempSync(join(scratch, "arbix-paper-03-build-"));
  const build = join(staging, "build");
  try {
    await buildLocalDashboard(root, build, "1", true);
    if (inputFingerprint(root) !== inputs) throw new Error("Dashboard inputs changed during preparation. Run preparation again.");
    const artifacts = outputFingerprint(build);
    writeFileSync(join(build, receiptFile), JSON.stringify({ version: 1, checkout: root, inputs, artifacts }), { flag: "wx" });
    if (lstatSync(output, { throwIfNoEntry: false })) {
      dashboardDirectory(root, false, "tmp", prebuiltDirectory);
      renameSync(output, join(staging, "previous"));
    }
    renameSync(build, output);
    return output;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

export async function loadLocalDashboard(environment = process.env, repositoryPath = repository): Promise<string> {
  const root = realpathSync(repositoryPath);
  const preview = readOnlyPreviewEnabled(environment);
  if (preview || resolvePaper03Selection(environment)) {
    try {
      const output = dashboardDirectory(root, false, "tmp", prebuiltDirectory);
      const receipt = join(output, receiptFile);
      if (!lstatSync(receipt).isFile()) throw new Error("Invalid build receipt.");
      const { version, checkout, inputs, artifacts } = JSON.parse(readFileSync(receipt, "utf8"));
      if (version !== 1 || checkout !== root) throw new Error("Build receipt does not match this checkout.");
      if (inputs !== inputFingerprint(root)) throw new Error("Dashboard build inputs changed.");
      if (artifacts !== outputFingerprint(output)) throw new Error("Dashboard build artifacts changed.");
      return output;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const mode = preview ? "Read-only preview" : "PAPER-03";
      throw new Error(`${mode} requires a verified prebuilt dashboard. ${reason} Close other ArbiX sessions, then run separately from the repository root: ${preparationCommand}`, { cause: error });
    }
  }

  const output = join(root, "tmp", "arbix-local-dashboard");
  await buildLocalDashboard(root, output, environment.VITE_LIGHTWEIGHT_POLLING ?? "1");
  return output;
}

function sendFile(reply: FastifyReply, path: string, type: string, cache: string) {
  const metadata = lstatSync(path, { throwIfNoEntry: false });
  if (!metadata?.isFile()) return reply.code(404).send({ error: "Dashboard file unavailable." });
  return reply.type(type).header("Cache-Control", cache).send(createReadStream(path));
}

export function mountLocalDashboard(app: FastifyInstance, directory: string): void {
  for (const page of pages) {
    app.get(page, async (_request, reply) =>
      sendFile(reply, join(directory, "index.html"), "text/html; charset=utf-8", "no-cache"));
  }
  app.get<{ Params: { file: string } }>("/assets/:file", async ({ params: { file } }, reply) => {
    const type = assetTypes[extname(file)];
    if (!type || !/^[\w-]+\.[a-z]+$/.test(file)) return reply.code(404).send({ error: "Dashboard asset unavailable." });
    return sendFile(reply, join(directory, "assets", file), type, "public, max-age=31536000, immutable");
  });
}
