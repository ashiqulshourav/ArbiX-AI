import { OperatorTimestamp, useOperatorTime } from "../components/operator-time";
import { TERMINAL_CHART_MAX_AGE, type TerminalChart, type TerminalPosition } from "../../../../packages/shared-types/src/terminal";
import type { ConfirmedLiquiditySweep, StructureEvent } from "../../../../packages/shared-types/src/market-structure";
import { StatusBadge } from "../components/ui";
import { IndicatorPanel } from "./IndicatorPanel";
import { liquiditySweepLabel, structureEventLabel } from "./MarketStructurePanel";
import type { SmcChartBand } from "./SmcZonePanel";
import { display } from "./terminal-format";

const overlayLabels = { entry: "Entry", exit: "Exit", sl: "Stop-loss", tp: "Take-profit" } as const;

export function CandleChart({ chart, position, now, staleSnapshot, structureEvents, sweeps, bands, shadow, priceLevels }: {
  chart: TerminalChart; position?: TerminalPosition; now: number; staleSnapshot: boolean;
  structureEvents?: readonly StructureEvent[];
  sweeps?: readonly ConfirmedLiquiditySweep[];
  bands?: readonly SmcChartBand[];
  shadow?: boolean;
  priceLevels?: readonly { name: string; price: string; confirmedAt: number }[];
}) {
  const { formatTime } = useOperatorTime();
  const bars = chart.candles;
  const endTime = Math.max(bars.at(-1)?.closeTime ?? 0, shadow ? chart.observedAt ?? 0 : 0);
  const last = bars.at(-1);
  const start = bars[0]?.time ?? 0;
  const overlays = chart.overlays.filter((event) => event.kind === "sl" || event.kind === "tp" || event.time >= start && event.time <= endTime);
  const structureMarkers = !staleSnapshot ? structureEvents?.slice(-24) : undefined;
  const sweepMarkers = !staleSnapshot ? sweeps?.slice(-16) : undefined;
  const price = !staleSnapshot && position?.product === "spot" && position.freshness === "fresh" ? position.mark : null;
  const values = [...bars.flatMap((bar) => [Number(bar.low), Number(bar.high)]), ...overlays.map((line) => Number(line.price)),
    ...(price === null ? [] : [Number(price)])];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const end = bars.at(-1)?.time ?? 0;
  const y = (price: string) => 6 + 88 * (max - Number(price)) / (max - min || 1);
  const xAt = (time: number) => 3 + 92 * (time - start) / (endTime - start || 1);
  const x = (index: number) => shadow ? xAt(bars[index]!.time) : 3 + 92 * index / (bars.length - 1 || 1);
  const stale = staleSnapshot || chart.observedAt === null || now - chart.observedAt >= TERMINAL_CHART_MAX_AGE ||
    !!last && now - last.closeTime >= TERMINAL_CHART_MAX_AGE;
  const forming = !!last && (chart.observedAt ?? now) <= last.closeTime;
  const maxVolume = Math.max(1, ...bars.map((bar) => Number(bar.volume)));
  const market = chart.instrumentId.startsWith("binance:usdm:") ? "USDⓈ-M Futures" : "Spot";
  const markerKey = <div className="terminal-chart-key">{chart.overlays.map((overlay, index) =>
    <span key={index}><strong>{overlayLabels[overlay.kind]}</strong> {display(overlay.price)} · <OperatorTimestamp at={overlay.time} /></span>)}</div>;
  const indicators = chart.indicators && <IndicatorPanel indicators={chart.indicators} now={now} staleSnapshot={staleSnapshot} />;
  if (!last) return <><p>Candles unavailable.</p>{markerKey}{indicators}</>;

  return <div className="terminal-chart">
    <div className="terminal-chart-key">
      <StatusBadge tone={stale ? "warning" : "teal"}>{stale ? "Stale candles" : "Fresh candles"}</StatusBadge>
      <span>{stale ? "Last snapshot close" : forming ? "Forming candle" : "Last closed candle"} · {display(last.close)}</span>
      <span>Volume {display(last.volume)}</span>
      <span>Fetched <OperatorTimestamp at={chart.observedAt} /></span>
    </div>
    {chart.marketMark !== undefined && <div className="terminal-chart-key">
      <span>Futures mark price {display(chart.marketMark?.price)}
        {chart.marketMark && (staleSnapshot || now - chart.marketMark.time >= TERMINAL_CHART_MAX_AGE ? " · Stale" : " · Fresh")}</span>
      {chart.marketMark && <span><OperatorTimestamp at={chart.marketMark.time} /></span>}
      <span>Last traded price {display(last.close)}</span><span>Executable price unavailable</span>
    </div>}
    <div className="terminal-plot" role="img" aria-label={`${chart.source === "fixture" ? "Fixture" : `Binance ${market}`} candlestick chart for ${chart.instrumentId}`}>
      {!stale && priceLevels?.filter((level) => level.confirmedAt <= now && Number(level.price) >= min && Number(level.price) <= max)
        .map((level) => <div key={level.name} className="terminal-chart-level" style={{ top: `${y(level.price)}%` }}
          title={`${level.name} · ${display(level.price)} · ${formatTime(level.confirmedAt)}`} />)}
      {!staleSnapshot && bands?.map((band) => {
        if (Number(band.lower) > max || Number(band.upper) < min) return null;
        const first = bars.findIndex((bar) => bar.time >= band.from);
        if (first < 0) return null;
        const top = Math.max(6, y(band.upper));
        const bottom = Math.min(94, y(band.lower));
        return <div key={band.id} className={`terminal-smc-band terminal-smc-band--${band.tone}`}
          title={`${band.label} · ${band.lower}–${band.upper} · Confirmed ${formatTime(band.from)}`}
          style={{ left: `${x(first)}%`, top: `${top}%`, height: `${Math.max(0, bottom - top)}%` }} />;
      })}
      {bars.map((bar, index) => <div className={`terminal-candle ${Number(bar.close) >= Number(bar.open) ? "terminal-candle--up" : "terminal-candle--down"}`}
        key={bar.time} title={`O ${bar.open} H ${bar.high} L ${bar.low} C ${bar.close} V ${bar.volume}`}
        style={{ left: `${x(index)}%`, top: `${y(bar.high)}%`, height: `${y(bar.low) - y(bar.high)}%` }}>
        <span style={{ top: `${(Math.min(y(bar.open), y(bar.close)) - y(bar.high)) / (y(bar.low) - y(bar.high) || 1) * 100}%`,
          height: `${Math.abs(y(bar.close) - y(bar.open)) / (y(bar.low) - y(bar.high) || 1) * 100}%` }} />
      </div>)}
      {overlays.map((event, index) => {
        const marker = event.kind === "entry" || event.kind === "exit";
        const candle = bars.findIndex((bar) => event.time >= bar.time && event.time <= bar.closeTime);
        return marker && candle < 0 && !shadow ? null : <div key={index}
          className={`terminal-overlay terminal-overlay--${event.kind}${marker ? " terminal-overlay--marker" : ""}`}
          style={{ top: `${y(event.price)}%`, left: marker ? `${shadow ? xAt(event.time) : x(candle)}%` : 0 }}>
          <span>{overlayLabels[event.kind]}</span>
        </div>;
      })}
      {structureMarkers?.map((event) => {
        const candle = bars.findIndex((bar) => event.eventTime >= bar.time && event.eventTime <= bar.closeTime);
        if (candle < 0) return null;
        const label = structureEventLabel(event);
        const side = "direction" in event ? event.direction : event.kind === "SWING_HIGH" ? "bullish" : "bearish";
        return <div key={`${event.kind}:${event.eventTime}:${event.price}`}
          className={`terminal-overlay terminal-overlay--marker terminal-structure-marker terminal-structure-marker--${side}`}
          title={`${label} · Event ${formatTime(event.eventTime)} · Confirmed ${formatTime(event.confirmedAt)}`}
          style={{ top: `${y(event.price)}%`, left: `${x(candle)}%` }}>
          <span>{event.kind === "SWING_HIGH" ? "SH" : event.kind === "SWING_LOW" ? "SL" : event.kind}</span>
        </div>;
      })}
      {sweepMarkers?.map((event) => {
        const candle = bars.findIndex((bar) => bar.time === event.eventTime);
        if (candle < 0) return null;
        return <div key={`${event.side}:${event.eventTime}`} className="terminal-overlay terminal-overlay--marker terminal-sweep-marker"
          title={`${liquiditySweepLabel(event.side)} · Level ${event.reference.price} · ${event.penetrationBps} bps · Confirmed ${formatTime(event.confirmedAt)}`}
          style={{ top: `${y(event.wickPrice)}%`, left: `${x(candle)}%` }}>
          <span>{event.side === "upper" ? "↑ Sweep" : "↓ Sweep"}</span>
        </div>;
      })}
      {price !== null && <div className="terminal-overlay terminal-overlay--current" style={{ top: `${y(price)}%`, left: 0 }}>
        <span>Current bid {display(price)}</span>
      </div>}
    </div>
    <div className="terminal-volume" aria-hidden="true">{bars.map((bar, index) =>
      <i key={bar.time} style={{ left: `${x(index)}%`, height: `${100 * Number(bar.volume) / maxVolume}%` }} />)}</div>
    <div className="terminal-time-axis"><span><OperatorTimestamp at={start} /></span><span><OperatorTimestamp at={end} /></span></div>
    {markerKey}
    {indicators}
  </div>;
}

