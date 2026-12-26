# 撮影スポットの束を1つ回す手順（新しいセッション向け）

国内の撮影スポットを、日本語版 Wikipedia の記事と1文ずつ照らして書き、別の担当が反証し、写真を1枚ずつ目で見てから
本番に出すまでの手順。**この文書と `scripts/spot-batch/` だけで、前の会話を知らないセッションが1束（100〜150 件）回せる**
ように書いてある。owner の委任（2026-10-31・rymaruta/journey.photo-ios#410）の範囲で、聞かずに本番まで出してよい。

- 第3束（162 件）・第4束（178 件）・第5束（146 件）をこの手順で出した。台本はそのとき使ったものを名前を付けて置いたもの
- 1束にかかる時間の目安: 候補と記事の取得 約1〜1.5時間、書く＋反証＋直し 約1時間、写真 数時間（Commons が絞るため）、
  検査と反映 約1時間。**文章と写真は分けて出してよい**（第4束・第5束は文章を先に出し、写真を次の束と一緒に出した）

## 目次
0. 始める前に（札・ほかの反映・決まり）
1. 作業用フォルダを作る（s01）
2. 候補を取る・絞る・組に分ける（s02〜s04）
3. 記事を取る（s05〜s07）
4. 書く → 照合 → 反証 → 直す → 二度目の確かめ（担当）
5. 公式サイト・座標を確かめる（s10a・s10b）
6. 台帳へ足す・テスト・文章のコミット（s11・s20）
7. 作例の候補を集める（s12・s13）
8. 写真を落とす・目で見る・反映する（s14〜s17）
9. 検査 → develop → 本番 → 本番で確かめる（s19）
10. #410 に報告する
11. 止まったとき・使用上限に当たったときの続け方
12. 決まりの一覧（破ったことがあるもの）
13. 濃くする束（公開済みの行の説明を書き直す）
14. 文化庁データベースから増やす束
15. 海外の束（国ごとに候補を取る・o01〜o20）
16. 行く前に知りたい事実を足す束
17. 知られ具合（`fame`）を作り直す

---

## 0. 始める前に

1. **札**: rymaruta/journey.photo-ios#410 に「作業中」の印を付け、コメントに担当（このセッション）と枝の名前を書く
2. **ほかの反映と重ねない**: journey.photo-ios で「本番に出す」の印の札が開いていないか、photo-gallery の Actions で
   `Deploy Site`・`Deploy API Lambdas` が走っていないかを見る（GitHub MCP の `list_issues`・`actions_list`）。本番に出すのは
   それが終わってから
3. **費用**: Actions は無料枠を超えている見込み（CLAUDE.md）。この手順で使う Actions は本番の Deploy Site（1回 約25分）だけ。
   試しに流すワークフローは無い。費用・データベース・GSI が増える変更はこの手順に含まれない（あれば owner の承認）
4. 作業ツリー: photo-gallery を `git fetch origin develop main` し、`origin/develop` から枝を切る（s01 は main にだけある行も重なりの材料に足す。第7束で main 側の別の追加と3件重複したため）
   （例 `claude/spots-batch6`）。**`npm run verify` を2本同時に流さない**ので、別の検査が走っている作業ツリーでは作業しない

## 1. 作業用フォルダを作る

```bash
export SPOT_BATCH_DIR=/home/user/spot-batch/b6        # 束ごとに新しいフォルダ（中身は git に入れない）
cd <photo-gallery>
python3 scripts/spot-batch/s01_init.py
```

作るもの: 台帳の控え（`ledger_base.json`）・索引（`ledger_index.json`＝既知の QID・名前・座標）・県ごとの既存スポット
（`ledger_nearby/<県>.json`）・前の束で見た候補（`prev_qids.json`＝`scripts/spot-batch/state/seen-qids.json`）・
公開の少ない県の順（`published_by_pref.json`）・道を埋めた指示書（`prompts/`）。

## 2. 候補を取る・絞る・組に分ける

```bash
timeout 1800 python3 scripts/spot-batch/s02_cands.py --lowest 19 > cands.log 2>&1   # 公開の少ない 19 県（約5分）
python3 scripts/spot-batch/s03_filter.py                                           # 県ごとの残りの候補数が出る
python3 scripts/spot-batch/s04_assign.py --groups 4 --per-pref 14
```

- 県は「公開の少ない順」（目標は1県 100 か所）。県を指定するなら `--prefs 長野県,香川県`
- 1県 14 件を渡すと、約半分が書ける（残りは理由つきで見送り）。**19 県 × 14 件 ≒ 266 件 → 書くのは 約150 件**。
  **書く件数の上限は置かない**（2026-11-04 owner）。量は渡す候補の数で決める
- 前の束で見送った候補は `state/skipped.json` に理由・種類・見直す条件つきで残る。
  「上限のため見送り（書ける）」の候補は s01 が次の束の候補に戻す（第3〜5束で上限を置いていた名残）
- 残りの候補が 14 件に満たない県は、その数だけ渡す
- **言語版3つ以上の候補が尽きた県は `--min-n 1`**（日本語版だけの記事まで広げる）。第22束（2026-12-22）では公開の少ない19県で3つ以上の候補が15件しか残っていなかった。広げると記事が短く、港・運動公園・峠・道路橋や複数の県に出る温泉が多く混ざるので、s03 のあとに落としてから s04 に渡した（152件を渡して書けたのは98件）
- **熊本県は `state/held.json` の 8 件が保留**（2026-07-28 の「令和8年熊本地震」のあと、記事に被害の記述が無く確かめられない）。
  記事が更新されて被害の有無が書かれたら、その行を見直して出す

## 3. 記事を取る

```bash
timeout 7000 python3 scripts/spot-batch/s05_fetch_articles.py > fetch.log 2>&1      # 背景で流す（約1時間）
python3 scripts/spot-batch/s06_snap.py A    # 組 A の分がそろったら articles_A.json を切り出す（そろうまで待つ）
timeout 1800 python3 scripts/spot-batch/s07_coordcheck.py                          # s05 が終わってから
```

- 背景のコマンドは既定 30 分で止められる。**`timeout` を長く付け、Bash の `run_in_background` で流す**
- **取得中に同じ API を叩かない**（curl の疎通確認も2本目になる）
- 組ごとに snap が終わったら、その組の書く担当を始めてよい（全部を待たない）

