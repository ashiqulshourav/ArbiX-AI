import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import type WebSocket from "ws";
import { buildApiApp } from "../../api/app.js";
import type { ArbitrageOpportunity } from "../../arbitrage/arbitrage-scanner.js";
import { discoverMarkets, fetchGateMarkets } from "../../market/market-discovery.js";
import { validateMarketOrderRules } from "../../market/trading-rules.js";
import { fetchSpotFixture } from "../../ops/spot-rest-fixture.js";
import { orderBookManager } from "../../orderbook/multi-coin-orderbook-manager.js";
import { MarketEngineRuntime } from "../../runtime/market-engine-runtime.js";
import { GateOrderBookClient } from "./gate-orderbook-client.js";

const market = { symbol: "BTC/USDT", exchangeSymbol: "BTC_USDT" };
const stream = "ob.BTC_USDT.50";

class Socket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 0;
  sent: Record<string, unknown>[] = [];

  constructor(readonly url: string) {
    super();
  }

  open() {
    this.readyState = 1;
    this.emit("open");
  }

  send(raw: string) {
    this.sent.push(JSON.parse(raw));
  }

  receive(payload: unknown) {
    this.emit("message", Buffer.from(JSON.stringify(payload)));
  }

  close() {
    this.readyState = 3;
    this.emit("close", 1000);
  }

  terminate() {
    this.close();
  }
}

function connector() {
  const sockets: Socket[] = [];
  return {
    sockets,
    connect: (url: string) => {
      const socket = new Socket(url);
      sockets.push(socket);
      return socket as unknown as WebSocket;
    },
  };
}

function update(socket: Socket, fields: Record<string, unknown>) {
  socket.receive({ channel: "spot.obu", event: "update", result: { s: stream, t: Date.now(), ...fields } });
}

const depth = { full: true, u: 100, b: [["109", "2"]], a: [["110", "2"]] };

