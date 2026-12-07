'use strict';
/* UNITY 0.20 – active information is bounded; original decision evidence is not destroyed.
   Deterministic initial calendar, not a live consensus or release-result feed. */
const UNITY_FOCUS_VERSION='0.20-focus-1';
const UNITY_FOCUS_DAY=86400000;
const UNITY_MACRO_SEED=Object.freeze({
 verifiedAt:'2026-12-07',coverageThrough:'2026-12-18T23:59:59Z',
 events:[
  {id:'boc-20261209',label:'Bank of Canada · Zinsentscheid',at:'2026-12-09T14:45:00Z',end:'2026-12-09T15:45:00Z',scope:'CAD',source:'https://www.bankofcanada.ca/2026/12/bank-of-canada-interest-rate-announcement-2026-12-9/'},
  {id:'fed-20261209',label:'Fed · Zinsentscheid, Projektionen und Pressekonferenz',at:'2026-12-09T19:00:00Z',end:'2026-12-09T21:00:00Z',scope:'global',source:'https://www.federalreserve.gov/newsevents/2026-December.htm'},
  {id:'ecb-20261217',label:'EZB · Zinsentscheid und Pressekonferenz',at:'2026-12-17T13:15:00Z',end:'2026-12-17T15:15:00Z',scope:'global',source:'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'}
 ]
});
function unityFocusMacro(stock,now=Date.now(),security=85,calendar=null){
 if(!calendar)calendar=typeof unityPublicMacroCalendar==='function'?unityPublicMacroCalendar(now):UNITY_MACRO_SEED;
 const coverage=Date.parse(calendar?.coverageThrough||''),verified=Date.parse(calendar?.verifiedAt||'');
 if(!Number.isFinite(now)||!Number.isFinite(coverage)||!Number.isFinite(verified)||now<verified||now>coverage)
  return {state:'uncovered',cap:1,active:[],note:'Makrokalender nicht aktuell abgedeckt; keine Aussage über Ereignisfreiheit.'};
 const active=[];
 for(const e of calendar.events||[]){
  const at=Date.parse(e.at),end=Date.parse(e.end);
  if(!Number.isFinite(at)||!Number.isFinite(end)||end<at||!['global',stock?.currency].includes(e.scope))continue;
  const before=at-now,after=now-end;
  if(before>48*3600000||after>24*3600000)continue;
  let phase=before>0?'bevorstehend':now<=end?'Ereignis läuft':'Nachprüfung offen';
  // A known calendar entry is not proof of a release or of a favorable surprise.
  const acute=before<=2*3600000&&now<=end+2*3600000;
  let cap=acute?(security>=95?0:.25):(security>=95?.25:.5);
  const study=typeof unityMacroEventEvidence==='function'?unityMacroEventEvidence(e,now):null;
  // Only a verified, unexpectedly restrictive release may reduce existing
  // new-position capacity. Never increase it on a favorable surprise, or
  // reinterpret a price move as causality. Same original 24h expiry.
  if(study?.actual&&now>=at){
   phase='Ergebnis veröffentlicht';
   if(study.adverseShock)cap=Math.min(cap,.25);
  }
  active.push({...e,phase,acute,cap,study});
 }
 active.sort((a,b)=>a.cap-b.cap||Date.parse(a.at)-Date.parse(b.at));
 return {state:active.length?'event':'covered-limited',cap:active.length?active[0].cap:1,active,
  note:active.length?active.map(e=>e.label).join(' · ')+' · '+active[0].phase+(active.some(e=>e.study?.adverseShock)?' · restriktive Überraschung gegenüber vorab fixierter Erwartung':'')+'; '+(active[0].cap===0?'Neuer Einstieg vorübergehend gesperrt.':'Neue Testposition auf höchstens '+Math.round(active[0].cap*100)+' % der eingestellten Größe begrenzt.'):'Geprüfter Teilkalender; keine vollständige Makroabdeckung.'};
}
// Optional messages expire; unresolved structural risk is never silently erased.
function unityFocusSignalWeight(signal,now=Date.now()){
 const published=Date.parse(signal?.publishedAt||signal?.filedAt||'');
 if(!Number.isFinite(published)||published>now||signal?.resolved===true)return 0;
 const kind=String(signal?.eventClass||signal?.kind||'filing');
 const structural=['accounting','impairment','financing','contract','cybersecurity','leadership','guidance-cut','thesis-broken'].includes(kind);
 if(structural)return 1; // keep until explicitly resolved or superseded by verified evidence
 const age=(now-published)/UNITY_FOCUS_DAY;
 const ttl=kind==='market-noise'||kind==='headline'?2:8;
 return age>=ttl?0:Math.pow(.5,age/(ttl/2));
}
function unityFocusRankSignals(events,now=Date.now()){
 const seen=new Set(),rows=[];
 for(const e of Array.isArray(events)?events:[]){
  const weight=unityFocusSignalWeight(e,now),id=String(e.id||e.url||'');
  if(!id||weight<=0||seen.has(id))continue;
  seen.add(id);rows.push({event:e,weight});
 }
 return rows.sort((a,b)=>b.weight-a.weight||Date.parse(b.event.filedAt||b.event.publishedAt)-Date.parse(a.event.filedAt||a.event.publishedAt));
}
// Shadow evaluation only. Distinct dates, recent outcomes, benchmark excess and
// separate chronological validation. Safety/data vetoes cannot be retired.
function unityFocusLearning(samples,now=Date.now()){
 const groups=new Map();
 for(const x of Array.isArray(samples)?samples:[]){
  if(x?.eligible!==true||!['fundamentally-approved','value-led-entry','no-entry'].includes(x.rule)||
   !Number.isFinite(x.excess)||!/^\d{4}-\d{2}-\d{2}$/.test(String(x.date||'')))continue;
  const date=Date.parse(x.date),age=(now-date)/UNITY_FOCUS_DAY;
  if(!Number.isFinite(age)||age<0||age>180)continue;
  if(!groups.has(x.rule))groups.set(x.rule,new Map());
  const days=groups.get(x.rule);
  if(!days.has(x.date))days.set(x.date,new Map());
  const ids=days.get(x.date),id=String(x.instrumentId||'');
  if(!id||ids.has(id))continue;
  ids.set(id,x.excess);
 }
 const out=[];
 for(const [rule,days] of groups){
  const series=[...days].sort((a,b)=>a[0].localeCompare(b[0])).map(([date,ids])=>({date,mean:[...ids.values()].reduce((s,v)=>s+v,0)/ids.size}));
  // Adjacent 20-day forward windows overlap: retain non-overlapping dates
  // conservatively separated by 35 calendar days. No tiny-sample tuning.
  const independent=[];
  for(const s of series)if(!independent.length||Date.parse(s.date)-Date.parse(independent.at(-1).date)>=35*UNITY_FOCUS_DAY)independent.push(s);
  const mean=a=>a.length?a.reduce((s,x)=>s+x.mean,0)/a.length:null;
  // 180-day live attention horizon alone cannot justify promotion. Report only
  // a candidate for longer independent walk-forward evaluation, never a new weight.
  const cut=Math.floor(independent.length*.6),train=independent.slice(0,cut),validation=independent.slice(cut);
  out.push({rule,distinctDates:series.length,independentWindows:independent.length,trainMean:mean(train),validationMean:mean(validation),
   recommendation:'observe',autoChanged:false,reason:'Keine Regeländerung ohne längere unabhängige Validierung und Kosten-/Risikovergleich.'});
 }
 return out;
}
