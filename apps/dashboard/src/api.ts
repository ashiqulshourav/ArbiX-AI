import {
  terminalInstrumentId, TERMINAL_PAGE_SIZE, TERMINAL_INTERVALS, TERMINAL_CANDLE_LIMIT, TERMINAL_FILL_MARKER_LIMIT,
  type TerminalAccountProjection, type TerminalChart, type TerminalInterval, type TerminalPaperControl, type TerminalPaperOverview,
  PAPER_EXIT_CATEGORIES, TRADING_SESSION_STATES, type BinanceReadOnlyAccountView, type BinanceAccountSnapshot, type BinanceAccountCommission,
  type BinanceAccountBracket, type BinanceConnectivityDiagnostic, type BinanceFuturesFee, type PaperOperatorPolicy,
  type PaperOperatorSettingsView, type TerminalDailyActivity, type TerminalPaperFillPage,
  type TerminalPosition, type TerminalProduct, type TerminalProjection, type TradingSessionView,
} from "../../../packages/shared-types/src/terminal";
import {
  BINANCE_CATALOGUE_PAGE_SIZE, BINANCE_CATALOGUE_REASONS, binanceInstrumentId,
  type BinanceCatalogueInstrument, type BinanceCataloguePage, type BinanceCatalogueQuery,
} from "../../../packages/shared-types/src/binance-catalogue";
import { MARKET_INTELLIGENCE_VERSION, type MarketBook, type MarketIntelligence, type MarketObservation,
  type MarketTicker } from "../../../packages/shared-types/src/market-intelligence";
import { FUTURES_CAPITAL_REASONS, FUTURES_DATA_FAILURES, FUTURES_DATA_SOURCES,
  type FuturesCapitalScreen, type FuturesDataDiagnostic } from "../../../packages/shared-types/src/futures-observation";
import { DEFAULT_INDICATOR_PERIODS, INDICATOR_PERIOD_LIMIT, type IndicatorPeriods, type TechnicalIndicators } from "../../../packages/shared-types/src/technical-indicators";
import { MARKET_REGIMES, MARKET_REGIME_VERSION, REGIME_ALIGNMENTS, REGIME_REASONS,
  type MarketRegime, type RegimeFrame, type RegimeOptions } from "../../../packages/shared-types/src/market-regime";
import { MARKET_STRUCTURE_VERSION, STRUCTURE_DIRECTIONS, STRUCTURE_STATUSES, STRUCTURE_WINDOW_LIMIT,
  type ConfirmedLiquiditySweep, type LiquiditySweeps, type MarketStructure, type MarketStructureFrame, type StructureBreak, type StructureEvent, type StructureOptions,
  type StructureSettings, type StructureSwing, type UnconfirmedLiquiditySweep } from "../../../packages/shared-types/src/market-structure";
import { DEFAULT_SMC_ZONE_SETTINGS, SMC_RANGE_LOCATIONS, SMC_ZONE_LIMITS, SMC_ZONE_STATUSES, type SmcZone,
  type SmcZoneSettings, type SmcZones } from "../../../packages/shared-types/src/smc-zones";
import { GLOBAL_NEWS_CATEGORIES, RESEARCH_SCANNER_REASON_LIMIT, RESEARCH_STRATEGIES, TRADING_DECISION_KINDS, type ResearchHomeSummary,
  type ResearchMetrics, type ResearchNewsEvent, type ResearchRun, type ResearchScannerProgress, type ResearchSignal,
  type ResearchWorkspaceView, type ShadowPosition, type ShadowResearchView, type TradingDecisionPage, type ValidationMetrics } from "../../../packages/shared-types/src/strategy-research";

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "/api").replace(/\/+$/, "");

type Decoder<T> = (value: unknown) => T;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Unexpected ${label} response shape.`);
  return value;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string") throw new Error(`Unexpected ${label} response shape.`);
  return value;
}

function requireNonEmptyString(value: unknown, label: string): string {
  const result = requireString(value, label);
  if (!result.trim()) throw new Error(`Unexpected ${label} response shape.`);
  return result;
}

function requireFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return value;
}

function requireCount(value: unknown, label: string): number {
  const result = requireFiniteNumber(value, label);
  if (!Number.isInteger(result) || result < 0) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return result;
}

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return value;
}

const DECIMAL_STRING = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE][+-]?\d+)?$/;

function requireNumericString(value: unknown, label: string): string {
  if (typeof value !== "string" || !DECIMAL_STRING.test(value)) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return value;
}

function numericStringSign(value: string): -1 | 0 | 1 {
  const match = DECIMAL_STRING.exec(value);
  if (!match) throw new Error("Cannot determine the sign of an invalid numeric string.");
  const digits = `${match[2] ?? "0"}${match[3] ?? match[4] ?? ""}`.replace(/^0+|0+$/g, "");
  if (!digits) return 0;
  return match[1] === "-" ? -1 : 1;
}

function requirePositiveNumericString(value: unknown, label: string): string {
  const result = requireNumericString(value, label);
  if (numericStringSign(result) !== 1) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return result;
}

function requireNonNegativeNumericString(value: unknown, label: string): string {
  const result = requireNumericString(value, label);
  if (numericStringSign(result) < 0) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return result;
}

function requireTimestamp(value: unknown, label: string): number {
  const timestamp = requireFiniteNumber(value, label);
  if (timestamp <= 0 || timestamp > 8.64e15) {
    throw new Error(`Unexpected ${label} response shape.`);
  }
  return timestamp;
}

function allowNull<T>(value: unknown, decode: (value: unknown, label: string) => T, label: string): T | null {
  return value === null ? null : decode(value, label);
}

function decodeFuturesFee(value: unknown): BinanceFuturesFee {
  const row = requireRecord(value, "Futures fee evidence");
  const kind = requireOneOf(row.kind, ["account-verified", "standard-estimate", "operator-estimate"] as const, "Futures fee kind");
  const symbol = requireNonEmptyString(row.symbol, "Futures fee symbol");
  if (!/^[A-Z0-9]{1,24}USDT$/.test(symbol)) throw new Error("Unexpected Futures fee symbol.");
  return { kind, symbol, source: requireNonEmptyString(row.source, "Futures fee source"),
    version: requireNonEmptyString(row.version, "Futures fee version"),
    maker: requireNonNegativeNumericString(row.maker, "maker fraction"),
    taker: requireNonNegativeNumericString(row.taker, "taker fraction"),
    ...(kind === "account-verified" && { expiresAt: requireTimestamp(row.expiresAt, "Futures account fee expiry") }) };
}

function requireOneOf<T extends string>(value: unknown, options: readonly T[], label: string): T {
  const match = options.find((option) => option === value);
  if (match === undefined) throw new Error(`Unexpected ${label}.`);
  return match;
}

export async function getApiJson<T>(
  path: string,
  decode: Decoder<T>,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<T> {
  const response = await fetcher(`${API_BASE}${path}`, {
    headers: { Accept: "application/json" },
    signal,
  });
  let value: unknown;
  try {
    value = await response.json() as unknown;
  } catch {
    throw new Error(`${path} returned invalid JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const body = isRecord(value) && typeof value.error === "string"
      ? value.error
      : `HTTP ${response.status}`;
    throw new Error(`${path}: ${body}`);
  }
  return decode(value);
}

function decodeObservation(row: Record<string, unknown>): MarketObservation {
  return {
    source: requireOneOf(row.source, ["demo", "cached", "live", "unavailable"] as const, "market data source"),
    freshness: requireOneOf(row.freshness, ["fresh", "stale", "missing", "invalid"] as const, "observation freshness"),
    observedAt: allowNull(row.observedAt, requireTimestamp, "market observation"),
  };
}

function decodeMarketTicker(value: unknown): MarketTicker {
  const row = requireRecord(value, "market ticker");
  return { ...decodeObservation(row), price: requirePositiveNumericString(row.price, "last price"),
    change24hPercent: requireNumericString(row.change24hPercent, "24-hour price change"),
    volume24hQuote: requireNonNegativeNumericString(row.volume24hQuote, "24-hour quote volume"),
    spreadBps: allowNull(row.spreadBps, requireNonNegativeNumericString, "spread basis points") };
}

function decodeTechnicalIndicators(value: unknown): TechnicalIndicators {
  const row = requireRecord(value, "technical indicators");
  const periods = requireRecord(row.periods, "indicator periods");
  const values = requireRecord(row.values, "indicator values");
  const period = (key: keyof IndicatorPeriods) => {
    const result = requireCount(periods[key], key);
    if (result < 2 || result > INDICATOR_PERIOD_LIMIT) throw new Error("Invalid indicator period.");
    return result;
  };
  const number = (key: keyof TechnicalIndicators["values"]) => allowNull(values[key], requireNonNegativeNumericString, key);
  return { ...decodeObservation(row),
    periods: { sma: period("sma"), ema: period("ema"), atr: period("atr"), rsi: period("rsi"), volume: period("volume") },
    closedThrough: allowNull(row.closedThrough, requireTimestamp, "last closed candle"),
    closedCandles: requireCount(row.closedCandles, "closed candle count"),
    expiresAt: allowNull(row.expiresAt, requireTimestamp, "indicator expiration"),
    status: requireOneOf(row.status, ["ready", "insufficient-history", "missing", "stale", "invalid"] as const, "indicator status"),
    values: { sma: number("sma"), ema: number("ema"), atr: number("atr"), rsi: number("rsi"),
      volumeAverage: number("volumeAverage"), relativeVolume: number("relativeVolume") },
  };
}

function decodeRegimeFrame(value: unknown, id: RegimeFrame["id"]): RegimeFrame {
  const row = requireRecord(value, "regime frame");
  if (row.id !== id) throw new Error("Unexpected regime instrument.");
  const evidence = allowNull(row.evidence, requireRecord, "regime evidence");
  return { ...decodeObservation(row), id, interval: requireOneOf(row.interval, TERMINAL_INTERVALS, "regime timeframe"),
    regime: requireOneOf(row.regime, MARKET_REGIMES, "market regime"), reason: requireOneOf(row.reason, REGIME_REASONS, "regime reason"),
    direction: allowNull(row.direction, (item, field) => requireOneOf(item, ["bullish", "bearish", "neutral"] as const, field), "regime direction"),
    closedThrough: allowNull(row.closedThrough, requireTimestamp, "regime candle time"),
    expiresAt: allowNull(row.expiresAt, requireTimestamp, "regime expiry"),
    evidence: evidence && { closedPrice: requirePositiveNumericString(evidence.closedPrice, "regime close"),
      sma: requirePositiveNumericString(evidence.sma, "regime SMA"), ema: requirePositiveNumericString(evidence.ema, "regime EMA"),
      previousEma: requirePositiveNumericString(evidence.previousEma, "prior EMA"),
      emaGapBps: requireNumericString(evidence.emaGapBps, "EMA/SMA gap"), emaSlopeBps: requireNumericString(evidence.emaSlopeBps, "EMA slope"),
      atrBps: requireNonNegativeNumericString(evidence.atrBps, "ATR relative to price"),
      relativeVolume: requireNonNegativeNumericString(evidence.relativeVolume, "regime relative volume"),
      emaDirection: requireOneOf(evidence.emaDirection, ["up", "down", "flat"] as const, "EMA direction") },
  };
}

function decodeMarketRegime(value: unknown, id: RegimeFrame["id"], interval: TerminalInterval): MarketRegime {
  const row = requireRecord(value, "regime projection");
  if (row.version !== MARKET_REGIME_VERSION) throw new Error("Unknown market regime version.");
  const limits = requireRecord(row.thresholds, "regime thresholds");
  const primary = decodeRegimeFrame(row.primary, id);
  const context = allowNull(row.context, (item) => decodeRegimeFrame(item, id), "regime context");
  if (primary.interval !== interval || context && TERMINAL_INTERVALS.indexOf(context.interval) <= TERMINAL_INTERVALS.indexOf(interval)) {
    throw new Error("Unexpected regime timeframe.");
  }
  return { version: MARKET_REGIME_VERSION, primary, context, alignment: requireOneOf(row.alignment, REGIME_ALIGNMENTS, "regime alignment"),
    thresholds: { trendGapBps: requirePositiveNumericString(limits.trendGapBps, "trend gap threshold"),
      trendSlopeBps: requirePositiveNumericString(limits.trendSlopeBps, "trend slope threshold"),
      highAtrBps: requirePositiveNumericString(limits.highAtrBps, "high ATR threshold"),
      lowAtrBps: requireNonNegativeNumericString(limits.lowAtrBps, "low ATR threshold"),
      minRelativeVolume: requirePositiveNumericString(limits.minRelativeVolume, "relative volume threshold") },
  };
}

function decodeCandle(value: unknown) {
  const bar = requireRecord(value, "candle");
  return { time: requireTimestamp(bar.time, "candle time"), open: requirePositiveNumericString(bar.open, "open"),
    high: requirePositiveNumericString(bar.high, "high"), low: requirePositiveNumericString(bar.low, "low"),
    close: requirePositiveNumericString(bar.close, "close"), closeTime: requireTimestamp(bar.closeTime, "candle close time"),
    volume: requireNonNegativeNumericString(bar.volume, "candle volume") };
}

