'use strict';
/* UNITY 0.28: three separate channels, not a synthetic capital-flow score.
 * Issuer orders, independent capacity evidence, reported quarterly shares.
 * Research priorities only; no changes to risk preference or trade permissions. */
let unityStructuralData=null,unityInstitutionalData=null,unityStructuralBusy=false,unityStructuralLast=0,unityStructuralErrors=[];
const UNITY_STRUCTURE_DAY=86400000;
function unityStructureNum(x){return typeof x==='number'&&Number.isFinite(x);}
function unityStructureDate(x){const t=Date.parse(x||'');return Number.isFinite(t)?t:NaN;}
function unityStructureFresh(x,days,now){const t=unityStructureDate(x);return Number.isFinite(t)&&t<=now&&now-t<=days*UNITY_STRUCTURE_DAY;}
function unityStructureSource(x,hosts){try{let u=new URL(x);return u.protocol==='https:'&&hosts.includes(u.hostname);}catch(_){return false;}}
function unityStructureEsc(x){return typeof esc==='function'?esc(x):String(x??'').replace(/[<>&"]/g,'');}
function unityStructureFmt(x,n=1){return unityStructureNum(x)?x.toLocaleString('de-DE',{maximumFractionDigits:n}):'–';}
function unityStructuralEvidence(stock,now=Date.now(),d=unityStructuralData,h=unityInstitutionalData){
 const isin=stock?.isin||'',item=d?.items?.[isin],theme=d?.themes?.[item?.theme];
 const fields=['orders','revenue','backlog'];
 const valid=item?.isin===isin&&['EUR','USD','CHF'].includes(item.currency)&&
  unityStructureSource(item.source,['www.siemens-energy.com','www.gevernova.com','www.abb.com','global.abb','library.e.abb.com'])&&
  unityStructureFresh(item.reviewedAt,150,now)&&unityStructureFresh(item.periodEnd,200,now)&&
  unityStructureDate(item.periodEnd)<=unityStructureDate(item.publishedAt)&&unityStructureDate(item.publishedAt)<=unityStructureDate(item.reviewedAt)&&
  fields.every(k=>unityStructureNum(item[k])&&item[k]>0)&&typeof item.backlogDefinition==='string'&&typeof item.risk==='string';
 const demand=valid?{...item,bookToBill:item.orders/item.revenue}:null;
 const sector=theme?.isin?.includes(isin)&&unityStructureFresh(theme.reviewedAt,365,now)&&unityStructureSource(theme.source,['www.iea.org'])?theme:null;
 const managers=[];
 if(unityStructureFresh(h?.generatedAt,14,now)&&Array.isArray(h.periods)&&h.periods.length===2){
  for(const [id,m] of Object.entries(h.items||{})){
   const r=m.changes?.[isin],a=m.reports?.[0],b=m.reports?.[1];
   if(m.cik!==id||m.status!=='comparable-reported-shares'||!r||!a||!b||a.period!==h.periods[0]||b.period!==h.periods[1]||
     a.period>=b.period||!unityStructureFresh(b.period,160,now)||!unityStructureFresh(m.checkedAt,14,now)||
     !unityStructureSource(a.source,['www.sec.gov'])||!unityStructureSource(b.source,['www.sec.gov'])||
     unityStructureDate(a.filed)<unityStructureDate(a.period)||unityStructureDate(b.filed)<unityStructureDate(b.period)||
     unityStructureDate(a.filed)>now||unityStructureDate(b.filed)>now||
     !isin.startsWith('US')||r.cusip!==isin.slice(2,11)||!Number.isSafeInteger(r.shares)||!Number.isSafeInteger(r.priorShares)||r.shares<=0||r.priorShares<=0)continue;
   managers.push({cik:id,name:m.name,from:a.period,to:b.period,priorShares:r.priorShares,shares:r.shares,
     changePct:(r.shares/r.priorShares-1)*100,sources:[a.source,b.source],filed:b.filed,corporateActionsVerified:false});
  }
 }
 // Transparent conjunction, not a weighted score. Does not equate orders to
 // shortage or shareholder position changes to market-wide flow.
 const priority=demand&&sector?(demand.bookToBill>1.1&&unityStructureNum(demand.orderGrowth)&&demand.orderGrowth>0?'Vertiefen: Auftragsdynamik + unabhängiger Branchenbefund':'Beobachten: Branchenbefund, Auftragslage differenziert'):'Weitere Belege erforderlich';
 return {isin,demand,sector,managers,priority,tradeApproved:false};
}
function unityStructuralLedger(stock){
 const v=unityStructuralEvidence(stock);
 if(!v.demand&&!v.managers.length)return null;
 return {version:'structural-evidence-028-v1',isin:v.isin,priority:v.priority,demand:v.demand?{periodEnd:v.demand.periodEnd,publishedAt:v.demand.publishedAt,orders:v.demand.orders,revenue:v.demand.revenue,backlog:v.demand.backlog,currency:v.demand.currency,bookToBill:v.demand.bookToBill,definition:v.demand.backlogDefinition,source:v.demand.source}:null,sector:v.sector?{source:v.sector.source,reviewedAt:v.sector.reviewedAt}:null,managers:v.managers,tradeApproved:false};
}
async function unityLoadStructural(force=false){
 if(unityStructuralBusy||!force&&Date.now()-unityStructuralLast<15*60000)return;
 unityStructuralBusy=true;unityStructuralLast=Date.now();
 const read=async p=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),12000);try{
 const r=await fetch('./data/'+p+'?t='+Date.now(),{cache:'no-store',credentials:'omit',signal:c.signal});if(!r.ok)throw Error('HTTP '+r.status);const x=await r.json();if(x.schemaVersion!==1||!x.items||Array.isArray(x.items))throw Error('Schema');return x;
 }finally{clearTimeout(t);}};
 let changed=false;
 try{
  const [a,b]=await Promise.allSettled([read('structural-demand.json'),read('institutional-holdings.json')]);unityStructuralErrors=[];
  if(a.status==='fulfilled'&&unityStructureFresh(a.value.reviewedAt,365,Date.now())){
   if(!unityStructuralData||unityStructureDate(a.value.reviewedAt)>=unityStructureDate(unityStructuralData.reviewedAt)){changed=JSON.stringify(unityStructuralData)!==JSON.stringify(a.value);unityStructuralData=a.value;}
  }else unityStructuralErrors.push('Auftragsquellen offen');
  if(b.status==='fulfilled'&&unityStructureFresh(b.value.generatedAt,14,Date.now())){
   if(!unityInstitutionalData||unityStructureDate(b.value.generatedAt)>=unityStructureDate(unityInstitutionalData.generatedAt)){changed=changed||JSON.stringify(unityInstitutionalData.items)!==JSON.stringify(b.value.items);unityInstitutionalData=b.value;}
  }else unityStructuralErrors.push('SEC-Bestände offen');
 }finally{
  unityStructuralBusy=false;if(changed&&typeof unityAutoAnalysisSchedule==='function')unityAutoAnalysisSchedule('structural-evidence');
  if(typeof db!=='undefined'&&db&&typeof render==='function')render();
 }
}
function unityStructuralStockPanel(stock){
 const x=unityStructuralEvidence(stock),e=unityStructureEsc,n=unityStructureFmt;
 if(!x.demand&&!x.managers.length)return '';
 const money=v=>n(v/1e9)+' Mrd. '+e(x.demand.currency);
 let out='<details class="unity-secondary-check"><summary>Strukturelle Nachfrage &amp; institutionelle Bestände</summary>';
 if(x.demand){const d=x.demand;out+='<p><b>'+e(x.priority)+'</b></p><p class="tiny">'+e(d.period)+' · Aufträge '+money(d.orders)+' · Umsatz '+money(d.revenue)+' · Book-to-bill '+n(d.bookToBill,2)+' · Bestand '+money(d.backlog)+' ('+e(d.backlogDefinition)+'). <a href="'+e(d.source)+'" target="_blank" rel="noopener noreferrer">Originalmeldung</a></p><p class="tiny muted">'+e(d.risk)+'</p>';}
 if(x.sector)out+='<p class="tiny">'+e(x.sector.summary)+' '+e(x.sector.counter)+' <a href="'+e(x.sector.source)+'" target="_blank" rel="noopener noreferrer">IEA-Quelle</a></p>';
 for(const m of x.managers)out+='<p class="tiny"><b>'+e(m.name)+'</b> · '+n(m.changePct,2)+' % gemeldete Stückzahl · '+e(m.from)+' bis '+e(m.to)+' · <a href="'+e(m.sources[0])+'" target="_blank" rel="noopener noreferrer">Vorquartal</a> / <a href="'+e(m.sources[1])+'" target="_blank" rel="noopener noreferrer">Bericht</a></p>';
 return out+'<p class="tiny muted">13F-Stückzahlen nicht auf Kapitalmaßnahmen abgeglichen; keine Transaktionszeitpunkte, kein Nettozufluss, keine Aussage über Short-Positionen. Keine Kauffreigabe.</p></details>';
}
function unityStructuralOverview(){
 const list=typeof stocks==='function'?stocks():[],rows=list.map(s=>({s,v:unityStructuralEvidence(s)})).filter(x=>x.v.demand||x.v.managers.length);
 const demand=rows.filter(x=>x.v.demand&&x.v.sector),m=Object.values(unityInstitutionalData?.items||{}),ready=m.filter(x=>x.status==='comparable-reported-shares');
 let h='<details class="home-status-fold"><summary>Kapital &amp; Engpässe · '+demand.length+' belegte Nachfragefälle</summary><p class="tiny muted">Drei getrennte Ebenen: IEA-Branchenbefund, veröffentlichte Auftragskennzahlen, quartalsweise SEC-Bestände. '+ready.length+' von '+m.length+' Meldeeinheiten vergleichbar. '+unityStructureEsc(unityStructuralErrors.join(' · '))+'</p>';
 for(const x of demand.slice(0,4))h+='<p class="tiny"><b>'+unityStructureEsc(x.s.name)+'</b> · '+unityStructureEsc(x.v.priority)+' · Book-to-bill '+unityStructureFmt(x.v.demand.bookToBill,2)+'</p>';
 for(const x of m.filter(x=>x.status!=='comparable-reported-shares'))h+='<p class="tiny muted">'+unityStructureEsc(x.name)+': '+unityStructureEsc(x.error||'Vergleich offen')+'</p>';
 return h+'<p class="tiny muted">EU TED bleibt separater Vergaberadar. Keine Rangfolge nach absolutem Auftragsbestand, da Geschäftsmodelle, Berichtsperioden und Währungen abweichen. Keine automatische Erhöhung des Investment-Scores.</p></details>';
}
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{void unityLoadStructural();});
