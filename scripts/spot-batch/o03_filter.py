"""海外の段3: 候補を絞る（種類の許可・除外、前に見た候補、台帳と同じ QID・名前・500m 以内を落とす）。国内の s03_filter.py の海外版。

  python3 scripts/spot-batch/o03_filter.py [--stats]   → cands_f.json（国ごとに言語版の多い順）・filter_stats.json（落とした理由の数）
国内との違い:
- Wikidata の種類（P31）は日本語の名前の文字列。行政区画・駅・空港・大学・言語・海・国などの「場所ではないもの」は完全一致か部分一致で落とす。
  国立公園・世界遺産は国内では落としていたが、海外は書く（既存の行にも国立公園がある）。種類に「世界遺産」があれば除外の種類より優先
- 「市場」「市庁舎」のように「市」を含む許す語が、行政区画の「市」で落ちないよう、除外の「市」「区」などは完全一致で見る
- 台帳との重なりは、QID・名前・別名・英語名・出典の Wikipedia の題・座標 500m（海外の行だけと比べる）
"""
import json
import math
import re
import sys
from collections import Counter

from batchlib import load, save, work_dir

work_dir()
raw = load("cands_raw.json")
PREV = set(load("prev_qids.json", []))
L = load("ledger_index.json")
Q, N = set(L["qids"]), set(L["names"])
P = [p for p in L["pts"] if p[4] != "日本"]


def norm(x):
    return re.sub(r"[\s・（）()「」'’\-]", "", x or "").lower()


WL = ['寺', '神社', '宮', '殿', '滝', '山', '岳', '湖', '沼', '池', '公園', '城', '砦', '要塞', '城塞', '城壁', '峡', '渓谷', '海岸', '浜', '岬', '島', '温泉', '庭園', '展望', '橋', '灯台',
      '棚田', '高原', '湿原', '洞', '崖', '丘', '植物園', '町並み', '歴史地区', '旧市街', '史跡', '名勝', '天然記念物', '峠', '砂丘', '森', '並木', '遺跡', '遺構', '石窟', '岩絵',
      '火山', 'カルデラ', '火口', '鍾乳', 'ビーチ', '磯', '奇岩', '岩', '塔', 'タワー', '超高層', '教会', '聖堂', '大聖堂', '修道院', '僧院', 'モスク', '寺院', '仏塔', 'パゴダ', 'ストゥーパ', 'ミナレット',
      '廟', '神殿', '霊廟', '墓', 'ピラミッド', '凱旋門', '門', '記念碑', 'モニュメント', '像', '広場', '噴水', '氷河', '氷原', '峡谷', '環礁', 'サンゴ礁', '自然保護', '国立公園', '世界遺産',
      '観光', '運河', '水路', '劇場', 'オペラ', '闘技場', '円形劇場', '邸宅', '屋敷', '別荘', '宮廷', '博物館', '美術館', '資料館', '記念館', '水族館', '動物園', '遊園地', 'テーマパーク', '牧場',
      '農園', 'ブドウ園', 'ワイナリー', '市場', 'バザール', 'ロープウェイ', '登山鉄道', '保存鉄道', '道の駅', '歴史的建造物', '文化遺産', '建築', 'ダム', '貯水池', '港', 'ホール', '図書館', '時計',
      '古代都市', '考古', '遺産', 'ランドマーク', '名所', '遊歩道', 'トレイル', '巡礼路', '街道', '地下都市', '地下墓地', '洞窟', '泉', '間欠泉', '源流', '大聖堂', 'シナゴーグ', '礼拝堂', 'チャペル', '教区教会']
BL_SUB = ['国立公園の', '海峡', '半島', '諸島', '列島', '島嶼', '遺跡群', '構成資産', '水道', '灘', '海域', 'ラムサール', '山地', '山脈', '山系', '高地', '平野', '盆地', 'ダム湖', '駅', '大学', '学校', '病院',
          '道路', '行政', '自治体', 'コミューン', '基礎自治体', '郡', '事件', '地震', '選挙', '競技場', 'スタジアム', '発電所', '空港', '飛行場', '高速', '鉄道路線', '研究所', '警察', '企業', '会社', '戦い',
          '戦闘', '合戦', '攻城', '川', '派川', 'トンネル', 'インターチェンジ', 'ショッピング', '野球', 'サッカー', 'アリーナ', '球場', '体育館', '役所', '庁舎', '刑務所', '基地', 'オリンピック',
          'グランプリ', '言語', '語族', '大陸', '地域の', '経済', '出版', '政府', '組織', '政党', '文化の', '民族', 'ISO', '事故', '原子力', '緯線', '回帰線', '縁海', '宗教団体', '教区', '司教', '放送']
