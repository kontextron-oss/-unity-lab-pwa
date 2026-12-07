#!/usr/bin/env python3
"""Public-data-only economic calendar and source heartbeat. No private accounts."""
import calendar
import datetime as dt
import html
import json
import math
import re
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo
from html.parser import HTMLParser
from macro_event_study import build_study,read_json

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/public-intelligence.json"
UTC = dt.timezone.utc
FED = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"
ECB = "https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html"
BLS = "https://www.bls.gov/schedule/"
MONTHS = {name.lower(): i for i, name in enumerate(calendar.month_name) if i}
MONTH_RE = "|".join(calendar.month_name[1:])
def stamp(t):
    return t.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00","Z")
def load(path):
    try: return json.loads(path.read_text(encoding="utf-8"))
    except (OSError,ValueError): return {}
class Plain(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True); self.parts=[]; self.ignore=0
    def handle_starttag(self,tag,attrs):
        if tag in ("script","style"): self.ignore+=1
        self.parts.append(" ")
    def handle_endtag(self,tag):
        if tag in ("script","style"): self.ignore=max(0,self.ignore-1)
        self.parts.append(" ")
    def handle_data(self,data):
        if not self.ignore: self.parts.append(data)
def plain(raw):
    p=Plain();p.feed(raw);return re.sub(r"\s+"," ",html.unescape("".join(p.parts))).strip()
def fetch(url):
    req=Request(url,headers={"User-Agent":"UNITY-Lab public economic data monitor contact@kontextron.de","Accept":"text/html"})
    with urlopen(req,timeout=25) as r:
        if r.status!=200: raise ValueError("HTTP "+str(r.status))
        return plain(r.read(4_000_000).decode("utf-8","replace"))
def event(key,label,day,hour,minute,zone,duration,url,kind="release",tentative=False):
    at=dt.datetime.combine(day,dt.time(hour,minute),ZoneInfo(zone))
    return {"id":key+"-"+day.isoformat(),"label":label,"at":stamp(at),"end":stamp(at+dt.timedelta(minutes=duration)),
            "scope":"global","source":url,"kind":kind,"tentative":tentative}
def parse_fed(text,today):
    sections=list(re.finditer(r"\b(20\d{2}) FOMC Meetings\b",text))
    out=[]
    for i,m in enumerate(sections):
        year=int(m.group(1))
        if year not in (today.year,today.year+1): continue
        chunk=text[m.end():sections[i+1].start() if i+1<len(sections) else len(text)]
        rows=list(re.finditer(r"\b("+MONTH_RE+r")(?:/("+MONTH_RE+r"))?\s+(\d{1,2})\s*[-–]\s*(\d{1,2})\*?",chunk,re.I))
        for j,r in enumerate(rows):
            day=dt.date(year,MONTHS[(r.group(2) or r.group(1)).lower()],int(r.group(4)))
            rest=chunk[r.end():rows[j+1].start() if j+1<len(rows) else min(len(chunk),r.end()+150)]
            strategy=bool(re.match(r"\s*Monetary Policy Strategy Meeting\b",rest,re.I))
            if day<today-dt.timedelta(days=2): continue
            label="Fed · Strategie-Sitzung (kein regulärer Zinsentscheid)" if strategy else "Fed · Zinsentscheidung / Pressekonferenz"
            out.append(event("fed",label,day,14,0,"America/New_York",120,FED,"strategy" if strategy else "rate",True))
    if not out: raise ValueError("no future FOMC meeting parsed")
    return out
def parse_ecb(text,today):
    out=[]
    for m in re.finditer(r"(\d{2}/\d{2}/20\d{2})\s+Governing Council of the ECB:\s+monetary policy meeting[^0-9]{0,130}\(Day 2\)[^0-9]{0,65}press conference",text,re.I):
        day=dt.datetime.strptime(m.group(1),"%d/%m/%Y").date()
        if today-dt.timedelta(days=2)<=day<=today+dt.timedelta(days=400):
            out.append(event("ecb","EZB · Zinsentscheidung / Pressekonferenz",day,14,15,"Europe/Berlin",120,ECB,"rate"))
    if not out: raise ValueError("no ECB policy decision parsed")
    return out