## 4. 書く → 照合 → 反証 → 直す → 二度目の確かめ

担当への指示文は `$SPOT_BATCH_DIR/prompts/agents.md`（雛形 1〜4）。決まりは `prompts/WRITER.md`・`prompts/REVIEWER.md`。

| 段 | 担当 | 数 | 待ち方 |
|---|---|---|---|
| 書く | 組ごとに1人（雛形1） | 4 | 背景で並べる。終わった組から次へ |
| 照合 | 書く担当が自分で `judge.mjs` を流す | — | 問題0になってから報告が来る |
| 反証 | 組ごとに別の1人（雛形2） | 4 | 書いた組が終わったらすぐ始める |
| 直す | 書いた担当に SendMessage（雛形3） | — | 反証が終わった組から |
| 二度目 | 1人（雛形4） | 1 | 全部の組の直しが終わってから |

- 照合: `SPOT_BATCH_DIR=… node scripts/spot-batch/judge.mjs out/A.json out/B.json out/C.json out/D.json`。
  **組のファイルを全部渡す**（組の間の重なりも見るため）
- 反証の指摘をそのまま渡さず、親が決めること: 見送りに移す行（座標を確かめられない・日帰りで行けるか分からない山）、
  `coordsDoubt` を付ける行、同じ候補が2組に割り当てられたとき（記事の県の組で1回だけ）、名前のそろえ方
- 記事の題と名前が合わない（例「戸隠神社 中社・宝光社」）ときは、記事の中の呼び名と照らして同じ対象と確かめてから
  `subject_ok.json` に slug を足す
- 記事に県名の語が無く judge が「記事に県名が無い」と言うとき（久留米市美術館・門倉崎など）: 記事が書く市町村が**その県にしか無い**と親が確かめたら、`region_ok.json` に slug を足す（2026-11-22 owner 承認）。市町村の照合（記事に市町村名があること）は免除しない。記事に市町村も無い行（大野岳・北横岳など）は免除せず見送る
- 二度目の確かめの直し（10件前後）は親が自分で入れてよい（文字列の置き換え → judge）
- 第3〜5束の実績: 反証の指摘 誤り 6・直し 68（第5束）、二度目で直し 10。**二度目を飛ばさない**（直しで新しい誤りが入る）
- **直しは、目印が当たらなければ止まる台本で入れる**（`strict_edit.py` の `edit_rows`。全部当たったときだけ書く）。当たらない置き換えが黙って抜け、
  「直した」と報告した指摘が直っていなかった（第22束・第13束）
- **指摘が最後まで生きているかを機械で見る**（`review_keep.py`・国内と海外の両方・2026-12-22）。反証・二度目の error と fix を `review/keep.txt` に
  「残っていたら失敗の語」「無ければ失敗の語」の形で書き、直しを入れるたびに `python3 scripts/spot-batch/review_keep.py out/A.json …` を流して失敗0にする。
  直す前の版にも当てて、失敗が出る（＝検査が効いている）ことを確かめる。文を書き直すと前の指摘が戻る（第13束で5件: 誤った地名、「2番目の」の抜けなど）。
  確かめ役に「前の指摘が戻っていないか」を頼むときも、この表を渡す
- **公開する出典（`aiCheck.sources`）には、実際に頁を開いて読んだ物だけを載せる**（2026-12-22）。403 などで開けず、検索結果の要旨だけを見た頁は載せない。
  その出典が無いと成り立たない文は削り、行が成り立たなくなれば見送る。開いた頁の該当の一文は、行の `extraSources` の `quote` に写しておく（台帳には出ない。確かめ役が照らす）
- 確かめが2回を超えるときは、変わった文だけを前後つきの一覧（`review/CHANGES*.json`）にして渡し、差分だけを見てもらう

## 5. 公式サイト・座標を確かめる

```bash
python3 scripts/spot-batch/s10a_sitecheck.py out/A.json out/B.json out/C.json out/D.json
python3 scripts/spot-batch/s10b_coordcmp.py  out/A.json out/B.json out/C.json out/D.json
```

- 公式サイト: 題を目で見る。**別の施設のページ（第5束: 西宮神社の欄が神社庁の別の神社の頁）・英語のページ**は
  `sites.json` のその URL を `{"ok": false, "manual": "理由"}` に書き換える。同じサイトへの 301 は行の URL を転送先に直して
  流し直す。404・403・つながらないものは載らない（build が ok だけ載せる）
- 座標: 表に出た行は build が記事の座標を使う。**記事に座標が無く Wikidata も粗い（小数2桁ちょうど・格子ちょうど）行は見送る**
  （`drops.json` に slug と理由。第5束: 東赤石山・医光寺・山形市野草園）

## 6. 台帳へ足す・テスト・文章のコミット

```bash
python3 scripts/spot-batch/s11_build.py out/A.json out/B.json out/C.json out/D.json
npx vitest run lib/data/__tests__ lib/utils/__tests__/spotAutoLink.test.ts     # 台帳のテストと #425 の自動リンク
python3 scripts/spot-batch/s20_record_seen.py --batch 第6束                     # 見た候補の控えと、見送りの理由（state/skipped.json）を更新
git add content/spots.json scripts/spot-batch/state && git commit
```

- build は毎回 `origin/develop` の台帳に戻してから足す（何度流しても同じ）。既存の行は変えない
- **#425 の `spotAutoLink`（本番の写真48件）が落ちたら**、写真とスポットの結び付きが変わったということ。
  rymaruta/journey.photo-ios#425 に何が変わったかを書く
- 台帳のテストが落ちたら、直すのは行の方（テストの例外を足すのは、日本語として正しいのに見張りが誤って掛かったときだけ。
  第5束: 伊藤若冲の「冲」）
- コミットの本文: 県ごとの件数・見送りの件数と理由の内訳・反証の件数・座標と公式サイトの扱い（第5束の 9cdffac6 が手本）

### 見送りは捨てずに残す（`state/skipped.json`・2026-11-04 owner）

見送った候補は、Q番号・記事の題・県・束・日付・**理由の文**・**種類**（`kind`）・**見直す条件**（`revisitWhen`）を
1行ずつ持つ（第3〜5束の 401 件から始めた）。種類は `batchlib.classify_skip` が理由の文から決める。

