import type { BinanceInstrumentId, MarketBook, MarketCandles, MarketTicker, TerminalProduct } from "@arbix/shared-types";

export const activityMinutes = [1, 3, 5, 15] as const;
const minute = 60_000;
const latestAge = 90_000;
const turnoverFloor = 10_000;

type Observation = { at: number; prices: Map<string, number>; turnover: Map<string, number> };
type Activity = { at: number; returns: readonly (number | null)[]; relativeVolume: number; turnover: number;
  volatility: number; depth: number; spread: number; executable: boolean };
export type RankedMarketActivity = { id: BinanceInstrumentId; side: "gainer" | "loser"; rank: number;
  movePercent: number; minutes: typeof activityMinutes[number]; source: "closed-candles" | "ticker-samples" };

/** Discovery only. Exchange time, prices and executable depth are independently checked at admission. */
export class MarketActivity {
  private readonly batches = new Map<TerminalProduct, Observation[]>();
  private readonly details = new Map<BinanceInstrumentId, Activity>();

  sample(product: TerminalProduct, tickers: ReadonlyMap<string, MarketTicker>, at: number) {
    const history = this.batches.get(product) ?? [];
    if (Math.floor(at / minute) <= Math.floor((history.at(-1)?.at ?? -Infinity) / minute)) return;
    const prices = new Map<string, number>();
    const turnover = new Map<string, number>();
    for (const [symbol, ticker] of tickers) {
      const price = Number(ticker.price), observed = ticker.observedAt;
      if (ticker.freshness === "fresh" && observed !== null && observed <= at && at - observed < minute && price > 0 && Number.isFinite(price)) {
        prices.set(symbol, price);
        if (Number(ticker.volume24hQuote) > 0) turnover.set(symbol, Number(ticker.volume24hQuote));
      }
    }
    if (!prices.size) return;
    history.push({ at, prices, turnover });
    while (history.length > 17) history.shift();
    this.batches.set(product, history);
  }

  detail(id: BinanceInstrumentId, series: MarketCandles | undefined, book: MarketBook, at: number) {
    if (book.freshness !== "fresh") return;
    this.details.delete(id);
    if (book.liquidity !== "sufficient") {
      this.remember(id, { at, returns: [], relativeVolume: 1, turnover: 0, volatility: 0, depth: 0, spread: Infinity, executable: false });
      return;
    }
    if (!series || series.interval !== "1m" || series.source === "demo" || series.freshness !== "fresh" || series.observedAt === null) return;
    const end = Math.floor(at / minute) * minute;
    const bars = series.candles.filter((bar) => bar.closeTime < end && bar.closeTime < series.observedAt!).slice(-46);
    if (bars.length !== 46 || bars.some((bar, i) => bar.time !== end - (46 - i) * minute || bar.closeTime !== bar.time + minute - 1)) return;
    const last = bars.at(-1)!;
    const recent = bars.slice(-15), baseline = bars.slice(-45, -15);
    const turnover = (rows: typeof bars) => rows.reduce((sum, bar) => sum + Number(bar.volume) * Number(bar.low), 0);
    const volume = (rows: typeof bars) => rows.reduce((sum, bar) => sum + Number(bar.volume), 0);
    const baselineVolume = volume(baseline);
    const recentVolume = turnover(recent);
    const depth = Math.min(Number(book.bestBid) * Number(book.bidDepth), Number(book.bestAsk) * Number(book.askDepth));
    if (baselineVolume <= 0 || !Number.isFinite(recentVolume) || !Number.isFinite(depth)) return;
    const returns = activityMinutes.map((span) => (Number(last.close) / Number(bars.at(-span - 1)!.close) - 1) * 100);
    const volatility = recent.reduce((sum, bar) => sum + (Number(bar.high) - Number(bar.low)) / Number(bar.open), 0) * 100 / recent.length;
    this.remember(id, { at, returns, relativeVolume: volume(recent) * 2 / baselineVolume, turnover: recentVolume,
      volatility, depth, spread: Number(book.spreadBps ?? Infinity), executable: true });
  }

