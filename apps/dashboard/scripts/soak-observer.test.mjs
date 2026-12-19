import { expect, it } from "vitest";
import { validateCapture } from "./soak-observer.mjs";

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