function decodeSwing(row: Record<string, unknown>, observedAt: number): StructureSwing {
  const eventTime = requireTimestamp(row.eventTime, "swing time");
  const confirmedAt = requireTimestamp(row.confirmedAt, "swing confirmation time");
  if (row.status !== "confirmed" || eventTime >= confirmedAt || confirmedAt > observedAt) throw new Error("Unexpected swing timing.");
  return { kind: requireOneOf(row.kind, ["SWING_HIGH", "SWING_LOW"] as const, "swing kind"), status: "confirmed",
    eventTime, confirmedAt, price: requirePositiveNumericString(row.price, "swing price") };
}

function decodeBreak(row: Record<string, unknown>, observedAt: number) {
  const eventTime = requireTimestamp(row.eventTime, "break time");
  const reference = decodeSwing(requireRecord(row.reference, "break reference"), observedAt);
  if (eventTime < reference.confirmedAt || eventTime >= observedAt) throw new Error("Unexpected break timing.");
  return { eventTime, reference, kind: requireOneOf(row.kind, ["BOS", "CHOCH"] as const, "break kind"),
    direction: requireOneOf(row.direction, ["bullish", "bearish"] as const, "break direction"),
    priorDirection: requireOneOf(row.priorDirection, STRUCTURE_DIRECTIONS, "prior structure direction"),
    price: requirePositiveNumericString(row.price, "breaking close"), closedCount: requireCount(row.closedCount, "break closes") };
}

function decodeConfirmedBreak(row: Record<string, unknown>, observedAt: number, breakCloses: number): StructureBreak {
  const evidence = decodeBreak(row, observedAt);
  const confirmedAt = requireTimestamp(row.confirmedAt, "break confirmation time");
  if (row.status !== "confirmed" || confirmedAt <= evidence.eventTime || confirmedAt > observedAt ||
      evidence.closedCount !== breakCloses) throw new Error("Unexpected confirmed break.");
  return { ...evidence, status: "confirmed", confirmedAt };
}

function decodeSweep(row: Record<string, unknown>, observedAt: number) {
  const side = requireOneOf(row.side, ["upper", "lower"] as const, "sweep side");
  const eventTime = requireTimestamp(row.eventTime, "sweep candle time");
  const evaluatedAt = requireTimestamp(row.evaluatedAt, "sweep evaluation time");
  const reference = decodeSwing(requireRecord(row.reference, "swept swing"), observedAt);
  const volume = requireRecord(row.volume, "sweep volume");
  const samples = requireCount(volume.samples, "sweep volume samples");
  if (reference.kind !== (side === "upper" ? "SWING_HIGH" : "SWING_LOW") || reference.confirmedAt > eventTime ||
      eventTime >= evaluatedAt || evaluatedAt > observedAt || samples < 1 || samples > DEFAULT_INDICATOR_PERIODS.volume) {
    throw new Error("Unexpected sweep evidence.");
  }
  return { side, eventTime, evaluatedAt, reference, wickPrice: requirePositiveNumericString(row.wickPrice, "sweep wick"),
    closePrice: requirePositiveNumericString(row.closePrice, "sweep close"),
    penetration: requirePositiveNumericString(row.penetration, "sweep penetration"),
    penetrationBps: requirePositiveNumericString(row.penetrationBps, "sweep penetration bps"),
    volume: { actual: requireNonNegativeNumericString(volume.actual, "sweep volume"),
      baseline: requireNonNegativeNumericString(volume.baseline, "sweep volume baseline"), samples,
      relative: allowNull(volume.relative, requireNonNegativeNumericString, "sweep relative volume") } };
}

function decodeLiquiditySweeps(value: unknown, observedAt: number): LiquiditySweeps {
  const row = requireRecord(value, "liquidity sweeps");
  if (!Array.isArray(row.confirmed) || !Array.isArray(row.candidates) ||
      row.confirmed.length + row.candidates.length > 2 * TERMINAL_CANDLE_LIMIT) throw new Error("Invalid liquidity sweep response.");
  const settings = requireRecord(row.settings, "sweep settings");
  return { settings: { minPenetrationBps: requireNonNegativeNumericString(settings.minPenetrationBps, "minimum penetration bps"),
    minVolumeRatio: allowNull(settings.minVolumeRatio, requirePositiveNumericString, "minimum sweep volume ratio") },
  confirmed: row.confirmed.map((item): ConfirmedLiquiditySweep => {
    const sweep = requireRecord(item, "confirmed sweep");
    const evidence = decodeSweep(sweep, observedAt);
    if (sweep.status !== "confirmed" || sweep.confirmedAt !== evidence.evaluatedAt) throw new Error("Unexpected sweep confirmation.");
    return { ...evidence, status: "confirmed", confirmedAt: evidence.evaluatedAt };
  }),
  candidates: row.candidates.map((item): UnconfirmedLiquiditySweep => {
    const sweep = requireRecord(item, "sweep candidate");
    const evidence = decodeSweep(sweep, observedAt);
    if (sweep.status === "provisional" && sweep.reason === "volume-unavailable") {
      return { ...evidence, status: "provisional", reason: "volume-unavailable" };
    }
    if (sweep.status === "rejected") {
      return { ...evidence, status: "rejected", reason: requireOneOf(sweep.reason,
        ["penetration-below-minimum", "volume-below-minimum"] as const, "sweep rejection") };
    }
    throw new Error("Unexpected sweep candidate status.");
  }) };
}

function decodeZone(value: unknown, observedAt: number, breakCloses: number): SmcZone {
  const row = requireRecord(value, "SMC zone");
  const eventTime = requireTimestamp(row.eventTime, "zone event time");
  const confirmedAt = requireTimestamp(row.confirmedAt, "zone confirmation time");
  const status = requireOneOf(row.status, SMC_ZONE_STATUSES, "zone status");
  const mitigatedAt = allowNull(row.mitigatedAt, requireTimestamp, "zone mitigation time");
  const endedAt = allowNull(row.endedAt, requireTimestamp, "zone terminal time");
  if (eventTime >= confirmedAt || confirmedAt > observedAt ||
      mitigatedAt !== null && (mitigatedAt <= confirmedAt || mitigatedAt > observedAt) ||
      endedAt !== null && (endedAt <= (mitigatedAt ?? confirmedAt) || endedAt > observedAt) ||
      (endedAt !== null) !== (status === "invalidated" || status === "expired") ||
      status === "active" && mitigatedAt !== null || status === "mitigated" && mitigatedAt === null) {
    throw new Error("Unexpected SMC zone timing.");
  }
  const base = { id: requireNonEmptyString(row.id, "zone ID"), eventTime, confirmedAt, status, mitigatedAt, endedAt,
    lower: requirePositiveNumericString(row.lower, "zone lower bound"), upper: requirePositiveNumericString(row.upper, "zone upper bound") };
  if (row.kind === "liquidity") {
    const side = requireOneOf(row.side, ["upper", "lower"] as const, "liquidity side");
    const firstSwing = decodeSwing(requireRecord(row.firstSwing, "first equal swing"), observedAt);
    const secondSwing = decodeSwing(requireRecord(row.secondSwing, "second equal swing"), observedAt);
    if (firstSwing.kind !== (side === "upper" ? "SWING_HIGH" : "SWING_LOW") || firstSwing.kind !== secondSwing.kind ||
        firstSwing.confirmedAt >= secondSwing.confirmedAt || secondSwing.eventTime !== eventTime || secondSwing.confirmedAt !== confirmedAt) {
      throw new Error("Unexpected equal swing evidence.");
    }
    return { ...base, kind: "liquidity", side, firstSwing, secondSwing,
      differenceBps: requireNonNegativeNumericString(row.differenceBps, "swing difference") };
  }
  const side = requireOneOf(row.side, ["bullish", "bearish"] as const, "zone side");
  if (row.kind === "order-block") {
    const signal = decodeConfirmedBreak(requireRecord(row.break, "order block break"), observedAt, breakCloses);
    if (signal.direction !== side || eventTime < signal.reference.confirmedAt || signal.eventTime <= eventTime ||
        signal.confirmedAt !== confirmedAt) throw new Error("Unexpected order block evidence.");
    return { ...base, kind: "order-block", side, break: signal };
  }
  if (row.kind !== "fair-value-gap") throw new Error("Unexpected SMC zone kind.");
  const firstCandle = requireTimestamp(row.firstCandle, "first gap candle");
  const middleCandle = requireTimestamp(row.middleCandle, "middle gap candle");
  if (firstCandle >= middleCandle || middleCandle >= eventTime) throw new Error("Unexpected gap evidence.");
  return { ...base, kind: "fair-value-gap", side, firstCandle, middleCandle, gapBps: requirePositiveNumericString(row.gapBps, "gap width") };
}

function decodeSmcZones(value: unknown, observedAt: number, breakCloses: number): SmcZones {
  const row = requireRecord(value, "SMC zones");
  if (!Array.isArray(row.zones) || row.zones.length > 4 * TERMINAL_CANDLE_LIMIT) throw new Error("Invalid SMC zones response.");
  const input = requireRecord(row.settings, "SMC zone settings");
  const settings = { ...DEFAULT_SMC_ZONE_SETTINGS };
  for (const key of Object.keys(settings) as (keyof SmcZoneSettings)[]) {
    const count = requireCount(input[key], key);
    const [min, max] = SMC_ZONE_LIMITS[key];
    if (count < min || count > max) throw new Error("Unexpected SMC zone settings.");
    settings[key] = count;
  }
  const range = allowNull(row.range, requireRecord, "SMC dealing range");
  if (range === null) return { settings, zones: row.zones.map((item) => decodeZone(item, observedAt, breakCloses)), range };
  const lowerSwing = decodeSwing(requireRecord(range.lowerSwing, "range swing low"), observedAt);
  const upperSwing = decodeSwing(requireRecord(range.upperSwing, "range swing high"), observedAt);
  const eventTime = requireTimestamp(range.eventTime, "range event time");
  const confirmedAt = requireTimestamp(range.confirmedAt, "range confirmation time");
  const endedAt = allowNull(range.endedAt, requireTimestamp, "range terminal time");
  const status = requireOneOf(range.status, ["active", "invalidated", "expired"] as const, "range status");
  if (lowerSwing.kind !== "SWING_LOW" || upperSwing.kind !== "SWING_HIGH" ||
      eventTime !== Math.max(lowerSwing.eventTime, upperSwing.eventTime) ||
      confirmedAt !== Math.max(lowerSwing.confirmedAt, upperSwing.confirmedAt) ||
      endedAt !== null && (endedAt < confirmedAt || endedAt > observedAt) ||
      (endedAt === null) !== (status === "active")) throw new Error("Unexpected range evidence.");
  return { settings, zones: row.zones.map((item) => decodeZone(item, observedAt, breakCloses)),
    range: { lowerSwing, upperSwing, eventTime, confirmedAt, endedAt, status,
      midpoint: requirePositiveNumericString(range.midpoint, "range midpoint"),
      equilibriumLow: requirePositiveNumericString(range.equilibriumLow, "equilibrium lower bound"),
      equilibriumHigh: requirePositiveNumericString(range.equilibriumHigh, "equilibrium upper bound"),
      location: requireOneOf(range.location, SMC_RANGE_LOCATIONS, "range location") } };
}

function decodeStructureFrame(value: unknown, id: MarketStructure["id"], interval: TerminalInterval): MarketStructureFrame {
  const row = requireRecord(value, "market structure");
  if (row.version !== MARKET_STRUCTURE_VERSION || row.id !== id || row.interval !== interval ||
      !Array.isArray(row.events) || row.events.length > 3 * TERMINAL_CANDLE_LIMIT ||
      !Array.isArray(row.pending) || row.pending.length > 2) throw new Error("Invalid market structure response.");
  const settings = requireRecord(row.settings, "structure settings");
  const setting = (field: keyof StructureSettings) => {
    const number = requireCount(settings[field], field);
    if (number < 1 || number > STRUCTURE_WINDOW_LIMIT) throw new Error("Unexpected structure settings.");
    return number;
  };
  const observation = decodeObservation(row);
  const observedAt = observation.observedAt ?? 0;
  const breakCloses = setting("breakCloses");
  return { ...observation, version: MARKET_STRUCTURE_VERSION, id, interval,
    settings: { swingLeft: setting("swingLeft"), swingRight: setting("swingRight"), breakCloses },
    status: requireOneOf(row.status, STRUCTURE_STATUSES, "structure status"),
    direction: allowNull(row.direction, (item, label) => requireOneOf(item, STRUCTURE_DIRECTIONS, label), "structure direction"),
    closedThrough: allowNull(row.closedThrough, requireTimestamp, "structure candle time"),
    expiresAt: allowNull(row.expiresAt, requireTimestamp, "structure expiry"),
    ...(row.sweeps === undefined ? {} : { sweeps: decodeLiquiditySweeps(row.sweeps, observedAt) }),
    ...(row.zones === undefined ? {} : { zones: decodeSmcZones(row.zones, observedAt, breakCloses) }),
    events: row.events.map((item): StructureEvent => {
      const event = requireRecord(item, "structure event");
      if (event.kind === "SWING_HIGH" || event.kind === "SWING_LOW") return decodeSwing(event, observedAt);
      return decodeConfirmedBreak(event, observedAt, breakCloses);
    }),
    pending: row.pending.map((item) => {
      const event = requireRecord(item, "pending structure event");
      const evidence = decodeBreak(event, observedAt);
      if (event.status !== "unconfirmed" || event.confirmedAt !== null || evidence.closedCount < 1 ||
          evidence.closedCount >= breakCloses) throw new Error("Unexpected pending break.");
      return { ...evidence, status: "unconfirmed", confirmedAt: null };
    }),
  };
}

