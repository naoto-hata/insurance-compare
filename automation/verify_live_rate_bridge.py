#!/usr/bin/env python3
"""Read-only deployment check for v117 official-rate integration.

Fetches only small public files (index, rate bridge and reviewed rates). Never
downloads the 32 large mixed-content v117 fragments, insurer documents, PDFs,
or customer-facing source material. Only prints status, never HTML/JS content.
"""
from pathlib import Path
import hashlib
import sys
import time
import urllib.request
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parents[1]
SITE="https://naoto-hata.github.io/insurance-compare/"
ALLOWED={
    "index.html":10_000,
    "rates-overview.html":10_000,
    "automation/rates-overview.js":12_000,
    "automation/v117-rate-bridge.js":30_000,
    "rates/manulife-reviewed.json":16_000,
    "rates/sony-reviewed.json":16_000,
    "rates/fwd-reviewed.json":16_000,
    "rates/gib-reviewed.json":16_000,
    "rates/metlife-reviewed.json":16_000,
}

def verify_one(file_name,limit,retries=3):
    expected=(ROOT/file_name).read_bytes()
    if len(expected)>limit:
        raise ValueError("Local file exceeds public-safe size limit")
    url=SITE+file_name
    failure="unknown"
    for attempt in range(retries):
        try:
            req=urllib.request.Request(url,headers={
                "Cache-Control":"no-cache",
                "User-Agent":"InsuranceCompareRateBridgeIntegrity/1.0",
            })
            with urllib.request.urlopen(req,timeout=15) as response:
                actual_url=urlsplit(response.geturl())
                if (actual_url.scheme!="https" or actual_url.netloc!="naoto-hata.github.io"
                    or actual_url.path!="/insurance-compare/"+file_name or response.status!=200):
                    raise ValueError("Unexpected public response destination/status")
                got=response.read(limit+1)
            if len(got)>limit:
                raise ValueError("Public file exceeds safe size limit")
            if hashlib.sha256(got).digest()!=hashlib.sha256(expected).digest():
                raise ValueError("Published file does not match reviewed main")
            return True
        except (OSError,ValueError) as exc:
            failure=type(exc).__name__
            if attempt+1<retries:
                time.sleep(7)
    raise ValueError("Public bridge integrity check failed: "+failure)

def main():
    for file_name,limit in ALLOWED.items():
        verify_one(file_name,limit)
    print("PASS: Public v117 loader and in-memory verified-rate bridge match GitHub main.")

if __name__=="__main__":
    try:
        main()
    except (OSError,ValueError):
        print("PUBLIC RATE BRIDGE INTEGRITY FAILURE; no source content logged.",file=sys.stderr)
        sys.exit(1)
