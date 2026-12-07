'use strict';
/* UNITY 0.27: prospective expectation vs official actual vs observed market
 * reaction. No direction forecast, no capital-flow inference, no real orders. */
let unityMacroStudy=null,unityMacroStudyBusy=false,unityMacroStudyLast=0,unityMacroStudyError='';
const UNITY_MACRO_STUDY_LABELS={fedUpper:'Fed Obergrenze',fedLower:'Fed Untergrenze',ecbDeposit:'EZB Einlagesatz',cpiMoM:'US CPI (Monat, SA)',coreCpiMoM:'US Kern-CPI (Monat, SA)',unemployment:'US Arbeitslosenquote',payrolls:'US Beschäftigungsänderung'};
const UNITY_MACRO_STUDY_DAY=86400000;
function unityMacroStudyNum(x){return typeof x==='number'&&Number.isFinite(x);}
function unityMacroStudyDate(x){const t=Date.parse(x||'');return Number.isFinite(t)?t:NaN;}
function unityMacroStudyUrl(s,kind){
 try{const u=new URL(s);return u.protocol==='https:'&&(kind==='expectation'?['www.reuters.com','www.usbank.com']:['www.federalreserve.gov','www.ecb.europa.eu','www.bls.gov']).includes(u.hostname);}catch(_){return false;}
}
function unityMacroEventEvidence(event,now=Date.now(),doc=unityMacroStudy){
 const row=doc?.items?.[event?.id];
 const at=unityMacroStudyDate(event?.at),end=unityMacroStudyDate(event?.end);
 if(!row||row.event?.at!==event.at||row.event?.end!==event.end||row.tradeApproved!==false||!Number.isFinite(at)||!Number.isFinite(end))return null;
 const expectation=(row.expectations||[]).filter(r=>{
  const frozen=unityMacroStudyDate(r.frozenAt),published=unityMacroStudyDate(r.publishedDay+'T23:59:59Z');
  return r.scheduledAt===event.at&&frozen<at&&frozen<=now&&published<=frozen&&
  unityMacroStudyNum(r.value)&&r.unit==='percent'&&Object.hasOwn(UNITY_MACRO_STUDY_LABELS,r.metric)&&
  ['economist-survey','survey-reported-by-bank'].includes(r.kind)&&unityMacroStudyUrl(r.source,'expectation');
 });
 const a=row.actual,seen=unityMacroStudyDate(a?.observedAt);
 let actual=null;
 const host=event.id.startsWith('fed-')?'www.federalreserve.gov':event.id.startsWith('ecb-')?'www.ecb.europa.eu':event.id.startsWith('bls-')?'www.bls.gov':'';
 if(a&&a.kind==='official-release-observed'&&a.scheduledAt===event.at&&a.releaseDay===event.at.slice(0,10)&&at<=seen&&seen<=now&&unityMacroStudyUrl(a.source)&&new URL(a.source).hostname===host&&a.metrics&&typeof a.metrics==='object'){
  const keys=event.id.startsWith('fed-')?['fedUpper','fedLower']:event.id.startsWith('ecb-')?['ecbDeposit']:event.id.startsWith('bls-cpi-')?['cpiMoM','coreCpiMoM']:['unemployment','payrolls'];
  const metrics={};
  for(const k of keys)if(unityMacroStudyNum(a.metrics[k])&&Math.abs(a.metrics[k])<=(k==='payrolls'?2000000:k==='unemployment'?35:25))metrics[k]=a.metrics[k];
  if(Object.keys(metrics).length)actual={...a,metrics};
 }
 const surprises=actual?expectation.filter(x=>unityMacroStudyNum(actual.metrics[x.metric])).map(x=>({metric:x.metric,expected:x.value,actual:actual.metrics[x.metric],deltaPP:Math.round((actual.metrics[x.metric]-x.value)*10000)/10000,source:x.source,frozenAt:x.frozenAt})):[];

 // Provisional asymmetric risk check; a positive rate/inflation surprise
 // is NOT automatically negative equity performance or a forecast.
 const adverseShock=surprises.some(x=>['fedUpper','ecbDeposit'].includes(x.metric)?x.deltaPP>=.25:['cpiMoM','coreCpiMoM'].includes(x.metric)?x.deltaPP>=.2:false);
 return {expectation,actual,surprises,adverseShock,eventId:event.id,sourceError:row.sourceError||null};
}
async function unityLoadMacroStudy(force=false){
 if(unityMacroStudyBusy||!force&&unityMacroStudy&&Date.now()-unityMacroStudyLast<10*60000)return;
 unityMacroStudyBusy=true;
 try{
  const c=typeof AbortController==='function'?new AbortController():null,t=c?setTimeout(()=>c.abort(),15000):null;
  let r;try{r=await fetch('./data/macro-event-study.json?t='+Date.now(),{cache:'no-store',credentials:'omit',signal:c?.signal});}finally{if(t)clearTimeout(t);}
  if(!r.ok)throw Error('HTTP '+r.status);
  const d=await r.json(),stamp=unityMacroStudyDate(d.generatedAt);
  if(d.schemaVersion!==1||d.coverage!=='partial'||!d.items||Array.isArray(d.items)||!Number.isFinite(stamp)||stamp>Date.now()+60000)throw Error('Ereignisdaten noch nicht verfügbar');
  if(!unityMacroStudy||stamp>=unityMacroStudyDate(unityMacroStudy.generatedAt)){
   const changed=!unityMacroStudy||stamp!==unityMacroStudyDate(unityMacroStudy.generatedAt);unityMacroStudy=d;
   if(changed&&typeof unityAutoAnalysisSchedule==='function')unityAutoAnalysisSchedule('macro-outcome');
  }
  unityMacroStudyLast=Date.now();unityMacroStudyError='';
 }catch(e){unityMacroStudyError=String(e.message||e);}
 finally{unityMacroStudyBusy=false;if(typeof render==='function'&&typeof db!=='undefined'&&db)render();}
}
function unityMacroStudyEsc(s){return typeof esc==='function'?esc(s):String(s??'').replace(/[<>&"]/g,'');}
function unityMacroStudyFmt(v,n=2){return unityMacroStudyNum(v)?v.toLocaleString('de-DE',{maximumFractionDigits:n}):'–';}
function unityMacroStudyTime(v){return Number.isFinite(unityMacroStudyDate(v))?new Date(v).toLocaleString('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'}):'offen';}
function unityMacroStudyPanel(){
 const now=Date.now(),doc=unityMacroStudy;
 const rows=Object.values(doc?.items||{}).filter(x=>x.event&&Number.isFinite(unityMacroStudyDate(x.event.at))).sort((a,b)=>a.event.at.localeCompare(b.event.at));
 const upcoming=rows.filter(x=>unityMacroStudyDate(x.event.at)>now&&unityMacroStudyDate(x.event.at)<=now+14*UNITY_MACRO_STUDY_DAY).slice(0,5);
 const past=rows.filter(x=>unityMacroStudyDate(x.event.at)<=now).slice(-4).reverse();
 const e=unityMacroStudyEsc,fmt=unityMacroStudyFmt;
 const describe=r=>{
  const d=unityMacroEventEvidence(r.event,now,doc),ex=d?.expectation||[],act=d?.actual;
  let html='<p class="tiny"><b>'+e(unityMacroStudyTime(r.event.at))+' · '+e(r.event.label)+'</b></p>';
  if(ex.length)html+=ex.map(x=>'<p class="tiny muted">Vorab: '+e(UNITY_MACRO_STUDY_LABELS[x.metric])+' '+fmt(x.value)+' % · '+e(x.publishedDay)+' · <a target="_blank" rel="noopener noreferrer" href="'+e(x.source)+'">Erwartungsquelle</a></p>').join('');
  else html+='<p class="tiny muted">Keine vorab eingefrorene Vergleichserwartung.</p>';
  if(act)html+=Object.entries(act.metrics).map(([k,v])=>'<p class="tiny">Amtlich: '+e(UNITY_MACRO_STUDY_LABELS[k])+' '+fmt(v)+(k==='payrolls'?' Stellen':' %')+' · <a target="_blank" rel="noopener noreferrer" href="'+e(act.source)+'">Originalquelle</a></p>').join('');
  else html+='<p class="tiny muted">'+(unityMacroStudyDate(r.event.at)>now?'Noch nicht veröffentlicht.':'Amtliches Ergebnis noch nicht bestätigt.')+'</p>';
  const check=r.seriesCrossCheck;
  if(!act&&check?.kind==='official-revisable-series-calculation'&&check.initialRelease===false&&check.source==='https://api.bls.gov/publicAPI/v1/timeseries/data/'&&unityMacroStudyDate(check.observedAt)>=unityMacroStudyDate(r.event.at)&&unityMacroStudyDate(check.observedAt)<=now&&/^\d{4}-\d{2}$/.test(check.referenceMonth||'')){
   html+='<p class="tiny muted">Amtliche, revidierbare Zeitreihen-Gegenprobe ('+e(check.referenceMonth)+', kein Erstveröffentlichungsnachweis): '+Object.entries(check.metrics||{}).filter(([k,v])=>Object.hasOwn(UNITY_MACRO_STUDY_LABELS,k)&&unityMacroStudyNum(v)).map(([k,v])=>e(UNITY_MACRO_STUDY_LABELS[k])+' '+fmt(v)+(k==='payrolls'?' Stellen':' %')).join(' · ')+' · <a target="_blank" rel="noopener noreferrer" href="https://www.bls.gov/developers/">BLS API</a></p>';
  }
  if(d?.surprises.length)html+=d.surprises.map(x=>'<p class="tiny">Abweichung '+e(UNITY_MACRO_STUDY_LABELS[x.metric])+': '+(x.deltaPP>0?'+':'')+fmt(x.deltaPP)+' Prozentpunkte</p>').join('');
  const fx=r.fxReaction;
  if(fx?.unit==='EUR per USD'&&unityMacroStudyNum(fx.returnPct)&&fx.from<r.event.at.slice(0,10)&&fx.to>r.event.end.slice(0,10)&&unityMacroStudyDate(fx.to)<now)html+='<p class="tiny muted">EUR je USD '+(fx.returnPct>0?'+':'')+fmt(fx.returnPct)+' % · '+e(fx.from)+' bis '+e(fx.to)+' (EZB-Tagesreferenz, keine Kausalität).</p>';
  return html;
 };
 return '<details class="home-status-fold"><summary>Ereignisintelligenz · '+upcoming.length+' bevorstehend / '+past.filter(x=>x.actual).length+' jüngste amtliche Ergebnisse</summary>'+
 '<p class="tiny muted">Stand '+e(unityMacroStudyTime(doc?.generatedAt))+' · '+(unityMacroStudyError?'Quellenabruf offen. ':'')+'Vergleich nur bei vorab registrierter, datierter Erwartung. Keine vollständige Konsensversorgung, keine Aussage über Kapitalströme aus Kursbewegungen.</p>'+
 [...upcoming,...past].map(describe).join('')+'<p class="tiny muted">Fed, EZB, US CPI und Arbeitsmarkt im Pilot. Projektionen und Pressekonferenzen nicht vollständig maschinell interpretiert; keine automatische Kauf-/Verkaufsfreigabe.</p></details>';
}
function unityMacroStockPanel(stock){
 if(!stock?.isin||!unityMacroStudy)return '';
 const now=Date.now(),e=unityMacroStudyEsc,fmt=unityMacroStudyFmt;
 const rows=Object.values(unityMacroStudy.items||{}).filter(r=>{
  const v=r.dailyReaction?.[stock.isin],day=r.event?.at?.slice(0,10);
  return v&&v.currency===stock.currency&&unityMacroStudyNum(v.returnPct)&&v.from<day&&v.to>r.event.end.slice(0,10)&&unityMacroStudyDate(v.to)<now;
 }).sort((a,b)=>b.event.at.localeCompare(a.event.at)).slice(0,3);
 const lines=rows.map(r=>{const x=r.dailyReaction[stock.isin];return '<p class="tiny"><b>'+e(r.event.label)+'</b> · '+(x.returnPct>0?'+':'')+fmt(x.returnPct)+' % · '+e(x.from)+' bis '+e(x.to)+' · '+e(x.currency)+' ('+e(x.exchange)+')</p>';}).join('');
 return '<details class="unity-secondary-check"><summary>Makro-Reaktion · '+rows.length+' beobachtete Zeitfenster</summary>'+
 (lines||'<p class="tiny muted">Noch keine passenden abgeschlossenen Kursfenster.</p>')+
 '<p class="tiny muted">Vergleich Schlusskurs vor Ereignistag mit erstem Schlusskurs eines späteren Tages. Mehrere Ereignisse können sich überlagern; keine isolierte Kursursache, keine Kapitalflussmessung.</p></details>';
}