function decodeMarketStructure(value: unknown, id: MarketStructure["id"], interval: TerminalInterval): MarketStructure {
  const frame = decodeStructureFrame(value, id, interval);
  const context = requireRecord(value, "market structure").context;
  if (context === undefined) return frame;
  const higher = requireOneOf(requireRecord(context, "SMC context").interval, TERMINAL_INTERVALS, "SMC context timeframe");
  if (TERMINAL_INTERVALS.indexOf(higher) <= TERMINAL_INTERVALS.indexOf(interval)) throw new Error("Unexpected SMC context timeframe.");
  return { ...frame, context: decodeStructureFrame(context, id, higher) };
}

function decodeMarketBook(value: unknown): MarketBook {
  const row = requireRecord(value, "market book");
  const number = (field: keyof MarketBook) => allowNull(row[field], requireNumericString, field);
  return { ...decodeObservation(row), bestBid: number("bestBid"), bestAsk: number("bestAsk"), spread: number("spread"),
    spreadBps: number("spreadBps"), bidDepth: number("bidDepth"), askDepth: number("askDepth"), imbalance: number("imbalance"),
    sampleQuantity: number("sampleQuantity"), buySlippageBps: number("buySlippageBps"), sellSlippageBps: number("sellSlippageBps"),
    liquidity: requireOneOf(row.liquidity, ["sufficient", "insufficient", "unavailable"] as const, "market liquidity") };
}

function researchList(value: unknown, maximum: number): unknown[] {
  if (!Array.isArray(value) || value.length > maximum) throw new Error("Invalid research list.");
  return value;
}

function researchInstrument(value: unknown) {
  const id = requireString(value, "research instrument");
  const [, product, symbol] = id.split(":");
  const normalized = binanceInstrumentId(requireOneOf(product, ["spot", "usdm"] as const, "research product"), symbol ?? "");
  if (id !== normalized) throw new Error("Invalid research instrument.");
  return normalized;
}

function decodeResearchSignal(value: unknown): ResearchSignal {
  const row = requireRecord(value, "strategy signal");
  const number = (key: string) => allowNull(row[key], requireNumericString, key);
  const analysis = row.analysis === undefined ? null : requireRecord(row.analysis, "decision analysis");
  const economics = analysis ? allowNull(analysis.economics, requireRecord, "scenario economics") : null;
  return { instrumentId: researchInstrument(row.instrumentId), interval: requireOneOf(row.interval, TERMINAL_INTERVALS, "signal timeframe"),
    strategyId: requireOneOf(row.strategyId, RESEARCH_STRATEGIES, "strategy"), version: requireNonEmptyString(row.version, "version"),
    at: requireTimestamp(row.at, "evaluation time"), confirmedAt: allowNull(row.confirmedAt, requireTimestamp, "confirmation time"),
    side: allowNull(row.side, (item, label) => requireOneOf(item, ["BUY", "SELL", "LONG", "SHORT"] as const, label), "signal side"),
    entry: number("entry"), stop: number("stop"), target: number("target"), expectedNet: number("expectedNet"), rank: number("rank"),
    decision: requireOneOf(row.decision, ["conditional", "abstain"] as const, "decision"), reason: requireString(row.reason, "reason"),
    ...(row.expiresAt !== undefined && { expiresAt: requireTimestamp(row.expiresAt, "signal expiry") }),
    ...(analysis && { analysis: {
      source: requireOneOf(analysis.source, ["demo", "recorded", "unavailable"] as const, "scenario provenance"),
      support: allowNull(analysis.support, requirePositiveNumericString, "support"),
      resistance: allowNull(analysis.resistance, requirePositiveNumericString, "resistance"),
      higherTimeframe: requireString(analysis.higherTimeframe, "higher-timeframe evidence"),
      structure: researchList(analysis.structure, 8).map((item) => requireString(item, "market structure evidence")),
      scenarios: researchList(analysis.scenarios, 2).map((item) => {
        const scenario = requireRecord(item, "directional scenario");
        return { side: requireOneOf(scenario.side, ["BUY", "SELL", "LONG", "SHORT"] as const, "direction"),
          state: requireOneOf(scenario.state, ["conditional", "wait", "inventory-only"] as const, "directional state"),
          reason: requireString(scenario.reason, "directional reason") };
      }), economics: economics && {
        quantity: requirePositiveNumericString(economics.quantity, "modeled quantity"),
        targetNet: requireNumericString(economics.targetNet, "modeled target net"),
        stopRisk: requireNonNegativeNumericString(economics.stopRisk, "modeled stop loss"),
        rewardToRisk: allowNull(economics.rewardToRisk, requireNumericString, "reward to risk"),
        feeSource: requireNonEmptyString(economics.feeSource, "fee source"),
        adverseFunding: requireNonNegativeNumericString(economics.adverseFunding, "adverse funding"),
        ...(economics.futuresFee !== undefined && { futuresFee: decodeFuturesFee(economics.futuresFee) }),
      },
    } }),
    context: researchList(row.context, 10).map((item) => requireString(item, "supporting evidence")) };
}

function decodeNewsEvent(value: unknown): ResearchNewsEvent {
  const row = requireRecord(value, "attributed news event");
  const url = new URL(requireString(row.url, "publisher URL"));
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid publisher URL.");
  const provenance = row.provenance === undefined ? null : requireRecord(row.provenance, "news provenance");
  return { id: requireNonEmptyString(row.id, "news identity"), title: requireNonEmptyString(row.title, "news headline"),
    url: url.href, source: requireNonEmptyString(row.source, "news source"),
    kind: requireOneOf(row.kind, ["announcement", "news", "statement"] as const, "news kind"),
    speaker: allowNull(row.speaker, requireString, "speaker"),
    publishedAt: requireTimestamp(row.publishedAt, "published time"), availableAt: requireTimestamp(row.availableAt, "verified time"),
    instruments: researchList(row.instruments, 32).map(researchInstrument),
    relevance: requireOneOf(row.relevance, ["direct", "market-wide"] as const, "news relevance"),
    sentiment: allowNull(row.sentiment, (item, label) => requireOneOf(item, ["positive", "negative", "neutral", "mixed"] as const, label), "sentiment"),
    uncertainty: requireOneOf(row.uncertainty, ["low", "medium", "high", "unknown"] as const, "uncertainty"),
    ...(provenance && { provenance: {
      category: requireOneOf(provenance.category, GLOBAL_NEWS_CATEGORIES, "source category"),
      authenticity: requireOneOf(provenance.authenticity, ["first-party", "publisher-report", "reviewed-receipt"] as const, "source authenticity"),
      confidence: requireOneOf(provenance.confidence, ["source-attributed", "manually-reviewed"] as const, "attribution confidence"),
      reference: requireNonEmptyString(provenance.reference, "source reference"),
      likelyImpact: allowNull(provenance.likelyImpact, requireString, "likely impact"),
    } }),
    ...(row.reactions !== undefined && { reactions: researchList(row.reactions, 16).map((item) => {
      const sample = requireRecord(item, "observed market reaction");
      const minutes = ([1, 5, 15, 60] as const).find((value) => value === sample.minutes);
      if (sample.minutes !== undefined && minutes === undefined) throw new Error("Unexpected news reaction window.");
      return { instrumentId: researchInstrument(sample.instrumentId), beforeAt: requireTimestamp(sample.beforeAt, "before time"),
        throughAt: requireTimestamp(sample.throughAt, "through time"), sampledAt: requireTimestamp(sample.sampledAt, "observed time"),
        returnBps: requireNumericString(sample.returnBps, "observed market return"),
        ...(minutes !== undefined && { minutes }),
        ...(sample.volumeChangePercent !== undefined && { volumeChangePercent: allowNull(sample.volumeChangePercent, requireNumericString, "relative volume") }),
        ...(sample.realizedVolatilityBps !== undefined && { realizedVolatilityBps: requireNonNegativeNumericString(sample.realizedVolatilityBps, "realized volatility") }) };
    }) }) };
}

function decodeMetrics(value: unknown): ResearchMetrics {
  const row = requireRecord(value, "replay metrics");
  const number = (key: string) => allowNull(row[key], requireNumericString, key);
  return { trades: requireCount(row.trades, "trades"), wins: requireCount(row.wins, "wins"), losses: requireCount(row.losses, "losses"),
    netPnl: requireNumericString(row.netPnl, "net performance"), fees: requireNonNegativeNumericString(row.fees, "fees"),
    funding: requireNumericString(row.funding, "funding"), winRate: number("winRate"), expectancy: number("expectancy"),
    profitFactor: number("profitFactor"), drawdown: requireNonNegativeNumericString(row.drawdown, "drawdown"),
    returnOverDrawdown: number("returnOverDrawdown"), unresolved: requireBoolean(row.unresolved, "unresolved exposure") };
}

function decodeResearchRun(value: unknown): ResearchRun {
  const row = requireRecord(value, "research run");
  return { id: requireCount(row.id, "run ID"), instrumentId: researchInstrument(row.instrumentId),
    ...(row.sessionId !== undefined && { sessionId: requireNonEmptyString(row.sessionId, "replay session identity") }),
    interval: requireOneOf(row.interval, TERMINAL_INTERVALS, "replay interval"), source: requireOneOf(row.source, ["recorded", "fixture"] as const, "dataset provenance"),
    strategyId: requireOneOf(row.strategyId, RESEARCH_STRATEGIES, "strategy"), version: requireString(row.version, "strategy version"),
    datasetId: requireNonEmptyString(row.datasetId, "dataset ID"), fingerprint: requireNonEmptyString(row.fingerprint, "dataset fingerprint"),
    ...(row.surgeThresholdsPercent !== undefined && { surgeThresholdsPercent: researchList(row.surgeThresholdsPercent, 8)
      .map((item) => requireFiniteNumber(item, "surge percentage")) }),
    ...(row.futuresFee !== undefined && { futuresFee: decodeFuturesFee(row.futuresFee) }),
    newsFingerprint: requireNonEmptyString(row.newsFingerprint, "news fingerprint"), capital: requireNonNegativeNumericString(row.capital, "replay capital"),
    trainPercent: requireCount(row.trainPercent, "training percentage"),
    state: requireOneOf(row.state, ["running", "completed", "cancelled", "failed"] as const, "replay state"),
    processed: requireCount(row.processed, "bars processed"), bars: requireCount(row.bars, "bars in replay"),
    error: allowNull(row.error, requireString, "replay issue"),
    inSample: allowNull(row.inSample, decodeMetrics, "training results"), outOfSample: allowNull(row.outOfSample, decodeMetrics, "held-out results"),
    directions: allowNull(row.directions, (value) => {
      const directions = requireRecord(value, "directional results");
      const decode = (value: unknown) => {
        const direction = requireRecord(value, "directional metrics");
        return { trades: requireCount(direction.trades, "trades"),
          expectancy: allowNull(direction.expectancy, requireNumericString, "expectancy"),
          drawdown: requireNonNegativeNumericString(direction.drawdown, "drawdown"),
          unresolved: requireBoolean(direction.unresolved, "unresolved exposure") };
      };
      return { long: decode(directions.long), short: decode(directions.short) };
    }, "directional results"),
    folds: researchList(row.folds, 3).map((item) => {
      const fold = requireRecord(item, "walk-forward fold");
      return { trainFrom: requireTimestamp(fold.trainFrom, "training begins"), testFrom: requireTimestamp(fold.testFrom, "test begins"),
        through: requireTimestamp(fold.through, "test ends"), training: decodeMetrics(fold.training), test: decodeMetrics(fold.test) };
    }),
    curve: researchList(row.curve, 120).map((item) => {
      const point = requireRecord(item, "replay equity");
      return { at: requireTimestamp(point.at, "equity observation time"), equity: allowNull(point.equity, requireNumericString, "equity") };
    }) };
}

function decodeValidation(value: unknown): NonNullable<ResearchWorkspaceView["validation"]> {
  const root = requireRecord(value, "strategy validation");
  if (root.reason !== undefined) return { reason: requireString(root.reason, "validation status") };
  const progress = (value: unknown) => {
    const row = requireRecord(value, "validation progress");
    const planned = requireCount(row.planned, "planned samples");
    const complete = requireCount(row.complete, "completed samples");
    if (complete > planned) throw new Error("Invalid validation progress.");
    return { planned, complete };
  };
  const metrics = (value: unknown): ValidationMetrics => {
    const row = requireRecord(value, "validation metrics");
    return { windows: requireCount(row.windows, "evaluated windows"), closed: requireCount(row.closed, "closed trades"),
      net: requireNumericString(row.net, "net P&L"), expectancy: allowNull(row.expectancy, requireNumericString, "net expectancy"),
      worstDrawdown: allowNull(row.worstDrawdown, requireNumericString, "worst sampled drawdown"),
      unresolved: requireCount(row.unresolved, "unresolved windows") };
  };
  return { asOf: requireTimestamp(root.asOf, "validation snapshot time"), windows: progress(root.windows),
    shadowSessions: progress(root.shadowSessions), rows: researchList(root.rows, 48).map((value) => {
      const row = requireRecord(value, "strategy validation row");
      const reviewed = row.reviewedPaper === undefined ? undefined : requireRecord(row.reviewedPaper, "reviewed paper");
      return { instrumentId: researchInstrument(row.instrumentId), strategyId: requireOneOf(row.strategyId, RESEARCH_STRATEGIES, "strategy"),
        heldOut: metrics(row.heldOut), shadow: metrics(row.shadow),
        priorityScore: allowNull(row.priorityScore, requireNumericString, "research priority"),
        approval: requireOneOf(row.approval, ["unapproved", "expired", "reviewed", "unavailable"] as const, "operator review"),
        catalogueEligible: requireBoolean(row.catalogueEligible, "catalogue eligibility"),
        ...(reviewed && { reviewedPaper: { closed: requireCount(reviewed.closed, "reviewed paper closes"),
          net: allowNull(reviewed.net, requireNumericString, "reviewed paper net") } }) };
    }) };
}

