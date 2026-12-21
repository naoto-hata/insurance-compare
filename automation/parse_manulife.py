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
    const visible=t.getClientRects().length>0 && getComputedStyle(t).visibility==='visible';
    tables.push({course,currency,visible,context:(visible?root.innerText:root.textContent).trim(),
      rows:Array.from(t.rows,r=>Array.from(r.cells,c=>(visible?c.innerText:c.textContent).trim()))});
  }
  const title=document.querySelector('h1');
  return {title:title?.getClientRects().length?title.innerText.trim():'',tables};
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
        context = norm(t["context"])
        expected_context = ("を契約日または積立利率更改日とするご契約の積立利率適用期間に適用される積立利率(定額部分)"
                            if pid=="enjoy" else "を契約日とするご契約に適用される積立利率")
        if expected_context not in context:
            raise ValueError("Rate type or applicability context changed")
        # The 19 application conditions must be visible on the initial public page.
        # Other course tabs are candidate-only inventory, not app rate evidence.
        if (pid=="enjoy" or norm(t["course"])==norm(COURSES[0])) and t.get("visible") is not True:
            raise ValueError("Application table not visible")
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


def app_records(pid, records, digest, stamp, snapshot):
    """Map ONLY the already supported application conditions to official cells."""
    selected=[]
    age_bounds=dict(zip(AGE_SHORT,[(30,34),(35,39),(40,44),(45,49),(50,90)]))
    for r in records:
        if pid=="enjoy":
            term=r["term_years"]
            lo,hi=15,{10:80,15:87}[term]
            label=f"定額部分／{term}年"
            term=f"{term}年"
        else:
            if r["plan"]!=COURSES[0]:
                continue
            lo,hi=age_bounds[r["age_band"]]
            label="告知あり／基本コース"
            term="契約年齢・通貨別"
        selected.append({"product_id":pid,"currency":r["currency"],"label":label,
            "term":term,"lo":lo,"hi":hi,"value":r["rate_percent"],"payout":None,
            "period":r["effective_from"]+"～"+r["effective_through"],
            "source_url":r["source_url"],"source_sha256":digest,
            "source_locator":r["source_locator"],"source_value_text":r["source_value_text"],
            "extraction_method":"official_html_table","source_observed_at":stamp})
    from stage_rates import dimension
    archived=[r for r in snapshot["rates"] if r["product_id"]==pid]
    if len(selected)!={"enjoy":4,"connect":15}[pid] or len(archived)!=len(selected):
        raise ValueError("Application inventory changed")
    if {dimension(r) for r in archived}!={dimension(r) for r in selected}:
        raise ValueError("Application mapping differs from archived dimensions")
    return selected

def live():
    import hashlib
    import json
    import pathlib
    from extract_single_rates import extract, load_embedded_single
    from stage_rates import stage
    from playwright.sync_api import sync_playwright
    root=pathlib.Path(__file__).resolve().parents[1]
    snapshot=extract(load_embedded_single(root))
    sources=json.loads((root/"automation/sources.json").read_text(encoding="utf-8"))
    day=dt.datetime.now(JST).date()
    failed=False
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        for pid,url in URLS.items():
            try:
                page=browser.new_page(locale="ja-JP",timezone_id="Asia/Tokyo")
                response=page.goto(url,wait_until="domcontentloaded",timeout=45000)
                if not response or response.status!=200 or page.url!=url:
                    print(f"{pid}: source navigation HTTP {response.status if response else 'unknown'}; expected URL match={page.url==url}",file=sys.stderr)
                    raise ValueError("Official page not accessible")
                page.wait_for_function(
                    """n => document.querySelectorAll('.cmp-text__datatable-table table').length >= n""",
                    arg=1 if pid=="enjoy" else 8, timeout=50000)
                data=page.evaluate(DOM)
                records=parse(pid,data,day)
                # Hash rendered official HTML without persisting or exposing it.
                digest=hashlib.sha256(page.content().encode("utf-8")).hexdigest()
                stamp=dt.datetime.now(JST).isoformat(timespec="seconds")
                mapped=app_records(pid,records,digest,stamp,snapshot)
                validated=stage(snapshot,sources,{"sources":[{"id":pid,"status":"reachable",
                    "sha256":digest,"checked_at_jst":stamp}]},{"records":mapped},day)
                print(f"{pid}: {len(records)} official numeric cells; {len(validated['records'])} app conditions validated; NOT PUBLISHED")
            except Exception as exc:
                failed=True
                known={"Wrong product","Wrong table count","Source period missing, mixed or stale","Official page not accessible","Application inventory changed","Application mapping differs from archived dimensions","Duplicate table or changed row/column inventory","Missing course/currency","Wrong course","Currency context missing","Non-numeric source cell","Empty course/currency rates","Incomplete enjoy rates","Incomplete row","Rate out of range","Rate type or applicability context changed","Application table not visible"}
                reason=str(exc) if type(exc) is ValueError and str(exc) in known else type(exc).__name__
                print(f"{pid}: candidate blocked ({reason}); NOT PUBLISHED",file=sys.stderr)
            finally:
                if 'page' in locals(): page.close()
        browser.close()
    return int(failed)

