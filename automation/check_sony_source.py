"""Read-only Sony source candidate check. Never logs rate values or raw responses."""
import datetime as dt
import socket
import ssl
import time
import urllib.error
import urllib.request
from parse_sony import URL, extract

def category(exc):
    if isinstance(exc, urllib.error.HTTPError):
        return "HTTP_"+str(exc.code)
    reason=getattr(exc,"reason",exc)
    if isinstance(reason,ssl.SSLError): return "TLS_ERROR"
    if isinstance(reason,socket.gaierror): return "DNS_ERROR"
    if isinstance(reason,TimeoutError): return "TIMEOUT"
    if isinstance(reason,ConnectionError): return "CONNECTION_ERROR"
    if isinstance(exc,urllib.error.URLError): return "NETWORK_ERROR"
    if isinstance(exc,ValueError): return "SOURCE_OR_PERIOD_REJECTED"
    return "OTHER_ACCESS_ERROR"

def fetch():
    req=urllib.request.Request(URL,headers={"User-Agent":"InsuranceCompareRateSourceHealth/1.0","Accept":"text/html"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req,timeout=25) as response:
                if response.geturl().rstrip("/")!=URL or response.status!=200:
                    raise ValueError("Unexpected source")
                raw=response.read(2_000_001)
            if len(raw)>2_000_000: raise ValueError("Source exceeds limit")
            return raw
        except (OSError,urllib.error.URLError) as exc:
            if isinstance(exc,urllib.error.HTTPError) and exc.code not in (408,500,502,503,504): raise
            if category(exc)=="TLS_ERROR" or attempt==2: raise
            time.sleep(2**attempt)

def main():
    day=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date()
    try:
        rows=extract(fetch(),day)
        print("SONY CANDIDATE CHECK PASSED:",len(rows),"conditions; NOT PUBLISHED")
    except (OSError,ValueError,urllib.error.URLError) as exc:
        print("SONY CANDIDATE CHECK BLOCKED:",category(exc),"; NOT PUBLISHED")
        return 1
    return 0

if __name__=="__main__":
    raise SystemExit(main())
