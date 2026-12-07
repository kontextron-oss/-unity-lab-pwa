'use strict';
/* Official issuer IR calendar monitor. A missing date remains missing. */
let unityIssuerCalendar=null,unityIssuerCalendarError='',unityIssuerCalendarLoading=false;
let unityIssuerCalendarLast=0;
function unityIssuerCalendarKey(stock){
 const items=unityIssuerCalendar?.items||{};
 // New feeds are ISIN-bound; a same-symbol security is not an issuer match.
 const isin=String(stock?.isin||'').toUpperCase();
 if(isin){
  const matches=Object.entries(items).filter(([,v])=>v?.isin===isin);
  if(matches.length===1)return matches[0][0];
  if(matches.length>1)return '';
 }
 const values=[stock?.providerSymbol,stock?.ticker,stock?.isin].filter(Boolean).map(v=>String(v).toUpperCase());
 for(const value of values){const key=value.split('.')[0];const item=items[key];if(item&&!item.isin)return key;}
 return '';
}
function unityIssuerCalendarItem(stock){
 const key=unityIssuerCalendarKey(stock);return key?unityIssuerCalendar.items[key]:null;
}
function unityIssuerCalendarFresh(item=null,now=Date.now()){
 const stamp=Date.parse(item?.checkedAt||(!item?.isin?unityIssuerCalendar?.generatedAt:'')||'');
 return Number.isFinite(stamp)&&now-stamp<48*3600000&&stamp<=now+3600000;
}
function unityIssuerCalendarEvent(stock,now=Date.now()){
 const item=unityIssuerCalendarItem(stock);
 const empty={confirmed:false,tentative:false,lastKnown:false,date:'',sourceUrl:'',checkedAt:''};
 if(!item||!/^https:\/\//.test(String(item.sourceUrl||'')))return empty;
 const fresh=unityIssuerCalendarFresh(item,now);
 const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(String(d||''))&&Number.isFinite(Date.parse(d))&&Date.parse(d)>=now-86400000&&Date.parse(d)<=now+401*86400000;
 const current=valid(item.nextEarnings)?item.nextEarnings:'';
 const remembered=valid(item.lastKnownEarnings)?item.lastKnownEarnings:'';
 const confirmed=fresh&&item.status==='confirmed-future-earnings'&&!!current&&item.earnings?.tentative!==true;
 const tentative=fresh&&item.status==='tentative-future-earnings'&&!!current;
 const lastKnown=!confirmed&&!tentative&&!!(current||remembered);
 return {confirmed,tentative,lastKnown,date:confirmed||tentative?current:current||remembered,sourceUrl:item.sourceUrl,checkedAt:item.checkedAt||'',label:item.eventLabel||''};
}
function unityIssuerEvidenceMatrix(stock){
 const calendar=unityIssuerCalendarItem(stock),event=unityIssuerCalendarEvent(stock);
 const item=typeof unityFundPilotItem==='function'?unityFundPilotItem(stock):null;
 const end=String(item?.latestFiling?.periodEnd||''),age=Date.parse(end+'T12:00:00Z');
 const reportFresh=Number.isFinite(age)&&age<=Date.now()&&Date.now()-age<=550*86400000;
 const required=['revenue','netIncome','assets','equity','operatingCashFlow'];
 const fundamentals=!!item&&reportFresh&&required.every(key=>Number.isFinite(Number(item.metrics?.[key]?.value)));
 const earnings=event.confirmed;
 return [
  {key:'fundamentals',title:'Fundamentaldaten',verified:fundamentals,
   detail:fundamentals?'Vollständiger geprüfter Jahresbericht '+end:'Vollständiger, frischer Jahresbericht fehlt',
   date:fundamentals?end:'',sourceUrl:item?.latestFiling?.reportUrl||calendar?.annualReportUrl||''},
  {key:'earnings',title:'Nächster Ergebnisbericht',verified:earnings,
   detail:earnings?'Offiziell bestätigt':event.tentative?'Vorläufiger Termin – keine Bestätigung':event.lastKnown?'Letzter bekannter Termin – erneute Bestätigung erforderlich':'Kein eindeutig zukünftiger Termin belegt',
   date:event.date,sourceUrl:event.sourceUrl},
  {key:'guidance',title:'Guidance',verified:false,
   detail:'Keine einzeln zugeordnete, aktuelle Primärquelle geprüft',date:'',sourceUrl:''},
  {key:'thesis',title:'These & Widerlegung',verified:false,
   detail:'Keine belegte These mit überprüfbarer Widerlegungsbedingung hinterlegt',date:'',sourceUrl:''},
  {key:'risk',title:'Unternehmensrisiken',verified:false,
   detail:'Keine einzeln geprüften Risikofaktoren als Entscheidungsbeleg hinterlegt',date:'',sourceUrl:''}
 ];
}
function unityIssuerEvidencePanel(stock){
 const rows=unityIssuerEvidenceMatrix(stock);
 let h='<section class="panel unity-issuer-calendar"><h3>Entscheidungsbelege · Unternehmen</h3><p class="tiny muted">Jeder Bereich braucht Quelle, Stichtag und eindeutige Zuordnung. Eine Meldungsüberschrift oder ein Kalendertermin ersetzt keine Guidance-, Risiko- oder Thesenprüfung.</p><div class="unity-issuer-events">';
 for(const row of rows){
  const link=/^https:\/\//.test(String(row.sourceUrl||''))?'<a href="'+esc(row.sourceUrl)+'" target="_blank" rel="noopener noreferrer">Original öffnen</a>':'';
  h+='<div class="unity-issuer-event"><span><strong>'+esc(row.title)+'</strong><small>'+esc(row.verified?'✓ belegt':'○ offen')+(row.date?' · '+esc(row.date):'')+' · '+esc(row.detail)+'</small></span>'+link+'</div>';
 }
 return h+'</div><p class="tiny muted">Offene Belege verhindern eine vollständige Investmentwertung. Sie werden nicht durch technische Signale, Kursbewegungen oder einen Score ersetzt.</p></section>';
}
function unityIssuerCalendarDecisionEvidence(stock){
 const rows=unityIssuerEvidenceMatrix(stock);
 const byKey=key=>rows.find(row=>row.key===key)||{};
 return {earnings:unityIssuerCalendarEvent(stock),
   guidance:{verified:false,label:byKey('guidance').detail||'',sourceUrl:''},
   fundamentals:{verified:byKey('fundamentals').verified===true,periodEnd:byKey('fundamentals').date||''},
   positionRisk:null};
}
// Compatibility for older direct-start pages. The cockpit merges this source.
function unityIssuerDecisionEvidence(stock){return unityIssuerCalendarDecisionEvidence(stock);}
function unityIssuerCalendarPanel(stock){
 const item=unityIssuerCalendarItem(stock);
 let h='<section class="panel unity-issuer-calendar"><h3>Earnings & Guidance · offizielle IR-Quelle</h3>';
 if(!item)return h+'<p class="tiny muted">'+(unityIssuerCalendarLoading?'IR-Kalender werden geprüft.':unityIssuerCalendarError?'IR-Kalenderquelle derzeit nicht erreichbar.':'Für diesen Titel ist noch keine offizielle IR-Kalenderquelle hinterlegt.')+'</p></section>';
 const event=unityIssuerCalendarEvent(stock),confirmed=event.confirmed;
 h+='<p><b>'+ (confirmed?'Nächster Ergebnis-Termin bestätigt':'Nächster Ergebnis-Termin nicht bestätigt')+'</b></p>'+
   '<p>'+ (confirmed?'Offizielle Ankündigung für '+esc(event.date)+'.':event.tentative?'Vorläufig angekündigt: '+esc(event.date)+'. Keine vollständige Freigabe.':event.lastKnown?'Letzter bekannter Termin: '+esc(event.date)+'. Erneute Bestätigung erforderlich.':'Kein eindeutig zukünftiger Ergebnis-Termin belegt. Es wird kein Datum geschätzt.')+'</p>'+
   '<p class="tiny muted">Guidance: noch nicht einzeln aus einer zugeordneten Unternehmensveröffentlichung geprüft · Quellenstand: '+esc(String(item.checkedAt||'').slice(0,10)||'offen')+'.</p>';
 if(/^https:\/\//.test(String(item.sourceUrl||'')))h+='<p><a href="'+esc(item.sourceUrl)+'" target="_blank" rel="noopener noreferrer">Offizielle IR-Kalenderseite öffnen</a></p>';
 if(/^https:\/\//.test(String(item.annualReportUrl||'')))h+='<p class="tiny muted">Jahresabschluss-Quelle registriert · <a href="'+esc(item.annualReportUrl)+'" target="_blank" rel="noopener noreferrer">offiziellen Jahresbericht öffnen</a>. Die Kennzahlen werden erst nach eindeutiger Extraktion als belegt gewertet.</p>';
 return h+'</section>';
}
async function unityLoadIssuerCalendar(force=false){
 if(unityIssuerCalendarLoading||(!force&&unityIssuerCalendar&&Date.now()-unityIssuerCalendarLast<15*60000))return;
 unityIssuerCalendarLoading=true;
 try{
  const c=typeof AbortController==='function'?new AbortController():null;
  const timer=c?setTimeout(()=>c.abort(),12000):null;
  let res;
  try{res=await fetch('./data/issuer-calendar.json?t='+Date.now(),{cache:'no-store',credentials:'omit',signal:c?.signal});}finally{if(timer)clearTimeout(timer);}
  if(!res.ok)throw Error('HTTP '+res.status);
  const x=await res.json(),stamp=Date.parse(x.generatedAt||'');
  if(x.schemaVersion!==1||!x.items||Array.isArray(x.items)||!Number.isFinite(stamp)||stamp>Date.now()+3600000)throw Error('Ungültiger Unternehmenskalender');
  const previous=Date.parse(unityIssuerCalendar?.generatedAt||'');
  if(!Number.isFinite(previous)||stamp>=previous){
   const changed=!unityIssuerCalendar||JSON.stringify(unityIssuerCalendar.items)!==JSON.stringify(x.items);
   unityIssuerCalendar=x;
   if(changed&&typeof unityAutoAnalysisSchedule==='function')unityAutoAnalysisSchedule('issuer-calendar');
  }
  unityIssuerCalendarLast=Date.now();unityIssuerCalendarError='';
 }catch(err){unityIssuerCalendarError=String(err?.message||'Load failed');}
 finally{unityIssuerCalendarLoading=false;if(typeof render==='function')render();}
}
unityLoadIssuerCalendar();
