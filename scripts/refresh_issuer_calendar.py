#!/usr/bin/env python3
"""Build a fail-closed calendar snapshot from official issuer IR pages.

A date is published only when the issuer page itself names a future result,
earnings or financial-report event. No market-calendar aggregation, estimate
or guidance interpretation is used. English and German issuer calendars are
parsed independently; a roadshow or AGM never becomes an earnings date.
"""
from __future__ import annotations
import datetime as dt, html, json, re
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urljoin
from urllib.parse import urlparse
from urllib.request import Request, urlopen

ROOT=Path(__file__).resolve().parents[1]
DEST=ROOT/"data"/"issuer-calendar.json"
HEADERS={"User-Agent":"UNITY-LAB-IR-Monitor/1.1 (https://github.com/kontextron-oss/-unity-lab-pwa)","Accept":"text/html,application/xhtml+xml"}
ISSUERS={
 # Each pilot includes its official annual-report landing page; registration is not metric verification.
 "MSFT":{"name":"Microsoft","url":"https://www.microsoft.com/en-us/Investor/","annualReportUrl":"https://www.microsoft.com/en-us/Investor/annual-reports.aspx"},
 "AAPL":{"name":"Apple","url":"https://investor.apple.com/investor-relations/default.aspx","annualReportUrl":"https://investor.apple.com/sec-filings/default.aspx"},
 "AMD":{"name":"AMD","url":"https://ir.amd.com/news-events/ir-calendar","annualReportUrl":"https://ir.amd.com/financial-information/sec-filings"},
 "ADBE":{"name":"Adobe","url":"https://www.adobe.com/investor-relations.html","annualReportUrl":"https://www.adobe.com/investor-relations/sec-filings.html"},
 "PWR":{"name":"Quanta Services","url":"https://investors.quantaservices.com/news-events/ir-calendar","annualReportUrl":"https://investors.quantaservices.com/financial-information/sec-filings"},
 # European pilot values: official issuer pages, deliberately not market portals.
 "ABBN":{"name":"ABB","url":"https://global.abb/group/en/investors/overview","annualReportUrl":"https://global.abb/group/en/investors/results-and-reports/annual-reports"},
 "SIE":{"name":"Siemens","url":"https://www.siemens.com/de-de/company/investor-relations/financial-calendar/","annualReportUrl":"https://www.siemens.com/de-de/company/investor-relations/annual-reports/"},
 "JEN":{"name":"Jenoptik AG","url":"https://www.jenoptik.com/investors/events","annualReportUrl":"https://www.jenoptik.com/investors/annual-report-2025"},
 "SU":{"name":"Schneider Electric","url":"https://www.se.com/ww/en/about-us/investor-relations/financial-calendar-and-events/","annualReportUrl":"https://www.se.com/ww/en/about-us/investor-relations/regulatory-information/annual-reports/"}
}
ISSUERS["ABBN"]["url"]="https://www.abb.com/global/en/company/investors/events/calendar"
ISSUERS["ABBN"]["profile"]="abb"
ISSUERS["SU"]["url"]="https://www.se.com/ww/en/about-us/investor-relations/financial-results//"
ISSUERS["SU"]["profile"]="schneider"
ISSUERS["SIE"]["url"]="https://www.siemens.com/en-us/company/investor-relations/financial-calendar/"
ISSUERS["SIE"]["profile"]="siemens"
ISSUERS["JEN"]["profile"]="jenoptik"
ISSUERS.update({
 "ENR":{"name":"Siemens Energy","url":"https://www.omterra.com/content/omterra/de/de/home/investor-relations/financial-calendar-events.html","annualReportUrl":"https://www.omterra.com/de/de/home/investor-relations.html","profile":"energy"},
 "IFX":{"name":"Infineon","url":"https://www.infineon.com/about/events","annualReportUrl":"https://www.infineon.com/about/investor/reports-presentations/financial-results","profile":"infineon"},
 "GEV":{"name":"GE Vernova","url":"https://www.gevernova.com/investors/events","annualReportUrl":"https://www.gevernova.com/investors","profile":"gev"},
 "ETN":{"name":"Eaton","url":"https://www.eaton.com/us/en-us/company/investor-relations/financial-presentations-webcasts.html","annualReportUrl":"https://www.eaton.com/us/en-us/company/investor-relations.html"},
 "VRT":{"name":"Vertiv","url":"https://investors.vertiv.com/events-presentations/events-presentations/default.aspx","annualReportUrl":"https://investors.vertiv.com/"}
})
IDENTITIES={"MSFT":"US5949181045","AAPL":"US0378331005","AMD":"US0079031078","ADBE":"US00724F1012","PWR":"US74762E1029","ABBN":"CH0012221716","SIE":"DE0007236101","JEN":"DE000A2NB601","SU":"FR0000121972","ENR":"DE000ENER6Y0","IFX":"DE0006231004","GEV":"US36828A1016","ETN":"IE00B8KQN827","VRT":"US92537N1081"}
ALLOWED={"www.microsoft.com","investor.apple.com","ir.amd.com","www.adobe.com","investors.quantaservices.com",
         "global.abb","www.siemens.com","www.jenoptik.com","www.se.com","www.abb.com","www.omterra.com","www.infineon.com","www.gevernova.com","www.eaton.com","investors.vertiv.com"}
