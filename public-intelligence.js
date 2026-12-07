'use strict';
/* All remote references are public, no private holdings or personal settings leave the device.
 * The calendar is scoped: policy meetings and selected BLS releases, not full global coverage. */
let unityPublicIntel=null,unityPublicHistory=null,unityPublicIntelBusy=false,unityPublicIntelError='';
let unityPublicHistoryLast=0;
const UNITY_PUBLIC_DAY=86400000;
function unityPublicStamp(x){const t=Date.parse(x||'');return Number.isFinite(t)?t:NaN;}
function unityPublicSafeSource(s){return /^https:\/\/(?:www\.federalreserve\.gov|www\.ecb\.europa\.eu|www\.bls\.gov|www\.bankofcanada\.ca|data\.sec\.gov)\//.test(String(s||''));}
function unityPublicValidEvent(e){
 return e&&typeof e.id==='string'&&typeof e.label==='string'&&unityPublicSafeSource(e.source)&&
  Number.isFinite(unityPublicStamp(e.at))&&Number.isFinite(unityPublicStamp(e.end))&&unityPublicStamp(e.at)<=unityPublicStamp(e.end)&&
  ['global','CAD','EUR','USD'].includes(e.scope);
}
function unityPublicMacroCalendar(now=Date.now(),doc=unityPublicIntel){
 const seed=typeof UNITY_MACRO_SEED!=='undefined'?UNITY_MACRO_SEED:{events:[],verifiedAt:'',coverageThrough:''};
 const gen=unityPublicStamp(doc?.generatedAt),fresh=Number.isFinite(gen)&&gen<=now&&now-gen<=3*UNITY_PUBLIC_DAY;
 if(!fresh){
  // Known near-term dates must still warn when the network fails. No positive coverage claim.
  const dates=(doc?.events||[]).filter(unityPublicValidEvent).filter(e=>unityPublicStamp(e.end)>=now-UNITY_PUBLIC_DAY&&unityPublicStamp(e.at)<=now+2*UNITY_PUBLIC_DAY);
  if(dates.length)return {verifiedAt:new Date(now-UNITY_PUBLIC_DAY).toISOString(),coverageThrough:new Date(now+UNITY_PUBLIC_DAY).toISOString(),events:dates.map(e=>({...e,label:e.label+' (letzter bekannter Termin)'}))};
  return seed;
 }
 const events=(doc.events||[]).filter(unityPublicValidEvent).filter(e=>unityPublicStamp(e.end)>=now-UNITY_PUBLIC_DAY);
 // Replace seed dates of dynamically covered sources only on successful fetch.
 // Retain known BoC warning independently; no duplicate Fed/ECB decision.
 for(const e of seed.events||[]){
  if(!unityPublicValidEvent(e)||unityPublicStamp(e.end)<now-UNITY_PUBLIC_DAY)continue;
  const sourceKey=e.id.startsWith('fed-')?'fed':e.id.startsWith('ecb-')?'ecb':'boc';
  if(doc.sources?.[sourceKey]?.status==='ok')continue;
  if(!events.some(x=>x.source.includes(new URL(e.source).hostname)&&Math.abs(unityPublicStamp(x.at)-unityPublicStamp(e.at))<3600000))events.push(e);
 }
 return {verifiedAt:doc.generatedAt,coverageThrough:new Date(gen+3*UNITY_PUBLIC_DAY).toISOString(),events};
}
async function unityLoadPublicIntelligence(){
 if(unityPublicIntelBusy)return;
 unityPublicIntelBusy=true;
 let changed=false;
 try{
  const read=async path=>{
   const ctrl=typeof AbortController==='function'?new AbortController():null;
   const timer=ctrl?setTimeout(()=>ctrl.abort(),12000):null;
   try{const r=await fetch('./data/'+path+'?t='+Date.now(),{cache:'no-store',credentials:'omit',signal:ctrl?.signal});
    if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(d.schemaVersion!==1)throw Error('Schema');
    return d;
   }finally{if(timer)clearTimeout(timer);}
  };
  const doc=await read('public-intelligence.json'),stamp=unityPublicStamp(doc.generatedAt);
  if(typeof unityLoadMacroStudy==='function')void unityLoadMacroStudy();
  if(!Array.isArray(doc.events)||!Number.isFinite(stamp)||stamp>Date.now()+60000||doc.coverage!=='partial')throw Error('Ungültiger Kalender');
  if(!unityPublicIntel||stamp>=unityPublicStamp(unityPublicIntel.generatedAt)){
   changed=!unityPublicIntel||doc.generatedAt!==unityPublicIntel.generatedAt;unityPublicIntel=doc;
  }
  unityPublicIntelError='';
  if(Date.now()-unityPublicHistoryLast>6*3600000){
   const h=await read('fundamental-history.json'),hs=unityPublicStamp(h.generatedAt);
   if(h.items&&typeof h.items==='object'&&Number.isFinite(hs)&&hs<=Date.now()+60000&&(!unityPublicHistory||hs>=unityPublicStamp(unityPublicHistory.generatedAt))){
    changed=changed||!unityPublicHistory||h.generatedAt!==unityPublicHistory.generatedAt;unityPublicHistory=h;
   }
   if(unityPublicHistory)unityPublicHistoryLast=Date.now();
  }
 }catch(e){unityPublicIntelError=String(e.message||e);}
 finally{
  unityPublicIntelBusy=false;
  if(changed&&typeof unityAutoAnalysisSchedule==='function')unityAutoAnalysisSchedule('public-intelligence');
  if(typeof render==='function'&&typeof db!=='undefined'&&db)render();
 }
}
// A filed day alone is not an intraday timestamp; use only dates strictly before
// the decision day. Never mix periods or use a subsequent restatement.
function unityPublicAsOf(item,day){
 if(!item||!item.metrics||!(/^\d{4}-\d{2}-\d{2}$/).test(day)||!Number.isFinite(Date.parse(day)))return null;
 const eligible=r=>r&&!r.conflict&&typeof r.value==='number'&&Number.isFinite(r.value)&&r.periodEnd<=r.filed&&r.filed<day&&/^\d{4}-\d{2}-\d{2}$/.test(r.filed)&&/^\d{4}-\d{2}-\d{2}$/.test(r.periodEnd);
 const core=['revenue','netIncome','assets','equity','operatingCashFlow'];
 const periods=[...new Set(core.flatMap(k=>(item.metrics[k]||[]).filter(eligible).map(r=>r.periodEnd)))].sort().reverse();
 const period=periods[0];if(!period)return null;
 const metrics={};
 for(const [k,rows] of Object.entries(item.metrics)){
  if(!Array.isArray(rows))continue;
  const candidates=rows.filter(r=>eligible(r)&&r.periodEnd===period).sort((a,b)=>b.filed.localeCompare(a.filed)||a.priority-b.priority||b.accession.localeCompare(a.accession));
  if(!candidates.length)continue;
  const r=candidates[0];
  const same=candidates.filter(x=>x.filed===r.filed&&x.priority===r.priority);
  if(same.some(x=>x.value!==r.value))continue;
  metrics[k]=r;
 }
 const coverage=core.filter(k=>metrics[k]?.unit==='USD').length;
 const val=k=>metrics[k]?.unit==='USD'?metrics[k].value:NaN;
 const ratio=(n,d)=>val(d)>0&&Number.isFinite(val(n))?100*val(n)/val(d):null;
 const fcf=Number.isFinite(val('operatingCashFlow'))&&val('capitalExpenditure')>=0?val('operatingCashFlow')-val('capitalExpenditure'):null;
 return {period,asOf:day,coverage,metrics,netMargin:ratio('netIncome','revenue'),equityRatio:ratio('equity','assets'),fcf};
}
function unityPublicHistoryFor(stock){
 const items=Object.values(unityPublicHistory?.items||{});
 return items.find(x=>x.isin===stock.isin&&x.currency===stock.currency&&unityPublicSafeSource(x.source))||null;
}
function unityPublicHistoryPanel(stock){
 const item=unityPublicHistoryFor(stock);
 if(!item)return '<details class="unity-secondary-check"><summary>Historische Bilanzdaten · keine angebundene Quelle</summary><p class="tiny muted">Historische SEC-Jahresdaten werden zunächst für acht Emittenten erfasst. Keine Rückrechnung aus heutigen Bilanzwerten.</p></details>';
 const e=typeof esc==='function'?esc:x=>String(x??'').replace(/[<>&"]/g,'');
 const today=new Date().toISOString().slice(0,10),years=[0,1,2,3,4,5].map(i=>String(Number(today.slice(0,4))-i)+today.slice(4));
 const rows=years.map(d=>unityPublicAsOf(item,d)).filter(Boolean);
 const fmt=v=>Number.isFinite(v)?v.toLocaleString('de-DE',{maximumFractionDigits:1})+' %':'–';
 return '<details class="unity-secondary-check"><summary>Historische Bilanzdaten · '+rows.length+' Stichtage</summary><p class="tiny muted">SEC-Jahresabschluss; nur vor dem jeweiligen Stichtag veröffentlichte Werte. '+(item.status!=='ok'?'Letzte Quelle nicht erreichbar; archivierte Fakten bleiben sichtbar.':'')+' Keine historische Guidance oder vollständige Kaufempfehlung.</p>'+
 rows.map(r=>'<p class="tiny"><b>'+e(r.asOf)+'</b> · Geschäftsjahr '+e(r.period)+' · '+r.coverage+'/5 Kernwerte · Nettomarge '+fmt(r.netMargin)+' · Eigenkapitalquote '+fmt(r.equityRatio)+'</p>').join('')+
 '<p class="tiny"><a target="_blank" rel="noopener noreferrer" href="'+e(item.source)+'">SEC-Originalquelle</a></p></details>';
}
function unityPublicIntelligencePanel(){
 const now=Date.now(),doc=unityPublicIntel,gen=unityPublicStamp(doc?.generatedAt),fresh=Number.isFinite(gen)&&now>=gen&&now-gen<=3*UNITY_PUBLIC_DAY;
 const e=typeof esc==='function'?esc:x=>String(x??'').replace(/[<>&"]/g,'');
 const events=unityPublicMacroCalendar(now).events.filter(x=>unityPublicStamp(x.end)>=now&&unityPublicStamp(x.at)<=now+14*UNITY_PUBLIC_DAY).sort((a,b)=>unityPublicStamp(a.at)-unityPublicStamp(b.at)).slice(0,6);
 const formatted=t=>Number.isFinite(unityPublicStamp(t))?new Date(t).toLocaleString('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'}):'offen';
 const scan=doc?.marketScan;
 const scanText=scan&&fresh?'<p class="tiny"><b>Öffentlicher Marktfilter:</b> '+Number(scan.valid||0)+' verwendbare Kursreihen · '+Number(scan.up||0)+' Aufwärtstrend · '+Number(scan.down||0)+' Abwärtstrend · '+Number(scan.staleOrInvalid||0)+' veraltet / unvollständig. Kein Kauf- oder Verkaufssignal.</p>':'';
 const fx=(doc?.fxObservations||[]).filter(r=>r?.source==='https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'&&typeof r.eurPerUsd==='number'&&r.eurPerUsd>0&&Number.isFinite(unityPublicStamp(r.date))&&unityPublicStamp(r.date)<=now).sort((a,b)=>a.date.localeCompare(b.date));
 const last=fx.at(-1),prior=fx.at(-2);
 const fxText=last?'<p class="tiny"><b>Dollar-Referenz:</b> '+last.eurPerUsd.toFixed(4).replace('.',',')+' EUR je USD · '+e(last.date)+(prior?' · '+((last.eurPerUsd/prior.eurPerUsd-1)*100).toFixed(2).replace('.',',')+' % seit '+e(prior.date):'')+'. EZB-Tagesreferenz, keine Live-Notierung.</p>':'';
 const sources=Object.entries(doc?.sources||{}).map(([k,v])=>'<p class="tiny">'+e(k)+' · '+(v.status==='ok'?'Abruf erfolgreich':v.status==='seed'?'Startdaten':'Abruf nicht bestätigt')+' · '+e(formatted(v.checkedAt))+'</p>').join('');
 const health=Object.entries(doc?.health||{}).map(([k,v])=>'<p class="tiny">'+e(k)+' · '+(v.status==='recent'?'Snapshot vorhanden':v.status==='stale'?'veraltet':'offen')+' · '+e(formatted(v.generatedAt))+(v.flagged?' · '+v.flagged+' offene Quellen':'')+(v.failedSymbols?' · '+v.failedSymbols+' Symbolfehler':'')+'</p>').join('');
 return '<details class="home-status-fold"><summary>Marktereignisse &amp; Datenversorgung · '+(fresh?'Teilkalender':'Datenprüfung offen')+'</summary>'+
 '<p class="tiny muted">Öffentlicher Quellenlauf: '+e(formatted(doc?.generatedAt))+' · '+(unityPublicIntelError?'Abrufproblem. ':'')+'Keine vollständige Makroabdeckung oder Prognosen. Öffentlicher Serverlauf unabhängig vom iPhone; persönliche Entscheidungen weiterhin lokal.</p>'+
 events.map(x=>'<p class="tiny"><b>'+e(formatted(x.at))+' · '+e(x.label)+'</b> · <a target="_blank" rel="noopener noreferrer" href="'+e(x.source)+'">Quelle</a></p>').join('')+
 '<p class="tiny muted">Kurs- und Quellenstatus des letzten öffentlichen Laufs (kein Echtzeit-Nachweis):</p>'+scanText+fxText+sources+health+'</details>';
}
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{void unityLoadPublicIntelligence();});
