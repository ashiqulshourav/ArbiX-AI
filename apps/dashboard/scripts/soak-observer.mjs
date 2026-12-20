import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Agent } from "node:http";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const venues = { binance: "Binance", bybit: "Bybit", okx: "OKX" };
const endpoints = ["status", "orderbooks", "arbitrage"];
const dashboard = fileURLToPath(new URL("../", import.meta.url));
const refreshButton = '[aria-label="Refresh order-book data"]';
const readView = `(() => {
  const engine = document.querySelector('[aria-label="Engine Control"]');
  return {
    state: engine?.querySelector(".engine-control__state strong")?.textContent,
    engine: engine?.innerText,
    refreshAt: document.querySelector(".markets-freshness time")?.dateTime,
    buttons: Object.fromEntries([...engine?.querySelectorAll("button") ?? []].map(b => [b.innerText.trim(), !b.disabled])),
    books: [...document.querySelectorAll(".order-books-section tbody tr")].map(tr => [
      tr.querySelector(".order-books-symbol")?.textContent, tr.cells[1]?.innerText.trim(),
      tr.querySelector(".order-books-status .status-badge")?.textContent.trim()
    ])
  };
})()`;

function expectedView(checkpoint) {
  const latched = checkpoint === "emergency-latched";
  const stopped = latched || ["stopped", "graceful-stopped", "emergency-reset"].includes(checkpoint);
  return {
    state: latched ? "ERROR" : stopped ? "STOPPED" : "RUNNING",
    books: stopped ? "Unavailable" : checkpoint === "stale" ? "Stale" : "Valid",
    canStart: stopped && !latched, latched,
  };
}

export function validateCapture(checkpoint, symbols, direct, proxy, rendered) {
  const expected = expectedView(checkpoint);
  const pairs = symbols.flatMap(symbol => Object.keys(venues).map(venue => [`${symbol}/USDT`, venue]));
  for (const [source, endpoints] of Object.entries({ direct, proxy })) {
    for (const endpoint of ["status", "orderbooks", "arbitrage"]) {
      assert.equal(endpoints[endpoint].http, 200, `${source} /${endpoint} returned HTTP ${endpoints[endpoint].http}`);
    }
    const { status, orderbooks, arbitrage } = Object.fromEntries(
      Object.entries(endpoints).map(([key, value]) => [key, value.body]),
    );
    assert.equal(status.mode, "paper-only", `${source} mode`);
    assert.equal(status.masterState, expected.state, `${source} engine state`);
    assert.equal(status.executionReady, false, `${source} executionReady`);
    assert.equal(status.canStart, expected.canStart, `${source} Start eligibility`);
    assert.equal(status.canResetEmergencyStop, expected.latched, `${source} reset eligibility`);
    assert.equal(status.startedAt, direct.status.body.startedAt, "Engine start identity");
    if (expected.latched) {
      assert.equal(status.emergencyStop?.trigger, "operator", `${source} emergency latch`);
      assert.equal(status.emergencyStop?.persisted, true, `${source} durable latch`);
      assert.equal(status.emergencyStop.activatedAt, direct.status.body.emergencyStop?.activatedAt, "Latch identity");
    } else {
      assert(!status.emergencyStop, `${source} latch cleared`);
    }
    const books = orderbooks.orderBooks;
    assert.equal(status.orderBooks.registered, books.length, `${source} book count`);
    assert.deepEqual(status.orderBooks.status.map(book => [book.symbol, book.exchange, book.valid]),
      books.map(book => [book.symbol, book.exchange, book.valid]), `${source} book status consistency`);
    assert.deepEqual(books.map(book => [book.symbol, book.exchange]).sort(),
      expected.books === "Unavailable" ? [] : [...pairs].sort(), `${source} expected venue books`);
    for (const book of books) {
      assert(book.valid && Number.isFinite(book.ageMs), `${source} valid book and age`);
      assert(expected.books === "Stale" ? book.ageMs > 3_000 : book.ageMs >= 0 && book.ageMs <= 2_000,
        `${source} expected ${expected.books.toLowerCase()} book, got ${book.ageMs} ms`);
    }
    assert(arbitrage.opportunities.every(entry => entry.executionReady === false), `${source} paper-only opportunities`);
    if (expected.books !== "Valid") {
      assert.equal(arbitrage.opportunities.length, 0, `${source} zero scanner candidates`);
    }
    if (expected.books === "Stale") assert(arbitrage.diagnostics.staleOrderBook > 0, `${source} scanner stale denials`);
  }
  if (rendered) {
    assert(rendered.refreshAt, "Dashboard API snapshot is missing");
    assert.equal(rendered.state, expected.state, "Rendered engine state");
    assert(rendered.engine.includes("executionReady: false"), "Rendered paper-only state");
    assert.equal(rendered.engine.includes("Emergency stop active"), expected.latched, "Rendered emergency latch");
    assert.equal(rendered.buttons.Start, expected.canStart, "Rendered Start eligibility");
    assert.equal(rendered.buttons.Stop, expected.state === "RUNNING", "Rendered Stop eligibility");
    assert.equal(rendered.buttons["Reset emergency stop"], expected.latched ? true : undefined, "Rendered reset eligibility");
    assert(!rendered.engine.includes("Restart lock unconfirmed"), "Rendered durable latch");
    assert.deepEqual([...rendered.books].sort(),
      pairs.map(([symbol, venue]) => [symbol, venues[venue], expected.books]).sort(), "Rendered venue books");
  }
}

