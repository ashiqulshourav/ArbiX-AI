import { expect, it } from "vitest";
import { summarizeBook, summarizeCandles } from "../market/market-features.js";
import { profitRoom, structuralRoom } from "./profit-room.js";

const end = Date.UTC(2026, 10, 1);
it.each([1,-1])("checks profit room against independent direction %i, depth and adverse costs", sign => {
  const bars = Array.from({length:45},(_,i)=>{
    const time=end-(45-i)*60000, price=100+(i-44)*sign;
    return {time,closeTime:time+59999,open:String(price),close:String(price),high:String(price+1),low:String(price-1),volume:"100"};
  });
  const series=summarizeCandles(bars,"1m",end,end,"cached");
  const book=summarizeBook({updateId:1,bids:[{price:"99.99",quantity:"8"}],asks:[{price:"100",quantity:"8"}]},end,end,"cached","0.1");
  const rates={buy:"0.0005",sell:"0.0005"};
  const screen=profitRoom(series,book,end,rates)!;
  const signal={instrumentId:"binance:usdm:ETHUSDT" as const,side:sign===1?"LONG" as const:"SHORT" as const,
    entry:"100",stop:String(100-sign),target:String(100+4*sign)};
  expect(screen.reject(signal)).toBeNull();
  expect(screen.reject({...signal,target:String(100+sign)})).toMatch(/1.25/);
  expect(screen.reject({...signal,side:sign===1?"SHORT":"LONG"})).toMatch(/friction/);
  expect(profitRoom(series,book,end+15000,rates)).toBeNull();
  expect(profitRoom(series,{...book,askDepth:"0.01"},end,rates)).toBeNull();
  expect(profitRoom(series,book,end,undefined)).toBeNull();
  const context = { interval:"1h" as const, confirmedAt:end, direction:"bullish" as const,
    support:"96",resistance:"104",zones:[],previousDay:null,breakout:undefined,pattern:"no confirmed pattern" as const,
    supportLine:null,resistanceLine:null };
  const shortlist = (c:typeof context) => structuralRoom(signal.instrumentId,screen,[series],[c],end,"0.01");
  // The high equals the ask, while the low sits one tick above the bid.
  const cleared = summarizeCandles(bars.map((b,i)=>i===43?{...b,high:sign===1?"99.5":b.high,low:sign===-1?"100.5":b.low}:b),
    "1m",end,end,"cached");
  const check = (c:typeof context) => structuralRoom(signal.instrumentId,screen,[cleared],[c],end,"0.01");
  expect(check(context)).toMatchObject([{side:signal.side}]);
  expect(check({...context,resistance:"100.3",support:"99.7"})).toEqual([]);
  expect(check({...context,confirmedAt:end+3600000})).toEqual([]);
  expect(structuralRoom("binance:spot:ETHUSDT",screen,[cleared],[context],end,"0.01").length).toBe(sign===1?1:0);
  expect(shortlist(context).length).toBe(sign===1?0:1);
});
