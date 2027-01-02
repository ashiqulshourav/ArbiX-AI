import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

export const archiveMinutes = 180;
const minute = 60_000;
const columns = ["exchange", "symbol", "timestamp", "local_timestamp", ...Array.from({ length: 5 }, (_, i) =>
  [`asks[${i}].price`, `asks[${i}].amount`, `bids[${i}].price`, `bids[${i}].amount`]).flat()].join(",");
const decimal = /^\d{1,15}(?:\.\d{1,18})?$/;
export interface ArchivedSpotBook { observedAt: number; availableAt: number; updateId: number; bids: string[][]; asks: string[][] }

async function* csvRows(input: AsyncIterable<Buffer>) {
  let tail = "";
  for await (const chunk of input) {
    const lines = (tail + chunk.toString("ascii")).split("\n");
    tail = lines.pop()!;
    if (tail.length > 1_200) throw new Error("Archived depth row exceeds its byte budget.");
    for (const line of lines) yield line.trimEnd();
  }
  if (tail) yield tail.trimEnd();
}

export async function readSpotDepthArchive(path: string, symbol: string, start: number, signal: AbortSignal, confirmation = false) {
  const info = await stat(path);
  if (!info.isFile() || info.size < 1 || info.size > 26_000_000) throw new Error("Archive must be a local gzip file at most 26 MB.");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, { signal })) hash.update(chunk);
  const input = createGunzip();
  const completion = pipeline(createReadStream(path, { signal }), input).then(() => null, (error: unknown) => error);
  const books = new Map<number, ArchivedSpotBook>();
  const followUp = new Map<number, ArchivedSpotBook>();
  let row = 0, last = 0, completeWindow = false;
  const end = start + archiveMinutes * minute;
  try {
    for await (const line of csvRows(input)) {
      signal.throwIfAborted();
      if (++row === 1) {
        if (line !== columns) throw new Error("Unexpected archived depth CSV schema.");
        continue;
      }
      if (row > 500_000 || line.length > 1_200) throw new Error("Archived depth exceeds its processing budget.");
      const fields = line.split(",");
      if (fields.length !== 24 || fields[0] !== "binance" || fields[1] !== symbol ||
          !/^\d{16}$/.test(fields[2]!) || !/^\d{16}$/.test(fields[3]!)) throw new Error("Malformed or mismatched archived book row.");
      const local = Number(fields[3]);
      if (local < last) throw new Error("Archived recorder timestamps moved backwards.");
      last = local;
      const availableAt = Math.ceil(local / 1000);
      if (availableAt >= end + 12_000) {
        completeWindow = true;
        break;
      }
      const minuteAt = Math.floor(availableAt / minute) * minute;
      if (minuteAt <= start || availableAt - minuteAt < 2 || availableAt - minuteAt >= 12_000) continue;
      const first = books.get(minuteAt);
      if (first && (!confirmation || followUp.has(minuteAt) || availableAt - first.availableAt < 250)) continue;
      const bids: string[][] = [], asks: string[][] = [];
      for (let i = 4; i < fields.length; i += 2) {
        if (!fields[i] && !fields[i + 1]) continue;
        if (!decimal.test(fields[i]!) || !decimal.test(fields[i + 1]!)) throw new Error("Malformed archived price or size.");
        ((i - 4) % 4 === 0 ? asks : bids).push([fields[i]!, fields[i + 1]!]);
      }
      if (bids.length && asks.length) {
        // The provider has no exchange update ID in this feed. Use the stable source row ordinal.
        (first ? followUp : books).set(minuteAt, { observedAt: availableAt, availableAt, updateId: row, bids, asks });
      }
    }
  } finally {
    input.destroy();
    await completion;
  }
  const failure = await completion;
  if (!completeWindow && failure) throw failure;
  if (books.size === 0) throw new Error("No depth matched the declared UTC evaluation window.");
  return { books, ...(confirmation && { followUp }), sha256: hash.digest("hex"), compressedBytes: info.size, scannedRows: row };
}
