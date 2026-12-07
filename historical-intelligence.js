'use strict';
/* UNITY 0.21: point-in-time decision recording and read-only event-study.
 * No hindsight reconstruction from current filings, no real orders, no setting edits.
 * A seven-setting cohort freezes the real production policy's outputs while
 * the evidence is available. Old decisions without that evidence are reviewed
 * as actually recorded, never silently filled in with modern fundamentals. */
const UNITY_HIST_LEVELS=Object.freeze([70,75,80,85,90,95,100]);
const UNITY_HIST_HORIZONS=Object.freeze([5,20,60,250]);
const UNITY_HIST_VERSION='unity-replay-021-v1';
const unityHistNum=v=>v===null||v===undefined||v===''?NaN:Number(v);
const unityHistDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}/.test(v)&&Number.isFinite(Date.parse(v))?v.slice(0,10):'';
const unityHistPct=v=>Number.isFinite(v)?(v>0?'+':'')+v.toFixed(2).replace('.',',')+' %':'–';
function unityHistoricalFreeze(stock,actual){
 if(actual?.mode!=='strict'||actual?.positionQty>0||!actual.priceRef||typeof unityDecisionForStock!=='function')return null;
 const chosen=actual.security;
 if(!UNITY_HIST_LEVELS.includes(chosen))return null;
 // Both common analytical objects are computed once; the setting is not written.
 const shared={disableOptimizer:true,policyContext:{},base:typeof unityCalc==='function'?unityCalc(stock):null,candidate:typeof unityCandidate==='function'?unityCandidate(stock):null};
 const variants=UNITY_HIST_LEVELS.map(security=>{
  const d=security===chosen&&!actual.learningPolicy?actual:unityDecisionForStock(stock,'strict',security,shared);
  if(!d||!d.priceRef||d.priceRef.price!==actual.priceRef.price||d.priceRef.date!==actual.priceRef.date||
     d.priceRef.currency!==actual.priceRef.currency||d.priceRef.exchange!==actual.priceRef.exchange||d.positionQty>0)return null;
  return {security,action:d.action,reason:d.reasonCode,limit:Number.isFinite(d.entryLimit)?d.entryLimit:null,
   multiplier:Math.max(0,Math.min(1,Number(d.riskMultiplier)||0)),fundamentalReady:d.fundamentalReady===true,
   valueEvidenceReady:d.valueEvidenceReady===true,macroStatus:d.macroStatus||'uncovered',eligible:d.testActionEligible===true};
 });
 if(variants.some(v=>!v))return null;
 // Technical-only/missing-data snapshots are still recorded but not treated as
 // valid alternative investment decisions. Each candidate cohort needs full evidence.
 const comparable=variants.every(v=>v.fundamentalReady===true&&v.reason!=='missing-data'&&v.reason!=='risk-adjusted-entry');
 const costs=typeof unityPaperPolicy==='function'?unityPaperPolicy():{spreadBps:10,slippageBps:15,feeEur:1};
 return {version:UNITY_HIST_VERSION,chosen,comparable,macroCovered:variants.every(v=>v.macroStatus==='covered'),variants,costs:{spreadBps:costs.spreadBps,slippageBps:costs.slippageBps,feeEur:costs.feeEur},notionalEur:1000};
}
function unityHistoricalSeries(item,stock,now=Date.now()){
 if(!item||item.dynamicExperimental||item.currency!==stock?.currency||!item.exchange)return [];
 if(stock?.isin&&item.isin!==stock.isin)return [];
 if(!stock?.isin&&String(stock?.providerSymbol||stock?.ticker||'').toUpperCase()!==String(item.providerSymbol||'').toUpperCase())return [];
 const rows=Array.isArray(item.points)?item.points:[],out=[];
 let last='';
 for(const p of rows){
  const day=unityHistDay(p?.date),price=unityHistNum(p?.close);
  if(!day||p.date!==day||day<=last||!(price>0)||!Number.isFinite(price))return [];
  last=day;if(Date.parse(day+'T23:59:59Z')<=now)out.push({date:day,close:price});
 }
 return out;
}
function unityHistoricalItem(stock){
 return typeof unityMarketForStock==='function'?unityMarketForStock(stock):(typeof unityMarketItem==='function'?unityMarketItem(stock.isin):null);
}
function unityHistoricalRecords(stock,records,now=Date.now(),byAction=false){
 const ordered=(Array.isArray(records)?records:[]).filter(r=>r?.kind==='unity-decision-ledger-v1'&&r.instrumentId===stock.id&&r.mode==='strict')
  .sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
 const seen=new Set(),out=[];
 for(const r of ordered){
  const d=r.decisionSnapshot,stamp=Date.parse(d?.observedAt||r.createdAt||''),observed=unityHistDay(d?.observedAt||r.createdAt),quoted=unityHistDay(d?.priceRef?.date);
  if(!d||!observed||!quoted||quoted>observed||!Number.isFinite(stamp)||stamp>now||d.priceRef.currency!==stock.currency||!(Number(d.priceRef.price)>0))continue;
  // First actual decision per instrument and observation date, not multiple
  // views/slider changes selected retrospectively by their outcome.
  const key=byAction?observed+'|'+d.action+'|'+(Number(d.positionQty)>0?'held':'new') : observed;
  if(seen.has(key))continue;
  seen.add(key);out.push({record:r,decision:d,day:observed,quoted});
 }
 return out;
}
function unityHistoricalWindow(row,points,item){
 if(!row||!points.length||row.decision.priceRef.exchange!==item.exchange)return null;
 // History may be split-adjusted since recording. Reject a materially changed
 // reference instead of comparing unmatched price bases.
 const at=points.find(p=>p.date===row.quoted);
 if(!at||Math.abs(at.close/Number(row.decision.priceRef.price)-1)>.005)return null;
 const first=points.findIndex(p=>p.date>row.day);
 if(first<0)return null;
 // If the history is missing the relevant region, do not jump across a long gap.
 if(Date.parse(points[first].date)-Date.parse(row.day)>10*86400000)return null;
 return {entry:points[first],following:points.slice(first)};
}
function unityHistoricalActual(stock,records,item=unityHistoricalItem(stock),now=Date.now()){
 const points=unityHistoricalSeries(item,stock,now),rows=unityHistoricalRecords(stock,records,now,true);
 const outcomes=[];
 for(const row of rows){
  const d=row.decision;
  const type=d.action==='BUY'&&['fundamentally-approved','value-led-entry'].includes(d.reasonCode)&&Number(d.positionQty||0)===0?'buy':
   d.action==='SELL'&&d.reasonCode==='verified-exit'&&Number(d.positionQty)>0?'sell':
   d.action==='HOLD'&&Number(d.positionQty||0)>0?'hold':
   d.action==='HOLD'&&d.reasonCode==='no-entry'&&Number(d.positionQty||0)===0?'wait':null;
  if(!type)continue;
  const win=unityHistoricalWindow(row,points,item);
  if(!win){outcomes.push({date:row.day,type,reason:d.reasonCode,status:'missing',results:[]});continue;}
  const results=UNITY_HIST_HORIZONS.map(n=>{
   const end=win.following[n];
   if(!end)return {sessions:n,state:'pending'};
   const change=(end.close/win.entry.close-1)*100;
   return {sessions:n,state:'completed',date:end.date,change};
  });
  outcomes.push({date:row.day,type,reason:d.reasonCode,status:'observed',entry:win.entry,results});
 }
 return {recorded:rows.length,outcomes};
}
// Compare the actual frozen strict decision with a simple technical rule using
// only closes before the observation day. Neither side is an assumed fill.
function unityHistoricalFiveDayComparison(stock,records,item=unityHistoricalItem(stock),now=Date.now()){
 const points=unityHistoricalSeries(item,stock,now),rows=unityHistoricalRecords(stock,records,now),samples=[];
 for(const row of rows){
  const d=row.decision;
  const buy=d.action==='BUY'&&['fundamentally-approved','value-led-entry'].includes(d.reasonCode)&&Number(d.positionQty||0)===0;
  const wait=d.action==='HOLD'&&d.reasonCode==='no-entry'&&Number(d.positionQty||0)===0;
  if(!buy&&!wait)continue;
  const win=unityHistoricalWindow(row,points,item),end=win?.following?.[5];
  if(!win||!end)continue;
  const before=points.filter(p=>p.date<row.day);
  if(before.length<201||Date.parse(row.day)-Date.parse(before.at(-1).date)>10*86400000)continue;
  const last=before.at(-1).close,sma=before.slice(-200).reduce((sum,p)=>sum+p.close,0)/200;
  let up=0,down=0;for(let i=before.length-14;i<before.length;i++){
   const delta=before[i].close-before[i-1].close;up+=Math.max(delta,0);down+=Math.max(-delta,0);
  }
  const rsi=down?100-100/(1+up/down):up?100:50;
  const technical=last>=sma&&rsi>=35&&rsi<=70;
  samples.push({day:row.day,entry:win.entry.date,end:end.date,actual:buy?'buy':'wait',technical:technical?'buy':'wait',change:(end.close/win.entry.close-1)*100});
 }
 const stats=type=>{
  const selected=samples.filter(x=>x[type]==='buy');
  return {count:selected.length,positive:selected.filter(x=>x.change>0).length,negative:selected.filter(x=>x.change<0).length,
   average:selected.length?selected.reduce((sum,x)=>sum+x.change,0)/selected.length:null};
 };
 return {samples,actual:stats('actual'),technical:stats('technical')};
}
function unityHistoricalFiveDayPanel(stock,records){
 const x=unityHistoricalFiveDayComparison(stock,records);
 const describe=s=>s.count?s.count+' Signale · '+s.positive+' gestiegen / '+s.negative+' gefallen · Ø '+unityHistPct(s.average):'Noch keine auswertbaren Signale';
 return '<details class="unity-secondary-check"><summary>5-Tage-Vergleich · UNITY und einfache Kursregel</summary>'+
  '<p class="tiny muted">'+x.samples.length+' vergleichbare archivierte Entscheidungstage. Nur tatsächlich gespeicherte strenge Kauf- oder Abwarteentscheidungen; keine nachträglich erfundenen Analysen.</p>'+
  '<p class="tiny"><b>UNITY-Testkaufsignale:</b> '+describe(x.actual)+'</p><p class="tiny"><b>Einfache Kursregel:</b> '+describe(x.technical)+'</p>'+
  '<p class="tiny muted">Die Kursregel nutzt ausschließlich Kurse vor dem Entscheidungstag: Kurs über 200-Tage-Durchschnitt und RSI 35–70. Für beide: nächster verfügbarer Schlusskurs bis fünf weitere Kurstage später. Gruppen können unterschiedliche Tage enthalten; das ist keine Depotrendite und kein Beweis für einen Vorteil. Ohne Kosten, Dividenden und Währungsänderungen; Kursreihen können Lücken enthalten. Keine automatische Änderung der Strategie.</p></details>';
}
function unityHistoricalValidReplay(x){
 return x?.version===UNITY_HIST_VERSION&&x.comparable===true&&x.notionalEur===1000&&UNITY_HIST_LEVELS.includes(x.chosen)&&
 Array.isArray(x.variants)&&x.variants.length===7&&UNITY_HIST_LEVELS.every((n,i)=>{
  const v=x.variants[i];return v.security===n&&v.fundamentalReady===true&&['BUY','HOLD','BLOCKED'].includes(v.action)&&
    Number.isFinite(v.multiplier)&&v.multiplier>=0&&v.multiplier<=1&&
    v.reason!=='missing-data'&&v.reason!=='risk-adjusted-entry'&&
    (v.action!=='BUY'||(v.eligible===true&&Number.isFinite(v.limit)&&v.limit>0&&v.multiplier>0&&['fundamentally-approved','value-led-entry'].includes(v.reason)));
 })&&Number.isFinite(x.costs?.spreadBps)&&x.costs.spreadBps>=0&&x.costs.spreadBps<=200&&
 Number.isFinite(x.costs?.slippageBps)&&x.costs.slippageBps>=0&&x.costs.slippageBps<=200&&
 Number.isFinite(x.costs?.feeEur)&&x.costs.feeEur>=0&&x.costs.feeEur<=100;
}
function unityHistoricalModel(variant,replay,win,horizon=20){
 const end=win?.following?.[horizon];if(!end)return null;
 const cost=(replay.costs.spreadBps/2+replay.costs.slippageBps)/10000,fee=replay.costs.feeEur;
 const budget=replay.notionalEur,allocation=budget*variant.multiplier,entry=win.entry.close*(1+cost);
 // An unfilled limit is not a successful buy, even if the price later rallies.
 if(variant.action!=='BUY'||entry>variant.limit||allocation<=fee)
  return {filled:false,ret:0,drawdown:0,benchmark:NaN};
 // Local-currency event study, normalized to 1000 EUR with constant FX.
 // Separate cohorts are NOT a shared portfolio: no compounding or overlapping claims.
 const units=(allocation-fee)/entry,cash=budget-allocation;
 const mark=p=>cash+Math.max(0,units*p*(1-cost)-fee);
 let peak=budget,drawdown=0;
 for(const p of win.following.slice(0,horizon+1)){const v=mark(p.close);peak=Math.max(peak,v);drawdown=Math.max(drawdown,(peak-v)/peak*100);}
 return {filled:true,ret:(mark(end.close)/budget-1)*100,drawdown,benchmark:NaN};
}
function unityHistoricalCohorts(stock,records,item=unityHistoricalItem(stock),now=Date.now()){
 const points=unityHistoricalSeries(item,stock,now),rows=unityHistoricalRecords(stock,records,now),cohorts=[];
 const benchmark=typeof unityBenchmarkItem==='function'?unityBenchmarkItem():null;
 const bm=new Map(benchmark?.currency===stock.currency?(benchmark.points||[]).map(p=>[p.date,Number(p.close)]):[]);
 let lastEnd='';
 for(const row of rows){
  const replay=row.decision.historicalReplay;
  if(Number(row.decision.positionQty||0)>0||!unityHistoricalValidReplay(replay)||row.day<=lastEnd)continue;
  const win=unityHistoricalWindow(row,points,item),end=win?.following?.[20];
  if(!end)continue;
  const startBm=bm.get(win.entry.date),endBm=bm.get(end.date);
  const bench=startBm>0&&endBm>0?(endBm/startBm-1)*100:NaN;
  const variants=replay.variants.map(v=>({security:v.security,...unityHistoricalModel(v,replay,win,20),benchmark:bench}));
  cohorts.push({stockId:stock.id,date:row.day,end:end.date,macroCovered:replay.variants.every(v=>v.macroStatus==='covered'),variants});lastEnd=end.date;
 }
 return cohorts;
}
function unityHistoricalCompare(cohorts){
 const sorted=[...(cohorts||[])].sort((a,b)=>a.date.localeCompare(b.date)||String(a.stockId).localeCompare(String(b.stockId)));
 // Cross-stock correlation is retained: use non-overlapping calendar blocks.
 // All stocks sharing the same decision day form a block, not independent samples.
 const days=new Map();
 for(const c of sorted){if(!days.has(c.date))days.set(c.date,[]);days.get(c.date).push(c);}
 const blocks=[];let end='';
 for(const [date,group] of days){if(date<=end)continue;end=group.reduce((a,b)=>a>b.end?a:b.end,'');blocks.push(group);}
 const avg=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
 const aggregate=(groups,level)=>{
  const per=groups.map(g=>g.map(c=>c.variants.find(v=>v.security===level)));
  const daily=per.map(g=>avg(g.map(v=>v.ret)));
  const rows=per.flat(),bench=per.map(g=>g.every(v=>Number.isFinite(v.benchmark))?avg(g.map(v=>v.ret-v.benchmark)):null).filter(Number.isFinite);
  return {mean:avg(daily),drawdown:rows.length?Math.max(...rows.map(v=>v.drawdown)):null,filled:rows.filter(v=>v.filled).length,
   observations:rows.length,excess:avg(bench),benchmarkBlocks:bench.length};
 };
 const split=Math.floor(blocks.length*.6),train=blocks.slice(0,split),validation=blocks.slice(split);
 const levels=UNITY_HIST_LEVELS.map(security=>({security,all:aggregate(blocks,security),train:aggregate(train,security),validation:aggregate(validation,security)}));
 // Do not rank/promote a security setting on a small sample. Even sufficient
 // counts warrant a separate untouched test and actual portfolio simulation.
 const limitedMacro=blocks.flat().filter(c=>c.macroCovered!==true).length;
 const enough=train.length>=12&&validation.length>=8&&limitedMacro===0;
 return {blocks:blocks.length,train:train.length,validation:validation.length,levels,limitedMacro,ready:enough,
  conclusion:enough?'Ausreichend für vertiefte, unabhängige Strategieprüfung; keine automatische Übernahme.':'Noch keine belastbare Kalibrierung: Stichprobe oder Makroabdeckung unzureichend.',autoChanged:false};
}
function unityHistoricalStockPanel(stock){
 if(typeof cache==='undefined'||!Array.isArray(cache.analyses))return '';
 const review=unityHistoricalActual(stock,cache.analyses),completed=review.outcomes.filter(r=>r.results.some(x=>x.sessions===20&&x.state==='completed'));
 const counts=['buy','sell','hold','wait'].map(type=>{const rows=completed.filter(x=>x.type===type),values=rows.map(r=>r.results.find(x=>x.sessions===20).change);
  return {type,n:rows.length,mean:values.length?values.reduce((a,b)=>a+b,0)/values.length:null};});
 const labels={buy:'Kaufen',sell:'Verkaufen',hold:'Halten',wait:'Abwarten'};
 return '<details class="unity-secondary-check"><summary>Rückblick · '+completed.length+' auswertbare Entscheidungen (20 Handelstage)</summary>'+
  '<p class="tiny muted">Tatsächlich protokollierte Entscheidungen. Folgekurs ab nächstem beobachteten Handelstag; Kursänderung, kein realisierter Gewinn.</p>'+
  counts.map(x=>'<p class="tiny"><b>'+labels[x.type]+':</b> '+x.n+' · Ø '+unityHistPct(x.mean)+'</p>').join('')+
  '<p class="tiny muted">Weitere Horizonte: 5 / 20 / 60 / 250 Handelstage. Fehlende oder nachträglich veränderte Kursbasis wird nicht geschätzt. Verkäufe und Warten: steigender Folgekurs ist nicht automatisch ein Fehler.</p>'+
  review.outcomes.slice(-5).reverse().map(x=>'<p class="tiny">'+x.date+' · '+labels[x.type]+' · '+(x.status==='missing'?'Kursbasis fehlt':x.results.map(r=>r.sessions+': '+(r.state==='completed'?unityHistPct(r.change):'offen')).join(' · '))+'</p>').join('')+'</details>'+unityHistoricalFiveDayPanel(stock,cache.analyses)+unityHistoricalTimingPanel(stock);
}
function unityHistoricalOverview(list){
 if(typeof cache==='undefined'||!Array.isArray(cache.analyses))return '';
 // No additional user input: stored local observations + available reference series.
 const records=cache.analyses,cohorts=[];let archived=0,replayable=0;
 for(const stock of list||[]){
  if(!stock?.id||(typeof unityIsCryptoAsset==='function'&&unityIsCryptoAsset(stock)))continue;
  const rows=unityHistoricalRecords(stock,records);archived+=rows.length;
  replayable+=rows.filter(r=>unityHistoricalValidReplay(r.decision.historicalReplay)).length;
  cohorts.push(...unityHistoricalCohorts(stock,records));
 }
 const result=unityHistoricalCompare(cohorts);
 const lines=result.levels.map(x=>'<div class="home-data-line"><b>'+x.security+' %</b><span>Ø '+unityHistPct(x.all.mean)+' · Prüfung '+unityHistPct(x.validation.mean)+' · Max. Rückgang '+unityHistPct(x.all.drawdown)+' · '+x.all.filled+' Einstiege'+(x.all.benchmarkBlocks?' · Indexabstand '+(x.all.excess>0?'+':'')+x.all.excess.toFixed(2)+' Pp.':'')+'</span></div>').join('');
 return '<details class="home-status-fold"><summary>UNITY Lernkontrolle · '+result.blocks+' unabhängige Prüfzeiträume</summary>'+
  '<p class="tiny muted">'+archived+' gespeicherte Entscheidungstage · '+replayable+' vergleichbare Sieben-Stufen-Snapshots. '+result.limitedMacro+' ausgewertete Aktien-Zeitfenster ohne vollständigen Makrokalender. '+result.conclusion+'</p>'+
  (result.blocks?lines:'<p class="tiny muted">Noch keine abgeschlossene vergleichbare 20-Tage-Prüfung. Alte Entscheidungen werden separat ausgewertet, fehlende historische Unternehmensdaten nicht erfunden.</p>')+
  '<p class="tiny muted">Modellvergleich je 1.000 € Testbudget bei konstantem Wechselkurs, mit Spread, Slippage und Gebühren; nächster Handelstag, 20 Tage Haltedauer, nicht überlappende Zeitblöcke. Keine vollständige Depotrendite. Trainieren: '+result.train+' · Validieren: '+result.validation+'. Sicherheitsregler bleibt unverändert.</p></details>';
}

