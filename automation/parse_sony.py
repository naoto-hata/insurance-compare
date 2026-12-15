"""Sony official rate table candidate extractor. Never publishes rates."""
import datetime as dt
import re
import unicodedata
from html.parser import HTMLParser
from validate_rates import japanese_period

URL = "https://www.sonylife.co.jp/rate/accumulation_interest_rate"
PERIOD = re.compile(r"(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日\s*(?:から|～|~|〜)\s*(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日")
EXPECTED = {(c,t,a) for c in ("USD","JPY") for t,a in ((10,"74歳以下"),(10,"75歳以上"),(20,"74歳以下"),(20,"75歳以上"),(30,"70歳以下"))}

class Tables(HTMLParser):
    def __init__(self):
        super().__init__()
        self.text=[]; self.rows=[]; self.row=None; self.cell=None
        self.currency=None; self.term=None
        self.inert=0
    def handle_starttag(self,tag,attrs):
        if tag in ("script","style","select","template"): self.inert+=1
        if self.inert: return
        if tag=="tr": self.row=[]
        if tag in ("td","th") and self.row is not None: self.cell=[]
    def handle_data(self,data):
        if self.inert: return
        data=unicodedata.normalize("NFKC",data)
        self.text.append(data)
        if self.cell is not None: self.cell.append(data)
        if self.row is None:
            if re.search(r"取扱通貨\s*[:：]\s*米ドル",data): self.currency="USD"; self.term=None
            if re.search(r"取扱通貨\s*[:：]\s*(?:日本円|円)",data): self.currency="JPY"; self.term=None
    def handle_endtag(self,tag):
        if tag in ("script","style","select","template"):
            self.inert=max(0,self.inert-1); return
        if self.inert: return
        if tag in ("td","th") and self.cell is not None and self.row is not None:
            self.row.append(re.sub(r"\s+","","".join(self.cell))); self.cell=None
        if tag=="tr" and self.row is not None:
            self.rows.append((self.currency,self.row)); self.row=None

def extract(raw,day):
    p=Tables(); p.feed(raw.decode("utf-8-sig"))
    text="".join(p.text)
    if "指定通貨建積立利率更改型一時払終身保険" not in text or "無告知型" not in text:
        raise ValueError("Wrong product")
    dates={(dt.date(*map(int,m.groups()[:3])),dt.date(*map(int,m.groups()[3:]))) for m in PERIOD.finditer(text)}
    if dates!={japanese_period(day)}: raise ValueError("Explicit current period missing or ambiguous")
    found={}; terms={}
    for currency,row in p.rows:
        if currency is None: continue
        if len(row)==4 and re.fullmatch(r"(10|20|30)年",row[0]):
            terms[currency]=int(row[0][:-1]); row=row[1:]
        if len(row)!=3 or row[0] not in ("74歳以下","75歳以上","70歳以下"): continue
        k=(currency,terms.get(currency),row[0])
        if k not in EXPECTED or k in found: raise ValueError("Unexpected or duplicate condition")
        if not re.fullmatch(r"\d+(?:\.\d+)?%",row[1]): raise ValueError("Invalid rate")
        rate=float(row[1][:-1])
        if not 0<=rate<=20: raise ValueError("Rate out of bounds")
        found[k]=rate
    if set(found)!=EXPECTED: raise ValueError("Incomplete Sony table")
    return [{"currency":c,"term_years":t,"age_band":a,"rate_percent":found[c,t,a]} for c,t,a in sorted(found)]
