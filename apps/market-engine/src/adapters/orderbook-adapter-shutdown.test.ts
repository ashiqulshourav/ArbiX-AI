import { afterEach, describe, expect, it, vi } from "vitest";
import { BinanceOrderBookClient } from "./binance/binance-orderbook-client.js";
import { BybitOrderBookClient } from "./bybit/bybit-orderbook-client.js";
import { OkxOrderBookClient } from "./okx/okx-orderbook-client.js";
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

    constructor(..._args: unknown[]) {
      FakeWebSocket.instances.push(this);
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

afterEach(async () => {
  for (const socket of FakeWebSocket.instances) {
    if (socket.readyState !== FakeWebSocket.CLOSED) socket.emit("close");
  }
  await Promise.allSettled(clients.splice(0).map((client) => client.stop()));
  FakeWebSocket.instances.splice(0);
  orderBookManager.clear();
  vi.useRealTimers();
});

describe("order book adapter asynchronous shutdown", () => {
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
});
