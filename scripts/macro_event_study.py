"""Versioned public macro event study. No forecasts invented; no user data.
Capture expectations before release, official actuals separately, and strictly
dated observed prices. Observational changes are NOT causal or capital flows."""
import datetime as dt
import math
import re
from fractions import Fraction
from email.utils import parsedate_to_datetime
import xml.etree.ElementTree as ET
from urllib.parse import urljoin,urlparse
from urllib.request import Request,urlopen
from html.parser import HTMLParser
from pathlib import Path
import json

UTC=dt.timezone.utc
ROOT=Path(__file__).resolve().parents[1]
ECB_LIST="https://www.ecb.europa.eu/press/govcdec/mopo/html/index.en.html"
ALLOWED={"www.federalreserve.gov","www.ecb.europa.eu","www.bls.gov"}
METRICS={"fedUpper","fedLower","ecbDeposit","cpiMoM","coreCpiMoM","unemployment","payrolls"}
def stamp(t):return t.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00","Z")
def instant(s):
    try:
        x=dt.datetime.fromisoformat(str(s).replace("Z","+00:00"))
        return x.astimezone(UTC) if x.tzinfo else None
    except (ValueError,TypeError):return None
def number(x):return isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x)
def read_json(path):
    try:return json.loads(path.read_text(encoding="utf-8"))
    except (OSError,ValueError):return {}
class Text(HTMLParser):
    def __init__(self):super().__init__(convert_charrefs=True);self.parts=[];self.skip=0;self.links=[]
    def handle_starttag(self,tag,attrs):
        if tag in ("script","style"):self.skip+=1
        if tag=="a" and not self.skip:self.links.append(dict(attrs).get("href",""))
        self.parts.append(" ")
    def handle_endtag(self,tag):
        if tag in ("script","style"):self.skip=max(0,self.skip-1)
        self.parts.append(" ")
    def handle_data(self,data):
        if not self.skip:self.parts.append(data)
def document(raw):
    p=Text();p.feed(raw);return re.sub(r"\s+"," ","".join(p.parts)).strip(),p.links
def fetch(url):
    if urlparse(url).scheme!="https" or urlparse(url).hostname not in ALLOWED:raise ValueError("unapproved official source")
    req=Request(url,headers={"User-Agent":"UNITY-Lab public economic research","Accept":"text/html, application/rss+xml, application/xml, text/xml"})
    with urlopen(req,timeout=18) as r:
        if r.status!=200 or urlparse(r.geturl()).hostname not in ALLOWED:raise ValueError("unexpected source")
        return r.read(5_000_000).decode("utf-8","replace")
def metric_for(e):
    i=e["id"]
    if i.startswith("fed-") and e.get("kind")=="rate":return "fed"
    if i.startswith("ecb-") and e.get("kind")=="rate":return "ecb"
    if i.startswith("bls-cpi-"):return "cpi"
    if i.startswith("bls-jobs-"):return "jobs"
    return None
def date_text(day):return day.strftime("%B")+" "+str(day.day)+", "+str(day.year)
def parse_rate(s):
    s=s.strip().replace("–","-").replace("−","-")
    if "-" in s:
        a,b=s.split("-",1);return float(a)+float(Fraction(b))
    if "/" in s:return float(Fraction(s))
    return float(s)
def parse_fed(text,day):
    if date_text(day) not in text or "Federal Reserve issues FOMC statement" not in text:raise ValueError("release identity")
    # Match the decision clause, not dissent or future guidance.
    r=re.search(r"The Committee decided to (?:maintain|raise|lower|reduce|increase) the target range for the federal funds rate (?:by [^.;]{1,60}? )?(?:at|to)\s+(\d+(?:\.\d+|[-–]\d/\d)?|\d/\d)\s+to\s+(\d+(?:\.\d+|[-–]\d/\d)?|\d/\d)\s+percent",text,re.I)
    if not r:raise ValueError("decision range not found")
    lo,hi=map(parse_rate,r.groups())
    if not 0<=lo<=hi<=25 or hi-lo>1:raise ValueError("implausible range")
    return {"fedLower":lo,"fedUpper":hi}
