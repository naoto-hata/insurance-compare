#!/usr/bin/env python3
"""Audit embedded public app revision and current rates without changing anything."""
import datetime as dt
import html
import json
import re
import sys
import subprocess
from pathlib import Path
from apply_verified_rates import SINGLE, PREFIX
from apply_verified_rates_v117 import read

JST=dt.timezone(dt.timedelta(hours=9))
today=dt.datetime.now(JST).date()
outer,files,loader=read()
m=SINGLE.search(outer)
if not m or len(SINGLE.findall(outer)) != 1:
    raise SystemExit("FAIL: single-premium iframe missing")
inner=html.unescape(m.group(2))
if inner.count(PREFIX)!=1:
    raise SystemExit("FAIL: rate table missing")
products=json.JSONDecoder().raw_decode(inner.split(PREFIX,1)[1])[0]
active=[]
expired=[]
for p in products:
    for r in p.get("rates",[]):
        period=r.get("period","")
        dates=re.findall(r'\d{4}-\d{2}-\d{2}',period)
        if len(dates)==2:
            try:
                start,end=map(dt.date.fromisoformat,dates)
            except ValueError:
                continue
            if start<=today<=end: active.append((p["id"],r))
            elif end<today: expired.append((p["id"],r))
revision=re.search(r'第(\d+)版',outer)
release=int(revision.group(1)) if revision else None
# The legacy archive intentionally keeps historical periods. Evaluate the current
# in-memory rate bridge rather than counting archived rows as live rates.
try:
    result=subprocess.run(["node","scripts/audit_rate_bridge.cjs",today.isoformat()],
                          input=outer,text=True,encoding="utf-8",capture_output=True,
                          check=True,timeout=30)
    current=json.loads(result.stdout)
except (subprocess.SubprocessError,ValueError,OSError):
    raise SystemExit("FAIL: current rate bridge audit failed; no source content logged")
report={"as_of":today.isoformat(),"revision":release,"total_products":len(products),
        "archive_active_rate_records":len(active),"expired_rate_records":len(expired),
        "parts":len(files),"verification":"local model + production rate validators; live byte integrity separately checked by public guard",
        **current}
Path("rates/public-audit.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(json.dumps(report,ensure_ascii=False,indent=2))
if release is None:
    raise SystemExit("FAIL: release marker missing")
if current["missing_previously_supported_products"]:
    raise SystemExit("FAIL: previously supported products missing current verified rates")
