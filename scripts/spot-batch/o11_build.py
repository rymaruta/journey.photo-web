"""海外の段11: 確かめ終えた行を台帳の形にして content/spots.json の末尾に足す（既存の行は1バイトも変えない）。国内の s11_build.py の海外版。

  python3 scripts/spot-batch/o11_build.py out/A.json out/B.json …
国内との違い:
- region は {country, prefecture, city?}（city が空なら書かない）。address は書く担当が書いた文（国名＋州や県＋都市。番地は書かない）
- timeZone: 行に書いてあれば台帳の行に書く（国の時刻帯の表に無い国は必須。judge_w.mjs が見る）
- 座標・公式サイト・出典・ids.json・drops.json の扱いは国内と同じ（座標は Wikidata が小数2桁以下か記事と 1km 以上ずれるとき記事の座標。2桁に丸める）
- content/spots.json は毎回 origin/develop の版（環境変数 SPOT_BASE_REF で別の版にできる。国内の束が同じ枝にあるときは HEAD）に戻してから足す（何度流しても同じ結果。git checkout ではなく git show の内容を書き出す＝索引には触れない）
- aiCheck.delegatedBy は委任した owner の名前（SPOT_DELEGATED_BY で上書き）
"""
import datetime
import json
import math
import os
import secrets
import subprocess
import sys
import urllib.parse

from batchlib import CONTENT, PG, load, save, work_dir

DELEGATED_BY = os.environ.get("SPOT_DELEGATED_BY", "rymaruta")
work_dir()
SPOTS = os.path.join(CONTENT, "spots.json")
arts = load("articles.json")
sites = load("sites.json", {})
wp = load("wpcoords.json", {})
drop = load("drops.json", {})


def _dec(x):
    s = repr(x)
    return len(s.split(".")[1]) if "." in s else 0


def coords_for(a, doubt=False):
    c = a["cand"]
    w = wp.get(a["title"])
    if w and doubt:
        return w["lat"], w["lng"]
    if w:
        d = math.hypot((w["lng"] - c["lng"]) * 111 * math.cos(math.radians(c["lat"])), (w["lat"] - c["lat"]) * 111)
        if min(_dec(c["lat"]), _dec(c["lng"])) <= 2 or d > 1:
            return w["lat"], w["lng"]
    return c["lat"], c["lng"]


rows = [r for f in sys.argv[1:] for r in load(f)["rows"] if r["slug"] not in drop]
if not rows:
    raise SystemExit("行が無い（out/<組>.json を渡す）")
base = subprocess.run(["git", "-C", PG, "show", os.environ.get("SPOT_BASE_REF", "origin/develop") + ":content/spots.json"], capture_output=True, text=True, check=True).stdout
IDS = load("ids.json", {})
jst = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9)))
today = min(jst.strftime("%Y-%m-%d"), datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"))
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
new = []
for r in rows:
    a = arts[r["qid"]]
    src = [{"url": "https://ja.wikipedia.org/wiki/" + urllib.parse.quote(a["title"].replace(" ", "_")), "title": f"Wikipedia「{a['title']}」"},
           {"url": f"https://www.wikidata.org/wiki/{r['qid']}", "title": f"Wikidata「{r['qid']}」（座標・所在地）"}]
    IDS.setdefault(r["qid"], "sp_" + secrets.token_hex(6))
    lat, lng = coords_for(a, r.get("coordsDoubt", False))
    reg = {"country": r["region"]["country"]}
    if r["region"].get("prefecture"):  # シンガポールのように州・県が無い国は書かない（台帳の既存行と同じ）
        reg["prefecture"] = r["region"]["prefecture"]
    if r["region"].get("city"):
        reg["city"] = r["region"]["city"]
    e = {"spotId": IDS[r["qid"]], "slug": r["slug"], "name": r["name"], "nameEn": r["nameEn"], "reading": r["reading"],
         "aliases": r.get("aliases", []), "address": r["address"], "region": reg,
         "coords": {"lat": round(lat, 2), "lng": round(lng, 2)},
         "category": r["category"], "summary": r["summary"], "description": r["description"], "highlights": r["highlights"],
         "seasonalGuide": r["seasonalGuide"], "timeOfDayGuide": r["timeOfDayGuide"], "compositionTips": r["compositionTips"]}
    if r.get("timeZone"):
        e["timeZone"] = r["timeZone"]
    u = r.get("officialWebsiteUrl")
    if u and sites.get(u, {}).get("ok") and u.startswith("https://"):
        e["officialWebsiteUrl"] = u
        pt = (sites[u].get("title") or "").replace("**", " ").strip()
        core = r["name"].split(" ")[-1]
        src.append({"url": u, "title": f"公式サイト「{pt if core[:2] in pt else r['name']}」"})
    # 記事のほかに確かめた出典（公開の状態・座標など。行の extraSources: [{url, title}]）
    src += [{"url": s["url"], "title": s["title"]} for s in r.get("extraSources", [])]
    e.update({"status": "published", "draftedAt": today, "draftedBy": "claude", "createdAt": f"{today}T00:00:00.000Z", "updatedAt": now,
              "aiCheck": {"checkedAt": today, "delegatedBy": DELEGATED_BY, "sources": src, "imageChecked": False}})
    new.append(e)
t = base.rstrip()
assert t.endswith("]")
body = t[:-1].rstrip()
add = ",\n".join("\n".join("  " + line for line in json.dumps(e, ensure_ascii=False, indent=2).split("\n")) for e in new)
with open(SPOTS, "w", encoding="utf-8") as f:
    f.write(body + ",\n" + add + "\n]\n")
save("ids.json", IDS, indent=0)
with open("new_ids.txt", "w") as f:
    f.write("\n".join(e["spotId"] for e in new) + "\n")
print("added", len(new), "・new_ids.txt に spotId を書いた")