function browserExecutable() {
  if (process.env.ARBIX_SOAK_BROWSER) {
    const path = resolve(process.env.ARBIX_SOAK_BROWSER);
    assert(existsSync(path), "ARBIX_SOAK_BROWSER points to a missing executable");
    return path;
  }
  const candidates = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
    .filter(Boolean).flatMap(root => [
      join(root, "Google/Chrome/Application/chrome.exe"), join(root, "Microsoft/Edge/Application/msedge.exe"),
    ]);
  candidates.push("/usr/bin/chromium", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
  const path = candidates.find(existsSync);
  assert(path, "Install Chrome, Edge or Chromium, or set ARBIX_SOAK_BROWSER to its executable");
  return path;
}

async function connectBrowser(profile, signal, log) {
  const devTools = join(profile, "DevToolsActivePort");
  let port;
  let path;
  while (!path) {
    signal.throwIfAborted();
    if (existsSync(devTools)) [port, path] = readFileSync(devTools, "utf8").trim().split(/\r?\n/);
    if (!path) await sleep(100, undefined, { signal });
  }
  assert(/^\d+$/.test(port) && /^\/devtools\/browser\/[\w-]+$/.test(path), "Invalid local CDP endpoint");
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  const pending = new Map();
  let id = 0;
  let page;
  const fail = () => {
    for (const complete of pending.values()) complete({ error: { message: "Browser CDP disconnected" } });
  };
  socket.addEventListener("error", fail);
  socket.addEventListener("close", fail);
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) pending.get(message.id)?.(message);
    if (message.method === "Runtime.exceptionThrown") log("browser-error", { error: message.params.exceptionDetails.text });
  });
  try {
    await new Promise((done, reject) => {
      socket.addEventListener("open", done, { once: true, signal });
      socket.addEventListener("error", () => reject(new Error("Could not open local browser CDP")), { once: true, signal });
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  } catch (error) {
    socket.close();
    throw error;
  }
  const call = (method, params = {}, sessionId = page) => new Promise((done, reject) => {
    const key = ++id;
    const timer = setTimeout(() => complete({ error: { message: `CDP timeout for ${method}` } }), 3_000);
    function complete(message) {
      pending.delete(key);
      clearTimeout(timer);
      if (message.error) reject(new Error(message.error.message));
      else done(message.result);
    }
    pending.set(key, complete);
    try { socket.send(JSON.stringify({ id: key, method, params, sessionId: sessionId ?? undefined })); }
    catch (error) { complete({ error }); }
  });
  return {
    async navigate(url) {
      const { targetId } = await call("Target.createTarget", { url: "about:blank" });
      ({ sessionId: page } = await call("Target.attachToTarget", { targetId, flatten: true }));
      await call("Runtime.enable");
      const navigation = await call("Page.navigate", { url });
      assert(!navigation.errorText, navigation.errorText);
    },
    async evaluate(expression) {
      const response = await call("Runtime.evaluate", { expression, returnByValue: true });
      assert(!response.exceptionDetails, response.exceptionDetails?.text);
      return response.result.value;
    },
    async screenshot() {
      const { cssContentSize: { width, height } } = await call("Page.getLayoutMetrics");
      const { data } = await call("Page.captureScreenshot", {
        format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 },
      });
      return Buffer.from(data, "base64");
    },
    async close() {
      try { await call("Browser.close", {}, null); } finally { socket.close(); }
    },
  };
}

