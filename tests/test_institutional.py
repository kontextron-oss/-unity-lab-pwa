import datetime as dt
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import refresh_institutional as m
class Holdings(unittest.TestCase):
 def test_periods(self):
  self.assertEqual(m.qends(dt.date(2026,12,7)),["2026-06-30","2026-09-30"])
  self.assertEqual(m.qends(dt.date(2026,10,7)),["2026-03-31","2026-06-30"])
 def test_identity_and_amendments(self):
  sub={"cik":1422849,"filings":{"recent":{"form":["13F-HR"],"reportDate":["2026-09-30"],"filingDate":["2026-11-13"],"accessionNumber":["0001422849-26-000169"]}}}
  self.assertEqual(m.choose(sub,"0001422849","2026-09-30",dt.date(2026,12,7))[0],"2026-11-13")
  for k in sub["filings"]["recent"]:sub["filings"]["recent"][k]*=2
  sub["filings"]["recent"]["form"][1]="13F-HR/A"
  with self.assertRaises(ValueError):m.choose(sub,"0001422849","2026-09-30",dt.date(2026,12,7))
 def test_complete_table(self):
  cover='<edgarSubmission><cik>0001422849</cik><periodOfReport>09-30-2026</periodOfReport><reportType>13F HOLDINGS REPORT</reportType><otherIncludedManagersCount>0</otherIncludedManagersCount><tableEntryTotal>2</tableEntryTotal><form13FFileNumber>028-12786</form13FFileNumber></edgarSubmission>'
  row='<infoTable><cusip>36828A101</cusip><titleOfClass>COM</titleOfClass><shrsOrPrnAmt><sshPrnamt>200</sshPrnamt><sshPrnamtType>SH</sshPrnamtType></shrsOrPrnAmt></infoTable>'
  opt=row.replace("</infoTable>","<putCall>Call</putCall></infoTable>")
  raw="<DOCUMENT><XML>"+cover+"</XML></DOCUMENT><DOCUMENT><XML><informationTable>"+row+opt+"</informationTable></XML></DOCUMENT>"
  data=m.parse_submission(raw,"0001422849","2026-09-30")
  self.assertEqual(data["holdings"]["US36828A1016"]["shares"],200)
  self.assertNotIn("US0378331005",data["holdings"])
  with self.assertRaises(ValueError):m.parse_submission(raw.replace("<tableEntryTotal>2","<tableEntryTotal>3"),"0001422849","2026-09-30")
if __name__=="__main__":unittest.main()
