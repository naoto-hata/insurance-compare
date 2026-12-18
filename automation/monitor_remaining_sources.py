#!/usr/bin/env python3
"""Read-only public official URL health checks for remaining 10 rate products.

Never download/store agency paperwork, print source HTML, commit files, or
assume an HTTP 200 means rates have been validated. This checker is only a
triage aid for building product-specific parsers later.
"""
import datetime as dt
import json
import pathlib
import ssl
import urllib.error
import urllib.request
from urllib.parse import urlsplit
from parse_fwd import URL as FWD_URL, extract as extract_fwd

ROOT=pathlib.Path(__file__).resolve().parents[1]
SOURCES=ROOT/"automation/sources.json"
SUPPORTED={"present","receive","moon"}
MAX_BYTES=128_000
TIMEOUT=10
ALLOWED_HOSTS={
    "www.metlife.co.jp","www.axa.co.jp","www2.axa.co.jp","www.manulife.co.jp",
    "www.medicarelife.com","customer.fwdlife.co.jp",
    "customer2.fwdlife.co.jp","www.gib-life.co.jp",
    "www.sonylife.co.jp",
}
class RestrictedRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        p=urlsplit(newurl)
        if p.scheme!="https" or p.hostname not in ALLOWED_HOSTS:
            raise ValueError("Unapproved insurer source redirect")
        return super().redirect_request(request,fp,code,msg,headers,newurl)

def analyze_sources(catalog):
    sources=catalog["sources"]
    selected=[x for x in sources if x["id"] not in SUPPORTED]
    if len(sources)!=13 or len(selected)!=10 or len({x["id"] for x in sources})!=13:
        raise ValueError("Expected exact original 13-product catalog")
    for s in selected:
        p=urlsplit(s["url"])
        if p.scheme!="https" or p.hostname not in ALLOWED_HOSTS or p.username or p.password:
            raise ValueError("Source not on official insurer host allowlist")
    return selected

def classify_response(status, body, content_type):
    """Classify reachability only; large pages are NOT 'missing' rate sources."""
    if status != 200:
        return "HTTP_STATUS_REVIEW_REQUIRED"
    if not body:
        return "EMPTY_SOURCE_REVIEW_REQUIRED"
    # A security challenge may return HTTP 200, but is not an official rate table.
    sample = body.lower()
    if any(marker in sample for marker in (
        b"_incapsula_resource", b"additional security check is required",
        b"captcha challenge", b"cf-challenge", b"access denied",
    )):
        return "SECURITY_CHALLENGE_ACCESS_REVIEW_REQUIRED"
    if body.startswith(b"%PDF") or "application/pdf" in content_type.lower():
        return "OFFICIAL_PDF_ACCESSIBLE_NOT_PARSED"
    if len(body) > MAX_BYTES:
        return "LARGE_PAGE_ACCESSIBLE_NOT_PARSED"
    return "REACHABLE_RATE_VALUES_UNVERIFIED"

def public_monitor_status(status, body, content_type):
    """Map source reachability to the public report, never to verified rates."""
    category = classify_response(status, body, content_type)
    if category == "SECURITY_CHALLENGE_ACCESS_REVIEW_REQUIRED":
        return "アクセス制限・要確認"
    if category == "OFFICIAL_PDF_ACCESSIBLE_NOT_PARSED":
        return "PDF取得可・数値未照合"
    if category == "HTTP_STATUS_REVIEW_REQUIRED":
        return "取得失敗・要確認"
    if category == "EMPTY_SOURCE_REVIEW_REQUIRED":
        return "空の応答"
    if len(body.decode("utf-8", errors="replace")) < 150:
        return "短い応答・要確認"
    return "取得可・数値未照合"

def candidate_status(source_id, url, status, body, content_type, day):
    """Use the same ordinary response; never fetch again or publish numbers."""
    base = classify_response(status, body, content_type)
    if source_id != "fwd" or base != "REACHABLE_RATE_VALUES_UNVERIFIED":
        return base
    if url != FWD_URL:
        return "FWD_SOURCE_URL_REVIEW_REQUIRED"
    if "text/html" not in content_type.lower():
        return "FWD_TABLE_REVIEW_REQUIRED"
    try:
        rows = extract_fwd(body, day)
        return "FWD_CANDIDATE_3_ROWS_NOT_PUBLISHED" if len(rows) == 3 else "FWD_TABLE_REVIEW_REQUIRED"
    except (ValueError, UnicodeError):
        return "FWD_TABLE_REVIEW_REQUIRED"

def check():
    catalog=json.loads(SOURCES.read_text(encoding="utf-8"))
    selection=analyze_sources(catalog)
    opener=urllib.request.build_opener(RestrictedRedirect())
    statuses={}
    day=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date()
    for source in selection:
        code="ACCESS_NEEDS_REVIEW"
        try:
            req=urllib.request.Request(source["url"],headers={
                "User-Agent":"InsuranceCompareRateSourceHealth/1.0",
                "Accept":"text/html,application/pdf",
            })
            with opener.open(req,timeout=TIMEOUT) as response:
                p=urlsplit(response.geturl())
                if p.scheme!="https" or p.hostname not in ALLOWED_HOSTS:
                    raise ValueError("Unapproved final host")
                sample=response.read(MAX_BYTES+1)
                code=candidate_status(source["id"],response.geturl(),response.status,sample,response.headers.get("Content-Type",""),day)
        except urllib.error.HTTPError as exc:
            code="HTTP_"+str(exc.code)+"_ACCESS_REVIEW_REQUIRED"
        except (OSError,urllib.error.URLError,ValueError,TimeoutError):
            code="ACCESS_NEEDS_REVIEW"
        # This emits only static product IDs and finite status codes;
        # not URLs, HTML, source document excerpts or exception strings.
        statuses[code]=statuses.get(code,0)+1
        print("Remaining-product",source["id"],code)
    print("READ ONLY: ten source checks",json.dumps(statuses,sort_keys=True))
    print("NO RATE PUBLICATION; candidate checks only; no assets, contact data or downloaded pages retained.")

if __name__=="__main__":
    check()
