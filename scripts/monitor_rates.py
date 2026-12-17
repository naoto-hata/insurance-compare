#!/usr/bin/env python3
"""Official-rate source monitor. Never treats downloaded text as a verified rate."""
import datetime as dt
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

# Reuse the same HTTP-200 security-challenge classifier as the read-only check.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "automation"))
from monitor_remaining_sources import public_monitor_status

# The single source-of-truth catalog is shared with the proposed rate records.
catalog = json.loads(Path("rates/catalog.json").read_text(encoding="utf-8"))
SOURCES = [(p["name"], p["official_url"]) for p in catalog["products"]]

JST = dt.timezone(dt.timedelta(hours=9))
now = dt.datetime.now(JST)
period_start = 1 if now.day < 16 else 16
period_end = 15 if period_start == 1 else (dt.date(now.year + (now.month == 12), now.month % 12 + 1, 1) - dt.timedelta(days=1)).day
period = f"{now.year}-{now.month:02d}-{period_start:02d}"
rows = []
for name, url in SOURCES:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; InsuranceRateSourceMonitor/1.0)"})
        # Retry transient network failures only; do not bypass access restrictions.
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=22) as response:
                    kind = response.headers.get("Content-Type", "")
                    body = response.read(1200000)
                    status = response.status
                break
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                if isinstance(exc, urllib.error.HTTPError) and exc.code not in (408, 500, 502, 503, 504):
                    raise
                if attempt == 2:
                    raise
                time.sleep(2 ** attempt)
        # No rate validation is performed; a security challenge is not a source page.
        result = public_monitor_status(status, body, kind)
        fingerprint = None if result in ("アクセス制限・要確認", "取得失敗・要確認", "空の応答") else hashlib.sha256(body).hexdigest()
        rows.append({"name": name, "url": url, "status": result, "http": status, "content_sha256": fingerprint})
    except Exception as exc:
        # Do not disclose URL query parameters, HTTP response bodies, access tokens,
        # proxy details, or other exception payloads in public Actions artifacts.
        safe_type = type(exc).__name__
        if safe_type not in ("HTTPError", "URLError", "TimeoutError", "SSLError", "ValueError", "OSError"):
            safe_type = "OtherAccessError"
        http = exc.code if isinstance(exc, urllib.error.HTTPError) else None
        result = "アクセス制限・要確認" if http in (401, 403, 429) else "取得失敗・要確認"
        rows.append({"name": name, "url": url, "status": result, "error_category": safe_type, "http": http, "content_sha256": None})
previous_status = {}
try:
    previous = json.loads(Path("rates/status.json").read_text(encoding="utf-8"))
    previous_status = {r["product_id"]: r for r in previous.get("monitoring_results", [])}
except (OSError, ValueError, KeyError):
    pass
name_to_id = {p["name"]: p["id"] for p in catalog["products"]}
for r in rows:
    earlier = previous_status.get(name_to_id[r["name"]], {})
    fingerprint = r.get("content_sha256")
    r["content_changed"] = (fingerprint is not None and earlier.get("content_sha256") is not None and fingerprint != earlier["content_sha256"])
report = [f"# 一時払利率・公式情報監視 {period_start}～{period_end}日", "",
          f"実行日時: {now.strftime('%Y-%m-%d %H:%M JST')}", "",
          "**重要:** 公式URLへの到達確認のみ。新利率・通貨・期間・年齢・性別・定期支払率は未照合です。",
          "確認できない利率を自動掲載しません。公開アプリの利率データはこの処理では変更しません。", "",
          "| 商品 | 監視結果 | 公式URL |", "|---|---|---|"]
for r in rows:
    changed = "／ページ内容に変化（利率変更とは限らない）" if r["content_changed"] else ""
    diagnostic = ""
    if r.get("error_category"):
        diagnostic = f"／{r['error_category']}"
        if r.get("http") is not None:
            diagnostic += f" HTTP {r['http']}"
    report.append(f"| {r['name']} | {r['status']}{changed}{diagnostic} | [開く]({r['url']}) |")
report += ["", "数値の自動取得・突合・公開は各社ごとの検証済みパーサー実装後に有効化します。"]
output = "\n".join(report)
Path("rate-monitor-report.md").write_text(output, encoding="utf-8")
Path("rate-monitor-report.json").write_text(json.dumps({"period":period,"checked_at":now.isoformat(),"results":rows},ensure_ascii=False,indent=2),encoding="utf-8")
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf-8") as f: f.write(output+"\n")
print(output)