function decodeResearch(value: unknown): ResearchWorkspaceView {
  const row = requireRecord(value, "research workspace");
  const news = requireRecord(row.news, "news");
  const screen = allowNull(row.screen, requireRecord, "market screen");
  return { interactive: requireBoolean(row.interactive, "research controls"),
    strategies: researchList(row.strategies, RESEARCH_STRATEGIES.length).map((item) => {
      const candidate = requireRecord(item, "strategy definition");
      return { id: requireOneOf(candidate.id, RESEARCH_STRATEGIES, "strategy"), version: requireString(candidate.version, "version"),
        label: requireString(candidate.label, "strategy name"), entryRule: requireString(candidate.entryRule, "entry rule"),
        continuationRule: requireString(candidate.continuationRule, "continuation rule"), stopBps: requireCount(candidate.stopBps, "stop distance"),
        targetBps: requireCount(candidate.targetBps, "target distance"), maxBars: requireCount(candidate.maxBars, "holding limit"),
        ...(candidate.researchOnly !== undefined && { researchOnly: requireBoolean(candidate.researchOnly, "research-only strategy") }) };
    }),
    news: { sources: researchList(news.sources, 32).map((item) => {
      const source = requireRecord(item, "news source");
      return { id: requireNonEmptyString(source.id, "publisher"), status: requireOneOf(source.status, ["available", "unavailable"] as const, "source status"),
        reason: allowNull(source.reason, requireString, "source status reason"),
        ...(source.category !== undefined && { category: requireOneOf(source.category, GLOBAL_NEWS_CATEGORIES, "source category") }),
        ...(source.publisher !== undefined && { publisher: requireNonEmptyString(source.publisher, "publisher name") }),
        ...(source.checkedAt !== undefined && { checkedAt: requireTimestamp(source.checkedAt, "source check time") }) };
    }), events: researchList(news.events, 25).map(decodeNewsEvent) },
    screen: screen && { eligible: requireCount(screen.eligible, "eligible instruments"), checked: requireCount(screen.checked, "checked instruments"),
      detailed: requireCount(screen.detailed, "detailed instruments"), asOf: requireTimestamp(screen.asOf, "screen time"),
      signals: researchList(screen.signals, 6 * RESEARCH_STRATEGIES.length).map(decodeResearchSignal) },
    run: allowNull(row.run, decodeResearchRun, "replay run"), comparisons: researchList(row.comparisons, 12).map(decodeResearchRun),
    ...(row.validation !== undefined && { validation: decodeValidation(row.validation) }),
    ...(row.shadow !== undefined && { shadow: decodeShadow(row.shadow) }),
    ...(row.patternShadow !== undefined && { patternShadow: decodePatternShadow(row.patternShadow) }),
    datasets: researchList(row.datasets, 12).map((item) => {
      const data = requireRecord(item, "replay dataset");
      return { id: requireNonEmptyString(data.id, "dataset ID"), instrumentId: researchInstrument(data.instrumentId),
        interval: requireOneOf(data.interval, TERMINAL_INTERVALS, "dataset interval"), bars: requireCount(data.bars, "bars"),
        source: requireOneOf(data.source, ["recorded", "fixture"] as const, "dataset provenance"),
        trainPercent: requireCount(data.trainPercent, "predeclared training percentage") };
    }) };
}

function decodePatternShadow(value: unknown): NonNullable<ResearchWorkspaceView["patternShadow"]> {
  const row = requireRecord(value, "pattern shadow");
  return { state: requireOneOf(row.state, ["stopped", "running", "failed"] as const, "pattern shadow state"),
    id: allowNull(row.id, requireNonEmptyString, "pattern shadow identity"), observations: requireCount(row.observations, "observations"),
    issue: allowNull(row.issue, requireString, "pattern shadow status"), sides: researchList(row.sides, 3).map((item) => {
      const side = requireRecord(item, "pattern shadow side");
      return { side: requireOneOf(side.side, ["BUY", "LONG", "SHORT"] as const, "pattern shadow direction"),
        baseline: requireCount(side.baseline, "baseline candidates"), assisted: requireCount(side.assisted, "assisted candidates"),
        withSupport: requireCount(side.withSupport, "supported candidates"), baselineCloses: requireCount(side.baselineCloses, "baseline closes"),
        assistedCloses: requireCount(side.assistedCloses, "assisted closes"),
        baselineExpectancy: allowNull(side.baselineExpectancy, requireNumericString, "baseline net expectancy"),
        assistedExpectancy: allowNull(side.assistedExpectancy, requireNumericString, "assisted net expectancy") };
    }) };
}

function decodeShadowPosition(value: unknown): ShadowPosition {
  const row = requireRecord(value, "shadow position");
  return { id: requireNonEmptyString(row.id, "shadow chart id"), instrumentId: researchInstrument(row.instrumentId),
    strategyId: requireOneOf(row.strategyId, RESEARCH_STRATEGIES, "shadow strategy"), entry: requirePositiveNumericString(row.entry, "shadow entry"),
    enteredAt: requireTimestamp(row.enteredAt, "shadow entry time"), entryReason: requireString(row.entryReason, "shadow entry reason"),
    quantity: requirePositiveNumericString(row.quantity, "shadow quantity"), mark: allowNull(row.mark, requirePositiveNumericString, "sampled bid"),
    markAt: allowNull(row.markAt, requireTimestamp, "sampled bid time"), unrealized: allowNull(row.unrealized, requireNumericString, "shadow unrealized"),
    closedNet: requireNumericString(row.closedNet, "shadow closed net"), fees: requireNonNegativeNumericString(row.fees, "shadow fees"),
    drawdown: requireNonNegativeNumericString(row.drawdown, "shadow drawdown"),
    stop: requirePositiveNumericString(row.stop, "shadow stop"), target: requirePositiveNumericString(row.target, "shadow target"),
    stopDistance: allowNull(row.stopDistance, requireNumericString, "stop distance"),
    targetDistance: allowNull(row.targetDistance, requireNumericString, "target distance"), decision: requireString(row.decision, "shadow decision") };
}

function decodeShadow(value: unknown): ShadowResearchView {
  const row = requireRecord(value, "shadow research");
  return {
    ...(row.sessionId !== undefined && { sessionId: requireNonEmptyString(row.sessionId, "shadow session identity") }),
    state: requireOneOf(row.state, ["idle", "running", "stopping", "stopped", "failed"] as const, "shadow state"),
    startedAt: allowNull(row.startedAt, requireTimestamp, "shadow start time"),
    endsAt: allowNull(row.endsAt, requireTimestamp, "shadow end time"),
    attempts: requireCount(row.attempts, "shadow attempts"), saved: requireCount(row.saved, "saved observations"),
    message: allowNull(row.message, requireString, "shadow status message"),
    instruments: researchList(row.instruments, 3).map((value) => {
      const item = requireRecord(value, "shadow instrument");
      return { symbol: requireNonEmptyString(item.symbol, "shadow symbol"), reason: allowNull(item.reason, requireString, "sample status") };
    }),
    results: researchList(row.results, 48).map((value) => {
      const item = requireRecord(value, "shadow strategy result");
      const progress = item.progress === undefined ? undefined : requireRecord(item.progress, "shadow validation progress");
      return { instrumentId: researchInstrument(item.instrumentId), strategyId: requireOneOf(item.strategyId, RESEARCH_STRATEGIES, "shadow strategy"),
        samples: requireCount(item.samples, "saved samples"), closed: requireCount(item.closed, "closed trades"),
        net: requireNumericString(item.net, "closed P&L"), drawdown: requireNumericString(item.drawdown, "sampled drawdown"),
        open: requireBoolean(item.open, "open shadow position"),
        approval: requireOneOf(item.approval, ["unapproved", "expired", "reviewed", "unavailable"] as const, "operator review"),
        evidenceReady: requireBoolean(item.evidenceReady, "research sample status"),
        ...(item.fees !== undefined && { fees: requireNonNegativeNumericString(item.fees, "shadow trading fees") }),
        ...(item.latest !== undefined && { latest: decodeResearchSignal(item.latest) }),
        ...(item.decision !== undefined && { decision: requireString(item.decision, "shadow decision") }),
        ...(item.position !== undefined && { position: decodeShadowPosition(item.position) }),
        ...(progress && { progress: {
          historicClosed: requireCount(progress.historicClosed, "held-out closes"),
          historicNet: allowNull(progress.historicNet, requireNumericString, "held-out net"),
          shadowClosed: requireCount(progress.shadowClosed, "shadow closes"), shadowNet: requireNumericString(progress.shadowNet, "shadow net"),
          reviewedClosed: requireCount(progress.reviewedClosed, "reviewed forward paper closes"),
          reviewedNet: allowNull(progress.reviewedNet, requireNumericString, "reviewed forward paper net"),
          catalogueEligible: requireBoolean(progress.catalogueEligible, "execution catalogue eligibility"),
          overlappingShadow: requireBoolean(progress.overlappingShadow, "shadow scope overlap"),
        } }),
      };
    }),
  };
}

function decodeResearchScanner(value: unknown): ResearchScannerProgress {
  const row = requireRecord(value, "research scanner");
  const pass = allowNull(row.pass, requireRecord, "catalogue pass");
  const timestamp = (key: string) => allowNull(row[key], requireTimestamp, key);
  return { pass: pass && { screened: requireCount(pass.screened, "screened instruments"), eligible: requireCount(pass.eligible, "eligible instruments") },
    cycleStartedAt: timestamp("cycleStartedAt"), lastCycleAt: timestamp("lastCycleAt"),
    lastErrorAt: timestamp("lastErrorAt"), lastAnalysisAt: timestamp("lastAnalysisAt"),
    unavailableDetails: requireCount(row.unavailableDetails, "unavailable detailed observations"),
    strategies: researchList(row.strategies, RESEARCH_STRATEGIES.length).map((item) => {
      const strategy = requireRecord(item, "scanner strategy");
      const latest = allowNull(strategy.latest, requireRecord, "latest strategy decision");
      return { id: requireOneOf(strategy.id, RESEARCH_STRATEGIES, "strategy"),
        evaluated: requireCount(strategy.evaluated, "evaluations"), conditional: requireCount(strategy.conditional, "conditional setups"),
        latest: latest && { instrumentId: researchInstrument(latest.instrumentId),
          interval: requireOneOf(latest.interval, TERMINAL_INTERVALS, "decision timeframe"), at: requireTimestamp(latest.at, "decision time"),
          decision: requireOneOf(latest.decision, ["conditional", "abstain"] as const, "decision"), reason: requireString(latest.reason, "decision reason") } };
    }),
    abstentions: researchList(row.abstentions, RESEARCH_SCANNER_REASON_LIMIT).map((item) => {
      const reason = requireRecord(item, "scanner abstention");
      return { reason: requireString(reason.reason, "abstention reason"), count: requireCount(reason.count, "abstentions") };
    }),
    otherAbstentions: requireCount(row.otherAbstentions, "other abstentions") };
}

function decodeResearchHome(value: unknown): ResearchHomeSummary {
  const row = requireRecord(value, "research summary");
  return { signals: researchList(row.signals, 6).map(decodeResearchSignal), news: researchList(row.news, 3).map(decodeNewsEvent),
    summaries: researchList(row.summaries, 6).map((item) => {
      const result = requireRecord(item, "strategy performance summary");
      return { strategyId: requireOneOf(result.strategyId, RESEARCH_STRATEGIES, "strategy"),
        source: requireOneOf(result.source, ["recorded", "fixture"] as const, "provenance"),
        trades: requireCount(result.trades, "trades"), netPnl: requireNumericString(result.netPnl, "net performance") };
    }), ...(row.scanner !== undefined && { scanner: decodeResearchScanner(row.scanner) }) };
}

export function loadResearchWorkspace(signal: AbortSignal) {
  return getApiJson("/terminal/research", decodeResearch, signal);
}

