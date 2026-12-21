import { afterEach, describe, expect, it, vi } from "vitest";
import { BinanceOrderBookClient } from "./binance/binance-orderbook-client.js";
import { BybitOrderBookClient } from "./bybit/bybit-orderbook-client.js";
import { OkxOrderBookClient } from "./okx/okx-orderbook-client.js";
import { orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";
import { fetchSpotFixture } from "../ops/spot-rest-fixture.js";
import { createPaper03Profile } from "../ops/paper03-profile.js";
import { buildApiApp } from "../api/app.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";

const { FakeWebSocket } = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void;

  class FakeWebSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    static readonly instances: FakeWebSocket[] = [];

    readyState = FakeWebSocket.CONNECTING;
    closeCalls = 0;
    terminateCalls = 0;
    private readonly handlers = new Map<string, Set<Handler>>();

    constructor(readonly url: string) {
      FakeWebSocket.instances.push(this);
    }

    get listenerCount(): number {
      return [...this.handlers.values()].reduce((total, handlers) => total + handlers.size, 0);
    }

    on(event: string, handler: Handler): this {
      const handlers = this.handlers.get(event) ?? new Set<Handler>();
      handlers.add(handler);
      this.handlers.set(event, handlers);
      return this;
    }

    once(event: string, handler: Handler): this {
      const onceHandler: Handler = (...args) => {
        this.off(event, onceHandler);
        handler(...args);
      };
      return this.on(event, onceHandler);
    }

    off(event: string, handler: Handler): this {
      this.handlers.get(event)?.delete(handler);
      return this;
    }

    emit(event: string, ...args: unknown[]): boolean {
      if (event === "close") this.readyState = FakeWebSocket.CLOSED;
      const handlers = [...(this.handlers.get(event) ?? [])];
      for (const handler of handlers) handler(...args);
      return handlers.length > 0;
    }

    close(): void {
      this.closeCalls++;
      this.readyState = FakeWebSocket.CLOSING;
    }

    terminate(): void {
      this.terminateCalls++;
      this.emit("close", 1006, Buffer.from("terminated"));
    }

    send(_data: string): void {}
  }

  return { FakeWebSocket };
});

vi.mock("ws", () => ({ default: FakeWebSocket }));

const clients: Array<{ stop(): Promise<void> }> = [];

function openSocket(socket: InstanceType<typeof FakeWebSocket>): void {
  socket.readyState = FakeWebSocket.OPEN;
  socket.emit("open");
}

