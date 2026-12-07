'use strict';
/* UNITY 0.22: controlled self-learning. Only one optional rule is in scope:
 * the allocation of an already approved, unheld EUR value-led entry.
 * All seven slider settings, fundamental requirements, hard vetoes, exit
 * logic and the broker prohibition remain authoritative and unchanged.
 * Candidate results are hypothetical event studies, not actual portfolio P/L.
 */
const UNITY_LEARNING_VERSION='unity-learning-022-v1';
const UNITY_LEARNING_ID='unity-learning-rule-022-v1';
const UNITY_LEARNING_RULE='eur-value-entry-size';
const UNITY_LEARNING_DAY=86400000;
const UNITY_LEARNING_TRAIN=12,UNITY_LEARNING_VALIDATE=8,UNITY_LEARNING_FORWARD=8,UNITY_LEARNING_MONITOR=4;
const UNITY_LEARNING_FACTORS=Object.freeze([0,.5,1]);
const UNITY_LEARNING_MAX_AGE=180*UNITY_LEARNING_DAY;
let unityLearningBusy=false,unityLearningLastCheck=0,unityLearningSummary=null;
function unityLearningFreshState(now=Date.now()){
 return {version:UNITY_LEARNING_VERSION,rule:UNITY_LEARNING_RULE,stage:'baseline',factor:1,cutoff:'',history:[]};
}
function unityLearningState(){
 const s=typeof cache!=='undefined'?(cache.settings||[]).find(x=>x.id===UNITY_LEARNING_ID)?.state:null;
 return unityLearningValidState(s)?s:unityLearningFreshState();
}
function unityLearningValidState(s){
 if(!s||s.version!==UNITY_LEARNING_VERSION||s.rule!==UNITY_LEARNING_RULE||!['baseline','shadow','active'].includes(s.stage))return false;
 if(s.stage==='baseline')return s.factor===1;
 if(![0,.5].includes(s.candidate)||!Number.isFinite(Date.parse(s.registeredAt||''))||
    !Number.isFinite(Date.parse(s.validationEnd||'')))return false;
 if(s.stage==='shadow')return s.factor===1;
 return s.factor===s.candidate&&Number.isFinite(Date.parse(s.activatedAt||''));
}
function unityLearningEffective(s,now=Date.now()){
 if(!unityLearningValidState(s)||s.stage!=='active')return 1;
 const a=Date.parse(s.activatedAt),review=Date.parse(s.lastEvidenceAt||s.activatedAt);
 if(a>now||review>now||now-review>UNITY_LEARNING_MAX_AGE)return 1;
 return s.factor;
}
function unityLearningDecision(stock,baseline,now=Date.now(),state=unityLearningState()){
 // Never modify an approved exit, a held position, other entry paths, another
 // currency, unverified data, or any result rejected by the production engine.
 if(!baseline||stock?.currency!=='EUR'||baseline.mode!=='strict'||baseline.action!=='BUY'||
    baseline.reasonCode!=='value-led-entry'||baseline.valueEvidenceReady!==true||
    baseline.positionQty!==0||baseline.testActionEligible!==true||baseline.realOrderApproved!==false||
    !baseline.priceRef||baseline.priceRef.currency!=='EUR'||baseline.veto?.length||
    !Number.isFinite(baseline.entryLimit)||baseline.entryLimit<=0||
    !Number.isFinite(baseline.riskMultiplier)||baseline.riskMultiplier<=0||baseline.riskMultiplier>.25||
    baseline.macroStatus==='event')return baseline;
 const c=typeof unityPaperPolicy==='function'?unityPaperPolicy():{spreadBps:10,slippageBps:15,feeEur:1};
 const shadow={version:UNITY_LEARNING_VERSION,rule:UNITY_LEARNING_RULE,limit:baseline.entryLimit,
   multiplier:baseline.riskMultiplier,security:baseline.security,macroStatus:baseline.macroStatus,
   costs:{spreadBps:c.spreadBps,slippageBps:c.slippageBps,feeEur:c.feeEur}};
 const factor=baseline.macroStatus==='covered'?unityLearningEffective(state,now):1;
 const base={...baseline,learningShadow:shadow};
 if(factor===1)return base;
 const multiplier=baseline.riskMultiplier*factor;
 const suggested=Number.isFinite(baseline.capitalEur)&&multiplier>0?Math.floor(baseline.capitalEur*multiplier*100+1e-7)/100:null;
 const explanation=factor===0?'Lernregel: frühe Bewertungs-Einstiege derzeit ausgesetzt; reguläre bestätigte Einstiege bleiben möglich.':
  'Lernregel: früher Bewertungs-Einstieg nach unabhängiger Prüfung auf die halbe bisherige Testgröße begrenzt.';
 return {...base,action:factor===0?'HOLD':base.action,label:factor===0?'Halten / Abwarten':base.label,
   reasonCode:factor===0?'adaptive-wait':base.reasonCode,investmentReady:false,
   testActionEligible:factor>0&&base.testActionEligible,realOrderApproved:false,
   riskMultiplier:multiplier,suggestedCapitalEur:suggested,riskTier:factor===0?'Kein Einstieg':'Lernregel · kleinere Teilposition',
   why:[explanation,...(base.why||[]).filter(x=>!/^Nur \d+ % der eingestellten/.test(x))],
   learningPolicy:{version:UNITY_LEARNING_VERSION,rule:UNITY_LEARNING_RULE,factor,activatedAt:state.activatedAt}};
}
function unityLearningValidShadow(s){
 return s?.version===UNITY_LEARNING_VERSION&&s.rule===UNITY_LEARNING_RULE&&
 Number.isFinite(s.limit)&&s.limit>0&&Number.isFinite(s.multiplier)&&s.multiplier>0&&s.multiplier<=.25&&
 [70,75,80,85,90,95,100].includes(s.security)&&s.macroStatus!=='event'&&
 Number.isFinite(s.costs?.spreadBps)&&s.costs.spreadBps>=0&&s.costs.spreadBps<=200&&
 Number.isFinite(s.costs?.slippageBps)&&s.costs.slippageBps>=0&&s.costs.slippageBps<=200&&
 Number.isFinite(s.costs?.feeEur)&&s.costs.feeEur>=0&&s.costs.feeEur<=100;
}
function unityLearningSamples(list,records,now=Date.now()){
 const rows=[];
 for(const stock of list||[]){
  if(stock?.currency!=='EUR'||!stock.id||(typeof unityIsCryptoAsset==='function'&&unityIsCryptoAsset(stock)))continue;
  const item=unityHistoricalItem(stock),points=unityHistoricalSeries(item,stock,now);
  const seen=new Set();
  for(const row of unityHistoricalRecords(stock,records,now,true)){
   const d=row.decision,shadow=d.learningShadow;
   if(d.positionQty!==0||d.valueEvidenceReady!==true||d.realOrderApproved!==false||d.veto?.length||
      !['value-led-entry','adaptive-wait'].includes(d.reasonCode)||!unityLearningValidShadow(shadow)||seen.has(row.day))continue;
   seen.add(row.day);
   const win=unityHistoricalWindow(row,points,item),end=win?.following?.[20];
   if(!end)continue;
   const models={},stress={};
   const replay={notionalEur:1000,costs:shadow.costs};
   const stressed={notionalEur:1000,costs:{spreadBps:2*shadow.costs.spreadBps,slippageBps:2*shadow.costs.slippageBps,feeEur:2*shadow.costs.feeEur}};
   for(const factor of UNITY_LEARNING_FACTORS){
    const v={action:factor>0?'BUY':'HOLD',limit:shadow.limit,multiplier:shadow.multiplier*factor};
    models[factor]=unityHistoricalModel(v,replay,win,20);
    stress[factor]=unityHistoricalModel(v,stressed,win,20);
   }
   if(!models[1]?.filled)continue; // only actual eligible next-close fills test sizing
   rows.push({stockId:stock.id,date:row.day,end:end.date,models,stress,macroCovered:shadow.macroStatus==='covered'});
  }
 }
 // Do not count contemporaneous stocks or overlapping holding windows as
 // independent observations. A date block averages its constituent stocks.
 return unityLearningBlocks(rows);
}
function unityLearningBlocks(rows){
 const sorted=[...rows].sort((a,b)=>a.date.localeCompare(b.date)||String(a.stockId).localeCompare(String(b.stockId)));
 const dates=new Map();
 for(const row of sorted){if(!dates.has(row.date))dates.set(row.date,[]);const group=dates.get(row.date);if(!group.some(x=>x.stockId===row.stockId))group.push(row);}
 const blocks=[];let lastEnd='';
 for(const [date,group] of dates){
  if(date<=lastEnd)continue;
  const end=group.reduce((a,b)=>a>b.end?a:b.end,'');
  blocks.push({date,end,rows:group});lastEnd=end;
 }
 return blocks;
}
function unityLearningEvaluate(blocks,factor){
 if(!blocks.length)return {n:0,edge:null,stressEdge:null,winRate:null,drawdown:null,baselineDrawdown:null,pass:false};
 const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
 const edges=blocks.map(b=>avg(b.rows.map(r=>r.models[factor].ret-r.models[1].ret)));
 const stresses=blocks.map(b=>avg(b.rows.map(r=>r.stress[factor].ret-r.stress[1].ret)));
 const drawdown=Math.max(...blocks.flatMap(b=>b.rows.map(r=>r.models[factor].drawdown)));
 const baselineDrawdown=Math.max(...blocks.flatMap(b=>b.rows.map(r=>r.models[1].drawdown)));
 const mean=avg(edges),stressEdge=avg(stresses),winRate=edges.filter(x=>x>0).length/edges.length;
 // Conservative preliminary model thresholds in percentage points.
 // No claim of statistical significance or proof of a portfolio advantage.
 return {n:blocks.length,edge:mean,stressEdge,winRate,drawdown,baselineDrawdown,
  pass:mean>=.10&&stressEdge>=.05&&winRate>=.60&&drawdown<=baselineDrawdown+1e-8};
}
function unityLearningTransition(state,blocks,now=Date.now()){
 const current=unityLearningValidState(state)?state:unityLearningFreshState(now);
 const iso=new Date(now).toISOString(),day=iso.slice(0,10);
 const transition=(stage,changes,reason)=>({...current,...changes,stage,reason,
  history:[...(Array.isArray(current.history)?current.history:[]),{at:iso,from:current.stage,to:stage,reason,factor:changes.factor??current.factor}].slice(-30)});
 const reset=reason=>transition('baseline',{factor:1,candidate:null,cutoff:day,registeredAt:null,validationEnd:null,activatedAt:null,lastEvidenceAt:null},reason);
 const usable=blocks.filter(b=>b.end<day&&(!current.cutoff||b.date>current.cutoff));
 if(current.stage==='baseline'){
  const need=UNITY_LEARNING_TRAIN+UNITY_LEARNING_VALIDATE;
  if(usable.length<need)return current;
  const train=usable.slice(0,UNITY_LEARNING_TRAIN),validation=usable.slice(UNITY_LEARNING_TRAIN,need);
  // One training-only choice from two bounded alternatives, then test once.
  const ranked=[0,.5].map(factor=>({factor,result:unityLearningEvaluate(train,factor)}))
   .filter(x=>x.result.pass).sort((a,b)=>b.result.edge-a.result.edge||b.factor-a.factor);
  const best=ranked[0];
  if(!best||!unityLearningEvaluate(validation,best.factor).pass)
   return transition('baseline',{factor:1,cutoff:validation.at(-1).end},'Kandidat im Trainings- oder Validierungsfenster verworfen.');
  return transition('shadow',{factor:1,candidate:best.factor,registeredAt:iso,validationEnd:validation.at(-1).end,
   train:best.result,validation:unityLearningEvaluate(validation,best.factor)},'Kandidat vorab registriert; unabhängige zukünftige Prüfung läuft.');
 }
 if(current.stage==='shadow'){
  // Do not retroactively label previously known results prospective.
  const registration=current.registeredAt.slice(0,10),future=usable.filter(b=>b.date>registration&&b.date>current.validationEnd);
  if(future.length<UNITY_LEARNING_FORWARD)return current;
  const test=future.slice(0,UNITY_LEARNING_FORWARD),score=unityLearningEvaluate(test,current.candidate);
  if(!score.pass)return reset('Prospektive Prüfung nicht bestanden; Kandidat verworfen.');
  // The incomplete macro calendar is an explicit limitation, even for this
  // conservative sizing rule. Require all prospective windows to be covered.
  if(test.some(b=>b.rows.some(r=>!r.macroCovered)))return reset('Makroabdeckung in prospektiver Prüfung unvollständig; keine Freigabe.');
  return transition('active',{factor:current.candidate,activatedAt:iso,lastEvidenceAt:iso,forward:score,forwardEnd:test.at(-1).end},
   'Unabhängige Vorwärtsprüfung bestanden; begrenzte Lernregel im Testdepot aktiviert.');
 }
 const live=usable.filter(b=>b.date>current.activatedAt.slice(0,10));
 const fresh=Date.parse(current.lastEvidenceAt||current.activatedAt);
 if(!Number.isFinite(fresh)||fresh>now||now-fresh>UNITY_LEARNING_MAX_AGE)
  return reset('Lernregel mangels aktueller Bestätigung abgelaufen; Standardregel wiederhergestellt.');
 // A matured rolling four-block check must keep demonstrating value.
 if(live.length>=UNITY_LEARNING_MONITOR){
  const window=live.slice(-UNITY_LEARNING_MONITOR),end=window.at(-1).end;
  if(end!==current.monitorEnd){
   const score=unityLearningEvaluate(window,current.factor);
   if(!score.pass||window.some(b=>b.rows.some(r=>!r.macroCovered)))return reset('Laufende Kontrolle nicht bestanden; Standardregel wiederhergestellt.');
   return {...current,lastEvidenceAt:iso,monitorEnd:end,monitor:score};
  }
 }
 return current;
}
async function unityLearningUpdate(list,now=Date.now()){
 if(unityLearningBusy||typeof cache==='undefined'||!Array.isArray(cache.analyses)||!Array.isArray(cache.settings)||typeof put!=='function')return;
 // One evaluation per reference update/day; never run endlessly on UI rerenders.
 if(now-unityLearningLastCheck<15*60000&&unityLearningSummary)return;
 unityLearningBusy=true;
 try{
  const before=unityLearningState(),blocks=unityLearningSamples(list,cache.analyses,now);
  const after=unityLearningTransition(before,blocks,now);
  if(after!==before){
   const record={id:UNITY_LEARNING_ID,state:after};
   await put('settings',record);
   const i=cache.settings.findIndex(x=>x.id===UNITY_LEARNING_ID);
   if(i>=0)cache.settings[i]=record;else cache.settings.push(record);
   if(typeof audit==='function'&&after.stage!==before.stage)await audit('UNITY_LEARNING_RULE',UNITY_LEARNING_RULE,after.reason||'Regelstatus aktualisiert');
  }
  unityLearningSummary={blocks:blocks.length,stage:after.stage,uncovered:blocks.filter(b=>b.rows.some(r=>!r.macroCovered)).length};
  unityLearningLastCheck=now;
  if(typeof render==='function'&&typeof db!=='undefined'&&db)render();
 }finally{unityLearningBusy=false;}
}
function unityLearningOverview(){
 const s=unityLearningState(),factor=unityLearningEffective(s);
 const active=factor<1,shadow=s.stage==='shadow';
 const title=active?'Lernregel aktiv':shadow?'Vorwärtsprüfung läuft':'Standardregel · Lernphase';
 const reason=typeof esc==='function'?esc(s.reason||''):'';
 const candidate=shadow?'Kandidat: '+Math.round(s.candidate*100)+' % der bisherigen frühen Testgröße. ':active?'Frühe Bewertungs-Einstiege: '+Math.round(factor*100)+' % der bisherigen Testgröße. ':'';
 return '<details class="home-status-fold"><summary>Selbstoptimierung · '+title+'</summary>'+
 '<p class="tiny muted">'+candidate+(unityLearningSummary?unityLearningSummary.blocks+' unabhängige 20-Tage-Zeitblöcke; '+unityLearningSummary.uncovered+' ohne vollständige Makroabdeckung. ':'Auswertung beim nächsten automatischen Analyselauf. ')+reason+'</p>'+
 '<p class="tiny muted">Nur optionale frühe EUR-Bewertungs-Einstiege. 12 Trainings-, 8 Validierungs- und 8 vorab registrierte Vorwärtsfenster; Kostenstress, Mindestrenditevorteil und Rückgangsprüfung. Vier unabhängige Kontrollfenster nach Aktivierung; fehlende Aktualität oder Verschlechterung führt zur Standardregel. Keine Änderung des Sicherheitsreglers, keine realen Orders.</p>'+
 '</details>';
}