afterEach(() => {
  orderBookManager.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Gate.io public spot integration", () => {
  it("normalizes precision and both market sizing limits on eligible USDT pairs", async () => {
    const listed = {
      id: "BTC_USDT", base: "BTC", quote: "USDT", trade_status: "tradable", precision: 1, amount_precision: 6,
      min_base_amount: "0.000001", min_quote_amount: "3", max_base_amount: "100", max_quote_amount: "500",
      market_order_max_stock: "61", market_order_max_money: "25",
    };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([
      listed,
      { ...listed, id: "ETH_USDT", base: "ETH", trade_status: "sellable" },
      { ...listed, id: "SOL_USDT", base: "SOL", buy_start: Math.floor(Date.now() / 1000) + 60 },
      { ...listed, id: "XRP_USDT", base: "XRP", delisting_time: Math.floor(Date.now() / 1000) },
      { ...listed, id: "BNB_USDT", base: "BNB", type: "premarket" },
      { ...listed, id: "BTC_USDC", quote: "USDC" },
    ])));
    const [btc, ...others] = await fetchGateMarkets();
    expect(others).toEqual([]);
    expect(btc).toMatchObject({
      exchange: "gate", exchangeSymbol: "BTC_USDT", priceTickSize: "0.1",
      quantityStepSize: "0.000001", minNotional: "3", marketMaxQuantity: "61", maxNotional: "25",
    });
    expect(validateMarketOrderRules(btc!, "0.010001", "3", ["100000.1"])).toMatchObject({ valid: true, complete: true });
    expect(validateMarketOrderRules(btc!, "0.0000001", "26", ["100000.01"]).checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "quantityStepSize", status: "failed" }),
      expect.objectContaining({ rule: "maxNotional", status: "failed" }),
      expect.objectContaining({ rule: "priceTickSize", status: "failed" }),
    ]));
  });

  it("leaves existing venues available when optional Gate.io discovery fails", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => new URL(String(input)).hostname === "api.gateio.ws"
      ? new Response(null, { status: 429 })
      : fetchSpotFixture(input));
    vi.stubGlobal("fetch", fetch);
    const defaultResult = await discoverMarkets(undefined, { logSummary: false });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(defaultResult.exchangeCounts.gate).toBeUndefined();
    const enabled = await discoverMarkets(undefined, { includeGate: true, logSummary: false });
    expect(enabled.failedExchanges).toEqual(["gate"]);
    expect(enabled.exchangeCounts).toEqual({ binance: 1, bybit: 1, okx: 1, gate: 0 });
  });

  it("requires a snapshot, consumes sparse contiguous deltas, and reconnects on gaps", async () => {
    vi.useFakeTimers();
    const { sockets, connect } = connector();
    const adapter = new GateOrderBookClient([market], connect);
    adapter.start();
    const socket = sockets[0]!;
    const book = orderBookManager.get("gate", market.symbol)!;
    socket.open();
    expect(socket.sent[0]).toMatchObject({ channel: "spot.obu", event: "subscribe", payload: [stream] });
    update(socket, { U: 101, u: 101 });
    expect(book.isValid()).toBe(false);
    const sourceTime = Date.now() - 500;
    update(socket, { ...depth, t: sourceTime });
    socket.receive({ channel: "spot.obu", event: "subscribe", result: { status: "success" } });
    expect(book.getLastUpdatedAt()).toBe(sourceTime);
    expect(orderBookManager.getConnectionState("gate", market.symbol)).toBe("connected");
    update(socket, { U: 101, u: 102, b: [["109", "0"], ["108", "1"]] });
    expect(book.getBestBid()).toEqual({ price: "108", quantity: "1" });
    expect(book.getBestAsk()?.price).toBe("110");
    const updatedAt = book.getLastUpdatedAt();
    await vi.advanceTimersByTimeAsync(10);
    update(socket, { U: 101, u: 102, a: [["110", "0"]] });
    expect(book.getLastUpdatedAt()).toBe(updatedAt);
    expect(book.getBestAsk()?.price).toBe("110");
    update(socket, { U: 103, u: 103 });
    expect(book.getUpdateId()).toBe(103);
    update(socket, { U: 105, u: 105 });
    expect(book.isValid()).toBe(false);
    expect(orderBookManager.getConnectionState("gate", market.symbol)).toBe("disconnected");
    await vi.advanceTimersByTimeAsync(2_000);
    const rebound = sockets[1]!;
    rebound.open();
    update(socket, depth);
    expect(book.isValid()).toBe(false);
    update(rebound, { ...depth, u: 7 });
    expect(book.getUpdateId()).toBe(7);
    update(rebound, { ...depth, u: 6, b: [["108", "1"]] });
    expect(book.getBestBid()?.price).toBe("108");
    await adapter.stop();
    expect(orderBookManager.get("gate", market.symbol)).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds opening and heartbeat, retries rejected subscriptions, and cancels pending reconnects", async () => {
    vi.useFakeTimers();
    const { sockets, connect } = connector();
    const adapter = new GateOrderBookClient([market], connect);
    adapter.start();
    await vi.advanceTimersByTimeAsync(22_000);
    expect(sockets).toHaveLength(2);
    const rejected = sockets[1]!;
    rejected.open();
    rejected.receive({ channel: "spot.obu", event: "subscribe", error: { message: "fixture error" } });
    await vi.advanceTimersByTimeAsync(4_000);
    const connected = sockets[2]!;
    connected.open();
    update(connected, depth);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(connected.sent.at(-1)).toMatchObject({ channel: "spot.ping" });
    connected.receive({ channel: "spot.pong" });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(connected.readyState).toBe(1);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(connected.readyState).toBe(3);
    await adapter.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("publishes Gate.io scanner diagnostics while rejecting paper execution and stale or malformed books", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    vi.stubGlobal("fetch", fetchSpotFixture);
    const { sockets, connect } = connector();
    const runtime = new MarketEngineRuntime({
      enableGatePublicSpot: true, connectPublicFeed: connect, symbols: ["BTC"], quantities: { [market.symbol]: "0.1" },
    });
    const app = buildApiApp(runtime);
    try {
      await runtime.start();
      const gate = sockets.find(({ url }) => url === "wss://api.gateio.ws/ws/v4/")!;
      gate.open();
      update(gate, depth);
      const binance = orderBookManager.get("binance", market.symbol)!;
      binance.loadSnapshot({ updateId: 1, bids: [{ price: "98", quantity: "2" }], asks: [{ price: "99", quantity: "2" }] });
      orderBookManager.setConnectionState("binance", market.symbol, "connected");
      const scan = await app.inject("/arbitrage");
      expect(scan.statusCode).toBe(200);
      const opportunity = runtime.scan().opportunities.find(({ buyExchange, sellExchange }) =>
        buyExchange === "binance" && sellExchange === "gate");
      expect(opportunity).toMatchObject({
        feeVerification: "estimated", executionReady: false, result: { netProfit: "0.9792", sellFee: "0.0109" },
      });
      const mapped = runtime.getMarkets()[0]!;
      expect(mapped.exchanges.gate?.marketMaxQuantity).toBe("61");
      expect((await app.inject("/status")).json().markets.exchangeCounts.gate).toBe(1);
      expect(runtime.paperExecutor.execute(opportunity as unknown as ArbitrageOpportunity, mapped)).toMatchObject({
        success: false, reason: "Paper execution is unavailable for public-data-only venues.",
      });
      expect((await app.inject({
        method: "POST", url: "/capital", payload: { exchangeAllocations: { gate: "1" } },
      })).statusCode).toBe(400);
      expect(runtime.getCapitalStatus().reservations).toEqual([]);
      expect(runtime.getTrades()).toEqual([]);

      await vi.advanceTimersByTimeAsync(2_001);
      binance.applyUpdate([], [], 2);
      expect(runtime.scan().opportunities).toEqual([]);
      expect(runtime.scan().diagnostics.staleOrderBook).toBeGreaterThan(0);
      update(gate, { U: 101, u: 101, a: [["110", "garbage"]] });
      expect(orderBookManager.get("gate", market.symbol)?.isValid()).toBe(false);
    } finally {
      await runtime.stop();
      await app.close();
    }
    expect(vi.getTimerCount()).toBe(0);
  });
});
