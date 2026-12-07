'use strict';
/* Local-only hypothetical portfolio; transaction history is append-only with voids.
   Real broker holdings are NOT connected or inferred from screenshots. */
let depotSelectedId='',depotRange='1Y';
const depotActiveTrades=id=>[...cache.transactions].filter(t=>t.instrumentId===id&&!t.voidedAt&&(t.type==='BUY'||t.type==='SELL')).sort((a,b)=>a.executedAt.localeCompare(b.executedAt)||a.createdAt.localeCompare(b.createdAt));
function depotLedger(id,asOf=null){
  let qty=0,cost=0,fees=0,realized=0,buys=0,sells=0;
  for(const t of depotActiveTrades(id)){
    if(asOf&&t.executedAt.slice(0,10)>asOf)break;
    const n=Number(t.quantity),amount=Number(t.amount),fx=Number(t.fx),fee=Number(t.fee)||0;
    if(!(n>0&&amount>0&&fx>0&&fee>=0))continue;
    if(t.type==='BUY'){qty+=n;cost+=amount*fx+fee;fees+=fee;buys++}
    else{
      if(n>qty+1e-8)throw Error('Ungültige Verkaufshistorie: mehr Stücke verkauft als vorhanden.');
      const portion=qty>0?Math.min(1,n/qty):0;
      const basis=cost*portion,feePortion=fees*portion;
      realized+=amount*fx-fee-basis;
      cost-=basis;fees-=feePortion;qty-=n;sells++;
      if(qty<1e-8){qty=0;cost=0;fees=0}
    }
  }
  return {qty,cost,fees,realized,buys,sells,avg:qty>0?cost/qty:NaN};
}
function depotMarket(s){
  // Quote-only portfolio valuation must not require the 200-day technical
  // model. Never accept mismatched currency, stale dates or missing EUR FX.
  const full=typeof unityMarketForStock==='function'?unityMarketForStock(s):(typeof unityMarketItem==='function'?unityMarketItem(s.isin):null);
  const short=!full&&typeof unityReferenceQuoteItem==='function'?unityReferenceQuoteItem(s):null;
  const item=full||short;
  const display=typeof unityDisplayQuote==='function'?unityDisplayQuote(s):null;
  const usePilot=display?.precision==='15m-bar'&&display.currency===s.currency&&
    Number(display.price)>0&&(!item||String(display.date||'')>=String(item.date));
  const quality=typeof unityDataQuality==='function'&&full?unityDataQuality(item,s.isin):null;
  const experimental=!!item?.dynamicExperimental||!!short;
  // A fresh identity-checked intraday mark may value holdings even if the
  // slower daily file failed. It cannot grant an investment or real order.
  if(!usePilot){
    if(!item||!(Number(item.price)>0)||item.currency!==s.currency)return null;
    if(full&&!experimental&&!quality?.canCompare)return null;
    if(typeof unityBusinessDaysSince==='function'){
      const age=unityBusinessDaysSince(item.date);
      if(!Number.isFinite(age)||age>2)return null;
    }else if(!/^\d{4}-\d{2}-\d{2}$/.test(String(item.date||'')))return null;
  }
  const market=usePilot?display:item;
  const fx=typeof unityEuroRate==='function'?unityEuroRate(s.currency):(s.currency==='EUR'?{rate:1,source:'EUR',date:new Date().toISOString().slice(0,10)}:null);
  if(!fx||!(Number(fx.rate)>0)||!Number.isFinite(Number(fx.rate)))return null;
  return {price:Number(market.price),fx:Number(fx.rate),date:market.date,
    source:usePilot?'Inoffizieller 15-Minuten-Kursbalken · EZB-Referenz-FX':
      experimental?'Indikativer Schlusskurs (Quelle nicht unabhängig verifiziert) · EZB-Referenz-FX':'Verzögerter Schlusskurs · EZB-Referenz-FX',
    indicative:experimental||usePilot,fxSource:fx.source,fxDate:fx.date,item};
}

