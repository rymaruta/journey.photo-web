"""海外の段5: 担当に割り当てた候補の日本語版 Wikipedia の記事を、全文で1件ずつ取る。国内の s05_fetch_articles.py の海外版。

  timeout 7000 python3 scripts/spot-batch/o05_fetch_articles.py > fetch.log 2>&1
まずダンプ（dumpwp.py・1記事 約0.3〜1秒・要求数の制限なし）。ダンプに無い題だけ API（2秒に1回）。
articles.json の形は国内と同じ（鍵は Q番号。`pref` に国名を入れる＝s06・s07・s10b がそのまま使える）。
海外は `country` と、Wikidata の英語名 `cand.labelEn`（書く担当が nameEn に使う）を持つ。10件ごとに保存し、止まっても続きから走る。
"""
import batchlib
import dumpwp
from batchlib import groups, load, save, wiki_api, work_dir

work_dir()
c = load("cands_f.json")
byq = {it["qid"]: (p, it) for p, items in c.items() for it in items}
want = []
for g in groups():
    for p, qs in load(f"assign_{g}.json").items():
        want += [q for q in qs if q not in want]
arts = load("articles.json", {})
todo = [q for q in want if q not in arts]
print("todo", len(todo), flush=True)
for i, q in enumerate(todo):
    p, it = byq[q]
    r = dumpwp.fetch(it["title"])
    if r:
        arts[q] = {"pref": p, "country": p, "title": r["title"], "revid": r["revid"], "extract": r["extract"], "disambig": r["disambig"], "cand": it}
    else:
        d = wiki_api({"action": "query", "prop": "extracts|revisions|pageprops", "explaintext": 1, "rvprop": "ids",
                      "titles": it["title"], "redirects": 1})
        pg = d["query"]["pages"][0]
        arts[q] = {"pref": p, "country": p, "title": pg.get("title"), "revid": (pg.get("revisions") or [{}])[0].get("revid"),
                   "extract": pg.get("extract", ""), "disambig": "disambiguation" in (pg.get("pageprops") or {}), "cand": it}
    if i % 10 == 0:
        save("articles.json", arts, indent=None)
        print(i, batchlib.STATS, flush=True)
save("articles.json", arts, indent=None)
print("done", len(arts), batchlib.STATS)
