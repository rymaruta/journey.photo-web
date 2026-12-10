"""海外の「本文を厚くする束」の反映: out/E*.json の rows（slug と新しい description）を content/spots.json に書く。

  SPOT_BATCH_DIR=/home/user/spot-batch/en1 python3 scripts/spot-batch/en_apply.py
説明（description）だけを差し替える。ほかの欄・順番・書き方（インデント）は変えない。
"""
import glob
import json
import os

from batchlib import CONTENT, work_dir

work_dir()
path = os.path.join(CONTENT, "spots.json")
raw = open(path, encoding="utf-8").read()
spots = json.loads(raw)
by = {s["slug"]: s for s in spots}
n = 0
for f in sorted(glob.glob("out/E*.json")):
    for r in json.load(open(f, encoding="utf-8")).get("rows", []):
        s = by.get(r["slug"])
        if s is None or not r.get("description"):
            continue
        if s.get("description") != r["description"]:
            s["description"] = r["description"]
            n += 1
indent = 2 if raw.startswith("[\n  ") else 4
with open(path, "w", encoding="utf-8") as fp:
    fp.write(json.dumps(spots, ensure_ascii=False, indent=indent) + "\n")
print("書き換えた", n, "件")