async function readApi(base, signal) {
  return Object.fromEntries(await Promise.all(endpoints.map(async endpoint => {
    const url = `${base}/${endpoint}`;
    const requestedAt = new Date().toISOString();
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(2_000)]), redirect: "error" });
    return [endpoint, { url, requestedAt, at: new Date().toISOString(), http: response.status, body: await response.json() }];
  })));
}

export function createEvidenceProxy(api, cacheDir) {
  const url = new URL(api);
  assert(url.protocol === "http:" && url.hostname === "127.0.0.1" && url.origin === api && url.port,
    "Dashboard evidence requires the isolated loopback API");
  // Vite's proxy defaults to opening an upstream connection for each request.
  const upstream = new Agent({ keepAlive: true, maxSockets: 8, maxFreeSockets: 8 });
  let vite;
  return {
    async listen() {
      vite = await createServer({
        root: dashboard, cacheDir, clearScreen: false,
        server: {
          host: "127.0.0.1", port: 0, strictPort: true, watch: null, hmr: false,
          proxy: { "/api": { target: api, agent: upstream } },
        },
        plugins: [{
          name: "ops02-read-only",
          configureServer(server) {
            server.middlewares.use((request, response, next) => {
              if (request.url?.startsWith("/api/") && request.method !== "GET") {
                response.statusCode = 405;
                response.end();
              } else next();
            });
          },
        }],
      });
      await vite.listen();
      return `http://127.0.0.1:${vite.httpServer.address().port}`;
    },
    async close() {
      upstream.destroy();
      await vite?.close();
    },
  };
}