MONTHS={m:i for i,m in enumerate(("january","february","march","april","may","june","july","august","september","october","november","december"),1)}
DATE_EN=re.compile(r"\b("+ "|".join(MONTHS) +r")\s+(\d{1,2}),\s*(20\d{2})\b",re.I)
DATE_DE=re.compile(r"\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b")
# These terms identify a financial disclosure. Conference, roadshow, AGM and
# generic investor-event dates never qualify on their own.
RESULT_TERMS=(
 "earnings","financial results","quarter results","annual results","revenues",
 "geschäftszahlen","quartalsmitteilung","quarterly statement","halbjahresbericht",
 "interim report","financial statements","preliminary results","jahresabschluss",
 "jahresergebnis","finanzergebnisse","ergebnisveröffentlichung"
)

def now():
 return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00","Z")

def text_at(url):
 if urlparse(url).hostname not in ALLOWED: raise ValueError("IR host not allowed")
 req=Request(url,headers=HEADERS)
 with urlopen(req,timeout=30) as res:
  if res.status!=200: raise ValueError("HTTP "+str(res.status))
  if urlparse(res.geturl()).hostname not in ALLOWED:raise ValueError("unexpected redirect host")
  return res.read(2_000_000).decode("utf-8","replace")


# Parse actual text, not javascript, hidden metadata or page footer. Table rows
# and headings are bounded so unrelated dates never inherit a result label.
class CalendarHTML(HTMLParser):
 def __init__(self):
  super().__init__(convert_charrefs=True);self.parts=[];self.rows=[];self.row=None;self.head=None;self.heads=[];self.ignore=0
 def handle_starttag(self,tag,attrs):
  if tag in ("script","style","footer","nav","template"): self.ignore+=1
  if self.ignore:return
  self.parts.append(" ")
  if tag=="tr": self.row=[]
  if tag in ("h2","h3"): self.head=[tag,[]]
 def handle_endtag(self,tag):
  if tag in ("script","style","footer","nav","template"): self.ignore=max(0,self.ignore-1);return
  if self.ignore:return
  self.parts.append(" ")
  if tag=="tr" and self.row is not None:
   self.rows.append(" ".join(self.row));self.row=None
  if self.head and tag==self.head[0]:
   self.heads.append((tag," ".join(self.head[1]),len("".join(self.parts))));self.head=None
 def handle_data(self,data):
  if self.ignore:return
  self.parts.append(data)
  if self.row is not None:self.row.append(data)
  if self.head is not None:self.head[1].append(data)
