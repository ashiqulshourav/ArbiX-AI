import { Decimal } from "decimal.js";
import type { MarketIntelligence, ResearchNewsEvent, ResearchNewsReaction } from "@arbix/shared-types";

const minute = 60_000;
const horizon = 5 * minute;

export function observeNewsReaction(event: ResearchNewsEvent, detail: Pick<MarketIntelligence, "id" | "series">, now: number): ResearchNewsReaction | null {
  const { id, series } = detail;
  if (!event.instruments.includes(id) || event.availableAt > now || series.interval !== "1m" ||
      series.source === "demo" || series.source === "unavailable" || series.observedAt === null || series.observedAt > now) return null;
  const beforeAt = Math.floor(event.publishedAt / minute) * minute - 1;
  const throughAt = Math.ceil(event.publishedAt / minute) * minute + horizon - 1;
  if (throughAt >= now || throughAt >= series.observedAt) return null;
  const bars = series.candles.filter(({ closeTime }) => closeTime >= beforeAt && closeTime <= throughAt);
  if (bars.length !== (throughAt - beforeAt) / minute + 1 ||
      bars.some((bar, i) => bar.closeTime !== beforeAt + i * minute || bar.time !== bar.closeTime - minute + 1)) return null;
  const start = new Decimal(bars[0]!.close);
  const end = new Decimal(bars.at(-1)!.close);
  if (!start.isFinite() || !end.isFinite() || !start.gt(0) || !end.gt(0)) return null;
  return { instrumentId: id, beforeAt, throughAt, sampledAt: series.observedAt,
    returnBps: end.div(start).minus(1).mul(10_000).toDecimalPlaces(4).toFixed() };
}
