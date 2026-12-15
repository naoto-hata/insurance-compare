import datetime as dt
import unittest
from parse_sony import extract

DAY=dt.date(2026,12,16)
def fixture(period="2026年12月16日～2026年12月31日"):
    rows="<tr><td rowspan='2'>10年</td><td>74歳以下</td><td>4.43％</td><td>I</td></tr><tr><td>75歳以上</td><td>4.37％</td><td>I</td></tr><tr><td rowspan='2'>20年</td><td>74歳以下</td><td>4.69％</td><td>I</td></tr><tr><td>75歳以上</td><td>4.61％</td><td>I</td></tr><tr><td>30年</td><td>70歳以下</td><td>4.72％</td><td>I</td></tr>"
    return ("<h1>指定通貨建積立利率更改型一時払終身保険（無告知型）</h1><p>"+period+"</p><h2>取扱通貨：米ドル</h2><table>"+rows+"</table><h2>取扱通貨：日本円</h2><table>"+rows+"</table>").encode()
class SonyTests(unittest.TestCase):
    def test_complete(self):
        self.assertEqual(len(extract(fixture(),DAY)),10)
    def test_old_period(self):
        with self.assertRaises(ValueError): extract(fixture("2026年12月1日～2026年12月15日"),DAY)
    def test_missing_period(self):
        with self.assertRaises(ValueError): extract(fixture(""),DAY)
    def test_missing_row(self):
        with self.assertRaises(ValueError): extract(fixture().replace("<td>70歳以下</td>".encode(),"<td>不明</td>".encode(),1),DAY)
    def test_wrong_product(self):
        with self.assertRaises(ValueError): extract(fixture().replace("無告知型".encode(),b"other"),DAY)
if __name__=="__main__": unittest.main()