def normalize(text):return re.sub(r"\s+"," ",text.replace("\u200b","").replace("\xa0"," ")).strip()
DE_MONTHS={"januar":1,"februar":2,"märz":3,"april":4,"mai":5,"juni":6,"juli":7,"august":8,"september":9,"oktober":10,"november":11,"dezember":12}
DATE_MONTH_DE=re.compile(r"(?<![\d.-])(\d{1,2})\.\s+("+"|".join(DE_MONTHS)+r")\s+(20\d{2})\b",re.I)
DATE_MONTH_REVERSE=re.compile(r"\b(\d{1,2})\s+("+"|".join(MONTHS)+r")\s+(20\d{2})\b",re.I)
DATE_EN=re.compile(r"\b("+"|".join(MONTHS)+r")\s+(\d{1,2}),?\s+(20\d{2})\b",re.I)
SHORT_MONTHS={"jan":1,"feb":2,"mar":3,"apr":4,"may":5,"jun":6,"jul":7,"aug":8,"sep":9,"sept":9,"oct":10,"nov":11,"dec":12}
DATE_EN_SHORT=re.compile(r"\b("+"|".join(SHORT_MONTHS)+r")\.?\s+(\d{1,2}),?\s+(20\d{2})\b",re.I)
RESULT_RE=re.compile(r"\b(?:earnings(?: release| webcast| conference call)?|financial results|preliminary results|publication of financial statements|(?:full[- ]year|half[- ]year|annual|quarterly|[1-4](?:st|nd|rd|th) quarter) results|quarterly statement|quartalsmitteilung|geschäftszahlen|finanzergebnisse|ergebnisveröffentlichung|Q[1-4](?:\s+and\s+FY)?\s*(?:FY\s*)?20\d{2}\s+(?:results|revenues)|Q[1-4]\s+revenues|interim report)\b",re.I)
PRELIMINARY=re.compile(r"\b(?:preliminary|tentative|provisional|vorläufig|voraussichtlich|subject to change)\b|^\s*\*",re.I)
NON_RESULT=re.compile(r"\b(?:roadshow|capital markets day|investor day|annual general meeting|hauptversammlung|seminar|industrial[s]? conference|quiet period)\b",re.I)
def dated_matches(body):
 for pattern,convert in (
  (DATE_EN,lambda m:dt.date(int(m[3]),MONTHS[m[1].lower()],int(m[2]))),
  (DATE_EN_SHORT,lambda m:dt.date(int(m[3]),SHORT_MONTHS[m[1].lower()],int(m[2]))),
  (DATE_DE,lambda m:dt.date(int(m[3]),int(m[2]),int(m[1]))),
  (DATE_MONTH_DE,lambda m:dt.date(int(m[3]),DE_MONTHS[m[2].lower()],int(m[1]))),
  (DATE_MONTH_REVERSE,lambda m:dt.date(int(m[3]),MONTHS[m[2].lower()],int(m[1])))):
  for m in pattern.finditer(body):
   try:yield m.start(),m.end(),convert(m)
   except ValueError:continue
def event_candidates(raw,today,profile="generic"):
 doc=CalendarHTML();doc.feed(raw)
 body="".join(doc.parts);flat=normalize(body)
 candidates=[]
 def add(day,label,force_tentative=False):
  if not today<day<=today+dt.timedelta(days=400):return
  label=normalize(label)
  if profile=="siemens":label=re.split(r"\bAnnual General Meeting\b",label,flags=re.I)[0].strip()
  if NON_RESULT.search(label):return
  is_result=bool(RESULT_RE.search(label))
  if profile=="energy" and re.match(r"^Q[1-4]\s+FY\s*20\d{2}\b",label,re.I):is_result=True
  if not is_result:return
  candidates.append({"date":day.isoformat(),"tentative":bool(force_tentative or PRELIMINARY.search(re.sub(r"\bpreliminary results\b","",label,flags=re.I))),"label":label[:140]})
 # ABB uses year headings with year-less dates. Restrict to actual h2/h3,
 # never borrow a year from historical tables or the next section.
 if profile=="abb":
  year=None
  for i,(tag,label,pos) in enumerate(doc.heads):
   label=normalize(label)
   if tag=="h2":
    year=int(label) if re.fullmatch(r"20\d{2}",label) else None
   if tag!="h3" or not year:continue
   m=re.fullmatch(r"("+"|".join(MONTHS)+r")\s+(\d{1,2})",label,re.I)
   if not m:continue
   try:day=dt.date(year,MONTHS[m[1].lower()],int(m[2]))
   except ValueError:continue
   stop=doc.heads[i+1][2] if i+1<len(doc.heads) else pos+150
   add(day,normalize(body[pos:stop])[:120])
  return sorted(candidates,key=lambda x:x["date"])
 # In result tables the label can precede the date (Schneider); a table
 # row is the only allowed reverse-direction scope.
 for row in doc.rows:
  row=normalize(row)
  matches=sorted(set(dated_matches(row)))
  if len(matches)!=1:continue
  start,end,day=matches[0]
  after=row[end:].strip()
  before=row[:start].strip()
  if profile=="schneider":
   if not RESULT_RE.search(before):continue
   add(day,before+" "+after)
  else:add(day,after,profile=="infineon")
 # Do not let a label-first table leak to the next date via flat fallback.
 if profile in ("schneider","energy","siemens"):return sorted(candidates,key=lambda x:x["date"])
 matches=sorted(set(dated_matches(flat)))
 for i,(start,end,day) in enumerate(matches):
  stop=matches[i+1][0] if i+1<len(matches) else min(len(flat),end+130)
  label=flat[end:min(stop,end+130)].strip(" –—:|,")
  if profile=="gev":
   # Upcoming event date is followed by the time and the earnings title.
   if not re.match(r"(?:\d{1,2}:\d{2}\s*[ap]m\s*[-–]\s*\d{1,2}:\d{2}\s*[ap]m\s*(?:[A-Z]{2,4})?\s*)?(?:[1-4](?:st|nd|rd|th)\s+Quarter\s+20\d{2}\s+Earnings)",label,re.I):continue
   label=re.sub(r"^\d{1,2}:\d{2}.*?(?=[1-4](?:st|nd|rd|th)\s+Quarter)","",label,flags=re.I)
  elif profile=="infineon":
   if not re.match(r"(?:\*\s*)?(?:Earnings Release|Quarterly Financial Results)",label,re.I):continue
  else:
   # Require early result label, not a trailing navigation/category/footer.
   if not RESULT_RE.search(label[:95]):continue
  add(day,label,profile=="infineon")
 return sorted(candidates,key=lambda x:x["date"])