- `revisitWhen` が null（台帳と重なる・県が違う・いまは見るものが無い など）は、記事が変わっても書かない
- それ以外（記事に景色の記述が乏しい・山小屋が前提・災害で通行止め・座標を確かめられない など）は、記事が更新されたら
  拾い直せる。候補が尽きてきた県では、その県の見送りを読み、記事の版（`revisions`）が見送った日より新しいものだけ
  取り直して書き直してよい
- 「上限のため見送り（書ける）」（第3〜5束で県ごとの上限を置いていた名残。京都御所・大徳寺など 8 件）は、
  s01 が次の束の候補に戻す。**書く件数の上限は今は無い**

## 7. 作例の候補を集める

```bash
timeout 7000 node scripts/spot-batch/s12_collect_samples.mjs > collect.log 2>&1   # 背景で流す（146 か所で 約20分）
# ログが「retry … maxlag 待ち」だけで 1 か所目が出ない（2026-11-13 に 1 時間以上詰まった）ときは、
# Wikidata の複製の遅れが 5 秒を超え続けている。429 ではない。読み取りだけで 5 回しか引かないので、
# SPOT_MAXLAG=120 を付けて流し直す（間隔は変えない）。再開は保存済みの所を飛ばす
SPOT_MAXLAG=120 timeout 7000 node scripts/spot-batch/s12_collect_samples.mjs > collect.log 2>&1
node scripts/spot-batch/s13_restore_candidates.mjs
git add content/spot-samples.candidates.json && git commit                         # 候補だけ。確定ファイルは目視のあと
```

- s13 は「新しいスポットの分だけ候補を足した形」にし、確定ファイル（`spot-samples.json`）は develop の版に戻す。
  機械が選んだ作例は `samples_before_visual.json` に控える。**見ていない写真は画面に出さない**
- 既存のスポットの候補が1件でも変わっていたら止める（`git diff` で `spots` の中の既存の鍵を突き合わせる）

## 8. 写真を落とす・目で見る・反映する

```bash
timeout 7000 python3 scripts/spot-batch/s14_dl_thumbs.py --max-index 1 > dl.log 2>&1    # まず各スポットの1枚目
python3 scripts/spot-batch/s15_visual_groups.py first --per 27                          # visual/group<N>.json
#   → 目で見る担当（雛形5）を組ごとに1人。並べてよい
python3 scripts/spot-batch/s14b_repick.py desc && python3 scripts/spot-batch/s14b_repick.py pick   # 目視のあと。空から・古い絵・遠い写真を先に落とし、代表なしの場所は候補の全部から選び直す
timeout 7000 python3 scripts/spot-batch/s14_dl_thumbs.py --max-index 3 > dl2.log 2>&1   # 2・3枚目（目視と並べてよい）
python3 scripts/spot-batch/s15_visual_groups.py rest --per 56                           # visual/pending<N>.json
#   → 2枚目以降の担当（雛形6）
python3 scripts/spot-batch/s16_apply_visual.py           # 確定ファイルと外した写真の一覧を書く
python3 scripts/spot-batch/s17_place_covers.py
npx tsx --import ./scripts/spot-batch/fetch-shim.mjs scripts/promote-sample-covers.ts --slug=$(cat $SPOT_BATCH_DIR/cover_slugs.txt)
node scripts/spot-cover-large.mjs && node scripts/spot-thumbs.mjs --check
```

- Commons の画像サーバーはこの環境の出口を強く絞る（第4束: 要求の約半分が 429・1分に数枚）。1枚目を先に取り、
  2・3枚目は目視と並べて落とす
- **1人に渡すのは 1枚目なら 27 枚・2枚目以降なら 56 枚まで**。多く渡すと途中で画像を開けなくなり、見ずに決める
  （第4束: 81 枚の担当が見ずに決め、全部やり直した）。報告で「見られなかった」「見ずに書いた回があった」と言われたら、
  その組を別の担当で開き直す
- 担当が「確かめられない」「否定しきれない」と書いた写真は親が自分で開いて見て、外す方に倒すなら
  `visual/overrides1.json` に書く（形は s16 の説明）
- **海外は、パノラマの自由が無い国の現代の建物・記念碑・像が主役の写真を、s16 の前に外す**（決まりは
  `docs/spot-samples-commons.md`「パノラマの自由が無い国の現代建築」）。海外の第13束では反映のあとに気づき、代表 19 枚を外し直した。
  新しい国は `Commons:Freedom of panorama/table` で建物の欄を先に見る。文の思い込みで残さず、その国の写真を並べて目で見る
  （「古い兵舎の博物館」の写真が、現代のガラス張りの棟だった）
- 代表写真は fetch-shim で**目で見た手元の画像から置く**（Commons に取り直さない）
- **美術館・博物館は、展示中の現代の作品が大きく写っていないかを見る**（2026-12-26）。写真の許しと、写っている作品の
  作者の権利は別。大きく写っていれば代表にも作例にもしない。建物の外か、作品が主役でない広間を選ぶ
  （スコットランド国立肖像画美術館の代表に現代の絵が大きく写っていて、外観に替えた）
- **題名に Portrait・Festival・Race などのある写真は代表に上がらない**（`EVENT_OR_PERSON`。「…Portrait Gallery」の外観も当たる）。
  題名の違う写真を選び、置いたあとに代表の数が合うかを見る
- **縦長の写真（縦÷横が 1.0 を超える）を代表にするときは、頁の頭（390×844）と一覧の小さい札で切り抜いた姿を実際に開いて見る**。主役（顔・社殿・滝の要）が切れるものは代表から外し、作例には残す（第22束: 呼子大仏の代表は顔が切れて胴体だけになった）。縦長は `public/images/spots/<slug>.jpg` の寸法で機械で拾える
- 反映のあと、既存のスポットの作例・代表写真・候補が1件も変わっていないことを機械で突き合わせる
  （`spot-images.json`・`spot-samples.json`・候補の `spots` を develop と比べ、既存の鍵の値が同じか）
- **権利が `pd` だけ・`mixed:` の写真は、見る前に外す**（2026-12-23・第14束）。根拠を書けないので画面に出せず
  （`toSpotSample` が undefined）、残すと `spotSamples.test.ts` が落ちる。空から・古い絵・遠い座標と一緒に機械で落とし、
  残りから1か所4枚までを一度に落として見ると、選び直しの往復が要らない（第15束）
