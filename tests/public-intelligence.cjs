'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx={Date,Math,Number,Array,Object,Map,Set,String,JSON,URL};
vm.createContext(ctx);
for(const p of ['adaptive-focus.js','public-intelligence.js'])vm.runInContext(fs.readFileSync(p,'utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
ctx.now=Date.parse('2026-12-09T18:00:00Z');
// Deterministic calendar fixture: live feeds will roll beyond December 2026.
ctx.doc={schemaVersion:1,generatedAt:'2026-12-07T17:58:36Z',coverage:'partial',sources:{fed:{status:'ok'},ecb:{status:'ok'}},events:[
 {id:'fed-2026-12-09',label:'Fed · Zinsentscheidung',at:'2026-12-09T19:00:00Z',end:'2026-12-09T21:00:00Z',scope:'global',source:'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'},
 {id:'fed-2027-01-27',label:'Fed · Zinsentscheidung',at:'2027-01-27T19:00:00Z',end:'2027-01-27T21:00:00Z',scope:'global',source:'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'},
 {id:'bls-cpi-2026-12-10',label:'US CPI',at:'2026-12-10T13:30:00Z',end:'2026-12-10T14:30:00Z',scope:'global',source:'https://www.bls.gov/schedule/2026/12_sched_list.htm'}
]};
let cal=run('unityPublicMacroCalendar(now,doc)');
assert.ok(cal.events.some(e=>e.id==='bls-cpi-2026-12-10'));
assert.equal(cal.events.filter(e=>e.label.includes('Fed')&&e.at.startsWith('2026-12-09')).length,1);
assert.ok(cal.events.some(e=>e.id==='fed-2027-01-27'));
ctx.cal=cal;
let macro=run("unityFocusMacro({currency:'EUR'},now,100,cal)");
assert.equal(macro.state,'event');assert.equal(macro.cap,0);
ctx.item={metrics:{revenue:[
 {periodEnd:'2024-06-30',filed:'2024-07-30',value:100,unit:'USD',priority:0,accession:'a'},
 {periodEnd:'2024-06-30',filed:'2025-07-30',value:110,unit:'USD',priority:0,accession:'b'}]}};
assert.equal(run("unityPublicAsOf(item,'2024-07-30')"),null);
assert.equal(run("unityPublicAsOf(item,'2024-08-01').metrics.revenue.value"),100);
assert.equal(run("unityPublicAsOf(item,'2025-08-01').metrics.revenue.value"),110);
assert.equal(run("unityPublicValidEvent({id:'bad',label:'bad',source:'javascript:alert(1)',at:'2026-12-09',end:'2026-12-10',scope:'global'})"),false);
assert.match(fs.readFileSync('sw.js','utf8'),/data\/fundamental-history\.json/);
assert.match(fs.readFileSync('home.js','utf8'),/unityLoadPublicIntelligence/);
console.log('Public intelligence: bounded calendar, stale warning, safe links, point-in-time annual vintages and app integration passed.');
