"""Read-only Sony source candidate check. No numeric data or raw HTML is logged."""
import datetime as dt
import urllib.request
import urllib.error
from parse_sony import URL, extract

def main():
    day=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date()
    try:
        req=urllib.request.Request(URL,headers={"User-Agent":"InsuranceCompareRateSourceHealth/1.0","Accept":"text/html"})
        with urllib.request.urlopen(req,timeout=25) as response:
            if response.geturl().rstrip("/")!=URL or response.status!=200:
                raise ValueError("Unexpected source")
            raw=response.read(2_000_001)
        if len(raw)>2_000_000:
            raise ValueError("Source exceeds limit")
        rows=extract(raw,day)
        print("SONY CANDIDATE CHECK PASSED:",len(rows),"conditions; NOT PUBLISHED")
    except (OSError,ValueError,urllib.error.URLError) as exc:
        print("SONY CANDIDATE CHECK BLOCKED:",type(exc).__name__,"; NOT PUBLISHED")
        return 1
    return 0

if __name__=="__main__":
    raise SystemExit(main())