- コミット: `content/spot-images.json`・`spot-samples*.json`・`scripts/spot-thumbs.manifest.json`・`public/images/spots`
  （第4束の 7d77ffd3 が手本: か所数・ライセンスの内訳・外した理由の内訳・1,200px の版の数）

## 9. 検査 → develop → 本番 → 本番で確かめる

```bash
rm -rf .next out && timeout 7000 npm run verify > verify.log 2>&1     # 背景で（約25分）。2本同時に流さない
```

1. **全関門 緑**を確かめる。単体テストが1件だけ落ち、それが今回触っていない画面のテストなら、単独で3回と全体をもう一度流して
   全部通ることを確かめ、PR にそう書く（第5束: `CommentSection` が負荷の下で1回落ちた）
2. 枝を push → develop への PR → マージ（`mcp__github__merge_pull_request`）
3. 本番: `git checkout -B <枝>-prod origin/main` → 束のコミットを `git cherry-pick` → この枝でもう一度 `npm run verify`
   → develop と `content/`・`public/images/spots`・`scripts/spot-thumbs.manifest.json` が1バイトも違わないことを
   `git diff origin/develop --stat -- …` で確かめる
4. #410 に「本番に出す」の印を付け、main への PR → マージ → `Deploy Site` が成功するのを待つ（約25分。終わると知らせが来る）
5. `python3 scripts/spot-batch/s19_prodcheck.py`: アプリ向け JSON の国内の行数が「前の数＋足した数」で、新しい行が全部載り、
   新しいページが 200 で名前が本文にあること
6. 「本番に出す」の印を外す

## 10. #410 に報告する

コメントの形（日本語・結論から）:

```
## 第<N>束を本番に出しました（国内 <前> → <後>）
- PR: develop #…・本番 #…・Deploy Site run …（成功）
### 県ごとの件数
| 県 | 件数 | … |
### 確かめたこと
- 記事の全文と1文ずつ照合 → 確かめ役が反証（誤り n・直し n）→ 二度目の確かめ（直し n）
- 座標（記事の座標に替えた行 n・見送り n）・公式サイト（載せなかった n と理由）
- npm run verify 全関門 緑・台帳のテスト・#425 の自動リンク
- 本番: アプリ向け JSON の国内 <n> 行に新しい <n> 行が載っている・新しいページ 200
### 見送ったもの（理由の内訳）
### 確かめていないこと
- 写真（作例・代表写真）は次の束と一緒に出す、など
```

## 11. 止まったとき・使用上限に当たったときの続け方

- **作業用フォルダの中身が状態そのもの**。どの台本も、できている分を飛ばして続きから走る
  （s02: `cands_raw.json` の県、s05: `articles.json` の記事、s07: `wpcoords.json`、s14: `thumbs/` の画像、
  s11: `ids.json` の spotId）
- 担当（Agent）が使用上限で止まったら、上限が戻ってから **SendMessage で同じ担当に「止まったところから続けて」と送る**
  （新しい担当を作らない。途中の結果は担当の出力ファイルに残っている）
- 新しいセッションが途中から引き継ぐときは、作業用フォルダの `out/`・`review/`・`visual/` を見て、どの段まで終わったかを決める
  （`out/<組>.json` があって `review/R<組>.json` が無い → 反証から、など）
- 作業用フォルダはコンテナと一緒に消える。**消える前に、終わった段のコミットを push しておく**（文章・候補・写真は別々の
  コミットでよい）

## 12. 決まりの一覧（破ったことがあるもの）

- Wikimedia（Wikipedia・Wikidata・Commons）は **2秒に1回・1本だけ**。台本の取得を並べて流さない。取得中に curl で叩かない
- 429・5xx は `retry-after` に従う。Commons の検索は HTTP 200 で `cirrussearch-too-busy-error` を返すので待って取り直す
- 画像は **curl** で取る（Python の urllib は1枚 約20秒）。3,000 バイト以下は取れていない扱い
- 背景のコマンドは `timeout` を長く（最大 2 時間）
- 記事の本文を切らない。Wikidata の座標を鵜呑みにしない（記事の座標と突き合わせる）
- 文: 記事に無い事実・数・指定・位置関係・見た目を書かない／混み具合の言い方を出さない／交通・料金・時刻・所要時間を書かない
  （公開期間・開門の時刻は記事どおりなら可）／画面の文に「記事では」「撮りどき」「撮影地」「この場所」「ガイド」「捨てる」を出さない
- **期限のある事実は書かない**（2026-12-01 owner「11/29 まで、こういう具体的すぎるのは今後もメンテナンス必要になるのでだめ」）。
  その年の催し・ライトアップ・特別拝観の期間、その年の運行や営業の期間、「〇年〇月まで休館」のような閉鎖の終わる日、「〇年から料金」の予告、
  期間限定の展示は、注記を付けても書かない。閉鎖が続くなら終わる日を書かずに今の状態だけ。過去の出来事は歴史として書いてよい。
  観光スポットの「行く前に知りたい事実」（`content/spot-visit-facts.json`）も同じで、年や年月日の書かれた文と期限の欄（`validUntil` など）は
  `lib/data/__tests__/spotVisitFacts.test.ts` が落とす
- **見ていない写真は出さない**
- `aiCheck.delegatedBy` は委任した owner の名前（AI の名前は書けない）。`verifiedBy` は人の確認だけの印で、機械で書かない
- `npm run verify` を2本同時に流さない。別のブランチへ入れる前に緑
- 本番に出す順番は「本番に出す」の印の札で。ほかのセッションの反映と重ねない
- 費用・データベース・GSI が増えるものは owner の承認（この手順には無い）

---

## 13. 濃くする束（公開済みの行の説明を、複数の出典から独自の文章に書き直す・2026-11-15）

owner「SEO 対策ガチガチで・中身も濃くするならそれも」（rymaruta/journey.photo-ios#410）。薄い説明が多いと、検索エンジンに
「似たページの量産」と見られる。増やす束（1〜12 章）と**交互に**回す（Wikimedia・公式サイトへの取得を同時に流さない）。
**既存の行の説明を書き換える**ので、増やす束より厳しく確かめる。

