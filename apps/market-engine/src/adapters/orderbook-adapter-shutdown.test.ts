import { afterEach, describe, expect, it, vi } from "vitest";
import { BinanceOrderBookClient } from "./binance/binance-orderbook-client.js";
import { orderBookManager } from "../orderbook/multi-coin-orderbook-manager.js";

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
    vi.spyOn(Math, "random").mockReturnValue(0.5);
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

    expect(client.retryStatus("BTC/USDT")).toEqual({ retries: 1, nextRetryAt: Date.now() + 1_500 });
    await vi.advanceTimersByTimeAsync(1_499);
    expect(FakeWebSocket.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
    const secondSocket = FakeWebSocket.instances[1]!;
    openSocket(secondSocket);
    await vi.advanceTimersByTimeAsync(20_000);

    expect(secondSocket.terminateCalls).toBe(0);
    expect(fetchSnapshot).toHaveBeenCalledOnce();
    expect(client.getBook("BTC/USDT")?.updateId).toBe(100);
    expect(orderBookManager.getConnectionState("binance", "BTC/USDT")).toBe("synchronizing");
    sendMessage(secondSocket, { e: "depthUpdate", s: "BTCUSDT", U: 100, u: 101, b: [], a: [] });
    expect(orderBookManager.getConnectionState("binance", "BTC/USDT")).toBe("connected");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps retrying Binance close events with bounded jitter and resets after a sequence bridge", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ lastUpdateId: 100, bids: [["100", "1"]], asks: [["101", "1"]] })));
    const symbol = "BTC/USDT";
    const client = new BinanceOrderBookClient([{ symbol, exchangeSymbol: "BTCUSDT" }]);
    clients.push(client);
    client.start();
    const delays = [1_500, 3_000, 6_000, 12_000, 22_500, 22_500, 22_500];
    for (const [index, delay] of delays.entries()) {
      FakeWebSocket.instances.at(-1)!.emit("close", 1006);
      expect(client.retryStatus(symbol)).toEqual({ retries: index + 1, nextRetryAt: Date.now() + delay });
      await vi.advanceTimersByTimeAsync(delay);
    }
    const socket = FakeWebSocket.instances.at(-1)!;
    openSocket(socket);
    await vi.advanceTimersByTimeAsync(0);
    expect(client.retryStatus(symbol).retries).toBe(delays.length);
    sendMessage(socket, { e: "depthUpdate", s: "BTCUSDT", U: 101, u: 101, b: [], a: [] });
    expect(client.retryStatus(symbol)).toEqual({ retries: 0, nextRetryAt: null });
  });

  it("uses small standalone protection depth without registering it as synchronized WebSocket data", async () => {
    vi.useFakeTimers();
    const request = vi.fn(async () => Response.json({ lastUpdateId: 100, bids: [["100", "1"]], asks: [["101", "1"]] }));
    vi.stubGlobal("fetch", request);
    const symbol = "BTC/USDT";
    const client = new BinanceOrderBookClient([{ symbol, exchangeSymbol: "BTCUSDT" }]);
    clients.push(client);
    client.start();
    const snapshot = await client.protectionDepth(symbol, new AbortController().signal);
    expect(snapshot).toMatchObject({ updateId: 100, observedAt: Date.now(), bids: [{ price: "100", quantity: "1" }] });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("symbol=BTCUSDT&limit=20"), expect.any(Object));
    expect(client.getBook(symbol)).toBeNull();
    expect(orderBookManager.getConnectionState("binance", symbol)).toBe("connecting");
  });

  it("forces one stale Binance socket reconnect, requires a bridge, and diagnoses a sequence gap", async () => {
    vi.useFakeTimers();
    const snapshot = vi.fn(() => Promise.resolve(Response.json({ lastUpdateId: 100, bids: [["100", "1"]], asks: [["101", "1"]] })));
    vi.stubGlobal("fetch", snapshot);
    const symbol = "ETH/USDT";
    const client = new BinanceOrderBookClient([{ symbol, exchangeSymbol: "ETHUSDT" }]);
    clients.push(client);
    client.start();
    const silent = FakeWebSocket.instances[0]!;
    openSocket(silent);
    await vi.advanceTimersByTimeAsync(0);
    expect(orderBookManager.getConnectionState("binance", symbol)).toBe("synchronizing");
    expect(client.reconnectStale(symbol)).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(client.reconnectStale(symbol)).toBe(true);
    expect(client.reconnectStale(symbol)).toBe(false);
    expect(client.getBook(symbol)).toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    const replacement = FakeWebSocket.instances[1]!;
    openSocket(replacement);
    await vi.advanceTimersByTimeAsync(0);
    const update = (first: number, last: number) => ({ e: "depthUpdate", s: "ETHUSDT", U: first, u: last, b: [], a: [] });
    sendMessage(silent, update(101, 101));
    sendMessage(replacement, update(100, 100));
    expect(orderBookManager.getConnectionState("binance", symbol)).toBe("synchronizing");
    sendMessage(replacement, update(100, 101));
    expect(orderBookManager.getConnectionState("binance", symbol)).toBe("connected");
    sendMessage(replacement, update(103, 103));
    expect(orderBookManager.getConnectionState("binance", symbol)).toBe("synchronizing");
    expect(client.diagnostic(symbol)).toMatch(/expected 102, received 103/);
  });

  it("backs off a Binance depth REST rate limit without a forced reconnect", async () => {
    vi.useFakeTimers();
    const request = vi.fn(async () => new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", request);
    const client = new BinanceOrderBookClient([{ symbol: "ETH/USDT", exchangeSymbol: "ETHUSDT" }]);
    clients.push(client);
    client.start();
    openSocket(FakeWebSocket.instances[0]!);
    await vi.advanceTimersByTimeAsync(0);
    expect(client.diagnostic("ETH/USDT")).toMatch(/depth HTTP 429/);
    expect(client.reconnectStale("ETH/USDT")).toBe(false);
    expect(await client.protectionDepth("ETH/USDT", new AbortController().signal)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(request).toHaveBeenCalledOnce();
    expect(orderBookManager.getConnectionState("binance", "ETH/USDT")).toBe("synchronizing");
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
});
