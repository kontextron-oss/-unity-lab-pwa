'use strict';
/* UNITY 0.15.0 – read-only diagnosis of SOURCE readiness versus adverse signals.
   No writes, no score fabrication, and no trade approval. Keep overview O(stocks). */
const UNITY_READINESS_PILOTS=[
  {isin:'CH0012221716',name:'ABB'},
  {isin:'FR0000121972',name:'Schneider Electric'},
  {isin:'DE000ENER6Y0',name:'Siemens Energy'},
  {isin:'DE0006231004',name:'Infineon'}
];
const UNITY_READINESS_LABELS={
  quote:'Tageskurs / Börsenplatz',history:'Kursreihe (200 Tage)',
  fx:'EUR-Umrechnung',filing:'Geprüfte Unternehmenszahlen',
  earnings:'Ergebnis-Termin',valuation:'Bewertungsgrundlage',
  guidance:'Guidance-Prüfung',thesis:'Investmentthese',
  risks:'Risiken und Widerlegung'
};
function unityReadinessEvidence(s){
  const fields={},missing=[],adverse=[];
  const set=(key,ok,detail,source='',stamp='',status='missing')=>{
    const kind=ok?'ready':status;
    fields[key]={key,label:UNITY_READINESS_LABELS[key],status:kind,detail:String(detail||''),source:String(source||''),stamp:String(stamp||'')};
    if(!ok)missing.push(fields[key]);
  };
  const q=typeof unityHomeQuote==='function'?unityHomeQuote(s):null;
  const x=q?.x||null,m=q?.m||null,quality=q?.quality||null;
  const quoteOk=!!x&&!!q?.valid&&Number(x.price)>0&&
    x.currency===s.currency&&!!String(x.exchange||'').trim();
  const quoteStatus=quality?.level==='stale'?'stale':quality?.level==='invalid'?'conflict':
    quality?.level==='warning'?'failed':'missing';
  set('quote',quoteOk,quoteOk?'Schlusskurs '+x.date+' · '+x.price+' '+x.currency:
    quality?.detail||'Keine aktuelle, plausible und passend zugeordnete Börsenreferenz',
    x?.source||x?.providerSymbol||'',x?.date||'',quoteStatus);
  const historyOk=quoteOk&&!!q?.technical&&Array.isArray(x?.points)&&x.points.length>=200;
  set('history',historyOk,historyOk?x.points.length+' gültige historische Beobachtungen':
    'Für die technische Prüfung werden mindestens 200 gültige Börsentage benötigt.',
    x?.source||'',x?.date||'',quoteStatus==='stale'?'stale':'missing');
  const fx=typeof unityEuroRate==='function'?unityEuroRate(s.currency):null;
  const fxOk=!!fx&&Number.isFinite(Number(fx.rate))&&Number(fx.rate)>0;
  set('fx',fxOk,fxOk?'EUR je '+s.currency+': '+Number(fx.rate).toFixed(5):
    'Für '+String(s.currency||'?')+' fehlt ein gültiger EUR-Umrechnungskurs.',
    fx?.source||'',fx?.date||'',fxOk?'ready':'missing');
  const report=typeof unityFundPilotItem==='function'?unityFundPilotItem(s):null;
  const filing=typeof unityDeepFilingEvidence==='function'?unityDeepFilingEvidence(s):null;
  const reportOk=filing?.verified===true;
  const reportStatus=String(report?.status||'kein Datensatz');
  const partial=Object.keys(report?.officialHighlights?.facts||{}).length;
  const pdfCore=report?.status==='issuer-pdf-metrics-complete'&&
    report?.annualReport?.coreMetricsValidated===true&&
    report?.annualReport?.stale!==true&&
    report?.latestFiling?.sourceType==='issuer-audited-annual-report'&&
    report?.latestFiling?.periodEnd===report?.annualReport?.periodEnd&&
    ['revenue','netIncome','assets','equity','operatingCashFlow'].every(k=>{
      const f=report?.metrics?.[k];
      return f&&f.periodEnd===report.latestFiling.periodEnd&&Number.isFinite(Number(f.value))&&
        Number(f.value)>0&&f.currency===report.reportCurrency;
    });
  set('filing',reportOk||pdfCore,
    reportOk?'Vergleichbare, geprüfte Kennzahlen aus '+filing.period:
    pdfCore?'Fünf Konzernkennzahlen aus offiziellem, geprüften PDF-Jahresbericht '+report.latestFiling.periodEnd+
      ' · Datenbeleg vorhanden; strenge UNITY-Kauffreigabe bleibt gesondert.':
    'Status: '+reportStatus+(partial?' · '+partial+' Fakten aus Emittentenmeldung, aber kein vollständig geprüfter Bericht':'')+
    '. Fehlende/ungeprüfte Berichtskennzahlen sind kein negatives Unternehmensurteil.',
    filing?.source||report?.latestFiling?.reportUrl||report?.officialHighlights?.sourceUrl||'',
    filing?.period||report?.latestFiling?.periodEnd||report?.checkedAt||'',
    reportStatus==='source-unavailable'?'failed':'missing');
  const cal=typeof unityIssuerCalendarItem==='function'?unityIssuerCalendarItem(s):null;
  const calFresh=typeof unityIssuerCalendarFresh==='function'&&unityIssuerCalendarFresh(cal);
  const manual=typeof unityDecisionFundamentals==='function'?unityDecisionFundamentals(s):typeof cache!=='undefined'?(cache.fundamentals||[]).find(row=>row.id===s.id)||{}:{};
  const event=typeof unityIssuerCalendarEvent==='function'?unityIssuerCalendarEvent(s):null;
  const issuerDate=event?event.confirmed?event.date:'':calFresh&&cal?.status==='confirmed-future-earnings'?String(cal.nextEarnings||''):'';
  const manualDate=manual.earningsConfirmed===true&&!event?.tentative&&!event?.lastKnown?String(manual.earningsDate||''):'';
  const earningsDate=issuerDate||manualDate;
  const earningsValid=/^\d{4}-\d{2}-\d{2}$/.test(earningsDate)&&
    Number.isFinite(Date.parse(earningsDate))&&Date.parse(earningsDate)>=Date.now()-86400000;
  const issuerConfirmed=!!issuerDate&&earningsValid;
  const earningsSource=issuerConfirmed?cal?.sourceUrl||'Offizielle Emittentenseite':
    manualDate?(manual.dataSource||'Manueller UNITY-Datensatz'):'';
  set('earnings',earningsValid,'Nächster Termin: '+(earningsValid?earningsDate:'nicht zuverlässig bestätigt')+
    (manualDate&&!issuerConfirmed?' (manuell hinterlegt)':''),
    earningsSource,cal?.checkedAt||'',cal&&!calFresh?'stale':'missing');
  const riskDate=event?.date||earningsDate;
  if(riskDate&&Date.parse(riskDate)>=Date.now()-86400000&&Date.parse(riskDate)<Date.now()+7*86400000)
    adverse.push('Ergebnisereignis in weniger als sieben Tagen (bestätigt oder vorläufig bekannt)');
  const required=['eps','bookValue','fairValue','roe','debtEquity','epsGrowth','fcfYield',
    'stop','target','flowScore','alternativesScore'];
  const hasNum=k=>manual[k]!==undefined&&manual[k]!==null&&manual[k]!==''&&
    Number.isFinite(Number(manual[k]));
  const unfilled=required.filter(k=>!hasNum(k));
  const evidenceOk=!!String(manual.dataSource||'').trim()&&
    !!String(manual.flowEvidence||'').trim()&&!!String(manual.alternativeEvidence||'').trim();
  const valuationInputs=unfilled.length===0&&evidenceOk&&manual.balanceChecked===true;
  set('valuation',valuationInputs,valuationInputs?'Manuelle Bewertungs- und Risiko-Eingaben vorhanden (materielle Prüfung bleibt gesondert)':
    'Unvollständig: '+(unfilled.length?unfilled.join(', '):'')+
    (!evidenceOk?(unfilled.length?', ':'')+'Quellen-/Kapitalfluss-/Alternativenbeleg':'')+
    (manual.balanceChecked!==true?', Bilanzprüfung':''),
    manual.dataSource||'','', 'missing');
  set('guidance',manual.guidanceChecked===true,manual.guidanceChecked===true?
    'Guidance als geprüft hinterlegt (Quellenbeleg gesondert prüfen)':'Guidance noch nicht als geprüft hinterlegt',
    manual.dataSource||'','','missing');
  set('thesis',!!String(manual.thesis||'').trim(),
    manual.thesis?'These vorhanden':'Begründete Investmentthese fehlt',
    manual.dataSource||'','','missing');
  set('risks',!!String(manual.risks||'').trim(),
    manual.risks?'Risikotext vorhanden':'Dokumentierte Risiken und Widerlegungsbedingung fehlen',
    manual.dataSource||'','','missing');
  // These are genuinely unfavourable observed conditions; they remain distinct
  // from absent sources. Missing data is NEVER interpreted as a sell signal.
  if(quoteOk&&historyOk&&m){
    if(m.trend==='Abwärtstrend')adverse.push('Aktueller technischer Abwärtstrend');
    if(m.rsi!==null&&m.rsi!==undefined&&m.rsi!==''&&Number.isFinite(Number(m.rsi))&&
      (Number(m.rsi)<40||Number(m.rsi)>68))
      adverse.push('RSI außerhalb des technischen Einstiegskorridors 40–68');
  }
  if(quoteOk&&hasNum('fairValue')&&Number(manual.fairValue)>0){
    const margin=(Number(manual.fairValue)-Number(x.price))/Number(manual.fairValue)*100;
    if(margin<10)adverse.push('Berechnete Sicherheitsmarge unter 10 %');
  }
  if(quoteOk&&['stop','target'].every(hasNum)&&Number(manual.stop)>0&&
     Number(manual.stop)<Number(x.price)&&Number(manual.target)>Number(x.price)){
    const rr=(Number(manual.target)-Number(x.price))/(Number(x.price)-Number(manual.stop));
    if(rr<2)adverse.push('Chance-Risiko-Verhältnis unter 2:1');
  }
  const technicalReady=quoteOk&&historyOk;
  const sourceComplete=missing.length===0;
  return {s,fields,missing,adverse,technicalReady,sourceComplete,
    status:missing.length?'missing':adverse.length?'negative':'review',
    // A complete source checklist is NOT itself a BUY approval.
    tradeApproved:false};
}
/* Platform-neutral, read-only coverage contract for EVERY equity in the user's
   masterlist. It contains source states, never an inferred score or trade signal.
   PC/pCloud adapters can consume this JSON without app-specific object references. */