BLS_KINDS={"Consumer Price Index":"US-Verbraucherpreise (CPI)","Producer Price Index":"US-Erzeugerpreise (PPI)",
           "Employment Situation":"US-Arbeitsmarktbericht","Job Openings and Labor Turnover Survey":"US-Stellenangebote (JOLTS)"}
def parse_bls(text,url,today):
    rows=re.finditer(r"\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+("+MONTH_RE+r")\s+(\d{1,2}),?\s+(20\d{2})\s+(\d{1,2}):(\d{2})\s*(AM|PM)\s+("+ "|".join(BLS_KINDS)+r")\b",text,re.I)
    out=[]
    for m in rows:
        day=dt.date(int(m.group(3)),MONTHS[m.group(1).lower()],int(m.group(2)))
        if day<today-dt.timedelta(days=2): continue
        hour=int(m.group(4))%12+(12 if m.group(6).upper()=="PM" else 0)
        kind=next(k for k in BLS_KINDS if k.lower()==m.group(7).lower())
        out.append(event("bls-"+{"Consumer Price Index":"cpi","Producer Price Index":"ppi","Employment Situation":"jobs","Job Openings and Labor Turnover Survey":"jolts"}[kind],BLS_KINDS[kind],day,hour,int(m.group(5)),"America/New_York",60,url))
    return out
def month_url(day):
    return f"{BLS}{day.year}/{day.month:02d}_sched_list.htm"
def public_status(now):
    out={}
    for name,file,hours in (("market","market.json",96),("intraday","intraday.json",96),("fx","fx.json",120),
                            ("issuer-calendar","issuer-calendar.json",96),("research","research.json",192),
                            ("fundamentals","fundamentals.json",840),("sec-fundamentals","sec-fundamentals.json",840),
                            ("fundamental-history","fundamental-history.json",240)):
        doc=load(ROOT/"data"/file); generated=doc.get("generatedAt") or doc.get("referenceDate")
        try:
            age=(now-dt.datetime.fromisoformat(generated.replace("Z","+00:00"))).total_seconds()/3600
            status="recent" if 0<=age<=hours else "stale"
        except (ValueError,TypeError,AttributeError): status="missing"
        items=doc.get("items") or {}
        bad=sum(1 for v in items.values() if isinstance(v,dict) and v.get("status") in ("source-unavailable","stale-previous","filing-stale","no-confirmed-future-earnings")) if isinstance(items,dict) else 0
        out[name]={"generatedAt":generated,"status":status,"items":len(items),"flagged":bad,
                   "failedSymbols":doc.get("failedSymbols"),"scope":"snapshot age, not live quote certification"}
    return out
def business_age(day,today):
    try: start=dt.date.fromisoformat(day)
    except (ValueError,TypeError):return 999
    days=(today-start).days
    if not 0<=days<=366:return 999
    return sum((start+dt.timedelta(days=i)).weekday()<5 for i in range(1,days+1))

def scan_market(now,doc):
    """Same public universe, only a technical prefilter; never a trade signal."""
    result={"scope":"public price-only prefilter, no private holdings, no fundamental approval",
            "sourceGeneratedAt":doc.get("generatedAt"),"valid":0,"staleOrInvalid":0,"up":0,"down":0,"neutral":0,"items":{}}
    for key,item in (doc.get("items") or {}).items():
        try:
            if key!=(item.get("isin") or item.get("marketKey")) or not item.get("currency") or not item.get("exchange") or item.get("dynamicExperimental"):raise ValueError("identity")
            if key in (doc.get("errors") or {}):raise ValueError("source error")
            if business_age(item.get("date"),now.date())>2:raise ValueError("quote stale")
            points=item.get("points",[])[-252:]
            if len(points)<200 or points[-1]["date"]!=item["date"]:raise ValueError("history")
            days=[dt.date.fromisoformat(p["date"]) for p in points]
            if any(a>=b for a,b in zip(days,days[1:])) or days[-1]>now.date():raise ValueError("date order")
            prices=[float(p["close"]) for p in points]
            if not all(math.isfinite(x) and x>0 for x in prices) or abs(prices[-1]-float(item["price"]))>.00011:raise ValueError("price")
            close=prices[-1]; ma50=sum(prices[-50:])/50;ma200=sum(prices[-200:])/200
            trend="up" if close>=ma200 and ma50>=ma200 else "down" if close<ma200 and ma50<ma200 else "neutral"
            ret=(close/prices[-21]-1)*100
            result["items"][key]={"date":item["date"],"currency":item["currency"],"exchange":item["exchange"],
                "price":close,"ma50":round(ma50,5),"ma200":round(ma200,5),"return20":round(ret,3),"trend":trend}
            result["valid"]+=1;result[trend]+=1
        except (ValueError,TypeError,KeyError,AttributeError,IndexError,OverflowError):result["staleOrInvalid"]+=1
    return result

