"""海外の段1: 作業用フォルダを用意し、台帳の索引・国ごとの既存スポット・見た候補の控えを作る。国内の s01_init.py の海外版。

  SPOT_BATCH_DIR=/home/user/spot-batch/w1 python3 scripts/spot-batch/o01_init.py
台帳は origin/develop（と main にだけある行）を読む（git fetch origin develop main を先に）。
国内との違い: 索引の座標は全部の行（海外も）・名前の索引に英語名と出典の Wikipedia の題を足す・
ledger_nearby は国ごと・ledger_regions.json（国ごとの「州・県」の書き方の実績）・見た候補の控えは state/world-seen-qids.json。
"""
import json
import os
import re
import subprocess
import urllib.parse

from batchlib import HERE, PG, STATE, load, save, work_dir

work_dir()
for d in ("out", "review", "ledger_nearby", "prompts"):
    os.makedirs(d, exist_ok=True)
for f in os.listdir(os.path.join(HERE, "prompts")):
    if not (f.endswith("_W.md") or f in ("WRITER.md", "REVIEWER.md")):  # 海外の決まりは国内の決まりの上に足す形なので、国内の2つも置く
        continue
    with open(os.path.join(HERE, "prompts", f), encoding="utf-8") as src:
        t = src.read().replace("{{DIR}}", os.getcwd()).replace("{{PG}}", PG)
    with open(os.path.join("prompts", f), "w", encoding="utf-8") as dst:
        dst.write(t)


def show(ref):
    return json.loads(subprocess.run(["git", "-C", PG, "show", ref + ":content/spots.json"], capture_output=True, text=True, check=True).stdout)


BASE = os.environ.get("SPOT_BASE_REF", "origin/develop")  # 前の束の枝に積むときは、その枝
spots = show(BASE)
try:
    _have = {s["spotId"] for s in spots}
    _extra = [s for s in show("origin/main") if s["spotId"] not in _have]
    spots += _extra
    print("main にだけある行を重なりの材料に足した:", len(_extra))
except Exception as e:  # noqa: BLE001
    print("main の台帳を読めなかった（develop だけで進める）:", e)
img = json.loads(subprocess.run(["git", "-C", PG, "show", BASE + ":content/spot-images.json"], capture_output=True, text=True, check=True).stdout)
save("ledger_base.json", spots, indent=None)

qids = set()


def walk(o):
    if isinstance(o, dict):
        for k, v in o.items():
            if k == "wikidata" and isinstance(v, str) and re.match(r"Q\d+$", v):
                qids.add(v)
            walk(v)
    elif isinstance(o, list):
        for v in o:
            walk(v)


walk(img)


def norm(x):
    return re.sub(r"[\s・（）()「」'’\-]", "", x).lower()


names = set()
for e in spots:
    names.add(norm(e["name"]))
    if e.get("nameEn"):
        names.add(norm(e["nameEn"]))
    for a in e.get("aliases") or []:
        names.add(norm(a))
    for src in (e.get("aiCheck") or {}).get("sources", []):
        u = src.get("url", "")
        m = re.search(r"wikidata\.org/wiki/(Q\d+)", u)
        if m:
            qids.add(m.group(1))
        m = re.search(r"ja\.wikipedia\.org/wiki/([^#?]+)", u)
        if m:  # 古い取り込みの行は Wikidata の Q番号を持たないので、出典の Wikipedia の題で重なりを見る
            names.add(norm(urllib.parse.unquote(m.group(1)).replace("_", " ")))
pts = [(e["coords"]["lat"], e["coords"]["lng"], e["slug"], e["name"], e["region"].get("country")) for e in spots]
save("ledger_index.json", {"qids": sorted(qids), "names": sorted(names), "pts": pts, "slugs": [e["slug"] for e in spots]}, indent=None)

by, regions, pub = {}, {}, {}
for e in spots:
    c = e["region"].get("country")
    if c == "日本":
        continue
    by.setdefault(c, []).append({"slug": e["slug"], "name": e["name"], "nameEn": e.get("nameEn"), "aliases": e.get("aliases", []),
                                 "lat": e["coords"]["lat"], "lng": e["coords"]["lng"], "status": e["status"],
                                 "prefecture": e["region"].get("prefecture"), "city": e["region"].get("city")})
    k = e["region"].get("prefecture") or ""
    regions.setdefault(c, {}).setdefault(k, 0)
    regions[c][k] += 1
    if e.get("status") == "published":
        pub[c] = pub.get(c, 0) + 1
for c, v in by.items():
    save(f"ledger_nearby/{c}.json", v, indent=None)
save("ledger_regions.json", {c: sorted(d.items(), key=lambda x: -x[1]) for c, d in regions.items()}, indent=0)
save("published_by_country.json", dict(sorted(pub.items(), key=lambda x: x[1])))

for f in ("world-seen-qids.json", "world-skipped.json"):
    if not os.path.exists(os.path.join(STATE, f)):
        save(os.path.join(STATE, f), [])
save("prev_qids.json", load(os.path.join(STATE, "world-seen-qids.json"), []), indent=None)
for f, empty in (("subject_ok.json", []), ("region_ok.json", []), ("city_ok.json", []), ("drops.json", {}), ("ids.json", {}), ("sites.json", {})):
    if not os.path.exists(f):
        save(f, empty)
print("台帳", len(spots), "（海外", sum(len(v) for v in by.values()), "）・既知の QID", len(qids), "・名前の索引", len(names))
print("海外の公開の少ない国:", " ".join(f"{k}{v}" for k, v in list(sorted(pub.items(), key=lambda x: x[1]))[:15]))
