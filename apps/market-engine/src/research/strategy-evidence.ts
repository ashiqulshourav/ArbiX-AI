import { Decimal } from "decimal.js";
import type { BinanceInstrumentId, MarketIntelligence, MarketBook, MarketRegime, MarketStructure, ResearchNewsEvent,
  TerminalCandle, TerminalInterval } from "@arbix/shared-types";
import { summarizeCandles } from "../market/market-features.js";
import { classifyMarketRegime } from "../market/market-regime.js";
import { summarizeMarketStructure } from "../market/market-structure.js";
import type { SurgeEvidence } from "./momentum-surge.js";

const newsAge = 24 * 60 * 60 * 1000;
export const researchBookAge = 15_000;

export interface StrategyFrame {
  experiment?: ReturnType<typeof import("./experimental-paper.js").experimentalSetups>;
  id: BinanceInstrumentId;
  interval: TerminalInterval;
  at: number;
  confirmedAt: number;
  price: Decimal;
  sma: Decimal;
  ema: Decimal;
  slope: Decimal;
  atrBps: Decimal;
  rsi: Decimal;
  volume: Decimal;
  changeBps: Decimal;
  rangeHigh: Decimal;
  rangeLow: Decimal;
  regime: MarketRegime["primary"]["regime"];
  higher: MarketRegime["alignment"];
  higherDirection: MarketRegime["primary"]["direction"];
  higherObserved?: boolean;
  structure: "bullish" | "bearish" | "undetermined" | null;
  smcSide: "bullish" | "bearish" | null;
  smcEvidence: string | null;
  dealingLocation: "discount" | "equilibrium" | "premium" | "outside" | null;
  book: { bid: Decimal; ask: Decimal; spread: Decimal; imbalance: Decimal; bidDepth: Decimal; askDepth: Decimal };
  news: ResearchNewsEvent[];
  validUntil: number;
  fastVolume?: boolean;
  surge?: SurgeEvidence | null;
}

export function relevantNews(events: readonly ResearchNewsEvent[], id: BinanceInstrumentId, now: number): ResearchNewsEvent[] {
  const recent: ResearchNewsEvent[] = [];
  // The receipt store orders evidence by availability. A replay can precede its latest receipts.
  for (let i = events.length - 1; i >= 0 && recent.length < 8; i--) {
    const event = events[i]!;
    if (now - event.availableAt > newsAge) break;
    if (event.availableAt >= event.publishedAt && event.availableAt <= now && now - event.publishedAt <= newsAge &&
        (event.relevance === "market-wide" || event.instruments.includes(id))) recent.push(event);
  }
  return recent;
}

