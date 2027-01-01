#!/usr/bin/env python3
"""
cost-breakdown.py — AWS の料金の内訳を**読むだけ**（2027-01-02・owner「月30ドルを絶対に超えないようにして」）。

Maintenance の `cost-breakdown`。先月のはじめから昨日までを、月ごとに「サービスと使い方の種類」で多い順に出し、日ごとの合計を並べる。
Cost Explorer は1回 0.01 ドル。1回の実行で 2 回呼ぶ（頁が分かれた月は増える）。
アカウントの番号、資源の名前は出さない（使い方の種類の名前と額だけ）。
"""
import datetime as dt
import json
import subprocess
import sys


def ask(start, end, granularity, *extra):
    groups, token = {}, None
    while True:
        cmd = ["aws", "ce", "get-cost-and-usage", "--region", "us-east-1", "--output", "json",
               "--time-period", f"Start={start},End={end}", "--granularity", granularity,
               "--metrics", "UnblendedCost", "UsageQuantity", *extra]
        if token:
            cmd += ["--next-page-token", token]
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode:
            why = "権限がありません（ce:GetCostAndUsage）" if "AccessDenied" in r.stderr else "失敗しました"
            sys.exit(f"Cost Explorer を読めませんでした: {why}")
        page = json.loads(r.stdout)
        for t in page["ResultsByTime"]:
            row = groups.setdefault(t["TimePeriod"]["Start"], {"groups": [], "total": t.get("Total")})
            row["groups"] += t["Groups"]
        token = page.get("NextPageToken")
        if not token:
            return groups


today = dt.datetime.now(dt.timezone.utc).date()
first = (today.replace(day=1) - dt.timedelta(days=1)).replace(day=1)
end = today + dt.timedelta(days=1)

for month, row in ask(first, end, "MONTHLY", "--group-by", "Type=DIMENSION,Key=SERVICE", "Type=DIMENSION,Key=USAGE_TYPE").items():
    lines = sorted(((float(g["Metrics"]["UnblendedCost"]["Amount"]), float(g["Metrics"]["UsageQuantity"]["Amount"]), *g["Keys"])
                    for g in row["groups"]), reverse=True)
    print(f"──────── {month[:7]}  合計 {sum(l[0] for l in lines):.2f} ドル ────────")
    for cost, qty, service, usage in lines:
        if cost >= 0.01:
            print(f"  {cost:8.2f}  {service}  {usage}  {qty:,.0f}")

print("──────── 日ごと（ドル・税とクレジットを含む） ────────")
for day, row in ask(first, end, "DAILY").items():
    print(f"  {day}  {float(row['total']['UnblendedCost']['Amount']):.2f}")
