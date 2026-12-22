"""確かめ役の指摘が、最後の行に生きているかを機械で見る（国内・海外の両方で使う・2026-12-22 第13束）。

  python3 scripts/spot-batch/review_keep.py out/A.json out/B.json …
第13束では、説明を書き直したときに前に直した指摘が5件戻った（誤った地名・「2番目の」の抜けなど）。目では気づけなかった。

表は作業用フォルダの review/keep.txt。1行1スポット:
  <slug>|残っていたら失敗の語（, 区切り）|無ければ失敗の語（, 区切り）|出どころ（RA R2 など）
- 語は行の JSON の文字列の中を探す。欄ごとに見たいときは `"category": "寺院"` のように JSON の形で書く
- slug が * の行は全部の行に当てる（使い回しのこつ・人出の言い方など、束の決まり）
- review/*.json（CHANGES*.json を除く）の error と fix のうち、表に無い slug も一覧に出す
- 直す前の版にも当てて、失敗が出ること（検査が効いていること）を確かめる
"""
import glob
import json
import sys

from batchlib import load, work_dir

work_dir()
rows = {r["slug"]: json.dumps({k: v for k, v in r.items() if k != "articleTitle"}, ensure_ascii=False) for f in sys.argv[1:] for r in load(f)["rows"]}
if not rows:
    raise SystemExit("行が無い（out/<組>.json を渡す）")
n = bad = 0
known = set()
for line in open("review/keep.txt", encoding="utf-8"):
    line = line.rstrip("\n")
    if not line.strip() or line.startswith("#"):
        continue
    slug, ng, must, src = (line.split("|") + ["", "", ""])[:4]
    known.add(slug)
    targets = rows if slug == "*" else {slug: rows[slug]} if slug in rows else {}
    if not targets:
        print("行が無い（見送り済み）:", slug)
    for s, t in targets.items():
        for w in filter(None, ng.split(",")):
            n += 1
            if w in t:
                bad += 1
                print("戻っている:", s, f"「{w}」", src)
        for w in filter(None, must.split(",")):
            n += 1
            if w not in t:
                bad += 1
                print("消えている:", s, f"「{w}」", src)
found = set()
for f in glob.glob("review/*.json"):
    if "CHANGES" in f:
        continue
    d = load(f)
    for x in d.get("findings", []) if isinstance(d, dict) else d:
        if isinstance(x, dict) and x.get("severity") in ("error", "fix") and x.get("slug") in rows:
            found.add(x["slug"])
print(f"検査 {n}・失敗 {bad}")
if found - known:
    print("指摘があるのに表に無い行:", " ".join(sorted(found - known)))
sys.exit(1 if bad else 0)