function unityStandardizeReadiness(r){
  const s=r.s||{};
  const fields={};
  for(const [key,f] of Object.entries(r.fields||{})){
    fields[key]={status:f.status,label:f.label,detail:f.detail,source:f.source,stamp:f.stamp};
  }
  const statuses=Object.values(fields).map(f=>f.status);
  const dataStatus=statuses.includes('conflict')?'conflict':
    statuses.includes('failed')?'source-failed':
    statuses.includes('stale')?'stale':
    statuses.includes('missing')?'incomplete':'ready';
  return {
    schemaVersion:1,
    kind:'equity-data-readiness',
    instrument:{
      id:String(s.id||''),isin:String(s.isin||''),ticker:String(s.ticker||''),
      name:String(s.name||''),exchange:String(s.exchange||''),currency:String(s.currency||'')
    },
    dataStatus,
    technicalReady:r.technicalReady===true,
    sourceComplete:r.sourceComplete===true,
    missingKeys:r.missing.map(f=>f.key),
    adverseSignals:r.adverse.slice(),
    fields,
    // A complete checklist does NOT grant a buy, paper order, or broker access.
    tradeApproved:false
  };
}
function unityReadinessStandardDataset(list){
  const selected=Array.isArray(list)?list:typeof stocks==='function'?stocks():[];
  const equities=selected.filter(s=>!(typeof unityIsCryptoAsset==='function'&&unityIsCryptoAsset(s)));
  const records=equities.map(s=>unityStandardizeReadiness(unityReadinessEvidence(s)));
  return {
    schemaVersion:1,kind:'unity-equity-readiness-dataset',
    total:records.length,
    counts:{
      technicalReady:records.filter(r=>r.technicalReady).length,
      sourceComplete:records.filter(r=>r.sourceComplete).length,
      incomplete:records.filter(r=>r.dataStatus!=='ready').length,
      adverse:records.filter(r=>r.adverseSignals.length>0).length
    },
    records
  };
}
/* UNITY 0.17.2: prioritize source work, never manufacture company facts.
   Only technically analyzable equities without observed adverse signals qualify.
   This ranks SOURCE CHECKS (not stocks, valuations or trade decisions). */
