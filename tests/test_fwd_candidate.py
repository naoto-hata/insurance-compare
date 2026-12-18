"""Offline checks based on the public FWD table structure observed Dec 19."""
import datetime as dt
from decimal import Decimal
import pathlib
import sys
import unittest

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"automation"))
from parse_fwd import URL, extract
from monitor_remaining_sources import candidate_status, MAX_BYTES

DAY=dt.date(2026,12,19)
def fixture(period="2026年12月16日～2026年12月31日", values=None):
    values=values or [(10,"1.90%","70.8%","29.2%"),(15,"2.35%","54.6%","45.4%"),(20,"2.80%","40.5%","59.5%")]
    rows="".join(f'<tr><td>{t}年</td><td id="i-rate{t}">{r}</td><td id="f-rate{t}">{f}</td><td id="c-rate{t}">{v}</td></tr>' for t,r,f,v in values)
    return ('<html><h2>FWD円建一時払変額年金</h2><p>年金原資確定部分付変額年金保険</p><p>'+period+'が契約日となるご契約</p><table id="csv_data_table"><thead><tr><th rowspan="2">運用期間</th><th rowspan="2">積立利率<br>(定率部分)</th><th colspan="2">定率部分と運用実績連動部分の割合</th></tr><tr><th>定率部分</th><th>運用実績連動部分</th></tr></thead><tbody>'+rows+'</tbody></table></html>').encode()

class FwdCandidateTests(unittest.TestCase):
    def test_exact_current_conditions(self):
        result=extract(fixture(),DAY)
        self.assertEqual([(r["currency"],r["term_years"],r["rate_percent"],r["fixed_percent"],r["variable_percent"]) for r in result],[
          ("JPY",10,Decimal("1.90"),Decimal("70.8"),Decimal("29.2")),
          ("JPY",15,Decimal("2.35"),Decimal("54.6"),Decimal("45.4")),
          ("JPY",20,Decimal("2.80"),Decimal("40.5"),Decimal("59.5"))])
        self.assertTrue(all("age_band" not in r for r in result))
    def test_old_or_ambiguous_period(self):
        for period in ("2026年12月1日～2026年12月15日","2025年12月16日～2025年12月31日","2026年12月16日～2026年12月30日","12月16日～12月31日","2026年12月16日～2026年12月31日が契約日となるご契約 2026年12月16日～2026年12月31日"):
            with self.subTest(period=period), self.assertRaises(ValueError):
                extract(fixture(period),DAY)
    def test_wrong_product_headers_row_ids_and_missing_values(self):
        for old,new in [("FWD円建一時払変額年金","別商品"),("年金原資確定部分付変額年金保険","別商品"),("積立利率","市場価格調整用利率"),("i-rate15","i-rate20"),("f-rate15","c-rate15"),("10年","15年"),("2.35%",""),("29.2%","30.2%")]:
            with self.subTest(old=old), self.assertRaises(ValueError):
                extract(fixture().replace(old.encode(),new.encode(),1),DAY)
    def test_missing_duplicate_and_hidden_table(self):
        data=fixture()
        for altered in (fixture(values=[(10,"1.9%","70.8%","29.2%")]), data+data, data.replace(b'<table id=',b'<table hidden id='), data.replace(b'</table>',b'')):
            with self.assertRaises(ValueError):
                extract(altered,DAY)
    def test_candidate_never_publishes_and_respects_blocks(self):
        self.assertEqual(candidate_status("fwd",URL,200,fixture(),"text/html",DAY),"FWD_CANDIDATE_3_ROWS_NOT_PUBLISHED")
        self.assertEqual(candidate_status("fwd",URL,403,fixture(),"text/html",DAY),"HTTP_STATUS_REVIEW_REQUIRED")
        self.assertEqual(candidate_status("fwd",URL,200,b'<iframe src="/_Incapsula_Resource"></iframe>',"text/html",DAY),"SECURITY_CHALLENGE_ACCESS_REVIEW_REQUIRED")
        self.assertEqual(candidate_status("fwd",URL,200,fixture()+b"x"*MAX_BYTES,"text/html",DAY),"LARGE_PAGE_ACCESSIBLE_NOT_PARSED")
        self.assertEqual(candidate_status("fwd",URL+"?other",200,fixture(),"text/html",DAY),"FWD_SOURCE_URL_REVIEW_REQUIRED")
        self.assertEqual(candidate_status("fwd",URL,200,fixture("2026年12月1日～2026年12月15日"),"text/html",DAY),"FWD_TABLE_REVIEW_REQUIRED")
if __name__=="__main__":
    unittest.main()
