import { OperatorTimestamp } from "../components/operator-time";
import { useEffect, useState } from "react";
import { compareRegimeFrames, regimeFrameAt, type MarketRegime, type RegimeFrame } from "../../../../packages/shared-types/src/market-regime";
import { StatusBadge } from "../components/ui";
import { marketSourceLabel } from "./terminal-format";

const reasons: Record<RegimeFrame["reason"], string> = {
  "ema-trend-confirmed": "EMA gap and slope agree with sufficient relative volume",
  "atr-high": "ATR reached the high-volatility threshold",
  "atr-low": "ATR reached the low-volatility threshold without a confirmed trend",
  "ema-trend-unconfirmed": "EMA gap and slope do not confirm a direction",
  "volume-below-threshold": "Relative volume is below the trend confirmation threshold",
  "missing-candles": "Missing or discontinuous candles",
  "stale-candles": "Candle observation expired",
  "invalid-candles": "Invalid candle evidence",
  "insufficient-history": "Insufficient closed candles for both EMA readings, SMA or ATR",
  "relative-volume-unavailable": "Relative volume is unavailable",
};
const alignmentLabel: Record<MarketRegime["alignment"], string> = {
  aligned: "Timeframes agree", conflicting: "Timeframes conflict", mixed: "No directional comparison",
  unavailable: "Context comparison unavailable", "not-requested": "Context not selected",
};

export function useMarketEvidenceClock(frames: readonly ({ expiresAt: number | null } | null | undefined)[]) {
  const [tick, setTick] = useState(Date.now);
  const now = Math.max(tick, Date.now());
  const next = frames.reduce((deadline, item) => item?.expiresAt && item.expiresAt > now
    ? Math.min(deadline, item.expiresAt) : deadline, Infinity);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => setTick(Date.now()), Math.max(0, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [next]);
  return now;
}

export function RegimeSummary({ frame, now }: { frame?: RegimeFrame; now: number }) {
  if (!frame) return <>UNKNOWN<small>No evaluated candles</small></>;
  const current = regimeFrameAt(frame, now);
  return <><strong>{current.regime.replaceAll("_", " ")}</strong>
    <small>{current.interval} · {current.closedThrough === null ? "No closed candle" : <OperatorTimestamp at={current.closedThrough} />}</small>
    <small>{reasons[current.reason]}</small></>;
}

function FrameDetails({ frame, title }: { frame: RegimeFrame; title: string }) {
  const evidence = frame.evidence;
  return <div>
    <h4>{title} · {frame.interval}</h4>
    <StatusBadge tone={frame.regime === "UNKNOWN" ? "warning" : "teal"}>{frame.regime.replaceAll("_", " ")}</StatusBadge>
    <p>{marketSourceLabel[frame.source]} · {reasons[frame.reason]}</p>
    {frame.closedThrough !== null && <p>Closed through <OperatorTimestamp at={frame.closedThrough} /></p>}
    {frame.observedAt !== null && <p>Observed <OperatorTimestamp at={frame.observedAt} /></p>}
    {evidence && <dl className="terminal-account">
      <div><dt>Closed price</dt><dd>{evidence.closedPrice}</dd></div>
      <div><dt>EMA / SMA</dt><dd>{evidence.ema} / {evidence.sma}</dd></div>
      <div><dt>EMA gap</dt><dd>{evidence.emaGapBps} bps</dd></div>
      <div><dt>EMA slope</dt><dd>{evidence.emaDirection} · {evidence.emaSlopeBps} bps</dd></div>
      <div><dt>ATR / price</dt><dd>{evidence.atrBps} bps</dd></div>
      <div><dt>Relative volume</dt><dd>{evidence.relativeVolume}×</dd></div>
    </dl>}
  </div>;
}

export function MarketRegimePanel({ value }: { value: MarketRegime }) {
  const now = useMarketEvidenceClock([value.primary, value.context]);
  const primary = regimeFrameAt(value.primary, now);
  const context = value.context && regimeFrameAt(value.context, now);
  return <section aria-label="Market regime" className="terminal-indicators">
    <h3>Market regime</h3>
    <div className="terminal-accounts">
      <FrameDetails frame={primary} title="Selected timeframe" />
      {context && <FrameDetails frame={context} title="Higher timeframe" />}
    </div>
    {context && <p role="status">{alignmentLabel[compareRegimeFrames(primary, context)]}</p>}
  </section>;
}