export function requestResearch(action: "catalogue" | "screen" | "news" | "replay" | "cancel" | "shadow-start" | "shadow-stop" | "pattern-shadow-start" | "pattern-shadow-stop",
  signal: AbortSignal, input: unknown = {}) {
  return getApiJson(`/terminal/research/${action}`, decodeResearch, signal, (url, init) =>
    fetch(url, { ...init, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
}

export function loadMarketIntelligence(id: RegimeFrame["id"], interval: TerminalInterval, signal: AbortSignal,
  periods?: IndicatorPeriods, regimeOptions?: RegimeOptions, structureSettings?: StructureOptions) {
  const params = new URLSearchParams({ id, interval });
  if (periods) {
    for (const [key, value] of Object.entries(periods)) params.set(key, String(value));
  }
  if (regimeOptions?.context) params.set("context", regimeOptions.context);
  if (regimeOptions?.thresholds) {
    for (const [key, value] of Object.entries(regimeOptions.thresholds)) params.set(key, value);
  }
  if (structureSettings) {
    const { sweep, zones, ...settings } = structureSettings;
    for (const [key, value] of Object.entries(settings)) params.set(key, String(value));
    if (sweep) {
      params.set("sweepMinBps", sweep.minPenetrationBps);
      if (sweep.minVolumeRatio !== null) params.set("sweepMinVolumeRatio", sweep.minVolumeRatio);
    }
    if (zones) for (const [key, value] of Object.entries(zones)) params.set(key, String(value));
  }
  return getApiJson(`/terminal/intelligence?${params}`, (value): MarketIntelligence => {
    const row = requireRecord(value, "market intelligence");
    const series = requireRecord(row.series, "market candles");
    const frame = requireOneOf(series.interval, TERMINAL_INTERVALS, "market timeframe");
    const derivatives = row.derivatives === undefined ? null : requireRecord(row.derivatives, "Binance Futures context");
    if (row.version !== MARKET_INTELLIGENCE_VERSION || row.id !== id || frame !== interval ||
        !Array.isArray(series.candles) || series.candles.length > TERMINAL_CANDLE_LIMIT) throw new Error("Invalid market intelligence response.");
    return { version: MARKET_INTELLIGENCE_VERSION, id, openPosition: requireBoolean(row.openPosition, "position watch"),
      book: decodeMarketBook(row.book), ticker: allowNull(row.ticker, decodeMarketTicker, "market ticker"),
      ...(row.futuresDataIssues !== undefined && { futuresDataIssues: researchList(row.futuresDataIssues, 4).map(decodeFuturesDiagnostic) }),
      series: { ...decodeObservation(series), interval: frame, candles: series.candles.map(decodeCandle),
        forming: requireBoolean(series.forming, "forming candle"), missingIntervals: allowNull(series.missingIntervals, requireCount, "missing intervals"),
        trend: allowNull(series.trend, (trend) => requireOneOf(trend, ["up", "down", "flat"] as const, "market trend"), "market trend"),
        movementPercent: allowNull(series.movementPercent, requireNumericString, "market movement"),
        volatilityPercent: allowNull(series.volatilityPercent, requireNonNegativeNumericString, "market volatility"),
        ...(series.indicators === undefined ? {} : { indicators: decodeTechnicalIndicators(series.indicators) }) },
      ...(row.regime === undefined ? {} : { regime: decodeMarketRegime(row.regime, id, interval) }),
      ...(row.structure === undefined ? {} : { structure: decodeMarketStructure(row.structure, id, interval) }),
      ...(row.priceLevels === undefined ? {} : { priceLevels: researchList(row.priceLevels, 6).map((value) => {
        const level = requireRecord(value, "confirmed price level");
        return { name: requireNonEmptyString(level.name, "level name"), price: requirePositiveNumericString(level.price, "level price"),
          confirmedAt: requireTimestamp(level.confirmedAt, "level confirmation") };
      }) }),
      ...(derivatives && { derivatives: { markPrice: requirePositiveNumericString(derivatives.markPrice, "Futures mark"),
        ...(derivatives.indexPrice !== undefined && { indexPrice: requirePositiveNumericString(derivatives.indexPrice, "Futures index") }),
        ...(derivatives.basisBps !== undefined && { basisBps: requireNumericString(derivatives.basisBps, "Futures mark–index basis") }),
        fundingRate: requireNumericString(derivatives.fundingRate, "indicative Futures funding rate"),
        nextFundingAt: requireTimestamp(derivatives.nextFundingAt, "next funding time"),
        openInterest: requireNonNegativeNumericString(derivatives.openInterest, "open interest"),
        observedAt: requireTimestamp(derivatives.observedAt, "Futures observation time") } }),
      ...(row.strategySignals === undefined ? {} : { strategySignals: researchList(row.strategySignals, RESEARCH_STRATEGIES.length).map(decodeResearchSignal) }),
    };
  }, signal);
}

function decodeFuturesDiagnostic(value: unknown): FuturesDataDiagnostic {
  const row = requireRecord(value, "Futures market data diagnostic");
  return { endpoint: requireOneOf(row.endpoint, FUTURES_DATA_SOURCES, "Futures market source"),
    failure: requireOneOf(row.failure, FUTURES_DATA_FAILURES, "Futures market failure"),
    symbol: requireNonEmptyString(row.symbol, "contract symbol"), at: requireTimestamp(row.at, "diagnostic time"),
    ...(row.status !== undefined && { status: requireCount(row.status, "upstream HTTP status") }) };
}

function decodeFuturesCapital(value: unknown): FuturesCapitalScreen {
  const row = requireRecord(value, "Futures capital screen");
  const amount = (field: string) => allowNull(row[field], requireNonNegativeNumericString, field);
  return { state: requireOneOf(row.state, ["compatible", "rejected", "unavailable"] as const, "Futures capital eligibility"),
    observedAt: allowNull(row.observedAt, requireTimestamp, "capital screening time"),
    ...(row.expiresAt !== undefined && { expiresAt: requireTimestamp(row.expiresAt, "capital screen expiry") }),
    reasonCodes: researchList(row.reasonCodes, FUTURES_CAPITAL_REASONS.length)
      .map((reason) => requireOneOf(reason, FUTURES_CAPITAL_REASONS, "Futures capital rejection reason")),
    quantity: amount("quantity"), notional: amount("notional"), initialMargin: amount("initialMargin"), requiredCash: amount("requiredCash"),
    roundTripFees: amount("roundTripFees"), stressedLoss: amount("stressedLoss"), spreadBps: amount("spreadBps"), range24hBps: amount("range24hBps") };
}

function decodeBinanceCatalogue(value: unknown): BinanceCataloguePage {
  const body = requireRecord(value, "instrument catalogue");
  const times = requireRecord(body.observedAt, "catalogue observations");
  if (!Array.isArray(body.rows) || body.rows.length > BINANCE_CATALOGUE_PAGE_SIZE) throw new Error("Invalid catalogue page.");
  return {
    source: requireOneOf(body.source, ["fixture", "cached", "unavailable"] as const, "catalogue source"),
    observedAt: {
      spot: allowNull(times.spot, requireTimestamp, "Spot observation"), usdm: allowNull(times.usdm, requireTimestamp, "Futures observation"),
    },
    ignoredRows: requireCount(body.ignoredRows, "ignored catalogue rows"),
    total: requireCount(body.total, "matched instruments"),
    page: requireCount(body.page, "catalogue page"),
    rows: body.rows.map((item: unknown): BinanceCatalogueInstrument => {
      const row = requireRecord(item, "catalogue instrument");
      const product = requireOneOf(row.product, ["spot", "usdm"] as const, "instrument product");
      const symbol = requireNonEmptyString(row.symbol, "instrument symbol");
      const id = binanceInstrumentId(product, symbol);
      if (row.id !== id || !Array.isArray(row.orderTypes) || !Array.isArray(row.reasons)) throw new Error("Invalid catalogue instrument.");
      const raw = requireRecord(row.rules, "catalogue rules");
      const readRule = (key: keyof BinanceCatalogueInstrument["rules"]) => allowNull(raw[key], requirePositiveNumericString, key);
      const fee = allowNull(row.fee, requireRecord, "catalogue fee");
      return { id, product, symbol, baseAsset: requireNonEmptyString(row.baseAsset, "base asset"),
        quoteAsset: requireNonEmptyString(row.quoteAsset, "quote asset"),
        tradingStatus: allowNull(row.tradingStatus, requireString, "trading status"),
        marginAsset: allowNull(row.marginAsset, requireString, "margin asset"),
        contractType: allowNull(row.contractType, requireString, "contract type"),
        orderTypes: row.orderTypes.map((order) => requireNonEmptyString(order, "order type")),
        rules: { priceTick: readRule("priceTick"), minPrice: readRule("minPrice"), maxPrice: readRule("maxPrice"),
          quantityStep: readRule("quantityStep"), minQuantity: readRule("minQuantity"), maxQuantity: readRule("maxQuantity"),
          marketQuantityStep: readRule("marketQuantityStep"), marketMinQuantity: readRule("marketMinQuantity"),
          marketMaxQuantity: readRule("marketMaxQuantity"), marketMinNotional: readRule("marketMinNotional"),
          marketMaxNotional: readRule("marketMaxNotional") },
        fee: fee && { source: requireNonEmptyString(fee.source, "fee source"),
          buyTaker: requireNonNegativeNumericString(fee.buyTaker, "buy taker fee"),
          sellTaker: requireNonNegativeNumericString(fee.sellTaker, "sell taker fee") },
        reasons: row.reasons.map((reason) => requireOneOf(reason, BINANCE_CATALOGUE_REASONS, "eligibility reason")),
        ...(row.market === undefined ? {} : { market: decodeMarketTicker(row.market) }),
        ...(row.regime === undefined ? {} : { regime: decodeRegimeFrame(row.regime, id) }),
        ...(row.capital === undefined ? {} : { capital: decodeFuturesCapital(row.capital) }),
      };
    }),
  };
}

export function loadBinanceCataloguePage(query: BinanceCatalogueQuery, signal: AbortSignal, refresh = false) {
  const params = new URLSearchParams({ q: query.search, product: query.product, eligibility: query.eligibility, page: String(query.page) });
  if (refresh) params.set("refresh", "1");
  return getApiJson(`/terminal/catalogue?${params}`, decodeBinanceCatalogue, signal);
}

const terminalFreshness = ["fresh", "stale", "unavailable"] as const;

export function readPaperResources() {
  return getApiJson("/health", (payload) => {
    const result = requireRecord(payload, "health response");
    const sample = requireRecord(result.resources, "host resource sample");
    const { cpuPercent } = sample;
    if (cpuPercent !== null && (typeof cpuPercent !== "number" || !Number.isFinite(cpuPercent) || cpuPercent < 0 || cpuPercent > 100)) {
      throw new Error("Unexpected host CPU sample.");
    }
    return { availableBytes: requireCount(sample.availableBytes, "available host bytes"),
      hostTotalBytes: requireCount(sample.hostTotalBytes, "total host bytes"),
      engineRssBytes: requireCount(sample.engineRssBytes, "engine RSS bytes"), cpuPercent,
      observedAt: requireTimestamp(sample.observedAt, "resource sample time") };
  });
}

function decodeTradingSession(value: unknown): TradingSessionView {
  const session = requireRecord(value, "paper session");
  if (session.liveEnabled !== false) throw new Error("Unexpected live trading gate state.");
  const research = session.research === undefined ? undefined : requireRecord(session.research, "guarded research profile");
  const limits = session.limits === undefined ? undefined : requireRecord(session.limits, "operator session limits");
  const settled = session.settled === undefined ? undefined : requireRecord(session.settled, "session settlements");
  return { state: requireOneOf(session.state, TRADING_SESSION_STATES, "session state"),
    ...(session.continuous !== undefined && { continuous: requireBoolean(session.continuous, "continuous paper session") }),
    ...(session.experimental !== undefined && { experimental: requireBoolean(session.experimental, "guarded research session") }),
    ...(settled && { settled: { completed: requireCount(settled.completed, "session closes"), wins: requireCount(settled.wins, "session wins"),
      losses: requireCount(settled.losses, "session losses"), net: requireNumericString(settled.net, "session settled net") } }),
    entries: requireCount(session.entries, "filled entries"), openPositions: requireCount(session.openPositions, "open positions"),
    ...(session.marketState !== undefined && { marketState: requireOneOf(session.marketState,
      ["WAITING_FOR_MARKET_DATA", "RECONNECTING", "RUNNING"] as const, "session market state") }),
    ...(session.entriesPaused !== undefined && { entriesPaused: requireBoolean(session.entriesPaused, "entry pause") }),
    startedAt: allowNull(session.startedAt, requireTimestamp, "session start"), endsAt: allowNull(session.endsAt, requireTimestamp, "session deadline"),
    ...(session.entryCutoffAt !== undefined && { entryCutoffAt: requireTimestamp(session.entryCutoffAt, "entry cutoff") }),
    ...(session.managementEndsAt !== undefined && { managementEndsAt: requireTimestamp(session.managementEndsAt, "position management deadline") }),
    maxTrades: allowNull(session.maxTrades, requireCount, "entry limit"), issue: allowNull(session.issue, requireString, "session issue"),
    liveEnabled: false,
    marketReady: requireBoolean(session.marketReady, "market readiness"), canRecover: requireBoolean(session.canRecover, "can recover"),
    ...(session.canResumeMonitoring !== undefined && { canResumeMonitoring: requireBoolean(session.canResumeMonitoring, "can resume monitoring") }),
    ...(session.canStartResidualAnalysis !== undefined && { canStartResidualAnalysis: requireBoolean(session.canStartResidualAnalysis, "can start residual analysis") }),
    ...(session.residualAnalysis !== undefined && { residualAnalysis: requireBoolean(session.residualAnalysis, "residual analysis") }),
    ...(session.canAuthorizeResidualQuarantine !== undefined && { canAuthorizeResidualQuarantine: requireBoolean(session.canAuthorizeResidualQuarantine, "can authorize residual quarantine") }),
    ...(session.quarantinedPositions !== undefined && { quarantinedPositions: requireCount(session.quarantinedPositions, "quarantined positions") }),
    canReset: requireBoolean(session.canReset, "can reset"),
    ...(limits && { limits: { maxMinutes: allowNull(limits.maxMinutes, requireCount, "maximum minutes"),
      maxEntries: allowNull(limits.maxEntries, requireCount, "maximum entries") } }),
    ...(research && { research: { maxMinutes: requireCount(research.maxMinutes, "maximum research minutes"),
      maxEntries: requireCount(research.maxEntries, "maximum research entries"),
      closed: requireCount(research.closed, "closed research positions"), net: requireNumericString(research.net, "closed research net"),
      dustBtc: requireNonNegativeNumericString(research.dustBtc, "non-spendable base remainder"),
      ...(research.integrated !== undefined && { integrated: requireBoolean(research.integrated, "integrated guarded research") }) } }) };
}

function decodeDaily(input: unknown): TerminalDailyActivity {
  const daily = requireRecord(input, "daily activity");
  const exits = daily.exits;
  if (exits !== undefined && (!Array.isArray(exits) || exits.length > PAPER_EXIT_CATEGORIES.length)) throw new Error("Invalid paper exit breakdown.");
  const date = daily.calendarDate === undefined ? { utcDate: requireNonEmptyString(daily.utcDate, "UTC activity date") } :
    { calendarDate: requireNonEmptyString(daily.calendarDate, "local activity date"),
      timeZone: requireNonEmptyString(daily.timeZone, "reporting timezone") };
  return { ...date, total: requireCount(daily.total, "closed trades"),
    profitable: requireCount(daily.profitable, "profitable trades"), losing: requireCount(daily.losing, "losing trades"),
    realizedNetPnl: requireNumericString(daily.realizedNetPnl, "daily realized P&L"),
    winRate: allowNull(daily.winRate, requireNonNegativeNumericString, "win rate"),
    ...(exits && { exits: exits.map((value: unknown) => {
      const row = requireRecord(value, "paper exit breakdown");
      return { category: requireOneOf(row.category, PAPER_EXIT_CATEGORIES, "paper exit category"),
        closed: requireCount(row.closed, "category closes"), net: requireNumericString(row.net, "closed position net") };
    }) }) };
}

function decodeTerminalProjection(value: unknown): TerminalProjection {
  const snapshot = requireRecord(value, "terminal projection");
  const summary = (value: unknown) => {
    const row = requireRecord(value, "terminal account");
    return { equity: allowNull(row.equity, requireNumericString, "equity"), realizedPnl: requireNumericString(row.realizedPnl, "realized P&L"),
      unrealizedPnl: allowNull(row.unrealizedPnl, requireNumericString, "unrealized P&L"),
      freshness: requireOneOf(row.freshness, terminalFreshness, "valuation freshness") };
  };
  const account = (value: unknown): TerminalAccountProjection => {
    const row = requireRecord(value, "terminal account");
    return { ...summary(row), balance: requireNumericString(row.balance, "account balance"),
      tradingFees: requireNonNegativeNumericString(row.tradingFees, "trading fees"),
      fundingPnl: requireNumericString(row.fundingPnl, "funding P&L"),
      availableMargin: allowNull(row.availableMargin, requireNumericString, "available margin"),
      ...(row.reservedCapital === undefined ? {} : { reservedCapital: requireNonNegativeNumericString(row.reservedCapital, "reserved capital") }) };
  };
  const readPosition = (value: unknown): TerminalPosition => {
      const row = requireRecord(value, "position");
      const product = requireOneOf(row.product, ["spot", "usdm"] as const, "market type");
      const symbol = requireString(row.symbol, "position symbol");
      const instrumentId = terminalInstrumentId(product, symbol);
      const paper = row.paper === undefined ? null : requireRecord(row.paper, "paper position accounting");
      const details = row.details === undefined ? null : requireRecord(row.details, "position details");
      const guidance = row.researchGuidance === undefined ? null : requireRecord(row.researchGuidance, "position research guidance");
      if (row.instrumentId !== instrumentId) throw new Error("Invalid position instrument.");
      return {
        id: requireNonEmptyString(row.id, "position id"), instrumentId, product, symbol,
        side: requireOneOf(row.side, ["LONG", "SHORT"] as const, "position side"),
        entry: requirePositiveNumericString(row.entry, "entry price"), mark: allowNull(row.mark, requirePositiveNumericString, "mark"),
        quantity: requireNonNegativeNumericString(row.quantity, "position quantity"), exposure: allowNull(row.exposure, requireNumericString, "exposure"),
        unrealizedPnl: allowNull(row.unrealizedPnl, requireNumericString, "unrealized P&L"),
        stopLoss: requirePositiveNumericString(row.stopLoss, "stop-loss"), takeProfit: requirePositiveNumericString(row.takeProfit, "take-profit"),
        liquidationPrice: allowNull(row.liquidationPrice, requirePositiveNumericString, "liquidation price"),
        freshness: requireOneOf(row.freshness, terminalFreshness, "mark freshness"),
        ...(guidance && { researchGuidance: { decision: requireNonEmptyString(guidance.decision, "position review"),
          stop: allowNull(guidance.stop, requirePositiveNumericString, "proposed stop"),
          target: allowNull(guidance.target, requirePositiveNumericString, "proposed target"),
          expiresAt: requireTimestamp(guidance.expiresAt, "position review expiry") } }),
        ...(details && { details: {
          strategy: requireNonEmptyString(details.strategy, "strategy"), enteredAt: requireTimestamp(details.enteredAt, "entry time"),
          ...(details.leverage === undefined ? {} : { leverage: requirePositiveNumericString(details.leverage, "leverage") }),
          ...(details.leverageTier === undefined ? {} : {
            leverageTier: requireOneOf(details.leverageTier, ["NORMAL", "MEDIUM", "HIGH"] as const, "leverage tier"),
          }),
          ...(details.margin === undefined ? {} : { margin: requireNonNegativeNumericString(details.margin, "margin") }),
          ...(details.executablePrice === undefined ? {} : {
            executablePrice: allowNull(details.executablePrice, requirePositiveNumericString, "executable price"),
          }),
        } }),
        ...(paper && { paper: {
          costBasis: requireNonNegativeNumericString(paper.costBasis, "cost basis"),
          realizedPnl: requireNumericString(paper.realizedPnl, "realized P&L"), fees: requireNonNegativeNumericString(paper.fees, "position fees"),
          strategy: requireNonEmptyString(paper.strategy, "position strategy"),
          state: requireOneOf(paper.state, ["open", "exit pending", "closed"] as const, "position state"),
          enteredAt: requireTimestamp(paper.enteredAt, "entry time"), exitedAt: allowNull(paper.exitedAt, requireTimestamp, "exit time"),
          detail: allowNull(paper.detail, requireString, "position detail"),
        } }),
      };
  };
  const list = (value: unknown, maximum: number): unknown[] => {
    if (!Array.isArray(value) || value.length > maximum) throw new Error("Invalid terminal page or overview.");
    return value;
  };
  const page = allowNull(snapshot.positions, requireRecord, "terminal positions");
  const rows = page ? list(page.rows, TERMINAL_PAGE_SIZE).map(readPosition) : [];
  const product = page?.product === undefined ? undefined : requireOneOf(page.product, ["spot", "usdm"] as const, "positions product");
  if (product && rows.some((row) => row.product !== product)) throw new Error("Position workspace contains another market product.");
  const equity = (value: unknown) => list(value, 240).map((item) => {
    const point = requireRecord(item, "equity sample");
    return { at: requireTimestamp(point.at, "equity time"), value: requireNumericString(point.value, "observed equity") };
  });
  const overview = (value: unknown): TerminalPaperOverview => {
    const row = requireRecord(value, "paper portfolio overview");
    const risk = allowNull(row.risk, requireRecord, "combined risk");
    const readCohort = (input: unknown): NonNullable<TerminalPaperOverview["cohort"]> => {
      const cohort = requireRecord(input, "paper cohort");
      const scopes = requireRecord(cohort.scopes, "paper cohort risk scopes");
      const blockers = requireRecord(cohort.blockers, "paper cohort blockers");
      const readScope = (input: unknown) => {
        const scope = requireRecord(input, "paper cohort risk scope");
        return { capital: requirePositiveNumericString(scope.capital, "starting capital"),
          limitPercent: requirePositiveNumericString(scope.limitPercent, "loss limit percent"),
          limit: requirePositiveNumericString(scope.limit, "loss limit"), pnl: allowNull(scope.pnl, requireNumericString, "cohort net P&L"),
          drawdown: allowNull(scope.drawdown, requireNonNegativeNumericString, "cohort drawdown"),
          reserve: allowNull(scope.reserve, requireNonNegativeNumericString, "open risk reserve"),
          remaining: allowNull(scope.remaining, requireNonNegativeNumericString, "risk headroom"),
          lockedAt: allowNull(scope.lockedAt, requireTimestamp, "cohort loss lock time") };
      };
      return { id: requireNonEmptyString(cohort.id, "paper cohort identity"),
        ...(cohort.exitSummary !== undefined && { exitSummary: requireNonEmptyString(cohort.exitSummary, "experimental exit model") }),
        ...(cohort.experimentalRR !== undefined && { experimentalRR: requireOneOf(cohort.experimentalRR, ["0.75", "1.0", "1.25"] as const, "experimental reward/risk") }), createdAt: requireTimestamp(cohort.createdAt, "cohort start"),
        scopes: { spot: readScope(scopes.spot), usdm: readScope(scopes.usdm), combined: readScope(scopes.combined) },
        blockers: { spot: allowNull(blockers.spot, requireNonEmptyString, "Spot admission blocker"),
          usdm: allowNull(blockers.usdm, requireNonEmptyString, "Futures admission blocker") },
        ...(cohort.latestAdmissions !== undefined && { latestAdmissions: list(cohort.latestAdmissions, 2).map((input) => {
          const admission = requireRecord(input, "paper admission");
          return { product: requireOneOf(admission.product, ["spot", "usdm"] as const, "paper admission product"),
            at: requireTimestamp(admission.at, "paper admission time"), instrument: requireNonEmptyString(admission.instrument, "paper admission instrument"),
            reason: requireNonEmptyString(admission.reason, "paper admission reason") };
        }) }) };
    };
    return { equity: equity(row.equity), open: list(row.open, 24).map(readPosition),
    ...(row.cohort !== undefined && { cohort: readCohort(row.cohort) }),
    ...(row.capitalContributions !== undefined && { capitalContributions: list(row.capitalContributions, 2).map((input) => {
      const receipt = requireRecord(input, "simulated capital contribution");
      return { product: requireOneOf(receipt.product, ["spot", "usdm"] as const, "capital product"),
        at: requireTimestamp(receipt.at, "capital contribution time"), contribution: requirePositiveNumericString(receipt.contribution, "capital contribution"),
        migrationId: requireNonEmptyString(receipt.migrationId, "capital migration identity") };
    }) }),
    recent: list(row.recent, 12).map((item) => {
      const fill = requireRecord(item, "paper receipt");
      const id = requireString(fill.instrumentId, "receipt instrument").split(":");
      const instrumentId = terminalInstrumentId(requireOneOf(id[1], ["spot", "usdm"] as const, "receipt product"), id[2] ?? "");
      if (fill.instrumentId !== instrumentId) throw new Error("Invalid receipt instrument.");
      return { positionId: requireNonEmptyString(fill.positionId, "receipt position"), instrumentId, at: requireTimestamp(fill.at, "receipt time"),
        kind: requireNonEmptyString(fill.kind, "receipt type"), quantity: requirePositiveNumericString(fill.quantity, "receipt size"),
        net: allowNull(fill.net, requireNumericString, "receipt net") };
    }), watchlist: list(row.watchlist, 26).map((item) => {
      const signal = requireRecord(item, "paper opportunity");
      const side = requireOneOf(signal.side, ["BUY", "SELL", "LONG", "SHORT"] as const, "opportunity side");
      const id = requireString(signal.instrumentId, "opportunity instrument").split(":");
      const instrumentId = terminalInstrumentId(side === "BUY" || side === "SELL" ? "spot" : "usdm", id[2] ?? "");
      if (signal.instrumentId !== instrumentId) throw new Error("Invalid opportunity instrument.");
      return { instrumentId, side, entryLevel: allowNull(signal.entryLevel, requirePositiveNumericString, "conditional entry"),
        stopLoss: signal.stopLoss === undefined ? null : allowNull(signal.stopLoss, requirePositiveNumericString, "conditional stop-loss"),
        takeProfit: signal.takeProfit === undefined ? null : allowNull(signal.takeProfit, requirePositiveNumericString, "conditional take-profit"),
        strategy: requireNonEmptyString(signal.strategy, "strategy name"), evidence: allowNull(signal.evidence, requireString, "strategy evidence"),
        observedAt: allowNull(signal.observedAt, requireTimestamp, "opportunity time"), reason: requireNonEmptyString(signal.reason, "decision reason"),
        ...(signal.expiresAt !== undefined && { expiresAt: requireTimestamp(signal.expiresAt, "opportunity expiry") }) };
    }), risk: risk && { budget: requireNonNegativeNumericString(risk.budget, "portfolio budget"),
      gross: allowNull(risk.gross, requireNonNegativeNumericString, "gross exposure"),
      correlated: allowNull(risk.correlated, requireNonNegativeNumericString, "correlated exposure"),
      ...(risk.correlatedLimit === undefined ? {} : { correlatedLimit: requirePositiveNumericString(risk.correlatedLimit, "correlated limit") }),
      reserved: requireNonNegativeNumericString(risk.reserved, "portfolio reserves"),
      available: requireNonNegativeNumericString(risk.available, "available capital"),
      drawdown: allowNull(risk.drawdown, requireNonNegativeNumericString, "portfolio drawdown"),
      remainingLoss: allowNull(risk.remainingLoss, requireNonNegativeNumericString, "remaining loss budget"),
      issue: allowNull(risk.issue, requireString, "portfolio risk issue") } };
  };
  const readChart = (value: unknown): TerminalChart => {
    const chart = requireRecord(value, "terminal chart");
    if (!Array.isArray(chart.candles) || chart.candles.length > TERMINAL_CANDLE_LIMIT || !Array.isArray(chart.overlays) ||
        chart.overlays.length > TERMINAL_FILL_MARKER_LIMIT + 3) {
      throw new Error("Invalid chart size.");
    }
    const instrumentId = requireString(chart.instrumentId, "chart instrument");
    const [, product, symbol] = instrumentId.split(":");
    const key = terminalInstrumentId(requireOneOf(product, ["spot", "usdm"] as const, "chart product"), symbol ?? "");
    const mark = chart.marketMark === undefined ? undefined : allowNull(chart.marketMark, requireRecord, "Futures market mark");
    if (instrumentId !== key) throw new Error("Invalid chart instrument.");
    return {
      positionId: requireString(chart.positionId, "chart position"), instrumentId: key,
      interval: requireOneOf(chart.interval, TERMINAL_INTERVALS, "chart interval"),
      source: requireOneOf(chart.source, ["fixture", "binance", "unavailable"] as const, "chart source"),
      observedAt: allowNull(chart.observedAt, requireTimestamp, "chart observation time"),
      ...(mark !== undefined && { marketMark: mark && { price: requirePositiveNumericString(mark.price, "Futures mark"),
        time: requireTimestamp(mark.time, "Futures mark time") } }),
      candles: chart.candles.map(decodeCandle),
      ...(chart.indicators === undefined ? {} : { indicators: decodeTechnicalIndicators(chart.indicators) }),
      overlays: chart.overlays.map((value: unknown) => {
        const overlay = requireRecord(value, "chart overlay");
        return { kind: requireOneOf(overlay.kind, ["entry", "exit", "sl", "tp"] as const, "overlay kind"),
          price: requirePositiveNumericString(overlay.price, "overlay price"), time: requireTimestamp(overlay.time, "overlay time") };
      }),
    };
  };
  const readControl = (input: unknown): TerminalPaperControl => {
    const control = requireRecord(input, "paper control");
    const connectivity = control.protectionConnectivity;
    if (connectivity !== undefined && !Array.isArray(connectivity)) throw new Error("Invalid position connectivity.");
    return { mode: requireOneOf(control.mode, ["stopped", "starting", "running", "recovering", "monitoring"] as const, "paper mode"),
      ...(control.observationSymbol !== undefined && { observationSymbol: requireNonEmptyString(control.observationSymbol, "observation symbol") }),
      ...(control.marketDataIssue !== undefined && { marketDataIssue: decodeFuturesDiagnostic(control.marketDataIssue) }),
      ...(control.marketDataRecovering !== undefined && { marketDataRecovering: requireBoolean(control.marketDataRecovering, "market data recovery") }),
      ...(connectivity && { protectionConnectivity: connectivity.map((entry: unknown) => {
        const row = requireRecord(entry, "position connectivity");
        return { symbol: requireNonEmptyString(row.symbol, "protected instrument"),
          connection: requireOneOf(row.connection, ["connecting", "synchronizing", "connected", "disconnected", "rest"] as const, "position connection"),
          lastFreshAt: allowNull(row.lastFreshAt, requireTimestamp, "last fresh position observation"),
          nextRetryAt: allowNull(row.nextRetryAt, requireTimestamp, "position retry time"),
          retries: requireCount(row.retries, "position retry count"), degraded: requireBoolean(row.degraded, "degraded position connectivity"),
          fallback: requireOneOf(row.fallback, ["inactive", "waiting", "requesting", "fresh", "unavailable"] as const, "position fallback") };
      }) }),
      readOnly: requireBoolean(control.readOnly, "read-only preview"), automation: requireBoolean(control.automation, "automation"),
      latched: requireBoolean(control.latched, "latch"), canStart: requireBoolean(control.canStart, "start"),
      canRecover: requireBoolean(control.canRecover, "recovery"), canReset: requireBoolean(control.canReset, "reset"),
      ...(control.quarantinedPositions !== undefined && { quarantinedPositions: requireCount(control.quarantinedPositions, "quarantined positions") }),
      issue: allowNull(control.issue, requireString, "control issue"), openPositions: requireCount(control.openPositions, "open positions") };
  };
  const source = requireOneOf(snapshot.source, ["fixture", "spot-paper", "portfolio-paper"] as const, "terminal source");
  const daily = source !== "fixture" && snapshot.daily != null ? requireRecord(snapshot.daily, "daily activity") : null;
  const open = source !== "fixture" && snapshot.openSummary != null ? requireRecord(snapshot.openSummary, "open positions summary") : null;
  const workspace = source !== "fixture" && snapshot.workspace != null ? requireRecord(snapshot.workspace, "product workspace") : null;
  return {
    source, asOf: requireTimestamp(snapshot.asOf, "update time"),
    ...(snapshot.futuresCapital !== undefined && { futuresCapital: decodeFuturesCapital(snapshot.futuresCapital) }),
    ...(snapshot.research === undefined ? {} : { research: decodeResearchHome(snapshot.research) }),
    ...(snapshot.shadowPositions === undefined ? {} : { shadowPositions: researchList(snapshot.shadowPositions, 48).map(decodeShadowPosition) }),
    ...(source === "fixture" || snapshot.session === undefined ? {} : { session: decodeTradingSession(snapshot.session) }),
    spot: allowNull(snapshot.spot, account, "Spot"), futures: allowNull(snapshot.futures, account, "Futures"), total: summary(snapshot.total),
    daily: daily && decodeDaily(daily),
    workspace: workspace && { product: requireOneOf(workspace.product, ["spot", "usdm"] as const, "workspace product"),
      days: list(workspace.days, 31).map(decodeDaily), monthlyRealized: requireNumericString(workspace.monthlyRealized, "monthly realized net"),
      equity: equity(workspace.equity) },
    openSummary: open && {
      count: requireCount(open.count, "open positions"), exitPending: requireCount(open.exitPending, "pending exits"),
      exposure: allowNull(open.exposure, requireNonNegativeNumericString, "open exposure"),
    },
    ...(snapshot.spotControl === undefined ? {} : { spotControl: readControl(snapshot.spotControl) }),
    ...(snapshot.futuresControl === undefined ? {} : { futuresControl: readControl(snapshot.futuresControl) }),
    ...(source === "fixture" || snapshot.paperOverview === undefined ? {} : { paperOverview: overview(snapshot.paperOverview) }),
    ...(source !== "fixture" || snapshot.demoOverview === undefined ? {} : { demoOverview: overview(snapshot.demoOverview) }),
    positions: page && { rows, offset: requireCount(page.offset, "page offset"), total: requireCount(page.total, "position count"),
      nextOffset: allowNull(page.nextOffset, requireCount, "next page"), ...(product && { product }) },
    ...(snapshot.chart === undefined ? {} : { chart: allowNull(snapshot.chart, readChart, "terminal chart") }),
  };
}

export function loadTerminalProjection(offset: number | undefined, chartId: string | undefined, signal: AbortSignal, interval?: TerminalInterval,
  product?: TerminalProduct, timeZone = "UTC") {
  const query = new URLSearchParams();
  if (offset !== undefined) query.set("offset", String(offset));
  if (chartId !== undefined) query.set("chart", chartId);
  if (chartId !== undefined && interval !== undefined) query.set("interval", interval);
  if (product !== undefined) query.set("product", product);
  return getApiJson(`/terminal${query.size ? `?${query}` : ""}`, decodeTerminalProjection, signal, (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set("X-Arbix-Reporting-Timezone", timeZone);
    return fetch(url, { ...init, headers });
  });
}

export function loadPaperFills(product: TerminalProduct, offset: number, signal: AbortSignal): Promise<TerminalPaperFillPage | null> {
  return getApiJson(`/terminal/fills?product=${product}&offset=${offset}`, (value) => {
    if (value === null) return null;
    const page = requireRecord(value, "paper fill journal");
    return { offset: requireCount(page.offset, "fill offset"), nextOffset: allowNull(page.nextOffset, requireCount, "next fills"),
      rows: researchList(page.rows, TERMINAL_PAGE_SIZE).map((input) => {
        const fill = requireRecord(input, "paper fill");
        const instrumentId = researchInstrument(fill.instrumentId);
        if (!instrumentId.startsWith(`binance:${product}:`)) throw new Error("Fill workspace contains another market product.");
        return { instrumentId, positionId: requireNonEmptyString(fill.positionId, "position ID"), at: requireTimestamp(fill.at, "fill time"),
          kind: requireNonEmptyString(fill.kind, "receipt type"), quantity: requirePositiveNumericString(fill.quantity, "fill quantity"),
          price: requirePositiveNumericString(fill.price, "fill price"), fee: requireNonNegativeNumericString(fill.fee, "fee amount"),
          feeAsset: requireNonEmptyString(fill.feeAsset, "fee asset"), net: allowNull(fill.net, requireNumericString, "realized net") };
      }) };
  }, signal);
}

function decodeOperatorSettings(value: unknown): PaperOperatorSettingsView | null {
  if (value === null) return null;
  const row = requireRecord(value, "operator policy"), policy = requireRecord(row.policy, "operator settings");
  const balances = requireRecord(row.balances, "paper available balances");
  const monthly = allowNull(row.monthly, requireRecord, "monthly loss");
  const amount = (name: string) => allowNull(policy[name], requireNonNegativeNumericString, name);
  const number = (name: string) => allowNull(policy[name], requireCount, name);
  const flag = (name: string) => requireBoolean(policy[name], name);
  const list = (name: string) => researchList(policy[name], 64).map((item) => requireNonEmptyString(item, name));
  return { editable: requireBoolean(row.editable, "policy editable"), reason: allowNull(row.reason, requireString, "policy reason"),
    revision: requireCount(row.revision, "policy revision"), ceiling: allowNull(row.ceiling, requirePositiveNumericString, "paper hard ceiling"),
    balances: { spot: allowNull(balances.spot, requireNumericString, "Spot cash"), usdm: allowNull(balances.usdm, requireNumericString, "Futures available margin") },
    monthly: monthly && { utcMonth: requireNonEmptyString(monthly.utcMonth, "UTC month"),
      netLoss: allowNull(monthly.netLoss, requireNonNegativeNumericString, "monthly recognized loss"), tripped: requireBoolean(monthly.tripped, "monthly loss lock") },
    policy: { spotBudget: amount("spotBudget"), futuresBudget: amount("futuresBudget"), spotEntries: flag("spotEntries"), futuresEntries: flag("futuresEntries"),
      allowOnly: flag("allowOnly"), allow: list("allow"), block: list("block"), monthlyLoss: amount("monthlyLoss"), maxExposure: amount("maxExposure"),
      maxPositionLoss: amount("maxPositionLoss"), maxMinutes: number("maxMinutes"), maxEntries: number("maxEntries"), maxLeverage: number("maxLeverage"),
      maxTier: allowNull(policy.maxTier, (tier) => requireOneOf(tier, ["NORMAL", "MEDIUM", "HIGH"] as const, "Futures risk cap"), "Futures risk cap"),
      disabledStrategies: list("disabledStrategies"), mutedNewsSources: list("mutedNewsSources"), maxBookAgeMs: number("maxBookAgeMs"),
      maxOpenPositions: policy.maxOpenPositions === undefined ? null : number("maxOpenPositions"),
      entryCooldownSeconds: policy.entryCooldownSeconds === undefined ? null : number("entryCooldownSeconds"),
      binanceSpotAllocation: policy.binanceSpotAllocation === undefined ? null : amount("binanceSpotAllocation"),
      binanceFuturesAllocation: policy.binanceFuturesAllocation === undefined ? null : amount("binanceFuturesAllocation") },
    sources: researchList(row.sources, 32).map((value) => {
      const source = requireRecord(value, "configured news source");
      return { id: requireNonEmptyString(source.id, "source ID"), publisher: requireNonEmptyString(source.publisher, "source name") };
    }), audit: researchList(row.audit, 24).map((value) => {
      const item = requireRecord(value, "policy audit event");
      return { revision: requireCount(item.revision, "revision"), at: requireTimestamp(item.at, "change time"),
        changed: researchList(item.changed, 24).map((field) => requireNonEmptyString(field, "changed field")) };
    }) };
}

function decodeBinanceConnectivity(value: unknown, label = "Binance connectivity diagnostic"): BinanceConnectivityDiagnostic {
  const row = requireRecord(value, label);
  const trigger = requireOneOf(row.trigger, ["operator", "binance-2015"] as const, "connectivity trigger");
  const egressIp = allowNull(row.egressIp, (item, field) => {
    const ip = requireNonEmptyString(item, field);
    if (ip.length > 45 || !/^[0-9a-fA-F:.]+$/.test(ip)) throw new Error("Unexpected egress IP response shape.");
    return ip;
  }, "public egress IP");
  const issue = allowNull(row.issue, (item, field) => {
    const text = requireNonEmptyString(item, field);
    if (text.length > 240) throw new Error("Unexpected connectivity issue response shape.");
    return text;
  }, "connectivity issue");
  if ((egressIp === null) === (issue === null)) throw new Error("Invalid Binance connectivity diagnostic.");
  const warning = requireNonEmptyString(row.warning, "connectivity warning");
  if (warning.length > 800) throw new Error("Unexpected connectivity warning response shape.");
  return { trigger, egressIp, checkedAt: requireTimestamp(row.checkedAt, "connectivity check time"), issue, warning };
}

function decodeBinanceAccount(value: unknown, product: TerminalProduct): BinanceReadOnlyAccountView {
  const view = requireRecord(value, "Binance account view");
  if (view.product !== product || view.executionEligible !== false) throw new Error("Unexpected Binance account scope.");
  const connectivity = allowNull(view.connectivity, decodeBinanceConnectivity, "Binance connectivity diagnostic");
  const row = allowNull(view.snapshot, requireRecord, "Binance account snapshot");
  const state = requireOneOf(view.state, ["unavailable", "fresh", "stale"] as const, "Binance account availability");
  const observedAt = allowNull(view.observedAt, requireTimestamp, "account observed time");
  const expiresAt = allowNull(view.expiresAt, requireTimestamp, "account expiry");
  if (row && (row.product !== product || observedAt === null || expiresAt === null || expiresAt <= observedAt) ||
      !row && state !== "unavailable" || row && state === "unavailable") throw new Error("Invalid Binance account evidence.");
  let snapshot: BinanceAccountSnapshot | null = null;
  if (row) {
    const feePart = (value: unknown): BinanceAccountCommission["standard"] => {
      const fee = requireRecord(value, "commission component");
      return { maker: requireNumericString(fee.maker, "maker fraction"), taker: requireNumericString(fee.taker, "taker fraction"),
        buyer: allowNull(fee.buyer, requireNumericString, "buyer fraction"), seller: allowNull(fee.seller, requireNumericString, "seller fraction") };
    };
    const fee = allowNull(row.commission, requireRecord, "account commission");
    const discount = fee && allowNull(fee.discount, requireRecord, "commission discount");
    const commission = fee && { symbol: allowNull(fee.symbol, requireNonEmptyString, "commission symbol"), standard: feePart(fee.standard),
      special: allowNull(fee.special, feePart, "special commission"), tax: allowNull(fee.tax, feePart, "tax commission"),
      discount: discount && { enabledForAccount: requireBoolean(discount.enabledForAccount, "account discount enabled"),
        enabledForSymbol: requireBoolean(discount.enabledForSymbol, "symbol discount enabled"),
        asset: requireNonEmptyString(discount.asset, "discount asset"), rate: requireNonNegativeNumericString(discount.rate, "discount fraction") } };
    const common = { commission, availableUsdt: allowNull(row.availableUsdt, requireNonNegativeNumericString, "allocatable USDT"),
      notes: researchList(row.notes, 4).map((note) => requireString(note, "account note")) };
    if (product === "spot") snapshot = { ...common, product, assets: researchList(row.assets, 2000).map((value) => {
      const asset = requireRecord(value, "Spot asset");
      return { asset: requireNonEmptyString(asset.asset, "Spot asset symbol"), available: requireNonNegativeNumericString(asset.available, "Spot free"),
        locked: requireNonNegativeNumericString(asset.locked, "Spot locked"), total: requireNonNegativeNumericString(asset.total, "Spot total") };
    }) };
    else {
      const tiers = allowNull(row.bracket, requireRecord, "Futures leverage bracket");
      const bracket: BinanceAccountBracket | null = tiers && { symbol: requireNonEmptyString(tiers.symbol, "bracket symbol"),
        notionalCoefficient: allowNull(tiers.notionalCoefficient, requirePositiveNumericString, "account bracket multiplier"),
        tiers: researchList(tiers.tiers, 64).map((value) => {
          const tier = requireRecord(value, "Futures leverage tier");
          return { bracket: requireCount(tier.bracket, "tier number"), maxInitialLeverage: requireCount(tier.maxInitialLeverage, "maximum leverage"),
            floor: requireNonNegativeNumericString(tier.floor, "notional floor"), cap: requirePositiveNumericString(tier.cap, "notional cap"),
            maintenanceRatio: requireNonNegativeNumericString(tier.maintenanceRatio, "maintenance rate"),
            cumulative: requireNonNegativeNumericString(tier.cumulative, "cumulative maintenance amount") };
        }) };
      const assets = row.assets == null ? null : researchList(row.assets, 2000).map((value) => {
        const asset = requireRecord(value, "Futures asset");
        return { asset: requireNonEmptyString(asset.asset, "Futures asset symbol"), available: requireNumericString(asset.available, "Futures asset available"),
          total: requireNumericString(asset.total, "Futures asset wallet balance"),
          initialMargin: requireNonNegativeNumericString(asset.initialMargin, "Futures asset initial margin") };
      });
      snapshot = { ...common, product, bracket, assets,
        marginMode: requireOneOf(row.marginMode, ["single-asset", "multi-asset", "unknown"] as const, "Futures margin mode"),
        walletBalance: requireNumericString(row.walletBalance, "Futures wallet balance"), availableMargin: requireNumericString(row.availableMargin, "Futures available margin"),
        marginBalance: requireNumericString(row.marginBalance, "Futures margin balance"), initialMargin: requireNonNegativeNumericString(row.initialMargin, "Futures initial margin"),
        maintenanceMargin: requireNonNegativeNumericString(row.maintenanceMargin, "Futures maintenance margin"),
        openOrderInitialMargin: requireNonNegativeNumericString(row.openOrderInitialMargin, "Futures open order margin"),
        unrealizedPnl: requireNumericString(row.unrealizedPnl, "Futures unrealized P&L"),
        positions: researchList(row.positions, 2000).map((value) => {
          const position = requireRecord(value, "Futures position");
          return { symbol: requireNonEmptyString(position.symbol, "Futures contract"),
            positionSide: requireOneOf(position.positionSide, ["LONG", "SHORT", "BOTH"] as const, "Futures position side"),
            positionAmount: requireNumericString(position.positionAmount, "Futures position amount"), notional: requireNumericString(position.notional, "Futures position notional"),
            initialMargin: requireNonNegativeNumericString(position.initialMargin, "position initial margin"),
            maintenanceMargin: requireNonNegativeNumericString(position.maintenanceMargin, "position maintenance margin"),
            isolatedWallet: requireNumericString(position.isolatedWallet, "isolated collateral"), unrealizedPnl: requireNumericString(position.unrealizedPnl, "position unrealized P&L") };
        }) };
    }
  }
  return { product, state, observedAt, expiresAt, snapshot, connectivity, executionEligible: false,
    ...(product === "usdm" && (view.futuresPaperFee !== undefined || view.futuresFallbackFee !== undefined) && {
      futuresPaperFee: (view.futuresPaperFee == null ? null : decodeFuturesFee(view.futuresPaperFee)),
      futuresFallbackFee: (view.futuresFallbackFee == null ? null : decodeFuturesFee(view.futuresFallbackFee)),
    }),
    refreshEnabled: requireBoolean(view.refreshEnabled, "account refresh enabled"), reason: allowNull(view.reason, requireString, "account status") };
}

export function loadBinanceAccount(product: TerminalProduct, signal: AbortSignal, refresh?: { symbol?: string }) {
  return getApiJson(`/terminal/binance-account/${product}${refresh ? "/refresh" : ""}`, (value) => decodeBinanceAccount(value, product), signal,
    (url, init) => fetch(url, { ...init, ...(refresh && { method: "POST", body: JSON.stringify(refresh) }),
      headers: { Accept: "application/json", "X-ArbiX-Account": "read-only", ...(refresh && { "Content-Type": "application/json" }) } }));
}

export function diagnoseBinanceAccount(product: TerminalProduct, signal: AbortSignal) {
  return getApiJson(`/terminal/binance-account/${product}/diagnostic`, (value) => decodeBinanceAccount(value, product), signal,
    (url, init) => fetch(url, { ...init, method: "POST", body: "{}",
      headers: { Accept: "application/json", "X-ArbiX-Account": "read-only", "Content-Type": "application/json" } }));
}

export function loadOperatorSettings(signal: AbortSignal, update?: { revision: number; policy: PaperOperatorPolicy }) {
  return getApiJson("/terminal/settings", decodeOperatorSettings, signal, update === undefined ? undefined : (url, init) => fetch(url,
    { ...init, method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update) }));
}

export const paperControlChanged = "arbix-paper-control-changed";

export async function loadTradingDecisions(filters: URLSearchParams, signal: AbortSignal): Promise<TradingDecisionPage> {
  const response = await fetch(`${API_BASE}/terminal/decision-timeline?${filters}`, { signal });
  const page = requireRecord(await response.json(), "trading decision timeline");
  if (!response.ok) throw new Error(requireString(page.error, "timeline error"));
  const settlements = page.settlements === undefined ? undefined : requireRecord(page.settlements, "strategy settlements");
  return { available: requireBoolean(page.available, "timeline availability"), dropped: requireCount(page.dropped, "missing observations"),
    sessions: researchList(page.sessions, 32).map((value) => requireTimestamp(value, "session start")),
    ...(page.sessionIdentities !== undefined && { sessionIdentities: researchList(page.sessionIdentities, 32).map((value) => {
      const item = requireRecord(value, "timeline session");
      return { id: requireNonEmptyString(item.id, "session identity"), startedAt: requireTimestamp(item.startedAt, "session start"),
        mode: requireOneOf(item.mode, ["paper", "guarded-research", "recovery"] as const, "session type") };
    }) }),
    ...(settlements && { settlements: { limited: requireBoolean(settlements.limited, "settlement sample limit"),
      rows: researchList(settlements.rows, 1024).map((value) => {
        const item = requireRecord(value, "strategy settlement");
        return { product: requireOneOf(item.product, ["spot", "usdm"] as const, "product"),
          strategy: allowNull(item.strategy, requireString, "strategy"), sampleSize: requireCount(item.sampleSize, "closed trades"),
          ...(item.variant !== undefined && { variant: requireNonEmptyString(item.variant, "variant"), wins: requireCount(item.wins, "wins"), losses: requireCount(item.losses, "losses") }),
          net: requireNumericString(item.net, "net P&L"), expectancy: requireNumericString(item.expectancy, "expectancy"),
          drawdown: requireNumericString(item.drawdown, "settled drawdown") };
      }) } }),
    next: allowNull(page.next, requireNonEmptyString, "next timeline page"),
    rows: researchList(page.rows, 24).map((value) => {
      const row = requireRecord(value, "decision timeline row");
      return { key: requireNonEmptyString(row.key, "decision row key"), kind: requireOneOf(row.kind, TRADING_DECISION_KINDS, "decision type"),
        at: requireTimestamp(row.at, "decision time"), session: allowNull(row.session, requireTimestamp, "session time"),
        ...(row.sessionId !== undefined && { sessionId: allowNull(row.sessionId, requireNonEmptyString, "session identity") }),
        ...(row.exitCategory !== undefined && { exitCategory: requireOneOf(row.exitCategory, PAPER_EXIT_CATEGORIES, "exit category") }),
        instrument: allowNull(row.instrument, requireString, "instrument"), strategy: allowNull(row.strategy, requireString, "strategy"),
        timeframe: row.timeframe === null ? null : requireOneOf(row.timeframe, TERMINAL_INTERVALS, "decision timeframe"),
        summary: requireNonEmptyString(row.summary, "decision summary"), detail: row.detail };
    }) };
}

export async function postSpotPaperControl(action: "start" | "stop" | "emergency-stop" | "recover" | "reset", product: "spot" | "usdm" = "spot",
  confirmExit?: true): Promise<void> {
  const response = await fetch(`${API_BASE}/terminal/control/${action}${product === "usdm" ? "?product=usdm" : ""}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmExit }),
  });
  if (!response.ok) {
    const problem: unknown = await response.json();
    throw new Error(isRecord(problem) && typeof problem.error === "string" ? problem.error : "Paper control failed.");
  }
  window.dispatchEvent(new Event(paperControlChanged));
}

export async function postTradingSession(action: "start" | "pause-entries" | "resume-entries" | "stop" | "emergency-stop" | "monitor" | "recover" | "reset" |
  "analyze-residuals" | "stop-residual-analysis" | "quarantine-residuals",
  options?: { durationMinutes?: number; maxTrades?: number; managementMinutes?: number; confirmExit?: true;
    confirmResidualAnalysis?: true; confirmResidualQuarantine?: true }): Promise<TradingSessionView> {
  const response = await fetch(`${API_BASE}/terminal/session/${action}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(options ?? {}),
  });
  const value: unknown = await response.json();
  if (!response.ok) throw new Error(isRecord(value) && typeof value.error === "string" ? value.error : "Session control failed.");
  const session = decodeTradingSession(value);
  window.dispatchEvent(new Event(paperControlChanged));
  return session;
}
