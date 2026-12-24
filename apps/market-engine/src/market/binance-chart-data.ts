import { Decimal } from "decimal.js";
import { TERMINAL_CANDLE_LIMIT, TERMINAL_CHART_MAX_AGE, type TerminalCandle, type TerminalChart,
  type FuturesDataDiagnostic, type TerminalInterval, type TerminalProduct } from "@arbix/shared-types";
import { marketCandleStart } from "./candle-window.js";
import { FuturesPublicError, futuresDiagnostic, readFuturesPublic } from "./futures-public-data.js";

type Series = { candles: TerminalCandle[]; observedAt: number; marketMark?: TerminalChart["marketMark"] };
const cacheLimit = 8;
const decimal = /^\d+(\.\d+)?$/;

export class BinanceChartData {
  private readonly cache = new Map<string, Series>();
  private pending?: { key: string; task: Promise<Series | undefined> };
  private readonly issues = new Map<string, FuturesDataDiagnostic>();

  constructor(private readonly request: typeof fetch = fetch) {}

  peek(symbol: string, interval: TerminalInterval, product: TerminalProduct): Series | undefined {
    return this.cache.get(`${product}:${symbol}:${interval}`);
  }

  get(symbol: string, interval: TerminalInterval, now: number, signal?: AbortSignal, product: TerminalProduct = "spot",
    includeMark = true): Promise<Series | undefined> {
    const key = `${product}:${symbol}:${interval}`;
    const cached = this.peek(symbol, interval, product);
    const reusable = cached && cached.observedAt <= now && now - cached.observedAt < TERMINAL_CHART_MAX_AGE &&
      marketCandleStart(cached.observedAt, interval) === marketCandleStart(now, interval);
    if (!signal || signal.aborted || reusable &&
        (product === "spot" || !includeMark || cached.marketMark !== undefined)) return Promise.resolve(cached);
    if (this.pending) return this.pending.key === key ? this.pending.task : Promise.resolve(cached);
    const load = reusable && product === "usdm" && includeMark
      ? this.loadMark(symbol, AbortSignal.any([signal, AbortSignal.timeout(3_500)]))
        .then((marketMark) => ({ ...cached, marketMark }))
      : this.load(symbol, interval, signal, product, includeMark);
    const task = load.then((result) => {
      if (signal.aborted || !result) return cached;
      this.cache.delete(key);
      this.cache.set(key, result);
      if (this.cache.size > cacheLimit) this.cache.delete(this.cache.keys().next().value!);
      return result;
    }).finally(() => { this.pending = undefined; });
    this.pending = { key, task };
    return task;
  }

  async drain(): Promise<void> { await this.pending?.task; }

  futuresIssue(symbol: string, interval: TerminalInterval) {
    return this.issues.get(`${symbol}:${interval}`);
  }

  private async load(symbol: string, interval: TerminalInterval, signal: AbortSignal, product: TerminalProduct,
    includeMark: boolean): Promise<Series | undefined> {
    const params = { symbol, interval, limit: String(TERMINAL_CANDLE_LIMIT) };
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(3_500)]);
    // The response can arrive after a boundary even when the exchange serialized it before the close.
    const observedAt = Date.now();
    const issueKey = `${symbol}:${interval}`;
    try {
      let raw: unknown;
      if (product === "usdm") raw = await readFuturesPublic(this.request, "klines", params, signal);
      else {
        const response = await this.request(`https://data-api.binance.vision/api/v3/klines?${new URLSearchParams(params)}`,
          { signal: requestSignal, redirect: "error" });
        if (!response.ok) { await response.body?.cancel(); return undefined; }
        raw = await response.json();
      }
      if (!Array.isArray(raw) || !raw.length || raw.length > TERMINAL_CANDLE_LIMIT) throw new FuturesPublicError("klines", "invalid");
      const candles: TerminalCandle[] = [];
      let priorClose = -1;
      for (const row of raw) {
        if (!Array.isArray(row) || row.length < 7) throw new FuturesPublicError("klines", "invalid");
        const [time, open, high, low, close, volume, closeTime] = row;
        if (!Number.isSafeInteger(time) || time <= 0 || time <= priorClose || !Number.isSafeInteger(closeTime) || closeTime < time ||
            closeTime > 8.64e15 || ![open, high, low, close, volume].every((value) => typeof value === "string" && decimal.test(value))) {
          throw new FuturesPublicError("klines", "invalid");
        }
        const top = new Decimal(high);
        const bottom = new Decimal(low);
        if (!bottom.gt(0) || top.lt(bottom) || [open, close].some((value) => new Decimal(value).lt(bottom) || new Decimal(value).gt(top))) {
          throw new FuturesPublicError("klines", "invalid");
        }
        candles.push({ time, open, high, low, close, volume, closeTime });
        priorClose = closeTime;
      }
      this.issues.delete(issueKey);
      return product === "spot" || !includeMark ? { candles, observedAt }
        : { candles, observedAt, marketMark: await this.loadMark(symbol, requestSignal) };
    } catch (error) {
      if (product === "usdm" && !signal.aborted) {
        this.issues.delete(issueKey);
        this.issues.set(issueKey, futuresDiagnostic(error instanceof FuturesPublicError ? error : new FuturesPublicError("klines", "invalid"),
          "klines", symbol));
        if (this.issues.size > cacheLimit) this.issues.delete(this.issues.keys().next().value!);
      }
      return undefined;
    }
  }

  private async loadMark(symbol: string, signal: AbortSignal): Promise<NonNullable<Series["marketMark"]> | null> {
    try {
      const query = new URLSearchParams({ symbol });
      const response = await this.request(`https://fapi.binance.com/fapi/v1/premiumIndex?${query}`, { signal, redirect: "error" });
      if (!response.ok) {
        await response.body?.cancel();
        return null;
      }
      const mark = await response.json() as { symbol?: unknown; markPrice?: unknown; time?: unknown };
      if (mark.symbol !== symbol || typeof mark.markPrice !== "string" || !decimal.test(mark.markPrice) ||
          !new Decimal(mark.markPrice).gt(0) || typeof mark.time !== "number" || !Number.isSafeInteger(mark.time) ||
          mark.time <= 0 || mark.time > Date.now() + 5_000) return null;
      return { price: mark.markPrice, time: mark.time };
    } catch {
      return null;
    }
  }
}
