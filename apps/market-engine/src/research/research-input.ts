import { open, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import type { BinanceInstrumentId } from "@arbix/shared-types";
import { binanceInstrumentId } from "@arbix/shared-types";

export async function readResearchFile(path: string, maximum: number): Promise<unknown> {
  const file = await open(path, "r");
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size === 0 || info.size > maximum) throw new Error("Research file is empty or exceeds its byte budget.");
    const bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const read = await file.read(bytes, offset, bytes.length - offset, offset);
      if (read.bytesRead === 0) throw new Error("Research file changed while being read.");
      offset += read.bytesRead;
    }
    if ((await file.stat()).size !== info.size) throw new Error("Research file changed while being read.");
    return JSON.parse(bytes.toString("utf8")) as unknown;
  } finally { await file.close(); }
}

export async function replaceResearchFile(path: string, value: unknown, maximum: number) {
  const content = JSON.stringify(value);
  if (Buffer.byteLength(content) > maximum) throw new Error("Research evidence exceeds its size budget.");
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { flag: "wx" });
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

export function object(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("Expected a research record.");
  return input as Record<string, unknown>;
}

export function text(input: unknown, max = 200): string {
  if (typeof input !== "string" || !input.trim() || input.length > max) throw new Error("Invalid research text.");
  return input.trim();
}

export function integer(input: unknown, min: number, max: number): number {
  if (typeof input !== "number" || !Number.isSafeInteger(input) || input < min || input > max) throw new Error("Invalid research integer.");
  return input;
}

export function amount(input: unknown, min: number, max = 1_000_000_000_000): string {
  if (typeof input !== "string" || !/^-?\d{1,20}(?:\.\d{1,24})?$/.test(input)) throw new Error("Invalid research amount.");
  const value = new Decimal(input);
  if (value.lt(min) || value.gt(max)) throw new Error("Research amount exceeds its bounds.");
  return value.toFixed();
}

export function instrument(input: unknown): BinanceInstrumentId {
  const id = text(input, 80);
  const [, product, symbol] = id.split(":");
  if ((product !== "spot" && product !== "usdm") || !symbol?.endsWith("USDT") || binanceInstrumentId(product, symbol) !== id) {
    throw new Error("Use a product-qualified Binance USDT instrument.");
  }
  return id as BinanceInstrumentId;
}

export function limited<T>(input: unknown, cap: number, parse: (value: unknown) => T): T[] {
  if (!Array.isArray(input) || input.length > cap) throw new Error("Research list exceeds its budget.");
  return input.map(parse);
}
