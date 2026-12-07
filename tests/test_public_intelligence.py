import datetime as dt
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import refresh_public_intelligence as m
import refresh_fundamental_history as h

class TestPublic(unittest.TestCase):
 def test_calendar(self):
  today=dt.date(2026,12,7)
  fed=m.parse_fed("2026 FOMC Meetings December 8-9* 2025 FOMC Meetings December 9-10 2027 FOMC Meetings January 26-27 October 26-27 Monetary Policy Strategy Meeting November 16-17",today)
  self.assertEqual(fed[0]["at"],"2026-12-09T19:00:00Z")
  self.assertEqual(fed[2]["kind"],"strategy")
  self.assertEqual(m.parse_ecb("16/12/2026 Governing Council of the ECB: monetary policy meeting in Frankfurt (Day 1) 17/12/2026 Governing Council of the ECB: monetary policy meeting in Frankfurt (Day 2), followed by press conference",today)[0]["at"],"2026-12-17T13:15:00Z")
  rows=m.parse_bls("Thursday, December 10, 2026 08:30 AM Consumer Price Index for November 2026 Tuesday, December 15, 2026 08:30 AM Producer Price Index",m.BLS,today)
  self.assertEqual(len(rows),2);self.assertEqual(rows[0]["at"],"2026-12-10T13:30:00Z")
 def test_failures(self):
  def fail(url):raise RuntimeError("offline")
  d=m.build(dt.datetime(2026,12,7,tzinfo=m.UTC),{},fail)
  self.assertEqual(d["coverage"],"partial")
  self.assertTrue(all(x["status"]=="unavailable" for x in d["sources"].values()))
 def test_market_scan(self):
  now=dt.datetime(2026,12,7,tzinfo=m.UTC)
  pts=[{"date":(now.date()-dt.timedelta(days=200-i)).isoformat(),"close":100+i} for i in range(200)]
  row={"isin":"TEST","currency":"EUR","exchange":"Xetra","date":pts[-1]["date"],"price":299,"points":pts}
  scan=m.scan_market(now,{"items":{"TEST":row}})
  self.assertEqual(scan["valid"],1);self.assertEqual(scan["up"],1)
  self.assertEqual(m.scan_market(now,{"items":{"TEST":row},"errors":{"TEST":"failed"}})["valid"],0)
  self.assertEqual(m.scan_market(now,{"items":{"TEST":dict(row,date="2026-11-01")}})["valid"],0)
 def test_vintages(self):
  issuer=h.ISSUERS["MSFT"]
  rows=[{"val":100,"start":"2023-07-01","end":"2024-06-30","filed":"2024-07-30","accn":"0000789019-24-000001","form":"10-K","fp":"FY"},
        {"val":110,"start":"2023-07-01","end":"2024-06-30","filed":"2025-07-30","accn":"0000789019-25-000001","form":"10-K","fp":"FY"},
        {"val":999,"start":"2023-07-01","end":"2024-06-30","filed":"2027-07-30","accn":"0000789019-27-000001","form":"10-K","fp":"FY"}]
  payload={"cik":789019,"facts":{"us-gaap":{"RevenueFromContractWithCustomerExcludingAssessedTax":{"units":{"USD":rows}}}}}
  data=h.collect(payload,issuer,dt.date(2026,12,7))
  self.assertEqual([x["value"] for x in data["revenue"]],[100,110])
  with self.assertRaises(ValueError):h.collect(payload,h.ISSUERS["AAPL"],dt.date(2026,12,7))
if __name__=="__main__":unittest.main()