  private remember(id: BinanceInstrumentId, observation: Activity) {
    this.details.set(id, observation);
    if (this.details.size > 24) this.details.delete(this.details.keys().next().value!);
  }

  rank(product: TerminalProduct, tickers: ReadonlyMap<string, MarketTicker>, now: number,
    permitted: (id: BinanceInstrumentId) => boolean,
    feeBps?: (id: BinanceInstrumentId) => number | null): RankedMarketActivity[] {
    const history = this.batches.get(product);
    const latest = history?.at(-1);
    if (!latest || now - latest.at >= latestAge || now < latest.at) return [];
    const bucket = Math.floor(latest.at / minute);
    const priors = activityMinutes.map((span) => history!.find(({ at }) => Math.floor(at / minute) === bucket - span));
    const gainers: (Omit<RankedMarketActivity, "rank"> & { score: number })[] = [];
    const losers: typeof gainers = [];
    for (const [symbol, price] of latest.prices) {
      const id = `binance:${product}:${symbol}` as BinanceInstrumentId;
      const ticker = tickers.get(symbol);
      const daily = Number(ticker?.volume24hQuote);
      if (!Number.isFinite(daily) || daily < 10_000_000 || Number(ticker?.spreadBps ?? 0) > 25 || !permitted(id)) continue;
      const detailed = this.details.get(id);
      const detail = detailed && now >= detailed.at && now - detailed.at < 15_000 ? detailed : undefined;
      if (detail && (!detail.executable || detail.depth < 20 || detail.spread > 25 || detail.turnover < turnoverFloor)) continue;
      const returns = detail?.returns ?? priors.map((prior) => {
        const previous = prior?.prices.get(symbol);
        return previous ? (price / previous - 1) * 100 : null;
      });
      // Use the prevailing move across horizons. A brief pullback must not flip a sustained trend.
      const net = returns.reduce<number>((sum, v) => sum + (v ?? 0), 0);
      if (!Number.isFinite(net) || !net) continue;
      const horizon = returns.findIndex(value => value !== null && value * net > 0);
      const move = returns[horizon];
      if (!move) continue;
      const spread = detail?.spread ?? Number(ticker?.spreadBps ?? 0);
      const fees = feeBps ? feeBps(id) : 0;
      if (fees === null || !Number.isFinite(fees) || fees < 0 || !Number.isFinite(spread) || spread < 0) continue;
      const friction = spread + fees + 6;
      if (!returns.some(v => v !== null && Math.sign(net) * v * 100 > friction)) continue;
      const prior = priors[0]?.turnover.get(symbol);
      // Rolling 24h quote turnover change is only a discovery proxy. Closed bars supersede it.
      const flow = prior ? Math.max(0, daily - prior) * 1440 / daily : 0;
      const participation = detail ? Math.min(4, detail.relativeVolume) * Math.log10(detail.turnover) / 4 :
        1 + Math.min(1, flow);
      const volatility = detail?.volatility ?? Math.max(...returns.map(v => Math.abs(v ?? 0)));
      const liquidity = detail ? Math.min(2, Math.log10(detail.depth)) : 1;
      const score = Math.abs(net) * Math.log10(daily) * participation * liquidity *
        (1 + Math.min(1, volatility)) / (1 + friction / 10);
      (move > 0 ? gainers : losers).push({ id, score, side: move > 0 ? "gainer" : "loser", movePercent: move,
        minutes: activityMinutes[horizon]!, source: detail ? "closed-candles" : "ticker-samples" });
    }
    const sorted = (rows: typeof gainers) => rows.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, 4)
      .map(({ id, side, movePercent, minutes, source }, index) => ({ id, side, movePercent, minutes, source, rank: index + 1 }));
    const up = sorted(gainers), down = sorted(losers);
    return Array.from({ length: Math.max(up.length, down.length) }, (_, i) => [up[i], down[i]])
      .flat().filter((row): row is RankedMarketActivity => row !== undefined);
  }
}
