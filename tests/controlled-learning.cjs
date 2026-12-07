'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx={Date,Math,Number,Array,Object,Map,Set,String,JSON,console};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('controlled-learning.js','utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
const day=(i)=>new Date(Date.UTC(2020,0,i+1)).toISOString().slice(0,10);
function block(i,good=true,macroCovered=true){
 const baseline=good?-1:1,half=good?-.5:.5;
 const row={stockId:'a',date:day(i),end:day(i+25),macroCovered,
  models:{0:{ret:0,drawdown:0,filled:false},.5:{ret:half,drawdown:1,filled:true},1:{ret:baseline,drawdown:2,filled:true}},
  stress:{0:{ret:0},.5:{ret:half-.1},1:{ret:baseline-.2}}};
 return {date:row.date,end:row.end,rows:[row]};
}
ctx.blocks=Array.from({length:20},(_,i)=>block(i*35));ctx.now=Date.parse(day(740)+'T12:00:00Z');
let s=run('unityLearningTransition(unityLearningFreshState(),blocks,now)');
assert.equal(s.stage,'shadow');assert.equal(s.factor,1);assert.equal(s.candidate,0);
ctx.s=s;
assert.equal(run('unityLearningTransition(s,blocks,now)').stage,'shadow','Historical test cannot stand in for prospective data');
ctx.blocks.push(...Array.from({length:8},(_,i)=>block(800+i*35)));ctx.now=Date.parse(day(1090)+'T12:00:00Z');
let active=run('unityLearningTransition(s,blocks,now)');
assert.equal(active.stage,'active');assert.equal(active.factor,0);
ctx.active=active;
assert.equal(run('unityLearningEffective(active,now)'),0);
ctx.stock={currency:'EUR'};ctx.base={mode:'strict',action:'BUY',label:'Kaufen',reasonCode:'value-led-entry',valueEvidenceReady:true,positionQty:0,testActionEligible:true,realOrderApproved:false,priceRef:{currency:'EUR'},veto:[],entryLimit:100,riskMultiplier:.25,capitalEur:1000,security:80,macroStatus:'covered',why:['Wertchance']};
const adapted=run('unityLearningDecision(stock,base,now,active)');
assert.equal(adapted.action,'HOLD');assert.equal(adapted.testActionEligible,false);assert.equal(adapted.riskMultiplier,0);assert.equal(adapted.learningShadow.multiplier,.25);
ctx.half={...active,candidate:.5,factor:.5};
const half=run('unityLearningDecision(stock,base,now,half)');
assert.equal(half.action,'BUY');assert.equal(half.suggestedCapitalEur,125);assert.equal(half.realOrderApproved,false);
assert.equal(run("unityLearningDecision(stock,{...base,action:'SELL'},now,active).action"),'SELL');
assert.equal(run("unityLearningDecision(stock,{...base,reasonCode:'fundamentally-approved'},now,active).riskMultiplier"),.25);
assert.equal(run("unityLearningDecision(stock,{...base,macroStatus:'event'},now,active).riskMultiplier"),.25);
assert.equal(run("unityLearningDecision(stock,{...base,macroStatus:'covered-limited'},now,active).riskMultiplier"),.25);
assert.equal(run("unityLearningDecision(stock,{...base,veto:['risk']},now,active).riskMultiplier"),.25);
assert.equal(run("unityLearningDecision({currency:'USD'},base,now,active).riskMultiplier"),.25);
ctx.blocks.push(...Array.from({length:8},(_,i)=>block(1130+i*35,false)));ctx.now=Date.parse(day(1420)+'T12:00:00Z');
// Freshness lapse requires fallback even if the app was not opened for checks.
assert.equal(run('unityLearningEffective(active,now)'),1);
assert.equal(run('unityLearningTransition(active,blocks,now)').stage,'baseline');
ctx.blocks=Array.from({length:20},(_,i)=>block(i*35));ctx.blocks.push(...Array.from({length:8},(_,i)=>block(800+i*35,true,false)));ctx.now=Date.parse(day(1090)+'T12:00:00Z');
assert.equal(run('unityLearningTransition(s,blocks,now)').stage,'baseline','Incomplete macro coverage cannot promote');
ctx.blocks=Array.from({length:20},(_,i)=>block(i*35,false));ctx.now=Date.parse(day(740)+'T12:00:00Z');
assert.equal(run('unityLearningTransition(unityLearningFreshState(),blocks,now)').stage,'baseline');
assert.match(fs.readFileSync('index.html','utf8'),/controlled-learning\.js/);
assert.match(fs.readFileSync('sw.js','utf8'),/controlled-learning\.js/);
assert.match(fs.readFileSync('home.js','utf8'),/await unityLearningUpdate/);
console.log('Controlled learning: independent prospective promotion, macro veto, bounded allocation, expired rollback and original decision immutability passed.');
