import { spawn } from "node:child_process";
import { createReadStream, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance, FastifyReply } from "fastify";

export const LOCAL_DASHBOARD_PORT = 5173;

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
const dashboard = fileURLToPath(new URL("../../../dashboard/", import.meta.url));
const pages = ["/", "/markets", "/scanner", "/order-books", "/paper-trading", "/paper-execution", "/risk", "/system"];
const assetTypes: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

export async function buildLocalDashboard(): Promise<string> {
  const root = realpathSync(repository);
  const scratch = join(root, "tmp");
  mkdirSync(scratch, { recursive: true });
  if (relative(root, realpathSync(scratch)) !== "tmp") throw new Error("Local dashboard scratch must stay in this checkout.");
  const output = join(scratch, "arbix-local-dashboard");
  mkdirSync(output, { recursive: true });
  if (relative(root, realpathSync(output)) !== join("tmp", "arbix-local-dashboard")) {
    throw new Error("Local dashboard build directory must stay in the checkout scratch directory.");
  }

  const require = createRequire(join(dashboard, "package.json"));
  const vite = join(dirname(require.resolve("vite/package.json")), "bin", "vite.js");
  await new Promise<void>((resolve, reject) => {
    const builder = spawn(process.execPath, [vite, "build", "--outDir", output, "--emptyOutDir"], {
      cwd: dashboard,
      // The combined listener serves its own same-origin API.
      env: { ...process.env, VITE_API_BASE_URL: "/api", VITE_LIGHTWEIGHT_POLLING: process.env.VITE_LIGHTWEIGHT_POLLING ?? "1" },
      stdio: ["ignore", "inherit", "inherit"],
      windowsHide: true,
    });
    builder.once("error", reject);
    builder.once("close", (code, signal) => code === 0
      ? resolve()
      : reject(new Error(`Local dashboard build ended with ${signal ?? `exit code ${code}`}.`)));
  });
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
