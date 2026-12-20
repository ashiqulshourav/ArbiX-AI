import { open } from "node:fs/promises";
import { parseArgs } from "node:util";
import { replayPaperProfitability, REPLAY_MAX_FRAMES, REPLAY_MAX_LINE_BYTES } from "./paper-profitability-replay.js";

const MAX_CAPTURE_BYTES = 8 * 1024 * 1024;

async function* captureLines(path: string): AsyncGenerator<string> {
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    const { size } = stat;
    if (!stat.isFile() || size < 1 || size > MAX_CAPTURE_BYTES) {
      throw new Error("Use a nonempty regular capture file of at most 8 MiB.");
    }
    const stream = file.createReadStream({ autoClose: false, end: size - 1, highWaterMark: 8_192, encoding: "utf8" });
    let pending = "";
    for await (const chunk of stream) {
      const lines = (pending + chunk).split("\n");
      pending = lines.pop()!;
      if (Buffer.byteLength(pending) > REPLAY_MAX_LINE_BYTES) throw new Error("Replay record exceeds 16 KiB.");
      yield* lines;
    }
    if (pending) yield pending;
  } finally {
    await file.close();
  }
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { "max-frames": { type: "string" } } });
  if (positionals.length !== 1) {
    throw new Error("Usage: pnpm --filter @arbix/market-engine paper:screen <capture.jsonl> [--max-frames N]");
  }
  const maxFrames = values["max-frames"] === undefined ? REPLAY_MAX_FRAMES : Number(values["max-frames"]);
  const result = await replayPaperProfitability(captureLines(positionals[0]!), maxFrames);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
