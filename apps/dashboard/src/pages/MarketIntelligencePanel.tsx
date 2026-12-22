import { useEffect, useState } from "react";
import type { BinanceCatalogueInstrument } from "../../../../packages/shared-types/src/binance-catalogue";
import type { MarketIntelligence, MarketObservation } from "../../../../packages/shared-types/src/market-intelligence";
import { TERMINAL_INTERVALS, type TerminalInterval } from "../../../../packages/shared-types/src/terminal";
import { loadMarketIntelligence } from "../api";
import { ErrorState, LoadingState, SectionCard, StatusBadge } from "../components/ui";
import { CandleChart } from "./CandleChart";
import { display, formatTime } from "./terminal-format";

export const marketSourceLabel = { demo: "DEMO", cached: "CACHED", live: "LIVE", unavailable: "UNAVAILABLE" } as const;

function label(value: MarketObservation) {
  return `${marketSourceLabel[value.source]} · ${value.freshness}`;
}

export function MarketIntelligencePanel({ instrument }: { instrument: BinanceCatalogueInstrument }) {
  const [interval, setInterval] = useState<TerminalInterval>("1h");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; value?: MarketIntelligence; error?: string; receivedAt?: number }>();
  const key = `${instrument.id}:${interval}:${revision}`;
  const { id, symbol, quoteAsset } = instrument;
  useEffect(() => {
    const request = new AbortController();
    loadMarketIntelligence(id, interval, AbortSignal.any([request.signal, AbortSignal.timeout(12_000)])).then(
      (value) => { if (!request.signal.aborted) setResult({ key, value, receivedAt: Date.now() }); },
      (error: unknown) => { if (!request.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : "Request failed." }); },
    );
    return () => request.abort();
  }, [id, interval, key]);
  const current = result?.key === key ? result : undefined;
  const value = current?.value;
  const pct = (amount: string | null) => amount === null ? "Unavailable" : `${display(amount)}%`;
  const unit = instrument.product === "spot" ? "Spot" : "USDⓈ-M Futures";
  return <SectionCard title={`${symbol} · ${unit} intelligence`}>
    <div className="terminal-intervals" aria-label="Market timeframe">
      {TERMINAL_INTERVALS.map((frame) => <button key={frame} type="button" className="refresh-button" aria-pressed={frame === interval}
        onClick={() => setInterval(frame)}>{frame.endsWith("m") ? frame : frame.toUpperCase()}</button>)}
      <button type="button" className="refresh-button" onClick={() => setRevision((last) => last + 1)}>Refresh detail</button>
    </div>
    {!current && <LoadingState label="Loading market intelligence" />}
    {current?.error && <ErrorState title="Market intelligence unavailable" message={current.error} />}
    {value && <>
      {value.openPosition && <StatusBadge tone="teal">Open position watch</StatusBadge>}
      <div className="terminal-accounts">
        <dl className="terminal-account">
          <div><dt>Candle data</dt><dd>{label(value.series)}</dd></div>
          <div><dt>Latest candle</dt><dd>{value.series.candles.length ? value.series.forming ? "Forming" : "Closed" : "Unavailable"}</dd></div>
          <div><dt>Missing intervals</dt><dd>{value.series.missingIntervals ?? "Unavailable"}</dd></div>
          <div><dt>Trend</dt><dd>{value.series.trend ?? "Unavailable"}</dd></div>
          <div><dt>Closed-candle movement</dt><dd>{pct(value.series.movementPercent)}</dd></div>
          <div><dt>Volatility · RMS return</dt><dd>{pct(value.series.volatilityPercent)}</dd></div>
        </dl>
        <dl className="terminal-account">
          <div><dt>Book data</dt><dd>{label(value.book)} · {formatTime(value.book.observedAt)} UTC</dd></div>
          <div><dt>Best bid / ask · {quoteAsset}</dt><dd>{display(value.book.bestBid)} / {display(value.book.bestAsk)}</dd></div>
          <div><dt>Spread · price / bps</dt><dd>{display(value.book.spread)} / {display(value.book.spreadBps)}</dd></div>
          <div><dt>Visible bid / ask depth</dt><dd>{display(value.book.bidDepth)} / {display(value.book.askDepth)} {instrument.baseAsset}</dd></div>
          <div><dt>Book imbalance</dt><dd>{display(value.book.imbalance)}</dd></div>
          <div><dt>Liquidity · base sample {display(value.book.sampleQuantity)}</dt><dd>{value.book.liquidity}</dd></div>
          <div><dt>Est. buy / sell slippage · bps</dt><dd>{display(value.book.buySlippageBps)} / {display(value.book.sellSlippageBps)}</dd></div>
        </dl>
      </div>
      <CandleChart now={current.receivedAt ?? Date.now()} staleSnapshot={value.series.freshness !== "fresh"} chart={{
        instrumentId: id, positionId: id, interval, candles: value.series.candles, observedAt: value.series.observedAt, overlays: [],
        source: value.series.source === "demo" ? "fixture" : value.series.source === "unavailable" ? "unavailable" : "binance",
      }} />
    </>}
  </SectionCard>;
}
