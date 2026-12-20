import datetime as dt
import unittest
from parse_sony import extract, selected_period

DAY=dt.date(2026,12,21)
USD=("4.43","4.37","4.69","4.61","4.72")
JPY=("1.44","1.42","2.39","2.38","2.91")

def fixture(year="2026",period="12月16日～12月末日",explicit=True):
    def table(ident, currency, rates):
        r="<tr><th>積立利率<br>保証期間</th><th>契約年齢<br>範囲</th><th>積立利率*1</th><th>解約控除率<br>区分*2</th></tr>"
        for (term,age,span),rate in zip(((10,"74歳以下",2),(None,"75歳以上",1),(20,"74歳以下",2),(None,"75歳以上",1),(30,"70歳以下",1)),rates):
            t=f'<th rowspan="{span}">{term}年</th>' if term else ""
            r+=f'<tr>{t}<th>{age}</th><td>{rate}％</td><td>Ⅰ</td></tr>'
        return f'<p>取扱通貨：{currency}</p><table id="{ident}"><tbody>{r}</tbody></table>'
    selected=" selected" if explicit else ""
    return ('<h1>指定通貨建積立利率更改型一時払終身保険（無告知型）</h1>'
            f'<select id="apply_year"><option>選択</option><option selected>{year}</option></select>'
            f'<select id="apply_monthday"><option>選択してください</option><option>12月1日～12月15日</option><option{selected}>{period}</option></select>'
            +table("PastUsRiritu","米ドル",USD)+table("PastJpRiritu","日本円",JPY)
            +'<p>初期円換算死亡保険金最低保証特約を付加する場合には積立利率から別途この特約に要する率が控除されます。</p>').encode()

class SonyTests(unittest.TestCase):
    def test_complete(self):
        rows=extract(fixture(),DAY)
        self.assertEqual(len(rows),10)
        self.assertEqual([r["rate_percent"] for r in rows],list(map(float,USD+JPY)))
        self.assertEqual([r["currency"] for r in rows],["USD"]*5+["JPY"]*5)
        self.assertEqual({r["source_period_label"] for r in rows},{"2026年12月16日～12月末日"})
    def test_old_period(self):
        with self.assertRaises(ValueError): extract(fixture(period="12月1日～12月15日"),DAY)
    def test_wrong_year(self):
        with self.assertRaises(ValueError): extract(fixture(year="2025"),DAY)
    def test_unselected_month_even_when_current_option_exists(self):
        with self.assertRaises(ValueError): extract(fixture(explicit=False),DAY)
    def test_ambiguous_selection(self):
        with self.assertRaises(ValueError): extract(fixture().replace(b"<option>12",b"<option selected>12"),DAY)
    def test_missing_row(self):
        with self.assertRaises(ValueError): extract(fixture().replace("<th>70歳以下</th>".encode(),"<th>不明</th>".encode(),1),DAY)
    def test_wrong_product(self):
        with self.assertRaises(ValueError): extract(fixture().replace("無告知型".encode(),b"other"),DAY)
    def test_currency_id_caption_mismatch(self):
        with self.assertRaises(ValueError): extract(fixture().replace(b"PastUsRiritu",b"PastJpRiritu",1),DAY)
    def test_wrong_rows_headers_and_hidden_table(self):
        for a,b in (("積立利率*1","基準金利"),("rowspan=\"2\"","rowspan=\"1\""),("75歳以上","74歳以下"),("4.43％",""),('<table id="PastUsRiritu"','<table hidden id="PastUsRiritu"'),("控除されます","")):
            with self.subTest(a=a),self.assertRaises(ValueError):
                extract(fixture().replace(a.encode(),b.encode(),1),DAY)
    def test_boundary_and_leap_year(self):
        self.assertEqual(selected_period("2028","2月16日～2月末日",dt.date(2028,2,29)),"2028年2月16日～2月末日")
        self.assertEqual(selected_period("2027","1月1日～1月15日",dt.date(2027,1,1)),"2027年1月1日～1月15日")
        with self.assertRaises(ValueError): selected_period("2026","12月16日～12月末日",dt.date(2027,1,1))
if __name__=="__main__": unittest.main()
