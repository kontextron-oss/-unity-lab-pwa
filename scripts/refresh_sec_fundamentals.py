#!/usr/bin/env python3
"""Build a source-bound US fundamentals snapshot from SEC Company Facts.

No browser requests, no API key and no estimated values. Snapshot publication is atomic. A company is published
only with its own CIK-bound SEC facts. Missing concepts remain missing.
"""
from __future__ import annotations
import datetime as dt
import json
import math
import re
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data" / "sec-fundamentals.json"
BASE = "https://data.sec.gov/api/xbrl/companyfacts"
HEADERS = {"User-Agent": "UNITY-Lab-Research contact@kontextron.de", "Accept": "application/json"}
FORMS = {"10-K", "20-F", "40-F"}
ISSUERS = {
 "MSFT": {"cik": "0000789019", "name": "Microsoft", "isin": "US5949181045", "ir": "https://www.microsoft.com/en-us/Investor/"},
 "AAPL": {"cik": "0000320193", "name": "Apple", "isin": "US0378331005", "ir": "https://investor.apple.com/"},
 "ADBE": {"cik": "0000796343", "name": "Adobe", "isin": "US00724F1012", "ir": "https://www.adobe.com/investor-relations.html"},
 "AMD": {"cik": "0000002488", "name": "AMD", "isin": "US0079031078", "ir": "https://ir.amd.com/"},
 "PWR": {"cik": "0001050915", "name": "Quanta Services", "isin": "US74762E1029", "ir": "https://investors.quantaservices.com/"},
 "GEV": {"cik": "0001996810", "name": "GE Vernova", "isin": "US36828A1016", "ir": "https://www.gevernova.com/investors"},
 "VRT": {"cik": "0001674101", "name": "Vertiv", "isin": "US92537N1081", "ir": "https://investors.vertiv.com/"},
 "ETN": {"cik": "0001551182", "name": "Eaton", "isin": "IE00B8KQN827", "ir": "https://www.eaton.com/us/en-us/company/investor-relations.html"},
}
CONCEPTS = {
 "revenue": ("RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "Revenues", "SalesRevenueNet", "SalesRevenueGoodsNet"),
 "netIncome": ("NetIncomeLoss",),
 "assets": ("Assets",),
 "equity": ("StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"),
 "operatingCashFlow": ("NetCashProvidedByUsedInOperatingActivities",),
}
# Valuation inputs are supplemental: they never change the completeness of a
# financial filing and stay absent when their SEC XBRL unit is not exact.
VALUATION_CONCEPTS = {
 "epsDiluted": (("EarningsPerShareDiluted",), ("USD/shares",)),
 "sharesDiluted": (("WeightedAverageNumberOfDilutedSharesOutstanding",), ("shares",)),
 "capitalExpenditure": (("PaymentsToAcquirePropertyPlantAndEquipment",), ("USD",)),
 # Balance-sheet shares are as of the fiscal date. Never use diluted weighted
 # annual-average shares as a substitute for end-of-period share count.
 "sharesOutstanding": (("CommonStockSharesOutstanding",), ("shares",)),
 "cashAndEquivalents": (("CashAndCashEquivalentsAtCarryingValue",), ("USD",)),
 # These are debt COMPONENTS, not a complete total-debt guarantee.
 "debtLongTermNoncurrent": (("LongTermDebtNoncurrent",), ("USD",)),
 "debtLongTermIncludingCurrent": (
      ("LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities",
       "LongTermDebtAndFinanceLeaseObligationsIncludingCurrentMaturities"), ("USD",)),
 "shortTermBorrowings": (("ShortTermBorrowings",), ("USD",)),

}

def get_json(url):
    request = Request(url, headers=HEADERS)
    try:
        with urlopen(request, timeout=30) as response:
            if response.status != 200:
                raise RuntimeError(f"HTTP {response.status}")
            return json.load(response)
    except (HTTPError, URLError, TimeoutError) as exc:
        raise RuntimeError(f"SEC source unavailable: {exc}") from exc

# A '10-K' form with 'fp=FY' can still contain Q4, nine-month or balance-
# sheet values. A true annual FLOW must have a ~52-week start/end interval;
# instant facts (assets, shares, debt) must have no 'start' field.
INSTANT_LABELS = {"assets", "equity", "sharesOutstanding", "cashAndEquivalents",
                  "debtLongTermNoncurrent", "debtLongTermIncludingCurrent",
                  "shortTermBorrowings"}
REQUIRED_CORE = {"revenue", "netIncome", "assets", "equity", "operatingCashFlow"}
MAX_ANNUAL_AGE_DAYS = 540

def annual_rows(payload, concept, accepted_units=("USD",), *, instant=False):
    facts = ((payload.get("facts") or {}).get("us-gaap") or {}).get(concept) or {}
    unit_map = facts.get("units") or {}
    out = []
    for unit in accepted_units:
        for row in unit_map.get(unit, []):
            if row.get("form") not in FORMS or row.get("fp") != "FY":
                continue
            try:
                value = float(row["val"])
                end = dt.date.fromisoformat(str(row["end"]))
                filed = dt.date.fromisoformat(str(row["filed"]))
                start_text = row.get("start")
                start = dt.date.fromisoformat(str(start_text)) if start_text else None
            except (KeyError, TypeError, ValueError):
                continue
            if not math.isfinite(value) or abs(value) >= 1e15 or filed < end:
                continue
            if instant:
                if start is not None:
                    continue
            else:
                if start is None or not 330 <= (end-start).days <= 385:
                    # FY in an SEC filing does NOT guarantee a 12-month value.
                    continue
            out.append({"value": value, "unit": unit,
                        "periodEnd": end.isoformat(), "start": start.isoformat() if start else None,
                        "filed": filed.isoformat(), "form": row.get("form"),
                        "accn": row.get("accn"), "fy": str(row.get("fy") or "")})
    # Keep the latest explicitly filed annual value per SAME period, not the
    # latest datapoint irrespective of its reporting span.
    selected = {}
    for row in sorted(out, key=lambda x: (x["periodEnd"], x["filed"], str(x.get("accn") or ""))):
        selected[row["periodEnd"]] = row
    return [selected[key] for key in sorted(selected)]

def select_metric(payload, names, accepted_units=("USD",), *, instant=False):
    candidates = []
    for concept in names:
        rows = annual_rows(payload, concept, accepted_units, instant=instant)
        if rows:
            candidates.append((concept, rows))
    if not candidates:
        return None, [], None
    # Select the best current concept rather than the deprecated concept with
    # the greatest number of old filings. Never combine two concepts in a sum.
    concept, rows = max(candidates, key=lambda x: (x[1][-1]["periodEnd"], len(x[1])))
    return concept, rows, rows[-1]

def annual_period_quality(period_end, now):
    try:
        year_end = dt.date.fromisoformat(str(period_end))
        date = dt.datetime.fromisoformat(now.replace("Z", "+00:00")).date()
    except (ValueError, TypeError, AttributeError):
        return {"status": "unverified", "ageDays": None, "maxAgeDays": MAX_ANNUAL_AGE_DAYS}
    age = (date-year_end).days
    return {"status": "current" if 0 <= age <= MAX_ANNUAL_AGE_DAYS else "stale",
            "ageDays": age, "maxAgeDays": MAX_ANNUAL_AGE_DAYS}

def fact(value, concept, cik):
    if not value:
        return None
    unit = str(value.get("unit") or "USD")
    return {"value": value["value"], "currency": "USD" if unit.startswith("USD") else None, "unit": unit,
            "periodEnd": value["periodEnd"], "filed": value["filed"], "concept": "us-gaap:" + concept,
            "sourceUrl": f"{BASE}/CIK{cik}.json"}

def derived(current, prior, end_current, end_prior):
    result = {}
    # Free cash flow is calculated only when both cash flow from operations and
    # cash capital expenditure come from the same annual SEC period.
    ocf, capex = current.get("operatingCashFlow", {}).get("value"), current.get("capitalExpenditure", {}).get("value")
    if isinstance(ocf, (int,float)) and isinstance(capex, (int,float)) and ocf > 0 and capex >= 0:
        result["freeCashFlow"] = {"value": round(ocf-capex, 2), "unit": "USD", "periodEnd": end_current,
                                    "basis": ["operatingCashFlow", "capitalExpenditure"], "kind": "derived"}
    for key, num, den in (("netMargin", "netIncome", "revenue"), ("equityRatio", "equity", "assets"), ("operatingCashFlowMargin", "operatingCashFlow", "revenue")):
        n, d = current.get(num, {}).get("value"), current.get(den, {}).get("value")
        if isinstance(n, (int,float)) and isinstance(d, (int,float)) and d > 0:
            result[key] = {"value": round(100*n/d, 2), "unit": "percent", "periodEnd": end_current, "basis": [num, den]}
    for key, metric in (("revenueGrowth", "revenue"), ("netIncomeGrowth", "netIncome")):
        n, p = current.get(metric, {}).get("value"), prior.get(metric, {}).get("value")
        if isinstance(n, (int,float)) and isinstance(p, (int,float)) and p > 0:
            result[key] = {"value": round(100*(n/p-1), 2), "unit": "percent", "periodEnd": end_current, "priorPeriodEnd": end_prior, "basis": [metric]}
    return result


def rolling_cashflow(payload, issuer, annual_end, annual, now_day):
    """Same 10-Q accession, current and prior fiscal YTD; no annualizing 9M.
    The latest available fiscal quarter must itself be usable. No silently
    substituting an older complete quarter or treating missing amounts as zero.
    """
    base = {"status":"unavailable","isin":issuer["isin"],"currency":"USD","annualEnd":annual_end}
    try:
        fy = dt.date.fromisoformat(annual_end)
    except (ValueError,TypeError):
        return base
    if str(payload.get("cik","")).lstrip("0") != issuer["cik"].lstrip("0"):
        return {**base,"reason":"CIK not confirmed"}
    gaap=payload.get("facts",{}).get("us-gaap",{})
    fy_start=fy+dt.timedelta(days=1)
    def rows(concept,unit="USD",instant=False):
        result=[]
        for r in gaap.get(concept,{}).get("units",{}).get(unit,[]):
            if r.get("form")!="10-Q" or r.get("fp") not in {"Q1","Q2","Q3"}:continue
            try:
                e=dt.date.fromisoformat(r["end"]); filed=dt.date.fromisoformat(r["filed"])
                st=dt.date.fromisoformat(r["start"]) if r.get("start") else None
                v=float(r["val"]); acc=r["accn"]
                if not re.fullmatch(r"\d{10}-\d{2}-\d{6}",acc) or not math.isfinite(v) or abs(v)>=1e15:continue
                if not e<=filed<=now_day:continue
                if instant!=(st is None):continue
                if st is not None and not 65<=(e-st).days<=295:continue
                result.append({"start":st.isoformat() if st else None,"end":e.isoformat(),"filed":filed.isoformat(),"accession":acc,"value":v,"concept":"us-gaap:"+concept,"unit":unit,"fiscalQuarter":r["fp"]})
            except (KeyError,ValueError,TypeError):continue
        return result
    ocf=rows("NetCashProvidedByUsedInOperatingActivities")
    capex=rows("PaymentsToAcquirePropertyPlantAndEquipment")
    def current(r):
        start=dt.date.fromisoformat(r["start"]); end=dt.date.fromisoformat(r["end"])
        return abs((start-fy_start).days)<=7 and fy<end<=fy+dt.timedelta(days=295)
    # Detect a new quarterly filing from core balance-sheet data even if its
    # cash flow facts are incomplete. Do not select an older quarter instead.
    balance=rows("Assets",instant=True)
    filings=[r for r in ocf if current(r)]+[r for r in balance if fy<dt.date.fromisoformat(r["end"])<=fy+dt.timedelta(days=295)]
    if not filings:return {**base,"reason":"No newer 10-Q available"}
    latest=max(filings,key=lambda r:(r["end"],r["filed"],r["accession"]))
    end=latest["end"]; filed=latest["filed"]; acc=latest["accession"]
    base.update({"periodEnd":end,"filedAt":filed,"accession":acc,"sourceUrl":f"{BASE}/CIK{issuer['cik']}.json","audited":False})
    if (now_day-dt.date.fromisoformat(end)).days>160:return {**base,"reason":"Quarter too old"}
    def unique(rs):
        if not rs:return None
        values={(r["value"],r["start"],r["end"]) for r in rs}
        return rs[0] if len(values)==1 else None
    def in_filing(r):return r["accession"]==acc and r["filed"]==filed
    co=unique([r for r in ocf if in_filing(r) and r["end"]==end and current(r)])
    if not co:return {**base,"reason":"Missing or conflicting fiscal YTD operating cash flow"}
    def prior(r):
        if not in_filing(r) or r["start"] is None:return False
        ds=(dt.date.fromisoformat(co["start"])-dt.date.fromisoformat(r["start"])).days
        de=(dt.date.fromisoformat(co["end"])-dt.date.fromisoformat(r["end"])).days
        return 358<=ds<=372 and 358<=de<=372 and abs(ds-de)<=7
    po=unique([r for r in ocf if prior(r)])
    cc=unique([r for r in capex if in_filing(r) and r["start"]==co["start"] and r["end"]==co["end"]])
    pc=unique([r for r in capex if po and in_filing(r) and r["start"]==po["start"] and r["end"]==po["end"]])
    if not all((po,cc,pc)) or cc["value"]<0 or pc["value"]<0:
        return {**base,"reason":"Missing matched prior YTD or capital expenditures"}
    ao=annual.get("operatingCashFlow",{}); ac=annual.get("capitalExpenditure",{})
    if any(x.get("periodEnd")!=annual_end or x.get("unit")!="USD" or not isinstance(x.get("value"),(int,float)) or not math.isfinite(x["value"]) or not x.get("filed") or x["filed"]>filed for x in (ao,ac)) or ac["value"]<0:
        return {**base,"reason":"Missing valid annual cash flow base"}
    # Exact same period and accession for supplemental balance-sheet data;
    # absence is not zero, and separate debt components are not a total.
    def instant(concept,unit="USD"):
        return unique([r for r in rows(concept,unit,True) if in_filing(r) and r["end"]==end])
    extras={}
    for key,concept,unit in (
        ("sharesOutstanding","CommonStockSharesOutstanding","shares"),
        ("cash","CashAndCashEquivalentsAtCarryingValue","USD"),
        ("equity","StockholdersEquity","USD"),
        ("assets","Assets","USD"),
        ("longDebtIncludingCurrent","LongTermDebtAndFinanceLeaseObligationsIncludingCurrentMaturities","USD"),
        ("longDebtNoncurrent","LongTermDebtNoncurrent","USD"),
        ("shortTermBorrowings","ShortTermBorrowings","USD")):
        v=instant(concept,unit)
        if v and v["value"]>=0:extras[key]=v
    ocf12=ao["value"]-po["value"]+co["value"]
    capex12=ac["value"]-pc["value"]+cc["value"]
    if capex12<0:return {**base,"reason":"Inconsistent rolling capital expenditures"}
    return {**base,"status":"reported-ttm","basis":"FY minus prior fiscal YTD plus current fiscal YTD",
            "currentYTD":{"operatingCashFlow":co,"capitalExpenditure":cc},
            "priorYTD":{"operatingCashFlow":po,"capitalExpenditure":pc},
            "annualBase":{"operatingCashFlow":ao["value"],"capitalExpenditure":ac["value"]},
            "operatingCashFlow":ocf12,"capitalExpenditure":capex12,"freeCashFlow":ocf12-capex12,
            "balanceSheet":extras,"debtCoverage":"components-only","normalized":False,"tradeApproved":False}

def build_issuer(ticker, issuer, now):
    payload = get_json(f"{BASE}/CIK{issuer['cik']}.json")
    if payload.get("cik") is not None and str(payload["cik"]).lstrip("0")!=issuer["cik"].lstrip("0"):
        raise RuntimeError("SEC CIK mismatch")
    selected, series = {}, {}
    for label, names in CONCEPTS.items():
        concept, rows, latest = select_metric(payload, names, instant=label in INSTANT_LABELS)
        if concept and latest:
            selected[label] = (concept, latest)
            series[label] = rows
    for label, (names, units) in VALUATION_CONCEPTS.items():
        concept, rows, latest = select_metric(payload, names, units, instant=label in INSTANT_LABELS)
        if concept and latest:
            selected[label] = (concept, latest)
            series[label] = rows
    # FIRST choose the newest complete YEAR-END among actual annual core facts.
    # Old logic maximised the number of rows, which incorrectly promoted 2009
    # Adobe / 2018 Microsoft / 2022 Quanta as 'latest'.
    candidate_ends = {r["periodEnd"] for key in REQUIRED_CORE for r in series.get(key, ())}
    if not candidate_ends:
        # Keep a supplemental-only source visible for review, but never
        # classify it as complete without the five required core facts.
        candidate_ends = {r["periodEnd"] for rows in series.values() for r in rows}
    now_day = dt.datetime.fromisoformat(now.replace("Z", "+00:00")).date()
    valid_ends = [end for end in candidate_ends if dt.date.fromisoformat(end) <= now_day]
    end = max(valid_ends, default="")
    previous_end = ""
    if end:
        previous = [p for p in valid_ends if
                    330 <= (dt.date.fromisoformat(end)-dt.date.fromisoformat(p)).days <= 400]
        previous_end = max(previous, default="")
    current, prior = {}, {}
    for label, (concept, _) in selected.items():
        by_end = {r["periodEnd"]:r for r in series[label]}
        if end in by_end:
            current[label] = fact(by_end[end], concept, issuer["cik"])
        if previous_end and previous_end in by_end:
            prior[label] = fact(by_end[previous_end], concept, issuer["cik"])
    quality = annual_period_quality(end, now)
    coverage = len(REQUIRED_CORE.intersection(current))
    if quality["status"] != "current":
        status = "filing-stale" if end else "filing-no-validated-metrics"
    else:
        status = ("metrics-complete" if coverage == len(REQUIRED_CORE) else
                  "metrics-partial" if coverage > 0 else "filing-no-validated-metrics")
    report_url = f"{BASE}/CIK{issuer['cik']}.json"
    latest_filing = {"periodEnd": end,
                     "published": max((x.get("filed","") for x in current.values()), default=""),
                     "reportUrl": report_url, "filingSystem": "SEC EDGAR"}
    errors=[]
    if quality["status"] == "stale":
        errors.append("SEC-FY-Jahresabschluss zu alt oder in Zukunft: "+end+
                      " · keine Bewertungs- oder Handelsfreigabe")
    if coverage < len(REQUIRED_CORE) and end:
        errors.append("Nur "+str(coverage)+"/5 verifizierte Konzernkennzahlen im neuesten Jahresabschluss "+end)
    return {
      "name": issuer["name"], "ticker": ticker, "isin": issuer["isin"], "cik": issuer["cik"],
      "reportCurrency": "USD", "investorRelations": issuer["ir"], "status": status,
      "metrics": current, "priorMetrics": prior,
      "rollingCashFlow": rolling_cashflow(payload, issuer, end, current, now_day) if status=="metrics-complete" else {"status":"unavailable","reason":"Annual base incomplete"},
      "derived": derived(current, prior, end, previous_end) if status == "metrics-complete" else {},
      "periodQuality": quality,
      "valuationInputs": {
         "sourceType": "sec-us-gaap-concepts",
         "note": "Instant shares / cash / debt components are not interchangeable with annual weighted average shares or total debt.",
         "completeDebtKnown": False, "forwardGuidanceVerified": False,
         "securities": "Common-stock only; issuer-level valuation may need share-class or ADS adjustment."
      },
      "latestFiling": latest_filing if end else None,
      "priorFiling": {"periodEnd": previous_end} if previous_end else None,
      "checkedAt": now, "source": "SEC EDGAR Company Facts · annual XBRL", "errors": errors
    }

def main():
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    previous = {}
    if OUTPUT.exists():
        try:
            previous = json.loads(OUTPUT.read_text(encoding="utf-8")).get("items", {})
        except (OSError, ValueError):
            pass
    items = {}
    for ticker, issuer in ISSUERS.items():
        try:
            items[ticker] = build_issuer(ticker, issuer, now)
            print(ticker, items[ticker]["status"], list(items[ticker]["metrics"]), flush=True)
        except RuntimeError as exc:
            old = previous.get(ticker) or {}
            identity_ok = all(old.get(k) == v for k, v in (
                ("ticker", ticker), ("isin", issuer["isin"]), ("cik", issuer["cik"])))
            if identity_ok and old.get("status") in {"metrics-complete", "metrics-partial", "stale-previous"} and old.get("latestFiling"):
                items[ticker] = {**old, "status": "stale-previous", "checkedAt": now,
                                 "lastVerifiedAt": old.get("lastVerifiedAt") or old.get("checkedAt"),
                                 "errors": ["SEC source unavailable: " + str(exc)[:160]]}
            else:
                items[ticker] = {"name": issuer["name"], "ticker": ticker, "isin": issuer["isin"], "cik": issuer["cik"], "status": "source-unavailable", "metrics": {}, "priorMetrics": {}, "derived": {}, "latestFiling": None, "priorFiling": None, "checkedAt": now, "source": "SEC EDGAR Company Facts · XBRL", "errors": [str(exc)[:180]], "investorRelations": issuer["ir"], "reportCurrency": "USD"}
    snapshot = {"schemaVersion": 1, "generatedAt": now, "source": "SEC EDGAR Company Facts · XBRL", "scope": "US/SEC issuer universe; annual XBRL facts only, no estimated valuation", "items": items}
    tmp=OUTPUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    tmp.replace(OUTPUT)

if __name__ == "__main__":
    main()
