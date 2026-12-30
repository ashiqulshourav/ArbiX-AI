import { OperatorTimestamp } from "../components/operator-time";
import { FuturesDataIssues } from "./FuturesCapital";
import { useEffect, useState } from "react";
import type { BinanceCatalogueInstrument } from "../../../../packages/shared-types/src/binance-catalogue";
import type { MarketIntelligence, MarketObservation } from "../../../../packages/shared-types/src/market-intelligence";
import { DEFAULT_REGIME_THRESHOLDS, type RegimeFrame, type RegimeThresholds } from "../../../../packages/shared-types/src/market-regime";
import { DEFAULT_STRUCTURE_SETTINGS, DEFAULT_SWEEP_SETTINGS, STRUCTURE_WINDOW_LIMIT, SWEEP_MAX_PENETRATION_BPS, SWEEP_MAX_VOLUME_RATIO,
  type StructureOptions, type StructureSettings } from "../../../../packages/shared-types/src/market-structure";
import { DEFAULT_INDICATOR_PERIODS, INDICATOR_PERIOD_LIMIT, type IndicatorPeriods } from "../../../../packages/shared-types/src/technical-indicators";
import { TERMINAL_INTERVALS, type TerminalInterval } from "../../../../packages/shared-types/src/terminal";
import { DEFAULT_SMC_ZONE_SETTINGS, SMC_ZONE_LIMITS, type SmcZoneSettings } from "../../../../packages/shared-types/src/smc-zones";
import { loadMarketIntelligence } from "../api";
import { ErrorState, LoadingState, SectionCard, StatusBadge } from "../components/ui";
import { CandleChart } from "./CandleChart";
import { MarketRegimePanel, useMarketEvidenceClock } from "./MarketRegimePanel";
import { LiquiditySweepPanel, MarketStructurePanel } from "./MarketStructurePanel";
import { marketSmcBands, smcLayerLabels, SmcZonePanel, type SmcLayers } from "./SmcZonePanel";
import { display, marketSourceLabel } from "./terminal-format";
import { StrategyDecisions } from "./StrategyResearch";

function label(value: MarketObservation) {
  return `${marketSourceLabel[value.source]} · ${value.freshness}`;
}

const thresholdLabels: Record<keyof RegimeThresholds, string> = {
  trendGapBps: "Trend EMA gap (bps)", trendSlopeBps: "Trend EMA slope (bps)",
  highAtrBps: "High ATR (bps)", lowAtrBps: "Low ATR (bps)", minRelativeVolume: "Trend relative volume",
};
const thresholdNames = Object.keys(thresholdLabels) as (keyof RegimeThresholds)[];
const structureLabels = { swingLeft: "Left candles", swingRight: "Right candles", breakCloses: "Consecutive break closes" } as const;
const structureNames = Object.keys(structureLabels) as (keyof StructureSettings)[];
const zoneLabels: Record<keyof SmcZoneSettings, string> = {
  minGapBps: "Minimum gap (bps)", blockLookback: "Order block lookback (bars)", equalSwingBps: "Equal swing tolerance (bps)",
  swingPairBars: "Swing-pair lookback (bars)", equilibriumBps: "Equilibrium half-width (bps of range)", zoneExpiryBars: "Zone lifetime (bars)",
};
const zoneKeys = Object.keys(zoneLabels) as (keyof SmcZoneSettings)[];
const layersList = Object.keys(smcLayerLabels) as (keyof SmcLayers)[];
const defaultLayers: SmcLayers = { structure: true, sweeps: true, "fair-value-gap": true, "order-block": true,
  liquidity: true, range: true, higher: false };

