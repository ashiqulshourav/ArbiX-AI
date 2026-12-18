import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { EngineDatabase } from "../persistence/database.js";
import { samplePublicFeedResources } from "./public-feed-resources.js";

it("records send and receive queues on the tracked loopback WebSocket", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arbix-soak-resources-"));
  const database = new EngineDatabase({ path: join(directory, "paper.sqlite") });
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  let socket: WebSocket | undefined;
  try {
    await once(server, "listening");
    socket = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}`, {
      perMessageDeflate: false,
    });
    await once(socket, "open");
    const sockets = new Map([[socket, "loopback-fixture"]]);

    socket.pause();
    expect(samplePublicFeedResources(database, sockets, false).websocket).toEqual([{
      host: "loopback-fixture", extensions: "", paused: true, sendBufferedBytes: 0,
      transportReadableBytes: expect.any(Number), transportWritableBytes: expect.any(Number),
      receiverBufferedBytes: expect.any(Number), receiverMessageBytes: expect.any(Number),
    }]);

    socket.resume();
    expect(samplePublicFeedResources(database, sockets, false).websocket[0]?.paused).toBe(false);
  } finally {
    socket?.terminate();
    await new Promise<void>((done) => server.close(() => done()));
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