// A last observation is NOT a current quote. Store only reference prices and
// FX locally, not the amount of the holding or the transaction ledger.
const depotLastMarks=new Map();
function depotMarkKey(s){return [s.isin||s.providerSymbol||s.id,s.currency,s.exchange||''].join('|');}
function depotLastMarket(s,market=null){
  const key=depotMarkKey(s),storageKey='unity-last-market-v1:'+key;
  let previous=depotLastMarks.get(key)||null;
  if(!previous)try{previous=JSON.parse(localStorage.getItem(storageKey)||'null')}catch(_){}
  const valid=m=>m&&m.key===key&&Number.isFinite(m.price)&&m.price>0&&
    Number.isFinite(m.fx)&&m.fx>0&&/^\d{4}-\d{2}-\d{2}$/.test(m.date||'');
  if(!valid(previous))previous=null;
  if(market){
    const next={key,price:market.price,fx:market.fx,date:market.date,fxDate:market.fxDate||null,
      source:market.source||'',indicative:!!market.indicative};
    if(valid(next)&&(!previous||next.date>=previous.date)){
      if(JSON.stringify(previous)!==JSON.stringify(next)){
        depotLastMarks.set(key,next);
        try{localStorage.setItem(storageKey,JSON.stringify(next))}catch(_){}
      }
      return next;
    }
  }
  return previous;
}
function depotPosition(s){
  const l=depotLedger(s.id),market=depotMarket(s);
  const lastMarket=l.qty>0?depotLastMarket(s,market):null;
  const value=l.qty>0&&market?l.qty*market.price*market.fx:NaN;
  const lastValue=l.qty>0&&lastMarket?l.qty*lastMarket.price*lastMarket.fx:NaN;
  return {s,...l,market,lastMarket,lastValue,value,pnl:Number.isFinite(value)?value-l.cost:NaN};
}
function depotPositions(){return stocks().map(depotPosition).filter(p=>p.qty>1e-8)}

/* A review queue for existing simulated positions. It documents which thesis
   deserves attention first; it never creates a sell order or ranks P/L. */
