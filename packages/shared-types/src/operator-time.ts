export const DEFAULT_OPERATOR_TIME_ZONE = "Asia/Dhaka";
export type OperatorHourFormat = "12" | "24";
export type OperatorTimeStyle = "full" | "clock";

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const existing = formatters.get(key);
  if (existing) return existing;
  const created = new Intl.DateTimeFormat("en-US", options);
  if (formatters.size >= 12) formatters.delete(formatters.keys().next().value!);
  formatters.set(key, created);
  return created;
}

export function reportingTimeZone(input: unknown): string | null {
  if (typeof input !== "string" || !/^[A-Za-z][A-Za-z0-9_+/-]{0,63}$/.test(input)) return null;
  try {
    return formatter(`date:${input}`, { timeZone: input, year: "numeric", month: "2-digit", day: "2-digit" })
      .resolvedOptions().timeZone;
  } catch { return null; }
}

// A sortable local calendar key. The number does not represent local midnight as a UTC instant.
export function operatorDayKey(at: number, timeZone: string): number {
  const parts = formatter(`date:${timeZone}`, { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const number = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(number("year"), number("month") - 1, number("day"));
}

export function formatOperatorTime(at: number | null, timeZone: string, hours: OperatorHourFormat,
  style: OperatorTimeStyle = "full"): string {
  if (at === null || !Number.isFinite(at) || Math.abs(at) > 8.64e15) return "—";
  return formatter(`time:${timeZone}:${hours}:${style}`, {
    timeZone, hourCycle: hours === "12" ? "h12" : "h23",
    ...(style === "full" && { year: "numeric", month: "short", day: "2-digit" }),
    hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short",
  }).format(at);
}