def next_event(raw,today):
 return next((r["date"] for r in event_candidates(raw,today) if not r["tentative"]),"")
def merge_event(rows):
 if not rows:return None
 # If the same date appears twice, an explicit tentative marker wins.
 first=rows[0]["date"];same=[x for x in rows if x["date"]==first]
 return next((x for x in same if x["tentative"]),same[0])
def main():
 checked=now();today=dt.datetime.now(dt.timezone.utc).date();items={}
 try: previous=json.loads(DEST.read_text(encoding="utf-8")).get("items",{})
 except (OSError,ValueError):previous={}
 for ticker,issuer in ISSUERS.items():
  item={"ticker":ticker,"isin":IDENTITIES[ticker],"name":issuer["name"],"source":"Offizielle Investor-Relations-Kalenderseite","sourceUrl":issuer["url"],"annualReportUrl":issuer.get("annualReportUrl",""),"checkedAt":checked,"nextEarnings":"",
        "guidance":{"verified":False,"reason":"Guidance muss separat aus einer Unternehmensveröffentlichung belegt sein."}}
  try:
   result=merge_event(event_candidates(text_at(issuer["url"]),today,issuer.get("profile","generic")))
   if result:
    tentative=result["tentative"];date=result["date"]
    item.update({"status":"tentative-future-earnings" if tentative else "confirmed-future-earnings","nextEarnings":date,"eventLabel":result["label"],
                 "earnings":{"confirmed":not tentative,"tentative":tentative,"date":date,"sourceUrl":issuer["url"]}})
   else:item["status"]="no-confirmed-future-earnings"
  except Exception as exc:
   item.update({"status":"source-unavailable","error":str(exc)[:160]})
  if item["status"] in ("source-unavailable","no-confirmed-future-earnings"):
   old=previous.get(ticker,{})
   if old.get("isin")==item["isin"] and old.get("sourceUrl")==item["sourceUrl"] and old.get("nextEarnings","")>=today.isoformat():
    item["lastKnownEarnings"]=old.get("nextEarnings");item["lastKnownCheckedAt"]=old.get("lastKnownCheckedAt") or old.get("checkedAt")
   elif old.get("isin")==item["isin"] and old.get("sourceUrl")==item["sourceUrl"] and old.get("lastKnownEarnings","")>=today.isoformat():
    item["lastKnownEarnings"]=old.get("lastKnownEarnings");item["lastKnownCheckedAt"]=old.get("lastKnownCheckedAt")
   item["earnings"]={"confirmed":False,"date":"","sourceUrl":issuer["url"]}
  # A parser finding a later date is not evidence that an earlier known
  # release was cancelled. Preserve the earlier risk date until it passes
  # or an explicitly verified revision is supplied.
  old=previous.get(ticker,{})
  old_date=old.get("nextEarnings") or old.get("lastKnownEarnings") or ""
  if old.get("isin")==item["isin"] and item.get("nextEarnings") and today.isoformat()<=old_date<item["nextEarnings"]:
   item["laterCandidate"]=item["nextEarnings"];item["lastKnownEarnings"]=old_date
   item["lastKnownCheckedAt"]=old.get("lastKnownCheckedAt") or old.get("checkedAt")
   item["nextEarnings"]="";item["status"]="conflicting-future-earnings"
   item["earnings"]={"confirmed":False,"date":"","sourceUrl":item["sourceUrl"]}
  items[ticker]=item;print(ticker,item["status"],item.get("nextEarnings"),flush=True)
 data={"schemaVersion":1,"generatedAt":checked,"source":"Offizielle IR-Kalenderseiten","scope":"ISIN-gebundene bestätigte und vorläufige Ergebnistermine; keine Schätzung; letzte bekannte Termine nur als Warnhinweis.","items":items}
 tmp=DEST.with_suffix(".tmp");tmp.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8");tmp.replace(DEST)
if __name__=="__main__":main()
