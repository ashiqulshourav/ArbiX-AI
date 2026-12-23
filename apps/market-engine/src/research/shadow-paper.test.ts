import { expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { spotResearchReplay } from "./backtest.js";
import { makeSpotResearchDataset, readShadow } from "./shadow-paper.js";
import { readSpotDepthArchive } from "./spot-depth-archive.js";

const minute = 60_000;
const start = Date.UTC(2026, 11, 20);
const receipt = <T>(path: string, requestedAt: number, body: T) => ({
  url: `https://data-api.binance.vision/api/v3/${path}`, status: 200, requestedAt, receivedAt: requestedAt + 100, body,
});
const rules = (at: number) => receipt("exchangeInfo?symbol=ETHUSDT", at, { symbols: [{
  symbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT", status: "TRADING", isSpotTradingAllowed: true, orderTypes: ["MARKET"],
  filters: [{ filterType: "PRICE_FILTER", tickSize: "0.01", minPrice: "0.01", maxPrice: "1000000" },
    { filterType: "LOT_SIZE", stepSize: "0.0001", minQty: "0.0001", maxQty: "1000" },
    { filterType: "MARKET_LOT_SIZE", stepSize: "0", minQty: "0", maxQty: "1000" },
    { filterType: "MIN_NOTIONAL", minNotional: "5", applyToMarket: true }],
}] });
const candle = (open: number) => [open, "100.00", "101.00", "99.00", "100.50", "50", open + minute - 1, "5000", 5, "25", "2500", "0"];
const klines = (cutoff: number, count: number) => receipt(
  `klines?symbol=ETHUSDT&interval=1m&limit=${count}&endTime=${cutoff}`, cutoff + 10,
  Array.from({ length: count }, (_, i) => candle(cutoff + 1 - (count - i) * minute)),
);
const history = { version: 1, rules: rules(start - 200), candles: klines(start - 1, 480) };
const forward = (index: number) => {
  const cutoff = start + index * minute - 1;
  return { version: 1, rules: rules(cutoff - 200), candles: klines(cutoff, 1),
    depth: receipt("depth?symbol=ETHUSDT&limit=20", cutoff + 120, { lastUpdateId: 200 + index, bids: [["100", "1"]], asks: [["100.01", "1"]] }) };
};

it("uses modeled closed-candle timing for historical warmup and real receipt timing only for forward depth", () => {
  const result = makeSpotResearchDataset(history, [forward(1), forward(2)]);
  expect(result.dataset.depth).toHaveLength(482);
  expect(result.dataset.depth[479]).toMatchObject({ availableAt: start, book: null });
  expect(result.dataset.depth[480]).toMatchObject({ availableAt: start + minute + 219,
    book: { observedAt: start + minute + 119, updateId: 201 } });
  expect(result.history.rules).toMatchObject({ step: "0.0001", minNotional: "5", maximum: "1000" });
  expect(() => makeSpotResearchDataset(history, [forward(1), forward(1)])).toThrow(/overlap/);
  expect(() => makeSpotResearchDataset(history, [forward(0)])).toThrow(/overlap/);
  const late = forward(1);
  late.depth.requestedAt += minute;
  late.depth.receivedAt += minute;
  expect(() => readShadow(late)).toThrow(/missed/);
  const invalidRules = forward(1);
  invalidRules.rules.body.symbols[0]!.filters[3]!.minNotional = "unknown";
  expect(() => makeSpotResearchDataset(history, [invalidRules])).toThrow(/rules are unavailable/);
  const missing = forward(1);
  missing.candles.body[0]![6] = start + minute;
  expect(() => readShadow(missing)).toThrow(/forming/);
});

it("runs all six held-out rules and refuses to model fills with no depth", async () => {
  const { dataset } = makeSpotResearchDataset(history, []);
  dataset.depth = dataset.depth.slice(-72);
  const report = await spotResearchReplay(dataset, new AbortController().signal);
  expect(report.coverage).toMatchObject({ bars: 72, bookFresh: 0, completeFrames: 0 });
  expect(report.results).toHaveLength(6);
  expect(report.results.some(({ strategy }) => strategy === "smc")).toBe(true);
  for (const entry of report.results) {
    expect(entry.heldOut).toMatchObject({ trades: 0, expectancy: null, unresolved: false });
    expect(entry.folds).toHaveLength(3);
    expect(entry.decisions).toEqual({ "Closed candles or executable book evidence unavailable.": report.evaluationBars });
  }
});

it("keeps a bounded shadow ledger empty with only one usable book and emits no approval", async () => {
  const { dataset } = makeSpotResearchDataset(history, [forward(1)]);
  dataset.depth = dataset.depth.slice(-72);
  const report = await spotResearchReplay(dataset, new AbortController().signal, { maximum: "1000", maximumNotional: null });
  expect(report.coverage).toMatchObject({ bookFresh: 1, completeFrames: 1 });
  expect(report.evaluationBars).toBe(1);
  for (const entry of report.results) {
    expect(entry).toMatchObject({ heldOut: null, shadow: { metrics: { trades: 0 }, fills: [], openPosition: null } });
    expect(entry).not.toHaveProperty("approved");
  }
});

it("records a later depth-backed shadow entry and protective exit without a runtime execution interface", async () => {
  const receipts = [forward(1), forward(2), forward(3)];
  const levels = [["102.99", "103.00"], ["102.79", "102.80"], ["106.00", "106.01"]] as const;
  for (const [i, capture] of receipts.entries()) {
    const bar = capture.candles.body[0]!;
    const [bid, ask] = levels[i]!;
    bar[2] = "107";
    bar[4] = ask;
    bar[5] = "200";
    capture.depth.body.bids = [[bid, "1"]];
    capture.depth.body.asks = [[ask, "1"]];
  }
  const { dataset } = makeSpotResearchDataset(history, receipts);
  dataset.depth = dataset.depth.slice(-72);
  const before = await spotResearchReplay({ ...dataset, depth: dataset.depth.slice(0, -1) },
    new AbortController().signal, { maximum: "1000", maximumNotional: null });
  const open = before.results.find(({ strategy }) => strategy === "breakout")!.shadow;
  expect(open).toMatchObject({ metrics: { trades: 0, unresolved: true }, fills: [{ action: "BUY", updateId: 202 }] });
  const monitored = await spotResearchReplay({ ...dataset, depth: dataset.depth.slice(0, -1) },
    new AbortController().signal, { maximum: "1000", maximumNotional: null }, false, true);
  const monitoredBreakout = monitored.results.find(({ strategy }) => strategy === "breakout")!;
  expect(monitoredBreakout.shadow).toEqual(open);
  expect(monitoredBreakout.monitoring?.position).toMatchObject({ instrumentId: "binance:spot:ETHUSDT", strategyId: "breakout",
    mark: "102.79", quantity: open?.openPosition?.quantity, enteredAt: open?.fills[0]?.at,
    fees: open?.metrics.fees, decision: "Shadow entry filled on the next recorded book." });
  expect(Number(monitoredBreakout.monitoring?.position?.unrealized)).toBeLessThan(0);
  const report = await spotResearchReplay(dataset, new AbortController().signal, { maximum: "1000", maximumNotional: null });
  const modeled = report.results.find(({ strategy }) => strategy === "breakout")!.shadow;
  expect(modeled).toMatchObject({
    metrics: { trades: 1, wins: 1, unresolved: false },
    fills: [{ action: "BUY", updateId: 202 }, { action: "SELL", updateId: 203, reason: "target", remaining: "0" }],
    openPosition: null,
  });
  expect(modeled?.fills[0]).toEqual(open?.fills[0]);
  const restarted = { ...dataset, depth: dataset.depth.map((bar) => bar.book?.updateId === 202 ? { ...bar, newSession: true as const } : bar) };
  const afterStop = await spotResearchReplay(restarted, new AbortController().signal, { maximum: "1000", maximumNotional: null });
  expect(afterStop.results.find(({ strategy }) => strategy === "breakout")?.shadow?.fills).toEqual([]);
});

it("takes the first usable archived depth after modeled candle release and stops at the bounded window", async () => {
  const folder = await mkdtemp(join(tmpdir(), "arbix-archive-test-"));
  try {
    const file = join(folder, "sample.gz");
    const header = "exchange,symbol,timestamp,local_timestamp," + Array.from({ length: 5 }, (_, i) =>
      `asks[${i}].price,asks[${i}].amount,bids[${i}].price,bids[${i}].amount`).join(",");
    const row = (at: number, symbol = "ETHUSDT") => [ "binance", symbol, at * 1000, at * 1000,
      "100.01", "5", "100.00", "5", ...Array<string>(16).fill("") ].join(",");
    await writeFile(file, gzipSync([header, row(start + minute), row(start + minute + 5),
      row(start + minute + 10), row(start + 181 * minute)].join("\n")));
    const result = await readSpotDepthArchive(file, "ETHUSDT", start, new AbortController().signal);
    expect(result.books.get(start + minute)).toMatchObject({ availableAt: start + minute + 5, updateId: 3,
      bids: [["100.00", "5"]], asks: [["100.01", "5"]] });
    expect(result.books.size).toBe(1);
    await expect(readSpotDepthArchive(file, "BTCUSDT", start, new AbortController().signal)).rejects.toThrow(/mismatched/);
  } finally {
    await rm(folder, { recursive: true });
  }
});
