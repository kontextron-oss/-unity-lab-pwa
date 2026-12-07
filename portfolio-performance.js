'use strict';
/* Historical EUR reconstruction from local transactions, observed closes
 * and historical ECB FX. External flows are neutralized with a daily
 * Modified-Dietz approximation; no claim of exact TWR or total-return data.
 */
let unityPerformanceFx=null,unityPerformanceFxBusy=false,unityPerformanceFxLast=0,unityPerformanceFxError='';
const UNITY_PERF_DAY=86400000;
const unityPerfNum=v=>v===null||v===undefined||v===''?NaN:Number(v);
const unityPerfDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}/.test(v)&&Number.isFinite(Date.parse(v))?v.slice(0,10):'';
async function unityLoadPerformanceFx(){
 if(unityPerformanceFxBusy||Date.now()-unityPerformanceFxLast<60*60000&&unityPerformanceFx)return;
 unityPerformanceFxBusy=true;
 try{
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),15000);let r;
  try{r=await fetch('./data/fx-history.json?t='+Date.now(),{cache:'no-store',signal:c.signal,credentials:'omit'});}finally{clearTimeout(timer);}
  if(!r.ok)throw Error('HTTP '+r.status);
  const x=await r.json();
  if(x.schemaVersion!==1||x.sourceUrl!=='https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml'||x.unit!=='EUR per 1 foreign currency unit'||!x.days||!Number.isFinite(Date.parse(x.generatedAt)))throw Error('Historische FX-Quelle nicht verfügbar');
  if(!unityPerformanceFx||Date.parse(x.generatedAt)>=Date.parse(unityPerformanceFx.generatedAt))unityPerformanceFx=x;
  unityPerformanceFxLast=Date.now();unityPerformanceFxError='';
 }catch(e){unityPerformanceFxError=String(e.message||e);}
 finally{unityPerformanceFxBusy=false;if(typeof render==='function'&&typeof db!=='undefined'&&db)render();}
}
function unityPerfSeries(stock,item){
 if(!item||item.dynamicExperimental||item.currency!==stock.currency||!item.exchange||
  (stock.isin?item.isin!==stock.isin:String(stock.providerSymbol||stock.ticker||'').toUpperCase()!==String(item.providerSymbol||'').toUpperCase()))return new Map();
 const rows=new Map();let last='';
 for(const p of item.points||[]){const d=unityPerfDate(p.date),x=unityPerfNum(p.close);if(!d||p.date!==d||d<=last||!(x>0)||!Number.isFinite(x))return new Map();rows.set(d,x);last=d;}
 return rows;
}
function unityPortfolioPerformance({capital,transactions,stocks,items,benchmark,fx,now=Date.now()}){
 const fail=reason=>({available:false,reason,points:[],coverage:0});
 if(!capital||!Number.isFinite(unityPerfNum(capital.amount))||unityPerfNum(capital.amount)<0)return fail('Startkapital nicht festgelegt');
 if(!benchmark||benchmark.currency!=='EUR'||!Array.isArray(benchmark.points))return fail('EUR-Vergleichsreihe fehlt');
 const ref=unityPerfSeries({isin:benchmark.isin,providerSymbol:benchmark.providerSymbol,currency:'EUR'},benchmark);
 if(ref.size<2)return fail('EUR-Vergleichsreihe unvollständig');
 const today=new Date(now).toISOString().slice(0,10);
 const byId=new Map((stocks||[]).map(s=>[s.id,s]));
 const rows=(transactions||[]).filter(t=>!t.voidedAt).slice().sort((a,b)=>Date.parse(a.executedAt)-Date.parse(b.executedAt)||String(a.id).localeCompare(String(b.id)));
 let cash=unityPerfNum(capital.amount);const holdings=new Map(),prices=new Map();
 for(const t of rows){
  if(!['BUY','SELL','DEPOSIT','WITHDRAW'].includes(t.type)||!unityPerfDate(t.executedAt)||!Number.isFinite(Date.parse(t.executedAt))||Date.parse(t.executedAt)>now)return fail('Unvollständige Buchungshistorie');
  const amount=unityPerfNum(t.amount);
  if(!(amount>0)||!Number.isFinite(amount))return fail('Ungültiger Buchungsbetrag');
  if(['BUY','SELL'].includes(t.type)){
   const s=byId.get(t.instrumentId),qty=unityPerfNum(t.quantity),rate=unityPerfNum(t.fx),fee=t.fee==null?0:unityPerfNum(t.fee);
   if(!s||!(qty>0)||!(rate>0)||!Number.isFinite(fee)||fee<0)return fail('Ungültige Aktienbuchung');
   if(!prices.has(s.id))prices.set(s.id,unityPerfSeries(s,items?.[s.id]));
  }
 }
 if(!rows.length)return fail('Noch keine Buchungen zur Renditeauswertung');
 // A changed initial balance may not be projected backward as a historical
 // cash flow. Start at/after the most recent initial-capital setting date.
 const first=unityPerfDate(rows[0].executedAt),setting=unityPerfDate(capital.updatedAt);
 const start=setting&&setting>first?setting:first;
 const dates=[...ref.keys()].filter(d=>d>=start&&d<today);
 if(dates.length<2)return fail('Noch keine zwei abgeschlossenen Vergleichstage');
 const points=[];let cursor=0,last=null,index=1,peak=1,maxDrawdown=0,gaps=0,valued=0;
 const rateAt=(currency,date)=>currency==='EUR'?1:unityPerfNum(fx?.days?.[date]?.[currency]);
 const apply=t=>{
  const amount=unityPerfNum(t.amount);
  if(t.type==='DEPOSIT'||t.type==='WITHDRAW'){cash+=(t.type==='DEPOSIT'?1:-1)*amount;return;}
  const qty=unityPerfNum(t.quantity),old=holdings.get(t.instrumentId)||0,rate=unityPerfNum(t.fx),fee=t.fee==null?0:unityPerfNum(t.fee);
  if(t.type==='BUY'){holdings.set(t.instrumentId,old+qty);cash-=amount*rate+fee;}
  else{if(qty>old+1e-8)throw Error('Verkauf über Bestand');holdings.set(t.instrumentId,Math.max(0,old-qty));cash+=amount*rate-fee;}
 };
 try{
  for(const date of dates){
   const cutoff=Date.parse(date+'T23:59:59.999Z'),flows=[];
   while(cursor<rows.length&&Date.parse(rows[cursor].executedAt)<=cutoff){
    const t=rows[cursor++];apply(t);
    if(last&&['DEPOSIT','WITHDRAW'].includes(t.type))flows.push({amount:(t.type==='DEPOSIT'?1:-1)*Number(t.amount),time:Date.parse(t.executedAt)});
   }
   let total=cash,valid=Number.isFinite(cash)&&cash>=-1e-6;
   for(const [id,qty] of holdings)if(qty>1e-8){
    const s=byId.get(id),close=prices.get(id)?.get(date),rate=rateAt(s.currency,date);
    if(!(close>0)||!(rate>0)||!Number.isFinite(rate)){valid=false;break;}
    total+=qty*close*rate;
   }
   if(!valid||!(total>0)||!Number.isFinite(total)){gaps++;last=null;continue;}
   valued++;
   if(!last){points.length=0;index=1;peak=1;maxDrawdown=0;}
   else{
    const previous=Date.parse(last.date+'T23:59:59.999Z'),span=cutoff-previous;
    const flow=flows.reduce((sum,f)=>sum+f.amount,0);
    const weighted=flows.reduce((sum,f)=>sum+f.amount*Math.max(0,Math.min(1,(cutoff-f.time)/span)),0);
    const denom=last.total+weighted;
    const r=denom>0?(total-last.total-flow)/denom:NaN;
    if(!Number.isFinite(r)||r<=-1){points.length=0;index=1;peak=1;maxDrawdown=0;gaps++;}
    else{index*=1+r;peak=Math.max(peak,index);maxDrawdown=Math.max(maxDrawdown,(peak-index)/peak*100);}
   }
   last={date,total,index,benchmark:ref.get(date)};points.push(last);
  }
 }catch(e){return fail('Buchungsfolge nicht plausibel: '+String(e.message||e));}
 if(points.length<2)return {...fail('Keine zusammenhängende belegte Renditeperiode; Kurs-/FX-Lücken'),coverage:valued,totalDates:dates.length,gaps};
 // Do not display an old segment as though it ran through a more recent gap.
 if(!last||last.date!==dates.at(-1))return {...fail('Letzter Vergleichstag nicht vollständig bewertbar'),coverage:valued,totalDates:dates.length,gaps};
 const base=points[0],end=points.at(-1);
 return {available:true,points,from:base.date,to:end.date,portfolioReturn:(end.index-1)*100,
  benchmarkReturn:(end.benchmark/base.benchmark-1)*100,drawdown:maxDrawdown,coverage:valued,totalDates:dates.length,gaps,
  method:'linked-daily-modified-dietz',benchmarkLabel:'SPDR S&P 500 UCITS ETF · EUR-Kursentwicklung',limited:true};
}
function unityProfessionalPerformancePanel(){
 if(typeof cache==='undefined'||typeof unityBenchmarkItem!=='function')return '';
 const capital=(cache.settings||[]).find(x=>x.id==='portfolio-capital');
 if(!capital)return '';
 const list=cache.instruments||[],items={};
 for(const s of list)items[s.id]=typeof unityMarketForStock==='function'?unityMarketForStock(s):typeof unityMarketItem==='function'?unityMarketItem(s.isin):null;
 const r=unityPortfolioPerformance({capital,transactions:cache.transactions||[],stocks:list,items,benchmark:unityBenchmarkItem(),fx:unityPerformanceFx});
 const fmt=v=>Number.isFinite(v)?(v>0?'+':'')+v.toFixed(2).replace('.',',')+' %':'–';
 return '<details class="home-status-fold"><summary>Depotrendite &amp; Marktvergleich · '+(r.available?fmt(r.portfolioReturn):'Datenprüfung')+'</summary>'+
 (r.available?'<p class="tiny muted">'+r.from+' bis '+r.to+' · '+r.points.length+' belegte Vergleichstage.</p><div class="home-decision-grid"><div><small>Flussbereinigte Modellrendite</small><b>'+fmt(r.portfolioReturn)+'</b></div><div><small>S&amp;P 500 ETF (EUR)</small><b>'+fmt(r.benchmarkReturn)+'</b></div><div><small>Abstand zum Referenzwert</small><b>'+(r.portfolioReturn-r.benchmarkReturn).toFixed(2).replace('.',',')+' Pp.</b></div><div><small>Maximaler Rückgang</small><b>'+fmt(-r.drawdown)+'</b></div></div>':'<p class="tiny muted">'+unityProText(r.reason)+'</p>')+
 '<p class="tiny muted">Verknüpfte tägliche Modified-Dietz-Näherung; Ein-/Auszahlungen zeitgewichtet, gebuchte Gebühren enthalten. Historische Schlusskurse und EZB-Tages-FX, keine erfundenen fehlenden Kurse. Nicht exakt zeitgewichtete Rendite; Dividenden, Steuern, Splits und Kapitalmaßnahmen nicht vollständig rekonstruiert. Nur letzte lückenlose Vergleichsperiode, keine Gesamtperformance-Garantie. '+(r.gaps||0)+' unterbrochene Tage. '+(unityPerformanceFxError?'Historische FX-Quelle derzeit offen.':'')+'</p></details>';
}
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{void unityLoadPerformanceFx();});
