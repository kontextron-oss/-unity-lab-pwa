'use strict';
/* UNITY 0.24. Source-bound financial facts and conservative scenario screen.
 * Calculated observations may fill missing numerical fields only. An
 * illustrative FCF proxy never certifies a fair value, debt, guidance, or BUY.
 */
const UNITY_PRO_DAY=86400000;
function unityProNumber(v){return typeof v==='number'&&Number.isFinite(v)?v:null;}
function unityProReport(stock,now=Date.now()){
 const report=typeof unityFundPilotItem==='function'?unityFundPilotItem(stock):null;
 if(!report||!stock?.isin||report.isin!==stock.isin||typeof unityFinancialSourceKind!=='function'||unityFinancialSourceKind(report)==='unverified')return null;
 const period=Date.parse(report.latestFiling?.periodEnd||''),checked=Date.parse(report.checkedAt||'');
 if(!Number.isFinite(period)||period>now||now-period>550*UNITY_PRO_DAY||!Number.isFinite(checked)||checked>now+60000||now-checked>35*UNITY_PRO_DAY)return null;
 return report;
}
function unityAutomaticFundamentals(stock,report=unityProReport(stock),financial=null){
 if(!report||typeof unityFinancialStockSnapshot!=='function'||typeof unityFinancialFact!=='function')return {fields:{},source:null};
 const f=financial||unityFinancialStockSnapshot(stock,{report});
 if(!f?.coreComplete||!f.priceRef||!(f.fx?.value>0))return {fields:{},source:null};
 const fact=(k,prior=false)=>unityFinancialFact(report,k,prior),fields={};
 const currentEps=fact('epsDiluted'),previousEps=fact('epsDiluted',true);
 const shares=f.valuation?.sharesOutstanding,eq=f.core?.equity,priorEq=fact('equity',true),income=f.core?.netIncome;
 const fx=f.fx.value;
 if(currentEps!==null&&currentEps>0&&report.metrics?.epsDiluted?.unit===f.reportCurrency+'/shares')fields.eps=currentEps/fx;
 if(shares>0&&eq>0)fields.bookValue=eq/shares/fx;
 if(priorEq>0&&eq>0&&typeof income==='number'&&f.priorComparable)fields.roe=200*income/(priorEq+eq);
 if(currentEps>0&&previousEps>0&&f.priorComparable&&report.priorMetrics?.epsDiluted?.unit===f.reportCurrency+'/shares')fields.epsGrowth=(currentEps/previousEps-1)*100;
 if(unityProNumber(f.valuation?.freeCashFlowYield)!==null)fields.fcfYield=f.valuation.freeCashFlowYield;
 // No estimate of complete gross debt, unreviewed fair value or manual review
 // status. These derived fields have individual provenance and are not saved.
 return {fields,source:{url:f.sourceUrl,period:f.period,quoteDate:f.priceRef.date,method:'Geprüfte Jahresabschlussdaten und abgeleitete Kennzahlen'}};
}
function unityProCashflowProxy(perShare,growth,discount,terminal){
 if(!(perShare>0)||!(discount>terminal+.04))return null;
 let cf=perShare,value=0;
 for(let n=1;n<=5;n++){cf*=1+growth;value+=cf/(1+discount)**n;}
 value+=cf*(1+terminal)/(discount-terminal)/(1+discount)**5;
 return Number.isFinite(value)&&value>0?value:null;
}
function unityAutomaticValuation(stock,report=unityProReport(stock),financial=null){
 const result={available:false,kind:'research-only',tradeApproved:false,reason:'Keine aktuelle vollständige Bilanz-/Kursbasis',values:null,margin:null};
 if(!report||typeof unityFinancialStockSnapshot!=='function'||typeof unityFinancialFact!=='function')return result;
 const f=financial||unityFinancialStockSnapshot(stock,{report});
 if(!f?.coreComplete||!f.priceRef||!(f.fx?.value>0))return result;
 result.period=f.period;result.source=f.sourceUrl;result.price=f.priceRef.price;result.currency=stock.currency;result.date=f.priceRef.date;
 result.ratios=f.ratios;result.metrics=f.valuation;
 // OCF-minus-capex equity proxy after operating cash flow; compare at least
 // two annual periods. No extrapolation from a single good year.
 const cur=f.valuation.freeCashFlow,shares=f.valuation.sharesOutstanding;
 const ocf=unityFinancialFact(report,'operatingCashFlow',true),capex=unityFinancialFact(report,'capitalExpenditure',true);
 if(f.sourceKind!=='sec'||!f.priorComparable||!(cur>0)||!(shares>0)||!(ocf>0)||capex===null||capex<0||!(ocf-capex>0)){
  result.reason='Bewertungsmodell benötigt vergleichbare positive SEC-Cashflows nach Capex und Stichtagsaktienzahl';return result;
 }
 if(!(f.ratios.equityRatio>=20)){result.reason='Eigenkapitalquote unter 20 % oder nicht belegbar';return result;}
 const normalized=Math.min(cur,(cur+ocf-capex)/2)/shares;
 const cases=[[-.05,.14,0],[.02,.11,.01],[.05,.09,.02]];
 const values=cases.map(x=>unityProCashflowProxy(normalized,...x)/f.fx.value);
 if(!values.every(x=>Number.isFinite(x)&&x>0)||values[0]>values[1]||values[1]>values[2])return result;
 const margin=(values[1]-result.price)/values[1]*100;
 return {...result,available:true,reason:'Modellband, keine bestätigte Unternehmensprognose / Nettoverschuldungsprüfung',values:{bear:values[0],base:values[1],bull:values[2]},margin,
  conservativeMargin:(values[0]-result.price)/values[0]*100,assumptions:'5 Jahre · Wachstum -5/2/5 %, Diskontierung 14/11/9 %, Terminalwachstum 0/1/2 %',normalizedCashflowPerShare:normalized/f.fx.value};
}
function unityProText(x){return typeof esc==='function'?esc(x):String(x??'').replace(/[<>&"]/g,'');}
function unityProFmt(v,n=2){return Number.isFinite(v)?v.toLocaleString('de-DE',{minimumFractionDigits:n,maximumFractionDigits:n}):'–';}
function unityAutomaticValuationPanel(stock){
 if(typeof unityIsCryptoAsset==='function'&&unityIsCryptoAsset(stock))return '';
 if(typeof unityEvidenceValuationPanel==='function')return unityEvidenceValuationPanel(stock);
 const v=unityAutomaticValuation(stock),a=unityAutomaticFundamentals(stock);
 const labels={eps:'Gewinn je Aktie',bookValue:'Buchwert je Aktie',roe:'Eigenkapitalrendite (%)',epsGrowth:'EPS-Wachstum (%)',fcfYield:'FCF-Rendite (%)'};
 return '<details class="unity-secondary-check"><summary>Automatische Fundamentalanalyse · '+(v.available?'Modellwert verfügbar':Object.keys(a.fields).length+' Kennzahlen')+'</summary>'+
 (a.source?'<p class="tiny muted">Jahresabschluss '+unityProText(a.source.period)+' · Kurs '+unityProText(a.source.quoteDate)+'</p>':'')+
 Object.entries(a.fields).map(([k,x])=>'<p class="tiny"><b>'+labels[k]+':</b> '+unityProFmt(x)+(k==='eps'||k==='bookValue'?' '+unityProText(stock.currency):'')+'</p>').join('')+
 (v.available?'<p><b>Vorsichtig / Basis / optimistisch:</b> '+[v.values.bear,v.values.base,v.values.bull].map(x=>unityProFmt(x)).join(' / ')+' '+unityProText(v.currency)+'</p><p class="tiny">Referenzkurs '+unityProFmt(v.price)+' · Abstand zum Basismodell '+unityProFmt(v.margin,1)+' % · zum vorsichtigen Modell '+unityProFmt(v.conservativeMargin,1)+' %.</p><p class="tiny muted">'+unityProText(v.assumptions)+'. Historischer Cashflow als Näherung, vor Schuldentilgung; keine vollständige Schuldenerfassung oder bestätigte Guidance.</p>':'<p class="tiny muted">'+unityProText(v.reason)+'</p>')+
 '<p class="tiny muted">Nur Bewertungsorientierung. Keine automatische Kauffreigabe; fehlende Bilanz-, Ergebnis- oder Risikobelege bleiben offen. Bestehende eigene Eingaben werden nicht überschrieben.</p></details>';
}
function unityAutomaticValuationOverview(stocks){
 const rows=[];let rolling=0,modeled=0;
 for(const s of stocks||[]){
  if(!s?.isin||(typeof unityIsCryptoAsset==='function'&&unityIsCryptoAsset(s)))continue;
  const v=unityEvidenceValuation(s);
  if(v.rolling)rolling++;
  if(v.status==='research-only')modeled++;
  if(v.status==='research-only'&&v.modelCeiling>0)rows.push({s,v});
 }
 rows.sort((a,b)=>b.v.modelGap-a.v.modelGap);
 return '<details class="home-status-fold"><summary>Bewertungsradar · '+rows.length+' Modell-Preisgrenzen</summary><p class="tiny muted">'+modeled+' bewertbare Cashflow-Modelle · '+rolling+' aktuelle TTM-Brücken. Vier höchste Modellabstände, keine Kaufliste. Daten- und Risikofreigaben bleiben getrennt.</p>'+
 (rows.length?rows.slice(0,4).map(({s,v})=>'<div class="home-data-line"><b>'+unityProText(s.name)+'</b><span>'+unityProFmt(v.modelGap,1)+' % zur Modellgrenze · '+unityProFmt(v.modelCeiling)+' '+unityProText(v.currency)+'</span></div>').join(''):'<p class="tiny muted">Noch keine vollständige zweifache Bewertungsbasis.</p>')+'</details>';
}

/* UNITY 0.26: evidence-linked, deliberately uncalibrated valuation research.
 * Keep models, source facts and the canonical trading decision separate.
 * No assumed debt totals, no inference of sustainable growth from TTM alone. */
const UNITY_EVIDENCE_MODEL_VERSION='unity-value-evidence-026-v1';
function unityEvidenceRolling(stock,report,financial,now=Date.now()){
 const r=report?.rollingCashFlow;
 const n=v=>typeof v==='number'&&Number.isFinite(v);
 const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));
 if(!r||r.status!=='reported-ttm'||r.isin!==stock?.isin||r.currency!=='USD'||r.annualEnd!==financial?.period||
    financial.sourceKind!=='sec'||financial.reportCurrency!=='USD'||r.sourceUrl!==financial.sourceUrl||
    !/^https:\/\/data\.sec\.gov\/api\/xbrl\/companyfacts\/CIK\d{10}\.json$/.test(String(r.sourceUrl||''))||
    !day(r.periodEnd)||!day(r.filedAt)||Date.parse(r.filedAt)>now||r.filedAt<r.periodEnd||
    r.periodEnd<=r.annualEnd||now-Date.parse(r.periodEnd)>160*UNITY_PRO_DAY||
    r.audited!==false||r.normalized!==false||r.tradeApproved!==false||r.debtCoverage!=='components-only'||
    !/^\d{10}-\d{2}-\d{6}$/.test(String(r.accession||'')))return null;
 const fields=[r.currentYTD?.operatingCashFlow,r.currentYTD?.capitalExpenditure,r.priorYTD?.operatingCashFlow,r.priorYTD?.capitalExpenditure];
 if(fields.some(x=>!x||x.unit!=='USD'||!n(x.value)||!day(x.start)||!day(x.end)||x.start>=x.end||
  x.accession!==r.accession||x.filed!==r.filedAt))return null;
 const [co,cc,po,pc]=fields;
 const ocfConcept='us-gaap:NetCashProvidedByUsedInOperatingActivities',capConcept='us-gaap:PaymentsToAcquirePropertyPlantAndEquipment';
 if(co.concept!==ocfConcept||po.concept!==ocfConcept||cc.concept!==capConcept||pc.concept!==capConcept||
    co.end!==r.periodEnd||co.start!==cc.start||co.end!==cc.end||po.start!==pc.start||po.end!==pc.end||
    cc.value<0||pc.value<0)return null;
 const span=(a,b)=>(Date.parse(a)-Date.parse(b))/UNITY_PRO_DAY;
 if(Math.abs(span(co.start,r.annualEnd)-1)>7||span(co.end,co.start)<65||span(co.end,co.start)>295||
    span(co.start,po.start)<358||span(co.start,po.start)>372||span(co.end,po.end)<358||span(co.end,po.end)>372||
    Math.abs(span(co.start,po.start)-span(co.end,po.end))>7)return null;
 const annualOcf=financial.core?.operatingCashFlow,annualCap=financial.valuation?.capitalExpenditure;
 if(!n(annualOcf)||!n(annualCap)||annualCap<0||r.annualBase?.operatingCashFlow!==annualOcf||r.annualBase?.capitalExpenditure!==annualCap)return null;
 const ocf=annualOcf-po.value+co.value,capex=annualCap-pc.value+cc.value,fcf=ocf-capex;
 if(!n(r.operatingCashFlow)||!n(r.capitalExpenditure)||!n(r.freeCashFlow)||capex<0||
    Math.abs(ocf-r.operatingCashFlow)>.01||Math.abs(capex-r.capitalExpenditure)>.01||Math.abs(fcf-r.freeCashFlow)>.01)return null;
 const balance={};
 const expected={sharesOutstanding:['shares','CommonStockSharesOutstanding'],cash:['USD','CashAndCashEquivalentsAtCarryingValue'],
  equity:['USD','StockholdersEquity'],assets:['USD','Assets'],longDebtIncludingCurrent:['USD','LongTermDebtAndFinanceLeaseObligationsIncludingCurrentMaturities'],
  longDebtNoncurrent:['USD','LongTermDebtNoncurrent'],shortTermBorrowings:['USD','ShortTermBorrowings']};
 for(const [k,[unit,concept]] of Object.entries(expected)){
  const x=r.balanceSheet?.[k];
  if(x&&x.unit===unit&&x.concept==='us-gaap:'+concept&&x.start===null&&x.end===r.periodEnd&&
     x.filed===r.filedAt&&x.accession===r.accession&&n(x.value)&&x.value>=0)balance[k]=x.value;
 }
 return {period:r.periodEnd,filed:r.filedAt,source:r.sourceUrl,accession:r.accession,ocf,capex,fcf,balance};
}
function unityEvidenceValuation(stock,options={}){
 const now=options.now??Date.now(),report=options.report===undefined?unityProReport(stock,now):options.report;
 const security=options.security??(typeof unityEntrySecurity==='function'?unityEntrySecurity():80);
 const base={version:UNITY_EVIDENCE_MODEL_VERSION,isin:stock?.isin||'',status:'unavailable',tradeApproved:false,
  security:[70,75,80,85,90,95,100].includes(security)?security:80,missing:[],warnings:[]};
 const missing=base.missing,warnings=base.warnings;
 if(!report||report.isin!==stock?.isin){missing.push('Aktueller identischer Jahresabschluss');return base;}
 const f=options.financial||unityFinancialStockSnapshot(stock,{report});
 if(!f?.coreComplete||!f.priceRef||!(f.fx?.value>0)||!(f.priceRef.price>0)||!Number.isFinite(Date.parse(f.priceRef.date))){
  missing.push('Geprüfte Bilanz-, Kurs- und Währungsbasis');return base;
 }
 const age=now-Date.parse(f.period),quoteAge=now-Date.parse(f.priceRef.date);
 if(!Number.isFinite(age)||age<0||age>550*UNITY_PRO_DAY||quoteAge<0||quoteAge>5.5*UNITY_PRO_DAY){
  missing.push('Aktualität von Bilanz und Kurs');return base;
 }
 const annual=f.valuation?.freeCashFlow,sharesAnnual=f.valuation?.sharesOutstanding;
 const fact=(k,prior=false)=>unityFinancialFact(report,k,prior);
 const prevOCF=fact('operatingCashFlow',true),prevCap=fact('capitalExpenditure',true);
 const prior=Number.isFinite(prevOCF)&&Number.isFinite(prevCap)&&prevCap>=0?prevOCF-prevCap:null;
 const r=unityEvidenceRolling(stock,report,f,now);
 const result={...base,period:f.period,price:f.priceRef.price,priceDate:f.priceRef.date,currency:stock.currency,
  reportCurrency:f.reportCurrency,source:f.sourceUrl,fx:f.fx.value,fxDate:f.fx.date||'',annualFCF:annual,priorFCF:prior,
  rolling:r?{period:r.period,filed:r.filed,accession:r.accession,fcf:r.fcf,source:r.source}:null,
  assumptions:{growth:[-5,2,5],discount:[14,11,9],terminal:[0,1,2],earningsYield:[10,8,6],years:5,kind:'provisional-policy-not-forecast'}};
 if(!r)warnings.push('Kein vollständig abgeglichener aktueller 12-Monats-Cashflow; nur Jahresbasis.');
 if(r&&!(r.balance.sharesOutstanding>0))warnings.push('Quartals-Aktienzahl fehlt; ältere Stichtagsaktienzahl, Verwässerung nicht geklärt.');
 // Negative recent cash flow is evidence, not something to average away.
 if(r&&r.fcf<=0){missing.push('Positiver aktueller TTM-Cashflow nicht gegeben');return result;}
 if(f.sourceKind!=='sec'||!f.priorComparable||!(annual>0)||!(prior>0)||!(sharesAnnual>0)){
  missing.push('Zwei positive vergleichbare US-GAAP-Jahrescashflows und Stichtagsaktienzahl');return result;
 }
 const shares=r?.balance.sharesOutstanding>0?Math.max(sharesAnnual,r.balance.sharesOutstanding):sharesAnnual;
 const observed=[annual,(annual+prior)/2];
 if(r)observed.push(r.fcf);
 // Use a conservative observed floor; it is not a normalized forward FCF.
 const cashflow=Math.min(...observed);
 const eq=r?.balance.equity,assets=r?.balance.assets;
 const ratio=eq>0&&assets>=eq?eq/assets*100:f.ratios?.equityRatio;
 if(!(ratio>=20)){missing.push('Eigenkapitalquote mindestens 20 % im Modell oder belastbare Quote fehlt');return result;}
 const rate=f.fx.value,perShare=cashflow/shares;
 const dcf=[[-.05,.14,0],[.02,.11,.01],[.05,.09,.02]].map(x=>unityProCashflowProxy(perShare,...x)/rate);
 if(!dcf.every(x=>Number.isFinite(x)&&x>0))return result;
 // Earnings cross-check is a second method on shared source data, NOT
 // statistically independent evidence. Do not mix adjusted with GAAP EPS.
 const eps=fact('epsDiluted'),prevEps=fact('epsDiluted',true);
 const epsOk=eps>0&&prevEps>0&&report.metrics?.epsDiluted?.unit==='USD/shares'&&report.priorMetrics?.epsDiluted?.unit==='USD/shares';
 const epsBasis=epsOk?Math.min(eps,(eps+prevEps)/2)/rate:null;
 const earnings=epsOk?[.10,.08,.06].map(y=>epsBasis/y):null;
 if(!earnings)missing.push('Zweite Bewertungsmethode: zwei vergleichbare GAAP-EPS');
 const band=(values)=>({bear:values[0],base:values[1],bull:values[2]});
 const conservative=earnings?dcf.map((v,i)=>Math.min(v,earnings[i])):null;
 // Debt components are neither complete debt nor a risk clearance.
 let q=null;
 try{q=options.debt===undefined?(typeof unityQuarterDebtEvidence==='function'?unityQuarterDebtEvidence(stock):null):options.debt;}catch(_){}
 const matching=q?.isin===stock.isin&&r&&q.periodEnd===r.period&&q.currency==='USD'&&q.audited===false&&
    q.kind==='unity-unaudited-10q-debt-evidence-v1'&&Number.isFinite(q.grossFinancialDebt)&&q.grossFinancialDebt>=0&&Number.isFinite(q.cashAndEquivalents);
 const debt=matching?q.grossFinancialDebt*1e6:null,cash=matching?q.cashAndEquivalents*1e6:null;
 const stress=debt===null?null:debt*.02;
 const stressRatio=stress===null?null:stress/cashflow*100;
 warnings.push('Vollständige Nettoverschuldung, Leasing, Fälligkeiten und nachhaltiger Cashflow nicht verifiziert.');
 if(debt!==null&&debt-cash>3*cashflow)warnings.push('Ausgewiesene Finanzschulden abzüglich Cash übersteigen das Dreifache der Modell-Cashflow-Basis.');
 if(stressRatio!==null&&stressRatio>=10)warnings.push('Hypothetischer +200-Basispunkte-Stress über 10 % der Modell-Cashflow-Basis.');
 const margin=typeof unityEntryMinDiscount==='function'?unityEntryMinDiscount(base.security):
   base.security>=100?30:base.security>=95?25:base.security>=90?20:10+(base.security-70)*.5;
 const anchor=conservative?conservative[1]+(conservative[0]-conservative[1])*(base.security-70)/30:null;
 const limit=anchor===null?null:Math.floor(anchor*(1-margin/100)*100)/100;
 const guidance=options.guidance===undefined?(typeof unityGuidanceEvidence==='function'?unityGuidanceEvidence(stock):null):options.guidance;
 if(!guidance)missing.push('Aktuelle offizielle Unternehmensprognose');
 const implied=typeof unityReverseImpliedGrowth==='function'?unityReverseImpliedGrowth(perShare,result.price*rate,11,1,5):null;
 return {...result,status:'research-only',cashflowBasis:cashflow,sharesBasis:shares,equityRatio:ratio,dcf:band(dcf),
  earnings:earnings?band(earnings):null,combined:conservative?band(conservative):null,
  modelCeiling:limit,modelDiscount:margin,modelGap:limit>0?(limit-result.price)/limit*100:null,
  impliedGrowthPct:implied,debt:debt===null?null:{period:q.periodEnd,source:q.sourceUrl,reportedFinancialDebt:debt,
   cash,netComponent:debt-cash,stress200bps:stress,stressVsCashflowPct:stressRatio,complete:false},
  guidanceSource:guidance?.sourceUrl||null,
  researchPriority:limit===null?'more-evidence':result.price<=limit?'verify-opportunity':'price-above-model',
  warnings,missing,tradeApproved:false};
}
function unityEvidenceValuationPanel(stock,v=unityEvidenceValuation(stock)){
 if(v.status!=='research-only')return '<details class="unity-secondary-check"><summary>Unternehmenswert · Datenbasis offen</summary><p class="tiny muted">'+unityProText(v.missing.join(' · ')||'Bewertungsbasis nicht verfügbar')+'</p></details>';
 const fmt=x=>unityProFmt(x),cur=unityProText(v.currency),band=x=>x?[x.bear,x.base,x.bull].map(fmt).join(' / ')+' '+cur:'nicht belegbar';
 const money=x=>fmt(x/1e9)+' Mrd. '+unityProText(v.reportCurrency);
 return '<details class="unity-secondary-check"><summary>Unternehmenswert · '+(v.modelCeiling===null?'Modellprüfung':v.price<=v.modelCeiling?'Bewertungschance prüfen':'Kurs über Modellgrenze')+'</summary>'+
 '<p class="tiny muted">Jahresabschluss '+unityProText(v.period)+' · Kurs '+unityProText(v.priceDate)+' · '+fmt(v.price)+' '+cur+'</p>'+
 '<p class="tiny"><b>Cashflow-Basis:</b> '+money(v.cashflowBasis)+(v.rolling?' · Berichteter TTM '+money(v.rolling.fcf)+' zum '+unityProText(v.rolling.period):' · Jahresbasis')+'</p>'+
 '<p class="tiny"><b>DCF-Band:</b> '+band(v.dcf)+'<br><b>Ertragswert-Gegenprobe:</b> '+band(v.earnings)+'<br><b>Konservative Modellkombination:</b> '+band(v.combined)+'</p>'+
 (v.modelCeiling!==null?'<p><b>Modell-Preisobergrenze bei '+v.security+' %:</b> '+fmt(v.modelCeiling)+' '+cur+'</p><p class="tiny">Modellabstand '+fmt(v.modelGap)+' % · Sicherheitsabschlag '+v.modelDiscount+' % · kein Kauftrigger.</p>':'')+
 (v.debt?'<p class="tiny">Ausgewiesene Finanzschulden '+money(v.debt.reportedFinancialDebt)+' · Cash '+money(v.debt.cash)+' · hypothetischer +200-bp-Ganzschuld-Stress '+money(v.debt.stress200bps)+' pro Jahr vor Steuern ('+fmt(v.debt.stressVsCashflowPct)+' % der Cashflow-Basis).</p>':'')+
 (v.impliedGrowthPct!==null?'<p class="tiny">Im Kurs unterstelltes Cashflow-Wachstum (11 % Diskont, 1 % Endwert): '+fmt(v.impliedGrowthPct)+' % p. a.</p>':'')+
 '<p class="tiny muted">5 Jahre, Wachstum −5/2/5 %, Eigenkapitalkosten 14/11/9 %, Endwachstum 0/1/2 %; Ertragswert-Gegenprobe mit 10/8/6 % Gewinnrendite. Konservative Untergrenze der beiden Methoden je Szenario. Vorläufige Modellannahmen, keine kalibrierte Prognose. Kein doppelter Schuldenabzug, kein normalisierter FCFE. '+unityProText([...v.warnings,...v.missing].join(' · '))+'</p>'+
 '<p class="tiny muted">Keine eigenständige Kauffreigabe. Die verbindliche Entscheidung benötigt weiterhin die vollständigen UNITY-Belege.</p></details>';
}
function unityEvidenceValuationLedger(stock,security){
 const v=unityEvidenceValuation(stock,{security});
 if(v.status!=='research-only')return null;
 return {version:v.version,source:v.source,period:v.period,rolling:v.rolling,price:v.price,priceDate:v.priceDate,currency:v.currency,
  fx:v.fx,fxDate:v.fxDate,security:v.security,modelCeiling:v.modelCeiling,combined:v.combined,dcf:v.dcf,earnings:v.earnings,
  cashflowBasis:v.cashflowBasis,sharesBasis:v.sharesBasis,assumptions:v.assumptions,debt:v.debt,guidanceSource:v.guidanceSource,
  researchPriority:v.researchPriority,tradeApproved:false};
}