function depotExitPriority(){
  const order={exit:0,review:1,data:2,hold:3};
  return depotPositions().map(p=>{
    let monitor=null;
    try{monitor=typeof unityPositionMonitor==='function'?unityPositionMonitor(p.s):null}catch(_){}
    const kind=monitor?.kind||'data';
    return {...p,monitor,priority:order[kind]??2};
  }).sort((a,b)=>a.priority-b.priority||String(a.s.name||'').localeCompare(String(b.s.name||''),'de'));
}
function depotExitPriorityPanel(){
  const list=depotExitPriority();
  if(!list.length)return '';
  const active=list.filter(p=>['exit','review','data'].includes(p.monitor?.kind||'data'));
  let h='<section class="panel depot-exit-priority"><h3>Positionsmonitor · Verkaufspriorität</h3>'+
    '<p>Die Reihenfolge priorisiert nur die nächste Prüfung. Sie löst keinen Verkauf aus; Gewinn oder Verlust allein verändern sie nicht.</p>';
  if(!active.length){
    h+='<p class="muted">Derzeit kein belegter Anlass, eine Position vorrangig zu reduzieren oder zu verlassen. Alle Positionen bleiben in Beobachtung.</p>';
  }else{
    h+='<div class="depot-rows">';
    for(const p of active){
      const m=p.monitor||{},rank=m.kind==='exit'?'Ausstieg prüfen':m.kind==='review'?'These prüfen':'Daten nachziehen';
      const cls=m.kind==='exit'?'negative':m.kind==='review'?'':'muted';
      h+='<button type="button" class="depot-row" data-depot-open="'+esc(p.s.id)+'"><span class="depot-row-top"><strong>'+esc(p.s.name)+'</strong><span class="depot-holding-label '+cls+'">'+esc(rank)+'</span></span>'+
        '<span class="depot-row-facts"><span><b>'+esc(m.label||'Daten prüfen')+'</b></span><span>Seit Kauf '+depotSignedPct(p.cost>0?p.pnl/p.cost*100:NaN)+'</span></span>'+
        '<span class="tiny muted">'+esc(m.reason||'Für diese Position fehlt eine aktuelle, vollständige Beurteilung.')+'</span></button>';
    }
    h+='</div>';
  }
  return h+'<p class="tiny muted">Reihenfolge: belegte fundamentale Verschlechterung → Ereignis- oder technische Neubewertung → Datenlücke. Ein Minus ist ausdrücklich kein Verkaufsgrund.</p></section>';
}
function depotMoney(v){return Number.isFinite(v)?euro(v):'–'}
function depotCapital(){
  const cfg=(cache.settings||[]).find(x=>x.id==='portfolio-capital');
  const opening=Number(cfg?.amount);
  const moves=(cache.transactions||[]).filter(t=>!t.voidedAt&&(t.type==='DEPOSIT'||t.type==='WITHDRAW'));
  const deposits=moves.filter(t=>t.type==='DEPOSIT').reduce((n,t)=>n+Number(t.amount||0),0);
  const withdrawals=moves.filter(t=>t.type==='WITHDRAW').reduce((n,t)=>n+Number(t.amount||0),0);
  let buys=0,sells=0;
  for(const t of (cache.transactions||[]).filter(t=>!t.voidedAt&&(t.type==='BUY'||t.type==='SELL'))){
    const gross=Number(t.amount)*Number(t.fx),fee=Number(t.fee)||0;
    if(!Number.isFinite(gross)||!Number.isFinite(fee))continue;
    if(t.type==='BUY')buys+=gross+fee;
    else sells+=gross-fee;
  }
  const positions=depotPositions(),invested=positions.reduce((n,p)=>n+p.cost,0);
  const missing=positions.filter(p=>!Number.isFinite(p.value)),complete=missing.length===0;
  const market=complete?positions.reduce((n,p)=>n+p.value,0):NaN;
  // A stale observation can support a clearly marked provisional value.
  // Never replace a missing market observation by acquisition cost.
  const unpriced=missing.filter(p=>!Number.isFinite(p.lastValue));
  const displayMarket=unpriced.length?NaN:positions.reduce((n,p)=>n+(Number.isFinite(p.value)?p.value:p.lastValue),0);
  const funded=(Number.isFinite(opening)&&opening>=0?opening:0)+deposits-withdrawals;
  const free=funded+sells-buys,total=complete?free+market:NaN;
  const realized=(cache.instruments||[]).reduce((n,s)=>n+depotLedger(s.id).realized,0); // also include archived completed trades
  const unrealized=complete?market-invested:NaN;
  const gain=complete?total-funded:NaN;
  const gainPct=complete&&funded>0?gain/funded*100:NaN;
  const displayTotal=complete?total:free+displayMarket;
  const displayUnrealized=displayMarket-invested;
  return {configured:!!cfg||moves.length>0,opening:Number.isFinite(opening)&&opening>=0?opening:0,
    deposits,withdrawals,funded,buys,sells,invested,free,market,total,displayMarket,displayTotal,displayUnrealized,
    realized,unrealized,gain,gainPct,complete,missingCount:missing.length,
    missingNames:missing.map(p=>p.s.name),unpricedCount:unpriced.length,indicative:positions.some(p=>p.market?.indicative)};
}
function depotSignedMoney(value){
  return Number.isFinite(value)?(value>0?'+':'')+euro(value):'–';
}
function depotSignedPct(value){
  return Number.isFinite(value)?(value>0?'+':'')+number(value,2)+' %':'–';
}

