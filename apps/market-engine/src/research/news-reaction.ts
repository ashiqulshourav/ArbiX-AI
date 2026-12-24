import { Decimal } from "decimal.js";
import type { MarketIntelligence, ResearchNewsEvent, ResearchNewsReaction } from "@arbix/shared-types";

const minute = 60_000;
export const reactionHorizons = [1, 5, 15, 60] as const;

export function observeNewsReaction(event: ResearchNewsEvent, detail: Pick<MarketIntelligence, "id" | "series">, now: number,
  minutes: typeof reactionHorizons[number] = 5): ResearchNewsReaction | null {
  const { id, series } = detail;
  if (!event.instruments.includes(id) || event.availableAt > now || series.interval !== "1m" ||
      series.source === "demo" || series.source === "unavailable" || series.observedAt === null || series.observedAt > now) return null;
  const beforeAt = Math.floor(event.publishedAt / minute) * minute - 1;
  const firstFull = Math.ceil(event.publishedAt / minute) * minute;
  const throughAt = firstFull + minutes * minute - 1;
  if (throughAt >= now || throughAt >= series.observedAt) return null;
  const bars = series.candles.filter(({ closeTime }) => closeTime >= beforeAt && closeTime <= throughAt);
  if (bars.length !== (throughAt - beforeAt) / minute + 1 ||
      bars.some((bar, i) => bar.closeTime !== beforeAt + i * minute || bar.time !== bar.closeTime - minute + 1)) return null;
  const start = new Decimal(bars[0]!.close);
  const end = new Decimal(bars.at(-1)!.close);
  if (!start.isFinite() || !end.isFinite() || !start.gt(0) || !end.gt(0)) return null;
  const after = bars.filter((bar) => bar.time >= firstFull);
  const beforeVolume = series.candles.filter((bar) => bar.closeTime >= beforeAt - (minutes - 1) * minute && bar.closeTime <= beforeAt);
  const volume = (rows: typeof bars) => rows.reduce((total, row) => total.plus(row.volume), new Decimal(0));
  const baseline = beforeVolume.length === minutes && beforeVolume.every((bar, i) => bar.closeTime === beforeAt - (minutes - 1 - i) * minute)
    ? volume(beforeVolume) : null;
  let previous = start, squares = new Decimal(0);
  for (const bar of after) {
    const close = new Decimal(bar.close);
    if (!close.isFinite() || !close.gt(0)) return null;
    squares = squares.plus(close.div(previous).minus(1).mul(10_000).pow(2));
    previous = close;
  }
  return { instrumentId: id, beforeAt, throughAt, sampledAt: series.observedAt, minutes,
    returnBps: end.div(start).minus(1).mul(10_000).toDecimalPlaces(4).toFixed(),
    volumeChangePercent: baseline?.gt(0) ? volume(after).div(baseline).minus(1).mul(100).toDecimalPlaces(4).toFixed() : null,
    realizedVolatilityBps: squares.sqrt().toDecimalPlaces(4).toFixed() };
}
