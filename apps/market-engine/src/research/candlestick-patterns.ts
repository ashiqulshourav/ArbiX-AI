import { directionOf, scaleAt, type Bar, type Direction } from "./pattern-window.js";

type Shape = { name: string; sign: -1 | 0 | 1; count: 1 | 2 | 3 };
export type CandlePattern = { name: string; direction: Direction | null; location: "support" | "resistance" | "middle";
  observedAt: number; confirmedAt: number | null; invalidation: number | null };
const body = (bar: Bar) => Math.abs(bar.c - bar.o);
const range = (bar: Bar) => bar.h - bar.l;
const upper = (bar: Bar) => bar.h - Math.max(bar.o, bar.c);
const lower = (bar: Bar) => Math.min(bar.o, bar.c) - bar.l;
const long = (bar: Bar, atr: number) => body(bar) >= atr * 0.55 && body(bar) >= range(bar) * 0.58;

function shapes(bars: readonly Bar[], i: number, atr: number): Shape[] {
  const [a, b, c] = bars.slice(i - 2, i + 1) as [Bar, Bar, Bar];
  if (!range(c)) return [];
  const result: Shape[] = [];
  const add = (name: string, sign: Shape["sign"], count: Shape["count"]) => result.push({ name, sign, count });
  const small = body(c) <= range(c) * 0.3;
  if (body(c) <= range(c) * 0.1) {
    if (lower(c) >= range(c) * 0.75) add("dragonfly-doji", 1, 1);
    else if (upper(c) >= range(c) * 0.75) add("gravestone-doji", -1, 1);
    else add(Math.min(upper(c), lower(c)) >= range(c) * 0.35 ? "long-legged-doji" : "doji", 0, 1);
  } else {
    if (small && lower(c) >= body(c) * 2 && upper(c) <= range(c) * 0.18) {
      add("hammer", 1, 1); add("hanging-man", -1, 1);
    }
    if (small && upper(c) >= body(c) * 2 && lower(c) <= range(c) * 0.18) {
      add("inverted-hammer", 1, 1); add("shooting-star", -1, 1);
    }
    if (small && lower(c) >= range(c) * 0.6) add("lower-wick-rejection", 1, 1);
    if (small && upper(c) >= range(c) * 0.6) add("upper-wick-rejection", -1, 1);
  }
  for (const sign of [1, -1] as const) {
    const advancing = (bar: Bar) => (bar.c - bar.o) * sign > 0;
    const opposing = (bar: Bar) => (bar.c - bar.o) * sign < 0;
    const named = (name: string) => `${directionOf(sign)}-${name}`;
    const inside = (inner: Bar, outer: Bar) => Math.max(inner.o, inner.c) <= Math.max(outer.o, outer.c) &&
      Math.min(inner.o, inner.c) >= Math.min(outer.o, outer.c);
    if (advancing(c) && opposing(b)) {
      if (inside(b, c) && body(c) > body(b) && body(c) >= atr * 0.4) add(named("engulfing"), sign, 2);
      if (inside(c, b) && body(c) <= body(b) * 0.55 && long(b, atr)) add(named("harami"), sign, 2);
      if (Math.abs(sign > 0 ? b.l - c.l : b.h - c.h) <= atr * 0.12 && body(c) >= atr * 0.18) {
        add(sign > 0 ? "tweezer-bottom" : "tweezer-top", sign, 2);
      }
    }
    if (advancing(c) && long(c, atr) && (upper(c) + lower(c)) <= range(c) * 0.1) add(named("marubozu"), sign, 1);
    if (opposing(a) && long(a, atr) && body(b) <= body(a) * 0.35 &&
        (b.c - a.c) * sign <= atr * 0.25 && advancing(c) && long(c, atr) && (c.c - (a.o + a.c) / 2) * sign > 0) {
      add(sign > 0 ? "morning-star" : "evening-star", sign, 3);
    }
    const opensInside = (current: Bar, prior: Bar) => (current.o - prior.o) * sign > 0 && (prior.c - current.o) * sign >= 0;
    if ([a, b, c].every((bar) => advancing(bar) && long(bar, atr) && (sign > 0 ? upper(bar) : lower(bar)) <= range(bar) * 0.22) &&
        opensInside(b, a) && opensInside(c, b) && (b.c - a.c) * sign > 0 && (c.c - b.c) * sign > 0) {
      add(sign > 0 ? "three-white-soldiers" : "three-black-crows", sign, 3);
    }
  }
  return result;
}

export function candlestickPatterns(bars: readonly Bar[]): CandlePattern[] {
  const result: CandlePattern[] = [];
  for (let i = Math.max(18, bars.length - 4); i < bars.length; i++) {
    const atr = scaleAt(bars, i - 2);
    if (!atr) continue;
    for (const { name, sign, count } of shapes(bars, i, atr)) {
      const first = i + 1 - count;
      const pattern = bars.slice(first, i + 1);
      const context = bars.slice(first - 10, first);
      const min = Math.min(...pattern.map(({ l }) => l)), max = Math.max(...pattern.map(({ h }) => h));
      const prior = context.at(-1)!.c - context.at(-6)!.c;
      const support = min <= Math.min(...context.map(({ l }) => l)) + atr * 0.35;
      const resistance = max >= Math.max(...context.map(({ h }) => h)) - atr * 0.35;
      const continuation = name.endsWith("marubozu");
      if (sign && (!continuation && (prior * sign > -atr * 0.45 || (sign > 0 ? !support : !resistance)) ||
        continuation && (prior * sign < atr * 0.45 || (sign > 0 ? !resistance : !support)))) continue;
      const confirm = bars[i + 1];
      const level = sign > 0 ? max : min;
      const invalidation = sign > 0 ? min : max;
      const confirmed = !!sign && confirm && (confirm.c - level) * sign > 0 && (confirm.c - confirm.o) * sign > 0;
      if (sign && bars.slice(i + 1).some(({ c }) => (c - invalidation) * sign <= 0)) continue;
      result.push({ name, direction: sign ? directionOf(sign) : null, location: support ? "support" : resistance ? "resistance" : "middle",
        observedAt: bars[i]!.closed, confirmedAt: confirmed ? confirm.closed : null, invalidation: sign ? invalidation : null });
    }
  }
  return result.reverse().slice(0, 8);
}