function sendMessage(socket: InstanceType<typeof FakeWebSocket>, message: unknown): void {
  socket.emit("message", { toString: () => JSON.stringify(message) });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

afterEach(async () => {
  for (const socket of FakeWebSocket.instances) {
    if (socket.readyState !== FakeWebSocket.CLOSED) socket.emit("close");
  }
  await Promise.allSettled(clients.splice(0).map((client) => client.stop()));
  FakeWebSocket.instances.splice(0);
  orderBookManager.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("order book adapter asynchronous shutdown", () => {
  it("PAPER-03 Phase 2 opens and closes exactly two fixture sockets for the selected pair", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "log").mockImplementation(() => {});
    const fetcher = vi.fn(fetchSpotFixture);
    vi.stubGlobal("fetch", fetcher);
    const paper03 = createPaper03Profile("100");
    const runtime = new MarketEngineRuntime({ paper03, capital: paper03.capital, initialBalances: paper03.initialBalances,
      enableGatePublicSpot: true });
    try {
      await runtime.start();
      expect(fetcher.mock.calls.map(([url]) => new URL(String(url)).hostname)).toEqual(["api.binance.com", "api.bybit.com"]);
      expect(FakeWebSocket.instances.map(({ url }) => url)).toEqual([
        expect.stringContaining("btcusdt@depth"), expect.stringContaining("stream.bybit.com"),
      ]);
      expect(runtime.getOrderBooks().map(({ exchange, symbol }) => [exchange, symbol])).toEqual([
        ["binance", "BTC/USDT"], ["bybit", "BTC/USDT"],
      ]);
    } finally {
      const stopped = runtime.stopForProcessExit();
      await vi.advanceTimersByTimeAsync(0);
      for (const socket of FakeWebSocket.instances) socket.emit("close", 1000, Buffer.from("fixture closed"));
      expect((await stopped).state).toBe("STOPPED");
    }
    expect(FakeWebSocket.instances.every(({ readyState, closeCalls }) => readyState === FakeWebSocket.CLOSED && closeCalls === 1)).toBe(true);
    expect(runtime.getOrderBooks()).toEqual([]);
  });

  it("shares one pending shutdown operation per adapter", async () => {
    const binance = new BinanceOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
    ]);
    const bybit = new BybitOrderBookClient([
      { symbol: "ETH/USDT", exchangeSymbol: "ETHUSDT" },
    ]);
    const okx = new OkxOrderBookClient([
      { symbol: "SOL/USDT", exchangeSymbol: "SOL-USDT" },
    ]);
    clients.push(binance, bybit, okx);
    binance.start();
    bybit.start();
    okx.start();

    expect(FakeWebSocket.instances).toHaveLength(3);
    const stops = [binance.stop(), bybit.stop(), okx.stop()];
    expect(binance.stop()).toBe(stops[0]);
    expect(bybit.stop()).toBe(stops[1]);
    expect(okx.stop()).toBe(stops[2]);
    expect(FakeWebSocket.instances.map((socket) => socket.closeCalls)).toEqual([
      1, 1, 1,
    ]);

    for (const socket of FakeWebSocket.instances) socket.emit("close");
    await Promise.all(stops);
  });

  it("waits for all OKX sockets before resolving stop", async () => {
    const client = new OkxOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTC-USDT" },
      { symbol: "ETH/USDT", exchangeSymbol: "ETH-USDT" },
    ]);
    clients.push(client);
    client.start();

    const sockets = [...FakeWebSocket.instances];
    const stop = client.stop();
    let finished = false;
    void stop.then(() => { finished = true; });
    expect(sockets).toHaveLength(2);
    expect(sockets.map((socket) => socket.closeCalls)).toEqual([1, 1]);

    sockets[0]?.emit("close");
    await Promise.resolve();
    expect(finished).toBe(false);
    sockets[1]?.emit("close");
    await stop;
    expect(finished).toBe(true);
  });

  it("cancels delayed Binance connections before creating another socket", async () => {
    vi.useFakeTimers();
    const client = new BinanceOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
      { symbol: "ETH/USDT", exchangeSymbol: "ETHUSDT" },
    ]);
    clients.push(client);
    client.start();
    expect(FakeWebSocket.instances).toHaveLength(1);

    const stop = client.stop();
    FakeWebSocket.instances[0]?.emit("close");
    await stop;
    await vi.advanceTimersByTimeAsync(2_000);

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds a stalled Binance handshake and reconnects with backoff", async () => {
    vi.useFakeTimers();
    const fetchSnapshot = vi.fn().mockResolvedValue(Response.json({
      lastUpdateId: 100,
      bids: [["100", "1"]],
      asks: [["101", "1"]],
    }));
    vi.stubGlobal("fetch", fetchSnapshot);
    const client = new BinanceOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
    ]);
    clients.push(client);
    client.start();
    const firstSocket = FakeWebSocket.instances[0]!;

    await vi.advanceTimersByTimeAsync(19_999);
    expect(firstSocket.terminateCalls).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(firstSocket.terminateCalls).toBe(1);
    expect(orderBookManager.getConnectionState("binance", "BTC/USDT")).toBe("disconnected");
    expect(client.getBook("BTC/USDT")).toBeNull();
    expect(fetchSnapshot).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
    const secondSocket = FakeWebSocket.instances[1]!;
    openSocket(secondSocket);
    await vi.advanceTimersByTimeAsync(20_000);

    expect(secondSocket.terminateCalls).toBe(0);
    expect(fetchSnapshot).toHaveBeenCalledOnce();
    expect(client.getBook("BTC/USDT")?.updateId).toBe(100);
    expect(orderBookManager.getConnectionState("binance", "BTC/USDT")).toBe("connected");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts Binance snapshot fetch and waits for cancellation cleanup during stop", async () => {
    vi.useFakeTimers();
    const pending = deferred<Response>();
    const fetchSnapshot = vi.fn<typeof fetch>().mockReturnValue(pending.promise);
    vi.stubGlobal("fetch", fetchSnapshot);
    const errors = vi.spyOn(console, "error");
    const client = new BinanceOrderBookClient([{ symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" }]);
    clients.push(client);
    client.start();
    const socket = FakeWebSocket.instances[0]!;
    openSocket(socket);

    const signal = fetchSnapshot.mock.calls[0]?.[1]?.signal;
    const stop = client.stop();
    let finished = false;
    void stop.then(() => { finished = true; });
    socket.emit("close");

    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(signal?.aborted).toBe(true);
      expect(finished).toBe(false);
      expect(() => client.start()).toThrow("shutdown is pending");
    } finally {
      pending.reject(signal?.reason ?? new Error("Fixture released"));
      await stop;
    }

    expect(finished).toBe(true);
    expect(errors).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(client.getBook("BTC/USDT")).toBeNull();
  });

  it("discards Binance snapshot bodies that finish after stop and allows a fresh restart", async () => {
    vi.useFakeTimers();
    const snapshot = { lastUpdateId: 100, bids: [["100", "1"]], asks: [["101", "1"]] };
    const body = deferred<typeof snapshot>();
    const response = Response.json(snapshot);
    const readBody = vi.spyOn(response, "json").mockReturnValue(body.promise);
    const fetchSnapshot = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(Response.json({ ...snapshot, lastUpdateId: 200 }));
    vi.stubGlobal("fetch", fetchSnapshot);
    const client = new BinanceOrderBookClient([{ symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" }]);
    clients.push(client);
    const book = orderBookManager.get("binance", "BTC/USDT")!;
    const load = vi.spyOn(book, "loadSnapshot");
    client.start();
    const socket = FakeWebSocket.instances[0]!;
    openSocket(socket);
    await Promise.resolve();

    const stop = client.stop();
    let finished = false;
    void stop.then(() => { finished = true; });
    socket.emit("close");

    try {
      expect(readBody).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(0);
      expect(finished).toBe(false);
    } finally {
      body.resolve(snapshot);
      await stop;
    }

    expect(load).not.toHaveBeenCalled();
    expect(book.isValid()).toBe(false);
    expect(orderBookManager.get("binance", "BTC/USDT")).toBeUndefined();

    client.start();
    openSocket(FakeWebSocket.instances[1]!);
    await vi.advanceTimersByTimeAsync(0);
    expect(client.getBook("BTC/USDT")?.updateId).toBe(200);
    expect(load).toHaveBeenCalledOnce();
  });

  it("ignores late Bybit events after stop and restart", async () => {
    const client = new BybitOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
    ]);
    clients.push(client);
    client.start();
    const oldSocket = FakeWebSocket.instances[0];
    if (!oldSocket) throw new Error("Expected Bybit socket.");

    const stop = client.stop();
    oldSocket.emit("close");
    await stop;
    client.start();

    oldSocket.emit("message", {
      toString: () => JSON.stringify({
        topic: "orderbook.50.BTCUSDT",
        type: "snapshot",
        data: { s: "BTCUSDT", b: [["100", "1"]], a: [["101", "1"]], u: 1, seq: 1, ts: 1 },
      }),
    });

    expect(client.getBook("BTC/USDT")).toBeNull();
  });

  it("invalidates Bybit books on reset and stale snapshots before reconnecting", async () => {
    vi.useFakeTimers();
    const client = new BybitOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
    ]);
    clients.push(client);
    client.start();
    const firstSocket = FakeWebSocket.instances[0];
    if (!firstSocket) throw new Error("Expected Bybit socket.");
    openSocket(firstSocket);
    const topic = "orderbook.50.BTCUSDT";
    sendMessage(firstSocket, {
      topic,
      type: "snapshot",
      data: { s: "BTCUSDT", b: [["100", "1"]], a: [["101", "1"]], u: 10, seq: 100, ts: 1 },
    });
    expect(client.getBook("BTC/USDT")).not.toBeNull();

    sendMessage(firstSocket, {
      topic,
      type: "delta",
      data: { s: "BTCUSDT", b: [["100", "2"]], a: [], u: 1, seq: 101, ts: 2 },
    });
    expect(client.getBook("BTC/USDT")).toBeNull();
    firstSocket.emit("close");
    await vi.advanceTimersByTimeAsync(2_000);

    const secondSocket = FakeWebSocket.instances[1];
    if (!secondSocket) throw new Error("Expected Bybit reconnect.");
    openSocket(secondSocket);
    sendMessage(secondSocket, {
      topic,
      type: "delta",
      data: { s: "BTCUSDT", b: [["100", "3"]], a: [], u: 11, seq: 102, ts: 4 },
    });
    expect(client.getBook("BTC/USDT")).toBeNull();
    sendMessage(secondSocket, {
      topic,
      type: "snapshot",
      data: { s: "BTCUSDT", b: [["110", "1"]], a: [["111", "1"]], u: 12, seq: 103, ts: 5 },
    });
    expect(client.getBook("BTC/USDT")?.bids[0]?.price).toBe("110");
    sendMessage(firstSocket, {
      topic,
      type: "snapshot",
      data: { s: "BTCUSDT", b: [["200", "1"]], a: [["201", "1"]], u: 20, seq: 200, ts: 3 },
    });
    expect(client.getBook("BTC/USDT")?.bids[0]?.price).toBe("110");
  });

  it("invalidates OKX books on sequence gaps and stale snapshots", () => {
    const client = new OkxOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTC-USDT" },
    ]);
    clients.push(client);
    client.start();
    const socket = FakeWebSocket.instances[0];
    if (!socket) throw new Error("Expected OKX socket.");
    openSocket(socket);
    sendMessage(socket, {
      action: "snapshot",
      arg: { instId: "BTC-USDT" },
      data: [{ bids: [["100", "1"]], asks: [["101", "1"]], seqId: 10, prevSeqId: -1, ts: "1" }],
    });
    expect(client.getBook("BTC/USDT")).not.toBeNull();

    sendMessage(socket, {
      action: "snapshot",
      arg: { instId: "BTC-USDT" },
      data: [{ bids: [["90", "1"]], asks: [["91", "1"]], seqId: 9, prevSeqId: -1, ts: "2" }],
    });
    expect(client.getBook("BTC/USDT")).toBeNull();
    expect(socket.closeCalls).toBe(1);
  });

  it("invalidates Bybit books when an order-book level is malformed", () => {
    const client = new BybitOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
    ]);
    clients.push(client);
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    client.start();
    const socket = FakeWebSocket.instances[0];
    if (!socket) throw new Error("Expected Bybit socket.");
    openSocket(socket);
    sendMessage(socket, {
      topic: "orderbook.50.BTCUSDT",
      type: "snapshot",
      data: { s: "BTCUSDT", b: [["100", "1"]], a: [["101", "1"]], u: 10, seq: 100, ts: 1 },
    });
    expect(client.getBook("BTC/USDT")).not.toBeNull();

    sendMessage(socket, {
      topic: "orderbook.50.BTCUSDT",
      type: "delta",
      data: { s: "BTCUSDT", b: [["100"]], a: [], u: 11, seq: 101, ts: 2 },
    });

    expect(client.getBook("BTC/USDT")).toBeNull();
    expect(orderBookManager.getConnectionState("bybit", "BTC/USDT")).toBe("synchronizing");
    expect(socket.closeCalls).toBe(1);
    expect(diagnostic).toHaveBeenCalled();
  });

  it("ignores delayed Binance snapshot headers after stop begins", async () => {
    let resolveSnapshot!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => {
      resolveSnapshot = resolve;
    })));
    const client = new BinanceOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
    ]);
    clients.push(client);
    client.start();
    const socket = FakeWebSocket.instances[0];
    if (!socket) throw new Error("Expected Binance socket.");
    openSocket(socket);
    await Promise.resolve();

    const stop = client.stop();
    socket.emit("close");
    const response = Response.json({
      lastUpdateId: 10,
      bids: [["100", "1"]],
      asks: [["101", "1"]],
    });
    const readBody = vi.spyOn(response, "json");
    resolveSnapshot(response);
    await stop;

    expect(readBody).not.toHaveBeenCalled();
    expect(client.getBook("BTC/USDT")).toBeNull();
  });

  it("cleans heartbeat timers across repeated Bybit start and stop", async () => {
    vi.useFakeTimers();
    const client = new BybitOrderBookClient([
      { symbol: "BTC/USDT", exchangeSymbol: "BTCUSDT" },
    ]);
    clients.push(client);

    for (let iteration = 0; iteration < 2; iteration++) {
      client.start();
      const socket = FakeWebSocket.instances[iteration];
      if (!socket) throw new Error("Expected Bybit socket.");
      openSocket(socket);
      expect(vi.getTimerCount()).toBe(1);
      const stop = client.stop();
      socket.emit("close");
      await stop;
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it("keeps API diagnostics and resources consistent across repeated feed interruptions", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-01-15T12:00:00Z"));
    vi.stubGlobal("fetch", fetchSpotFixture);
    const runtime = new MarketEngineRuntime({ symbols: ["BTC"], quantities: { "BTC/USDT": "0.1" } });
    const app = buildApiApp(runtime);
    const socket = (venue: string) => [...FakeWebSocket.instances].reverse().find(({ url }) => url.includes(venue))!;
    const bybitSnapshot = (ws: InstanceType<typeof FakeWebSocket>) => sendMessage(ws, {
      topic: "orderbook.50.BTCUSDT", type: "snapshot",
      data: { s: "BTCUSDT", b: [["102", "2"]], a: [["103", "2"]], u: 10, seq: 100, ts: 1 },
    });
    const okxMessage = (action: string, seqId: number, prevSeqId: number, bid: string) => sendMessage(socket("okx"), {
      action, arg: { instId: "BTC-USDT" },
      data: [{ bids: [[bid, "2"]], asks: [["101", "2"]], seqId, prevSeqId, ts: "1" }],
    });
    const scan = async () => (await app.inject("/arbitrage")).json() as ReturnType<MarketEngineRuntime["scan"]>;
    const books = async () => (await app.inject("/orderbooks")).json().orderBooks as ReturnType<MarketEngineRuntime["getOrderBooks"]>;
    const stop = async (action: "stop" | "emergency-stop") => {
      const stopped = app.inject({ method: "POST", url: `/control/${action}` });
      await vi.advanceTimersByTimeAsync(0);
      for (const ws of FakeWebSocket.instances) {
        if (ws.readyState !== FakeWebSocket.CLOSED) ws.emit("close");
      }
      expect((await stopped).statusCode).toBe(200);
    };
    const runningTimers: number[] = [];
    const runningListeners: number[] = [];
    try {
      for (let iteration = 0; iteration < 4; iteration++) {
        expect((await app.inject({ method: "POST", url: "/control/start" })).statusCode).toBe(200);
        expect(FakeWebSocket.instances).toHaveLength(3);
        for (const ws of FakeWebSocket.instances) openSocket(ws);
        bybitSnapshot(socket("bybit"));
        okxMessage("snapshot", 10, -1, "100");
        await vi.advanceTimersByTimeAsync(0);
        expect((await books()).every(({ valid }) => valid)).toBe(true);
        expect((await scan()).opportunities).toEqual(expect.arrayContaining([
          expect.objectContaining({ buyExchange: "binance", sellExchange: "bybit", executionReady: false }),
        ]));

        await vi.advanceTimersByTimeAsync(2_001);
        expect((await scan()).opportunities).toHaveLength(0);
        expect((await scan()).diagnostics.staleOrderBook).toBeGreaterThan(0);
        expect((await books()).every(({ ageMs }) => ageMs === 2_001)).toBe(true);

        okxMessage("update", 3, 10, "99.5");
        okxMessage("update", 5, 3, "99.75");
        expect(orderBookManager.get("okx", "BTC/USDT")?.getUpdateId()).toBe(5);
        okxMessage("update", 8, 7, "100");
        expect((await books()).find(({ exchange }) => exchange === "okx")?.valid).toBe(false);
        socket("okx").emit("close");
        const oldBybit = socket("bybit");
        oldBybit.emit("close");
        expect((await books()).find(({ exchange }) => exchange === "bybit")?.valid).toBe(false);
        expect((await app.inject("/status")).json()).toMatchObject({ masterState: "RUNNING", executionReady: false });
        await vi.advanceTimersByTimeAsync(2_000);
        expect(FakeWebSocket.instances).toHaveLength(5);
        openSocket(socket("bybit"));
        openSocket(socket("okx"));
        bybitSnapshot(oldBybit);
        expect((await books()).find(({ exchange }) => exchange === "bybit")?.valid).toBe(false);
        bybitSnapshot(socket("bybit"));
        okxMessage("snapshot", 9, -1, "100");
        expect((await books()).every(({ valid }) => valid)).toBe(true);
        runningTimers.push(vi.getTimerCount());
        runningListeners.push(FakeWebSocket.instances
          .filter(({ readyState }) => readyState === FakeWebSocket.OPEN)
          .reduce((total, ws) => total + ws.listenerCount, 0));

        await stop(iteration % 2 ? "emergency-stop" : "stop");
        expect(await books()).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
        expect(FakeWebSocket.instances.every(({ readyState }) => readyState === FakeWebSocket.CLOSED)).toBe(true);
        if (iteration % 2) {
          const reset = await app.inject({ method: "POST", url: "/control/reset-emergency-stop" });
          expect(reset.json()).toMatchObject({ masterState: "STOPPED", emergencyStop: null, canStart: true });
        }
        expect(runtime.getTrades()).toEqual([]);
        FakeWebSocket.instances.splice(0);
      }
      // The running runtime owns one metadata refresh timer alongside the existing feed timers.
      expect(runningTimers).toEqual([3, 3, 3, 3]);
      expect(new Set(runningListeners).size).toBe(1);
      console.info(JSON.stringify({ suite: "ops-02-feeds", runs: 4, staleAfterMs: 2_001,
        simulatedMs: 16_004, runningTimers, runningListeners, teardownTimers: 0 }));
    } finally {
      await stop("stop").catch(() => undefined);
      await app.close();
    }
  }, 15_000);
});
