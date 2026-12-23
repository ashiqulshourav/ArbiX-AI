import { Decimal } from "decimal.js";
import { TERMINAL_PAGE_SIZE, type TerminalDailyActivity } from "@arbix/shared-types";

const dayMs = 86_400_000;
export const utcDayStart = (now: number) => Math.floor(now / dayMs) * dayMs;
type Daily = { net: Decimal; total: number; profitable: number; losing: number };
type RecordPnL = (at: number, net: string | Decimal, closed?: string) => void;

export function paperPerformance(now: number, read: (start: number, end: number, record: RecordPnL) => void) {
  const today = utcDayStart(now);
  const date = new Date(today);
  const month = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const daily = new Map<number, Daily>();
  const empty = () => ({ net: new Decimal(0), total: 0, profitable: 0, losing: 0 });
  daily.set(today, empty());
  read(today - 30 * dayMs, today + dayMs, (at, net, closed) => {
    const key = utcDayStart(at);
    const day = daily.get(key) ?? empty();
    day.net = day.net.plus(net);
    if (closed !== undefined) {
      day.total++;
      const pnl = new Decimal(closed);
      if (pnl.gt(0)) day.profitable++;
      if (pnl.lt(0)) day.losing++;
    }
    daily.set(key, day);
  });
  let monthly = new Decimal(0);
  const days = [...daily].sort(([a], [b]) => b - a).map(([at, { net, ...counts }]): TerminalDailyActivity => {
    if (at >= month) monthly = monthly.plus(net);
    return { utcDate: new Date(at).toISOString().slice(0, 10), ...counts, realizedNetPnl: net.toFixed(),
      winRate: counts.total ? new Decimal(counts.profitable).mul(100).div(counts.total).toFixed(2) : null };
  });
  return { today, days, monthlyRealized: monthly.toFixed() };
}

export function fillPage<T>(offset: number, rows: T[]) {
  return { offset, nextOffset: rows.length > TERMINAL_PAGE_SIZE ? offset + TERMINAL_PAGE_SIZE : null, rows: rows.slice(0, TERMINAL_PAGE_SIZE) };
}