export function strategyFrame(detail: Pick<MarketIntelligence, "id" | "series" | "book" | "regime" | "structure">,
  now: number, news: readonly ResearchNewsEvent[]): StrategyFrame | null {
  const { id, series, book, regime, structure } = detail;
  const indicator = series.indicators;
  const primary = regime?.primary;
  const values = indicator?.values;
  if (series.freshness !== "fresh" || !indicator || indicator.status !== "ready" || indicator.observedAt === null ||
      indicator.observedAt > now || indicator.expiresAt === null || indicator.expiresAt <= now ||
      !primary?.evidence || primary.id !== id || primary.interval !== series.interval || primary.freshness !== "fresh" ||
      primary.closedThrough !== indicator.closedThrough || !values?.sma || !values.ema || !values.rsi || !values.relativeVolume ||
      !series.movementPercent || !indicator.closedPrice) return null;
  if (book.freshness !== "fresh" || book.observedAt === null || book.observedAt > now || now - book.observedAt >= researchBookAge ||
      !book.bestBid || !book.bestAsk || !book.spreadBps || !book.imbalance || !book.bidDepth || !book.askDepth ||
      book.liquidity === "insufficient") return null;
  const through = indicator.closedThrough ?? 0;
  const recent = series.candles.filter((bar) => bar.closeTime <= through).slice(-21, -1);
  if (recent.length < 14) return null;
  const smc = structure?.id === id && structure.interval === series.interval && structure.freshness === "fresh" &&
    structure.closedThrough === through && structure.expiresAt !== null && structure.expiresAt > now ? structure : undefined;
  const latestBreak = smc?.events.find((event) => "direction" in event && event.confirmedAt === through + 1);
  const sweeps = smc?.sweeps?.confirmed.filter((event) => event.confirmedAt === through + 1);
  const latestSweep = sweeps?.length === 1 ? sweeps[0] : undefined;
  const latestZone = smc?.zones?.zones.find((zone) => zone.kind !== "liquidity" && zone.confirmedAt === through + 1 && zone.status === "active");
  const range = smc?.zones?.range;
  const higher = regime?.context;
  const higherValid = higher?.id === id && higher.freshness === "fresh" && higher.observedAt !== null &&
    higher.observedAt <= now && higher.expiresAt !== null && higher.expiresAt > now;
  const end = new Decimal(indicator.closedPrice);
  return { id, interval: series.interval, at: now, confirmedAt: through + 1, price: end, sma: new Decimal(values.sma), ema: new Decimal(values.ema),
    slope: new Decimal(primary.evidence.emaSlopeBps), atrBps: new Decimal(primary.evidence.atrBps), rsi: new Decimal(values.rsi),
    volume: new Decimal(values.relativeVolume),
    changeBps: end.div(recent.at(-5)!.close).minus(1).mul(10_000),
    rangeHigh: Decimal.max(...recent.map((bar) => bar.high)), rangeLow: Decimal.min(...recent.map((bar) => bar.low)),
    regime: primary.regime, higher: higherValid ? regime!.alignment : "unavailable", higherDirection: higherValid ? higher.direction : null,
    structure: smc?.direction ?? null,
    smcSide: latestBreak && "direction" in latestBreak ? latestBreak.direction :
      latestSweep ? latestSweep.side === "lower" ? "bullish" : "bearish" :
        latestZone?.side === "bullish" || latestZone?.side === "bearish" ? latestZone.side : null,
    smcEvidence: latestBreak?.kind ?? (latestSweep ? `${latestSweep.side} sweep` : latestZone?.kind ?? null),
    dealingLocation: range?.status === "active" ? range.location : null,
    book: { bid: new Decimal(book.bestBid), ask: new Decimal(book.bestAsk), spread: new Decimal(book.spreadBps),
      imbalance: new Decimal(book.imbalance), bidDepth: new Decimal(book.bidDepth), askDepth: new Decimal(book.askDepth) },
    news: relevantNews(news, id, now), validUntil: Math.min(indicator.expiresAt, book.observedAt + researchBookAge) };
}

export function replayDetail(id: BinanceInstrumentId, interval: TerminalInterval, candles: readonly TerminalCandle[],
  book: MarketBook, at: number, context?: { interval: TerminalInterval; candles: readonly TerminalCandle[] }) {
  const series = summarizeCandles(candles, interval, at, at, "cached");
  const higher = context ? summarizeCandles(context.candles, context.interval, at, at, "cached") : undefined;
  const regime = classifyMarketRegime(id, interval, series.indicators, at, undefined,
    higher ? { interval: higher.interval, indicators: higher.indicators } : undefined);
  const structure = summarizeMarketStructure(id, series, at);
  return { id, series, book, regime, structure };
}

export function invalidatesNews(frame: StrategyFrame, direction: 1 | -1): boolean {
  const adverse = direction === 1 ? "negative" : "positive";
  return frame.news.some((event) => ((!event.provenance || event.provenance.authenticity === "reviewed-receipt") && event.sentiment === adverse &&
    event.uncertainty !== "high" && event.uncertainty !== "unknown") || event.provenance?.authenticity === "first-party" &&
    event.reactions?.some((reaction) => reaction.sampledAt <= frame.at && frame.at - reaction.throughAt <= 15 * 60_000 &&
      reaction.minutes !== undefined && reaction.minutes <= 15 && new Decimal(reaction.returnBps).mul(direction).lte(-100) &&
      new Decimal(reaction.realizedVolatilityBps ?? 0).gte(50)));
}
