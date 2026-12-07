#!/usr/bin/env python3
"""Quarterly SEC 13F reported-share comparisons, not fund flows or trade signals."""
import datetime as dt
import json
import re
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.parse import urlparse
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"data/institutional-holdings.json"
MANAGERS={"0000315066":"FMR LLC","0000093751":"State Street Corp","0001422849":"Capital World Investors"}
SECURITIES={"US5949181045":"MSFT","US0378331005":"AAPL","US0079031078":"AMD","US00724F1012":"ADBE","US74762E1029":"PWR","US92537N1081":"VRT","US36828A1016":"GEV"}
def fetch(url):
    u=urlparse(url)
    if u.scheme!="https" or u.hostname not in {"www.sec.gov","data.sec.gov"}:raise ValueError("unapproved source")
    time.sleep(.2)
    with urlopen(Request(url,headers={"User-Agent":"UNITY Lab public research contact@kontextron.de","Accept":"application/json,text/plain,application/xml"}),timeout=35) as r:
        if r.status!=200 or urlparse(r.geturl()).hostname not in {"www.sec.gov","data.sec.gov"}:raise ValueError("SEC source")
        data=r.read(30_000_001)
        if len(data)>30_000_000:raise ValueError("filing too large")
        return data.decode("utf-8","replace")
def local(tag):return tag.split("}")[-1]
def allnodes(root,name):return [n for n in root.iter() if local(n.tag)==name]
def val(root,name,default=""):
    nodes=allnodes(root,name)
    return (nodes[0].text or "").strip() if nodes else default
