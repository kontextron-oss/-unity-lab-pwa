#!/usr/bin/env python3
"""Annual as-of SEC archive; retain each filing vintage, not future restatements."""
import datetime as dt
import json
import math
import re
from pathlib import Path
from refresh_sec_fundamentals import ISSUERS, CONCEPTS, VALUATION_CONCEPTS, INSTANT_LABELS, FORMS, BASE, get_json

OUT=Path(__file__).resolve().parents[1]/"data/fundamental-history.json"
def collect(payload,issuer,today):
    if str(payload.get("cik","")).lstrip("0")!=issuer["cik"].lstrip("0"):
        raise ValueError("CIK mismatch")
    core={k:(v,("USD",)) for k,v in CONCEPTS.items()}
    core.update(VALUATION_CONCEPTS)
    result={}
    earliest=today-dt.timedelta(days=366*9)
    for metric,(names,units) in core.items():
        seen={}; conflicts=set()
        for priority,concept in enumerate(names):
            fact=payload.get("facts",{}).get("us-gaap",{}).get(concept,{})
            for unit in units:
                for r in fact.get("units",{}).get(unit,[]):
                    if r.get("form") not in FORMS|{"10-K/A","20-F/A","40-F/A"} or r.get("fp")!="FY":continue
                    try:
                        end=dt.date.fromisoformat(r["end"]); filed=dt.date.fromisoformat(r["filed"])
                        start=dt.date.fromisoformat(r["start"]) if r.get("start") else None
                        v=float(r["val"]); accn=r["accn"]
                        if not math.isfinite(v) or abs(v)>=1e15 or not re.fullmatch(r"\d{10}-\d{2}-\d{6}",accn):continue
                        if not earliest<=end<=filed<=today:continue
                        if metric in INSTANT_LABELS:
                            if start is not None:continue
                        elif start is None or not 330<=(end-start).days<=385:continue
                    except (ValueError,TypeError,KeyError):continue
                    key=(concept,unit,end.isoformat(),filed.isoformat(),accn)
                    row={"value":v,"unit":unit,"concept":concept,"priority":priority,"periodEnd":end.isoformat(),"filed":filed.isoformat(),"accession":accn}
                    if key in seen and seen[key]["value"]!=v:conflicts.add(key)
                    else:seen[key]=row
        result[metric]=sorted([r for k,r in seen.items() if k not in conflicts],key=lambda r:(r["periodEnd"],r["filed"],r["priority"],r["accession"]))
    return result
def main():
    now=dt.datetime.now(dt.timezone.utc); today=now.date(); checked=now.isoformat()
    try:old=json.loads(OUT.read_text(encoding="utf-8")).get("items",{})
    except (OSError,ValueError):old={}
    items={}
    for ticker,issuer in ISSUERS.items():
        try:
            payload=get_json(f"{BASE}/CIK{issuer['cik']}.json")
            metrics=collect(payload,issuer,today)
            if not any(metrics.values()):raise ValueError("no valid annual vintages")
            # Preserve previously observed distinct vintages. A later source
            # omission does not silently erase the old public evidence.
            prior=old.get(ticker,{})
            if prior.get("cik")==issuer["cik"] and prior.get("isin")==issuer["isin"]:
                for k,rows in metrics.items():
                    merged={(r["concept"],r["unit"],r["periodEnd"],r["filed"],r["accession"]):r for r in prior.get("metrics",{}).get(k,[])}
                    for r in rows:
                        key=(r["concept"],r["unit"],r["periodEnd"],r["filed"],r["accession"])
                        if key in merged and merged[key]["value"]!=r["value"]:
                            merged[key]={**merged[key],"conflict":True}
                        elif key not in merged:merged[key]=r
                    metrics[k]=sorted(merged.values(),key=lambda r:(r["periodEnd"],r["filed"],r["priority"],r["accession"]))
            items[ticker]={"ticker":ticker,"isin":issuer["isin"],"cik":issuer["cik"],"name":issuer["name"],"currency":"USD","checkedAt":checked,"status":"ok","source":f"{BASE}/CIK{issuer['cik']}.json","metrics":metrics}
        except Exception as exc:
            previous=old.get(ticker,{})
            if previous.get("cik")!=issuer["cik"] or previous.get("isin")!=issuer["isin"]:previous={}
            items[ticker]={**previous,"ticker":ticker,"isin":issuer["isin"],"cik":issuer["cik"],"name":issuer["name"],"status":"source-unavailable","lastSuccessAt":previous.get("lastSuccessAt") or previous.get("checkedAt"),"checkedAt":checked,"error":str(exc)[:160]}
        print(ticker,items[ticker]["status"],flush=True)
    doc={"schemaVersion":1,"generatedAt":checked,"scope":"SEC annual US-GAAP publication-date vintages; date-only, use strictly after filed date. No historical guidance or consensus.","items":items}
    tmp=OUT.with_suffix(".tmp");tmp.write_text(json.dumps(doc,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8");tmp.replace(OUT)
if __name__=="__main__":main()