async function depotSaveCapital(value){const amount=Number(value);if(!(amount>=0&&Number.isFinite(amount)&&amount<=1000000000))throw Error('Bitte ein gültiges fiktives Startkapital in EUR eingeben.');await put('settings',{id:'portfolio-capital',amount,updatedAt:new Date().toISOString()});await audit('CAPITAL_SET','portfolio-capital','Fiktives Startkapital '+euro(amount));await refresh();}
async function depotAddCash(value,note=''){const amount=Number(value);if(!(amount>0&&Number.isFinite(amount)&&amount<=1000000000))throw Error('Bitte eine gültige fiktive Einzahlung in EUR eingeben.');const t={id:id(),type:'DEPOSIT',amount,executedAt:new Date().toISOString(),createdAt:new Date().toISOString(),note:String(note||'').trim(),source:'UNITY Lab · fiktive Einzahlung'};await put('transactions',t);await audit('CAPITAL_DEPOSIT',t.id,'Fiktive Einzahlung '+euro(amount));await refresh();}
function depotCashHistory(){const moves=[...(cache.transactions||[])].filter(t=>!t.voidedAt&&(t.type==='DEPOSIT'||t.type==='WITHDRAW')).sort((a,b)=>b.executedAt.localeCompare(a.executedAt));if(!moves.length)return '<p class="muted">Noch keine zusätzlichen fiktiven Einzahlungen.</p>';return '<div class="depot-history">'+moves.map(t=>'<div class="depot-history-row"><span class="depot-history-icon buy">+</span><span class="depot-history-desc"><b>Fiktive Einzahlung</b><small>'+esc(t.executedAt?.slice(0,10)||'')+(t.note?' · '+esc(t.note):'')+'</small></span><span class="depot-history-amount">+'+depotMoney(Number(t.amount))+'</span></div>').join('')+'</div>';}
function depotOverview(){
  const pos=depotPositions(),capital=depotCapital();
  const cost=pos.reduce((n,p)=>n+p.cost,0),complete=pos.every(p=>Number.isFinite(p.value));
  const value=complete?pos.reduce((n,p)=>n+p.value,0):NaN;
  const realized=(cache.instruments||[]).reduce((n,s)=>n+depotLedger(s.id).realized,0); // also include archived completed trades
  let h='<section class="panel depot-panel" id="depot-overview"><div class="depot-title"><h2>Mein Depot · Überblick</h2><span class="depot-sim">Simulation · lokal gespeichert</span></div>'+
    '<div class="depot-totals"><div><small>Gesamtvermögen inklusive freiem Kapital</small><strong>'+depotMoney(capital.total)+'</strong></div><div><small>Gesamtgewinn / -verlust</small><strong class="'+(capital.gain>0?'positive':capital.gain<0?'negative':'')+'">'+depotSignedMoney(capital.gain)+'</strong><small>'+depotSignedPct(capital.gainPct)+' auf Nettoeinzahlungen</small></div><div><small>Aktueller Depotwert</small><strong>'+depotMoney(value)+'</strong></div><div><small>Einstand offener Positionen</small><strong>'+depotMoney(cost)+'</strong></div><div><small>Buchgewinn / -verlust</small><strong>'+depotSignedMoney(value-cost)+'</strong></div><div><small>Realisierter Gewinn / Verlust</small><strong>'+depotSignedMoney(realized)+'</strong></div></div>';
  h+='<section class="panel" id="depot-capital"><h3>Fiktives Kapital</h3><div class="depot-totals"><div><small>Einzahlungen gesamt</small><strong>'+depotMoney(capital.funded)+'</strong></div><div><small>Frei verfügbar</small><strong>'+depotMoney(capital.free)+'</strong></div><div><small>Angelegt · offene Positionen</small><strong>'+depotMoney(capital.invested)+'</strong></div><div><small>Fiktives Gesamtvermögen</small><strong>'+depotMoney(capital.total)+'</strong></div></div><form id="capital-form"><label>Fiktives Startkapital in EUR<input name="capital" type="number" min="0" step="0.01" value="'+(capital.opening?String(capital.opening):'')+'" placeholder="z. B. 10000"></label><button class="secondary" type="submit">Startkapital speichern</button></form><form id="deposit-form"><label>Weitere fiktive Einzahlung in EUR<input name="amount" type="number" min="0.01" step="0.01" required placeholder="z. B. 500"></label><label>Notiz (optional)<input name="note" maxlength="120" placeholder="z. B. Monatsrate"></label><button class="primary" type="submit">Mehr Geld einzahlen</button></form><h3 style="margin-top:18px">Einzahlungsverlauf</h3>'+depotCashHistory()+'<p class="tiny muted">Testkäufe einschließlich Gebühren mindern das freie Kapital. Testverkäufe erhöhen es um den Nettoerlös. Ohne Startkapital oder Einzahlung bleibt das Simulationsdepot unbegrenzt.</p></section><section class="panel depot-reset-panel"><h3>Testlauf zurücksetzen</h3><p class="muted">Setzt ausschließlich das aktive Simulationsdepot zurück. Deine Aktienauswahl, Kurse, Analysen und die bisherigen Testbuchungen bleiben erhalten.</p><div class="actions"><button type="button" class="danger" id="depot-reset-all">Aktives Simulationsdepot auf null setzen</button></div><p class="tiny muted">Der aktuelle Testlauf wird nicht gelöscht, sondern als archivierter Verlauf markiert. Das fiktive Startkapital bleibt als neuer Ausgangsbetrag verfügbar; zusätzliche Einzahlungen und Testkäufe werden aus dem aktiven Lauf herausgenommen.</p></section>';
  h+=depotExitPriorityPanel();
  h+='<div class="depot-range" aria-label="Zeitraum der Depot-Kursverläufe">'+[['1W','Woche'],['1M','Monat'],['1Y','Jahr'],['3Y','3 Jahre'],['6Y','6 Jahre']].map(([r,label])=>'<button type="button" data-depot-range="'+r+'" class="'+(depotRange===r?'active':'')+'">'+label+'</button>').join('')+'</div>';
  if(!pos.length)h+='<p class="muted">Noch keine simulierten Depotpositionen. Deine tatsächlichen Depotbestände sind nicht verbunden. Du kannst Aktien im Simulationsdepot erfassen; vorhandene Daten bleiben unverändert.</p>';
  else{
    if(!complete)h+='<p class="depot-warning">Der Gesamtwert ist unvollständig: Für '+capital.missingCount+' Positionen fehlt ein verwendbarer Kurs oder aktueller EUR-Wechselkurs. Das freie Kapital wird nicht fälschlich als Gesamtvermögen dargestellt.</p>';
    h+='<div class="depot-rows">';
    for(const p of pos){
      const m=p.market?.item?unityMetrics(p.market.item):null;
      const segment=p.market?.item?unityChartData(p.market.item,depotRange):[];
      const segmentPct=segment.length>1?(segment.at(-1).close/segment[0].close-1)*100:NaN;
      const profitClass=Number.isFinite(p.pnl)?(p.pnl>0?'positive':p.pnl<0?'negative':''):'';
      const profitPct=Number.isFinite(p.pnl)&&p.cost>0?p.pnl/p.cost*100:NaN;
      h+='<button type="button" class="depot-row" data-depot-open="'+esc(p.s.id)+'"><span class="depot-row-top"><strong>'+esc(p.s.name)+'</strong><span class="depot-holding-label">IM DEPOT</span></span>'+
        '<span class="depot-row-profit '+profitClass+'"><b>'+depotSignedMoney(p.pnl)+'</b><small>'+depotSignedPct(profitPct)+' seit Kauf</small></span>'+
        '<span class="depot-row-facts"><span>'+number(p.qty,4)+' Stück</span><span>Ø Einstand '+depotMoney(p.avg)+'</span></span>'+
        '<span class="depot-row-facts"><span>Aktueller Kurs '+(p.market?number(p.market.price,2)+' '+esc(p.s.currency):'nicht verfügbar')+'</span><span>Wert '+depotMoney(p.value)+'</span></span>'+
        '<span class="depot-row-chart">'+(p.market?.item?unityChartSvg(p.market.item,depotRange,true,false):'<span class="chart-empty">Kursreihe nicht verfügbar</span>')+'</span>'+
        '<span class="tiny muted">Kursentwicklung im Zeitraum: '+unityPct(segmentPct)+' · '+(p.market?'Referenz '+esc(p.market.date)+(p.market.indicative?' (indikativ)':''):'Kurs-/FX-Prüfung offen')+'</span></button>';
    }
    h+='</div>';
  }
  h+='<p class="tiny muted">Der Einstand enthält erfasste Kaufgebühren; realisierte Ergebnisse und Nettoerlöse berücksichtigen Verkaufsgebühren. Spread, Steuern und Fremdwährungskosten sind nur berücksichtigt, wenn sie als Gebühr erfasst wurden.</p><p class="tiny muted">Kurse: zeitgestempelte Pilotbalken oder verzögerte Tagesschlusskurse; keine garantierte Echtzeit. EUR-Umrechnung: EZB-Referenzkurs, kein handelbarer Bankenkurs. Der Depotwert berücksichtigt nur erfasste Simulationstransaktionen. Ohne historische EUR-Wechselkurse wird keine erfundene Gesamtdepotkurve gezeichnet.</p>'+
    '<div class="actions"><button type="button" class="secondary" data-tab-target="trades">Käufe und Verkäufe ansehen</button></div></section>';
  if(depotSelectedId)h+=depotDetail(depotSelectedId);
  return h;
}
function depotDetail(id){
  const s=stocks().find(x=>x.id===id);if(!s)return '';
  const p=depotPosition(s),item=p.market?.item||(typeof unityMarketItem==='function'?unityMarketItem(s.isin):null);
  let h='<section class="panel depot-detail" id="depot-detail"><div class="depot-title"><h2>'+esc(s.name)+' · Depotdetails</h2><button type="button" class="secondary" id="depot-close">Schließen</button></div>'+
    '<div class="depot-totals"><div><small>Stückzahl</small><strong>'+number(p.qty,4)+'</strong></div><div><small>Offener Einstand</small><strong>'+depotMoney(p.cost)+'</strong></div><div><small>Marktwert</small><strong>'+depotMoney(p.value)+'</strong></div><div><small>Realisierte Gewinne</small><strong>'+depotMoney(p.realized)+'</strong></div></div>';
  if(item)h+=unityChartPanel(item);else h+='<p class="muted">Kein historischer Börsenkurs verfügbar. Der Kursverlauf wird nicht geschätzt.</p>';
  h+='<h3>Käufe und Verkäufe</h3>'+depotTradeHistory(id);
  h+='<p class="tiny muted">Die Kurve zeigt den Börsenkurs der Aktie, nicht die Entwicklung deines persönlichen Depotwerts. Käufe und Verkäufe werden unten separat aufgeführt.</p><div class="actions"><button type="button" class="danger" data-depot-reset-position="'+esc(s.id)+'">Diese Position auf null setzen</button></div><p class="tiny muted">Die zugehörigen Testkäufe und -verkäufe werden nicht gelöscht, sondern als archivierter Testverlauf erhalten. '+esc(s.name)+' bleibt in deiner Aktienauswahl.</p></section>';
  return h;
}
function depotTradeHistory(id=null){
  const ts=[...cache.transactions].filter(t=>(!id||t.instrumentId===id)&&(t.type==='BUY'||t.type==='SELL')).sort((a,b)=>b.executedAt.localeCompare(a.executedAt));
  if(!ts.length)return '<p class="muted">Noch keine Käufe oder Verkäufe erfasst.</p>';
  let h='<div class="depot-history">';
  let lastDate='';
  for(const t of ts){
    const date=t.executedAt?.slice(0,10)||'unbekannt',s=cache.instruments.find(x=>x.id===t.instrumentId);
    if(date!==lastDate){h+='<div class="depot-history-date">'+esc(date)+'</div>';lastDate=date}
    const sell=t.type==='SELL',amount=Number(t.amount)*Number(t.fx),fee=Number(t.fee)||0,net=amount+(sell?-fee:fee);
    h+='<div class="depot-history-row"><span class="depot-history-icon '+(sell?'sell':'buy')+'">'+(sell?'−':'+')+'</span>'+
      '<span class="depot-history-desc"><b>'+esc(s?.name||'Unbekannt')+'</b><small>'+esc(sell?'Verkauf':'Kauf')+' · '+number(t.quantity,4)+' Stück · '+number(t.price,2)+' '+esc(s?.currency||'')+' · Gebühr '+depotMoney(fee)+'</small>'+(t.note?'<small>'+esc(t.note)+'</small>':'')+(t.decisionSnapshot?'<small class="depot-decision-at-trade">UNITY-Befund bei Testhandel: '+esc(t.decisionSnapshot.action)+' · Technikindex '+(Number.isFinite(t.decisionSnapshot.technicalIndex)?t.decisionSnapshot.technicalIndex+'/100':'nicht verfügbar')+' · Kursdaten '+esc(t.decisionSnapshot.quoteDate||'nicht verfügbar')+'</small>':'')+'</span>'+
      '<span class="depot-history-amount">'+(sell?'+':'−')+depotMoney(net)+(t.voidedAt?'<small>'+(t.voidReason==='DEPOT_RESET_ARCHIVE'?'Archiviert im Test-Reset':'Storniert')+'</small>':'')+'</span></div>';
  }
  return h+'</div>';
}
function depotSellForm(){
  const pos=depotPositions();
  if(!pos.length)return '<div class="panel"><h2>Simulierter Verkauf</h2><p>Für einen Verkauf muss zunächst eine simulierte Position vorhanden sein.</p></div>';
  return '<div class="panel"><h2>Simulierten Verkauf erfassen</h2><p class="tiny muted">Nur Stückzahl und Aktie auswählen. Referenzkurs und EUR-Umrechnung werden automatisch geladen und vor dem Speichern bestätigt. Keine echte Order.</p>'+
    '<form id="sell-form"><label>Aktie<select name="instrumentId" required>'+pos.map(p=>'<option value="'+esc(p.s.id)+'">'+esc(p.s.name)+' · '+number(p.qty,4)+' Stück verfügbar</option>').join('')+'</select></label>'+
    '<label>Stückzahl<input type="number" name="quantity" step="any" min="0.000001" required></label>'+
    '<label class="full">Notiz (optional)<textarea name="note" maxlength="1000"></textarea></label>'+
    '<button class="primary" type="submit">Testverkauf prüfen</button></form></div>';
}

