import { directionOf, scaleAt, volumeRatio, type Bar, type Direction, type PatternState, type Pivot } from "./pattern-window.js";

type Line = { first: Pivot; last: Pivot; slope: number };
type Formation = { name: string; upper: Line; lower: Line; start: number; known: number; bias: Direction | null; experimental?: true };
export type ChartPattern = { name: string; direction: Direction | null; state: PatternState; startedAt: number; observedAt: number;
  breakoutAt: number | null; confirmedAt: number | null; stateAt: number; level: number | null; invalidation: number | null;
  strength: number | null; relativeVolume: number | null; failure: "false-breakout" | "structural-invalidation" | null; experimental: boolean };

const line = (first: Pivot, last = first): Line => ({ first, last, slope: last.i === first.i ? 0 : (last.value - first.value) / (last.i - first.i) });
const levelAt = (edge: Line, i: number) => edge.last.value + edge.slope * (i - edge.last.i);

function channels(bars: readonly Bar[], pivots: readonly Pivot[], at: number, atr: number): Formation[] {
  const formed = pivots.filter(({ i, confirmedAt }) => i >= at - 36 && i <= at - 2 && confirmedAt <= bars[at]!.closed);
  const highs = formed.filter(({ side }) => side === "high").slice(-3);
  const lows = formed.filter(({ side }) => side === "low").slice(-3);
  if (highs.length < 2 || lows.length < 2) return [];
  const anchor = (points: Pivot[]) => line(points[0]!, points.at(-1)!);
  const upper = anchor(highs), lower = anchor(lows);
  const start = Math.max(upper.first.i, lower.first.i);
  const end = Math.max(upper.last.i, lower.last.i);
  if (end - start < 6 || at - end > 10 ||
      highs.some((p) => Math.abs(levelAt(upper, p.i) - p.value) > atr * 0.35) ||
      lows.some((p) => Math.abs(levelAt(lower, p.i) - p.value) > atr * 0.35)) return [];
  const initial = levelAt(upper, start) - levelAt(lower, start), width = levelAt(upper, at) - levelAt(lower, at);
  if (initial < atr || width < atr * 0.25) return [];
  const delta = (edge: Line) => edge.slope * (end - start) / atr;
  const high = delta(upper), low = delta(lower);
  const flat = (move: number) => Math.abs(move) <= 0.25;
  const narrow = width <= initial * 0.78;
  const shape = flat(high) && flat(low) ? "rectangle" : narrow && flat(high) && low > 0.35 ? "ascending-triangle" :
    narrow && high < -0.35 && flat(low) ? "descending-triangle" : narrow && high < -0.35 && low > 0.35 ? "symmetrical-triangle" :
      narrow && high > 0.35 && low > high ? "rising-wedge" : narrow && low < -0.35 && high < low ? "falling-wedge" : null;
  const result: Formation[] = [];
  if (shape) result.push({ name: shape, upper, lower, start, known: at, bias: null });
  const first = Math.min(upper.first.i, lower.first.i);
  if (first < 6 || end - first > 20) return result;
  const pole = bars[first]!.c - bars[first - 6]!.c;
  const sign = Math.sign(pole);
  const pullback = sign > 0 ? bars[first]!.c - Math.min(...bars.slice(first, end + 1).map(({ l }) => l)) :
    Math.max(...bars.slice(first, end + 1).map(({ h }) => h)) - bars[first]!.c;
  if (Math.abs(pole) < atr * 3 || pullback > Math.abs(pole) * 0.6) return result;
  const flag = Math.abs(high - low) <= 0.35 && high * sign <= 0.2 && low * sign <= 0.2 && width <= Math.abs(pole) * 0.6;
  if (flag || shape === "symmetrical-triangle") result.push({ name: `${directionOf(sign)}-${flag ? "flag" : "pennant"}`,
    upper, lower, start: first - 6, known: at, bias: directionOf(sign) });
  return result;
}