BL_EXACT = {'区', '郷', '鎮', '県', '市', '村', '町', '州', '洞', '郡', '都市', '首都', '集落', '国', '地域', '海', '湾', '川', '島嶼群', '行政区画', '直轄市', '県轄市', '10万都市', '都市の地区', '大都市',
            '特別市', '広域市', '特別自治道', '道', '省', '自治区', '主権国家', '地区', '包領', '係争中の領域', '山脈', '半島', '諸島', '企業', '大学', '政府機関', '捷運', '公開会社'}
OVERRIDE = '世界遺産'
TITLE_BL = re.compile(r'(戦い|合戦|火災|事件|教区|条約|革命|内戦|オリンピック|グランプリ|選挙|の歴史|の文化|の観光|の経済|の一覧|の交通|の地理|の言語|語|地震)(\s*\(.*?\))?$|^\d{4}年')
BROAD = {'湖', '島', '山', '火山', '成層火山', '活火山', '休火山', '砂漠', '岬', '半島', '環礁', '山脈', '火山島', '氷河', '高原', '湾', '島嶼', 'サンゴ礁', '海岸', 'カルデラ', '淡水湖', '塩湖', '湖沼', '山岳', '山地', '島 (地理学)', '大陸島', '無人島', '有人島', '海洋島', '堰止湖', '氷河湖', 'ひょうたん湖'}
dist_cache = {}


def dist(a, b, c, d):
    R = 6371
    p = math.pi / 180
    x = (d - b) * p * math.cos((a + c) / 2 * p)
    y = (c - a) * p
    return R * math.hypot(x, y)


stats = {}
out = {}
for country, items in raw.items():
    keep, seen, cnt = [], set(), Counter()
    for it in items:
        if it["qid"] in seen:
            continue
        seen.add(it["qid"])
        if it["qid"] in PREV:
            cnt["前に見た"] += 1
            continue
        if it["qid"] in Q:
            cnt["台帳に同じ QID"] += 1
            continue
        t = it["types"]
        toks = [x for x in t.split("|") if x]
        if not toks:
            cnt["種類が無い"] += 1
            continue
        if OVERRIDE not in t and (any(x in BL_EXACT for x in toks) or any(b in x for x in toks for b in BL_SUB)):
            cnt["除外の種類"] += 1
            continue
        if not any(w in x for x in toks for w in WL):
            cnt["許す種類に無い"] += 1
            continue
        base = re.sub(r"\s*\(.*?\)$", "", it["title"])
        if TITLE_BL.search(it["title"]) or base == country:
            cnt["題が事件・歴史など"] += 1
            continue
        if norm(base) in N or norm(it["title"]) in N or (it.get("labelEn") and norm(it["labelEn"]) in N):
            cnt["台帳に同じ名前"] += 1
            continue
        m = re.search(r"Point\(\s*([-+\d.eE]+)\s+([-+\d.eE]+)\s*\)", it["coord"])
        if not m or "<http" in it["coord"]:
            cnt["地球の座標でない"] += 1
            continue
        lng, lat = float(m.group(1)), float(m.group(2))
        near = min(((dist(lat, lng, p[0], p[1]), p[3]) for p in P), default=(99, ""))
        if near[0] < 0.5:
            cnt["台帳の500m以内"] += 1
            continue
        # 湖・島・山だけの種類で言語版が多い物は、五大湖・ニューギニア島・エベレストのように広すぎる・登山が前提になりやすい。
        # 捨てずに broad の印を付け、o04 が 1国あたり --max-broad 件までに抑える（書く担当の枠を「広すぎる」の見送りで使わないため）
        it.update(lat=lat, lng=lng, nearest=near[1], nearestKm=round(near[0], 2), broad=bool(it["n"] >= 40 and set(toks) <= BROAD))
        keep.append(it)
    keep.sort(key=lambda x: -x["n"])
    out[country] = keep
    stats[country] = {"候補": len(items), "残り": len(keep), **dict(cnt)}
save("cands_f.json", out, indent=0)
save("filter_stats.json", stats)
for c, k in out.items():
    print(c, len(k), "/ 候補", len(raw[c]), " ".join(f"{x['title']}({x['n']})" for x in k[:10]))
if "--stats" in sys.argv:
    for c, s in stats.items():
        print(c, s)
