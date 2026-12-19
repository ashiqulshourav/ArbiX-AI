import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("closes the isolated store when cancelled before discovery", () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-public-soak-cancel-"));
  const scratch = join(directory, "scratch");
  const cancel = join(directory, "cancel.request");
  const output = join(directory, "events.jsonl");
  try {
    mkdirSync(scratch);
    writeFileSync(cancel, "cancel\n");
    const script = fileURLToPath(new URL("./public-feed-soak.ts", import.meta.url));
    const run = spawnSync(process.execPath, ["--unhandled-rejections=strict", "--expose-gc", "--import", "tsx", script,
      "--duration-s", "20", "--sample-ms", "1000", "--warmup-s", "2", "--scenarios", "none",
      "--port", "0", "--out", output, "--cancel-file", cancel], {
      cwd: fileURLToPath(new URL("../..", import.meta.url)),
      env: { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch,
        ARBIX_DATABASE_PATH: ":memory:", TSX_DISABLE_CACHE: "1" },
      encoding: "utf8", timeout: 10_000, windowsHide: true,
    });
    expect(run.error).toBeUndefined();
    expect(run.status, run.stderr).toBe(1);
    expect(readdirSync(directory), run.stderr).toContain("events.jsonl");
    const events = readFileSync(output, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
    expect(events.map(({ kind }) => kind)).toEqual(["start", "cancel-requested", "teardown-start", "teardown", "result"]);
    expect(events[0]).toMatchObject({
      version: 3, apiTransport: "loopback-http", initialResources: {
        rss: expect.any(Number), rssBeforeGc: expect.any(Number), heapTotal: expect.any(Number),
        external: expect.any(Number), arrayBuffers: expect.any(Number), v8PhysicalHeapBytes: expect.any(Number),
        websocket: [], sqlite: { open: true, walBytes: expect.any(Number), shmBytes: expect.any(Number), writerLockPresent: true },
      },
    });
    expect(events[3]).toMatchObject({
      kind: "teardown", sockets: 0, listeners: 0, websocket: [],
      sqlite: { open: false, walBytes: null, shmBytes: null, writerLockPresent: false },
    });
    expect(events.at(-1)).toMatchObject({
      passed: false, cancelled: true, teardownVerified: true, failure: "Operator interrupted the soak", measuredMs: 0,
    });
    expect(readdirSync(scratch)).toEqual([]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 15_000);
