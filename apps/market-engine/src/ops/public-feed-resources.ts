import { statSync } from "node:fs";
import type { Socket } from "node:net";
import { getHeapStatistics } from "node:v8";
import type WebSocket from "ws";
import type { EngineDatabase } from "../persistence/database.js";

type WebSocketQueues = WebSocket & {
  _socket?: Pick<Socket, "readableLength" | "writableLength"> | null;
  _receiver?: { _bufferedBytes?: number; _messageLength?: number } | null;
};

export function samplePublicFeedResources(
  database: EngineDatabase,
  sockets: ReadonlyMap<WebSocket, string>,
  collectGarbage: boolean,
) {
  const rssBeforeGc = process.memoryUsage.rss();
  if (collectGarbage) global.gc?.();
  const { heapUsed, heapTotal, rss, external, arrayBuffers } = process.memoryUsage();
  const { total_physical_size, malloced_memory } = getHeapStatistics();
  const resources = process.getActiveResourcesInfo().sort();
  const listeners = [...sockets.keys()].reduce((sum, socket) =>
    sum + socket.eventNames().reduce((count, event) => count + socket.listenerCount(event), 0), 0);
  const websocket = Array.from(sockets, ([socket, host]) => {
    // ws exposes its send queue. The best-effort receive counters are diagnostic only.
    const queues: WebSocketQueues = socket;
    return {
      host,
      extensions: socket.extensions,
      paused: socket.isPaused,
      sendBufferedBytes: socket.bufferedAmount,
      transportReadableBytes: queues._socket?.readableLength ?? null,
      transportWritableBytes: queues._socket?.writableLength ?? null,
      receiverBufferedBytes: queues._receiver?._bufferedBytes ?? null,
      receiverMessageBytes: queues._receiver?._messageLength ?? null,
    };
  });
  const size = (suffix: string) => statSync(database.path + suffix, { throwIfNoEntry: false })?.size ?? null;
  const sqlite = {
    open: database.connection.open,
    mainBytes: size(""),
    walBytes: size("-wal"),
    shmBytes: size("-shm"),
    writerLockPresent: size(".writer.lock") !== null,
  };
  return { heapUsed, heapTotal, rss, rssBeforeGc, external, arrayBuffers,
    v8PhysicalHeapBytes: total_physical_size, v8MallocedBytes: malloced_memory,
    sockets: sockets.size, listeners, resources, websocket, sqlite };
}
