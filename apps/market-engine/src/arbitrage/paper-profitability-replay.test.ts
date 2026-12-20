import { describe, expect, it } from "vitest";
import { createMarket } from "../portfolio/paper-execution-fixture.js";
import { replayPaperProfitability } from "./paper-profitability-replay.js";

const start = Date.UTC(2026, 11, 19, 12) - 1_000;
const header = {
  version: 1, source: "synthetic", start, end: start + 5_000, rulesAt: start,
  markets: Object.values(createMarket().exchanges), quantity: "0.2", capital: "50",
  baseMark: "100", usdPerUsdt: "1", inventory: { binance: { USDT: "22" }, bybit: { BTC: "0.2" } },
};

const book = (observedAt: number, bid: string, ask: string, quantity = "1") => ({
  observedAt, bids: [{ price: bid, quantity }], asks: [{ price: ask, quantity }],
});
const frame = (at: number) => ({ at, books: { binance: book(at, "99", "100"), bybit: book(at, "103", "104") } });
const jsonl = (...rows: unknown[]) => rows.map((row) => JSON.stringify(row));

describe("bounded paper profitability screen", () => {
  it("counts episodes once, splits UTC coverage and treats expired and disconnected books as unavailable", async () => {
    const result = await replayPaperProfitability(jsonl(header, frame(start), frame(start + 1_000), frame(start + 3_500),
      { at: start + 3_800, books: { binance: null } }));
    expect(result).toMatchObject({ mode: "screening-only", executionReady: false, frames: 4, scans: 3,
      startingInventoryUsd: "42", venueLimitUsdt: "25" });
    expect(result.hours).toMatchObject([
      { utcHour: "2026-12-19T11:00:00.000Z", scheduledMs: 1_000, freshMs: 1_000,
        directions: { "binance->bybit": { episodes: 1, eligibleMs: 1_000,
          best: { net: "0.5594", conservativeNet: "0.5391", fees: "0.0406", depthImpact: "0", pairedHold: "41.2618" } } } },
      { utcHour: "2026-12-19T12:00:00.000Z", scheduledMs: 4_000, freshMs: 2_300,
        directions: { "binance->bybit": { episodes: 1, eligibleMs: 2_300 }, "bybit->binance": { episodes: 0 } } },
    ]);
  });

  it("applies fees and stress costs, existing depth and rule checks, and venue-local budget constraints", async () => {
    const dry = await replayPaperProfitability(jsonl({ ...header, inventory: { binance: { USDT: "10" } } }, frame(start)));
    expect(dry.hours[0]?.directions["binance->bybit"]).toMatchObject({ episodes: 0, budgetRejected: 1 });
    const stressed = await replayPaperProfitability(jsonl({ ...header, extraCostBps: 200 }, frame(start)));
    expect(stressed.hours[0]?.directions["binance->bybit"]).toMatchObject({ episodes: 0, marginRejected: 1 });
    const thinFrame = frame(start);
    thinFrame.books.bybit = book(start, "103", "104", "0.1");
    const thin = await replayPaperProfitability(jsonl(header, thinFrame));
    expect(thin.diagnostics.depthCalculationFailed).toBe(2);
    const belowMinimum = await replayPaperProfitability(jsonl({ ...header, quantity: "0.01" }, frame(start)));
    expect(belowMinimum.diagnostics.tradingRulesRejected).toBe(2);
  });

  it("rejects future book observations and oversized inputs and treats expired rules as a data gap", async () => {
    expect(await replayPaperProfitability(jsonl({ ...header, rulesAt: start - 300_000 }, frame(start))))
      .toMatchObject({ scans: 0, hours: [{ freshMs: 0 }, { freshMs: 0 }] });
    const future = frame(start);
    future.books.bybit.observedAt++;
    await expect(replayPaperProfitability(jsonl(header, future))).rejects.toThrow(/line 2: observedAt/);
    await expect(replayPaperProfitability(jsonl(header, frame(start), frame(start)), 1)).rejects.toThrow(/exceeds 1 frames/);
    await expect(replayPaperProfitability(jsonl(header, frame(start), frame(start)))).rejects.toThrow(/frame.at/);
    await expect(replayPaperProfitability(jsonl({ ...header, usdPerUsdt: "1.01" }))).rejects.toThrow(/USD 50 ceiling/);
    await expect(replayPaperProfitability(jsonl({ ...header, inventory: { binance: { USDT: "51" } } })))
      .rejects.toThrow(/USD 50 ceiling/);
  });
});
