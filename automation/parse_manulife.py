"""Read-only Manulife candidate extractor for JavaScript-rendered official tables.

No values are published or committed by this program. The source inventory
is validated separately from v117 application mapping. Never use stale data.
"""
import datetime as dt
import re
import sys
import unicodedata
import unittest
from copy import deepcopy
from validate_rates import japanese_period

JST = dt.timezone(dt.timedelta(hours=9))
BASE = "https://www.manulife.co.jp/ja/individual/rates/"
URLS = {
    "enjoy": BASE + "tanoshimusyushin/int.html",
    "connect": BASE + "miraisyushinv2-1/ln-baseint.html",
}
TITLES = {"enjoy": "未来を楽しむ終身保険", "connect": "未来につなげる終身保険v2"}
COURSES = ("① 告知ありタイプ　基本コース／特定疾病保障コース",
           "② 告知ありタイプ　受取コース",
           "③ 告知なしタイプ　基本コース",
           "④ 告知なしタイプ　受取コース")
CURRENCY = {"円":"JPY", "米ドル":"USD", "豪ドル":"AUD"}
PERIOD = re.compile(r"(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日\s*から\s*(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日")
AGE_SHORT = ["34歳以下","35~39歳","40~44歳","45~49歳","50歳以上"]
AGE_LONG = ["34歳以下"] + [f"{x}~{x+4}歳" for x in range(35,85,5)] + ["85歳以上"]
DOM = """() => {
  let course='', currency='';
  const tables=[];
  for(const t of document.querySelectorAll('h3,h5,table')){
    if(t.tagName==='H5') course=t.textContent.trim();
    if(t.tagName==='H3') currency=t.textContent.trim();
    if(t.tagName!=='TABLE' || !t.closest('.cmp-text__datatable-table')) continue;
    const root=t.closest('.cmp-text');
    if(!root) throw Error('Missing rate context');
    tables.push({course,currency,context:root.textContent.trim(),
      rows:Array.from(t.rows,r=>Array.from(r.cells,c=>c.textContent.trim()))});
  }
  return {title:document.querySelector('h1')?.textContent.trim(),tables};
}"""

