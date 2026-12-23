import { Decimal } from "decimal.js";
import {
  terminalInstrumentId, TERMINAL_PAGE_SIZE,
  type TerminalAccountProjection, type TerminalChart, type TerminalFreshness, type TerminalPosition,
  type TerminalProduct, type TerminalProjection, type TerminalInterval,
} from "../../../../packages/shared-types/src/terminal.js";
import type { IndicatorPeriods } from "../../../../packages/shared-types/src/technical-indicators.js";
import { marketCandleStart } from "../market/candle-window.js";
import { summarizeIndicators } from "../market/technical-indicators.js";

const chartEpoch = Date.UTC(2026, 0, 12, 14, 0);
const accountInputs = {
  spot: { balance: "12", realizedPnl: "0.17", tradingFees: "0.03", fundingPnl: "0", availableMargin: null },
  usdm: { balance: "14", realizedPnl: "-0.09", tradingFees: "0.04", fundingPnl: "-0.01", availableMargin: "6" },
} as const;
const instruments = [
  { product: "spot", symbol: "BTCUSDT", price: "45000", quantity: "0.000004" },
  { product: "usdm", symbol: "BTCUSDT", price: "45045", quantity: "0.000004" },
  { product: "spot", symbol: "ETHUSDT", price: "2200", quantity: "0.00008" },
  { product: "usdm", symbol: "ETHUSDT", price: "2203", quantity: "0.00008" },
] as const;

const seeds = Array.from({ length: 100 }, (_, index) => {
  const instrument = instruments[index % instruments.length]!;
  const side = instrument.product === "usdm" && index % 8 < 4 ? "SHORT" : "LONG";
  const sign = side === "LONG" ? 1 : -1;
  const entry = new Decimal(instrument.price);
  return {
    id: `fixture-${index + 1}`, instrumentId: terminalInstrumentId(instrument.product, instrument.symbol),
    product: instrument.product, symbol: instrument.symbol, side, entry: entry.toFixed(), quantity: instrument.quantity,
    stopLoss: entry.mul(new Decimal(1).minus(new Decimal("0.02").mul(sign))).toFixed(2),
    takeProfit: entry.mul(new Decimal(1).plus(new Decimal("0.035").mul(sign))).toFixed(2),
    liquidationPrice: instrument.product === "usdm" ? entry.mul(side === "SHORT" ? "1.6" : "0.4").toFixed(2) : null,
    details: { strategy: "Demo trend following", enteredAt: chartEpoch,
      ...(instrument.product === "usdm" && { leverage: "2", margin: entry.mul(instrument.quantity).div(2).toFixed() }) },
  } satisfies Omit<TerminalPosition, "mark" | "exposure" | "unrealizedPnl" | "freshness">;
});
const seedById = new Map(seeds.map((seed) => [seed.id, seed]));
const chartMoves = [0, -3, -11, -6, -15, -24, -20, -25, -8, 3, -4, 14, 21, 18, 30, 23, 33, 28, 41, 44, 32, 48, 39, 52];
const frameMoves = ["0.000", "0.0014", "0.0022", "-0.0008"] as const;
const illustratedEquity = ["32.4", "33.05", "32.7", "34.1", "33.42", "34.72", "34.18", "34.9"];

function fixtureChart(id: string, interval: TerminalInterval, now: number, periods?: IndicatorPeriods): TerminalChart | null {
  const seed = seedById.get(id);
  if (!seed) return null;
  const price = (move: number) => new Decimal(seed.entry).mul(new Decimal(1).plus(new Decimal(move).div(1_000))).toFixed(2);
  const boundary = (offset: number) => marketCandleStart(now, interval, offset);
  const candles = chartMoves.map((close, i) => {
    const open = chartMoves[i - 1] ?? 2;
    const offset = i + 1 - chartMoves.length;
    return { time: boundary(offset), closeTime: boundary(offset + 1) - 1, volume: String(37 + 3 * i),
      open: price(open), close: price(close),
      high: price(Math.max(open, close) + 3 + i % 4), low: price(Math.min(open, close) - 3 - i % 3) };
  });
  return { positionId: id, instrumentId: seed.instrumentId, interval, observedAt: now, source: "fixture", candles,
    indicators: summarizeIndicators(candles, interval, now, now, "demo", periods), overlays: [
    { kind: "entry", price: seed.entry, time: candles[0]!.time },
    { kind: "exit", price: candles[17]!.close, time: candles[17]!.time },
    { kind: "sl", price: seed.stopLoss, time: candles[0]!.time },
    { kind: "tp", price: seed.takeProfit, time: candles[0]!.time },
  ] };
}