def parse_ecb(text,day):
    if day.strftime("%d %B %Y").lstrip("0") not in text or "Monetary policy decisions" not in text:raise ValueError("release identity")
    m=re.search(r"interest rates on the deposit facility,\s*the main refinancing operations and the marginal lending facility.{0,150}?\bat\s+(-?\d+(?:\.\d+)?)\s*%,\s*(-?\d+(?:\.\d+)?)\s*%\s*and\s*(-?\d+(?:\.\d+)?)\s*%\s*respectively",text,re.I)
    if not m:raise ValueError("deposit rate not found")
    a,b,c=map(float,m.groups())
    if not -5<=a<=b<=c<=25:raise ValueError("implausible ECB rates")
    return {"ecbDeposit":a}
def signed(verb,val):
    return -abs(float(val)) if verb.lower() in ("decreased","fell","declined","dropped") else abs(float(val))
def parse_cpi(text,day):
    if date_text(day) not in text or "Consumer Price Index" not in text:raise ValueError("release identity")
    # The first paragraph is the current release, not the table of revisions.
    m=re.search(r"The Consumer Price Index for All Urban Consumers\s*\(CPI-U\)\s+(.*?)(?:the U\.S\. Bureau of Labor Statistics reported today)",text,re.I)
    if not m or len(m[1])>500:raise ValueError("headline not found")
    head=m[1];month=(day.replace(day=1)-dt.timedelta(days=1)).strftime("%B")
    if month not in head:raise ValueError("unexpected reference month")
    values={}
    p=re.search(r"^(increased|rose|decreased|fell|declined|dropped)\s+(\d+(?:\.\d+)?)\s+percent on a seasonally adjusted basis in "+month,head,re.I)
    if p:values["cpiMoM"]=signed(*p.groups())
    elif re.match(r"^(?:was unchanged|changed little|was flat)\s+(?:on a seasonally adjusted basis\s+)?in "+month,head,re.I):
        if "changed little" not in head.lower():values["cpiMoM"]=0.0
    start=m.end(); core=re.search(r"The index for all items less food and energy\s+(rose|increased|fell|decreased|declined|dropped)\s+(\d+(?:\.\d+)?)\s+percent in "+month,text[start:start+2200],re.I)
    if core:values["coreCpiMoM"]=signed(*core.groups())
    else:
        if re.search(r"The index for all items less food and energy was unchanged in "+month,text[start:start+2200],re.I):values["coreCpiMoM"]=0.0
    if not values or any(abs(v)>10 for v in values.values()):raise ValueError("CPI numbers not verified")
    return values
def parse_jobs(text,day):
    if date_text(day) not in text or "THE EMPLOYMENT SITUATION" not in text.upper():raise ValueError("release identity")
    month=(day.replace(day=1)-dt.timedelta(days=1)).strftime("%B")
    m=re.search(r"Total nonfarm payroll employment.{0,170}?\bin "+month+r"\b.{0,200}?the U\.S\. Bureau of Labor Statistics reported today",text,re.I)
    if not m:raise ValueError("jobs headline not found")
    head=m[0];out={}
    u=re.search(r"unemployment rate.{0,50}?\b(?:at|to|of)\s+(\d+(?:\.\d+)?) percent",head,re.I)
    if u and 0<=float(u[1])<=35:out["unemployment"]=float(u[1])
    p=re.search(r"payroll employment\s+(?:was essentially unchanged in "+month+r"\s*\(([+-]?\d[\d,]*)\)|(?:increased|rose|edged up) by (\d[\d,]*)|(?:decreased|fell|declined|edged down) by (\d[\d,]*))",head,re.I)
    if p:
        v=int(next(x for x in p.groups() if x is not None).replace(",",""));out["payrolls"]=-v if p[3] else v
    if not out:raise ValueError("jobs figures not verified")
    return out

def rss_links(raw):
    root=ET.fromstring(raw)
    return [x.text.strip() for x in root.iter() if x.tag.split("}")[-1]=="link" and x.text and x.text.strip()]
def ecb_urls(day,source,fetcher):
    code=day.strftime("%y%m%d")
    pattern=r"^https://www\.ecb\.europa\.eu/press/pr/date/"+str(day.year)+r"/html/ecb\.mp"+code+r"~[a-z0-9]+\.en\.html$"
    if re.fullmatch(pattern,source or ""):yield source
    for page in ("https://www.ecb.europa.eu/press/press_conference/html/index.en.html?date="+day.isoformat(),
                 "https://www.ecb.europa.eu/rss/press.html",ECB_LIST):
        try:
            raw=fetcher(page)
            links=rss_links(raw) if "/rss/" in page else document(raw)[1]
            candidates=sorted({urljoin(page,h) for h in links if re.fullmatch(pattern,urljoin(page,h))})
            if len(candidates)==1:yield candidates[0]
        except Exception:continue
