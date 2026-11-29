"""海外の段4: 国を組（A〜F）に分け、国ごとに言語版の多い順から N 件ずつ担当を決める。国内の s04_assign.py の海外版。

  python3 scripts/spot-batch/o04_assign.py --groups 6 --per-country 11 [--caps アメリカ=14,台湾=8] [--only 台湾,韓国]
- assign_<組>.json の鍵は国名（値は Q番号の並び）。組は6つまで
- 組は地域（state/world-countries.json の area と並び順）で続けて切る。1組の担当が同じ地域の国を続けて書くほうが、
  国名・地名・州や県の書き方がそろうため。件数は組ごとにほぼ同じになるよう、並びを保ったまま切る
- 候補が --per-country に満たない国はその数だけ渡す
"""
import argparse
import string

from batchlib import load, save, work_dir
import worldlib

ap = argparse.ArgumentParser()
ap.add_argument("--groups", type=int, default=6)
ap.add_argument("--per-country", type=int, default=11)
ap.add_argument("--caps", default="", help="国ごとの上限の上書き（例 アメリカ=14,台湾=8）")
ap.add_argument("--max-broad", type=int, default=2, help="湖・島・山だけの種類で広すぎる物（o03 の broad）は1国あたりこの件数まで")
ap.add_argument("--only", default="", help="この国だけ")
a = ap.parse_args()
if a.groups > 6:
    raise SystemExit("組は6つまで")
work_dir()
c = load("cands_f.json")
caps = {k: int(v) for k, v in (x.split("=") for x in a.caps.split(",") if x)}
only = set(x for x in a.only.split(",") if x)
order = [x["name"] for x in worldlib.countries()]
targets = [n for n in order if n in c and c[n] and (not only or n in only)]
# 同じ Q番号が2か国の候補にあるとき（エベレスト・サハラ砂漠・国境の湖）は、先に決まった国（表の並び）の組に1回だけ入れる
taken, take = set(), {}
for n in targets:
    take[n] = []
    nb = 0
    for x in c[n]:
        if len(take[n]) >= caps.get(n, a.per_country):
            break
        if x.get("broad"):
            if nb >= a.max_broad:
                continue
            nb += 1
        if x["qid"] not in taken:
            taken.add(x["qid"])
            take[n].append(x["qid"])
total = sum(len(v) for v in take.values())
names = list(string.ascii_uppercase[: a.groups])
G = {g: {} for g in names}
acc, gi = 0, 0
for n in targets:
    # この国を入れた後の累計が、次の組の境目を越える側へ寄せる（国を割らない）
    if gi < a.groups - 1 and acc >= total * (gi + 1) / a.groups:
        gi += 1
    G[names[gi]][n] = take[n]
    acc += len(take[n])
for g, v in G.items():
    save(f"assign_{g}.json", v)
    print(g, sum(len(x) for x in v.values()), " ".join(f"{k}{len(x)}" for k, x in v.items()))
print("合計", total)
