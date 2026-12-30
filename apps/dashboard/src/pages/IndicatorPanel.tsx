import { OperatorTimestamp } from "../components/operator-time";
import { useEffect, useState } from "react";
import type { TechnicalIndicators } from "../../../../packages/shared-types/src/technical-indicators";
import { StatusBadge } from "../components/ui";
import { marketSourceLabel } from "./terminal-format";

const statusLabel = {
  ready: "Closed candles", "insufficient-history": "Insufficient closed history", missing: "Missing candle data",
  stale: "Stale candle data", invalid: "Invalid candle data",
} as const;

export function IndicatorPanel({ indicators, now, staleSnapshot }: {
  indicators: TechnicalIndicators;
  now: number;
  staleSnapshot: boolean;
}) {
  const [expiredAt, setExpiredAt] = useState<number>();
  const { expiresAt, status, periods, source, closedThrough, values } = indicators;
  const expiresLater = expiresAt !== null && expiresAt > now;
  useEffect(() => {
    if (!expiresLater || expiresAt === null) return;
    const timer = window.setTimeout(() => setExpiredAt(expiresAt), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt, expiresLater]);
  const expired = staleSnapshot || expiresAt !== null && (!expiresLater || expiredAt === expiresAt);
  const shownStatus = expired && (status === "ready" || status === "insufficient-history") ? "stale" : status;
  const usable = shownStatus === "ready" || shownStatus === "insufficient-history";
  const show = (value: string | null, unit = "") => usable && value !== null ? value + unit : "Unavailable";
  return <section className="terminal-indicators" aria-label="Technical indicators">
    <h3>Technical indicators</h3>
    <div className="terminal-chart-key">
      <StatusBadge tone={shownStatus === "ready" ? "teal" : "warning"}>{marketSourceLabel[source]} · {statusLabel[shownStatus]}</StatusBadge>
      {closedThrough !== null && <span>Closed through <OperatorTimestamp at={closedThrough} /> · {indicators.closedCandles} bars</span>}
    </div>
    <dl className="terminal-account">
      <div><dt>SMA ({periods.sma})</dt><dd>{show(values.sma)}</dd></div>
      <div><dt>EMA ({periods.ema})</dt><dd>{show(values.ema)}</dd></div>
      <div><dt>ATR ({periods.atr})</dt><dd>{show(values.atr)}</dd></div>
      <div><dt>RSI ({periods.rsi})</dt><dd>{show(values.rsi)}</dd></div>
      <div><dt>Volume baseline ({periods.volume})</dt><dd>{show(values.volumeAverage)}</dd></div>
      <div><dt>Relative volume</dt><dd>{show(values.relativeVolume, "×")}</dd></div>
    </dl>
  </section>;
}