```bash
export SPOT_BATCH_DIR=/home/user/spot-batch/e<番号>        # 濃くする束ごとのフォルダ（e1・e2…）
cd <photo-gallery>   # origin/develop から枝を切る（例 claude/spots-enrich2）
python3 scripts/spot-batch/e01_select.py --n 40 --per-pref 3 --max-len 200   # 説明の短い順・県ごとに --per-pref 件まで。--prefs 宮崎県,山形県 で県を指定
timeout 7000 python3 scripts/spot-batch/e02_fetch.py > fetch.log 2>&1        # 背景で流す（Wikipedia 全文＋公式サイトの頁・40件で約25分）
python3 scripts/spot-batch/e02b_prep.py --groups 4                          # 材料が足りる行を組に分ける（薄い行は thin.json に理由）
```
1. **書く担当（組ごとに1人・`prompts/ENRICH_WRITER.md`）**: 出力は `out/<組>.json`（`description`・`highlights`・`claims`＋根拠の引用）。
   書いたら `e03_check.py out/<組>.json` を問題0にする（引用が材料に在る・数字は公式サイトか2出典・材料と連続21字が同じでない・禁止語・英字・注記）
2. **確かめ役（組ごとに別の1人・`prompts/ENRICH_REVIEWER.md`）** → `review/R<組>.json` → 親が決めて書いた担当に戻す（直し）
3. **二度目の確かめ役（1人）**: 直した文に新しい誤りが入っていないか（増やす束の雛形4と同じ）
4. 反映: `python3 scripts/spot-batch/e04_apply.py out/A.json out/B.json …`（対象の行のテキストだけを差し替える・`state/enriched.json` に控え）
   → `npx tsx scripts/gen-light-ledger.ts`（description を使う欄があれば）→ `npx vitest run lib/data/__tests__ app/__tests__/spotBody.test.ts` → verify → develop → 本番
   - 本番（main）の台帳は develop と違う（main にだけある行がある）。`e04_apply.py --ledger content/spots.json` を **main から切った枝で、同じ out を使って流す**（行ごとのテキスト差し替えなので、どちらの台帳にも同じ結果になる）
5. 公式サイトのある行から始めた（760 行）。**公式サイトの無い行は次の段階**: 自治体・観光協会・文化庁の国指定文化財等データベースなどの頁を探して材料に足す
- **守ること**: 事実は材料にあることだけ。写さない（連続21字）。数・年・称号は、**新しく足すなら**公式サイトの頁か2出典（**今の説明にすでにあり、Wikipedia の本文に在るものは残す**——公開して照合済みで、検索で効く具体的な語を減らさない。パイロットで、厳しくしすぎて「33万株の芝桜」「重要文化財」が消え、元より悪くなる行が出た・2026-11-15）。書いたあとに元の説明と見比べて、減った事実を戻す。アクセス・料金・営業時間は書かない（別の欄）。
  取れなかった頁・robots.txt が禁じる頁は取らない。材料が薄い行は水増しせず見送る

---

## 14. 文化庁データベースから増やす束（Wikipedia の候補が尽きた県・2026-11-16）

owner「自治体・観光協会・文化庁の文化財データベース 足して」（rymaruta/journey.photo-ios#410）。熊本・山形・宮崎・島根は Wikipedia の候補が尽きていた。
文化庁「国指定文化財等データベース」（kunishitei.bunka.go.jp）は座標が正確（8桁）で、登録情報（種別・所在地・指定年月日・指定基準・解説）が公式の出典になる。

```bash
cd scripts/spot-batch
python3 k02_collect.py 熊本県,山形県,…   # 史跡名勝天然記念物(401)・重要文化財建造物(102)・伝統的建造物群(103)・登録記念物(411)・文化的景観(412)。作業用フォルダ（cwd）に kall.json
# 台帳と座標500m・名前で突き合わせた候補を kcand.json にし、k03_detail.py で詳細頁（解説）を kdetail.json に取る（2.5秒に1件・resumable）
```
- 検索は POST `/bsys/searchlist`（`_csrfToken` は `categorylist?register_id=N` から・Cookie 必須・`pageSize=100`）。`seat_pref` は県名、`kind_page_check` は種別名
- **材料づくり**: `articles.json` に `KN<種別>-<番号>` を鍵に、`extract`（名称・よみ・種別・所在地・指定年月日・指定基準・解説）・`source`（詳細頁の URL）・`cand.lat/lng`（文化庁の座標）を作る。
  judge の数の照合のため、**日付は「1951年（昭和26年）6月9日」**（年の直後に数字が続く書式は照合が落ちる）、**漢数字は算用数字に直し**（「二．七五メートル」→「2.75メートル」）、全角は半角に（NFKC）
- 文化庁の所在地は**旧市町村名**のことがある。現在の市町村名で書くときは、extract に「現在の所在地（運営の補足・市町村合併後の名）: …」を足して根拠にする（確かな合併の事実だけ）
- 書く担当は `prompts/WRITER_KN.md`、確かめ役は `prompts/REVIEWER_KN.md`。材料が名称・所在地だけの行（重要文化財の建造物に多い）は、水増しせず見送る
- `s11_build.py` は `KN…` の行の出典を文化庁の頁にする。座標が別の行と同値（代表点）・所在地から数km離れる行は、座標を直せないので外す
- 指定当時の解説（昭和初期の文）を今の様子のように書かない（「指定当時の解説では」と時点を明示）
- 第14章の1束目（2026-11-16）: 候補 323 → 書いた 198 → 反証・修正・二度目の確かめを経て 192 行。写真は後の束で（Commons の工程）

---

## 15. 海外の束（国ごとに候補を取る・2026-11-29）

owner「海外も大量に増やす」。台帳に海外が約 2,100 件ある（古い取り込み `scripts/import_world_spots.py` 系）ところへ、国内と同じ質の決まり
（記事に無い事実は書かない・確かめ役が反証する・AI 照合 `aiCheck`・料金や開館時間やアクセスは書かない）で足す。
**国内の台本（`s01〜s21`・`judge.mjs`・`prompts/WRITER.md`）は1文字も変えていない。** 海外は `o*` の台本・`judge_w.mjs`・`prompts/*_W.md` が受け持つ。
段の流れ・担当の使い方・コミット・本番までは 0〜12 章と同じ。以下は海外で変わる所。

### 15.1 流れとコマンド