def bls_rss(kind,day,fetcher):
    url="https://www.bls.gov/feed/"+("cpi" if kind=="cpi" else "empsit")+".rss"
    root=ET.fromstring(fetcher(url))
    expected="Consumer Price Index" if kind=="cpi" else "Employment Situation"
    for item in root.iter("item"):
        try:pub=parsedate_to_datetime(item.findtext("pubDate",""))
        except (ValueError,TypeError):continue
        if pub.tzinfo is None or pub.astimezone(UTC).date()!=day:continue
        title=item.findtext("title","")
        if expected.lower() not in title.lower():continue
        desc=document(item.findtext("description",""))[0]
        # Date and release identity from this exact official RSS item.
        parser=parse_cpi if kind=="cpi" else parse_jobs
        return url,parser(date_text(day)+" "+title+" "+desc,day)
    raise ValueError("No matching official RSS release")
def actual(e,now,fetcher):
    kind=metric_for(e);at=instant(e["at"])
    if not kind or not at or now<at:return None
    day=at.date();errors=[]
    if kind=="fed":
        urls=["https://www.federalreserve.gov/newsevents/pressreleases/monetary"+day.strftime("%Y%m%d")+"a.htm"];parser=parse_fed
    elif kind=="ecb":
        urls=ecb_urls(day,e.get("source",""),fetcher);parser=parse_ecb
    else:
        stem="cpi" if kind=="cpi" else "empsit"
        urls=["https://www.bls.gov/news.release/archives/"+stem+"_"+day.strftime("%m%d%Y")+".htm",
              "https://www.bls.gov/news.release/"+stem+".nr0.htm"]
        parser=parse_cpi if kind=="cpi" else parse_jobs
    def result(url,vals):
        return {"observedAt":stamp(now),"source":url,"releaseDay":day.isoformat(),"metrics":vals,"kind":"official-release-observed","scheduledAt":e["at"]}
    seen=set()
    for url in urls:
        if url in seen:continue
        seen.add(url)
        try:
            text,_=document(fetcher(url))
            # Current-summary page must identify the embargo date BEFORE the
            # headline. Otherwise a mention of an upcoming release is unsafe.
            if url.endswith(".nr0.htm"):
                pre=text.split("The Consumer Price Index for All Urban Consumers" if kind=="cpi" else "Total nonfarm payroll employment",1)[0]
                if date_text(day) not in pre:raise ValueError("Summary is not the scheduled release")
            return result(url,parser(text,day))
        except Exception as exc:errors.append(str(exc)[:65])
    if kind in ("cpi","jobs"):
        try:
            url,vals=bls_rss(kind,day,fetcher);return result(url,vals)
        except Exception as exc:errors.append(str(exc)[:65])
    raise ValueError("; ".join(errors)[:160] or "No exact-date official release found")

BLS_API="https://api.bls.gov/publicAPI/v1/timeseries/data/"
BLS_SERIES={"cpiMoM":"CUSR0000SA0","coreCpiMoM":"CUSR0000SA0L1E","unemployment":"LNS14000000","payrolls":"CES0000000001"}
def fetch_series():
    req=Request(BLS_API,data=json.dumps({"seriesid":list(BLS_SERIES.values())}).encode("utf-8"),headers={"Content-Type":"application/json","Accept":"application/json","User-Agent":"UNITY-Lab public economic research"},method="POST")
    with urlopen(req,timeout=18) as r:
        if r.status!=200 or urlparse(r.geturl()).hostname!="api.bls.gov":raise ValueError("BLS API source")
        data=json.load(r)
    if data.get("status")!="REQUEST_SUCCEEDED":raise ValueError("BLS API unavailable")
    return data
