import datetime as dt
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import refresh_market as m
import refresh_fx as f
class FeedTests(unittest.TestCase):
 def test_completed_daily(self):
  now=dt.datetime(2026,12,7,15,tzinfo=dt.timezone.utc)
  old=dt.datetime(2026,12,4,8,tzinfo=dt.timezone.utc)
  today=dt.datetime(2026,12,7,8,tzinfo=dt.timezone.utc)
  end=dt.datetime(2026,12,7,16,30,tzinfo=dt.timezone.utc)
  chart={"meta":{"exchangeTimezoneName":"Europe/Berlin","currentTradingPeriod":{"regular":{"end":end.timestamp()}}},"timestamp":[old.timestamp(),today.timestamp()],"indicators":{"quote":[{"close":[100,110]}]}}
  self.assertEqual(len(m.completed_daily_points(chart,now)),1)
  self.assertEqual(len(m.completed_daily_points(chart,end+dt.timedelta(minutes=6))),2)
  chart["meta"].pop("currentTradingPeriod")
  self.assertEqual(len(m.completed_daily_points(chart,now)),1)
 def test_fx(self):
  raw=b'<root><Cube time="2026-12-04"><Cube currency="USD" rate="1.25"/><Cube currency="CHF" rate="0.8"/></Cube><Cube time="2027-01-01"><Cube currency="USD" rate="2"/><Cube currency="CHF" rate="1"/></Cube></root>'
  days=f.parse_history(raw,dt.date(2026,12,7))
  self.assertEqual(days,{"2026-12-04":{"EUR":1.0,"USD":.8,"CHF":1.25}})
if __name__=="__main__":unittest.main()
