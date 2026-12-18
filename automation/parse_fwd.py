"""FWD official rate-table candidate parser; never publishes or infers ages."""
import datetime as dt
from decimal import Decimal
from html.parser import HTMLParser
import re
import unicodedata
from validate_rates import japanese_period

URL = "https://customer2.fwdlife.co.jp/ConservationWS/H2010/show.do"
PRODUCT = "FWD円建一時払変額年金"
FORMAL = "年金原資確定部分付変額年金保険"
PERIOD = re.compile(r"(20\d{2})年(\d{1,2})月(\d{1,2})日(?:~|〜|～)(20\d{2})年(\d{1,2})月(\d{1,2})日が契約日となるご契約")
TERMS = (10, 15, 20)
VOID = {"area","base","br","col","embed","hr","img","input","link","meta","param","source","track","wbr"}

def norm(value):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", value))

class FwdTable(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.before = []
        self.tables = []
        self.table = None
        self.row = None
        self.cell = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        hidden = bool(self.stack and self.stack[-1][1]) or tag in {"script","style","template","noscript","select"} or "hidden" in a or a.get("aria-hidden") == "true" or bool(re.search(r"display\s*:\s*none|visibility\s*:\s*hidden", a.get("style") or "", re.I))
        if tag not in VOID:
            self.stack.append((tag, hidden))
        if hidden:
            return
        if tag == "table":
            if self.table is not None:
                raise ValueError("Nested rate table")
            if a.get("id") == "csv_data_table":
                self.table = []
                self.tables.append(self.table)
        if self.table is None:
            return
        if tag == "tr":
            if self.row is not None:
                raise ValueError("Nested rate row")
            self.row = []
        if tag in {"th", "td"}:
            if self.row is None or self.cell is not None:
                raise ValueError("Invalid rate table cell")
            self.cell = [tag, a.get("id", ""), a.get("colspan", "1"), a.get("rowspan", "1"), []]

    def handle_data(self, value):
        if self.stack and self.stack[-1][1]:
            return
        if not self.tables:
            self.before.append(value)
        if self.cell is not None:
            self.cell[4].append(value)

    def handle_endtag(self, tag):
        hidden = bool(self.stack and self.stack[-1][1])
        for i in range(len(self.stack)-1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break
        if hidden or self.table is None:
            return
        if tag in {"th","td"} and self.cell is not None:
            if self.cell[0] != tag:
                raise ValueError("Mismatched rate cell")
            self.row.append(tuple(self.cell[:4]) + (norm("".join(self.cell[4])),))
            self.cell = None
        if tag == "tr":
            if self.row is None or self.cell is not None:
                raise ValueError("Incomplete rate row")
            self.table.append(self.row)
            self.row = None
        if tag == "table":
            if self.row is not None or self.cell is not None:
                raise ValueError("Incomplete rate table")
            self.table = None

HEADERS = [
    [("th","","1","2","運用期間"),("th","","1","2","積立利率(定率部分)"),("th","","2","1","定率部分と運用実績連動部分の割合")],
    [("th","","1","1","定率部分"),("th","","1","1","運用実績連動部分")],
]

def percent(value, maximum):
    if not re.fullmatch(r"\d{1,3}(?:\.\d{1,4})?%", value):
        raise ValueError("Invalid percentage")
    n = Decimal(value[:-1])
    if not Decimal(0) <= n <= Decimal(maximum):
        raise ValueError("Percentage out of range")
    return n

def extract(raw, day):
    """Read all three rate/weight conditions from an explicit current table.

    Evidence is only a candidate: contract-age bounds are not on this table
    and must not be inferred. No network or writes occur in this parser.
    """
    parser = FwdTable()
    parser.feed(raw.decode("utf-8-sig"))
    parser.close()
    text = norm("".join(parser.before))
    names = norm(PRODUCT) + norm(FORMAL)
    if names not in text:
        raise ValueError("Wrong product")
    matches = list(PERIOD.finditer(text))
    if len(matches) != 1:
        raise ValueError("Missing or ambiguous contract period")
    m = matches[0]
    dates = (dt.date(*map(int,m.groups()[:3])), dt.date(*map(int,m.groups()[3:])))
    if dates != japanese_period(day):
        raise ValueError("Wrong current half-month")
    if len(parser.tables) != 1 or parser.table is not None:
        raise ValueError("Missing, duplicate or incomplete table")
    rows = parser.tables[0]
    if len(rows) != 5 or rows[:2] != HEADERS:
        raise ValueError("Unexpected table columns or row count")
    result = []
    for term, row in zip(TERMS, rows[2:]):
        ids = ("", f"i-rate{term}", f"f-rate{term}", f"c-rate{term}")
        if len(row) != 4 or any(c[:4] != ("td", ident, "1", "1") for c, ident in zip(row, ids)) or row[0][4] != f"{term}年":
            raise ValueError("Wrong term or column identity")
        rate, fixed, variable = [percent(c[4], maximum) for c, maximum in zip(row[1:], (20,100,100))]
        if fixed + variable != Decimal(100):
            raise ValueError("Allocations do not sum to 100")
        result.append({"currency":"JPY","term_years":term,"rate_percent":rate,
                       "fixed_percent":fixed,"variable_percent":variable})
    return result
