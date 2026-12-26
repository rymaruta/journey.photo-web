"""段14b: 1枚目の目視のあと、2枚目以降の候補を選び直す（2026-12-22・海外の第13束）。

  python3 scripts/spot-batch/s14b_repick.py desc     # Commons の説明・カテゴリ・座標を取る → desc.json（API・1本だけ・50 題ずつ）
  python3 scripts/spot-batch/s14b_repick.py pick     # samples_before_visual.json の2枚目以降を選び直す（元の版は samples_orig.json）
- 代表写真が決まらなかったスポットは、候補の全部から選び直す（横長を先に・5枚まで）。決まったスポットは2枚まで
- ファイル名・説明・カテゴリで先に落とす: 空から（ドローン・飛行機・宇宙）、古い絵や地図・看板・ポスター、スポットから遠い座標の写真
  （第13束: 1枚目の代表なし 54 か所のうち 24 か所が空からの写真だった。遠い写真は、別の町の博物館に置かれた石球など）
- 落とし済みの画像は、番号が変わっても使い回す。代表なしの spotId を coverless.txt に書く
"""
import glob
import json
import math
import os
import re
import sys
import urllib.parse

from batchlib import CONTENT, load, polite, save, work_dir

work_dir()
if not os.path.exists("samples_orig.json"):
    save("samples_orig.json", load("samples_before_visual.json"))
S = load("samples_orig.json")
C = load(os.path.join(CONTENT, "spot-samples.candidates.json"))["spots"]
V = {}
for f in glob.glob("visual/V*.json"):
    V.update(load(f))
D = load("desc.json", {})
AIR = re.compile(r"aerial|drone|\bdji\b|satellite|from space|\bISS\d*\b|\bSTS-?\d+|landsat|sentinel|\bnasa\b|airplane|aeroplane|aircraft|plane window|from (a |the )?(plane|air|flight)|inflight|flug|luftbild|luftaufnahme|aeropanorama|aéri|aere[ao]|aérea|drona|dron\b|quadcopter|õhust|õhufoto|droonifoto|из космоса|с дрон|въздуш|aerofoto|bird.?s.?eye|paraglid|balloon|hot air|空撮|航空写真|ドローン", re.I)
OLD = re.compile(r"\b(1[5-8]\d\d|19[0-6]\d)\b|postcard|carte postale|engraving|painting|lithograph|drawing|\bmap\b|plan of|logo|coat of arms|stamp\b|banknote|poster|plaque|sign\b|information board|memorial plate|grundriss|\bscan(ned)?\b|絵はがき|案内板|看板", re.I)
WIDE = {"公園", "湖沼", "島", "森林", "山岳", "峡谷", "渓谷", "海岸", "火山"}


def no_cover(k):
    return V.get(k, {}).get("cover") is None


def fetch():
    want = []
    for k in S:
        want += [c["file"] for c in C[k]["candidates"]] if no_cover(k) else [s["file"] for s in S[k]["samples"]]
    want = [f for f in dict.fromkeys(want) if f not in D]
    print("説明を取る写真", len(want), flush=True)
    for i in range(0, len(want), 50):
        q = {"action": "query", "format": "json", "formatversion": "2", "prop": "imageinfo|coordinates", "iiprop": "extmetadata",
             "iiextmetadatafilter": "ImageDescription|Categories", "iiextmetadatalanguage": "en", "colimit": "500", "titles": "|".join(want[i:i + 50])}
        d = json.loads(polite("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(q)))
        for p in d.get("query", {}).get("pages", []):
            m = (p.get("imageinfo") or [{}])[0].get("extmetadata", {})
            co = (p.get("coordinates") or [{}])[0]
            D[p["title"]] = {"desc": m.get("ImageDescription", {}).get("value", "")[:1500], "cat": m.get("Categories", {}).get("value", "")[:1500],
                             "co": [co.get("lat"), co.get("lon")]}
        save("desc.json", D, indent=0)


def reject(spot, file):
    d = D.get(file, {})
    desc = re.sub(r"<[^>]+>", " ", d.get("desc", ""))
    if AIR.search(f"{file} {desc} {d.get('cat', '')}"):
        return "空から"
    if OLD.search(f"{file} {desc[:300]}"):
        return "古い・図・看板"
    lat, lng = d.get("co") or [None, None]
    c = spot["coords"]
    if lat is not None and math.hypot((lat - c["lat"]) * 111, (lng - c["lng"]) * 111 * math.cos(math.radians(c["lat"]))) > (60 if spot["category"] in WIDE else 5):
        return "遠い"
    return None


def pick():
    spots = {s["spotId"]: s for s in load(os.path.join(CONTENT, "spots.json"))}
    excluded = {(x["spotId"], x["file"]) for x in load(os.path.join(CONTENT, "spot-samples-excluded.json"))}
    now = load("samples_before_visual.json")
    keys = list(next(iter(S.values()))["samples"][0])
    out, count, bare = {}, {}, []
    for k, e in S.items():
        first, empty = e["samples"][0], no_cover(k)
        pool = [{**{x: c[x] for x in keys if c.get(x) is not None}, "width": c.get("thumbWidth"), "height": c.get("thumbHeight"), "pickedBy": "auto"} for c in C[k]["candidates"]] if empty else e["samples"][1:]
        rest = []
        for c in pool:
            if c["file"] == first["file"] or (k, c["file"]) in excluded:
                continue
            why = reject(spots[k], c["file"])
            if why:
                count[why] = count.get(why, 0) + 1
            else:
                rest.append(c)
        if empty:
            bare.append(k)
            rest.sort(key=lambda c: (c["width"] or 0) <= (c["height"] or 1))
        out[k] = {**e, "samples": [first] + rest[:5 if empty else 2]}
        have = {}
        for i, c in enumerate(now[k]["samples"]):
            p = f"thumbs/{k}/{i}.jpg"
            if os.path.exists(p):
                with open(p, "rb") as f:
                    have[c["file"]] = f.read()
                os.remove(p)
        for i, c in enumerate(out[k]["samples"]):
            if c["file"] in have:
                with open(f"thumbs/{k}/{i}.jpg", "wb") as f:
                    f.write(have[c["file"]])
    save("samples_before_visual.json", out)
    with open("coverless.txt", "w") as f:
        f.write("\n".join(bare) + "\n")
    print("落とした候補", count, "・代表なし", len(bare), "か所・2枚目以降", sum(len(e["samples"]) - 1 for e in out.values()), "枚")


{"desc": fetch, "pick": pick}[sys.argv[1]]()