async function main() {
  const [directory, api, selection] = process.argv.slice(2);
  const symbols = JSON.parse(selection);
  const url = new URL(api);
  assert(url.protocol === "http:" && url.hostname === "127.0.0.1" && url.origin === api && url.port,
    "Dashboard evidence requires the isolated loopback API");
  const observations = join(directory, "observations.jsonl");
  writeFileSync(observations, "", { flag: "wx" });
  const record = (kind, details = {}) => {
    appendFileSync(observations, JSON.stringify({ kind, at: new Date().toISOString(), ...details }) + "\n");
  };
  const abort = new AbortController();
  process.once("disconnect", () => abort.abort());
  const reply = (message) => { if (process.connected) process.send(message, () => {}); };
  const workspace = mkdtempSync(join(directory, "observer-"));
  let evidenceProxy;
  let browser;
  let cdp;
  let browserFailed;
  let browserExit;
  let working = Promise.resolve();
  let closing = false;
  try {
    process.env.ARBIX_SOAK_API_PORT = url.port;
    process.env.VITE_API_BASE_URL = "/api";
  process.env.VITE_LIGHTWEIGHT_POLLING = "0";
    evidenceProxy = createEvidenceProxy(api, join(workspace, "vite-cache"));
    const proxy = await evidenceProxy.listen();
    const profile = join(workspace, "browser");
    browser = spawn(browserExecutable(), [
      "--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
      `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
      "--disable-component-update", "--disable-default-apps", "--disable-sync", "--no-proxy-server",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", "--window-size=1440,1100",
      "about:blank",
    ], { windowsHide: true, stdio: "ignore" });
    browserExit = new Promise(done => {
      browser.once("exit", (code) => {
        if (!closing) {
          browserFailed = true;
          record("browser-error", { error: `Browser exited with code ${code}` });
        }
        done();
      });
      browser.once("error", (error) => {
        browserFailed = true;
        record("browser-error", { error: error.message });
        abort.abort(error);
        done();
      });
    });
    const setupSignal = AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]);
    cdp = await connectBrowser(profile, setupSignal, (kind, detail) => {
      browserFailed = true;
      record(kind, detail);
    });
    await cdp.navigate(`${proxy}/order-books`);
    while (!await cdp.evaluate(`Boolean(document.querySelector(${JSON.stringify(refreshButton)}))`)) {
      await sleep(100, undefined, { signal: setupSignal });
    }
    record("observer-ready", { api, proxy, observerPid: process.pid, browserPid: browser.pid, observerMemory: process.memoryUsage() });
    reply({ id: "ready" });

    async function capture({ id, requestedAt }) {
      const remaining = Math.max(0, 11_000 - (Date.now() - Date.parse(requestedAt)));
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(remaining)]);
      let latest = {};
      let reason = "Dashboard did not show the checkpoint state";
      try {
        assert(/^[a-z-]+$/.test(id), "Invalid evidence checkpoint");
        assert(remaining > 0, "Dashboard checkpoint expired before capture");
        let before;
        while (!signal.aborted) {
          assert(!browserFailed, "The dashboard browser reported an error");
          try {
            const [direct, proxied] = await Promise.all([readApi(api, signal), readApi(`${proxy}/api`, signal)]);
            latest = { direct, proxy: proxied };
            validateCapture(id, symbols, direct, proxied);
            if (!before) {
              before = await cdp.evaluate(readView);
              await cdp.evaluate(`document.querySelector(${JSON.stringify(refreshButton)}).click()`);
            }
            const view = await cdp.evaluate(readView);
            latest.rendered = view;
            assert(view.refreshAt !== before.refreshAt, "Waiting for a new dashboard refresh");
            validateCapture(id, symbols, direct, proxied, view);
            const image = await cdp.screenshot();
            const screenshotAt = new Date().toISOString();
            signal.throwIfAborted();
            validateCapture(id, symbols, direct, proxied, await cdp.evaluate(readView));
            const screenshot = `${id}.png`;
            writeFileSync(join(directory, screenshot), image, { flag: "wx" });
            record("capture", {
              checkpoint: id, requestedAt, passed: true, screenshotAt, screenshot, observerMemory: process.memoryUsage(), ...latest,
            });
            reply({ id, screenshot, observation: "observations.jsonl" });
            return;
          } catch (error) {
            reason = error.message;
            if (latest.rendered?.refreshAt && latest.rendered.refreshAt !== before?.refreshAt) before = undefined;
          }
          await sleep(200, undefined, { signal }).catch(() => {});
        }
      } catch (error) {
        reason = error.message;
      }
      if (!abort.signal.aborted && /^[a-z-]+$/.test(id)) {
        const image = await cdp.screenshot().catch(() => null);
        if (image) {
          latest.screenshot = `${id}-failed.png`;
          writeFileSync(join(directory, latest.screenshot), image, { flag: "wx" });
        }
      }
      record("capture", { checkpoint: id, requestedAt, passed: false, error: reason, observerMemory: process.memoryUsage(), ...latest });
      reply({ id, error: reason });
    }
    await new Promise(done => {
      process.on("message", (message) => { working = working.then(() => capture(message)); });
      if (abort.signal.aborted) done();
      else abort.signal.addEventListener("abort", done, { once: true });
    });
    await working;
    if (browserFailed) process.exitCode = 1;
  } catch (error) {
    record("observer-error", { error: error.message });
    reply({ id: "ready", error: error.message });
    process.exitCode = 1;
    if (process.connected) process.disconnect();
  } finally {
    closing = true;
    let browserClosed = !browser?.pid;
    let forcedBrowser = false;
    if (browserExit) {
      // Browser.close can close the CDP connection before sending its reply.
      await cdp?.close().catch(() => {});
      const deadline = AbortSignal.timeout(3_000);
      browserClosed = await Promise.race([browserExit.then(() => true), sleep(10_000, false, { signal: deadline }).catch(() => false)]);
      if (!browserClosed) {
        forcedBrowser = true;
        if (process.platform === "win32" && browser.pid && browser.exitCode === null && browser.signalCode === null) {
          spawnSync("taskkill.exe", ["/PID", String(browser.pid), "/T", "/F"], { windowsHide: true, timeout: 3_000 });
        }
        browser.kill("SIGKILL");
        browserClosed = await Promise.race([browserExit.then(() => true), sleep(1_000, false)]);
        process.exitCode = 1;
      }
    }
    let proxyClosed = false;
    try {
      await evidenceProxy?.close();
      proxyClosed = true;
      if (browserClosed) {
        assert.equal(dirname(workspace), resolve(directory), "Observer scratch must stay within the evidence directory");
        rmSync(workspace, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      }
    } catch (error) {
      record("observer-error", { error: error.message });
      process.exitCode = 1;
    }
    const teardown = { browserClosed, forcedBrowser, proxyClosed, scratchRemoved: !existsSync(workspace) };
    record("observer-teardown", teardown);
    writeFileSync(join(directory, "teardown.json"), JSON.stringify(teardown, null, 2) + "\n", { flag: "wx" });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
