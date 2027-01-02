// Offline comparators only. Each call receives the closed prefix for one instrument.
import type { Bar } from "./pattern-window.js";

type Flow = { funding: number; basisBps: number; oiChange: number; imbalance: number; ratio?: number };
type Side = 1 | -1;
export type Reference = "pullback" | "compression" | "momentum" | "reversion" | "continuation" | "contrarian";
const avg = (x: number[]) => x.reduce((a,b) => a+b,0)/x.length;
function ema(x: number[], n: number) {
  const out = [avg(x.slice(0,n))];
  for (const v of x.slice(n)) out.push(out.at(-1)! + (v-out.at(-1)!)*2/(n+1));
  return out;
}
const high = (x: Bar[]) => Math.max(...x.map(b=>b.h));
const low = (x: Bar[]) => Math.min(...x.map(b=>b.l));
function rsi(x: number[]) {
  const d = x.slice(-14).map((v,i)=>v-x[x.length-15+i]!);
  const total = d.reduce((s,v)=>s+Math.abs(v),0);
  return total ? d.reduce((s,v)=>s+Math.max(0,v),0)*100/total : 50;
}
function contiguous(x: Bar[], at: number) {
  const width = x[0]!.closed-x[0]!.at;
  return width>0 && x.at(-1)!.closed===Math.floor(at/width)*width &&
    x.every((b,i)=>b.closed-b.at===width && (!i || b.at===x[i-1]!.closed));
}
export function references(input: Bar[], higher: Bar[], at: number, flow?: Flow) {
  const signals: Partial<Record<Reference, Side>> = {};
  const bars=input.filter(b=>b.closed<=at).slice(-48);
  const h=higher.filter(b=>b.closed<=at).slice(-250);
  if (bars.length<40 || !contiguous(bars,at)) return { signals, trendReady:false, ready:false };
  const trendReady=h.length>=200 && contiguous(h,at) && h[0]!.closed-h[0]!.at>bars[0]!.closed-bars[0]!.at;
  const last=bars.at(-1)!, prev=bars.at(-2)!, range=bars.slice(-22,-2);
  const x=bars.map(b=>b.c), hx=h.map(b=>b.c);
  const d: Side=last.c>last.o ? 1 : -1;
  const tr=bars.slice(1).map((b,i)=>Math.max(b.h,bars[i]!.c)-Math.min(b.l,bars[i]!.c));
  const atr=avg(tr.slice(-15,-1)), base=avg(range.map(b=>b.v));
  if (!(atr>0 && base>0) || last.c===last.o) return {signals,trendReady,ready:true};
  const edge=d===1 ? low(range) : high(range);
  const reject=d===1 ? prev.l<=edge && last.c>edge && last.c>prev.c : prev.h>=edge && last.c<edge && last.c<prev.c;
  const before=rsi(x.slice(0,-1)), now=rsi(x);
  const recovery=d===1 ? before<45 && now>=45 : before>55 && now<=55;
  if (reject && (d===1 ? before<35 : before>65) && d*(now-before)>0) signals.reversion=d;
  if (trendReady && reject && recovery && last.v>=base &&
      d*(ema(hx,50).at(-1)!-ema(hx,200).at(-1)!)>0 &&
      (d===1 ? low(h.slice(-10))>low(h.slice(-20,-10)) : high(h.slice(-10))<high(h.slice(-20,-10)))) signals.pullback=d;
  const width=(v:number[])=>{const m=avg(v);return 4*Math.sqrt(avg(v.map(a=>(a-m)**2)))};
  const breakout=d===1 ? last.c>high(bars.slice(-21,-1)) : last.c<low(bars.slice(-21,-1));
  if (breakout && atr<avg(tr.slice(-29,-15)) && width(x.slice(-21,-1))<width(x.slice(-36,-16)) &&
      tr.at(-1)!>atr && last.v>=1.5*base) signals.compression=d;
  const move=d*(last.c-prev.c)/atr;
  const macd=ema(x,12).at(-1)!-ema(x,26).at(-1)!;
  if (move>=0.5 && move<=2 && d*(ema(x,5).at(-1)!-ema(x,9).at(-1)!)>0 && d*macd/atr>0 &&
      d*(now-50)>0 && d*(now-50)<30 && last.v>Math.max(prev.v,base) &&
      (d===1 ? last.h-last.c : last.c-last.l)<0.5*atr) signals.momentum=d;
  if (flow && d*flow.imbalance>0 && flow.oiChange>0) {
    if (breakout && last.v>base && flow.basisBps*d>=0) signals.continuation=d;
    if (reject && flow.funding*d<0 && flow.basisBps*d<0 &&
        (flow.ratio===undefined || (flow.ratio-1)*d<0)) signals.contrarian=d;
  }
  return {signals,trendReady,ready:true};
}