const UNITY_GAP_PRIORITY=Object.freeze({
  earnings:9,filing:8,valuation:7,guidance:6,risks:4,thesis:3,
  fx:2,quote:2,history:2
});
function unityPrioritySourceGaps(readinessRecords,limit=3){
  const records=(Array.isArray(readinessRecords)?readinessRecords:[]).filter(r=>
    r?.technicalReady===true&&Array.isArray(r.adverse)&&r.adverse.length===0&&
    Array.isArray(r.missing)&&r.missing.length>0);
  const groups=new Map();
  for(const r of records){
    const seen=new Set();
    for(const f of r.missing){
      const key=String(f?.key||'');
      if(!key||seen.has(key))continue;
      seen.add(key);
      if(!groups.has(key))groups.set(key,{key,label:String(f.label||key),count:0,names:[]});
      const item=groups.get(key);
      item.count++;
      if(item.names.length<3)item.names.push(String(r.s?.name||r.s?.ticker||r.s?.isin||'Aktie'));
    }
  }
  return [...groups.values()].map(g=>({
    ...g,priority:UNITY_GAP_PRIORITY[g.key]||1,
    impact:(UNITY_GAP_PRIORITY[g.key]||1)*g.count
  })).sort((a,b)=>b.impact-a.impact||b.priority-a.priority||
    a.key.localeCompare(b.key)).slice(0,Math.max(0,Math.min(3,Math.floor(Number(limit)||0))));
}
function unityReadinessOverview(list){
  const selected=Array.isArray(list)?list:typeof stocks==='function'?stocks():[];
  // Crypto has a separate 24/7 data and risk model, not issuer-filing readiness.
  const equities=selected.filter(s=>!(typeof unityIsCryptoAsset==='function'&&unityIsCryptoAsset(s)));
  const records=equities.map(unityReadinessEvidence);
  const count=key=>records.filter(x=>x[key]).length;
  const missing=records.filter(x=>x.missing.length).length;
  const adverse=records.filter(x=>x.adverse.length).length;
  const pilots=UNITY_READINESS_PILOTS.map(p=>{
    const found=records.find(r=>String(r.s.isin||'')===p.isin);
    return {name:p.name,found};
  });
  let h='<section class="panel unity-readiness-overview" aria-label="Datenfreigabe und Entscheidungsreife">'+
    '<h3>UNITY · Datenfreigabe</h3><div class="unity-readiness-metrics">'+
    '<span><b>'+count('technicalReady')+'/'+records.length+'</b><small>technisch auswertbar</small></span>'+
    '<span><b>'+count('sourceComplete')+'</b><small>Prüffelder belegt</small></span>'+
    '<span><b>'+missing+'</b><small>Daten unvollständig</small></span>'+
    '<span><b>'+adverse+'</b><small>zusätzlich negative Signale</small></span></div>'+
    '<p class="tiny muted">Datenmangel ist keine negative Aktienbewertung. Kategorien können sich überschneiden. Hinterlegte Prüffelder und Quellenvermerke sind noch keine unabhängige Verifizierung und keine Kauf-Freigabe.</p>'+
    '';
  const priorities=unityPrioritySourceGaps(records,3);
  h+='<div class="unity-readiness-priority"><h4>Wichtigste Datenlücken · automatisch priorisiert</h4>'+
    '<p class="tiny muted">Nur technisch auswertbare Aktien ohne dokumentiertes Negativsignal. Reihenfolge nach möglichem Nutzen für die Entscheidungsprüfung, keine Kaufempfehlung.</p>';
  if(priorities.length){
    h+='<ol>'+priorities.map(g=>'<li><b>'+esc(g.label)+'</b> · '+g.count+
      ' Aktien · zum Beispiel '+esc(g.names.join(', '))+'</li>').join('')+'</ol>';
  }else h+='<p class="tiny muted">Derzeit keine qualifizierten Datenlücken zur Priorisierung.</p>';
  h+='</div>';
  h+='<details class="unity-readiness-pilots"><summary>Datenprüfung der vier Pilotaktien ansehen</summary><div class="unity-readiness-pilot-list">';
  for(const p of pilots){
    const r=p.found;
    const note=!r?'Nicht in aktiver Masterliste':r.missing.length?
      r.missing.slice(0,3).map(x=>x.label).join(' · ')+(r.missing.length>3?' · weitere offen':''):
      r.adverse.length?r.adverse[0]:'Quellenlage vorhanden · Entscheidung gesondert prüfen';
    h+='<div class="unity-readiness-pilot"><b>'+esc(p.name)+'</b><span>'+
      (!r?'Nicht geprüft':r.missing.length?'Daten fehlen':r.adverse.length?'Negatives Signal':'Quellen belegt')+
      '</span><small>'+esc(note)+'</small></div>';
  }
  h+='</div></details><details class="unity-readiness-pilots"><summary>Datenstatus aller '+records.length+' Aktien der Masterliste</summary><div class="unity-readiness-pilot-list">';
  for(const r of records){
    const entry=unityStandardizeReadiness(r);
    const labels={ready:'Daten belegt',incomplete:'Daten fehlen',stale:'Daten veraltet',
      conflict:'Datenkonflikt','source-failed':'Quellenfehler'};
    const gaps=entry.missingKeys.slice(0,2).map(k=>UNITY_READINESS_LABELS[k]||k);
    const note=(gaps.join(' · ')||'Alle Pflichtfelder belegt')+
      (entry.missingKeys.length>2?' · weitere offen':'')+
      (entry.adverseSignals.length?' · zusätzlich Risikosignal':'');
    h+='<div class="unity-readiness-pilot"><b>'+esc(entry.instrument.name||entry.instrument.ticker||entry.instrument.isin)+'</b>'+
      '<span>'+esc(labels[entry.dataStatus]||entry.dataStatus)+'</span><small>'+esc(note)+'</small></div>';
  }
  return h+'</div></details></section>';
}
function unityReadinessDetail(s){
  const r=unityReadinessEvidence(s);
  let h='<section class="panel unity-readiness-detail" aria-label="Datenfreigabe je Aktie">'+
    '<h3>Warum ist die UNITY-Freigabe offen?</h3><p class="tiny muted">'+
    (r.missing.length?r.missing.length+' offene Datenfelder · ':'Keine offene Pflichtquelle · ')+
    r.adverse.length+' belegte Risiko- oder Negativsignale. Fehlende Daten bedeuten weder Kaufen noch Verkaufen.</p>'+
    '<details><summary>Quellen, Lücken und Prüfergebnis ansehen</summary><div class="unity-readiness-rows">';
  for(const f of Object.values(r.fields)){
    const symbol=f.status==='ready'?'✓':f.status==='stale'?'◷':'○';
    h+='<div class="unity-readiness-field"><b>'+esc(symbol+' '+f.label)+'</b>'+
      '<small>'+esc(f.detail)+'</small>'+
      (f.source?'<small>Quelle: '+esc(f.source)+'</small>':'')+
      (f.stamp?'<small>Stand: '+esc(f.stamp)+'</small>':'')+'</div>';
  }
  h+='</div></details>';
  if(r.adverse.length)h+='<p class="unity-readiness-negative"><b>Unabhängig von Datenlücken kritisch:</b> '+
    esc(r.adverse.join(' · '))+'</p>';
  return h+'<p class="tiny muted">Diagnose allein schaltet keine automatische Order frei. Maßgeblich bleibt die gesonderte UNITY-Entscheidungsregel.</p></section>';
}
