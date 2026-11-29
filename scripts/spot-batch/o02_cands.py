"""海外の段2: 国ごとに Wikidata の SPARQL で候補を取る（2秒に1回・1本だけ）。国内の s02_cands.py の海外版。

  python3 scripts/spot-batch/o02_cands.py --tier 1                  # 優先度1の国
  python3 scripts/spot-batch/o02_cands.py --countries フランス,台湾    # 国を名指し
  python3 scripts/spot-batch/o02_cands.py --tier 1 --list-divs       # 区分けの一覧だけ出す（取らない）
- 国全体（P17）の問い合わせを先に流す。**フランス・アメリカなど大きい国は 60 秒で切られる**ので、表で split: true の国は
  最初から、そうでない国も切られたら、1段目の区分（州・県・省など。P131+）ごとに分けて取り直す
- 条件: 座標あり・日本語版の記事あり・サイトリンク数が minLinks 以上。廃止（P576）と国（P17）が別の物は詳細の段で手元で落とす。中国は香港・マカオを座標の箱で手元で除く
- 取れた国は cands_raw.json（鍵は国名）に残り、途中で止まっても続きから走る（区分けの途中は cands_partial.json）
- 候補の欄: qid・title（日本語版の題）・coord・n（言語版の数）・types（日本語の種類の名前を | でつなぐ）・site（P856）・labelEn（英語の名前）
"""
import argparse
import re

import worldlib
from worldlib import WdTimeout, qid, sparql_once
from batchlib import load, save, work_dir

ap = argparse.ArgumentParser()
ap.add_argument("--countries")
ap.add_argument("--tier", type=int, help="この優先度までの国（1 なら優先度1だけ・2 なら1と2）")
ap.add_argument("--min-links", type=int, help="表の minLinks を上書き")
ap.add_argument("--list-divs", action="store_true")
a = ap.parse_args()
work_dir()
tbl = worldlib.country_table()
if a.countries:
    targets = a.countries.split(",")
elif a.tier:
    targets = [c["name"] for c in worldlib.countries() if c["tier"] <= a.tier]
else:
    raise SystemExit("--countries か --tier を渡す")
bad = [c for c in targets if c not in tbl]
if bad:
    raise SystemExit(f"国の名前が表に無い: {bad}")
known = worldlib.known_countries()
notok = [c for c in targets if c not in known]
if notok:
    raise SystemExit(f"台帳のテストの KNOWN_COUNTRIES に無い国（先にテストと COUNTRY_TIME_ZONES へ足す）: {notok}")
save("target_countries.json", sorted(set(load("target_countries.json", [])) | set(targets)))

COND = "?a schema:about ?item; schema:isPartOf <https://ja.wikipedia.org/>; schema:name ?title ."
# 実測（2026-11-29）: 基本の問い合わせに「廃止（P576）なし」「P17 の指定」を入れると、江蘇省で 5.6 秒が 1.5 秒の差になる（P576 の
# NOT EXISTS が重い）。区分けごとの問い合わせは P131+ だけで引き、廃止・国の確かめは詳細の段（200件ずつ）で手元で行う。


def base_q(c, n, div=None):
    if c.get("within"):
        where = f"?item wdt:P131+ wd:{c['qid']} ;"
    elif div:
        where = f"?item wdt:P131+ wd:{div} ;"
    else:
        where = f"?item wdt:P17 wd:{c['qid']} ;"
    ex = ""  # 香港・マカオの除外は P131+ の NOT EXISTS では重くて 60 秒で切られる（2026-11-29 実測）。手元で座標の箱で落とす（excludeBoxes）
    return f'''SELECT ?item ?title ?coord ?n WHERE {{
  {where} wdt:P625 ?coord ; wikibase:sitelinks ?n .
  FILTER(?n >= {n}){ex}
  {COND}
}}'''


def detail_q(qs):
    v = " ".join("wd:" + q for q in qs)
    return f'''SELECT ?item (GROUP_CONCAT(DISTINCT ?tl;separator="|") AS ?types) (SAMPLE(?web) AS ?site) (SAMPLE(?en) AS ?labelEn) (SAMPLE(?dis) AS ?dissolved) (GROUP_CONCAT(DISTINCT ?c17;separator="|") AS ?p17) WHERE {{
  VALUES ?item {{ {v} }}
  OPTIONAL {{ ?item wdt:P576 ?dis }}
  OPTIONAL {{ ?item wdt:P17 ?cc . BIND(STRAFTER(STR(?cc), "entity/") AS ?c17) }}
  OPTIONAL {{ ?item wdt:P31 ?t . ?t rdfs:label ?tl FILTER(lang(?tl)="ja") }}
  OPTIONAL {{ ?item wdt:P856 ?web }}
  OPTIONAL {{ ?item rdfs:label ?en FILTER(lang(?en)="en") }}
}} GROUP BY ?item'''


