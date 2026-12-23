import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Decimal } from "decimal.js";
import { binanceInstrumentId } from "@arbix/shared-types";
import { loadSpotFeeConfig } from "../config/spot-fee-config.js";
import { paperTakerRate } from "../config/trading-fees.js";
import { createBinanceCatalogue } from "../market/binance-catalogue.js";
import { MARKET_METADATA_MAX_AGE_MS } from "../market/market-rule-metadata.js";
import { REST_BOOK_MAX_AGE_MS, spreadMetrics } from "../market/market-features.js";
import { amount, integer, limited, object } from "./research-input.js";

const origin = "https://data-api.binance.vision/api/v3";
const symbols = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT"] as const;
const sampleTarget = "20";
const publicFees = "https://www.binance.com/en/fee/trading";
const commissionDocs = "https://developers.binance.com/en/docs/products/spot/faqs/commission_faq";
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());

async function readPublic(endpoint: string, params: Record<string, string>) {
  const url = `${origin}/${endpoint}?${new URLSearchParams(params)}`;
  const startedAt = Date.now();
  const response = await fetch(url, { redirect: "error",
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]) });
  if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error(`Public Binance request failed with HTTP ${response.status}.`); }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256 * 1024) { await reader.cancel(); throw new Error("Public response exceeded its byte budget."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return { url, startedAt, observedAt: Date.now(), body: JSON.parse(Buffer.concat(chunks, size).toString("utf8")) as unknown };
}

function validateSide(input: unknown, bid: boolean) {
  const rows = limited(input, 20, (raw) => {
    if (!Array.isArray(raw) || raw.length !== 2) throw new Error("Malformed public depth level.");
    const [price, quantity] = [new Decimal(amount(raw[0], 0)), new Decimal(amount(raw[1], 0))];
    if (price.lte(0) || quantity.lte(0)) throw new Error("Nonpositive public depth.");
    return { price, quantity };
  });
  if (!rows.length || rows.some(({ price }, i) => i > 0 && (bid ? price.gte(rows[i - 1]!.price) : price.lte(rows[i - 1]!.price)))) {
    throw new Error("Public depth is empty or out of order.");
  }
  return rows;
}

async function main() {
  const [directory, ...extra] = process.argv.slice(2);
  if (!directory || extra.length) throw new Error("Use spot-catalogue-evidence-cli.ts <output-directory>.");
  const folder = resolve(directory);
  await mkdir(folder, { recursive: true });
  const selection = JSON.stringify(symbols);
  const rules = await readPublic("exchangeInfo", { symbols: selection, showPermissionSets: "false" });
  const ticker = await readPublic("ticker/24hr", { symbols: selection, type: "MINI" });
  const fees = loadSpotFeeConfig({ ARBIX_SPOT_FEES: "standard-estimate" });
  const receipts = [];
  const evidence: Record<string, unknown> = {};
  const marketRows = limited(ticker.body, symbols.length, object);
  for (const symbol of symbols) {
    const depth = await readPublic("depth", { symbol, limit: "20" });
    const raw = object(depth.body);
    integer(raw.lastUpdateId, 1, Number.MAX_SAFE_INTEGER);
    const bids = validateSide(raw.bids, true);
    const asks = validateSide(raw.asks, false);
    if (!spreadMetrics(bids[0]!.price.toFixed(), asks[0]!.price.toFixed()) ||
        depth.observedAt - depth.startedAt >= REST_BOOK_MAX_AGE_MS) throw new Error(`Invalid or stale ${symbol} depth.`);
    const volumes = marketRows.filter((item) => item.symbol === symbol);
    const market = volumes[0];
    const quoteVolume = market && amount(market.quoteVolume, 0);
    const at = market && integer(market.closeTime, 1, ticker.observedAt + 5_000);
    if (volumes.length !== 1 || !at || ticker.observedAt - at >= 120_000 || !quoteVolume) {
      throw new Error(`Missing fresh ${symbol} volume evidence.`);
    }
    const sum = (side: typeof bids) => side.reduce((total, level) => total.plus(level.price.mul(level.quantity)), new Decimal(0));
    const sampledNotional = Decimal.min(sum(bids), sum(asks)).toFixed();
    const fee = fees("binance", `${symbol.slice(0, -4)}/USDT`);
    const resourceAllowed = !!fee && new Decimal(quoteVolume).gte(10_000_000);
    receipts.push({ symbol, depth, quoteVolume, sampledNotional, fee: fee?.record ?? null });
    evidence[binanceInstrumentId("spot", symbol)] = { resourceAllowed, liquidity: { observedAt: depth.observedAt,
      sampledNotional, minimumNotional: sampleTarget }, ...(fee && { fee: {
      source: fee.record.source, buyTaker: paperTakerRate(fee, "buy"), sellTaker: paperTakerRate(fee, "sell"),
    } }) };
  }
  const now = Date.now();
  const snapshot = { spot: { observedAt: rules.observedAt, exchangeInfo: rules.body }, evidence };
  const catalogue = createBinanceCatalogue({ source: "cached", snapshot });
  const results = catalogue({ page: 1, search: "", product: "spot", eligibility: "all" }, now).rows.map((row) => ({
    ...row, catalogueEligible: catalogue.isEligible(row.id, now),
  }));
  if (results.length !== symbols.length || results.some((row) => !symbols.some((symbol) => symbol === row.symbol))) {
    throw new Error("Binance returned an unexpected trading-rule scope.");
  }
  const stamp = new Date(now).toISOString().replace(/[:.]/g, "-");
  const snapshotPath = join(folder, `spot-catalogue-${stamp}.json`);
  const receiptPath = join(folder, `spot-catalogue-${stamp}.receipts.json`);
  await writeFile(receiptPath, JSON.stringify({ feeSource: publicFees, commissionDocs, feeStatus: "public-estimate",
    executionApproval: null, expiresAt: rules.observedAt + MARKET_METADATA_MAX_AGE_MS, rules, ticker, receipts, results }, null, 2), { flag: "wx" });
  await writeFile(snapshotPath, JSON.stringify(snapshot, null, 2), { flag: "wx" });
  console.info(JSON.stringify({ snapshotPath, receiptPath, expiresAt: new Date(rules.observedAt + MARKET_METADATA_MAX_AGE_MS).toISOString(),
    results: results.map(({ id, tradingStatus, rules, fee, reasons, catalogueEligible }) => ({
      id, tradingStatus, minNotional: rules.marketMinNotional, fee, reasons, catalogueEligible,
    })) }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not refresh the public Spot catalogue.");
  process.exitCode = 1;
});
