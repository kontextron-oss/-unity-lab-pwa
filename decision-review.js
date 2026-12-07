'use strict';
/* UNITY 0.17.1 – outcome checks for immutable paper-decision snapshots.
   This module never writes, re-scores or rewrites a prior decision. */
const UNITY_REVIEW_VERSION='UNITY Review 0.27.1';
const unityReviewNum=v=>v===null||v===undefined||v===''?NaN:Number(v);
function unityReviewPoints(stock){
  let item=null;
  try{item=typeof unityMarketForStock==='function'?unityMarketForStock(stock):null}catch(_){}
  if(!item)try{item=typeof unityMarketItem==='function'?unityMarketItem(stock?.isin):null}catch(_){}
  return (Array.isArray(item?.points)?item.points:[]).map(p=>({date:String(p?.date||''),close:unityReviewNum(p?.close)}))
    .filter(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.date)&&Number.isFinite(Date.parse(p.date+'T00:00:00Z'))&&Number.isFinite(p.close)&&p.close>0).sort((a,b)=>a.date.localeCompare(b.date));
}
function unityDecisionReview(decision,stock){
  const snapshot=decision?.decisionSnapshot||decision||{};
  const reference=unityReviewNum(snapshot?.priceRef?.price),date=String(snapshot?.priceRef?.date||decision?.sourceAt||'');
  const plan=Array.isArray(snapshot.reviewPlan)&&snapshot.reviewPlan.length?snapshot.reviewPlan:
    [5,20,60].map(sessions=>({sessions,label:sessions+' Handelstage'}));
  const day=/^\d{4}-\d{2}-\d{2}/.exec(date)?.[0]||'';
  const observed=String(snapshot?.observedAt||decision?.createdAt||'');
  const observedMs=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(observed)?Date.parse(observed):NaN;
  const observedDay=Number.isFinite(observedMs)?new Date(observedMs).toISOString().slice(0,10):'';
  const valid=Number.isFinite(reference)&&reference>0&&!!day&&
    Number.isFinite(Date.parse(day));
  const points=valid?unityReviewPoints(stock):[];
  const duplicate=points.some((p,i)=>i>0&&p.date===points[i-1].date);
  // An old reference price cannot be treated as an executable price at the later decision.
  // Unknown capture times cannot establish that the subsequent prices were truly future data.
  const basisValid=valid&&!!observedDay&&observedMs<=Date.now()&&day===observedDay&&!duplicate;
  const today=new Date().toISOString().slice(0,10);
  const after=basisValid?points.filter(p=>p.date>observedDay&&p.date<today):[];
  const reason=!valid?'Kursreferenz fehlt':!observedDay?'Zeitpunkt der Entscheidung fehlt':observedMs>Date.now()?'Entscheidungszeitpunkt liegt in der Zukunft':day!==observedDay?'Kursreferenz und Entscheidungsdatum stimmen nicht überein':duplicate?'Doppelte Kurstage in der Kursreihe':'';
  return {reference,date:day,observedDay,available:basisValid,reason,
    checkpoints:plan.map(item=>{
      const sessions=Math.max(1,Math.floor(unityReviewNum(item?.sessions)||0)),point=after[sessions-1]||null;
      const change=point&&Number.isFinite(reference)&&reference>0?(point.close/reference-1)*100:NaN;
      return {sessions,label:String(item?.label||sessions+' Handelstage'),point,change,state:basisValid&&point?'completed':'pending'};
    })};
}
// Descriptive, reproducible learning evidence from frozen paper decisions.
 // Positive price changes alone do not demonstrate a statistically reliable strategy.