def divisions(c):
    r = sparql_once(f'''SELECT ?d ?l WHERE {{ ?d wdt:P17 wd:{c["qid"]} ; wdt:P31/wdt:P279* wd:Q10864048 .
      FILTER NOT EXISTS {{ ?d wdt:P576 ?x }} ?d rdfs:label ?l FILTER(lang(?l)="ja") }}''')
    out = {}
    for b in r:
        d = qid(b["d"]["value"])
        if d not in c.get("excludeQids", []):
            out[d] = b["l"]["value"]
    return out


def in_box(c, coord):
    m = re.search(r"Point\(\s*([-+\d.eE]+)\s+([-+\d.eE]+)\s*\)", coord)
    if not m or "<http" in coord:  # 月・火星などの座標（<http://www.wikidata.org/entity/Q405> Point(…)）は地球ではないので落とす
        return True
    lng, lat = float(m.group(1)), float(m.group(2))
    return any(b[0] <= lat <= b[2] and b[1] <= lng <= b[3] for b in c.get("excludeBoxes", []))


def run_base(c, n, div=None):
    """n で切られたら倍にして取り直す（最大3回）"""
    last = None
    for k in (1, 2, 4):
        try:
            return sparql_once(base_q(c, n * k, div)), n * k
        except WdTimeout as e:
            last = e
            print(f"  打ち切り（n>={n * k}）: {e}", flush=True)
    raise last


def add_rows(rows, res, div=None):
    for b in res:
        q = qid(b["item"]["value"])
        if q not in rows:
            rows[q] = {"qid": q, "title": b["title"]["value"], "coord": b["coord"]["value"], "n": int(b["n"]["value"])}
            if div:
                rows[q]["div"] = div


raw = load("cands_raw.json", {})
part = load("cands_partial.json", {})
failed = load("cands_failed.json", {})
for name in targets:
    c = tbl[name]
    if a.min_links:
        c = dict(c, minLinks=a.min_links)
    if name in raw and not a.list_divs:
        continue
    n = c["minLinks"]
    if a.list_divs:
        if c.get("within"):
            continue
        d = divisions(c)
        print(name, len(d), " ".join(f"{k}:{v}" for k, v in d.items()), flush=True)
        continue
    st = part.get(name) or {"mode": "split" if c["split"] and not c.get("within") else "country", "divsDone": [], "rows": {}}
    rows = st["rows"]
    if st["mode"] == "country":
        try:
            res, used = run_base(c, n)
            add_rows(rows, res)
            print(name, "国全体", len(rows), f"(n>={used})", flush=True)
        except WdTimeout:
            st = {"mode": "split", "divsDone": [], "rows": {}}
            rows = st["rows"]
            print(name, "国全体では取れない → 区分けごとに", flush=True)
    if st["mode"] == "split":
        divs = divisions(c)
        if not divs:
            failed[name] = "区分けが取れない"
            save("cands_failed.json", failed)
            print(name, "区分けが取れない", flush=True)
            continue
        for d, label in divs.items():
            if d in st["divsDone"]:
                continue
            try:
                res, used = run_base(c, n, d)
            except WdTimeout:
                failed.setdefault(name, {})[d] = label if isinstance(failed.get(name), dict) else label
                save("cands_failed.json", failed)
                print(" ", label, "取れず（見送り）", flush=True)
                st["divsDone"].append(d)
                continue
            before = len(rows)
            add_rows(rows, res, label)
            st["divsDone"].append(d)
            print(" ", label, len(res), "件・新しい", len(rows) - before, f"(n>={used})", flush=True)
            part[name] = st
            save("cands_partial.json", part, indent=None)
    # 種類・公式サイト・英語名は、基本の取得のあとにまとめて 200 件ずつ
    qs = list(rows)
    for i in range(0, len(qs), 200):
        for b in sparql_once(detail_q(qs[i:i + 200])):
            r = rows[qid(b["item"]["value"])]
            r["types"] = b.get("types", {}).get("value", "")
            r["site"] = b.get("site", {}).get("value")
            r["labelEn"] = b.get("labelEn", {}).get("value")
            r["dissolved"] = "dissolved" in b
            r["p17"] = b.get("p17", {}).get("value", "")
    for q in [q for q, r in rows.items() if in_box(c, r["coord"])]:
        del rows[q]
    # 廃止（P576）された物と、国（P17）が別の物を落とす（区分けで取った行には、飛び地・領有の物が混じる）
    for q in [q for q, r in rows.items() if r.get("dissolved") or (r.get("p17") and c["qid"] not in r["p17"].split("|") and not c.get("within"))]:
        del rows[q]
    for r in rows.values():
        r.setdefault("types", "")
        r.setdefault("site", None)
        r.setdefault("labelEn", None)
        r.pop("dissolved", None)
    raw[name] = sorted(rows.values(), key=lambda x: -x["n"])
    part.pop(name, None)
    save("cands_raw.json", raw, indent=None)
    save("cands_partial.json", part, indent=None)
    print(name, "完了", len(raw[name]), "件（取り方:", st["mode"] + ")", flush=True)
import batchlib
print("done", len(raw), batchlib.STATS)
