import { fork } from "node:child_process";
import { watch } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function watchDevelopmentApi(
  sourceDirectory = fileURLToPath(new URL("..", import.meta.url)),
  entry = fileURLToPath(new URL("./server.ts", import.meta.url)),
): { stop: () => Promise<void> } {
  function launch() {
    const worker = fork(entry, ["--development"], {
      execArgv: ["--import", "tsx"],
      stdio: ["ignore", "inherit", "inherit", "ipc"],
      windowsHide: true,
    });
    const exited = new Promise<number>((resolve) => {
      worker.once("error", (error) => {
        console.error("Development API child:", error.message);
        if (worker.pid === undefined) resolve(1);
      });
      worker.once("exit", (code, signal) => {
        if (signal) console.error(`Development API child exited on ${signal}.`);
        resolve(code ?? 1);
      });
    });
    return { worker, exited };
  }

  const watcher = watch(sourceDirectory, { recursive: true }, (_event, filename) => {
    if (!filename?.endsWith(".ts") || filename.endsWith(".test.ts") || stopping || restarting) return;
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      restarting = reload().finally(() => { restarting = undefined; });
    }, 125);
  });
  let child = launch();
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let restarting: Promise<void> | undefined;
  let stopping: Promise<void> | undefined;

  async function stopChild(): Promise<number> {
    const { worker, exited } = child;
    if (worker.connected) {
      // Windows child.kill() would bypass the server's graceful shutdown handler.
      worker.disconnect();
    }
    return exited;
  }

  async function reload(): Promise<void> {
    console.info("Source changed. Closing the development API before reloading.");
    await stopChild();
    if (!stopping) child = launch();
  }

  function stop(): Promise<void> {
    stopping ??= Promise.resolve().then(async () => {
      watcher.close();
      clearTimeout(debounce);
      if (restarting) await restarting;
      process.exitCode = await stopChild();
    }).finally(() => {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
    });
    return stopping;
  }

  function onSignal(): void {
    void stop();
  }
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  watcher.on("error", (error) => {
    console.error("Development API watcher:", error.message);
    void stop().then(() => { process.exitCode = 1; });
  });

  return { stop };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  watchDevelopmentApi();
}