def series_crosscheck(e,now,payload):
    # Raw official time series are revisable. This is a separate calculation,
    # NEVER the initial news release and never used for surprise or a risk cap.
    at=instant(e["at"]);kind=metric_for(e)
    if not at or now<at or kind not in ("cpi","jobs") or payload.get("status")!="REQUEST_SUCCEEDED":return None
    period=at.date().replace(day=1)-dt.timedelta(days=1)
    prior=period.replace(day=1)-dt.timedelta(days=1)
    results=payload.get("Results",{})
    if isinstance(results,list):results=results[0] if len(results)==1 else {}
    series=results.get("series",[]) if isinstance(results,dict) else []
    def observation(s,d):
        rows=[r for r in s.get("data",[]) if r.get("year")==str(d.year) and r.get("period")==f"M{d.month:02d}"]
        if len(rows)!=1:return None
        try:v=float(rows[0]["value"])
        except (ValueError,TypeError,KeyError):return None
        return v if math.isfinite(v) and v>0 else None
    out={}
    for metric,sid in BLS_SERIES.items():
        if (kind=="cpi")!=(metric in ("cpiMoM","coreCpiMoM")):continue
        found=[s for s in series if s.get("seriesID")==sid]
        if len(found)!=1:continue
        a,b=observation(found[0],period),observation(found[0],prior)
        if a is None:continue
        if metric=="unemployment":
            if a<=35:out[metric]=a
        elif b is not None:
            v=(a/b-1)*100 if kind=="cpi" else (a-b)*1000
            if abs(v)<=(10 if kind=="cpi" else 2e6):out[metric]=round(v,1 if kind=="cpi" else 0)
    if not out:return None
    return {"observedAt":stamp(now),"referenceMonth":period.strftime("%Y-%m"),"metrics":out,"source":BLS_API,"kind":"official-revisable-series-calculation","initialRelease":False}
def seed_events():
    # Historical official releases only, not a reconstruction of past trading decisions.
    return [
     {"id":"fed-2026-10-28","label":"Fed · Zinsentscheidung","at":"2026-10-28T18:00:00Z","end":"2026-10-28T20:00:00Z","scope":"global","kind":"rate","source":"https://www.federalreserve.gov/newsevents/pressreleases/monetary20261028a.htm"},
     {"id":"ecb-2026-10-29","label":"EZB · Zinsentscheidung","at":"2026-10-29T13:15:00Z","end":"2026-10-29T15:15:00Z","scope":"global","kind":"rate","source":"https://www.ecb.europa.eu/press/pr/date/2026/html/ecb.mp261029~9a493adf17.en.html"},
     {"id":"bls-cpi-2026-11-10","label":"US-Verbraucherpreise (CPI)","at":"2026-11-10T13:30:00Z","end":"2026-11-10T14:30:00Z","scope":"global","kind":"release","source":"https://www.bls.gov/news.release/archives/cpi_11102026.htm"},
     {"id":"bls-jobs-2026-12-04","label":"US-Arbeitsmarktbericht","at":"2026-12-04T13:30:00Z","end":"2026-12-04T14:30:00Z","scope":"global","kind":"release","source":"https://www.bls.gov/news.release/archives/empsit_12042026.htm"}]
def freeze_expectations(e,old,registry,now):
    if old:return old # immutable after first prospective capture
    at=instant(e["at"])
    if not at or now>=at:return []
    out=[]
    for r in registry.get("items",{}).get(e["id"],[]):
        try: pub=dt.datetime.combine(dt.date.fromisoformat(r["publishedDay"]),dt.time(23,59,59),UTC)
        except (ValueError,KeyError,TypeError):continue
        if pub>=at or pub>now or r.get("metric") not in METRICS or r.get("unit")!="percent" or not number(r.get("value")):continue
        if urlparse(r.get("source","")).hostname not in {"www.reuters.com","www.usbank.com"}:continue
        if r.get("kind") not in {"economist-survey","survey-reported-by-bank"}:continue
        out.append({**r,"frozenAt":stamp(now),"scheduledAt":e["at"]})
    return out
def surprise(e,expected,observed):
    if not observed:return []
    at=instant(e["at"]);seen=instant(observed.get("observedAt"))
    if not at or not seen or seen<at or observed.get("scheduledAt")!=e["at"]:return []
    out=[]
    for x in expected:
        t=instant(x.get("frozenAt"));v=observed.get("metrics",{}).get(x.get("metric"))
        if t and t<at and x.get("scheduledAt")==e["at"] and x.get("unit")=="percent" and number(v) and number(x.get("value")):
            out.append({"metric":x["metric"],"actual":v,"expected":x["value"],"deltaPP":round(v-x["value"],4),"deltaBps":round((v-x["value"])*100,2),"expectedSource":x["source"]})
    return out
