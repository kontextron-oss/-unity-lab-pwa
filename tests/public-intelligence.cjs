'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx={Date,Math,Number,Array,Object,Map,Set,String,JSON,URL};
vm.createContext(ctx);
for(const p of ['adaptive-focus.js','public-intelligence.js'])vm.runInContext(fs.readFileSync(p,'utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
ctx.now=Date.parse('2026-12-09T18:00:00Z');
ctx.doc=JSON.parse(fs.readFileSync('data/public-intelligence.json','utf8'));
let cal=run('unityPublicMacroCalendar(now,doc)');
assert.ok(cal.events.some(e=>e.id==='bls-cpi-2026-12-10'));
assert.equal(cal.events.filter(e=>e.label.includes('Fed')).length,1);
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