```bash
export SPOT_BATCH_DIR=/home/user/spot-batch/w1        # 海外の束ごとに新しいフォルダ（中身は git に入れない）
cd <photo-gallery>   # git fetch origin develop main の後
python3 scripts/spot-batch/o01_init.py                                       # 台帳の索引・国ごとの既存・指示書（prompts/*_W.md）
timeout 7000 python3 scripts/spot-batch/o02_cands.py --tier 1 > cands.log 2>&1   # 背景で。国ごとに Wikidata（2秒に1回・1本だけ）。--countries フランス,台湾 で名指し
python3 scripts/spot-batch/o03_filter.py [--stats]                           # 種類・重なりで絞る → cands_f.json・filter_stats.json
python3 scripts/spot-batch/o04_assign.py --groups 6 --per-country 11 --caps アメリカ=14,フランス=14   # assign_<A〜F>.json（鍵は国名）
timeout 7000 python3 scripts/spot-batch/o05_fetch_articles.py > fetch.log 2>&1   # 記事はダンプから（約0.3〜2.7秒/件）
python3 scripts/spot-batch/s06_snap.py A     # articles_<組>.json の切り出し（s06 は国内のものがそのまま使える）
python3 scripts/spot-batch/s07_coordcheck.py # 記事の座標（API・50題ずつ）。o05 が終わってから
```
書く → 照合（`SPOT_BATCH_DIR=… node scripts/spot-batch/judge_w.mjs out/A.json …`）→ 反証 → 直す → 二度目、は 4 章と同じ。雛形は `prompts/agents_W.md`
（国内の雛形 `agents.md` の読み替えが書いてある）。確かめたあとの後段:
```bash
python3 scripts/spot-batch/s10a_sitecheck.py out/*.json       # 公式サイト（国内のものがそのまま使える。外国語の頁は題を目で見る）
python3 scripts/spot-batch/o10b_coordcmp.py out/*.json        # 座標（s10b の海外版。面で広がる分類に海外のものを足しただけ）
python3 scripts/spot-batch/o11_build.py out/*.json            # 台帳へ（s11 の海外版）
npx vitest run lib/data/__tests__ lib/utils/__tests__/spotAutoLink.test.ts
python3 scripts/spot-batch/o20_record_seen.py --batch 海外第1束   # state/world-seen-qids.json・world-skipped.json・world-held.json
```
写真・作例（s12〜s17）・検査・本番（9〜10 章）は国内と同じ。s12〜s17 は国内の行を前提にしている所があるので、海外の行で流すときは先に読んで確かめる（この章を書いた時点では流していない）。

### 15.2 国内と変える所（コードの差）

| 段 | 国内 | 海外 |
|---|---|---|
| 候補 | `s02`: 県ごとに `wdt:P131+ wd:<県>` | `o02`: 国ごとに `wdt:P17 wd:<国>`。**国全体が 60 秒で切られる国（フランス・アメリカなど）は 1 段目の区分（州・県・省）ごとに `wdt:P131+`**。切られたら自動で区分けに切り替え、区分けの 1 つが切られたら sitelinks の下限を倍にして取り直す（最大 3 回）。種類・公式サイト・英語名・廃止（P576）・国（P17）は、基本の問い合わせのあとに 200 件ずつ別に聞く |
| 対象国 | `state/prefectures.json` | `state/world-countries.json`（62 か国・優先度 1/2・地域・記事の中の国の呼び名）。台帳のテストの `KNOWN_COUNTRIES` に無い国は止まる |
| 絞り | `s03`: 許す種類・除外の種類（部分一致） | `o03`: 行政区画・駅・空港・大学・言語・海・国などを**完全一致**で落とす（「市」が「市場」を落とさない）。国立公園・世界遺産は書く。重なりは QID・名前・別名・英語名・出典の Wikipedia の題・座標 500m |
| 組 | 県を件数が偏らないよう配る | 国を**地域の順に続けて**切る（同じ組の担当が同じ地域の国を続けて書くので、国名・地名の表記がそろう）。組は 6 つまで。`--per-country`・`--caps` |
| 記事 | `s05` | `o05`（`pref` に国名を入れる＝`s06`・`s07` がそのまま使える）。`cand.labelEn`（Wikidata の英語名）を書く担当が `nameEn` に使う |
| 照合 | `judge.mjs`: 県が候補と同じ・記事に県名・記事に市町村 | `judge_w.mjs`: 国が候補と同じ・台帳のテストの `KNOWN_COUNTRIES` にある・`prefecture`（州・県）が空でない・記事に国の呼び名（表の `aliases`）か州・県の名・記事に都市名 |
| 時刻帯 | 不要（日本） | 国の時刻帯の表（`lib/utils/sunTimes.ts` の `COUNTRY_TIME_ZONES`）に無い国（アメリカ・カナダ・メキシコ・ブラジル・オーストラリア・ニュージーランド・インドネシア・チリなど）は行に `timeZone`（IANA 名）が要る。`judge_w` が IANA 名として読めるか・経度との食い違い（3.6 時間超）を見る |
| 追加の語の見張り | — | 金額（ドル・ユーロ・ウォン・円など）・政情や治安や渡航の語（治安・渡航・外務省・テロ・紛争など）は、記事に無ければ問題にする。世界遺産・国立公園・国定記念物などの語は記事に無ければ問題 |
| 台帳へ | `s11` | `o11`（`region` は `{country, prefecture, city?}`・`address` は書いた文・`timeZone`）。`git checkout` ではなく `git show origin/develop:content/spots.json` を書き出す＝作業ツリーの索引に触れない |
| 控え | `state/seen-qids.json` 等 | `state/world-seen-qids.json`・`world-skipped.json`・`world-held.json`（国内の控えと混ぜない） |

### 15.3 国ごとの注意（書く担当・確かめ役に必ず伝える）

- **国名・州や県**: 国は assign の鍵のとおり。`prefecture` は同じ国の既存の書き方にそろえる（`ledger_regions.json`）。実績: アメリカ「カリフォルニア州」・イギリス「イングランド」・
  中国「北京市」「四川省」・台湾「新北市」・韓国「慶尚北道」・イタリア「ローマ県」（空の行が 15 件ある）・フランス（空が 19 件・「イル・ド・フランス」「〜県」が混ざる）。
  国の書き方が割れている国（イタリア・フランス・イギリス）は、新しい行は記事にある県・州の名前を書く
