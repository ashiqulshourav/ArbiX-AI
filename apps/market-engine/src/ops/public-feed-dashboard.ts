import { fork, spawnSync, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const drillViews: Record<string, string[]> = {
  stale: ["stale", "stale-recovered"],
  "socket-drop": ["socket-drop-recovered"],
  graceful: ["graceful-stopped", "graceful-recovered"],
  emergency: ["emergency-latched", "emergency-reset", "emergency-recovered"],
};

export function dashboardCheckpoints(scenarios: string[]): string[] {
  return ["running", ...scenarios.flatMap((scenario) => drillViews[scenario]!), "stopped"];
}

type Reply = { id: string; error?: string; observation?: string; screenshot?: string };
type Capture = { checkpoint: string; observation?: string; screenshot?: string; error?: string };

export function launchDashboardEvidence(directory: string, address: string, symbols: string[], expected: string[]) {
  mkdirSync(directory);
  const log = openSync(join(directory, "observer.log"), "wx");
  const script = fileURLToPath(new URL("../../../dashboard/scripts/soak-observer.mjs", import.meta.url));
  // The observer is a separate process so browser and Vite allocations stay outside engine RSS.
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  let child: ChildProcess;
  try {
    child = fork(script, [directory, address, JSON.stringify(symbols)], {
      execArgv: [], windowsHide: true, env, stdio: ["ignore", log, log, "ipc"],
    });
  } finally {
    closeSync(log);
  }

  const captures: Capture[] = [];
  const errors: string[] = [];
  const pending = new Map<string, (reply: Reply) => void>();
  let stopping = false;
  let exited = false;
  let forced = false;
  let exitCode: number | null = null;
  const exit = new Promise<void>((resolve) => {
    child.on("exit", (code) => {
      exited = true;
      exitCode = code;
      if (!stopping || code !== 0) errors.push(`Dashboard observer exited with code ${String(code)}`);
      for (const [id, done] of pending) done({ id, error: "Dashboard observer exited" });
      resolve();
    });
    child.on("error", (error) => {
      errors.push(error.message);
      if (child.pid === undefined) {
        for (const [id, done] of pending) done({ id, error: error.message });
        resolve();
      }
    });
  });
  child.on("message", (reply: Reply) => pending.get(reply.id)?.(reply));

  function receive(id: string, timeoutMs: number): Promise<Reply> {
    return new Promise((resolve) => {
      const finish = (reply: Reply) => {
        clearTimeout(timer);
        pending.delete(id);
        resolve(reply);
      };
      const timer = setTimeout(() => finish({ id, error: `Dashboard ${id} timed out` }), timeoutMs).unref();
      pending.set(id, finish);
    });
  }

  const ready = receive("ready", 20_000).then((reply) => {
    if (reply.error) errors.push(reply.error);
    return !reply.error;
  });

  return {
    ready,
    async capture(checkpoint: string) {
      if (!child.connected || stopping) return;
      const response = receive(checkpoint, 15_000);
      const fail = (error: Error) => pending.get(checkpoint)?.({ id: checkpoint, error: error.message });
      try {
        child.send({ id: checkpoint, requestedAt: new Date().toISOString() }, (error) => {
          if (error) fail(error);
        });
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
      const { error, observation, screenshot } = await response;
      const captured = { checkpoint, observation, screenshot, error };
      captures.push(captured);
      if (error) errors.push(`${checkpoint}: ${error}`);
      return captured;
    },
    async close() {
      stopping = true;
      if (child.connected) child.disconnect();
      const timer = setTimeout(() => {
        if (exited || child.pid === undefined) return;
        forced = true;
        if (process.platform === "win32") {
          spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 3_000 });
        }
        child.kill("SIGKILL");
      }, 12_000);
      let hardDeadline: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([exit, new Promise<void>((resolve) => {
          hardDeadline = setTimeout(() => {
            errors.push("Dashboard observer teardown could not be confirmed");
            child.unref();
            resolve();
          }, 17_000);
        })]);
      } finally {
        clearTimeout(timer);
        clearTimeout(hardDeadline);
      }
      const missing = expected.filter((checkpoint) => !captures.some((capture) =>
        capture.checkpoint === checkpoint && capture.screenshot && capture.observation && !capture.error));
      let teardown: { browserClosed: boolean; forcedBrowser: boolean; proxyClosed: boolean; scratchRemoved: boolean } | undefined;
      try {
        teardown = JSON.parse(readFileSync(join(directory, "teardown.json"), "utf8"));
      } catch {
        errors.push("Dashboard observer teardown receipt is unavailable");
      }
      const cleanShutdown = !forced && exited && teardown?.browserClosed === true &&
        teardown.forcedBrowser === false && teardown.proxyClosed === true && teardown.scratchRemoved === true;
      return {
        status: cleanShutdown && exitCode === 0 && errors.length === 0 && missing.length === 0 ? "passed" : "failed",
        cleanShutdown, expected, captures, missing, errors,
        directory, teardown,
      };
    },
  };
}
