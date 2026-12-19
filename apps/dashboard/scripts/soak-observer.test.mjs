import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { createEvidenceProxy, validateCapture } from "./soak-observer.mjs";

it("reuses upstream sockets without skipping requests and destroys them at observer close", async () => {
  const cache = mkdtempSync(join(tmpdir(), "arbix-proxy-pool-"));
  const requests = [];
  const sockets = new Set();
  const backend = createServer({ keepAliveTimeout: 60_000 }, (request, response) => {
    requests.push(request.url);
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ path: request.url, executionReady: false }));
  });
  let connections = 0;
  backend.on("connection", (socket) => {
    connections++;
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  backend.listen(0, "127.0.0.1");
  await once(backend, "listening");
  const proxy = createEvidenceProxy(`http://127.0.0.1:${backend.address().port}`, cache);
  try {
    try {
      const origin = await proxy.listen();
      const paths = Array.from({ length: 12 }, (_, index) => `/status?fixture=${index}`);
      for (const path of paths) {
        const response = await fetch(`${origin}/api${path}`);
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual({ path, executionReady: false });
      }
      const denied = await fetch(`${origin}/api/control/start`, { method: "POST" });
      expect(denied.status).toBe(405);
      await denied.text();
      expect(requests).toEqual(paths);
      // A socket becoming free can overlap the arrival of the following request.
      expect(connections).toBeLessThanOrEqual(2);
      expect(sockets.size).toBeGreaterThan(0);
    } finally {
      await proxy.close();
    }
    await vi.waitFor(() => expect(sockets.size).toBe(0));
  } finally {
    const closing = once(backend, "close");
    backend.close();
    backend.closeAllConnections();
    await closing;
    expect(dirname(resolve(cache))).toBe(resolve(tmpdir()));
    rmSync(cache, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}, 10_000);

function fixture(checkpoint) {
  const latched = checkpoint === "emergency-latched";
  const stopped = latched || ["graceful-stopped", "emergency-reset", "stopped"].includes(checkpoint);
  const state = latched ? "ERROR" : stopped ? "STOPPED" : "RUNNING";
  const ageMs = checkpoint === "stale" ? 3100 : 10;
  const venues = ["binance", "bybit", "okx"];
  const orderBooks = stopped ? [] : venues.map(exchange => ({ symbol: "BTC/USDT", exchange, valid: true, ageMs }));
  const api = {
    status: { http: 200, body: {
      masterState: state, mode: "paper-only", executionReady: false, canStart: stopped && !latched,
      canResetEmergencyStop: latched, startedAt: state === "RUNNING" ? "2026-12-19T00:00:00.000Z" : null,
      emergencyStop: latched ? { trigger: "operator", persisted: true, activatedAt: 100 } : null,
      orderBooks: { registered: orderBooks.length, status: orderBooks },
    } },
    orderbooks: { http: 200, body: { orderBooks } },
    arbitrage: { http: 200, body: { opportunities: [], diagnostics: { staleOrderBook: checkpoint === "stale" ? 6 : 0 } } },
  };
  const view = {
    state, refreshAt: "2026-12-19T00:00:01.000Z", engine: `executionReady: false${latched ? "\nEmergency stop active" : ""}`,
    buttons: { Start: stopped && !latched, Stop: !stopped, "Reset emergency stop": latched ? true : undefined },
    books: ["Binance", "Bybit", "OKX"].map(venue =>
      ["BTC/USDT", venue, stopped ? "Unavailable" : checkpoint === "stale" ? "Stale" : "Valid"]),
  };
  return { api, view };
}

it.each(["running", "stale", "stale-recovered", "socket-drop-recovered", "graceful-stopped", "graceful-recovered",
  "emergency-latched", "emergency-reset", "emergency-recovered", "stopped"])("validates the %s checkpoint", (checkpoint) => {
  const { api, view } = fixture(checkpoint);
  expect(() => validateCapture(checkpoint, ["BTC"], api, structuredClone(api), view)).not.toThrow();
});

it("rejects the wrong proxy engine and an unavailable browser view", () => {
  const { api, view } = fixture("running");
  const other = structuredClone(api);
  other.status.body.startedAt = "2026-12-19T00:00:05.000Z";
  expect(() => validateCapture("running", ["BTC"], api, other, view)).toThrow("Engine start identity");
  expect(() => validateCapture("running", ["BTC"], api, api, { ...view, books: [] })).toThrow("Rendered venue books");
});

it.each([["BTC", "ETH"], ["BTC", "ETH", "SOL"]].map(symbols => [symbols]))(
  "requires all three venues for every requested symbol in %j", (symbols) => {
    const { api, view } = fixture("running");
    const books = symbols.flatMap(symbol => api.orderbooks.body.orderBooks.map(book => ({ ...book, symbol: `${symbol}/USDT` })));
    api.orderbooks.body.orderBooks = books;
    api.status.body.orderBooks = { registered: books.length, status: books };
    view.books = symbols.flatMap(symbol => view.books.map(([, venue, health]) => [`${symbol}/USDT`, venue, health]));
    expect(() => validateCapture("running", symbols, api, structuredClone(api), view)).not.toThrow();
    view.books.pop();
    expect(() => validateCapture("running", symbols, api, api, view)).toThrow("Rendered venue books");
  },
);

it("requires a persistent emergency latch and the dashboard staleness limit", () => {
  const { api, view } = fixture("emergency-latched");
  const failed = structuredClone(api);
  failed.status.body.emergencyStop.persisted = false;
  expect(() => validateCapture("emergency-latched", ["BTC"], api, failed, view)).toThrow("durable latch");
  const stale = fixture("stale");
  stale.api.orderbooks.body.orderBooks[0].ageMs = 2_999;
  expect(() => validateCapture("stale", ["BTC"], stale.api, stale.api, stale.view)).toThrow("expected stale book");
});