def daily_reaction(e,market,fx,now):
    # Exclude event day completely for heterogeneous exchange close times.
    # This is a multi-session change, not isolated causal event impact.
    at=instant(e["at"]);end=instant(e["end"])
    if not at or not end or now<end:return {}
    day=at.date();last=end.date()
    out={}
    for key,r in market.get("items",{}).items():
        if r.get("isin")!=key or r.get("dynamicExperimental") or r.get("completedSessionOnly") is not True or key in (market.get("errors") or {}):continue
        if r.get("currency") not in {"EUR","USD","CHF"} or not r.get("exchange"):continue
        before=[];after=[]
        try:
            for p in r.get("points",[]):
                d=dt.date.fromisoformat(p["date"]);v=p["close"]
                if not number(v) or v<=0:raise ValueError("price")
                if 0<(day-d).days<=5:before.append((d,v))
                if 0<(d-last).days<=5 and d<now.date():after.append((d,v))
            if not before or not after:continue
            a=max(before);b=min(after)
            if a[0]>=b[0]:continue
            change=(b[1]/a[1]-1)*100
            out[key]={"from":a[0].isoformat(),"to":b[0].isoformat(),"before":a[1],"after":b[1],"currency":r["currency"],"exchange":r["exchange"],"returnPct":round(change,4),"scope":"prior close to first later-date close; other events may intervene","source":r.get("source","Unofficial daily price series")}
        except (ValueError,KeyError,TypeError):continue
    return out
def fx_reaction(e,fx,now):
    at=instant(e["at"]);end=instant(e["end"])
    if not at or not end or now<end or fx.get("sourceUrl")!="https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml":return None
    days=fx.get("days",{});before=[];after=[]
    for d,rows in days.items():
        try:
            day=dt.date.fromisoformat(d);v=rows.get("USD")
            if not number(v) or v<=0:continue
            if 0<(at.date()-day).days<=5:before.append((day,v))
            if 0<(day-end.date()).days<=5 and day<now.date():after.append((day,v))
        except (ValueError,TypeError):continue
    if not before or not after:return None
    a=max(before);b=min(after)
    return {"from":a[0].isoformat(),"to":b[0].isoformat(),"before":a[1],"after":b[1],"returnPct":round((b[1]/a[1]-1)*100,4),"unit":"EUR per USD","source":fx["sourceUrl"]}
def build_study(now,events,previous,registry,market,fx,fetcher=fetch,series_fetcher=fetch_series):
    old=previous.get("items",{});all_events={e["id"]:e for e in seed_events()}
    for key,r in old.items():
        if isinstance(r,dict) and isinstance(r.get("event"),dict):all_events[key]=r["event"]
    for e in events:
        if metric_for(e):all_events[e["id"]]=e
    items={};series_payload=None;series_attempted=False
    for key,e in sorted(all_events.items(),key=lambda x:x[1]["at"]):
        at=instant(e["at"])
        if not at or (now-at).days< -400:continue
        if (now-at).days>400:
            if key in old:items[key]=old[key]
            continue
        prior=old.get(key,{})
        expected=freeze_expectations(e,prior.get("expectations"),registry,now)
        # Re-read official releases only in the first week, or on first archive import.
        # Keep first observed outcome immutable; corrections are separate, not overwritten.
        observed=prior.get("actual");err=None
        if not observed and now>=at and ((now-at).days<=7 or ((now-at).days<=60 and key in {x["id"] for x in seed_events()})):
            try:observed=actual(e,now,fetcher)
            except Exception as exc:err=str(exc)[:160]
        elif not observed and now>=at:err=prior.get("sourceError","No verified result")
        check=prior.get("seriesCrossCheck")
        if not observed and not check and metric_for(e) in ("cpi","jobs") and now>=at and ((now-at).days<=7 or key in {x["id"] for x in seed_events()} and (now-at).days<=60):
            if not series_attempted:
                series_attempted=True
                try:series_payload=series_fetcher()
                except Exception:series_payload={}
            check=series_crosscheck(e,now,series_payload or {})
        reaction=prior.get("dailyReaction") or daily_reaction(e,market,fx,now)
        # Extend missing securities later without overwriting existing observations.
        if now>=at and (now-at).days<=8:reaction={**daily_reaction(e,market,fx,now),**reaction}
        currency=prior.get("fxReaction") or fx_reaction(e,fx,now)
        items[key]={"event":e,"expectations":expected,"actual":observed,"surprises":surprise(e,expected,observed),
                    "dailyReaction":reaction,"fxReaction":currency,"seriesCrossCheck":check,"sourceError":err,"tradeApproved":False}
    return {"schemaVersion":1,"generatedAt":stamp(now),"coverage":"partial","scope":"Fed, ECB, CPI and US jobs first observed releases; frozen dated expectations; noncausal price observation; no private data","items":items}
