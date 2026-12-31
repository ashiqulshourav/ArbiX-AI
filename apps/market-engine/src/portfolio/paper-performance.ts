import { Decimal } from "decimal.js";
import { operatorDayKey, PAPER_EXIT_CATEGORIES, TERMINAL_PAGE_SIZE, type PaperExitBreakdown, type PaperExitCategory, type TerminalDailyActivity } from "@arbix/shared-types";
import { structuralExitReason } from "./paper-profit-management.js";

const dayMs = 86_400_000;
export const utcDayStart = (now: number) => Math.floor(now / dayMs) * dayMs;
export const performanceDayKey = (now: number, timeZone: string) => timeZone === "UTC" ? utcDayStart(now) : operatorDayKey(now, timeZone);
type ExitTotals = Map<PaperExitCategory, { closed: number; net: Decimal }>;
type Daily = { net: Decimal; total: number; profitable: number; losing: number; exits?: ExitTotals };
type RecordPnL = (at: number, net: string | Decimal, closed?: string, exitReason?: string | null) => void;

export function exitCategory(reason: string | null | undefined): PaperExitCategory {
  switch (reason) {
    case "strategy exit": case "research strategy invalidated": case structuralExitReason: case "maximum holding time": return "strategy";
    case "hard stop-loss": return "stop-loss";
    case "take-profit": return "take-profit";
    case "operator recovery": return "operator-recovery";
    case "session drain": case "management deadline": return "session-drain";
    case "isolated liquidation": case "portfolio maximum loss": case "resource protection": return "emergency";
    default: return "other";
  }
}

function addExit(totals: ExitTotals, category: PaperExitCategory, count: number, net: Decimal.Value): void {
  const previous = totals.get(category);
  totals.set(category, { closed: (previous?.closed ?? 0) + count, net: (previous?.net ?? new Decimal(0)).plus(net) });
}

function exitRows(totals: ExitTotals | undefined): PaperExitBreakdown[] {
  return PAPER_EXIT_CATEGORIES.flatMap((category) => {
    const value = totals?.get(category);
    return value ? [{ category, closed: value.closed, net: value.net.toFixed() }] : [];
  });
}

export function combinePaperExits(...groups: (readonly PaperExitBreakdown[] | undefined)[]): PaperExitBreakdown[] {
  const totals: ExitTotals = new Map();
  for (const group of groups) for (const row of group ?? []) addExit(totals, row.category, row.closed, row.net);
  return exitRows(totals);
}

export function paperPerformance(now: number, read: (start: number, end: number, record: RecordPnL) => void, timeZone = "UTC") {
  const today = performanceDayKey(now, timeZone);
  const date = new Date(today);
  const month = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const daily = new Map<number, Daily>();
  const empty = (): Daily => ({ net: new Decimal(0), total: 0, profitable: 0, losing: 0 });
  daily.set(today, empty());
  const oldest = today - 30 * dayMs;
  // One day of UTC padding covers IANA offsets and DST. Keep only exact local date buckets.
  const padding = timeZone === "UTC" ? 0 : dayMs;
  read(oldest - padding, today + dayMs + padding, (at, net, closed, exitReason) => {
    const key = performanceDayKey(at, timeZone);
    if (key < oldest || key > today) return;
    const day = daily.get(key) ?? empty();
    day.net = day.net.plus(net);
    if (closed !== undefined) {
      day.total++;
      const pnl = new Decimal(closed);
      addExit(day.exits ??= new Map(), exitCategory(exitReason), 1, pnl);
      if (pnl.gt(0)) day.profitable++;
      if (pnl.lt(0)) day.losing++;
    }
    daily.set(key, day);
  });
  let monthly = new Decimal(0);
  const days = [...daily].sort(([a], [b]) => b - a).map(([at, { net, exits, ...counts }]): TerminalDailyActivity => {
    if (at >= month) monthly = monthly.plus(net);
    const date = new Date(at).toISOString().slice(0, 10);
    return { ...(timeZone === "UTC" ? { utcDate: date } : { calendarDate: date, timeZone }), ...counts,
      realizedNetPnl: net.toFixed(), exits: exitRows(exits),
      winRate: counts.total ? new Decimal(counts.profitable).mul(100).div(counts.total).toFixed(2) : null };
  });
  return { today, timeZone, days, monthlyRealized: monthly.toFixed() };
}

export function fillPage<T>(offset: number, rows: T[]) {
  return { offset, nextOffset: rows.length > TERMINAL_PAGE_SIZE ? offset + TERMINAL_PAGE_SIZE : null, rows: rows.slice(0, TERMINAL_PAGE_SIZE) };
}