def fx_observations(now,doc,previous):
    """ECB EUR per USD reference, preserve source dates; never infer Fed causality."""
    rows={r["date"]:r for r in previous if isinstance(r,dict) and isinstance(r.get("date"),str)}
    day=doc.get("referenceDate");usd=(doc.get("rates") or {}).get("USD")
    if doc.get("sourceUrl")=="https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml" and isinstance(usd,(int,float)) and math.isfinite(usd) and usd>0 and business_age(day,now.date())<=3:
        rows[day]={"date":day,"eurPerUsd":usd,"source":doc["sourceUrl"]}
    return [rows[k] for k in sorted(rows) if business_age(k,now.date())<40][-25:]

def build(now,previous,fetcher=fetch):
    today=now.date(); sources={}; events=[]
    old_sources=previous.get("sources",{}); old_events=previous.get("events",[])
    def collect(key,url,parse):
        try:
            rows=parse(fetcher(url))
            if not rows: raise ValueError("no relevant dates parsed")
            sources[key]={"url":url,"status":"ok","checkedAt":stamp(now),"count":len(rows)}
            events.extend({**r,"sourceKey":key,"checkedAt":stamp(now)} for r in rows)
        except Exception as exc:
            sources[key]={"url":url,"status":"unavailable","checkedAt":stamp(now),"lastSuccessAt":old_sources.get(key,{}).get("lastSuccessAt") or old_sources.get(key,{}).get("checkedAt"),"error":str(exc)[:150]}
            # Previous actual dates still warn of risk, but never certify coverage.
            events.extend({**r,"stale":True} for r in old_events if r.get("sourceKey")==key and r.get("end","")>=stamp(now-dt.timedelta(days=2)))
    collect("fed",FED,lambda t:parse_fed(t,today))
    collect("ecb",ECB,lambda t:parse_ecb(t,today))
    first=today.replace(day=1); second=(first+dt.timedelta(days=32)).replace(day=1)
    for month in (first,second):
        url=month_url(month)
        collect("bls-"+month.strftime("%Y-%m"),url,lambda t,u=url:parse_bls(t,u,today))
    # Do not overstate completeness: no other central banks, EU inflation,
    # consensus estimates, unscheduled geopolitical shocks or release interpretation.
    events=sorted({r["id"]:r for r in events}.values(),key=lambda r:r["at"])
    return {"schemaVersion":1,"generatedAt":stamp(now),"scope":"Public macro calendar pilot and snapshot heartbeat; no private data, no consensus or release-result inference",
      "coverage":"partial","sources":sources,"events":events,"health":public_status(now),
      "marketScan":scan_market(now,load(ROOT/"data/market.json")),"fxObservations":fx_observations(now,load(ROOT/"data/fx.json"),previous.get("fxObservations",[]))}
def main():
    now=dt.datetime.now(UTC)
    doc=build(now,load(OUT)); tmp=OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(doc,ensure_ascii=False,indent=2)+"\n",encoding="utf-8");tmp.replace(OUT)
    study_path=ROOT/"data/macro-event-study.json"
    study=build_study(now,doc["events"],read_json(study_path),read_json(ROOT/"data/macro-expectations.json"),read_json(ROOT/"data/market.json"),read_json(ROOT/"data/fx-history.json"))
    pending=study_path.with_suffix(".tmp")
    pending.write_text(json.dumps(study,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8");pending.replace(study_path)
    print("macro study:",len(study["items"]),"events,",sum(bool(x["actual"]) for x in study["items"].values()),"official releases,",sum(bool(x["expectations"]) for x in study["items"].values()),"frozen expectations",flush=True)
    print("public calendar:",{k:v["status"] for k,v in doc["sources"].items()},"events",len(doc["events"]))
if __name__=="__main__": main()