- **台湾・香港・マカオ**: 国の欄にそのまま書く（台帳の既存の行と同じ）。政治的な言い方は記事の範囲にとどめ、評価しない
- **漢字の国**: 日本語版の記事の表記どおり。簡体字・繁体字を本文に混ぜない。「綠島」のように題が現地の字体のときは題のまま `name` に書く
- **カタカナ**: 記事の題の表記。同じ行の中で揺らさない。本文に英字を入れない（単位・略称・ユネスコ）
- **南半球**は季節が逆（オーストラリア・ニュージーランド・ブラジル南部・アルゼンチン・チリ・南アフリカ・ペルー南部）。月は記事にあるときだけ
- **紛争・領有争い**（太平島・南シナ海の島々・カシミール・ゴラン高原・クリミアなど）・軍事施設・国境地帯は見送る。記事の最近の紛争・地震・火災・テロ・閉鎖を必ず読む
- **宗教施設**は信仰を評価しない。参拝・服装・撮影の決まりは記事にあるときだけ。礼拝中の撮影を勧めない
- **高山**（8000 メートル級など）・登山が前提の山は、国内の「山小屋・縦走が前提」と同じ扱いで見送る（エベレスト・ローツェなど。w1 の中国の候補に混ざっていた）
- **島**は面積200平方キロまで。超える島の全体は「広すぎる」で見送る（第13束: ジェルバ島・ノシ・ベ・サント・マリー島など）。**国立公園と湖**は、1つの行き先として成り立てば書く。
  座標は展望地・入口・最寄りの岸など、行ける点になっているかを見る（湖の真ん中や道の無い所なら `coordsDoubt` か見送り）
- **車で行ける高い所**は標高4,500メートルまで。それより上（チャカルタヤ・ウトゥルンク）は高山病の危険が大きいので見送る
- **地雷・不発弾**の語が記事にある所、内戦の続く国（第13束のときのミャンマー）の新しい行は見送る。見直すのは、外務省の危険情報が下がったとき
- **無料の置き場の URL**（pages.dev・github.io・ブログなど）は、公式サイトの欄に入れない
- **人が暮らす村・囲村・団地・私有の島**は、開いた出典か写真の掲示で、見学や客を受け入れていると分かる物だけ書く。断っている、断っているかもしれないのに確かめられない物は見送る
  （第13束: 上水郷は写真に住民以外の立ち入り厳禁の掲示、吉慶囲・コンレイの石棺・ナギギア島・カープ島は確かめられず、写真の段で外した。**書く前に見る**）。
  団地や村の頁に、住民の迷惑になる撮影場所（屋上の駐車場など）へ誘う文を書かない
- **モスク**の分類は「寺院」（台帳の既存の行と同じ）
- **危ない撮り方を書かない**: 流れに任せて撮る・崖の縁に寄る・立ち入れない所に入る、など。海・川・崖・氷の上の行は全部読み直す
- **説明の厚さ**: 160〜220字を目安に、記事の固有の事実で書く。110字に届かない記事は「記事が薄い」で見送る。第13束では、間違いを避けて削るうちに中央値が 115字まで痩せ、
  全部書き直した（公開中の海外の中央値は 181字）。**直しのたびに、説明の長さの中央値と下位1割を出す**
- **型の文を使い回さない**（季節・時間帯・こつ）。季節・時間帯の「2つ以上」は海外の束では外した（第13束の確かめ役が、型の文の崩れを105行中57行で見つけた）
- 時期で変わる情報（閉鎖・工事・予約など）には「※最新の情報は公式サイトでご確認ください。」か「…現地の観光案内でご確認ください。」を付ける
- 期限のある事実（その年の催しの期間、閉鎖の終わる日、来年からの料金など）は、注記を付けても書かない（12. の決まり・2026-12-01 owner）

- **新しい国を足すとき直す表**（第13束で23か国を足したときの一覧。どれもテストが見張る）: `state/world-countries.json`・`spotsLedger.test.ts` の `KNOWN_COUNTRIES`・
  `lib/data/spotFeedShards.ts` の `COUNTRY_SHARD_KEYS`・`lib/data/homeSpotEntry.ts` の `CONTINENTS`・`lib/utils/placeName.ts` の `COUNTRIES` と地域名の2つの表・
  `lib/utils/sunTimes.ts` の `COUNTRY_TIME_ZONES`（時刻帯が1つの国）。国名に「・」が入るなら `app/__tests__/wordingRules.test.tsx` の `FOREIGN_NAMES` にも。そのあと `gen-badge-ledger.ts`・`gen-light-ledger.ts`・`gen-camper-spots.ts` を流して写しを作り直す。
  iOS は `WorldRegions.swift`（地域の分け）と `SunTimes.swift`（時刻帯）を、別の PR で足す

### 15.4 Wikidata の実測（2026-11-29・次に同じ手間をかけないために）

- 国全体（`wdt:P17`）の問い合わせは、台湾 4.5 秒・中国（n≥8）数秒・韓国 数秒だが、**フランス・アメリカは 60 秒で切られる**（切られると結果が途中で切れた JSON が返る。`worldlib.sparql_once` が `WdTimeout` にする）
- 区分けごと（`wdt:P131+ wd:<区分>`）に、**`wdt:P17` の指定と `FILTER NOT EXISTS { wdt:P576 }` を入れると重い**: 江蘇省 n≥15 で 5.6 秒 → 外すと 1.5 秒。廃止と国は詳細の段（`VALUES` で 200 件ずつ・約 0.6〜3 秒）で手元で落とす
- 香港・マカオを除く `FILTER NOT EXISTS { wdt:P131+ wd:Q8646 }` も重く、中国全体が 504 になった → 座標の箱で手元で落とす（`excludeBoxes`）
- 月・火星の座標（`<http://www.wikidata.org/entity/Q405> Point(…)`）が混ざる → 地球でない座標は落とす
- 区分けの一覧（`P31/P279* Q10864048`）は国によって雑（台湾に「ハルビン市」・フランスに旧地域圏・海外領）。重複は Q番号で除く
- **種類の絞り（`o03`）は有名な所も落とす**（2026-12-23・第14束）: 許す種類の語に無い「ワット」（タイの寺院）・「夜市」・「ホテル」・「観覧車」などで、
  ワット・アルン、西門紅楼、ラッフルズ・ホテルなどがずっと候補に出ていなかった。`cands_raw.json` のうち `o03` が落とした物を、題と種類で一度目で見てから組に分ける
