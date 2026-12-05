"""日本語版 Wikipedia のダンプ（dumps.wikimedia.org の multistream）から記事の全文を取る。

API は 2秒に1回・429 で1記事 約12秒かかる。ダンプは範囲指定で1記事ぶんの塊（約100記事・数百KB）だけ落とすので、
要求数の制限に当たらず、1記事 約1秒。**本文は wikitext から作る**（API の extract とは細部が違う: 表・箱は含めない）。
DUMP_DIR（既定 /home/user/spot-batch/dump）に idx.bz2（索引）と idx.pkl（索引の控え）を置く。ダンプは月に2回更新される。
"""
import bisect
import bz2
import time
import os
import pickle
import re
import urllib.request

import mwparserfromhell as mw

DUMP_DIR = os.environ.get("DUMP_DIR", "/home/user/spot-batch/dump")
BASE = "https://dumps.wikimedia.org/jawiki/latest/"
BIG = BASE + "jawiki-latest-pages-articles-multistream.xml.bz2"
UA = "JourneyPhotoSpotCheck/1.0 (https://journey-photo.com)"
_idx = []
_cache = {}


def _index():
    if _idx:
        return _idx[0]
    pk = os.path.join(DUMP_DIR, "idx.pkl")
    if not os.path.exists(pk):
        d = {}
        for l in bz2.open(os.path.join(DUMP_DIR, "idx.bz2"), "rt", encoding="utf8"):
            o, _i, t = l.rstrip("\n").split(":", 2)
            d[t] = int(o)
        offs = sorted(set(d.values()))
        with open(pk, "wb") as f:
            pickle.dump((d, offs), f)
    with open(pk, "rb") as f:
        _idx.append(pickle.load(f))
    return _idx[0]


def _stream(off, nxt):
    if off in _cache:
        return _cache[off]
    last = None
    for attempt in range(6):
        if attempt:
            time.sleep(3 * attempt)  # 接続を切られたときは間をあけて取り直す（2026-12-05: 連続で切られて止まった）
        try:
            r = urllib.request.Request(BIG, headers={"Range": f"bytes={off}-{nxt - 1}", "User-Agent": UA})
            x = bz2.decompress(urllib.request.urlopen(r, timeout=120).read()).decode("utf8")
            if len(_cache) > 40:
                _cache.clear()
            _cache[off] = x
            return x
        except Exception as e:  # noqa: BLE001
            last = e
    raise last


def raw(title, depth=0):
    """(正式な題, 版番号, wikitext) か None。転送は5回まで辿る。"""
    d, offs = _index()
    t = title.replace("_", " ")
    if t not in d:
        return None
    o = d[t]
    n = offs[bisect.bisect_right(offs, o)] if offs[-1] != o else o + 5_000_000
    x = _stream(o, n)
    m = re.search(r"<page>\s*<title>" + re.escape(t) + r"</title>.*?</page>", x, re.S)
    if not m:
        return None
    pg = m.group(0)
    rid = re.search(r"<revision>\s*<id>(\d+)</id>", pg)
    txt = re.search(r"<text[^>]*>(.*?)</text>", pg, re.S)
    body = (txt.group(1) if txt else "").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"').replace("&amp;", "&")
    mm = re.match(r"\s*#(?:REDIRECT|転送)\s*\[\[([^\]|#]+)", body, re.I)
    if mm and depth < 5:
        return raw(mm.group(1).strip(), depth + 1)
    return t, int(rid.group(1)) if rid else None, body


SKIP_SEC = {"脚注", "注釈", "出典", "参考文献", "関連項目", "外部リンク", "関連文献", "参照", "脚注・出典"}


def plain(body):
    """wikitext → API の explaintext に近い平文（見出しは「== 見出し ==」）。"""
    code = mw.parse(body)
    for l in list(code.filter_wikilinks()):
        if re.match(r"\s*(File|Image|ファイル|画像|Category|カテゴリ)\s*:", str(l.title), re.I):
            try:
                code.remove(l)
            except ValueError:
                pass
    for hd in list(code.filter_headings()):
        try:
            code.replace(hd, f"\n@@H{hd.level}@@ {hd.title.strip_code().strip()}\n")
        except ValueError:
            pass
    for n in list(code.filter_templates(recursive=False)):
        try:
            code.remove(n)
        except ValueError:
            pass
    for tag in list(code.filter_tags()):
        if str(tag.tag).lower() in ("ref", "gallery", "references", "imagemap", "timeline", "math", "syntaxhighlight", "table", "div", "small"):
            try:
                code.remove(tag)
            except ValueError:
                pass
    out = []
    skip = False
    for line in code.strip_code(normalize=True, collapse=True).splitlines():
        s = line.strip()
        if not s or s.startswith(("{|", "|", "!", "|}", "Category:", "カテゴリ:", "File:", "ファイル:", "Image:", "画像:")):
            continue
        h = re.match(r"^@@H(\d)@@ (.+)$", s)
        if h:
            skip = h.group(2) in SKIP_SEC
            if not skip:
                eq = "=" * int(h.group(1))
                out.append(f"\n{eq} {h.group(2)} {eq}")
            continue
        if not skip:
            out.append(s)
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip()


def fetch(title):
    """{'title','revid','extract','disambig'} か None。"""
    r = raw(title)
    if not r:
        return None
    t, rid, body = r
    dis = bool(re.search(r"\{\{\s*(曖昧さ回避|aimai|Aimai|disambig|Dmbox)", body, re.I))
    return {"title": t, "revid": rid, "extract": plain(body), "disambig": dis}
