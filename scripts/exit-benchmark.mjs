// Isolated exit sensitivity study. No session, account, order interface or ledger.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {Decimal as D} from '../apps/market-engine/node_modules/decimal.js/decimal.mjs'
import {references} from '../apps/market-engine/src/research/reference-models.ts'
import {structuralEntry,structuralRewardRejection} from '../apps/market-engine/src/research/structure-entry.ts'
import {strategyDefinition} from '../apps/market-engine/src/research/strategies.ts'
import {priceAction} from '../apps/market-engine/src/research/price-action.ts'
import {summarizeCandles} from '../apps/market-engine/src/market/market-features.ts'
import {summarizeMarketStructure} from '../apps/market-engine/src/market/market-structure.ts'
import {classifyMarketRegime} from '../apps/market-engine/src/market/market-regime.ts'
import {fastEntryLimit} from '../apps/market-engine/src/market/entry-price.ts'
const directory=process.argv[2]??'tmp/rc23-reassessment'
const read=name=>readFileSync(directory+'/'+name+'.csv','utf8').trim().split(/\r?\n/).filter(x=>/^\d/.test(x)).map(x=>x.split(',').map(Number))
const snap=(p,t,d)=>new D(p).div(t)[d===1?'ceil':'floor']().mul(t).toNumber()
const count=(m,k)=>m[k]=(m[k]??0)+1
const samples=[],gates={}
function aggregate(tape){
 const bars=[]
 for(let i=0;i<tape.candles.length;i+=5){
  const g=tape.candles.slice(i,i+5),at=g[0].time
  assert(g.length===5&&g.every((c,k)=>c.time===at+k*60000&&c.closeTime===c.time+59999))
  bars.push({at,closed:at+300000,o:+g[0].open,c:+g[4].close,h:Math.max(...g.map(x=>+x.high)),l:Math.min(...g.map(x=>+x.low)),v:g.reduce((s,x)=>s+Number(x.volume),0)})
 }
 return bars
}
function depthCheck(book,at,d,qty,limit,tick){
 if(!book||book.observedAt<at||book.availableAt<book.observedAt||book.availableAt-at>5000||
    !(+book.bids[0]?.price<+book.asks[0]?.price))return false
 let left=new D(qty),value=new D(0)
 for(const {price,quantity} of d===1?book.asks:book.bids){
  if(!new D(price).mod(tick).isZero()||!(+quantity>0))return false
  const part=D.min(quantity,left)
  value=value.plus(part.mul(price));left=left.minus(part)
  if(left.isZero())return value.div(qty).mul(d===1?'1.0003':'0.9997').minus(limit).mul(d).lte(0)
 }
 return false
}
const depthMode=process.argv.includes('--depth')
const datasets=depthMode?readdirSync(directory).filter(f=>f.endsWith('-tape.json')).map(file=>{
 const tape=JSON.parse(readFileSync(directory+'/'+file))
 return {tape,symbol:tape.scope.symbol,month:tape.day}
}):['2025-03','2025-06','2025-09'].flatMap(month=>['XRPUSDT','STRKUSDT'].map(symbol=>({month,symbol})))
for(const {symbol,month,tape} of datasets){
 const spot=symbol==='XRPUSDT',tick=tape?+tape.scope.tick:(spot ? .0001 : .00001),rate=spot ? .001 : .0005
 const id='binance:'+(spot?'spot':'usdm')+':'+symbol
 const funding=spot||tape?[]:read(symbol+'-fundingRate-'+month)
 const bars=tape?aggregate(tape):read(symbol+'-5m-'+month).map(([ts,o,h,l,c,v])=>{
  const at=ts>1e15?ts/1000:ts
  return {at,closed:at+300000,o,h,l,c,v}
 })
 const hourly=[], candles=bars.map((b,i)=>{
  if(i)assert.equal(b.at,bars[i-1].closed)
  return {time:b.at,closeTime:b.closed-1,open:String(b.o),close:String(b.c),high:String(b.h),low:String(b.l),volume:String(b.v)}
 })
 for(let i=0;i+12<=bars.length;i+=12){
  const g=bars.slice(i,i+12)
  hourly.push({at:g[0].at,closed:g[11].closed,c:g[11].c,o:g[0].o,h:Math.max(...g.map(b=>b.h)),l:Math.min(...g.map(b=>b.l)),v:g.reduce((s,b)=>s+b.v,0)})
 }
 const hours=hourly.map(b=>({time:b.at,closeTime:b.closed-1,open:String(b.o),high:String(b.h),low:String(b.l),close:String(b.c),volume:String(b.v)}))
 let next=tape?0:2400
 for(let i=tape?0:2400;i<bars.length-(tape?0:26);i++){
  const b=bars[i],at=b.closed,n=Math.floor((i+1)/12)
  if(tape&&at<tape.start+16*60000)continue
  count(gates,'observations')
  const books=tape?.quotes[(at-tape.start)/60000]
  const signals=references(bars.slice(i-47,i+1),hourly.slice(Math.max(0,n-250),n),at).signals
  for(const [model,d] of Object.entries(signals)){
   if(spot&&d<0)continue
   count(gates,'technical')
   if(i<next){count(gates,'overlap');continue}
   const key=({compression:'breakout',pullback:'trend-following',reversion:'mean-reversion',momentum:'momentum'})[model]
   const rule=strategyDefinition(key),duration=Math.min(24,rule.maxBars)
   const current=summarizeCandles(candles.slice(i-89,i+1),'5m',at,at,'cached')
   const higher=summarizeCandles(hours.slice(n-90,n),'1h',at,at,'cached')
   const atr=Number(current.indicators.values.atr)
   assert(atr>0)
   if(tape&&!books?.[250]){count(gates,'missing depth');continue}
   const ask=tape?+books[250].asks[0].price:snap(bars[i+1].o+tick/2,tick,1)
   const bid=tape?+books[250].bids[0].price:snap(bars[i+1].o-tick/2,tick,-1)
   const quote=d===1?ask:bid,entry=+fastEntryLimit(new D(quote),new D(tick),d)
   assert(Math.abs(entry-snap(new D(quote).mul(d===1?'1.0003':'0.9997'),tick,d))<1e-9)
   const cap=entry*(1-d*rule.stopBps/10000)
   const side=d===1?(spot?'BUY':'LONG'):'SHORT'
   const frame={id,interval:'5m',at,fastVolume:true,price:new D(b.c),atrBps:new D(atr).mul(10000).div(b.c),book:{bid:new D(bid),ask:new D(ask)},
    rangeHigh:new D(Math.max(...bars.slice(i-20,i).map(v=>v.h))),rangeLow:new D(Math.min(...bars.slice(i-20,i).map(v=>v.l))),confirmedAt:at}
   const invalidation=model==='compression'?+(d===1?frame.rangeHigh:frame.rangeLow):d===1?Math.min(b.l,bars[i-1].l):Math.max(b.h,bars[i-1].h)
   const stop=snap(new D(invalidation).minus(D.max(tick,new D(atr).div(10)).mul(d)),tick,-d)
   const drift=Math.min(50,Math.max(10,+frame.atrBps/2))
   if([entry,quote].some(p=>Math.abs(p/b.c-1)*10000>drift)||Math.abs(entry/quote-1)*10000>drift){count(gates,'drift');continue}
   if((stop-cap)*d<0||((d===1?bid:ask)-stop)*d<=0){count(gates,'stop');continue}
   const plan=structuralEntry({side,instrumentId:id,strategyId:key,entry:String(quote),decision:'conditional',context:[],stop:String(cap)},frame,
     [priceAction(id,current,at),priceAction(id,higher,at)].filter(Boolean),summarizeMarketStructure(id,current,at),String(tick),{invalidation})
   if(plan.entryPolicy)assert(Math.abs(+plan.stop-stop)<1e-9)
   const step=tape?+tape.scope.step:0.1
   const qty=+new D('11.9').div(entry).div(step).floor().mul(step)
   const sellable=spot?+new D(qty).mul('0.999').div(step).floor().mul(step):qty
   if(tape&&(!depthCheck(books[250],at,d,qty,entry,tick)||!depthCheck(books[1500],at,d,qty,entry,tick))){
    count(gates,'depth or cap');continue
   }
   const fee=(v)=>Math.ceil(v*rate*1e8)/1e8
   const reserve=spot?0:entry*qty*.001*(1+Math.ceil(duration/12))
   const stress=p=>snap(new D(p).mul(spot?'0.998':d===1?'0.99':'1.01'),tick,-d)
   const slipped=p=>snap(new D(p).mul(spot?'0.998':d===1?'0.9997':'1.0003'),tick,-d)
   function pnl(exit,fund){
    const cash=spot?exit*sellable-qty*entry-fee(exit*sellable):d*(exit-entry)*qty-fee(entry*qty)-fee(exit*qty)-fund
    const independent=new D(exit).mul(sellable).minus(new D(entry).mul(qty)).mul(d)
     .minus(fee(exit*sellable)).minus(spot?0:fee(entry*qty)+fund)
    assert(Math.abs(+independent-cash)<1e-9)
    return cash
   }
   const regime=classifyMarketRegime(id,'5m',current.indicators,at).primary.regime
   const sample={month,symbol,model,side,regime,at,entry,qty,sellable,stop,structural:plan.target,atr:snap(entry+d*3*atr,tick,-d),results:{}}
   for(const name of ['structural','atr','trail','signal']){
    const target=name==='structural'?+plan.target:sample.atr
    if(!target){sample.results[name]={block:plan.reason};continue}
    const out=slipped(target),bad=stress(stop)
    const extra=spot?0:fee(Math.max(bad,target,entry)*qty)
    const reward=pnl(out,reserve)-(spot?0:extra-fee(out*qty))
    const risk=-pnl(bad,reserve)+(spot?0:extra-fee(bad*qty))
    const reject=structuralRewardRejection(new D(reward),new D(risk),'1.0')
    assert.equal(!reject,reward>=.01&&risk>0&&reward>=risk)
    const block=([entry*qty,bad*sellable,out*sellable].some(v=>v<(tape?+tape.scope.minimumNotional:5))?'notional':risk>(spot ? .30 : .50)?'risk':reject)
    if(block){sample.results[name]={block,risk,reward};continue}
    if(tape){sample.results[name]={risk,reward,depthOnly:true};continue}
    let sl=stop,exit,reason,j
    for(j=i+1;j<=i+duration;j++){
     const x=bars[j]
     if(d===1?x.l<=sl:x.h>=sl){exit=slipped(d===1?Math.min(sl,x.o):Math.max(sl,x.o));reason='stop';break}
     if(d===1?x.h>=target:x.l<=target){exit=out;reason='target';break}
     if(name==='trail')sl=d*Math.max(d*sl,d*snap(x.c-d*1.5*atr,tick,-d))
     if(j===i+duration||name==='signal'&&(d===1?x.c<bars[j-1].l:x.c>bars[j-1].h)){
      reason=j===i+duration?'timeout':'reversal';exit=slipped(bars[++j].o);break
     }
    }
    const fund=funding.filter(([t])=>t>at&&t<bars[j].closed).reduce((s,[,,r])=>s+entry*qty*d*r,0)
    sample.results[name]={net:pnl(exit,fund),reason,reward,risk,exit,fund}
   }
   samples.push(sample)
   next=i+duration+1 // common embargo independent of future outcome
  }
 }
}
console.log(JSON.stringify({gates,samples}))
