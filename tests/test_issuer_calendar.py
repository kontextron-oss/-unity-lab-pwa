import datetime as dt
import importlib.util
import pathlib
import unittest

path=pathlib.Path(__file__).resolve().parents[1]/"scripts"/"refresh_issuer_calendar.py"
spec=importlib.util.spec_from_file_location("issuer_calendar",path)
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class IssuerCalendarTests(unittest.TestCase):
    def test_european_pilot_sources_are_registered(self):
        for ticker in ("ABBN","SIE","JEN","SU","MSFT"):
            self.assertIn(ticker,mod.ISSUERS)
            self.assertTrue(mod.ISSUERS[ticker]["url"].startswith("https://"))

    def test_every_monitored_issuer_has_a_report_source(self):
        self.assertGreaterEqual(len(mod.ISSUERS),9)
        for issuer in mod.ISSUERS.values():
            self.assertTrue(issuer["annualReportUrl"].startswith("https://"))

    def test_german_results_date_is_confirmed(self):
        raw="<table><tr><td>10.11.2026</td><td>Quarterly Statement January - September 2026</td></tr></table>"
        self.assertEqual(mod.next_event(raw,dt.date(2026,11,5)),"2026-11-10")

    def test_german_roadshow_is_not_an_earnings_date(self):
        raw="<table><tr><td>12.11.2026</td><td>Roadshow London</td></tr></table>"
        self.assertEqual(mod.next_event(raw,dt.date(2026,11,5)),"")

    def test_english_financial_results_date_is_confirmed(self):
        raw="<p>Upcoming event: February 11, 2027 – 1st quarter financial results</p>"
        self.assertEqual(mod.next_event(raw,dt.date(2026,11,5)),"2027-02-11")

    def test_final_non_results_event_cannot_use_page_footer(self):
        raw="December 1, 2026 UBS Industrials Conference " + ("x" * 300) + " Financial results"
        self.assertEqual(mod.next_event(raw,dt.date(2026,11,5),),"")

    def test_abb_year_sections(self):
        raw="<h2>2026</h2><h3>January 29</h3><p>Q4 and FY 2025 results</p><h2>2027</h2><h3>March 25</h3><p>Annual General Meeting</p><h3>January 28</h3><p>Q4 and FY 2026 results</p><h2>Explore previous events</h2>"
        self.assertEqual(mod.merge_event(mod.event_candidates(raw,dt.date(2026,12,7),"abb"))["date"],"2027-01-28")
    def test_schneider_reverse_row(self):
        raw="<table><tr><td>Full-Year Results February 18, 2027</td><td>NA</td></tr><tr><td>Roadshow February 10, 2027</td></tr></table>"
        self.assertEqual(mod.merge_event(mod.event_candidates(raw,dt.date(2026,12,7),"schneider"))["date"],"2027-02-18")
    def test_energy_german_fy(self):
        raw="<table><tr><td>10. Dezember 2026</td><td>Veröffentlichung Geschäftsbericht 2026</td></tr><tr><td>11. Februar 2027</td><td>Q1 FY2027</td></tr></table>"
        self.assertEqual(mod.merge_event(mod.event_candidates(raw,dt.date(2026,12,7),"energy"))["date"],"2027-02-11")
    def test_gev_and_preliminary(self):
        raw="<h3>January 27 2027 7:30 am - 8:30 am EST</h3><p>4th Quarter 2026 Earnings Webcast</p>"
        self.assertEqual(mod.merge_event(mod.event_candidates(raw,dt.date(2026,12,7),"gev"))["date"],"2027-01-27")
        raw="<p>3 February 2027* Earnings Release for the First Quarter of the 2027 Fiscal Year</p>"
        r=mod.merge_event(mod.event_candidates(raw,dt.date(2026,12,7),"infineon"))
        self.assertTrue(r["tentative"])
    def test_ignored_script_and_footer(self):
        raw="<script>February 5, 2027 earnings</script><footer>February 4, 2027 financial results</footer>"
        self.assertEqual(mod.next_event(raw,dt.date(2026,12,7)),"")
    def test_siemens_abbreviated_month_and_agm(self):
        raw="<table><tr><td>Feb. 11, 2027</td><td>Munich</td><td>1st quarter results fiscal year 2027 Annual General Meeting (tbc)</td></tr><tr><td>May 13, 2027</td><td>2nd quarter results fiscal year 2027</td></tr></table>"
        self.assertEqual(mod.merge_event(mod.event_candidates(raw,dt.date(2026,12,7),"siemens"))["date"],"2027-02-11")
    def test_preliminary_figures_are_not_tentative_dates(self):
        raw="<table><tr><td>11.02.2027</td><td>Jena</td><td>Publication of preliminary results 2026</td></tr></table>"
        r=mod.merge_event(mod.event_candidates(raw,dt.date(2026,12,7),"jenoptik"))
        self.assertEqual(r["date"],"2027-02-11");self.assertFalse(r["tentative"])
if __name__=="__main__":
    unittest.main()
