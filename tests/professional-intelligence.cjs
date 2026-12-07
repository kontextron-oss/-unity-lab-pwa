'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const now=Date.parse('2026-12-07T18:00:00Z');
const stock={id:'a',isin:'A',currency:'EUR'};
const report={metrics:{epsDiluted:{unit:'EUR/shares'}},priorMetrics:{epsDiluted:{unit:'EUR/shares'}}};
const financial={coreComplete:true,sourceKind:'sec',sourceUrl:'https://data.sec.gov/test',period:'2025-12-31',reportCurrency:'EUR',priceRef:{price:10,date:'2026-12-04'},fx:{value:1},core:{equity:100,netIncome:10},priorComparable:true,ratios:{equityRatio:40},valuation:{freeCashFlow:20,sharesOutstanding:10,freeCashFlowYield:20}};
const facts={epsDiluted:[1,0.8],equity:[100,80],operatingCashFlow:[25,24],capitalExpenditure:[5,4]};
const ctx={Date,Math,Number,Array,Object,Map,Set,String,JSON,stock,report,financial,now,unityFinancialStockSnapshot:()=>financial,unityFinancialFact:(r,k,prior)=>facts[k]?.[prior?1:0]??null};
vm.createContext(ctx);
for(const p of ['professional-intelligence.js','portfolio-performance.js'])vm.runInContext(fs.readFileSync(p,'utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
const a=run('unityAutomaticFundamentals(stock,report,financial)');
assert.equal(a.fields.eps,1);assert.equal(a.fields.bookValue,10);assert.ok(Math.abs(a.fields.roe-11.11111)<.001);assert.equal(a.fields.fairValue,undefined);assert.equal(a.fields.balanceChecked,undefined);
let val=run('unityAutomaticValuation(stock,report,financial)');
assert.equal(val.available,true);assert.equal(val.tradeApproved,false);assert.ok(val.values.bear<val.values.base&&val.values.base<val.values.bull);
assert.equal(run("unityAutomaticValuation(stock,report,{...financial,sourceKind:'esef'}).available"),false);
const p=(date,close)=>({date,close});
ctx.port={capital:{amount:1000,updatedAt:'2026-12-01T10:00:00Z'},transactions:[
 {id:'b',type:'BUY',instrumentId:'a',amount:500,quantity:5,fx:1,fee:0,executedAt:'2026-12-01T10:00:00Z'},
 {id:'d',type:'DEPOSIT',amount:500,executedAt:'2026-12-02T12:00:00Z'}],stocks:[stock],
 items:{a:{isin:'A',currency:'EUR',exchange:'Xetra',points:[p('2026-12-01',100),p('2026-12-02',100),p('2026-12-03',110)]}},
 benchmark:{isin:'B',currency:'EUR',exchange:'Xetra',points:[p('2026-12-01',100),p('2026-12-02',100),p('2026-12-03',105)]},now};
const r=run('unityPortfolioPerformance(port)');
assert.equal(r.available,true);assert.ok(Math.abs(r.portfolioReturn-50/1500*100)<1e-8);assert.ok(Math.abs(r.benchmarkReturn-5)<1e-8);
ctx.port.items.a.points.pop();
assert.equal(run('unityPortfolioPerformance(port).available'),false,'No current return after price gap');
ctx.port.items.a.points.push(p('2026-12-03',110));ctx.port.stocks=[{...stock,currency:'CHF'}];ctx.port.items.a.currency='CHF';
assert.equal(run('unityPortfolioPerformance(port).available'),false,'No invented historical FX');
ctx.port.fx={days:{'2026-12-01':{CHF:1},'2026-12-02':{CHF:1},'2026-12-03':{CHF:1.1}}};
assert.equal(run('unityPortfolioPerformance(port).available'),true);
assert.match(fs.readFileSync('index.html','utf8'),/professional-intelligence\.js/);
assert.match(fs.readFileSync('sw.js','utf8'),/data\/fx-history\.json/);
console.log('Verified fact enrichment without approval, bounded FCF screen, cash-flow neutralized EUR performance and missing data gates passed.');