def qends(today):
    y=today.year;m=((today.month-1)//3)*3+1
    end=dt.date(y,m,1)-dt.timedelta(days=1)
    # Allow statutory 45-day reporting interval; do not compare incomplete current quarter.
    if (today-end).days<45:end=end.replace(day=1)-dt.timedelta(days=1);end=end.replace(day=1)-dt.timedelta(days=1);end=end.replace(day=1)-dt.timedelta(days=1)
    prior=end.replace(day=1)-dt.timedelta(days=1);prior=prior.replace(day=1)-dt.timedelta(days=1);prior=prior.replace(day=1)-dt.timedelta(days=1)
    return [prior.isoformat(),end.isoformat()]
def choose(sub,cik,period,today):
    if str(sub.get("cik","")).lstrip("0")!=cik.lstrip("0"):raise ValueError("manager identity")
    f=sub["filings"]["recent"];records=[]
    for i,form in enumerate(f["form"]):
        if form not in ("13F-HR","13F-HR/A","13F-NT","13F-NT/A") or f["reportDate"][i]!=period:continue
        filed=f["filingDate"][i];acc=f["accessionNumber"][i]
        if filed>today.isoformat() or filed<period or not re.fullmatch(r"\d{10}-\d{2}-\d{6}",acc):continue
        records.append((form,filed,acc))
    # No silent disregard of amendments, combination/notice filings or multiple originals.
    if len(records)!=1 or records[0][0]!="13F-HR":raise ValueError("original filing missing or amendment/notice requires review")
    return records[0][1:]
def parse_submission(raw,cik,period):
    docs=re.findall(r"<DOCUMENT>(.*?)</DOCUMENT>",raw,re.S|re.I)
    cover=[];tables=[]
    for d in docs:
        m=re.search(r"<XML>\s*(.*?)\s*</XML>",d,re.S|re.I)
        if not m:continue
        root=ET.fromstring(m[1].strip())
        if local(root.tag)=="edgarSubmission":cover.append(root)
        elif local(root.tag)=="informationTable":tables.append(root)
    if len(cover)!=1 or len(tables)!=1:raise ValueError("cover/table not uniquely found")
    c=cover[0]
    if val(c,"cik").lstrip("0")!=cik.lstrip("0") or dt.datetime.strptime(val(c,"periodOfReport"),"%m-%d-%Y").date().isoformat()!=period:raise ValueError("cover identity")
    if val(c,"reportType").upper()!="13F HOLDINGS REPORT" or val(c,"isAmendment").lower() in ("true","1") or val(c,"isConfidentialOmitted").lower() in ("true","1"):raise ValueError("incomplete or amended cover")
    managers=sorted((val(x,"cik"),val(x,"form13FFileNumber"),val(x,"name").upper()) for x in allnodes(c,"otherManager2"))
    if int(val(c,"otherIncludedManagersCount","0"))!=len(managers):raise ValueError("manager scope incomplete")
    rows=allnodes(tables[0],"infoTable")
    if len(rows)!=int(val(c,"tableEntryTotal")) or not rows:raise ValueError("table count mismatch")
    holdings={}
    for isin in SECURITIES:
        cusip=isin[2:11];matching=[r for r in rows if val(r,"cusip").upper()==cusip]
        equity=[r for r in matching if not val(r,"putCall") and val(r,"sshPrnamtType")=="SH"]
        if not equity:continue # no absence-as-zero
        # Exact reported share count, not market value. Retain class and reported
        # discretion categories as scope diagnostics, not trading intent.
        classes={val(r,"titleOfClass").upper() for r in equity}
        if len(classes)!=1:continue
        count=sum(int(val(r,"sshPrnamt")) for r in equity)
        if count<=0:continue
        holdings[isin]={"cusip":cusip,"shares":count,"class":next(iter(classes))}
    return {"scope":managers,"managerFile":val(c,"form13FFileNumber"),"tableRows":len(rows),"holdings":holdings}
def collect(cik,name,today,fetcher=fetch):
    sub=json.loads(fetcher("https://data.sec.gov/submissions/CIK"+cik+".json"))
    periods=qends(today);reports=[]
    for period in periods:
        filed,acc=choose(sub,cik,period,today)
        base="https://www.sec.gov/Archives/edgar/data/"+str(int(cik))+"/"+acc.replace("-","")+"/"
        parsed=parse_submission(fetcher(base+acc+".txt"),cik,period)
        reports.append({**parsed,"period":period,"filed":filed,"accession":acc,"source":base+acc+"-index.htm"})
    a,b=reports
    if a["scope"]!=b["scope"] or a["managerFile"]!=b["managerFile"]:raise ValueError("reporting scope changed")
    changes={}
    for isin,h in b["holdings"].items():
        p=a["holdings"].get(isin)
        if not p or p["class"]!=h["class"]:continue
        changes[isin]={"cusip":h["cusip"],"priorShares":p["shares"],"shares":h["shares"],"changePct":round((h["shares"]/p["shares"]-1)*100,4),"class":h["class"],"corporateActionsVerified":False}
    return {"cik":cik,"name":name,"status":"comparable-reported-shares","reports":[{k:v for k,v in x.items() if k!="holdings"} for x in reports],"changes":changes}
def main():
    now=dt.datetime.now(dt.timezone.utc);today=now.date()
    try:old=json.loads(OUT.read_text())
    except (ValueError,OSError):old={}
    archive=old.get("archive",{});items={}
    for cik,name in MANAGERS.items():
        try:
            item=collect(cik,name,today)
            key=cik+":"+item["reports"][-1]["period"]
            archive.setdefault(key,item)
            items[cik]={**item,"checkedAt":now.isoformat()}
        except Exception as e:
            items[cik]={"cik":cik,"name":name,"status":"unavailable","checkedAt":now.isoformat(),"error":str(e)[:180]}
        print(name,items[cik]["status"],len(items[cik].get("changes",{})),items[cik].get("error",""),flush=True)
    doc={"schemaVersion":1,"generatedAt":now.isoformat(),"periods":qends(today),"scope":"Selected SEC 13F reporting managers; raw quarter-end share counts, no verified corporate-action adjustment, no transaction timing or cash flows.","items":items,"archive":archive}
    tmp=OUT.with_suffix(".tmp");tmp.write_text(json.dumps(doc,ensure_ascii=False,separators=(",",":"))+"\n");tmp.replace(OUT)
if __name__=="__main__":main()
