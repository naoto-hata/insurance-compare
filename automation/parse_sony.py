"""Sony official rate-table candidate extractor. Never publishes rates.

The live page exposes separate year and month/day selectors. A raw HTML
response is NOT evidence of the active period if a selection is assigned
only at runtime. Do not execute remote scripts or infer the selected option.
"""
import calendar
import datetime as dt
import re
import unicodedata
from html.parser import HTMLParser
from validate_rates import japanese_period

URL = "https://www.sonylife.co.jp/rate/accumulation_interest_rate"
PRODUCT = "指定通貨建積立利率更改型一時払終身保険(無告知型)"
SELECT_IDS = {"apply_year", "apply_monthday"}
TABLE_IDS = {"PastUsRiritu":("USD","取扱通貨:米ドル"), "PastJpRiritu":("JPY","取扱通貨:日本円")}
HEAD = ["積立利率保証期間","契約年齢範囲","積立利率*1","解約控除率区分*2"]
VOID = {"area","base","br","col","embed","hr","img","input","link","meta","param","source","track","wbr"}
EXPECTED = ((10,"74歳以下",True),(10,"75歳以上",False),(20,"74歳以下",True),(20,"75歳以上",False),(30,"70歳以下",True))

def norm(text):
    return re.sub(r"\s+","",unicodedata.normalize("NFKC",text))

def selected_period(year, monthday, day):
    year, monthday = norm(year), norm(monthday)
    if not re.fullmatch(r"20\d{2}",year):
        raise ValueError("Missing explicit selected year")
    m = re.fullmatch(r"(\d{1,2})月(\d{1,2})日(?:~|〜|～)(\d{1,2})月(?:(\d{1,2})日|末日)",monthday)
    if not m:
        raise ValueError("Missing explicit selected month/day")
    y = int(year)
    mo, d, endmo = map(int,m.groups()[:3])
    if mo != endmo:
        raise ValueError("Cross-month period")
    end = int(m[4]) if m[4] else calendar.monthrange(y,mo)[1]
    dates = dt.date(y,mo,d), dt.date(y,endmo,end)
    if dates != japanese_period(day):
        raise ValueError("Selected period is not the current half-month")
    return f"{year}年"+monthday.replace("~","～").replace("〜","～")

class SonyTable(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack=[]; self.text=[]; self.selects={}; self.tables={}
        self.select=None; self.option=None; self.table=None; self.row=None; self.cell=None

    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        hidden=bool(self.stack and self.stack[-1][1]) or tag in {"script","style","template","noscript"} or "hidden" in a or a.get("aria-hidden")=="true" or bool(re.search(r"display\s*:\s*none|visibility\s*:\s*hidden",a.get("style") or "",re.I))
        if tag not in VOID:
            self.stack.append((tag,hidden))
        if hidden:
            return
        if tag=="select" and a.get("id") in SELECT_IDS:
            ident=a["id"]
            if ident in self.selects or self.select:
                raise ValueError("Duplicate selectors")
            self.select=ident; self.selects[ident]=[]
        if tag=="option" and self.select:
            if self.option is not None:
                raise ValueError("Invalid option structure")
            self.option=("selected" in a,[])
        if tag=="table" and a.get("id") in TABLE_IDS:
            ident=a["id"]
            if ident in self.tables or self.table:
                raise ValueError("Duplicate rate tables")
            # The nearest visible caption must agree with the table ID.
            if not norm("".join(self.text)).endswith(TABLE_IDS[ident][1]):
                raise ValueError("Missing or mismatched currency caption")
            self.table=ident; self.tables[ident]=[]
        elif tag=="table" and self.table:
            raise ValueError("Nested rate table")
        if self.table and tag=="tr":
            if self.row is not None:
                raise ValueError("Nested rate row")
            self.row=[]
        if self.table and tag in {"th","td"}:
            if self.row is None or self.cell is not None:
                raise ValueError("Invalid rate cell")
            self.cell=(tag,a.get("rowspan","1"),a.get("colspan","1"),[])

    def handle_data(self,data):
        if self.stack and self.stack[-1][1]:
            return
        if self.option is not None:
            self.option[1].append(data)
        if any(tag=="select" for tag,_ in self.stack):
            return
        self.text.append(data)
        if self.cell is not None:
            self.cell[3].append(data)

    def handle_endtag(self,tag):
        hidden=bool(self.stack and self.stack[-1][1])
        for i in range(len(self.stack)-1,-1,-1):
            if self.stack[i][0]==tag:
                del self.stack[i:]
                break
        if hidden:
            return
        if tag=="option" and self.option is not None:
            if self.option[0]:
                self.selects[self.select].append(norm("".join(self.option[1])))
            self.option=None
        if tag=="select" and self.select:
            if self.option is not None:
                raise ValueError("Incomplete selected option")
            self.select=None
        if tag in {"th","td"} and self.cell is not None:
            if self.cell[0]!=tag:
                raise ValueError("Invalid cell close")
            self.row.append(self.cell[:3]+(norm("".join(self.cell[3])),)); self.cell=None
        if tag=="tr" and self.table:
            if self.row is None or self.cell is not None:
                raise ValueError("Incomplete row")
            self.tables[self.table].append(self.row); self.row=None
        if tag=="table" and self.table:
            if self.row is not None or self.cell is not None:
                raise ValueError("Incomplete rate table")
            self.table=None

def extract(raw,day):
    p=SonyTable(); p.feed(raw.decode("utf-8-sig")); p.close()
    text=norm("".join(p.text))
    if PRODUCT not in text or "初期円換算死亡保険金最低保証特約" not in text or "積立利率から別途この特約に要する率が控除されます" not in text:
        raise ValueError("Wrong product or rider caveat missing")
    if set(p.selects)!=SELECT_IDS or any(len(v)!=1 for v in p.selects.values()) or p.select:
        raise ValueError("Raw HTML does not establish both active selections")
    label=selected_period(p.selects["apply_year"][0],p.selects["apply_monthday"][0],day)
    if set(p.tables)!=set(TABLE_IDS) or p.table:
        raise ValueError("Incomplete currency tables")
    rows=[]
    for ident,(currency,_) in TABLE_IDS.items():
        table=p.tables[ident]
        if len(table)!=6 or table[0]!=[("th","1","1",x) for x in HEAD]:
            raise ValueError("Wrong rate table headers or count")
        for (term,age,first),row in zip(EXPECTED,table[1:]):
            if len(row)!=(4 if first else 3):
                raise ValueError("Unexpected rate row")
            if first:
                expected_span="2" if term in (10,20) else "1"
                if row[0]!=("th",expected_span,"1",f"{term}年"):
                    raise ValueError("Wrong term or rowspan")
                row=row[1:]
            if row[0]!=("th","1","1",age) or any(c[:3]!=("td","1","1") for c in row[1:]):
                raise ValueError("Wrong age or column")
            val=row[1][3]
            if not re.fullmatch(r"\d+(?:\.\d+)?%",val) or not re.fullmatch(r"I|II|III|IV|V",row[2][3]):
                raise ValueError("Invalid rate or surrender class")
            rate=float(val[:-1])
            if not 0<=rate<=20:
                raise ValueError("Rate out of bounds")
            rows.append({"currency":currency,"term_years":term,"age_band":age,"rate_percent":rate,"source_period_label":label})
    return rows