function unityReviewOutcomeSummary(stock,records=[]){
  const buys=(Array.isArray(records)?records:[])
    .filter(r=>r?.mode==='strict'&&r?.action==='BUY').slice(0,60);
  const outcomes=buys.map(r=>unityDecisionReview(r,stock).checkpoints
    .find(p=>p.sessions===20)).filter(p=>p?.state==='completed'&&Number.isFinite(p.change));
  const n=outcomes.length,wins=outcomes.filter(p=>p.change>0).length;
  const average=n?outcomes.reduce((sum,p)=>sum+p.change,0)/n:null;
  return {decisions:buys.length,evaluated:n,positive:wins,average};
}
// Distinguish discretionary waiting from actual risk/data blocks and held positions.
function unityWaitingOutcomeSummary(stock,records=[]){
  const seen=new Set(),waits=[];
  for(const r of [...(Array.isArray(records)?records:[])].sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||'')))){
    const d=r?.decisionSnapshot||r;
    if(r?.mode!=='strict'||(r.action||d.action)!=='HOLD'||(r.reasonCode||d.reasonCode)!=='no-entry'||Number(d.positionQty||0)>0)continue;
    const review=unityDecisionReview(r,stock);
    if(!review.available||seen.has(review.date))continue;
    seen.add(review.date);waits.push(review);
  }
  return [5,20,60].map(sessions=>{
    const outcomes=waits.slice(-60).map(r=>r.checkpoints.find(p=>p.sessions===sessions))
      .filter(p=>p?.state==='completed'&&Number.isFinite(p.change));
    return {sessions,evaluated:outcomes.length,higher:outcomes.filter(p=>p.change>0).length,
      lower:outcomes.filter(p=>p.change<0).length,average:outcomes.length?outcomes.reduce((sum,p)=>sum+p.change,0)/outcomes.length:null};
  });
}
function unityDecisionReviewPanel(stock,records=[]){
  const escf=typeof esc==='function'?esc:x=>String(x??'');
  const latest=[...(Array.isArray(records)?records:[])].filter(x=>x?.mode==='strict')
    .sort((a,b)=>String(b.createdAt||b.sourceAt||'').localeCompare(String(a.createdAt||a.sourceAt||'')))[0]||null;
  if(!latest)return '<section class="panel unity-review-panel"><h3>Lernkontrolle · 5 / 20 / 60 Handelstage</h3><p class="tiny muted">Sie beginnt, sobald ein strenger Entscheidungsstand lokal protokolliert ist. Frühere Entscheidungen bleiben unverändert.</p></section>';
  const review=unityDecisionReview(latest,stock);
  const history=unityReviewOutcomeSummary(stock,records);
  const summary=history.evaluated?
    '<p class="tiny muted"><b>Historische Lernkontrolle (max. 60 Testkauf-Entscheidungen):</b> '+
      history.positive+' von '+history.evaluated+' ausgewerteten Testkauf-Signalen lagen nach 20 Handelstagen über dem Referenzkurs; durchschnittlich '+
      (history.average>=0?'+':'')+history.average.toFixed(1)+' %. Keine Kausalitäts- oder Erfolgsgarantie.</p>':
    '<p class="tiny muted">Noch keine auswertbaren 20-Handelstage-Ergebnisse für protokollierte Testkauf-Signale. Die Regeln werden nicht unkontrolliert verändert.</p>';
  const waiting=unityWaitingOutcomeSummary(stock,records);
  const focus=unityFocusReviewForStock(stock,records);
  const focusText=focus.length?'<p class="tiny muted">Adaptiver Lernfilter (Schattenprüfung): '+focus.map(f=>escf(f.rule)+': '+f.independentWindows+' unabhängige Zeitfenster; Beobachtung').join(' · ')+'. Keine ungeprüfte Regeländerung.</p>':'';
  const waitText='<p class="tiny muted"><b>Lernkontrolle Abwarten (ohne Risiko-/Datensperren):</b> '+
    waiting.map(w=>w.sessions+' Handelstage: '+(w.evaluated?w.higher+' teurere / '+w.lower+' günstigere Folgekurse von '+w.evaluated+'; Ø '+(w.average>=0?'+':'')+w.average.toFixed(1)+' %':'noch keine Auswertung')).join(' · ')+
    '. Kursvergleich, keine nachgewiesene Fehlentscheidung oder Renditegarantie. Die ursprünglichen Regeln werden nicht rückwirkend verändert.</p>';
  const rows=review.checkpoints.map(c=>{
    if(c.state==='pending')return '<li><b>'+escf(c.label)+':</b> noch nicht vollständig in der verfügbaren Tageskursreihe</li>';
    const sign=c.change>=0?'+':'',tone=c.change>=0?'positive':'negative';
    return '<li><b>'+escf(c.label)+':</b> '+escf(c.point.date)+' · <span class="'+tone+'">'+escf(sign+c.change.toFixed(1)+' %')+'</span> gegenüber '+escf(review.date)+'</li>';
  }).join('');
  return '<section class="panel unity-review-panel" aria-label="UNITY Lernkontrolle">'+
    '<small>'+UNITY_REVIEW_VERSION+' · Ergebnisabgleich</small><h3>Lernkontrolle · 5 / 20 / 60 Handelstage</h3>'+
    summary+waitText+focusText+
    (review.available?'<p class="tiny muted">Vergleich mit dem eingefrorenen Entscheidungs-Kurs '+escf(review.reference.toFixed(2)+' '+String(latest.decisionSnapshot?.priceRef?.currency||''))+' vom '+escf(review.date)+'. Gezählt werden verfügbare spätere Tageskurse; die Vollständigkeit der Handelstage ist nicht unabhängig bestätigt. Ohne Gebühren, Dividenden und Währungsänderungen. Die ursprüngliche Entscheidung bleibt unverändert.</p><ul>'+rows+'</ul>':'<p class="tiny muted">Keine verlässliche Auswertung: '+escf(review.reason)+'. Dieser Entscheidungsstand bleibt sichtbar, wird aber nicht nachträglich bewertet.</p>')+
    '</section>';
}

function unityFocusReviewForStock(stock,records=[],now=Date.now()){
 if(typeof unityFocusLearning!=='function'||typeof unityBenchmarkItem!=='function')return [];
 const benchmark=unityBenchmarkItem(),bm=new Map((benchmark?.points||[]).map(p=>[String(p.date),Number(p.close)]));
 // Compare only like currencies; do not silently mistake FX for skill.
 if(!benchmark||benchmark.currency!==stock?.currency)return [];
 const samples=[];
 for(const r of Array.isArray(records)?records:[]){
  const d=r?.decisionSnapshot||r;
  if(r?.mode!=='strict'||!['BUY','HOLD'].includes(d.action)||!['fundamentally-approved','value-led-entry','no-entry'].includes(d.reasonCode))continue;
  if(d.action==='HOLD'&&Number(d.positionQty||0)>0)continue;
  const v=unityDecisionReview(r,stock),p=v.checkpoints.find(x=>x.sessions===20);
  if(!v.available||p?.state!=='completed'||!Number.isFinite(p.change)||Date.parse(p.point.date)>now)continue;
  const start=bm.get(v.date),end=bm.get(p.point.date);
  if(!(start>0&&end>0))continue;
  const stockStart=unityReviewPoints(stock).find(x=>x.date===v.date)?.close;
  // A market-close benchmark cannot fairly be compared with an intraday entry.
  if(!(stockStart>0)||Math.abs(stockStart-v.reference)>Math.max(0.00001,stockStart*0.000001))continue;
  const excess=p.change-(end/start-1)*100;
  samples.push({eligible:true,rule:d.reasonCode,date:v.date,instrumentId:stock.id,excess:d.action==='HOLD'?-excess:excess});
 }
 return unityFocusLearning(samples,now);
}
