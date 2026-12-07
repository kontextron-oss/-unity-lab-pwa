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
 const v=unityAutomaticValuation(stock),a=unityAutomaticFundamentals(stock);
 const labels={eps:'Gewinn je Aktie',bookValue:'Buchwert je Aktie',roe:'Eigenkapitalrendite (%)',epsGrowth:'EPS-Wachstum (%)',fcfYield:'FCF-Rendite (%)'};
 return '<details class="unity-secondary-check"><summary>Automatische Fundamentalanalyse · '+(v.available?'Modellwert verfügbar':Object.keys(a.fields).length+' Kennzahlen')+'</summary>'+
 (a.source?'<p class="tiny muted">Jahresabschluss '+unityProText(a.source.period)+' · Kurs '+unityProText(a.source.quoteDate)+'</p>':'')+
 Object.entries(a.fields).map(([k,x])=>'<p class="tiny"><b>'+labels[k]+':</b> '+unityProFmt(x)+(k==='eps'||k==='bookValue'?' '+unityProText(stock.currency):'')+'</p>').join('')+
 (v.available?'<p><b>Vorsichtig / Basis / optimistisch:</b> '+[v.values.bear,v.values.base,v.values.bull].map(x=>unityProFmt(x)).join(' / ')+' '+unityProText(v.currency)+'</p><p class="tiny">Referenzkurs '+unityProFmt(v.price)+' · Abstand zum Basismodell '+unityProFmt(v.margin,1)+' % · zum vorsichtigen Modell '+unityProFmt(v.conservativeMargin,1)+' %.</p><p class="tiny muted">'+unityProText(v.assumptions)+'. Historischer Cashflow als Näherung, vor Schuldentilgung; keine vollständige Schuldenerfassung oder bestätigte Guidance.</p>':'<p class="tiny muted">'+unityProText(v.reason)+'</p>')+
 '<p class="tiny muted">Nur Bewertungsorientierung. Keine automatische Kauffreigabe; fehlende Bilanz-, Ergebnis- oder Risikobelege bleiben offen. Bestehende eigene Eingaben werden nicht überschrieben.</p></details>';
}
function unityAutomaticValuationOverview(stocks){
 const rows=[];
 for(const s of stocks||[]){
  if(!s?.isin||(typeof unityIsCryptoAsset==='function'&&unityIsCryptoAsset(s)))continue;
  const v=unityAutomaticValuation(s);
  if(v.available)rows.push({s,v});
 }
 rows.sort((a,b)=>b.v.conservativeMargin-a.v.conservativeMargin||b.v.margin-a.v.margin);
 return '<details class="home-status-fold"><summary>Bewertungsradar · '+rows.length+' berechenbare Modellwerte</summary><p class="tiny muted">Bis zu vier Werte nach Abstand zum vorsichtigen FCF-Modell. Keine Kaufliste, keine ungeprüften Finanzprognosen.</p>'+
 (rows.length?rows.slice(0,4).map(({s,v})=>'<div class="home-data-line"><b>'+unityProText(s.name)+'</b><span>'+unityProFmt(v.conservativeMargin,1)+' % vorsichtig · '+unityProFmt(v.margin,1)+' % Basis</span></div>').join(''):'<p class="tiny muted">Noch keine ausreichenden Cashflow-/Aktienzahl-/Kursdaten.</p>')+'</details>';
}
