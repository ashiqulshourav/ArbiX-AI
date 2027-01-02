import { it, expect } from "vitest";
import { references } from "./reference-models.js";
import type { Bar } from "./pattern-window.js";

function bar(i:number,c:number,w=1,step=1,v=10): Bar {
  return {at:i*step,closed:(i+1)*step,o:c-0.1,h:c+w,l:c-w,c,v};
}
function reflect(b:Bar):Bar {
  return {...b,o:400-b.o,c:400-b.c,h:400-b.l,l:400-b.h};
}
it.each([1,-1])("replays causal reference direction %i with no future bars", d=>{
  const mirror=(b:Bar)=>d===1?b:reflect(b);
  const base=Array.from({length:48},(_,i)=>bar(952+i,100+i%2,i<32?4:1));
  const compression=base.map((b,i)=>i<28?{...b,c:b.c+(i%2?2:-2)}:b);
  compression[47]=bar(999,106,2,1,25);
  const flow={funding:0,basisBps:d,oiChange:1,imbalance:d*0.2};
  const result=references(compression.map(mirror),[],1000,flow);
  expect(result.signals).toMatchObject({compression:d,continuation:d});
  expect(references([...compression,bar(1000,1)].map(mirror),[],1000,flow)).toEqual(result);
  const momentum=[...base]; momentum[47]=bar(999,102,0.5,1,20);
  expect(references(momentum.map(mirror),[],1000).signals.momentum).toBe(d);
  const high=Array.from({length:200},(_,i)=>bar(i,100+i*0.1,1,5)).map(mirror);
  const fallback=base.map((b,i)=>i<30?b:bar(952+i,115-(i-30)));
  fallback[46]=bar(998,95);
  fallback[47]=bar(999,115,1,1,20);
  const test=references(fallback.map(mirror),high,1000,{...flow,basisBps:-d,funding:-d});
  expect(test.signals).toMatchObject({pullback:d,reversion:d,contrarian:d});
  expect(references(fallback.map(mirror),high.slice(1),1000).signals.pullback).toBeUndefined();
  expect(references(fallback.slice(8).map(mirror),high,1000).signals.pullback).toBe(d);
  expect(references(fallback.filter((_,i)=>i!==26),high,1000).ready).toBe(false);
});