function unityHistoricalTiming(stock,item=unityHistoricalItem(stock),now=Date.now()){
 const p=unityHistoricalSeries(item,stock,now);
 const results=[];
 // Fixed 21-trading-session stride; disjoint future holding periods.
 // Only information at or before decision index i enters the signal.
 const costs={spreadBps:10,slippageBps:15,feeEur:1},replay={notionalEur:1000,costs};
 for(let i=199;i+21<p.length;i+=22){
  const mean=n=>p.slice(i-n+1,i+1).reduce((a,b)=>a+b.close,0)/n;
  const price=p[i].close,ma50=mean(50),ma200=mean(200);
  const trending=price>=ma200&&ma50>=ma200;
  const confirmed=trending&&price>=ma50*.98&&price<=ma50*1.02;
  const early=trending&&price>=ma50*.90&&price<ma50*.98;
  const win={entry:p[i+1],following:p.slice(i+1,i+22)};
  const calc=(buy,limit)=>unityHistoricalModel({action:buy?'BUY':'HOLD',limit,multiplier:buy?1:0},replay,win,20);
  // Same confirmation rule, only the early-candidate condition is added.
  results.push({date:p[i].date,earlySignal:early,confirmation:calc(confirmed,ma50*1.02),
   expanded:calc(confirmed||early,early?ma50*.98:ma50*1.02)});
 }
 const cut=Math.floor(results.length*.6);
 const summary=rows=>{
  const summarize=k=>({mean:rows.length?rows.reduce((s,r)=>s+r[k].ret,0)/rows.length:null,
   fills:rows.filter(r=>r[k].filled).length,drawdown:rows.length?Math.max(...rows.map(r=>r[k].drawdown)):null});
  const extras=rows.filter(r=>r.earlySignal&&r.expanded.filled&&!r.confirmation.filled);
  return {windows:rows.length,confirmation:summarize('confirmation'),expanded:summarize('expanded'),
   extraFills:extras.length,extraPositive:extras.filter(r=>r.expanded.ret>0).length,
   extraNegative:extras.filter(r=>r.expanded.ret<0).length};
 };
 return {windows:results.length,from:results[0]?.date||'',to:results.at(-1)?.date||'',
  all:summary(results),train:summary(results.slice(0,cut)),validation:summary(results.slice(cut)),
  autoChanged:false};
}
function unityHistoricalTimingPanel(stock){
 const t=unityHistoricalTiming(stock);
 if(!t.windows)return '<details class="unity-secondary-check"><summary>Historischer Timing-Vergleich</summary><p class="tiny muted">Zu wenige geeignete historische Kursdaten.</p></details>';
 const line=(name,v,w)=>'<p class="tiny"><b>'+name+':</b> Ø '+unityHistPct(v.mean)+' · '+v.fills+' Einstiege · Max. Rückgang '+unityHistPct(v.drawdown)+' · spätere Prüfung Ø '+unityHistPct(w.mean)+'</p>';
 return '<details class="unity-secondary-check"><summary>Historischer Timing-Vergleich · '+t.windows+' Zeitfenster</summary>'+
  '<p class="tiny muted">'+t.from+' bis '+t.to+' · isolierter Kurstest: dieselbe SMA200-Aufwärtsbedingung, SMA50-Kaufzone 98–102 % gegenüber zusätzlichem frühen Einstieg bei 90–98 %. Kein historischer Fundamentalscore.</p>'+
  line('Bestätigte Zone',t.all.confirmation,t.validation.confirmation)+line('Zusätzlicher früher Einstieg',t.all.expanded,t.validation.expanded)+
  '<p class="tiny">Zusätzliche Einstiege: '+t.all.extraFills+' · davon '+t.all.extraPositive+' positiv, '+t.all.extraNegative+' negativ nach Modellkosten.</p>'+
  '<p class="tiny muted">20 Handelstage, festes 1.000-€-Modellbudget, Spread 10 Basispunkte, Slippage 15 je Seite, 1 € Gebühr je Order, konstante FX. Schlusskurse, keine Dividenden-/Kapitalmaßnahmenkorrektur. Getrennte 60/40-Zeitabschnitte; keine vollständige Depotsimulation, keine automatische Regeländerung.</p></details>';
}
