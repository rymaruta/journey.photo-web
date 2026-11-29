"""海外の束（docs/spot-batch-runbook.md の第15章）の台本が共通で使うもの。

- 対象国の表は state/world-countries.json（国名・Wikidata の Q番号・地域・優先度・記事の中の呼び名）
- Wikidata の SPARQL は 2秒に1回・1本だけ。国全体（P17）の問い合わせが重い国は 60秒で切られるので、
  切られたら県・州・省など1段目の区分（P131+）ごとに分けて取り直す（o02_cands.py）
- 台帳（content/spots.json）の KNOWN_COUNTRIES（lib/data/__tests__/spotsLedger.test.ts）に無い国は足せない
  （足すときはそのテストの一覧と COUNTRY_TIME_ZONES に1行ずつ足す）
"""
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request

import batchlib
from batchlib import CTX, PG, STATE, UA, load


class WdTimeout(Exception):
    """Wikidata が 60 秒で切った・結果が途中で切れた"""


def countries():
    return load(os.path.join(STATE, "world-countries.json"))


def country_table():
    return {c["name"]: c for c in countries()}


def known_countries():
    """台帳のテストが許す国名（KNOWN_COUNTRIES）。テストの文を読んで取る。"""
    t = open(os.path.join(PG, "lib", "data", "__tests__", "spotsLedger.test.ts"), encoding="utf-8").read()
    i = t.index("const KNOWN_COUNTRIES")
    j = t.index("]);", i)
    return set(re.findall(r'"([^"]+)"', t[i:j]))


def qid(uri):
    return uri.rsplit("/", 1)[-1]


def sparql_once(q, timeout=75):
    """1本だけ流す。429・503 は retry-after に従って最大5回。60秒の打ち切り・切れた結果は WdTimeout。"""
    body = urllib.parse.urlencode({"query": q}).encode()
    last = None
    for attempt in range(5):
        w = batchlib._last[0] + 2.0 - time.time()
        if w > 0:
            time.sleep(w)
        batchlib._last[0] = time.time()
        batchlib.STATS["req"] += 1
        req = urllib.request.Request("https://query.wikidata.org/sparql", data=body, headers={
            "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/sparql-results+json"})
        try:
            with urllib.request.urlopen(req, context=CTX, timeout=timeout) as r:
                raw = r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            if e.code in (429, 503):
                ra = e.headers.get("retry-after")
                w2 = float(ra) if ra and ra.isdigit() else 10 * (attempt + 1)
                batchlib.STATS["429" if e.code == 429 else "5xx"] += 1
                batchlib.STATS["waited"] += w2
                time.sleep(w2)
                continue
            raise WdTimeout(f"HTTP {e.code}")
        except Exception as e:  # noqa: BLE001  接続切れ・読み取りの時間切れ
            last = e
            if attempt >= 1:
                raise WdTimeout(str(e)[:100])
            time.sleep(5)
            continue
        try:
            return json.loads(raw)["results"]["bindings"]
        except Exception as e:  # noqa: BLE001  60秒で切れて途中までの JSON が来た
            raise WdTimeout("結果が途中で切れた: " + str(e)[:60])
    raise WdTimeout("応答しません: " + str(last))
