# Web の地図を Apple の地図にする手順（owner がすること）

札: rymaruta/journey.photo-ios#798

Web の地図（/map と、行きたい場所の地図）は、鍵を入れると Apple の地図（MapKit JS）で出ます。
鍵が入るまでは、今の予備の地図（MapLibre と OpenFreeMap）で出ます。鍵を入れる前に Web を出しても困りません。

**鍵（.p8 の中身）は、会話やチャット、Issue、メールに貼らないでください。** 入れる所は GitHub の Secrets だけです。

## 1. Maps ID を作る

1. https://developer.apple.com/account を開き、Apple Developer のアカウントでサインインします。
2. 「Certificates, Identifiers & Profiles」の「Identifiers」を開きます。
3. 一覧の上の「＋」を押します。
4. 「Maps IDs」を選んで「Continue」を押します。
5. 「Description」に `journey.photo web map` のような分かる名前を書きます。
6. 「Identifier」に `maps.com.journeyphoto.web` と書いて「Continue」を押します（最初は `maps.` で始めます）。
7. 内容を確かめて「Register」を押します。

## 2. MapKit JS の鍵を作り、.p8 を落とす

1. 同じ画面の「Keys」を開き、一覧の上の「＋」を押します。
2. 「Key Name」に `journey.photo MapKit JS` のような名前を書きます。
3. 「MapKit JS」にチェックを入れます（1 で Maps ID を作るまでは押せません）。
4. 右の「Configure」を押し、1 で作った Maps ID を選んで「Save」を押します。
5. 「Continue」→「Register」を押します。
6. 「Download」を押して `.p8` のファイルを落とします。**落とせるのは1回だけ**なので、なくさない所に置きます。

## 3. 鍵の ID を控える

鍵の画面に出る「Key ID」（英大文字と数字の10文字。例: `ABC123DEFG`）を控えます。
これは秘密ではありませんが、Secrets に入れておきます（次の手順）。

チームの ID（Team ID）は、今のプッシュ通知の鍵と同じチーム（`5428GX5UM8`）なので、入れなくて大丈夫です。
Maps ID も Secrets には入れません（鍵を作るときに Apple の側で鍵と結ばれます）。

## 4. GitHub の Secrets に入れる

1. GitHub で `rymaruta/journey.photo-web` を開きます。
2. 「Settings」→「Secrets and variables」→「Actions」を開きます。
3. 「New repository secret」を押して、次の2つを作ります。

| 名前 | 入れるもの |
|---|---|
| `MAPKIT_PRIVATE_KEY` | 2 で落とした `.p8` のファイルの中身を全部（`-----BEGIN PRIVATE KEY-----` から `-----END PRIVATE KEY-----` まで） |
| `MAPKIT_KEY_ID` | 3 で控えた Key ID（10文字） |

## 5. Maintenance の `mapkit-key` を流す

1. GitHub の「Actions」→「Maintenance」を開き、「Run workflow」を押します。
2. まず staging で試します。「task」で `mapkit-key-staging` を選び、「apply」は **チェックしないまま** 流します（下見）。
   ログに「写す鍵: … EC prime256v1 …」と「する事: 新しく作る」が出れば、鍵の形は合っています。
3. 同じものを「apply」に **チェックを入れて** もう一度流します。「置きました」と出れば終わりです。
4. 本番も同じ順で、`mapkit-key` を下見 → apply で流します。

置いてから1分ほどで、Web の地図が Apple の地図に替わります（頁を開き直したとき）。
地図の右下に Apple のロゴと「法律に基づく情報」が出ていれば、Apple の地図です。

## 6. 使った量を見る

1. https://developer.apple.com/account を開きます。
2. 「Services」の「Maps」の「Configure」を押すと、使った量の画面（MapKit JS Dashboard）が開きます。
3. 「Map Views」（地図の表示）と「Service Calls」（呼び出し）の日ごとの数が見られます。

無料の範囲は、1日に地図の表示 250,000 回と、呼び出し 25,000 回までです。

- こちらでは、1日（日本時間）に出すトークンを **10,000 回まで**（無料の 4%）にしています。届いた日は、その日の残りを予備の地図で出します。
  費用を小さく保つためです（2026-12-02 owner「上限今は1万とかでいいかも」）。上げるかどうかは owner が決めます。
- 数えるのは日本時間の1日です。Apple の1日の区切りがこれとずれると、Apple から見た1日に、こちらの2日分（最大 20,000 回）が入ることがあります。それでも無料の範囲の 8% で、越えません。
  設定の数を間違えて大きくしても、コードが 125,000（無料の範囲の半分）で止めるので、2日分が重なっても無料の範囲に収まります。
- 上限に届いたブラウザは、その日（日本時間）のうちはトークンを取りに来ず、すぐ予備の地図で出します。サーバーも、届いたあとはその日のうちは数を読み書きしません。
- Web は検索や住所を引く機能を読み込まないので、「Service Calls」は 0 回のはずです。0 でなければ札で知らせてください。
- こちらで数えた数は、サーバーの表に1日1行（`mapkit#<日付>`）で残り、3日で消えます。

### 上限いっぱいまで使われたときの費用（見積もり）

Apple の地図そのものは、無料の範囲の中なので 0 円です。費用はこちらの AWS の分だけです。
1日 10,000 回を 30 日、月に 300,000 回使われたときの見積もりです（東京の料金で多めに見たもの。請求で確かめてはいません）。

| もの | 月の量 | 費用 |
|---|---|---|
| 数える書き込み（DynamoDB） | 300,000 回 | 約 $0.43 |
| 口の呼び出し（API Gateway） | 300,000 回 | 約 $0.39 |
| 関数（Lambda・256MB・約 0.1 秒） | 300,000 回 | 約 $0.19 |
| 鍵の読み出し（SSM の標準） | 5 分に 1 回まで | 0 円 |
| 合計 | | **約 $1（150 円ほど）** |

上限に届いたあとも、地図を開くたびに口は呼ばれます（予備の地図の印を返すだけで、書き込みはしません）。
その分は口と関数だけで、1万回ごとに約 $0.02 です。

上限の数を変えたいときは、`api-user/serverless.mapkit.yml` の `mapkitDailyTokenCap` を変えます（125,000 より上にはなりません）。

## 戻すとき

- 🔴 **SSM の鍵を入れ替えるか消すと、前に送った「旅の一冊」のリンクが全部開けなくなります**（リンクの印をこの鍵から作っているため）。送り直せば開けます。
- Secrets を消しても、地図は替わりません（SSM に置いた鍵が残るため）。
- Apple の地図を止めたいときは、Apple Developer の「Keys」でその鍵を「Revoke」します。止めた直後から予備の地図で出ます。