async function depotArchiveTransactions(predicate,label){
  const records=(cache.transactions||[]).filter(t=>!t.voidedAt&&predicate(t));
  if(!records.length){alert('Für '+label+' gibt es keine aktiven Testbuchungen.');return false}
  const noun=records.length===1?'Testbuchung':'Testbuchungen';
  if(!confirm(label+': '+records.length+' '+noun+' werden aus dem aktiven Testdepot entfernt und als archivierter Testverlauf erhalten. Aktienliste, Kurse, Analysen und Entscheidungsschnappschüsse bleiben unverändert. Fortfahren?'))return false;
  const archivedAt=new Date().toISOString(),batchId='depot-reset-'+id();
  for(const record of records)await put('transactions',{...record,voidedAt:archivedAt,voidReason:'DEPOT_RESET_ARCHIVE',resetBatchId:batchId});
  await audit('DEPOT_RESET_ARCHIVE',batchId,label+' · '+records.length+' '+noun+' archiviert');
  await refresh();
  alert(label+' wurde auf null gesetzt. Der frühere Testverlauf ist archiviert und bleibt in Sicherungen erhalten.');
  return true;
}
async function depotResetPosition(instrumentId){
  const s=stocks().find(x=>x.id===instrumentId);
  if(!s)throw Error('Aktie nicht gefunden.');
  const done=await depotArchiveTransactions(t=>t.instrumentId===instrumentId&&(t.type==='BUY'||t.type==='SELL'),'Position '+s.name);
  if(done)depotSelectedId='';
}
async function depotResetAll(){
  const types=new Set(['BUY','SELL','DEPOSIT','WITHDRAW']);
  const done=await depotArchiveTransactions(t=>types.has(t.type),'Aktives Simulationsdepot');
  if(done)depotSelectedId='';
}