- 選び残した候補は `state/world-next-cands.json`（国ごと・記事の長さつき）。次の束はここから始める
- **前の束の PR がまだ入っていないうちに次の束を積むとき**は、o01・s13・s16 と突き合わせに `SPOT_BASE_REF=<前の束の枝>` を渡す
  （渡さないと、前の束の行と写真が「新しい物」と扱われるか、消える）
- **日本語版の記事の誤りは、英語版の同じ記事と並べると見つかる**（2026-12-23・第15束。造り替え・閉館・名の由来など約20か所）。
  英語版からだけ取った事実は `extraSources` に題と URL を書く。judge_w は、その語を「ほかの出典で確かめた」一覧に出すので目で見る
- 1国の `P17` の結果は、種類が「言語」「地域」「海」「国」「行政区画」「駅」「大学」などで 8〜9 割を占める。**絞りの前段が要る**（`o03`）

## 16. 行く前に知りたい事実を足す束（公式サイトを読む・2026-12-23）

`content/spot-visit-facts.json`（アクセス、駐車場、時間、料金、撮影の決まり、見頃）を足す手順。
決まりは `CLAUDE.md`「撮影スポットの台帳」の 2026-11-11 の例外と 2026-12-01 の「期限のある事実は書かない」。
道具は `scripts/spot-visit-facts/`、担当への指示書は `scripts/spot-visit-facts/prompts/`。

作業場所はリポジトリの外に作り、`VISIT_FACTS_WORK=<作業場所>` で渡す（頁の控えをリポジトリに入れない）。
取り込みのときは `VISIT_FACTS_DELEGATED_BY=<委任した人の名前>` も渡す。道具はリポジトリの根で流す。

| 順 | すること | 道具 |
|---|---|---|
| 1 | 候補を選び、公式サイトのトップと、アクセス・料金・時間・駐車・撮影の頁を集める | `crawl.mjs` |
| 2 | 束（7 か所ずつ）に分け、書き手が頁の本文からの写し（quote）つきで書く | `prompts/writer.md`・`fetch.mjs`・`check_out.mjs` |
| 3 | **別の担当**が出典の頁を開き直し、1 行ずつ「通す／落とす」を付ける（直さない） | `prompts/reviewer.md`・`recheck.mjs` |
| 4 | 通った行だけを取り込む。既にある行が変わったら止まる | `merge.mjs`（`--dry` で数だけ） |
| 5 | `spotVisitFacts.test.ts` の件数を直し、`npm run verify` | |

決まり（道具が守らせるもの）:

- **1 つのサイトに 2 秒に 1 回まで。** ホストごとの鍵で、担当を並べても同じサイトには重ならない
- **robots.txt が禁じる頁は取らない。** robots.txt が 5xx のサイトは取らない（見送る）。403・404 も見送り、別の経路で取らない
- User-Agent は一般的なブラウザの名前。Wikimedia のホストと https でない頁は断る
- 文の数字は quote に在ること、quote は頁の本文に在ること（`check_out.mjs`）。確かめ役の側でも開き直した本文で同じ検査を掛ける
- 出典の題と読んだ日は、**開き直したとき**のものを書く。`<title>` の無い頁は「頁の見出し（h1）｜場所の名前」を題にする（2026-12-23 は平安神宮だけ）
- 時間・料金は、同じ欄の行が 1 つでも落ちたら欄ごと載せない（半端な料金表を出さない）
- 確かめ役が通しても、改定や休館の予告が同じ頁にある時間・料金は、取りまとめ役が外す（`merge.mjs` の `FORCE`。**束ごとに書き直す**）

4 回目（2026-12-23）の実測: 候補 232（国内・公式サイトあり・事実なし・最初に公開した名前の知られた所・代表写真あり）→
トップが開けた 196 → 書けた 176 か所 927 行（書き手の見送り 20）→ 確かめを通って載せた **171 か所 858 行**
（落とした行 69: 確かめ役 56・取りまとめ役 10・欄ごと 3。全部の行が落ちた所 5）。
開けなかった 36 か所の内訳は robots.txt が 503（24）、403（5）、404（3）、名前解決の失敗（2）、https でない（1）、202（1）。
頁集め 885 頁に 約 1 時間、書き手と確かめ役は 28 束ずつ。

---

## 17. 知られ具合（`fame`）を作り直す（束を足したあと・2026-12-23）

`content/spot-fame.json`（spotId → 1〜9）は、アプリの「AI に聞く」の並びに使う。サイトの画面には出ない。**足し忘れても壊れない**（新しい行の印が無いだけ）。

1. 新しい行の Wikidata の番号ごとに Wikipedia の言語版の数を数え、`{ spotId: { "qid": "Q…", "wikipedias": 数 } }` の JSON にする
   （query.wikidata.org なら 200 件ずつまとめて数えられる。取得は 2 秒に 1 回・1 本だけ。12 章）
2. `node scripts/spot-fame.mjs --add <その JSON> --top 50`（数を `state/spot-wikipedias.json` に足して作り直す。ネットには出ない）
3. 数の大きい新しい行を目で見て、番号の相手が違う行（現象・市町村・施設の全体・同じ名前の合戦など）を `state/spot-fame-notes.json` に
   理由つきで足す。**逆に、有名なのに数が小さい行**（城の行の番号が公園や山の項目、など）と、台本が「うち海外」に名前を出す**数の無い行**も見て、
   正しい数か `kind: fixed` の段を足す。もう一度流す。`npx vitest run lib/data/__tests__/spotFame.test.ts`

2 は `content/spot-towns.json`（自治体そのものの行の一覧）も書く。写真の自動の結び（`lib/utils/spotAutoLink.ts` の決まり 4b）が、
町と名所の両方に当たる写真を名所に結ぶのに使う。**新しい町の行が一覧に入らないと、その町の名所の写真が結ばれなくなる**ので、
町なのに入っていない行は `kind: town` を足す（`spotAutoLink.test.ts` が、外れる名所の名前を出す）。

台帳から行を外したとき（非公開に戻したときも）は、2 を引数なしで流し直す（外れた行の印が残ると試験が落ちる）。
段の決め方（自治体・島・地名を抑える、国ごとにそろえる）は `scripts/spot-fame.mjs` の先頭に書いてある。