APP_FIXTURE = {"enjoy":[["USD","定額部分／10年","10年",15,80],["AUD","定額部分／10年","10年",15,80],["USD","定額部分／15年","15年",15,87],["AUD","定額部分／15年","15年",15,87]],"connect":[["JPY","告知あり／基本コース","契約年齢・通貨別",30,34],["USD","告知あり／基本コース","契約年齢・通貨別",30,34],["AUD","告知あり／基本コース","契約年齢・通貨別",30,34],["JPY","告知あり／基本コース","契約年齢・通貨別",35,39],["USD","告知あり／基本コース","契約年齢・通貨別",35,39],["AUD","告知あり／基本コース","契約年齢・通貨別",35,39],["JPY","告知あり／基本コース","契約年齢・通貨別",40,44],["USD","告知あり／基本コース","契約年齢・通貨別",40,44],["AUD","告知あり／基本コース","契約年齢・通貨別",40,44],["JPY","告知あり／基本コース","契約年齢・通貨別",45,49],["USD","告知あり／基本コース","契約年齢・通貨別",45,49],["AUD","告知あり／基本コース","契約年齢・通貨別",45,49],["JPY","告知あり／基本コース","契約年齢・通貨別",50,90],["USD","告知あり／基本コース","契約年齢・通貨別",50,90],["AUD","告知あり／基本コース","契約年齢・通貨別",50,90]]}

class ParserTests(unittest.TestCase):
    day=dt.date(2026,12,16)
    context="2026年12月16日 から 2026年12月31日 を契約日とするご契約に適用される積立利率"
    def enjoy(self):
        return {"title":TITLES["enjoy"],"tables":[{"context":"2026年12月16日 から 2026年12月31日 を契約日または積立利率更改日とするご契約の積立利率適用期間に適用される積立利率（定額部分）","visible":True,
            "rows":[["積立利率適用期間","契約通貨 米ドル","契約通貨 豪ドル"],["10年","1.01%","1.02%"],["15年","1.03%","1.04%"]]}]}
    def connect(self):
        tables=[]
        for j,course in enumerate(COURSES):
            if j<2:
                tables.append({"course":course,"currency":"","context":self.context,"visible":True,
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
    def test_wrong_rate_type_blocked(self):
        d=self.enjoy()
        d["tables"][0]["context"]=d["tables"][0]["context"].replace("積立利率（定額部分）","市場価格調整用利率")
        with self.assertRaisesRegex(ValueError,"Rate type"): parse("enjoy",d,self.day)
    def test_hidden_application_table_blocked(self):
        for pid,d in [("enjoy",self.enjoy()),("connect",self.connect())]:
            d["tables"][0]["visible"]=False
            with self.assertRaisesRegex(ValueError,"not visible"): parse(pid,d,self.day)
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


    def test_application_mapping(self):
        snapshot={"rates":[]}
        for pid,d in [("enjoy",self.enjoy()),("connect",self.connect())]:
            for row in APP_FIXTURE[pid]:
                c, label, term, lo, hi = row
                snapshot["rates"].append({"product_id":pid,"currency":c,"label":label,
                    "term":term,"age_min":lo,"age_max":hi,"payout":None})
            mapped=app_records(pid,parse(pid,d,self.day),"a"*64,"2026-12-16T10:00:00+09:00",snapshot)
            self.assertEqual(len(mapped),4 if pid=="enjoy" else 15)
            self.assertTrue(all("受取" not in r["label"] for r in mapped))
        snapshot["rates"][-1]["age_max"]=91
        with self.assertRaises(ValueError):
            app_records("connect",parse("connect",self.connect(),self.day),"a"*64,"2026-12-16T10:00:00+09:00",snapshot)

if __name__=="__main__":
    if "--test" in sys.argv:
        unittest.main(argv=[sys.argv[0]],verbosity=2)
    else:
        sys.exit(live())