export function MarketIntelligencePanel({ instrument, onRegime }: {
  instrument: BinanceCatalogueInstrument;
  onRegime: (frame: RegimeFrame) => void;
}) {
  const [interval, setInterval] = useState<TerminalInterval>("1h");
  const [revision, setRevision] = useState(0);
  const [periods, setPeriods] = useState<IndicatorPeriods>();
  const [context, setContext] = useState<TerminalInterval>();
  const [thresholds, setThresholds] = useState<RegimeThresholds>();
  const [structureSettings, setStructureSettings] = useState<StructureOptions>();
  const [layers, setLayers] = useState<SmcLayers>(defaultLayers);
  const [thresholdError, setThresholdError] = useState<string>();
  const [result, setResult] = useState<{ key: string; value?: MarketIntelligence; error?: string; receivedAt?: number }>();
  const contextIntervals = TERMINAL_INTERVALS.slice(TERMINAL_INTERVALS.indexOf(interval) + 1);
  const contextInterval = context && contextIntervals.includes(context) ? context : undefined;
  const key = `${instrument.id}:${interval}:${revision}:${periods?.sma ?? ""}:${periods?.ema ?? ""}:${contextInterval ?? ""}:${JSON.stringify(thresholds)}:${JSON.stringify(structureSettings)}`;
  const { id, symbol, quoteAsset } = instrument;
  useEffect(() => {
    const request = new AbortController();
    loadMarketIntelligence(id, interval, AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]), periods,
      { context: contextInterval, thresholds }, structureSettings).then(
      (value) => {
        if (request.signal.aborted) return;
        setResult({ key, value, receivedAt: Date.now() });
        if (value.regime) onRegime(value.regime.primary);
      },
      (error: unknown) => { if (!request.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : "Request failed." }); },
    );
    return () => request.abort();
  }, [id, interval, key, periods, contextInterval, thresholds, structureSettings, onRegime]);
  const current = result?.key === key ? result : undefined;
  const value = current?.value;
  const structure = value?.structure;
  const higherStructure = structure?.context;
  const strategyExpiry = value?.book.observedAt == null ? null : value.book.observedAt + 15_000;
  const derivativesExpiry = value?.derivatives ? Math.min(value.derivatives.observedAt + 60_000, value.derivatives.nextFundingAt) : null;
  const now = useMarketEvidenceClock([structure, higherStructure, { expiresAt: strategyExpiry }, { expiresAt: derivativesExpiry }]);
  const derivatives = derivativesExpiry !== null && now < derivativesExpiry ? value?.derivatives : undefined;
  const structureExpired = typeof structure?.expiresAt === "number" && now >= structure.expiresAt;
  const higherExpired = typeof higherStructure?.expiresAt === "number" && now >= higherStructure.expiresAt;
  const bands = [...marketSmcBands(structureExpired ? undefined : structure, layers),
    ...marketSmcBands(!layers.higher || higherExpired ? undefined : higherStructure, layers)];
  const pct = (amount: string | null) => amount === null ? "Unavailable" : `${display(amount)}%`;
  const unit = instrument.product === "spot" ? "Spot" : "USDⓈ-M Futures";
  return <SectionCard title={`${symbol} · ${unit} intelligence`}>
    <div className="terminal-intervals" aria-label="Market timeframe">
      {TERMINAL_INTERVALS.map((frame) => <button key={frame} type="button" className="refresh-button" aria-pressed={frame === interval}
        onClick={() => setInterval(frame)}>{frame.endsWith("m") ? frame : frame.toUpperCase()}</button>)}
      <button type="button" className="refresh-button" onClick={() => setRevision((last) => last + 1)}>Refresh detail</button>
    </div>
    <form className="terminal-catalogue-filters" onSubmit={(event) => {
      event.preventDefault();
      const settings = new FormData(event.currentTarget);
      const sma = Number(settings.get("sma"));
      const ema = Number(settings.get("ema"));
      if (![sma, ema].every((period) => Number.isInteger(period) && period >= 2 && period <= INDICATOR_PERIOD_LIMIT)) return;
      if (sma === (periods?.sma ?? DEFAULT_INDICATOR_PERIODS.sma) && ema === (periods?.ema ?? DEFAULT_INDICATOR_PERIODS.ema)) return;
      setPeriods({ ...DEFAULT_INDICATOR_PERIODS, sma, ema });
    }}>
      <label>SMA period <input name="sma" type="number" min={2} max={INDICATOR_PERIOD_LIMIT} required defaultValue={DEFAULT_INDICATOR_PERIODS.sma} /></label>
      <label>EMA period <input name="ema" type="number" min={2} max={INDICATOR_PERIOD_LIMIT} required defaultValue={DEFAULT_INDICATOR_PERIODS.ema} /></label>
      <button type="submit" className="refresh-button">Apply periods</button>
    </form>
    <div className="terminal-catalogue-filters">
      <label>Higher timeframe context <select value={contextInterval ?? ""} disabled={!contextIntervals.length}
        onChange={(event) => setContext((event.target.value || undefined) as TerminalInterval | undefined)}>
        <option value="">No higher timeframe</option>
        {contextIntervals.map((frame) => <option key={frame} value={frame}>{frame.endsWith("m") ? frame : frame.toUpperCase()}</option>)}
      </select></label>
    </div>
    <details>
      <summary>Regime thresholds</summary>
      <form className="terminal-catalogue-filters" onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const threshold = (name: keyof RegimeThresholds) => Number(values.get(name)).toFixed(6);
        const next: RegimeThresholds = {
          trendGapBps: threshold("trendGapBps"), trendSlopeBps: threshold("trendSlopeBps"),
          highAtrBps: threshold("highAtrBps"), lowAtrBps: threshold("lowAtrBps"),
          minRelativeVolume: threshold("minRelativeVolume"),
        };
        if (Number(next.lowAtrBps) >= Number(next.highAtrBps)) {
          setThresholdError("Low ATR must be below high ATR.");
          return;
        }
        setThresholdError(undefined);
        if (thresholdNames.some((name) => Number(next[name]) !== Number((thresholds ?? DEFAULT_REGIME_THRESHOLDS)[name]))) setThresholds(next);
      }}>
        {thresholdNames.map((name) => <label key={name}>{thresholdLabels[name]} <input name={name} type="number"
          min={name === "lowAtrBps" ? 0 : 0.000001} max={name === "minRelativeVolume" ? 100 : 10_000}
          step="0.000001" required defaultValue={DEFAULT_REGIME_THRESHOLDS[name]} /></label>)}
        <button type="submit" className="refresh-button">Apply regime thresholds</button>
      </form>
      {thresholdError && <p role="alert">{thresholdError}</p>}
    </details>
    <details>
      <summary>Market structure settings</summary>
      <form className="terminal-catalogue-filters" onSubmit={(event) => {
        event.preventDefault();
        const settings = new FormData(event.currentTarget);
        const next = { swingLeft: Number(settings.get("swingLeft")), swingRight: Number(settings.get("swingRight")),
          breakCloses: Number(settings.get("breakCloses")) };
        if (Object.values(next).some((amount) => !Number.isInteger(amount) || amount < 1 || amount > STRUCTURE_WINDOW_LIMIT)) return;
        const minPenetrationBps = String(Number(settings.get("sweepMinBps")));
        const volumeInput = settings.get("sweepMinVolumeRatio");
        const minVolumeRatio = volumeInput ? String(Number(volumeInput)) : null;
        const current = structureSettings?.sweep ?? DEFAULT_SWEEP_SETTINGS;
        if (structureNames.some((name) => next[name] !== (structureSettings ?? DEFAULT_STRUCTURE_SETTINGS)[name]) ||
            minPenetrationBps !== current.minPenetrationBps || minVolumeRatio !== current.minVolumeRatio) {
          const sweep = minPenetrationBps !== DEFAULT_SWEEP_SETTINGS.minPenetrationBps || minVolumeRatio !== null
            ? { minPenetrationBps, minVolumeRatio } : undefined;
          setStructureSettings({ ...next, sweep, zones: structureSettings?.zones });
        }
      }}>
        {structureNames.map((name) => <label key={name}>{structureLabels[name]}
          <input name={name} type="number" min={1} max={STRUCTURE_WINDOW_LIMIT} required defaultValue={DEFAULT_STRUCTURE_SETTINGS[name]} /></label>)}
        <label>Minimum sweep penetration (bps)
          <input name="sweepMinBps" type="number" min={0} max={SWEEP_MAX_PENETRATION_BPS} step="0.000001" required
            defaultValue={DEFAULT_SWEEP_SETTINGS.minPenetrationBps} />
        </label>
        <label>Minimum sweep volume ratio
          <input name="sweepMinVolumeRatio" type="number" min="0.000001" max={SWEEP_MAX_VOLUME_RATIO} step="0.000001" placeholder="Optional" />
        </label>
        <button type="submit" className="refresh-button">Apply structure settings</button>
      </form>
    </details>
    <details>
      <summary>SMC zone settings</summary>
      <form className="terminal-catalogue-filters" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const zones = { ...DEFAULT_SMC_ZONE_SETTINGS };
        for (const key of zoneKeys) {
          const value = Number(fields.get(key));
          const [min, max] = SMC_ZONE_LIMITS[key];
          if (!Number.isInteger(value) || value < min || value > max) return;
          zones[key] = value;
        }
        if (zoneKeys.some((key) => zones[key] !== (structureSettings?.zones ?? DEFAULT_SMC_ZONE_SETTINGS)[key])) {
          setStructureSettings({ ...(structureSettings ?? DEFAULT_STRUCTURE_SETTINGS), zones });
        }
      }}>
        {zoneKeys.map((key) => <label key={key}>{zoneLabels[key]}
          <input name={key} type="number" min={SMC_ZONE_LIMITS[key][0]} max={SMC_ZONE_LIMITS[key][1]} required
            defaultValue={DEFAULT_SMC_ZONE_SETTINGS[key]} />
        </label>)}
        <button type="submit" className="refresh-button">Apply zone settings</button>
      </form>
    </details>
    {!current && <LoadingState label="Loading market intelligence" />}
    {current?.error && <ErrorState title="Market intelligence unavailable" message={current.error} />}
    {value && <>
      <FuturesDataIssues items={value.futuresDataIssues ?? []} />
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
          <div><dt>Book data</dt><dd>{label(value.book)} · <OperatorTimestamp at={value.book.observedAt} /></dd></div>
          <div><dt>Best bid / ask · {quoteAsset}</dt><dd>{display(value.book.bestBid)} / {display(value.book.bestAsk)}</dd></div>
          <div><dt>Spread · price / bps</dt><dd>{display(value.book.spread)} / {display(value.book.spreadBps)}</dd></div>
          <div><dt>Visible bid / ask depth</dt><dd>{display(value.book.bidDepth)} / {display(value.book.askDepth)} {instrument.baseAsset}</dd></div>
          <div><dt>Book imbalance</dt><dd>{display(value.book.imbalance)}</dd></div>
          <div><dt>Liquidity · base sample {display(value.book.sampleQuantity)}</dt><dd>{value.book.liquidity}</dd></div>
          <div><dt>Est. buy / sell slippage · bps</dt><dd>{display(value.book.buySlippageBps)} / {display(value.book.sellSlippageBps)}</dd></div>
        </dl>
      </div>
      {instrument.product === "usdm" && <dl className="terminal-account" aria-label="Public Futures context">
        <div><dt>Binance mark price</dt><dd>{display(derivatives?.markPrice)}</dd></div>
        <div><dt>Indicative funding rate</dt><dd>{derivatives ? `${display(derivatives.fundingRate)} decimal rate` : "Unavailable"}</dd></div>
        <div><dt>Next funding</dt><dd>{derivatives ? <OperatorTimestamp at={derivatives.nextFundingAt} /> : "Unavailable"}</dd></div>
        <div><dt>Open interest</dt><dd>{derivatives ? `${display(derivatives.openInterest)} ${instrument.baseAsset}` : "Unavailable"}</dd></div>
        <div><dt>Mark–index basis</dt><dd>{derivatives?.basisBps === undefined ? "Unavailable" : `${display(derivatives.basisBps)} bps`}</dd></div>
        <div><dt>Public Futures observation</dt><dd>{derivatives ? <OperatorTimestamp at={derivatives.observedAt} /> : "Unavailable or expired"}</dd></div>
      </dl>}
      {value.regime ? <MarketRegimePanel value={value.regime} /> : <p>Market regime · UNKNOWN · Evidence unavailable</p>}
      {structure ? <MarketStructurePanel value={structure} expired={structureExpired} /> : <p>Market structure unavailable.</p>}
      {structure?.sweeps && <LiquiditySweepPanel value={structure} expired={structureExpired} />}
      {structure?.zones && <SmcZonePanel value={structure} expired={structureExpired} />}
      {value.strategySignals && <section aria-label="Instrument strategy decisions">
        <h3>Instrument strategy decisions</h3>
        {strategyExpiry !== null && now >= strategyExpiry ? <p>Refresh detail for current strategy evidence.</p> :
          <StrategyDecisions entries={value.strategySignals} />}
      </section>}
      {higherStructure && <SmcZonePanel value={higherStructure} expired={higherExpired} higher />}
      {structure && <fieldset className="terminal-smc-layers">
        <legend>SMC chart layers</legend>
        {layersList.map((key) => <label key={key}>
          <input type="checkbox" checked={layers[key]} disabled={key === "higher" && !higherStructure}
            onChange={(event) => setLayers({ ...layers, [key]: event.target.checked })} />{smcLayerLabels[key]}
        </label>)}
      </fieldset>}
      {value.priceLevels?.length ? <ul aria-label="Confirmed price levels" className="terminal-chart-key">
        {value.priceLevels.map((level) => <li key={level.name}>{level.name} {display(level.price)} · <OperatorTimestamp at={level.confirmedAt} /></li>)}
      </ul> : null}
      <CandleChart priceLevels={value.priceLevels} structureEvents={layers.structure && !structureExpired ? structure?.events : undefined}
        sweeps={layers.sweeps && !structureExpired ? structure?.sweeps?.confirmed : undefined} bands={bands}
        now={current.receivedAt ?? Date.now()} staleSnapshot={value.series.freshness !== "fresh"} chart={{
        instrumentId: id, positionId: id, interval, candles: value.series.candles, observedAt: value.series.observedAt, overlays: [],
        source: value.series.source === "demo" ? "fixture" : value.series.source === "unavailable" ? "unavailable" : "binance",
        indicators: value.series.indicators,
      }} />
    </>}
  </SectionCard>;
}