def norm(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC",s))

def period_check(context, day):
    matches = {(dt.date(*map(int,m.groups()[:3])),dt.date(*map(int,m.groups()[3:])))
               for m in PERIOD.finditer(context)}
    if matches != {japanese_period(day)}:
        raise ValueError("Source period missing, mixed or stale")

def parse(pid, data, day):
    if norm(data["title"]) != norm(TITLES[pid]):
        raise ValueError("Wrong product")
    tables = data["tables"]
    expected = 1 if pid=="enjoy" else 8
    if len(tables) != expected:
        raise ValueError("Wrong table count")
    records=[]
    found=set()
    for i,t in enumerate(tables):
        period_check(t["context"],day)
        rows = [[norm(c) for c in row] for row in t["rows"]]
        if not rows:
            raise ValueError("Empty table")
        if pid=="enjoy":
            key=("enjoy","")
            headers=["積立利率適用期間","契約通貨米ドル","契約通貨豪ドル"]
            row_headers=["10年","15年"]
            columns=[("USD",None),("AUD",None)]
            plan="定額部分"
        else:
            courses=[norm(s) for s in COURSES]
            if norm(t["course"]) not in courses:
                raise ValueError("Wrong course")
            j=courses.index(norm(t["course"]))
            plan=COURSES[j]
            if j<2:
                key=(j,"")
                headers=["契約年齢"]+["契約通貨"+c for c in CURRENCY]
                row_headers=AGE_SHORT
                columns=[(c,None) for c in CURRENCY.values()]
            else:
                cur=norm(t["currency"])
                if not cur.startswith("契約通貨:") or cur.split(":")[1] not in CURRENCY:
                    raise ValueError("Currency context missing")
                currency=CURRENCY[cur.split(":")[1]]
                key=(j,currency)
                terms=[2,3,5,7,10] if j==2 else [2,5,10]
                headers=["契約年齢"]+[f"第1保険期間({v}年)" for v in terms]
                row_headers=AGE_LONG
                columns=[(currency,v) for v in terms]
        if key in found or rows[0]!=headers or [r[0] for r in rows[1:]]!=row_headers:
            raise ValueError("Duplicate table or changed row/column inventory")
        found.add(key)
        for r in rows[1:]:
            if len(r)!=len(headers):
                raise ValueError("Incomplete row")
            for k,(currency,term) in enumerate(columns,1):
                value=r[k]
                if pid=="connect" and key[0]>=2 and value in ("-","−","ー"):
                    continue
                if not re.fullmatch(r"\d+(?:\.\d+)?%",value):
                    raise ValueError("Non-numeric source cell")
                rate=float(value[:-1])
                if not 0<=rate<=20:
                    raise ValueError("Rate out of range")
                records.append({"product_id":pid,"plan":plan,"currency":currency,
                    "term_years":int(r[0][:-1]) if pid=="enjoy" else term,
                    "age_band":None if pid=="enjoy" else r[0],"rate_percent":rate,
                    "source_value_text":value,"source_url":URLS[pid],
                    "source_locator":f"table {i+1} / {r[0]} / {headers[k]}",
                    "effective_from":japanese_period(day)[0].isoformat(),
                    "effective_through":japanese_period(day)[1].isoformat()})
    if pid=="connect":
        if found != {(0,""),(1,"")} | {(j,c) for j in (2,3) for c in CURRENCY.values()}:
            raise ValueError("Missing course/currency")
        # Each course/currency table must have real rates, never just dashes.
        for j in (2,3):
            for c in CURRENCY.values():
                if not any(r["plan"]==COURSES[j] and r["currency"]==c for r in records):
                    raise ValueError("Empty course/currency rates")
    elif len(records)!=4:
        raise ValueError("Incomplete enjoy rates")
    return records

def live():
    from playwright.sync_api import sync_playwright
    day=dt.datetime.now(JST).date()
    failed=False
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        for pid,url in URLS.items():
            try:
                page=browser.new_page(locale="ja-JP",timezone_id="Asia/Tokyo")
                response=page.goto(url,wait_until="domcontentloaded",timeout=45000)
                if not response or response.status!=200 or page.url!=url:
                    raise ValueError("Official page not accessible")
                page.wait_for_function(
                    """n => document.querySelectorAll('.cmp-text__datatable-table table').length >= n""",
                    arg=1 if pid=="enjoy" else 8, timeout=50000)
                data=page.evaluate(DOM)
                records=parse(pid,data,day)
                print(f"{pid}: current official table parsed; {len(records)} numeric conditions; NOT PUBLISHED")
            except Exception as exc:
                failed=True
                print(f"{pid}: candidate blocked ({type(exc).__name__}); NOT PUBLISHED",file=sys.stderr)
            finally:
                if 'page' in locals(): page.close()
        browser.close()
    return int(failed)

class ParserTests(unittest.TestCase):
    day=dt.date(2026,12,16)
    context="2026年12月16日 から 2026年12月31日 を契約日とする"
    def enjoy(self):
        return {"title":TITLES["enjoy"],"tables":[{"context":self.context,
            "rows":[["積立利率適用期間","契約通貨 米ドル","契約通貨 豪ドル"],["10年","1.01%","1.02%"],["15年","1.03%","1.04%"]]}]}
    def connect(self):
        tables=[]
        for j,course in enumerate(COURSES):
            if j<2:
                tables.append({"course":course,"currency":"","context":self.context,
                    "rows":[["契約年齢"]+["契約通貨 "+c for c in CURRENCY]]+[[a,"1%","2%","3%"] for a in AGE_SHORT]})
            else:
                for c in CURRENCY:
                    terms=[2,3,5,7,10] if j==2 else [2,5,10]
                    tables.append({"course":course,"currency":"契約通貨："+c,"context":self.context,
                        "rows":[["契約年齢"]+[f"第1保険期間（{v}年）" for v in terms]]+[[a]+["1%"]*len(terms) for a in AGE_LONG]})
        return {"title":TITLES["connect"],"tables":tables}
    def test_enjoy_four_rates(self):
        self.assertEqual(len(parse("enjoy",self.enjoy(),self.day)),4)
    def test_connect_all_eight_tables(self):
        self.assertEqual(len(parse("connect",self.connect(),self.day)),318)
    def test_expired_period(self):
        d=self.enjoy()
        d["tables"][0]["context"]="2026年12月1日 から 2026年12月15日"
        with self.assertRaises(ValueError): parse("enjoy",d,self.day)
    def test_changed_currency_header(self):
        d=self.enjoy()
        d["tables"][0]["rows"][0][1]="契約通貨 円"
        with self.assertRaises(ValueError): parse("enjoy",d,self.day)
    def test_duplicate_course_blocked(self):
        d=self.connect()
        d["tables"][1]=deepcopy(d["tables"][0])
        with self.assertRaises(ValueError): parse("connect",d,self.day)
    def test_missing_age_blocked(self):
        d=self.connect()
        d["tables"][3]["rows"].pop()
        with self.assertRaises(ValueError): parse("connect",d,self.day)
    def test_dash_is_not_zero(self):
        d=self.connect()
        d["tables"][3]["rows"][-1][-1]="-"
        self.assertEqual(len(parse("connect",d,self.day)),317)

if __name__=="__main__":
    if "--test" in sys.argv:
        unittest.main(argv=[sys.argv[0]],verbosity=2)
    else:
        sys.exit(live())
