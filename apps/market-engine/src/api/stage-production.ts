import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { dashboardReleaseFingerprint, verifyDashboard } from "./local-dashboard.js";

const root = realpathSync(fileURLToPath(new URL("../../../../", import.meta.url)));
const version = process.argv[2];
if (!version || !/^[0-9]+\.[0-9]+\.[0-9]+(?:[-.][a-z0-9]+)*$/i.test(version) || process.argv.length !== 3) {
  throw new Error("Pass an explicit release version, such as 0.1.0-rc.1.");
}
const dashboard = verifyDashboard(root);
const scratch = join(root, "tmp");
mkdirSync(scratch, { recursive: true });
const stage = mkdtempSync(join(scratch, `arbix-release-${version}-`));
const workspace = new Map([
  ["@arbix/shared-types", "packages/shared-types/src/index.ts"],
]);
const sources = new Set<string>();
const installed = new Map<string, string>();
const shipping = (file: string) => join(stage, file);
const json = (path: string) => JSON.parse(readFileSync(path, "utf8")) as PackageInfo;
interface PackageInfo { name?: string; version?: string; dependencies?: Record<string, string> }

function packageRoot(name: string, importer: string) {
  const require = createRequire(importer);
  try { return dirname(realpathSync(require.resolve(`${name}/package.json`))); }
  catch {
    let folder = dirname(realpathSync(require.resolve(name)));
    for (;;) {
      const candidate = join(folder, "package.json");
      if (existsSync(candidate) && json(candidate).name === name) return folder;
      const parent = dirname(folder);
      if (parent === folder) throw new Error(`Missing package manifest for ${name}.`);
      folder = parent;
    }
  }
}

function dependencies(name: string, importer: string, context = stage) {
  const origin = packageRoot(name, importer);
  const rootTarget = shipping(`node_modules/${name}`);
  let target = rootTarget;
  let candidate = context;
  for (;;) {
    const nearest = join(candidate, "node_modules", name);
    const previous = installed.get(nearest);
    if (previous) {
      if (previous === origin) return;
      if (context === stage) throw new Error(`Conflicting direct dependency ${name}.`);
      target = join(context, "node_modules", name);
      break;
    }
    if (candidate === stage) break;
    candidate = dirname(candidate);
  }
  installed.set(target, origin);
  const manifest = json(join(origin, "package.json"));
  cpSync(origin, target, { recursive: true, errorOnExist: true, filter: (path) => {
    if (path === origin) return true;
    const name = path.slice(path.lastIndexOf(sep) + 1);
    return !["node_modules", ".git", ".github", "test", "tests"].includes(name) &&
      /^[A-Za-z0-9_.@+ -]+$/.test(name) && !lstatSync(path).isSymbolicLink();
  } });
  for (const child of Object.keys(manifest.dependencies ?? {})) dependencies(child, join(origin, "package.json"), target);
}

function compile(path: string) {
  if (sources.has(path)) return;
  const sub = relative(root, path);
  if (sub.startsWith("..") || !sub.endsWith(".ts")) throw new Error("Release source outside the product packages.");
  sources.add(path);
  const emitted = ts.transpileModule(readFileSync(path, "utf8"), {
    fileName: path, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
  }).outputText;
  const output = shipping(sub.replace(/\.ts$/, ".js"));
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, emitted, { flag: "wx" });
  for (const { fileName } of ts.preProcessFile(emitted, true, true).importedFiles) {
    if (fileName.startsWith(".")) compile(resolve(dirname(path), fileName.replace(/\.js$/, ".ts")));
    else if (!isBuiltin(fileName)) {
      const name = fileName.split("/").slice(0, fileName.startsWith("@") ? 2 : 1).join("/");
      const internal = workspace.get(name);
      if (internal) compile(join(root, internal));
      else dependencies(name, path);
    }
  }
}

writeFileSync(shipping("package.json"), JSON.stringify({ name: "arbix-production", version, type: "module", private: true }));
// Ship only the running server's dependency graph. Native order contracts are fixture entry points.
compile(join(root, "apps/market-engine/src/api/server.ts"));
compile(join(root, "apps/market-engine/src/persistence/recover-writer-lock-cli.ts"));
for (const [name, source] of workspace) {
  if (!sources.has(join(root, source))) continue;
  const directory = shipping(`node_modules/${name}`);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "package.json"), JSON.stringify({ name, type: "module", exports: "./index.js" }));
  writeFileSync(join(directory, "index.js"), `export * from "../../../${source.replace(/\.ts$/, ".js")}";\n`);
}
cpSync(join(root, "scripts", "Start-ArbixProduction.ps1"), shipping("Start-Arbix.ps1"));
cpSync(join(root, "scripts", "production-bootstrap.mjs"), shipping("production.mjs"));
cpSync(join(root, "scripts", "production-writer-recovery.ps1"), shipping("production-writer-recovery.ps1"));
cpSync(join(dashboard, "index.html"), shipping("dashboard/index.html"));
cpSync(join(dashboard, "assets"), shipping("dashboard/assets"), { recursive: true });
mkdirSync(shipping("docs"));
for (const name of ["TRADING_SESSION_RUNBOOK.md", "PRODUCTION_RELEASE_RUNBOOK.md", "FUTURES_PAPER_RUNBOOK.md", "RESEARCH_WORKSPACE.md"]) {
  cpSync(join(root, "docs", name), shipping(`docs/${name}`));
}
function inventory(dir: string): { path: string; sha256: string }[] {
  return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) return inventory(file);
    if (!entry.isFile()) throw new Error("Release assets must be ordinary files.");
    return [{ path: relative(stage, file).split(sep).join("/"), sha256: createHash("sha256").update(readFileSync(file)).digest("hex") }];
  });
}
const files = inventory(stage);
writeFileSync(shipping("production-release.json"), JSON.stringify({ format: 1, version, platform: process.platform, arch: process.arch,
  nodeAbi: process.versions.modules, live: false, dashboard: dashboardReleaseFingerprint(shipping("dashboard")), files }, null, 2), { flag: "wx" });
console.info(stage);
