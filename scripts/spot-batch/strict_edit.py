"""直しの台本が使う置き換え。目印がちょうど1回当たらなければ止まる（2026-12-22 第13束・第22束の教訓）。

  from strict_edit import edit_rows
  edit_rows("out/A.json", [("slug", "description", "前の文", "後の文"), …])
- 全部の直しが当たったときだけ書く。1つでも当たらなければ例外で止まり、ファイルは変わらない
- 欄が配列（highlights・compositionTips など）のときは、前の文を含む要素がちょうど1つのときだけ替える。後の文が空ならその要素を消す
- 流したあとは review_keep.py で、前の指摘が戻っていないかを見る
"""
import json


def edit_rows(path, edits):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    rows = {r["slug"]: r for r in data["rows"]}
    for slug, field, old, new in edits:
        if slug not in rows:
            raise ValueError(f"行が無い: {slug}")
        v = rows[slug].get(field)
        if isinstance(v, str):
            if v.count(old) != 1:
                raise ValueError(f"目印が {v.count(old)} 回: {slug} {field}「{old}」")
            rows[slug][field] = v.replace(old, new)
        elif isinstance(v, list) and all(isinstance(x, str) for x in v):
            hit = [i for i, x in enumerate(v) if old in x]
            if len(hit) != 1:
                raise ValueError(f"目印が {len(hit)} 個: {slug} {field}「{old}」")
            x = v[hit[0]].replace(old, new)
            rows[slug][field] = v[:hit[0]] + ([x] if x else []) + v[hit[0] + 1:]
        else:
            raise ValueError(f"欄が文でも文の配列でもない: {slug} {field}")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    return len(edits)
