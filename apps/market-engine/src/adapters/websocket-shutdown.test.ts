import { EventEmitter } from "node:events";
import WebSocket from "ws";
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeWebSockets } from "./websocket-shutdown.js";

class FakeSocket extends EventEmitter {
  readyState: number;
  closeCalls = 0;
  terminateCalls = 0;

  constructor(readyState: number) {
    super();
    this.readyState = readyState;
  }

  close(): void {
    this.closeCalls++;
    this.readyState = WebSocket.CLOSING;
  }

  terminate(): void {
    this.terminateCalls++;
    this.readyState = WebSocket.CLOSED;
  }
}

function asWebSocket(socket: FakeSocket): WebSocket {
  return socket as unknown as WebSocket;
}

describe("closeWebSockets", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits for a delayed close event after requesting graceful close", async () => {
    const socket = new FakeSocket(WebSocket.OPEN);
    let finished = false;
    const shutdown = closeWebSockets([
      { socket: asWebSocket(socket), label: "test socket" },
    ]).then(() => { finished = true; });

    await Promise.resolve();
    expect(socket.closeCalls).toBe(1);
    expect(socket.terminateCalls).toBe(0);
    expect(finished).toBe(false);

    socket.readyState = WebSocket.CLOSED;
    socket.emit("close");
    await shutdown;
    expect(finished).toBe(true);
  });

  it("requests closure and waits when a socket is still connecting", async () => {
    const socket = new FakeSocket(WebSocket.CONNECTING);
    const shutdown = closeWebSockets([
      { socket: asWebSocket(socket), label: "connecting socket" },
    ]);

    expect(socket.closeCalls).toBe(1);
    expect(socket.terminateCalls).toBe(0);
    socket.readyState = WebSocket.CLOSED;
    socket.emit("close");
    await shutdown;
  });

  it("terminates after graceful timeout and still awaits close confirmation", async () => {
    vi.useFakeTimers();
    const socket = new FakeSocket(WebSocket.OPEN);
    const shutdown = closeWebSockets([
      { socket: asWebSocket(socket), label: "delayed socket" },
    ]);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(socket.terminateCalls).toBe(1);
    let finished = false;
    void shutdown.then(() => { finished = true; });
    await Promise.resolve();
    expect(finished).toBe(false);

    socket.readyState = WebSocket.CLOSED;
    socket.emit("close");
    await shutdown;
  });

  it("rejects with an informative error when termination is not confirmed", async () => {
    vi.useFakeTimers();
    const socket = new FakeSocket(WebSocket.CLOSING);
    const shutdown = closeWebSockets([
      { socket: asWebSocket(socket), label: "stuck socket" },
    ]);
    const rejection = expect(shutdown).rejects.toThrow(
      "stuck socket: graceful close timed out after 5000ms; termination was not confirmed within 2000ms",
    );

    await vi.advanceTimersByTimeAsync(5_000);
    expect(socket.closeCalls).toBe(0);
    expect(socket.terminateCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(2_000);

    await rejection;
  });

  it("treats an already closed socket as complete without issuing close", async () => {
    const socket = new FakeSocket(WebSocket.CLOSED);

    await closeWebSockets([
      { socket: asWebSocket(socket), label: "closed socket" },
    ]);

    expect(socket.closeCalls).toBe(0);
    expect(socket.terminateCalls).toBe(0);
  });

  it("attempts every socket and includes every unconfirmed close in the failure", async () => {
    vi.useFakeTimers();
    const first = new FakeSocket(WebSocket.OPEN);
    const second = new FakeSocket(WebSocket.OPEN);
    const shutdown = closeWebSockets([
      { socket: asWebSocket(first), label: "first socket" },
      { socket: asWebSocket(second), label: "second socket" },
    ]);
    const rejection = expect(shutdown).rejects.toThrow("first socket");

    expect(first.closeCalls).toBe(1);
    expect(second.closeCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(first.terminateCalls).toBe(1);
    expect(second.terminateCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(2_000);

    await rejection;
    expect(await shutdown.catch((error: unknown) => String(error))).toContain(
      "second socket",
    );
  });
});
