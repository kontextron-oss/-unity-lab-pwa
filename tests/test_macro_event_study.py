import datetime as dt
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import macro_event_study as m
class TestMacro(unittest.TestCase):
 def test_fed(self):
  t="October 28, 2026 Federal Reserve issues FOMC statement The Committee decided to maintain the target range for the federal funds rate at 3-3/4 to 4 percent."
  self.assertEqual(m.parse_fed(t,dt.date(2026,10,28)),{"fedLower":3.75,"fedUpper":4.0})
  self.assertEqual(m.parse_fed(t.replace("maintain","raise").replace("at 3-3/4 to 4","by 1/4 percentage point to 4 to 4-1/4"),dt.date(2026,10,28))["fedUpper"],4.25)
  with self.assertRaises(ValueError):m.parse_fed(t,dt.date(2026,12,9))
 def test_ecb(self):
  t="29 October 2026 Monetary policy decisions The interest rates on the deposit facility, the main refinancing operations and the marginal lending facility will remain unchanged at 2.50%, 2.65% and 2.90% respectively."
  self.assertEqual(m.parse_ecb(t,dt.date(2026,10,29)),{"ecbDeposit":2.5})
 def test_cpi(self):
  t="November 10, 2026 Consumer Price Index The Consumer Price Index for All Urban Consumers (CPI-U) increased 0.4 percent on a seasonally adjusted basis in October after rising 0.6 percent in September, the U.S. Bureau of Labor Statistics reported today. The index for all items less food and energy rose 0.3 percent in October, as it did in September."
  self.assertEqual(m.parse_cpi(t,dt.date(2026,11,10)),{"cpiMoM":.4,"coreCpiMoM":.3})
  t=t.replace("increased 0.4 percent","decreased 0.4 percent")
  self.assertEqual(m.parse_cpi(t,dt.date(2026,11,10))["cpiMoM"],-.4)
 def test_jobs(self):
  t="December 4, 2026 THE EMPLOYMENT SITUATION Total nonfarm payroll employment was essentially unchanged in November (-6,000), and the unemployment rate changed little at 4.0 percent, the U.S. Bureau of Labor Statistics reported today."
  self.assertEqual(m.parse_jobs(t,dt.date(2026,12,4)),{"payrolls":-6000,"unemployment":4.0})
 def test_freeze_and_surprise(self):
  event={"id":"fed-2026-12-09","at":"2026-12-09T19:00:00Z","end":"2026-12-09T21:00:00Z","kind":"rate"}
  reg={"items":{event["id"]:[{"metric":"fedUpper","unit":"percent","value":4.25,"publishedDay":"2026-12-02","kind":"economist-survey","source":"https://www.reuters.com/example"}]}}
  now=m.instant("2026-12-07T18:50:00Z");x=m.freeze_expectations(event,[],reg,now)
  self.assertEqual(len(x),1)
  self.assertEqual(m.freeze_expectations(event,[],reg,m.instant("2026-12-09T19:01:00Z")),[])
  self.assertEqual(m.freeze_expectations(event,x,{},m.instant("2026-12-09T19:01:00Z")),x)
  self.assertIsNone(m.actual(event,now,lambda u:None))
  a={"observedAt":"2026-12-09T19:10:00Z","scheduledAt":event["at"],"metrics":{"fedUpper":4.5}}
  self.assertEqual(m.surprise(event,x,a)[0]["deltaBps"],25)
  a["observedAt"]="2026-12-09T18:59:00Z"
  self.assertEqual(m.surprise(event,x,a),[])
 def test_market_no_event_day(self):
  e={"at":"2026-12-09T19:00:00Z","end":"2026-12-09T21:00:00Z"}
  market={"items":{"X":{"isin":"X","currency":"EUR","exchange":"Xetra","completedSessionOnly":True,"points":[{"date":"2026-12-08","close":100},{"date":"2026-12-09","close":120},{"date":"2026-12-10","close":105}]}}}
  x=m.daily_reaction(e,market,{},m.instant("2026-12-11T01:00:00Z"))
  self.assertEqual(x["X"]["returnPct"],5)
  self.assertEqual(m.daily_reaction(e,market,{},m.instant("2026-12-10T21:00:00Z")),{})

 def test_ecb_direct_and_dated_press_page(self):
  e=m.seed_events()[1];d=m.instant("2026-12-07T18:55:00Z")
  body="<p>29 October 2026 Monetary policy decisions The interest rates on the deposit facility, the main refinancing operations and the marginal lending facility will remain unchanged at 2.50%, 2.65% and 2.90% respectively.</p>"
  self.assertEqual(m.actual(e,d,lambda url:body)["metrics"],{"ecbDeposit":2.5})
  e={**e,"source":m.ECB_LIST}
  def fetch(url):
   if "press_conference" in url:return '<a href="/press/pr/date/2026/html/ecb.mp261029~9a493adf17.en.html">Press release</a>'
   if "ecb.mp261029" in url:return body
   raise RuntimeError("offline")
  self.assertEqual(m.actual(e,d,fetch)["metrics"]["ecbDeposit"],2.5)
 def test_bls_summary_date_and_series_not_release(self):
  e=m.seed_events()[2];d=m.instant("2026-12-07T18:55:00Z")
  body="November 10, 2026 Consumer Price Index The Consumer Price Index for All Urban Consumers (CPI-U) increased 0.4 percent on a seasonally adjusted basis in October after rising 0.6 percent in September, the U.S. Bureau of Labor Statistics reported today. The index for all items less food and energy rose 0.3 percent in October."
  def fetch(url):
   if url.endswith(".nr0.htm"):return body
   raise RuntimeError("archive unavailable")
  self.assertEqual(m.actual(e,d,fetch)["metrics"]["cpiMoM"],.4)
  def row(month,v):return {"year":"2026","period":month,"value":str(v)}
  series={"status":"REQUEST_SUCCEEDED","Results":{"series":[{"seriesID":"CUSR0000SA0","data":[row("M09",100),row("M10",100.4)]},{"seriesID":"CUSR0000SA0L1E","data":[row("M09",100),row("M10",100.3)]}]}}
  x=m.series_crosscheck(e,d,series)
  self.assertEqual(x["metrics"],{"cpiMoM":.4,"coreCpiMoM":.3})
  self.assertFalse(x["initialRelease"])
  self.assertEqual(m.surprise(e,[],x),[])
  self.assertIsNone(m.series_crosscheck(e,m.instant("2026-11-10T13:29:00Z"),series))

if __name__=="__main__":unittest.main()
