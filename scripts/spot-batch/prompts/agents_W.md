# 担当（Agent）への指示文の雛形（海外の束）

`{{DIR}}`（作業用フォルダ）・`{{PG}}`（photo-gallery の作業ツリー）は o01 が書き換えた版が `{{DIR}}/prompts/agents_W.md` にある。
国内の雛形（`scripts/spot-batch/prompts/agents.md` の 1〜4）の読み替え:
- 書く担当の指示: 「新しい国内スポット」→「新しい海外スポット」・`prompts/WRITER.md` → `prompts/WRITER_W.md`（WRITER.md も全部読む）・
  組の鍵は県ではなく**国**（`assign_<組>.json`）・`ledger_nearby/<国>.json`・judge は `judge_w.mjs`
- 確かめ役: `prompts/REVIEWER.md` → `prompts/REVIEWER_W.md`（REVIEWER.md も全部読む）
- 二度目の確かめ役: 雛形4に、海外の追加（金額・治安・渡航の語、宗教施設の評価、南半球の季節、カタカナ表記の揺れ、timeZone）を足す
- 親が決めること（国内に足す）: `region_ok.json`（記事に国名・州の名が無いが国は確かと確かめた行）・`city_ok.json`（記事に都市の名が無いが所在が確かな行）・
  `subject_ok.json`・見送りに移す行（紛争・領有・立入制限・今は見られない）