document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.depotRange){depotRange=b.dataset.depotRange;render();return}
  if(b.dataset.depotOpen){depotSelectedId=b.dataset.depotOpen;render();document.getElementById('depot-detail')?.scrollIntoView({behavior:'smooth',block:'start'})}
  if(b.id==='depot-close'){depotSelectedId='';render()}
  if(b.dataset.depotResetPosition){depotResetPosition(b.dataset.depotResetPosition).catch(err=>alert(err.message||String(err)));return}
  if(b.id==='depot-reset-all'){depotResetAll().catch(err=>alert(err.message||String(err)));return}
  if(b.dataset.tabTarget){activeTab=b.dataset.tabTarget;render();document.getElementById('app')?.scrollIntoView({block:'start'})}
});
document.addEventListener('submit',async e=>{
  if(!['sell-form','capital-form','deposit-form'].includes(e.target.id))return;
  e.preventDefault();
  try{
    const d=Object.fromEntries(new FormData(e.target));
    if(e.target.id==='capital-form'){await depotSaveCapital(d.capital);return}if(e.target.id==='deposit-form'){await depotAddCash(d.amount,d.note);return}
    const saved=await unityHomeSaveTrade({...d,type:'SELL'});
    if(saved){depotSelectedId=d.instrumentId;render()}
  }catch(err){alert(err.message||String(err))}
});