function reversals(bars: readonly Bar[], pivots: readonly Pivot[], at: number, atr: number, sign: 1 | -1): Formation[] {
  const fresh = pivots.filter(({ i, confirmedAt }) => i >= at - 42 && confirmedAt <= bars[at]!.closed);
  const turning = fresh.filter(({ side }) => side === (sign < 0 ? "high" : "low"));
  const opposite = fresh.filter(({ side }) => side === (sign < 0 ? "low" : "high"));
  const result: Formation[] = [];
  for (const count of [3, 2]) {
    const peaks = turning.slice(-count);
    if (peaks.length !== count) continue;
    const first = peaks[0]!, last = peaks.at(-1)!;
    if (first.i < 5 || last.i - first.i < count * 3 || at - last.i > 8) continue;
    // Peaks and troughs use the same signed comparisons. The neckline requires an intervening confirmed pivot.
    const neck = peaks.slice(1).map((p, i) => opposite.filter((q) => q.i > peaks[i]!.i && q.i < p.i)
      .sort((a, b) => (b.value - a.value) * sign)[0]);
    if (neck.some((p) => !p)) continue;
    const floor = neck[0]!;
    const shoulder = Math.abs(first.value - last.value) <= atr * 0.45;
    const equal = shoulder && peaks.every((p) => Math.abs(p.value - first.value) <= atr * 0.45);
    if ((floor.value - first.value) * sign < atr || (bars[first.i - 5]!.c - first.value) * sign < atr) continue;
    const head = peaks[1]!;
    const symmetric = count === 3 && Math.abs((head.i - first.i) / (last.i - head.i) - 1) <= 0.6;
    const heads = symmetric && shoulder && (first.value - head.value) * sign >= atr * 0.6;
    const name = heads ? sign < 0 ? "head-and-shoulders" : "inverse-head-and-shoulders" : equal ?
      `${count === 3 ? "triple" : "double"}-${sign < 0 ? "top" : "bottom"}` : null;
    if (!name) continue;
    const neckLine = line(floor, neck.at(-1)!);
    const extreme = line([...peaks].sort((a, b) => (a.value - b.value) * sign)[0]!);
    result.push({ name, upper: sign > 0 ? neckLine : extreme, lower: sign > 0 ? extreme : neckLine, start: first.i, known: at, bias: directionOf(sign) });
    break;
  }
  const [left, right] = opposite.slice(-2);
  const handle = turning.at(-1);
  if (!left || !right || !handle || handle.i <= right.i || handle.i > right.i + 8 || right.i - left.i < 12 || at - handle.i > 6 ||
      Math.abs(left.value - right.value) > atr * 0.65) return result;
  const rim = (left.value + right.value) / 2;
  const depth = turning.filter((p) => p.i > left.i && p.i < right.i).sort((a, b) => (a.value - b.value) * sign)[0];
  if (!depth || depth.i < left.i + (right.i - left.i) * 0.25 || depth.i > right.i - (right.i - left.i) * 0.25) return result;
  const drop = (rim - depth.value) * sign;
  const handleDrop = (rim - handle.value) * sign;
  const interior = bars.slice(left.i + 1, right.i);
  if (drop < 2 * atr || handleDrop < atr * 0.25 || handleDrop > drop * 0.45 ||
      interior.filter((bar) => (rim - bar.c) * sign > drop * 0.65).length < Math.ceil(interior.length * 0.25)) return result;
  result.push({ name: sign > 0 ? "cup-and-handle" : "inverse-cup-and-handle", upper: sign > 0 ? line(right) : line(handle),
    lower: sign > 0 ? line(handle) : line(right), start: left.i, known: at, bias: directionOf(sign), experimental: true });
  return result;
}

function evaluate(bars: readonly Bar[], shape: Formation, atr: number): ChartPattern {
  const { known, upper, lower, start, name } = shape;
  const result: ChartPattern = { name, direction: shape.bias, state: "observed", startedAt: bars[start]!.at,
    observedAt: bars[known]!.closed, breakoutAt: null, confirmedAt: null, stateAt: bars[known]!.closed,
    level: null, invalidation: null, strength: null, relativeVolume: null, failure: null, experimental: !!shape.experimental };
  for (let i = known + 1; i < bars.length && i <= known + 12; i++) {
    const bar = bars[i]!;
    const cap = levelAt(upper, i), floor = levelAt(lower, i);
    if (result.breakoutAt === null) {
      const sign = bar.c > cap + atr * 0.2 ? 1 : bar.c < floor - atr * 0.2 ? -1 : 0;
      if (!sign && cap > floor) continue;
      const side = directionOf(sign);
      const edge = sign > 0 ? cap : floor;
      if (cap <= floor || shape.bias && shape.bias !== side) return { ...result, state: "invalidated", stateAt: bar.closed };
      const relativeVolume = volumeRatio(bars, i);
      const strength = (bar.c - edge) * sign / atr;
      if (relativeVolume === null || relativeVolume < 1.2 || (bar.c - bar.o) * sign < atr * 0.4) continue;
      Object.assign(result, { direction: side, state: "awaiting-pullback", stateAt: bar.closed, breakoutAt: bar.closed,
        level: edge, invalidation: edge - sign * atr * 0.35, relativeVolume, strength });
    } else {
      const sign = result.direction === "bullish" ? 1 : -1;
      if ((bar.c - result.invalidation!) * sign <= 0) return { ...result, state: "invalidated", stateAt: bar.closed,
        failure: result.confirmedAt === null ? "false-breakout" : "structural-invalidation" };
      if (result.state === "confirmed") continue;
      const wick = sign > 0 ? bar.l : bar.h;
      if (result.state === "awaiting-pullback" && Math.abs(wick - result.level!) <= atr * 0.35) {
        Object.assign(result, { state: "retest", stateAt: bar.closed });
      } else if (result.state === "retest" && (bar.c - result.level!) * sign >= atr * 0.2 && (bar.c - bar.o) * sign > 0) {
        Object.assign(result, { state: "confirmed", confirmedAt: bar.closed, stateAt: bar.closed });
      }
    }
  }
  return bars.length - 1 > known + 12 ? { ...result, state: "expired", stateAt: bars[known + 13]!.closed } : result;
}

export function chartPatterns(bars: readonly Bar[], pivots: readonly Pivot[]): ChartPattern[] {
  const forms = new Map<string, ChartPattern>();
  const seen = new Set<string>();
  for (let i = Math.max(15, bars.length - 24); i < bars.length; i++) {
    const atr = scaleAt(bars, i);
    if (!atr) continue;
    for (const f of [...channels(bars, pivots, i, atr), ...reversals(bars, pivots, i, atr, 1), ...reversals(bars, pivots, i, atr, -1)]) {
      const identity = [f.name, f.upper.first.i, f.upper.last.i, f.lower.first.i, f.lower.last.i].join("/");
      if (seen.has(identity)) continue;
      seen.add(identity);
      forms.set(f.name, evaluate(bars, f, atr));
    }
  }
  return [...forms.values()].sort((a, b) => b.stateAt - a.stateAt).slice(0, 8);
}
