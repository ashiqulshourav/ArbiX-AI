// Offline paired comparison. Does not construct an executor or open any database.
import { readdirSync,readFileSync } from 'node:fs'
import { Decimal as D } from '../apps/market-engine/node_modules/decimal.js/decimal.mjs'
import { references } from '../apps/market-engine/src/research/reference-models.ts'
import { experimentalSetups,experimentNames,threeMinuteSeries } from '../apps/market-engine/src/research/experimental-paper.ts'
import { assessMomentumSurge } from '../apps/market-engine/src/research/momentum-surge.ts'
import { topDownPatterns } from '../apps/market-engine/src/research/top-down-patterns.ts'
import { alignedShadowSeries } from '../apps/market-engine/src/research/shadow-structure.ts'
import { strategyFrame } from '../apps/market-engine/src/research/strategy-evidence.ts'
import { researchBars } from '../apps/market-engine/src/research/pattern-window.ts'
import { evaluateStrategy,strategyDefinition } from '../apps/market-engine/src/research/strategies.ts'
import { structuralEntry } from '../apps/market-engine/src/research/structure-entry.ts'
import { priceAction,threeMinuteSwings } from '../apps/market-engine/src/research/price-action.ts'
import { profitRoom } from '../apps/market-engine/src/research/profit-room.ts'
import { summarizeBook,summarizeCandles } from '../apps/market-engine/src/market/market-features.ts'
import { summarizeMarketStructure } from '../apps/market-engine/src/market/market-structure.ts'
import { classifyMarketRegime } from '../apps/market-engine/src/market/market-regime.ts'
const stats={}, unique=new Set(), stages={}
const inc=(obj,k)=>obj[k]=(obj[k]??0)+1
const files=[]
for(const folder of ['','early','early2','gates','validation']){
 const dir='tmp/structural-shadow-study/'+folder+'/'
 for(const f of readdirSync(dir).filter(f=>/^pattern-.*jsonl$/.test(f))){
  const file=dir+f
  const rows=readFileSync(file,'utf8').trim().split('\n').map(JSON.parse)
  if(rows.at(-1).type==='stop')files.push({start:rows[0].startedAt,file})
 }
}
// Separate long-history sample. Archive fee assumptions only, never a reviewed account claim.
const root='tmp/rc19-replay/'
const policy=JSON.parse(readFileSync(root+'selection.json'))
for(const name of readdirSync(root).filter(n=>n.endsWith('-tape.json'))){
 const file=root+name
 files.push({file,start:JSON.parse(readFileSync(file)).start,long:true})
}
function* snapshots(file){
 const {scope,candles,quotes}=JSON.parse(readFileSync(file))
 const {symbol,product,tick,step,minimum,minimumNotional}=scope
 const taker=product==='spot'?policy.spotTaker:policy.futuresTaker
 const id='binance:'+product+':'+symbol
 const groups={}
 for(const n of [1,3,5,15,60]){
  const list=groups[n===60?'1h':n+'m']=[]
  for(let k=0;k+n<=candles.length;k+=n){
   const group=candles.slice(k,k+n), a=group[0],b=group.at(-1)
   if(a.time%(60000*n)||b.closeTime!==a.time+n*60000-1)throw Error('alignment')
   list.push({...a,closeTime:b.closeTime,close:b.close,high:String(Math.max(...group.map(g=>+g.high))),
     low:String(Math.min(...group.map(g=>+g.low))),volume:String(group.reduce((s,g)=>s+Number(g.volume),0))})
  }
 }
 for(let i=16;i<=90;i++){
  const depth=quotes[i]?.[250]
  if(!depth)continue
  const at=depth.availableAt
  const closed=k=>groups[k].filter(c=>c.closeTime<at)
  yield {id,depth,at,fees:{buy:{taker},sell:{taker}},rules:{priceTick:tick,quantityStep:step,minQuantity:minimum,marketMinNotional:minimumNotional},
    higher:closed('5m').slice(-250).map(c=>({at:c.time,closed:c.closeTime+1,o:+c.open,h:+c.high,l:+c.low,c:+c.close,v:+c.volume})),
    candles:Object.keys(groups).map(interval=>({interval,bars:closed(interval).slice(-90),observedAt:at}))}
 }
}
files.sort((a,b)=>a.start-b.start)
for(const {start,file,long} of files){
 const split=long?'legacy':start>=files.at(-3).start?'holdout':'earlier'
 const history={},prior={},seen=new Set()
 for(const o of long?snapshots(file):readFileSync(file,'utf8').trim().split('\n').map(JSON.parse).slice(1,-1)){
  const {id,at,depth,fees,rules,derivatives:f}=o
  if(!depth || depth.observedAt>at)continue
  inc(stages,split+' books')
  const step=D.max(rules.quantityStep,rules.marketQuantityStep??0)
  const minimum=D.max(rules.minQuantity,rules.marketMinQuantity??0,D.max(5,rules.marketMinNotional).div(depth.bids[0].price)).div(step).ceil().mul(step)
  const qty=id.includes(':spot:')&&fees ? new D(12).div(depth.asks[0].price).div(1.0003).div(new D(1).plus(fees.buy.taker)).div(step).floor().mul(step) : minimum
  if(qty.lt(minimum)||rules.marketMaxQuantity&&qty.gt(rules.marketMaxQuantity)||rules.maxQuantity&&qty.gt(rules.maxQuantity))continue
  const book=summarizeBook(depth,depth.observedAt,at,'cached',qty.toFixed(),15000)
  const h=history[id]??={}
  for(const c of o.candles){
   if(c.observedAt>at||c.bars.some(b=>b.closeTime>=c.observedAt))throw Error('lookahead')
   const bars=[...(long?[]:h[c.interval]?.candles??[]),...c.bars].slice(-90)
   h[c.interval]=summarizeCandles(bars,c.interval,c.observedAt,c.observedAt,'cached')
  }
  const series=Object.values(h).flatMap(s=>alignedShadowSeries(s,at)??[])
  const minute=series.find(s=>s.interval==='1m')
  const three=minute&&threeMinuteSeries(minute,at)
  if(three&&!series.some(s=>s.interval==='3m'))series.push(three)
  const contexts=series.flatMap(s=>priceAction(id,s,s.observedAt)??[])
  const higher=contexts.filter(c=>['1h','4h','1d'].includes(c.interval))
  const room=profitRoom(minute,book,at,fees?{buy:fees.buy.taker,sell:fees.sell.taker}:undefined)
  const old=prior[id]
  const valid=f&&f.observedAt<=at&&at-f.observedAt<60000&&+f.openInterest>0
  if(valid)prior[id]=f
  const flow=valid&&old&&old.observedAt<f.observedAt&&at-old.observedAt<120000?
    {funding:+f.fundingRate,basisBps:+f.basisBps,oiChange:f.openInterest-old.openInterest,imbalance:+book.imbalance}:undefined
  let patterns
  for(const input of series.filter(s=>['1m','3m','5m','15m'].includes(s.interval))){
   const i=input.interval,t=input.indicators.closedThrough+1,key=[id,i,t].join('/')
   if(t<start||depth.observedAt<t||seen.has(key))continue
   const structure=summarizeMarketStructure(id,input,at)
   const detail={id,series:input,book,structure,regime:classifyMarketRegime(id,i,input.indicators,at)}
   const frame=strategyFrame(detail,at,[])
   if(!frame)continue
   seen.add(key)
   inc(stages,split+' '+i)
   frame.fastVolume=i!=='15m'
   frame.higherObserved=higher.length>0
   const vote=d=>higher.filter(c=>c.direction===d).length
   frame.higherDirection=vote('bullish')>=2?'bullish':vote('bearish')>=2?'bearish':null
   frame.surge=assessMomentumSurge(minute,book,at,undefined,true,frame.fastVolume,frame.fastVolume?i:undefined).evidence
   patterns??=topDownPatterns(id,series,at,book)
   frame.experiment=experimentalSetups(frame,detail,patterns)
   const bars=researchBars(input,at)
   const ref=references(bars,o.higher??[],at,flow)
   if(ref.trendReady)inc(stages,split+' trend-ready')
   if(ref.ready)inc(stages,split+' ref-ready')
   if(flow)inc(stages,split+' derivatives')
   const evaluate=(model,signal,invalidation)=>{
    if(!signal.side||signal.side==='SELL')return
    const row=stats[split+' '+model]??={}
    if(model.startsWith('ref-') && (frame.book.spread.gt(30) || D.min(frame.book.bidDepth.mul(frame.book.bid), frame.book.askDepth.mul(frame.book.ask)).lt(20)))return
    inc(row,signal.side)
    inc(row,i)
    inc(row,frame.regime)
    const u=[key,model,signal.side].join('/')
    if(unique.has(u))return
    unique.add(u);inc(row,'unique')
    const priced=structuralEntry(signal,frame,contexts,structure,rules.priceTick,{invalidation,threeMinute:threeMinuteSwings(minute,at)})
    if(!priced.entryPolicy){inc(row,priced.reason);return}
    inc(row,'priced')
    for(const rr of ['0.75','1.0','1.25'])if(room&&!room.reject(priced,rr))inc(row,'screen '+rr)
    const reason=room?room.reject(priced,'1.0'):'missing room inputs'
    if(reason){inc(row,reason);return}
    inc(row,'cost-pass');if(long)inc(row,'no concurrent financial snapshot')
    if(!higher.length)inc(row,'missing higher')
    else inc(row,'needs executor evidence')
   }
   for(const name of Object.keys(experimentNames)){
    const signal=evaluateStrategy(name,id,i,at,frame)
    evaluate(name,signal,frame.experiment[name]?.invalidation)
   }
   for(const [name,d] of Object.entries(ref.signals)){
    const strategyId=({compression:'breakout',momentum:'momentum',continuation:'momentum',contrarian:'mean-reversion',reversion:'mean-reversion',pullback:'trend-following'})[name]
    const quote=d===1?frame.book.ask:frame.book.bid
    const side=d===1?(id.includes(':spot:')?'BUY':'LONG'):(id.includes(':spot:')?'SELL':'SHORT')
    const edge=bars.slice(-2)
    const stop=quote.mul(1-d*strategyDefinition(strategyId).stopBps/10000).toFixed()
    evaluate('ref-'+name,{strategyId,side,stop,decision:'conditional',entry:quote.toFixed(),context:[],instrumentId:id},
      name==='compression'||name==='continuation'?+(d===1?frame.rangeHigh:frame.rangeLow):
        d===1?Math.min(...edge.map(b=>b.l)):Math.max(...edge.map(b=>b.h)))
   }
  }
 }
}
console.log(JSON.stringify({files,stages,stats}))