function account(product: TerminalProduct, positions: readonly TerminalPosition[]): TerminalAccountProjection {
  const balances = accountInputs[product];
  let marketValue = new Decimal(0);
  let unrealized = new Decimal(0);
  let freshness: TerminalFreshness = "fresh";
  for (const position of positions) {
    if (position.product !== product) continue;
    if (position.exposure === null || position.unrealizedPnl === null) {
      freshness = "unavailable";
      break;
    }
    if (position.freshness === "stale") freshness = "stale";
    marketValue = marketValue.plus(position.exposure);
    unrealized = unrealized.plus(position.unrealizedPnl);
  }
  return { ...balances, freshness,
    equity: freshness === "unavailable" ? null : new Decimal(balances.balance)
      .plus(product === "spot" ? marketValue : unrealized).toFixed(),
    unrealizedPnl: freshness === "unavailable" ? null : unrealized.toFixed(),
  };
}

function makeFrame(frame: number) {
  const rows: readonly TerminalPosition[] = seeds.map((seed) => {
    const freshness = frame === 2 && seed.instrumentId === "binance:usdm:BTCUSDT" ? "unavailable"
      : frame === 1 && seed.instrumentId === "binance:spot:ETHUSDT" ? "stale" : "fresh";
    const rate = freshness === "stale" ? frameMoves[0] : frameMoves[frame % frameMoves.length]!;
    const mark = freshness === "unavailable" ? null : new Decimal(seed.entry).mul(new Decimal(1).plus(rate));
    return { ...seed, freshness, mark: mark?.toFixed() ?? null,
      exposure: mark?.mul(seed.quantity).toFixed() ?? null,
      unrealizedPnl: mark?.minus(seed.entry).mul(seed.quantity).mul(seed.side === "LONG" ? 1 : -1).toFixed() ?? null,
    };
  });
  const spot = account("spot", rows);
  const futures = account("usdm", rows);
  const sum = (a: string | null, b: string | null) => a === null || b === null ? null : new Decimal(a).plus(b).toFixed();
  const equity = sum(spot.equity, futures.equity);
  return { rows, spot, futures, total: {
    equity, realizedPnl: new Decimal(spot.realizedPnl).plus(futures.realizedPnl).toFixed(),
    unrealizedPnl: sum(spot.unrealizedPnl, futures.unrealizedPnl),
    freshness: (equity === null ? "unavailable"
      : spot.freshness === "stale" || futures.freshness === "stale" ? "stale" : "fresh") as TerminalFreshness,
  } };
}

let currentFrame: ReturnType<typeof makeFrame> | undefined;
let currentSecond: number | undefined;

export function terminalFixture(now: number, offset?: number, chartId?: string, interval: TerminalInterval = "1m",
  periods?: IndicatorPeriods, product?: "spot" | "usdm"): TerminalProjection & {
  spot: TerminalAccountProjection;
  futures: TerminalAccountProjection;
} {
  const second = Math.floor(now / 1_000);
  if (!currentFrame || currentSecond !== second) {
    currentFrame = makeFrame(second % 16);
    currentSecond = second;
  }
  const { rows, spot, futures, total } = currentFrame;
  const scopedRows = product ? rows.filter((row) => row.product === product) : rows;
  const next = offset === undefined ? 0 : offset + TERMINAL_PAGE_SIZE;
  return {
    source: "fixture", asOf: second * 1_000, spot, futures, total, daily: null, openSummary: null,
    ...(offset === undefined && chartId === undefined && { demoOverview: {
      equity: illustratedEquity.map((value, index) => ({ at: (second - (illustratedEquity.length - 1 - index) * 3600) * 1000, value })),
      open: rows.slice(0, 4),
      recent: [
        { positionId: rows[0]!.id, instrumentId: rows[0]!.instrumentId, at: (second - 600) * 1000, kind: "Demo entry", quantity: rows[0]!.quantity, net: null },
        { positionId: rows[1]!.id, instrumentId: rows[1]!.instrumentId, at: (second - 1500) * 1000, kind: "Demo exit", quantity: rows[1]!.quantity, net: "0.06" },
        { positionId: rows[2]!.id, instrumentId: rows[2]!.instrumentId, at: (second - 2400) * 1000, kind: "Demo exit", quantity: rows[2]!.quantity, net: "-0.02" },
      ],
      watchlist: rows.slice(0, 3).map((row) => ({ instrumentId: row.instrumentId, side: row.product === "spot" ? "BUY" : row.side,
        entryLevel: row.entry, stopLoss: row.stopLoss, takeProfit: row.takeProfit, strategy: "Demo trend following",
        evidence: "Fixture entry and protective levels", observedAt: null, reason: "Illustrative setup" })),
      risk: null,
    } }),
    positions: offset === undefined ? null : {
      total: scopedRows.length, offset, ...(product && { product }), nextOffset: next < scopedRows.length ? next : null,
      rows: scopedRows.slice(offset, next),
    },
    ...(chartId === undefined ? {} : { chart: fixtureChart(chartId, interval, now, periods) }),
  };
}
