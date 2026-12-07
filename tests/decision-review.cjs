'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const stock={id:'review-1',isin:'DE0000000001'};
const item={points:[
  {date:'2026-01-02',close:100},{date:'2026-01-03',close:101},{date:'2026-01-04',close:102},
  {date:'2026-01-05',close:103},{date:'2026-01-06',close:104},{date:'2026-01-07',close:105},
  {date:'2026-01-08',close:106},{date:'2026-01-09',close:107},{date:'2026-01-10',close:108}
]};
const box={Number,String,Math,Array,Object,unityMarketForStock:()=>item,esc:x=>String(x??'')};
vm.createContext(box);vm.runInContext(fs.readFileSync('decision-review.js','utf8'),box);
const record={mode:'strict',sourceAt:'2026-01-01',decisionSnapshot:{observedAt:'2026-01-01T16:00:00Z',priceRef:{price:100,currency:'EUR',date:'2026-01-01'},reviewPlan:[{sessions:5,label:'5 Handelstage'},{sessions:20,label:'20 Handelstage'},{sessions:60,label:'60 Handelstage'}]}};
box.record=record;box.stock=stock;
const result=vm.runInContext('unityDecisionReview(record,stock)',box);
assert.equal(result.checkpoints[0].state,'completed');
assert.equal(result.checkpoints[0].point.close,104);
assert.ok(Math.abs(result.checkpoints[0].change-4)<1e-9);
assert.equal(result.checkpoints[1].state,'pending');
assert.equal(record.decisionSnapshot.reviewPlan.length,3,'Review must not change the immutable snapshot');
assert.match(vm.runInContext('unityDecisionReviewPanel(stock,[record])',box),/Lernkontrolle · 5 \/ 20 \/ 60 Handelstage/);
assert.match(vm.runInContext('unityDecisionReviewPanel(stock,[record])',box),/\+4\.0 %/);
// 0.17.3: historical paper-buy outcomes (not strategy skill claims).
for(let day=11;day<=30;day++)item.points.push({date:'2026-01-'+String(day).padStart(2,'0'),close:100+day});
box.buys=[{...record,action:'BUY',createdAt:'2026-02-01'}];
const summary=vm.runInContext('unityReviewOutcomeSummary(stock,buys)',box);
assert.equal(summary.decisions,1);
assert.equal(summary.evaluated,1);
assert.equal(summary.positive,1);
assert.ok(summary.average>0);
assert.match(vm.runInContext('unityDecisionReviewPanel(stock,buys)',box),/Historische Lernkontrolle/);
assert.equal(record.decisionSnapshot.priceRef.price,100,'Historical review never changes original source');
box.waits=[{...record,action:'HOLD',reasonCode:'no-entry',createdAt:'2026-01-01'},
 {...record,action:'HOLD',reasonCode:'no-entry',createdAt:'2026-01-01T12:00:00Z'},
 {...record,action:'BLOCKED',reasonCode:'risk-veto'},
 {...record,action:'HOLD',reasonCode:'position-monitor'}];
const waiting=vm.runInContext('unityWaitingOutcomeSummary(stock,waits)',box);
assert.equal(waiting[0].evaluated,1);assert.equal(waiting[0].higher,1);
assert.equal(waiting[1].evaluated,1);assert.equal(waiting[2].evaluated,0);
assert.match(vm.runInContext('unityDecisionReviewPanel(stock,waits)',box),/Lernkontrolle Abwarten/);
box.stale={...record,createdAt:'2026-01-05T12:00:00Z',decisionSnapshot:{...record.decisionSnapshot,observedAt:'2026-01-05T12:00:00Z'}};
assert.equal(vm.runInContext('unityDecisionReview(stale,stock).available',box),false,'A stale price must not produce a retroactive outcome');
assert.match(vm.runInContext('unityDecisionReviewPanel(stock,[stale])',box),/Kursreferenz und Entscheidungsdatum stimmen nicht/);
box.unknown={...record,decisionSnapshot:{...record.decisionSnapshot,observedAt:undefined}};
assert.equal(vm.runInContext('unityDecisionReview(unknown,stock).available',box),false,'Missing capture time must not be inferred from the old quote');
item.points.push({date:'2026-01-05',close:105});
assert.equal(vm.runInContext('unityDecisionReview(record,stock).available',box),false,'Conflicting duplicate daily bars must block review');
item.points.pop();
item.points.unshift({date:'2026-01-01',close:100});
item.points.push({date:new Date().toISOString().slice(0,10),close:200});
assert.ok(vm.runInContext('unityDecisionReview(record,stock).checkpoints.every(p=>!p.point||p.point.date<new Date().toISOString().slice(0,10))',box),'Intraday bar must not become a completed close');
console.log('UNITY decision review: 5/20/60-session checkpoints, pending state and immutable snapshots passed.');
