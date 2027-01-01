# Journey Photo API — 接続方法とコード

> 公開リポジトリのため、実際のバケット名・各種 ID・URL は書いていません。
> `<環境>` は `prod` か `staging`、`<…-id>` などの山括弧は置き換え記号です。
> 実際の値の取り出し方は [`CLAUDE.md`](../CLAUDE.md) の「環境ごとの値の取り出し方」。

**別のプロジェクトからこの API を叩くための資料。** 実装（`api/` `api-user/`
`lib/utils/api.ts` `lib/auth/cognito.ts`）と `serverless.yml` から起こしてある。
**数字も口の一覧も、書く前に実際のファイルを数えた**——推測で書いた行は無い。

最終更新: 2026-09-24

---

## 1. API は2つある

| | 用途 | 本番の URL |
|---|---|---|
| **ユーザーAPI**（`api-user/`） | 利用者が使う口すべて（投稿・いいね・コメント・フォロー・ストーリー…）。**73口** | `https://<user-api-id>.execute-api.ap-northeast-1.amazonaws.com` |
| **管理API**（`api/`） | 公開の写真一覧と、管理者だけの編集・削除。**7口** | `https://<admin-api-id>.execute-api.ap-northeast-1.amazonaws.com` |

- どちらも **API Gateway HTTP API + Lambda**（`nodejs26.x` / `ap-northeast-1`）
- **CloudFront は経由しない。** 画面は execute-api を直接叩く
  （`scripts/fix-cdn-error-pages.js` が「CloudFront の `/api/*` を通る通信は無い」と明記）。
  つまり応答の `s-maxage` は**共有キャッシュに読まれていない**——効くのは
  ブラウザ個別のキャッシュだけ
- **CORS は `cors: true`**（全オリジン許可）。ブラウザから直接呼べる

⚠️ **同じパスが両方にある。** `GET /photos/{id}` は管理API（公開・1枚取得）、
`PUT /photos/{id}` はユーザーAPI（本人の編集）。**base URL を取り違えると
404 になり、その失敗は握り潰されて画面が空になる**（`lib/utils/api.ts` の
`userPublicFetch` のコメントがこの事故を記録している）。

### ステージング

| | URL |
|---|---|
| ユーザーAPI | `https://<staging-user-api-id>.execute-api.ap-northeast-1.amazonaws.com` |
| 管理API | `https://<staging-admin-api-id>.execute-api.ap-northeast-1.amazonaws.com` |

**staging には写真もユーザーも入っていない**（空から始めた）。試すには新規登録が要る。

---

## 2. 接続に要る値

`.env` に置く名前は、このリポジトリの画面が読んでいるものと同じにしてある
（`process.env.NEXT_PUBLIC_*` を grep して一覧化）。

```bash
# どこを叩くか
NEXT_PUBLIC_API_BASE_URL=https://<admin-api-id>.execute-api.ap-northeast-1.amazonaws.com
NEXT_PUBLIC_USER_API_BASE_URL=https://<user-api-id>.execute-api.ap-northeast-1.amazonaws.com

# 認証（Cognito）— この2つは公開してよい値（SPA 用の識別子）
NEXT_PUBLIC_COGNITO_USER_POOL_ID=ap-northeast-1_<pool-id>
NEXT_PUBLIC_COGNITO_CLIENT_ID=<client-id>
NEXT_PUBLIC_AWS_REGION=ap-northeast-1

# 画像の配信元（保存された URL の組み立てに使う）
NEXT_PUBLIC_CLOUDFRONT_URL=https://<distribution-domain>.cloudfront.net
NEXT_PUBLIC_SITE_URL=https://journey-photo.com
```

⚠️ **Cognito のクライアントにシークレットは無い**（SPA 用なので設定していない）。
だから Pool ID と Client ID は公開してよい。**IAM のアクセスキーは要らない**
——API は Cognito の JWT だけで守っている。

⚠️ **画像の URL は2つのホストに割れている。** 保存されている値は実測で
`journey-photo.com` 19枚 / CloudFront の既定ドメイン 11枚。画面に出すときは
`lib/utils/seo.ts` の `publicImageUrl` でサイトのドメインに揃えている。
**別プロジェクトでも同じ正規化を通すこと**（通さないと接続が1本増える）。

---

## 3. 認証

**Cognito User Pool の JWT（ID トークン）を `Authorization: Bearer <token>` で送る。**
API Gateway の JWT オーソライザが検証する（`api-user/serverless.yml`）:

```yaml
httpApi:
  cors: true
  authorizers:
    cognitoAuthorizer:
      type: jwt
      identitySource: $request.header.Authorization
      issuerUrl: https://cognito-idp.ap-northeast-1.amazonaws.com/${cognitoUserPoolId}
      audience:
        - ${cognitoClientId}
```

- **送るのは ID トークン**（`session.getIdToken().getJwtToken()`）。アクセストークンではない
  ——`audience` がクライアントIDで、その主張を持つのは ID トークンの方
- 期限切れは API Gateway が **401** を返す。画面はそれを
  「セッションの有効期限が切れています。ログインし直してください」に置き換えている
- **投稿できるかは JWT の `cognito:groups` で決まる。** 新規登録時に
  PostConfirmation トリガーが `user` グループへ入れる。グループが無い人は
  ログインはできるが投稿の画面に入れない（`useMemberGate`）

### メールアドレスがログインID

プールは `AliasAttributes: ["email"]`・`AutoVerifiedAttributes: ["email"]`・
`AttributesRequireVerificationBeforeUpdate: ["email"]`（2026-09-16 に本番を実測）。

---

## 4. 最小のクライアント（コピーして使える）

Next.js に依存しない形にしてある。依存は `amazon-cognito-identity-js` だけ。

```bash
npm i amazon-cognito-identity-js
```

```ts
// journey-api.ts
import {
    CognitoUserPool, CognitoUser, AuthenticationDetails,
    type CognitoUserSession,
} from "amazon-cognito-identity-js";

const USER_API = process.env.NEXT_PUBLIC_USER_API_BASE_URL!;   // <user-api-id>...
const ADMIN_API = process.env.NEXT_PUBLIC_API_BASE_URL!;       // <admin-api-id>...

const pool = new CognitoUserPool({
    UserPoolId: process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID!,
    ClientId: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID!,
});

/** ログイン。成功すると SDK が localStorage にトークンを置く */
export function signIn(email: string, password: string): Promise<CognitoUserSession> {
    const user = new CognitoUser({ Username: email, Pool: pool });
    const auth = new AuthenticationDetails({ Username: email, Password: password });
    return new Promise((resolve, reject) => {
        user.authenticateUser(auth, {
            onSuccess: resolve,
            onFailure: reject,
            // 管理者が作ったアカウントの初回ログイン。自前で新しいパスワードを出す
            newPasswordRequired: () => reject(new Error("新しいパスワードの設定が必要です")),
        });
    });
}

/** いまのセッション（期限切れならリフレッシュトークンで自動更新される） */
export function currentSession(): Promise<CognitoUserSession | null> {
    const user = pool.getCurrentUser();
    if (!user) return Promise.resolve(null);   // 端末に何も無い＝未ログイン
    return new Promise((resolve) => {
        user.getSession((err: Error | null, s: CognitoUserSession | null) => {
            resolve(err || !s?.isValid() ? null : s);
        });
    });
}

export async function idToken(): Promise<string | null> {
    return (await currentSession())?.getIdToken().getJwtToken() ?? null;
}

const TIMEOUT_MS = 20_000;

/** 打ち切り付きの fetch。**API Gateway 自身は29秒で切る**ので、その手前で諦める */
async function withTimeout(url: string, init?: RequestInit): Promise<Response> {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(new DOMException("応答がありません（20秒）", "TimeoutError")), TIMEOUT_MS);
    try {
        return await fetch(url, { ...init, signal: ac.signal });
    } finally {
        clearTimeout(t);
    }
}

/** 認証あり（ユーザーAPI） */
export async function userFetch(path: string, init?: RequestInit): Promise<Response> {
    const token = await idToken();
    if (!token) throw new Error("認証が必要です。ログインしてください。");
    return withTimeout(`${USER_API}${path}`, {
        ...init,
        headers: { "Content-Type": "application/json", ...(init?.headers ?? {}), Authorization: `Bearer ${token}` },
    });
}

/** 認証なし（ユーザーAPI の公開6口） */
export const userPublicFetch = (path: string, init?: RequestInit) =>
    withTimeout(`${USER_API}${path}`, init);

/** 認証なし（管理API の公開2口＝写真一覧・写真1枚） */
export const publicFetch = (path: string, init?: RequestInit) =>
    withTimeout(`${ADMIN_API}${path}`, init);

/** エラー応答から、そのまま画面に出してよい日本語の一文を取り出す */
export async function readApiError(res: Response, fallback: string): Promise<string> {
    try {
        const data = await res.json();
        const m = typeof data?.error === "string" ? data.error : typeof data?.message === "string" ? data.message : "";
        if (!m) return fallback;
        // API Gateway の 401 は英語の定型（"Unauthorized"）なので置き換える
        if (res.status === 401) return "セッションの有効期限が切れています。ログインし直してください";
        return m;
    } catch {
        return fallback;
    }
}
```

⚠️ **本家にあってこの写しに無いもの**（要るなら `lib/utils/api.ts` を読む）:

- **トークン取得そのものの打ち切り**（10秒）。`getSession` は期限切れトークンで
  Cognito へ通信し、ライブラリ側に時間切れが無い。入れないと**返らない回線で
  `fetch` に到達すらせず固まる**
- **本文の読み取りの打ち切り**。`fetch` が返るのはヘッダが来た時点。しかも
  **本文の途中で `abort` すると理由が捨てられて `AbortError` になる**（Chromium で実測）
  ので、中断ではなく `res.json()` を競走させて守っている
- **「未ログイン」と「通信できない」の区別**。キャプティブポータル（ホテル・
  空港の Wi-Fi）では前者に見えるが、言われたとおりログインし直そうにもその通信も通らない

---

## 5. エンドポイント一覧

### 管理API（`NEXT_PUBLIC_API_BASE_URL`）— 7口

| | パス | 認証 | 中身 |
|---|---|---|---|
| GET | `/photos` | **不要** | 公開写真の一覧。`?userId=` で絞れる。`Cache-Control: public, s-maxage=60`。**絞った写真と非公開の項目は落としてから返す** |
| GET | `/photos/{id}` | **不要** | 写真1枚 |
| GET | `/admin/photos` | 管理者 | 非公開・下書きも含む全件。`hiddenByAdmin: true` は運営が非公開にした写真（下の「運営が非公開にした写真」） |
| PUT | `/photos/{id}` | 管理者 | 編集 |
| DELETE | `/photos/{id}` | 管理者 | 削除（S3 の実体・CloudFront の無効化・再ビルド依頼まで） |
| POST | `/upload/presigned-url` | 管理者 | — |
| POST | `/upload/save` | 管理者 | — |

⚠️ 管理者の判定は `cognito:groups` に `admin` があるか（`api/src/auth.ts` の `isAdmin`）。

### ユーザーAPI（`NEXT_PUBLIC_USER_API_BASE_URL`）— 94口

**認証が要らないのは8口だけ**（`PublicReadRole`＝読み取り専用のロールで動く。`/feed` だけは索引を読むので専用の `PublicFeedRole`）:

| | パス | 中身 |
|---|---|---|
| GET | `/profile/{userId}` | 公開プロフィール |
| GET | `/users/search` | ユーザー検索 |
| GET | `/invites/{token}` | 招待リンクの下見（ログイン前に中身を見せる） |
| GET | `/trip-link?id=&p=&t=` | 送られた旅の一冊を開いてよいか（下の「旅の一冊のリンク」） |
| GET | `/photos/{id}/like` | いいね数（`s-maxage=30`）。**公開範囲を絞った写真は 404**（閲覧者が分からないため。ログイン中は `/user/likes/{id}` の `count` で読む） |
| GET | `/photos/{id}/comments` | コメント一覧（`s-maxage=15`）。**公開範囲を絞った写真は 404**（閲覧者が分からないため。`/user/comments/{id}` で読む） |
| GET | `/users/{uid}/follow` | フォロー数（`s-maxage=30`） |
| GET | `/feed` | 公開写真の一覧をページで（`s-maxage=30`・下の「公開写真のページ」）※2026-10-03 追加・**本番未反映** |

残り75口はすべて `Authorization: Bearer <IDトークン>` が要る:

**アップロード**
`POST /upload/presigned-url` / `POST /upload/save` / `DELETE /upload/discard` /
`POST /profile/avatar/presigned-url`

**自分のもの**
`GET,PUT /user/profile` / `GET /user/photos` / `GET /user/likes` /
`GET /user/likes/{id}` / `GET /user/saves` / `GET /user/saves/{id}` /
`GET /user/comments/{id}`（コメント一覧。絞った写真も見せてよい相手なら読める・S-1）/
`GET /user/following` / `GET,PUT /user/notifications` / `GET /user/blocks` /
`GET /user/close-friends` / `PUT,DELETE /user/close-friends/{id}` /
`DELETE /user/account`

**写真**
`PUT,DELETE /photos/{id}` / `POST,DELETE /photos/{id}/like` /
`POST,DELETE /photos/{id}/save` / `POST,DELETE /photos/{id}/comments`（と
`DELETE /photos/{id}/comments/{commentId}`）/ `POST,DELETE /user/comments/{id}/{commentId}/like`（コメントにいいね。下の「コメントにいいね」）/ `POST /photos/{id}/report` /
`GET /user/inspired/{id}`（「この写真を見て撮影」の元の写真の要約。決まりと形は `docs/inspired-by.md`）※2026-10-14 追加・**本番未反映**

**コメントにいいね**（2026-12-12、`api-user/src/commentLikes.ts`、別のスタック `serverless.comments.yml`）:
`POST` で付け、`DELETE` で外す。どちらも何度押しても同じ結果で、応答は `{ "liked": true|false, "likeCount": 数 }`（本文は送らない）。
`{id}` は写真の id、`{commentId}` はコメントの id。知らせ（ベル）は送らない。
付けるときは、写真が見られない、写真の持ち主にブロックされている、コメントが無い、コメントを書いた人とどちらかの向きでブロックの関係がある、のどれも 404。
1件に 500 までで、越える分は 429。外すのはブロックの関係があっても通す（写真が見られない相手には、外したうえで 404）。
コメント一覧（`GET /photos/{id}/comments` と `GET /user/comments/{id}`）と投稿（`POST /photos/{id}/comments` の `comment`）の各コメントに、
`likeCount`（数）、`likedByMe`（自分が押したか。未認証の口では必ず false）、`likedByOwner`（写真を投稿した人が押したか）が付く。
いいねした人の id の一覧は返さない

**写真の並び順**（2026-12-30、`api-user/src/photoOrder.ts`、別のスタック `serverless.comments.yml`）:
`PUT /user/photos/order` に `{ "field": "profileAt" | "postOrder", "items": [{ "id", "value" }] }`（1〜100件、id の重複は不可）。応答は `{ "saved": 書けた枚数 }`。
`profileAt` はプロフィールの並びで `createdAt` の代わりに使う時刻（`2026-04-29T13:25:07.841Z` の形、今より先は 400）、
`postOrder` は同じ `groupId` の中の順（0〜999）。`value: null` で消す（元の順）。
消えた写真、人の写真、ストーリーは黙って飛ばす（`saved` に数えない）。写真の行に両方の欄がそのまま載る

**日常の写真**（2026-12-31 owner、見分けと印は `api-user/src/dailyKind.ts`、読む口は `api-user/src/dailyFeed.ts`・別のスタック `serverless.comments.yml`）:
写真の行の `kind: "daily"`。無ければ旅。`POST /upload/save` と `PUT /photos/{id}` の本文の `kind`（`"daily"`、`"trip"`、null は旅、ほかは 400）で選び、あとからも入れ替えられる。
日常では `title` `location` `coords` `geoApprox` `category` `tags` `spotId` `spotAuto` `inspiredBy` を受け取らず（黙って捨てる）、どの口も返さない。旅から移した写真の値は行に残し、旅へ戻すとまた返す。
公開の印は公開 `"daily"`、公開範囲を絞った物 `"restricted-daily"`。公開の一覧、`photos.json`（検索、サイトマップ、作例）、メダル、硬貨、みんなの一冊には入らない。

| 口 | 返る物 |
|---|---|
| `GET /user/photos?kind=daily`、`kind=all` | 自分の日常、旅と日常の両方（下書きも）。付けなければ旅だけ |
| `GET /feed/daily?limit=&cursor=` | 自分とフォロー中の人の日常（投稿の新しい順）。`{ items, nextCursor }` |
| `GET /user/daily/{userId}?limit=&cursor=` | その人の日常のうち見てよい物（プロフィールの順）。形は同じ。ブロックの間柄なら空 |
| `GET /user/photos/{id}` | 見てよい写真1枚（旅も。自分の下書きも）。無ければ 404 |
| 写真の API の `GET /photos?userId=&kind=daily` | 認証なし。その人の、全体に公開した日常の配列 |

**写真を見た人の数**（2027-01-01 owner、`api-user/src/photoViews.ts`、別のスタック `serverless.comments.yml`）:
iPhone アプリと Web で見た、その写真の累計の人数（2027-01-02 からログインしていない人も）。ログインしている人は何回見ても1人で、本人は数えない。旅も日常も数える。始める前の分は無い。

| 口 | 返る物 |
|---|---|
| `POST /user/photos/{id}/view` | 本文なしで 204。見られない写真（下書き、公開範囲の外、ストーリー）、消えた写真、どちらかの向きのブロック、自分の写真でも、数えずに同じ 204。退会した人は 410 |
| `POST /photos/{id}/view` | 認証なし（`api-user/src/photoViewsPublic.ts`、別のスタック `serverless.spot-wants.yml`）。ログインしていない人が公開の写真を見たとき、人数に1を足して 204。誰かを示す物は受け取らず、残さない。**2回目を送らないのは呼ぶ側**（端末とブラウザの控え）。検索の機械は数えず 204。口だけで秒 2 件まで |
| `GET /user/photos/{id}/views` | 持ち主だけ `{ "count": 人数 }`（1人もいなければ 0）。持ち主でない、無い写真は同じ 404 |

誰が見たかはどの口も返さない。行は、見た印 `view#<写真 id と利用者 id の SHA-256 の頭22字（base64url）>` と、人数 `views#<写真 id>`。
人数の行は写真と一緒に消える。印は一覧にできないので、写真の削除や退会のあとも残る（プライバシーポリシーの第5節と第11節）

**旅の一冊のリンク**（2027-01-01 owner、`api-user/src/tripLink.ts`、別のスタック `serverless.mapkit.yml`）:
一冊の頁 `/users/trip?id=<uid>&p=<写真の id>&t=<印>` を開けるのは、本人と、本人が送ったリンクの人だけ。
`POST /user/trip-link` に `{ "photoId" }`（自分の、全体に公開した旅の写真）で `{ "seal": 印 }`。それ以外の写真は 404。
開く側は `GET /trip-link?id=&p=&t=`（ログイン中は `GET /user/trip-link`。ブロックの間柄も見る）で `{ "ok": true }`。
印が違う、写真が消えた・非公開・日常になった、ブロックは、どれも同じ 404。1つの回線から1分 60 回まで（関数ごとの目安。越えたら 429）。退会した人は 410。
印は保存しない（HMAC）。期限は無く、1つずつは取り消せない。鍵は Apple の地図の鍵（SSM）から作るので、**地図の鍵を入れ替えると、送ったリンクは全部開けなくなる**。
閉じるのは頁だけで、公開の写真そのものは今までどおり `GET /photos` で読める

**通報の知らせ**（2026-12-10 札 journey.photo-ios#850・`api-user/src/reportNotice.ts`）: 写真・人・ストーリーの返信・ストーリーの答え・DM・グループ・旅行プランの会話の通報は、
初めての通報（行の上書きでないとき）に、運営の窓口へ SES でメールを1通送る。DM・グループ・旅行プランの会話は、指す通の id が変わった押し直しでも送る（2026-12-10 判断）。本文は種類・理由・相手の id・通報の行の名前だけ。
宛先は `deploy.yml` の `contactEmail`（`scripts/report-notice-params.sh` が本番だけ渡す）。送れなくても通報は 200

**フォロー・ブロック**
`POST,DELETE /users/{uid}/follow` / `GET /users/{uid}/following` /
`GET /users/{uid}/followers` / `POST,DELETE /users/{id}/block` /
`POST /users/{id}/report`（人の通報・2026-12-07 札 journey.photo-ios#782。置き場は DM のスタック `serverless.dm.yml`。
行は `report#user#<相手>#<通報者>`（`ownerId`・`reportedId`＝相手、`userReport: true`、通報の時点の名前・ユーザー名・自己紹介・ひとことを写す）。
理由と補足は写真の通報と同じ。自分は 400、居ない人・退会した人は 404。ブロックと公開範囲は問わない）

**ストーリー**
`GET,POST /stories` / `DELETE /stories/{id}` / `POST /stories/{id}/view` /
`GET /stories/{id}/viewers` / `GET,POST /stories/{id}/replies` /
`POST /stories/{id}/replies/{replyId}/report`（返信1件の通報・投稿者だけ・2026-12-07 札 journey.photo-ios#782。
行は `report#<ストーリー>#reply#<返信>#<通報者>`（`photoId`＝ストーリー、`ownerId`＝返した人、`storyReply: true`、本文・絵文字・名前を写す）。
ほかの人は 404、自分の返信は 400）/
`POST /stories/{id}/vote` / `POST /stories/{id}/keep` / `GET /stories/archive`
`GET /stories` の自分の行には、1件以上届いていれば `replyCount`（合計の件数）・`reactionCount`（反応した人の数）・
`textReplyCount`（文字の返信の件数）が付く（ブロックした相手は除く。返信の文書を読めなかった回は `replyCount` だけ。ほかの人の行にはどれも付かない）

**DM（メッセージ）** ※2026-11-09 追加・**本番未反映**（第1段・札 journey.photo-ios #505・`api-user/src/dm.ts` / `dmInbox.ts`。
**10口を1関数 `dm.handler` に束ねている**（`event.routeKey` で分ける。部品の数が上限に近いため）。全部認証必要）
`POST /dm`（会話の開始・続き。本文 `{to, text, id?}`。`id` は再送で二重に入れないための鍵）/
`POST /dm/{id}/messages`（続き。`{text, id?}`）/ `GET /dm`（受信箱。リクエストも同じ一覧で `state` で分ける）/
`GET /dm/{id}?since=<ISO>`（会話。変化なしは `{unchanged:true, items:[]}`）/ `PUT /dm/{id}/read` /
`DELETE /dm/{id}`（自分の側だけ消す・両側が消えたら本体を物理削除）/
`POST /dm/{id}/accept`（リクエストを承認）/ `DELETE /dm/{id}/request`（リクエストを削除＝断る）/
`DELETE /dm/requests`（受け取ったリクエストを全部断る。応答 `{ok, removed}`）/
`POST /dm/{id}/report`（通報。理由は `REPORT_REASONS`＋`minor`＝未成年へのいやな接触・誘い出し。通報時点の直近20通を写す）

- **枠**: ふつうの会話は1人200（`pending`＝自分が送った側を含む）・**受け取るリクエストは別枠で50**（溢れたら新しいリクエストを断る＝送り主に 409 `unavailable`。古いリクエストの自動削除はしない）。受信箱の行数は合計250が最後の歯止め
- **同じ id の再送**: 受信箱の行に `lastId` を持たせ、「行の `t` がこの通以前・`lastId` がこの通の id ではない」ときだけ更新する（未読の二重加算・古い通での巻き戻しを防ぐ）。行が無いときは、相手（自分）が消した時刻がこの通より後なら作らない（復活させない）
- **本体の追記の条件**: `size(#items) = :len AND updatedAt = :prev`（200通/40KB で古い方を落とす書き込みどうしの取り合いで、先の1通が消えない）
- **断った印 `dec_`** は100人まで（越えるときは通数の小さいものから外す）
- **会話 ID** は `<小さい uid>_<大きい uid>`（2人から一意）。`POST /dm` の応答の `conversationId` と、受信箱の `items[].id`
- **行の種類（単一テーブル・GSI/TTL は作らない）**: `dm#<小さい>#<大きい>`（メッセージの輪 最大200通・約40KB・会話の状態）/
  `dminbox#<uid>`（map `convs.<会話ID>` ＝ `{peer, t, excerpt, unread, state, lastId, from}`・1人200会話まで。溢れたら**新しい会話を断る**（409 `selfFull`／相手側は `unavailable`））/
  `dmday#<uid>#<JSTの日付>`（1日 新規会話20人・送信300通の歯止め。429 `dailyLimit`）/ `dmreport#<会話ID>#<通報者>`
- **始められる人**: 相手をフォローしている人だけ（無ければ 404）。**承認前の規則は全員に同じ（owner 判断 2026-11-09）**: 受け取った人が**返信か承認をするまで、送り主は3通まで・URL 不可・写真は受け取る相手自身のものだけ**
  （4通目は 429 `requestLimit`・URL は 400 `requestUrl`・相手の物でない写真は 400 `requestPhoto`。**理由コードも文面も、相手との関係で変えない**）。
  相手が送り主をフォロー済み or 親しい友達なら**置き場所が受信箱（`state: inbox`）でプッシュあり**（会話本体に `direct: true`）、
  それ以外は**リクエストの棚（`state: request`）でプッシュなし**。違いは受け取る側の置き場所と通知だけ。
  送り主の行の `state` は、どちらも `pending`（受け取った人が話すまで）。**承認（`POST /dm/{id}/accept`）は本体を `inbox` にして上限を外すが、送り主の行には触れない**
  （送り主の見える状態が変わるのは、受け取った人が返信したときだけ）。`GET /dm/{id}` の `requestRemaining`・`canSend` は、始めた人に相手が話すまで同じ形で出す
- **削除したリクエストの再送（設計の点）**: 受け取った人が承認前の会話を消すと（直行の相手も同じ）、その送り主が**承認されないまま送った通数**を自分の `dminbox#` の `dec_<送り主>` に残す。
  再送しても通数は**戻らず、通算3通まで**（会話の本体が両側から消えて作り直されても同じ）。承認すると印を外す。理由: 消す→再送の繰り返しで、1人に何度でも3通ずつ送れてしまうため
- **ブロック**: 送信前に `isBlocked`。ブロックされた側には**ブロックと分かる応答を返さない（404）**。自分がブロックした相手へは 403 `blockedByMe`。
  一覧・会話は `hiddenUserIds` でふるう（**隠すだけで消さない**・解除で戻る・ブロック一覧が読めなければ 500）
- **ストーリーとの接続**: `POST /stories/{id}/replies` が**文字の返信**に成功したあと、会話の最初の1通として写す（best-effort・失敗しても返信は成功・`via: "story"`・プッシュなし）。絵文字だけのリアクションは写さない
- **2026-11-10 に足した欄（どれも後方互換。古い行・古い通は持たない＝欄が無い）**:
  - 受信箱 `GET /dm` の `items[].lastMine: boolean`（最後の1通が自分のものか）。行に `from` を書き始める前の行は**欄なし**
  - 会話 `GET /dm/{id}` の `items[].storyId`（ストーリーへの返信から写した通）と `items[].story`（読む人から見た引用札・`dmStoryQuote.ts`）:
    `{id, state:"live", mediaType:"image", src, expiresAt}` / `{id, state:"live", mediaType:"video", expiresAt}`（動画は絵を返さない）/ `{id, state:"ended"}`。
    `src` は `getStories` がその人に返すものと同じ URL で、**同じ門（期限・棚・投稿者を今もフォロー・親しい友達だけ）を通るときだけ**返す。外れたら `ended`（理由は区別しない）。photos の表は1件ずつ GetItem（`BatchGetItem` の権限は無い）で、1回に引くのは**最後に出てきたのが新しい方から**20件のストーリーまで（越えた分の通は `story` なし＝分からない）。親しい友達の名簿は投稿者ごとに1回だけ読む
  - `POST /stories/{id}/replies` の応答に `dm: {conversationId}`（DM に写った）/ `dm: null` ＋ `dmSkipped`（写らなかった理由。`sendDm` の `code`・`reaction`・`error`・`timeout`＝写しが3秒を過ぎた。裏で続いた写しが後で入ることはあるが、返信の id が冪等の鍵なので二重にはならない）。**相手の受信箱かリクエストの棚かは出さない**
  - 送り直しの鍵（2026-12-30）: `POST /stories/{id}/replies` の `id`、`POST /trip-share/{planId}/chat` の `clientId`（どちらも任意・`[A-Za-z0-9_-]` の 8〜64 文字。形が違えば無視）。同じ人の同じ鍵がもう在れば、足しも知らせもせず初めの1件を 200 で返す。ほかの人とぶつかったら新しい id を振る。返信の送り直しでは、初めの回で欠けた DM の写しと返信の数だけを補う（写しは返信の id が鍵なので2通にならない）。`dm`・`dmSkipped` は初めの回と同じ決まり
  - ベルの `storyreply` に `replyKind: "text"|"reaction"` と `dmConvId`（**受け取った人のふつうの受信箱に入ったときだけ**）。ベルには今までどおり積み、DM 画面を持つアプリが `dmConvId` の行を隠す。端末のバッジはこの行をベルの側で数えない（DM の未読で1回）。プッシュの中身に `convId`。写しが3秒を過ぎた回は `dmConvId` を付けない
  - `GET /user/notifications` に `unreadExcludingDm`（`unread` のうち `dmConvId` を持つ行を除いた数。DM 画面を持つアプリのベルのバッジ用）。**`unread` の意味は変えない**
- **2026-11-11 に足した欄（写真を送る・札 #541。後方互換・新しい GSI と表は無し）**:
  - `POST /dm`・`POST /dm/{id}/messages` の本文に `photoId`（任意）。**写真があれば `text` は空でよい**（両方空は 400 `empty`）。
    送る人に今見せてよい写真だけ（保存と同じ門 `photoVisibility.ts`: 公開・下書きでない・ストーリーでない・公開範囲・持ち主にブロックされていない）。外れたら 404 `photoNotFound`、形が違えば 400 `badRequest`。
    **承認前は、受け取る相手自身の写真だけ送れる**（2026-12-12・札 journey.photo-ios#883。送る人に今見せてよく、持ち主 `userId ?? uploadedBy` が受け取る相手のもの。
    ほかの写真は 400 `requestPhoto`。見せてよくない写真も、相手の物かを明かさず同じ 400）
  - 会話の1通に `photoId`。**写真だけの通は `text` を「写真を送りました」で埋め、`photoOnly: true` を添える**（古いアプリに空の吹き出しを出させない）。受信箱の抜粋も同じ文
  - `GET /dm/{id}` の `items[].photo`（読む人から見た写真の札・`dmPhotoQuote.ts`）: `{id, state:"live", src, title?, location?, ownerId?}` / `{id, state:"gone"}`。
    **読む人ごとに**保存と同じ門で決め直す（消した・非公開・範囲の外・ブロックで `gone`。理由は区別しない）。`src` は縮小版 `thumbSrc`（無ければ `src`）。1回に引くのは新しい方から20枚まで（越えた通は `photo` なし）
  - 通報の写しに `photoId`
- **2026-11-12 に足した口（送信の取り消し・期限なし。新しい経路・関数・GSI は無し）**:
  - `POST /dm/{id}/messages` の本文が `{ unsend: <通の id> }` なら、**自分が送った1通を本体から消す**（`unsendMessage`）。応答 `{ok:true}`。
    **他人の通・自分の側を消す前の通・もう無い通は、どれも同じ 404 `messageNotFound`**（在るかどうかを言い分けない・2026-11-12 確かめ役の指摘）。
    会話が見られない（参加者でない・自分の側を消した・ブロックの関係）は 404 `notFound`。形の違う id は 400 `badRequest`、取り合いが続けば 409 `busy`。
    自分が取り消した通の押し直し（本体の `lastUnsent` と同じ id）は 200 で、受信箱の直しだけやり直す（未読は行の `unsentId` で1回だけ減らす）。**DELETE にしなかった理由**: 古いサーバーに届いても本文が空として 400 で断られる（`DELETE /dm/{id}` は会話ごと消す口）
  - **跡を残さない**（「取り消しました」の通も印も書かない）。本体に `unsentAt` を書き、`GET /dm/{id}?since=` が `unsentAt` より前からの読み直しなら、差分ではなく**全部を `full: true`** で返す（画面は置き換える）
  - 受信箱: 抜粋と時刻が消えた通を指していたら、残った最後の通へ戻す。相手の未読はその通がまだ未読のうちなら1つ減らす。**相手に見える通が無くなったら相手の受信箱から会話ごと外す**（自分の行は残し、抜粋を空に）。本体は残す（承認前の通数 `reqCount` を取り消しで戻させない）
  - 通報の写し（`dmreport#`）は消さない。**通報を押し直しても前の写しの通は残す**（id で合わせ、100通まで）。届いたプッシュは取り消せない（本文は載せていない）
  - **2026-11-12 の直し（確かめ役の指摘）**: 相手の行を外すとき、承認前の会話なら同じ書き込みで断った印 `dec_<送り主>`（`max(reqCount, 既存)`）を残す
    （外すだけだと、取り消し → 自分の側を削除 で本体ごと通数が消え、承認前の「通算3通まで」を送り直せた）。
    「受け取った人が話した」は本体の印 `replied` で持つ（通の有無で決めると、返信の取り消しで始めた人が `canSend:false` に戻った）。
    ストーリーへの返信から写した通は `storyreplies#<storyId>` からも消し、ストーリーの `replyCount` を合わせる（会話より先に消す）。
    全部取り消した自分の行は抜粋を空にし `from` を外す（一覧の `lastMine` が出ない）
- **通知**: 端末へのプッシュは `NOTIF_DM`・引数は送り主の名前だけ（**本文は載せない**）。ベルの通知の輪（`notifs#`）には書かない。
  バッジは「ベルの未読 ＋ 受信箱の未読会話数」（リクエストとブロックの相手は含めない）。ベルの通知のプッシュも同じ数を出す
- **退会**: `purgeDmFor` が会話ごとに自分の側を外し、受信箱を消す。相手の画面には会話が残り、名前は「退会したユーザー」（`deleted: true`）。`dmreport#` は消さない
- ログに本文は出さない（失敗は `e.name` だけ）

**ハイライト**
`POST /highlights` / `PUT,DELETE /highlights/{id}` /
`GET /highlights/{userId}` / `GET /highlights/{userId}/{id}`

**共同アルバム**
`GET,POST /albums` / `GET,PATCH,DELETE /albums/{id}`（GET は持ち主だけ。`?before=<写真の id>` で続き） /
`POST,DELETE /albums/{id}/invite` / `POST /invites/{token}/join`

**行きたい場所・旅行プラン**
`GET,POST /user/spots` / `DELETE /user/spots/{slug}` /
`GET,POST /user/trips` / `PUT,DELETE /user/trips/{planId}`

**旅のトランク** ※2026-10-17 追加・**本番未反映**（`api-user/src/trunk.ts`・2行 `trunk#<uid>`（持ち物）と
`trunkledger#<uid>`（悪用の歯止めの台帳: 指紋・束・節目・硬貨の控え・日ごとの数）。2行は TransactWriteItems で一度に書く。
台帳が `trunk#` の中にある古い形も読み、次に書くときに分ける。退会では2行とも消す）
`GET /user/trunk` / `PUT /user/trunk/model` / `PUT /user/trunk/settings` /
`POST /user/trunk/labels/{id}/stick` / `DELETE /user/trunk/labels/{id}` /
`POST /user/trunk/labels/{id}/reroll` / `POST /user/trunk/labels/{id}/reroll/choose` /
（次の版・2026-10-17）`PUT /user/trunk/labels/{id}/place` / `POST /user/trunk/labels/{id}/unstick` /
`POST /user/trunk/gacha` / `POST /user/trunk/parts/exchange` / `PUT /user/trunk/equip` /
（2026-10-18 追加・**本番未反映**）`POST /user/trunk/welcome` /
（人のトランク・2026-10-18）`GET /users/{uid}/trunk`

- 公開の投稿1件（束 `groupId` は1件）ごとに、`POST /upload/save` の成功のあとでラベルを1枚「手持ち」に配る。
  応答に `label`（配った1枚・配り済みならその1枚・配らなければ `null`）と、配らなかった理由
  `labelSkipped` を足す: `draft`（下書き・ストーリー）/ `notNew`（機能を出す前に作った写真・一度公開した写真）/
  `off`（受け取らない設定）/ `samePost`（同じ束に配り済み）/
  `duplicate`（同じ写真の指紋に配り済み）/ `daily`（その日3枚配った）/ `full`（手持ちが上限）/
  `storage`（1行の容量がいっぱい）/
  `timeout`・`error`（配りが間に合わなかった。届いていれば `GET` に出る）
- ラベル: `{ id(=写真id), photoId, kind: milestone|timeslot|season|place, place{name, latin?, country?},
  season?: spring|summer|autumn|winter, timeslot?: dawn|dusk|night,
  milestone?: first|posts10|posts50|posts100|firstCountry, seed(整数), at, foil?, pos? }`。絵はアプリが `seed` と `kind` から描く
- `GET` → `{ model, effectiveModel, pocket, stuck, limit, isPro, rerolls{left, month}, pendingReroll?, receiveLabels,
  coins, parts, fragments, fragmentsConverted, equipped, showTrunk, tagPicks, ticket, posts }`（`showTrunk`・`ticket` は 2026-10-18、`tagPicks` は 2026-11-08 に足した。下の「人のトランク」「手荷物タグの選び」）。
  更新の口は同じ形から `posts` を除いたものを返す。失敗は `{ error, code }`
  （`notFound` / `full` / `storage` / `proOnly` / `pendingReroll` / `noRerollsLeft` / `noPending` / `badSeed` / `badModel` / `badRequest` / `busy` /
  `badPlace` / `notStuck` / `noCoins` / `allOwned` / `badPart` / `owned` / `notEnoughFragments` / `badKind` / `notOwned`）
- 型: 無料 `leather`・`canvas`・`aluminum`・`steamer`、Pro `urushi`・`kori`・`sleeper`・`clipper`・`captain`・`starchart`。
  Pro をやめたら `effectiveModel` は最後に選んだ無料の型（既定 `leather`）。`model` は残る
- 作り直し（Pro・日本時間の月に3回・繰り越しなし）: `reroll` で候補3つ（`pendingReroll.seeds`）、
  `reroll/choose { seed }` で確定（今の `seed` を選んでもよい・回数は戻らない）。foil は保つ
- 投稿から24時間以内に写真を消す・非公開にすると、そのラベルは取り消す（手持ちでも貼ったものでも）。
  束は、束の写真が1枚も公開で残らなくなったときだけ取り消す
- 写真の編集（`PUT /photos/{id}`）で下書き → 公開にした回も同じ判定で配り、応答に `label`・`labelSkipped` を足す。
  配るのは**一度も公開されたことが無く**（写真の `firstPublishedAt` が無い）、機能を出した日
  （2026-10-17）より後に作られた写真だけ
- ⚠️ **指紋（EXIF の撮影日時・機種・大きさ）と束（`groupId`）はアプリが送る値。** 改造したアプリなら
  どちらも好きに変えられるので、そのときに効く歯止めは**1日3枚だけ**
- 節目（`first`・`posts10/50/100`・国ごとの `firstCountry`）は一度きり。束（`groupId`）も一度きり（手持ちから消しても戻らない）

*次の版（2026-10-17 owner 承認）*

- **自分の手で貼る**: 貼ったラベルは置き場 `pos { x, y, rot }` を持てる（x・y はトランク正面の 0〜1 の割合、
  rot は -30〜30 度。両端を含む。外れ・数でない・3つそろわないは 400 `badPlace`）。保存は x・y が小数3桁、
  rot が小数1桁に丸める（応答も丸めた値）。`pos` が無いラベルはアプリがおまかせで置く
  - `POST /user/trunk/labels/{id}/stick` の本文に任意で `{ x, y, rot }`。本文が無ければ今までどおり（置き場なし）。
    貼り済みへの再送は何もしない（置き場も変えない）
  - `PUT /user/trunk/labels/{id}/place { x, y, rot }` → 貼ったラベルの置き直し。手持ちのラベルは 409 `notStuck`、
    どこにも無ければ 404。一括のおまかせ並べは、アプリがこれを順に呼ぶ（専用の口は無い）
  - `POST /user/trunk/labels/{id}/unstick` → はがして手持ちのいちばん上へ（置き場は消える）。手持ちが上限
    （無料30・Pro150）なら 409 `full`。手持ちに在れば何もしない。24時間の取り消し・指紋の台帳は今までどおり
- **硬貨**（`coins`・0〜99）: 公開の投稿1件（束は1件）につき1枚。ラベルと同じ歯止め（指紋・束・1日3件・
  `notNew`・下書き）を通った投稿にだけ配る。**手持ちがいっぱい（`full`）でも、受け取らない設定（`off`）でも配る**
  （受け取らない設定はラベルのこと）。99 枚なら配らない。**お金では買えない**（買う口は無い）
  - `POST /upload/save` と写真の編集（下書き → 公開）の応答に `coin`（この投稿で配った枚数 0/1）を足す。
    写真の編集で配る判定を通らなかった回（公開にしていない等）は `label` と同じく項目ごと出ない（無ければ 0）
  - **硬貨の数は `GET /user/trunk` の `coins` を正とする。** 応答の `coin` は「この要求で配った枚数」なので、
    配り済みの再送では 0 になる（時間切れ `timeout` のあとに届いていることもある）
  - 「1日3件」は**ラベルか硬貨のどちらかを配った投稿**の数。硬貨だけ配った投稿も指紋・束の台帳に載る
    （同じ写真を上げ直しても、硬貨もラベルも来ない）
  - 投稿から24時間以内の削除・非公開で、ラベルと同じ線で硬貨も取り消す: まだ硬貨を持っていれば1枚減らす。
    0 枚（もう使った）なら何もしない。硬貨は見分けが付かないので、「使ったか」は枚数で見る
- **カプセル**: `POST /user/trunk/gacha` → 硬貨を1枚使い、段を引いてから、その段の部品を等確率で1つ。
  段の出やすさは ふつう 70%・めずらしい 25%・とてもめずらしい 5%（0〜99 の乱数で 0〜69 / 70〜94 / 95〜99）。
  乱数は `crypto.randomInt`。持っていない部品なら `parts` へ。**持っていれば使った硬貨を戻す**（何も書かない・
  2026-11-29 判断・札 #763。かけらはやめた）。
  応答 `{ part: { id, kind, rarity, name }, duplicate, refunded, fragments: 0, coins }`（`refunded` は硬貨を戻した印・
  `fragments` は古いアプリのための欄でいつも 0）。部品を全部持っていれば 409 `allOwned`、硬貨が 0 なら 409 `noCoins`。
  **持っていない部品が 12 点以下になったら、持っていない部品だけから出す**（段の重みはそのまま、持っていない部品がある段だけで
  引き直し、その段の持っていない部品から等しく選ぶ・2026-11-29 判断・札 #763・`gachaPick`）
  - 段ごとの部品の数（台帳から）: ふつう 54・めずらしい 42・とてもめずらしい 12。1点あたりの確率は段の確率 ÷ 段の数
    （例: とてもめずらしいの1点は 5% ÷ 12 ≈ 0.42%）
- **交換**（古いアプリのための口）: `POST /user/trunk/parts/exchange` → いつも 409 `notEnoughFragments`
  （2026-11-29 判断・札 #763。かけらでの交換はやめた）
- **かけらを硬貨に替える**（#763）: `GET /user/trunk` が、残っているかけらを5つごとに硬貨1枚へ替える（端数は切り上げ・
  99 枚まで・rev 条件の書き込みで1回だけ）。応答の `fragmentsConverted` は `{ at, fragments, coins }`
  （替えた時刻・替えたかけらの数・足せた枚数。替えていなければ `null`）。アプリは `at` ごとに1回だけ知らせる
- **付ける**: `PUT /user/trunk/equip { handle?, corner?, lock?, lining?, tag?, charm?, key?, pins?: [最大3], patches?: [最大2] }`。
  本文に在る場所だけ変える。`null` で外す（`pins: null` は全部外す）。持っている部品だけ（無ければ 409 `notOwned`）、
  知らない id は 400 `badPart`、場所と kind が合わなければ 400 `badKind`、数の越え・同じ id の二度付けは 400 `badRequest`。
  型（`model`）とは別に持つ。Pro 限定の部品は無い
  - 応答の `equipped` は場所を全部並べる: `{ handle, corner, lock, lining, tag, charm, key: id|null, pins: id[], patches: id[] }`
- **部品の台帳** `api-user/src/data/trunkParts.json`（iOS も同じファイルを読む）:

      {
        "version": 1,
        "source": "Parts.dc.html（…）",
        "kinds": ["handle", "corner", "lock", "lining", "tag", "pin", "patch", "charm", "key"],
        "rarityNames": ["ふつう", "めずらしい", "とてもめずらしい"],
        "rarityWeights": [70, 25, 5],
        "parts": [ { "id": "handle.1", "kind": "handle", "rarity": 0, "name": "茶の革" }, … 108 件 ]
      }

  id は `<kind>.<1〜12>`。番号と段は板 `Parts.dc.html` の各行の並び順どおり（板の `handles`→`handle`・
  `corners`→`corner`・`locks`→`lock`・`linings`→`lining`・`tags`→`tag`・`pins`→`pin`・`patches`→`patch`・
  `charms`→`charm`・`keys`→`key`）。絵の指定（色・形）は台帳に持たない（アプリが板から描く）。
  **id の番号は変えない**（持ち物として保存される）。部品を足すときは各 kind の後ろに番号を足す
- 退会では `trunk#<uid>` と `trunkledger#<uid>` の2行を消すので、硬貨・部品・かけら・付けた部品・台帳も一緒に消える
- **はじめての硬貨**（2026-10-18 owner 承認）: `POST /user/trunk/welcome`（本文なし・認証は JWT（id token）の `sub` と `auth_time`）。
  アプリを開いたときに呼ぶ。硬貨の機能を本番に出した時刻（`TRUNK_COINS_LAUNCHED_AT` = `2026-10-17T23:32:10Z`・
  #393 の Deploy API の完了）より前に登録した人に、**一度だけ**硬貨を10枚。
  応答 `{ granted: boolean, added: number, coins: number }`
  - `granted` はこの呼び出しで1枚以上配ったときだけ `true`。配り済み・対象外・決められないときは `false`（エラーにしない・200）
  - `added` は足せた枚数（上限 99 を超える分は配らない）。`coins` は今の枚数（`GET /user/trunk` の `coins` と同じ値）
  - 対象かの決め方（2026-10-18 判断・この順）: ① users の行の `createdAt` が線より前 → 対象
    ② 行はあるが `createdAt` が無い・読めない（2026-08-19 より前の古い利用者）→ 対象
    ③ JWT の `auth_time`（いまのログインを始めた時刻。更新トークンでの取り直しでは同じ・ログインし直すと新しくなる。
    アプリは id token を送る）が線より前 → 対象（前から居るのに行がまだ無く、開いた瞬間に今の時刻で行が作られた人を拾う。
    **拾えるのは「行の無い古い人で、線のあとにログインし直していない人」だけ**）
    ④ 本人の写真・ストーリー（`userId-createdAt-index`）に線より前のものがある → 対象
    ⑤ どれも無い → 対象外（印を残す）。ただし行が無く `auth_time` も無い・読めない人は配らず印も残さない
    （あとで決め直せる）。退会の墓石の行は配らない
  - 一度きり: `trunk#<uid>` に `welcomeCoinsAt`（と `welcomeCoinsAdded`）を書く。対象外と確かめた人には
    `welcomeCheckedAt`。印のある人は2回目からトランクの2行を読むだけ（users・索引は読まない）。
    書き込みはほかのトランクの口と同じ rev 条件（並んだ呼び出し・再送でも1回だけ）。99 枚で足せなかった（0 枚）ときも印は残す
  - 印は `trunk#` の行にあるので、退会で一緒に消える。一括の移行はしない（呼んだ人の行だけ書く）

*人のトランク（2026-10-18 owner「トランクはマイページに載せたい。他の人のトランクの中身とか見れたら楽しい」・板 TheirTrunk・TheirInside・TrunkPrivacy）*

- **手荷物タグの選び**（2026-11-08 owner 承認・札 #501）: `PUT /user/trunk/settings { tagPicks: [...] }`。枠の順に、貼ったラベルの `id`・
  `""`（おまかせ＝今までの自動）・`"_"`（その枠にタグを吊るさない）。最大 3 枠、**全部をまとめて置き換える**（`[]` で全部おまかせ）。
  同じラベル・同じ地名を2枠に載せられない（409 `tagPickDuplicate`）、貼っていないラベルは 409 `tagPickNotStuck`、地名の無いラベルは
  409 `tagPickNoPlace`、形の誤り・4枠以上・重複 id は 400 `badRequest`。保存は `trunk#` の行の `tagPicks`（文字の配列・新しい GSI/テーブルなし）。
  読む側（`GET /user/trunk` の `tagPicks`）は、**はがした・取り消された・同じ地名が前の枠で使われている枠を `""` に直して返す**（保存は書き換えない。
  はがす操作は同じ1回で外す）。人の口（`GET /users/{uid}/trunk`）の `tagPicks` は同じ選びを `stuck[].id`（返答の中の番号 `s<n>`）で指し、
  地名を見せてよいと確かめていないラベルの枠は `""`。旧アプリは欄を知らないので従来どおり。
- **見せる設定**: `PUT /user/trunk/settings { receiveLabels?, showTrunk?, ticket?, tagPicks? }`。本文に在る項目だけ変える
  （1つも無い・真偽でない・形が違うは 400 `badRequest`／乗車券の形は 400 `badTicket`）。応答は `GET` と同じ形（`posts` なし）。
  - `showTrunk`（既定 `true`）: `false` の間は人の口が 404。行に書くのは `trunk#<uid>`（rev 条件・今までの設定と同じ書き方）
  - `ticket`: **わたしの乗車券**（すれちがいで交換する本人の1枚。今までは端末の中だけにあった）
    `{ photoId, note?: 20字・80バイト, origin?: 6字・24バイト, destination?: 6字・24バイト, face?: 0〜255（0 はマルス券）, showsFrom?: 真偽（既定 true） }`。
    `null` で外す。改行・制御文字は落とし、前後の空白を取る（**上限を越えたら切り詰めず 400**）。
    写真は**本人の公開写真だけ**（下書き・ストーリー・公開範囲を絞った写真・ほかの人の写真・無い写真は 409 `ticketNotPublic`）
- **読む**: `GET /users/{uid}/trunk`（**ログインした人だけ**）→

      { userId, model, stuck: [ラベル], equipped, posts?, tagPicks: [ "s<番号>" | "" | "_" ],
        inside: { badges, card: { pro } | null, ticket: { photoId, note, origin, destination, face, showsFrom } | null } }

  - `model` は見せている型（`effectiveModel`。Pro をやめた人の Pro の型は出さない）。`equipped` は `GET` と同じ形
  - `stuck` は**貼ったラベルだけ**（置き場 `pos` つき）。1枚は `{ id, kind, place, season?, timeslot?, milestone?, seed, at?, foil?, pos?, where }`（`at` 以下の任意の欄は、地名を見せるラベルにだけある）:
    `id` は**この返答の中の番号**（`s` ＋ 貼った古い順の番号 `s0`・`s1`…）。**写真の id からは計算できない**（写真の id は出さない）。
    画面がラベルを並べ・選ぶためだけのもので、返答をまたいで同じラベルを指す使い道は無い（新しく貼られても前の番号は変わらないが、
    はがす・取り消すとそれより新しい番号はずれる）。`at` は日付だけ（`YYYY-MM-DD`）、
    `where` は「その土地で撮ったその人の写真」を引く手がかり `{ location }`（土地の名前が空なら `null`）。
    アプリは `GET /photos?userId=<uid>`（公開写真の口・管理 API）の結果から、`location` を `,、，/()（）` で割った先頭が
    `where.location` と同じ写真（無ければ `location` に `where.location` を含む写真）を出す。公開していない写真はそもそも来ない
  - **確かめた物だけ見せる**（2026-10-18 判断・`api-user/src/trunkPlace.ts`）: 人の口が地名と `where` を出すのは、
    印 `placeOk`（保存は短い鍵 `o: 1`）のあるラベルだけ。印の無いラベルと、**地名がもともと空のラベル**は、同じ形
    `{ id, kind, seed, foil?, pos?, place: { name: "" }, where: null }` で返す（日付・季節・時刻・節目も落とす。伏せた印の欄も出さない）
    ——伏せたラベルから「いつの投稿が今は見えないか」が分からないよう、2つを見分けられないようにする。
    アプリは「地名が空なら地名なしの形で描く」（`kind`・`seed` は残すので絵は描ける。「はじめての国」でも国名は出さない）。
    **外し忘れても漏れない側**（印が無ければ伏せる）。本番にもう在るラベルも印が無いので、台本で足すまで伏せたまま。
    **自分の口では地名がそのまま見え、確かめたラベルには `placeOk: true` が付く**
    - 印を付けてよいのは、ラベルの写真が**本人の・誰にでも見える公開の写真**（公開の一覧と同じ `feed.ts` の `isPublicListPhoto`。
      下書き・ストーリー・closeFriends・フォロワー限定は違う）で、**撮影地（`placeOf`）が今もラベルの地名と同じ**とき
    - 付ける: 公開の投稿で配ったとき（`POST /upload/save`・下書き → 公開・再送）。絞った範囲で配ったラベルには付かない
    - 付け直す（付ける／外す）: 写真の編集（`PUT /photos/{id}`）で公開・公開範囲・撮影地・座標・スポットに触れたとき
      （`refreshLabelPlaceQuietly`。今の写真を1回強い読みで読み、公開の一覧に載るか・撮影地が変わったときだけ trunk の2行を読んで書く）、
      再送（配りの書き込みに相乗り）。**撮影地を書き換えたら、新しい撮影地で公開のままでも伏せたまま**（ラベルの地名は配ったときのもので、
      書き換えと食い違うため）。元の撮影地に戻せばまた付く
    - **付けたら、書いたあとに写真を強い読みで読み直して確かめる**（配る・付け直す・再送のどれでも）。書くまでのあいだ（競合のやり直し・
      Lambda の凍結）に絞られた・非公開にされた・撮影地が変わったなら、その場で外し直す。外す側は確かめない（外し過ぎても漏れない）。
      確かめは**外すだけ**。**決まりは1か所**（`placeOkNext`）: 付けるのは、その写真そのもので確かめたときだけ。
      残すのは、その写真か、強い読みで読んだ束の兄弟のどれかが誰にでも見える公開で撮影地が同じとき（取り消し・付け直し・GET の外しで同じ）。
      確かめは付けた根拠のその写真だけを見る。配りの確かめは配りと同じ待ち（2.5 秒）の内側で
      すぐ走り、切れたら配りの答えをそのまま返す（確かめは裏で続く）。確かめが落ちても記録だけ（配りの答えは変えない）
    - 本人の `GET /user/trunk` で、外し損ねた印を外す（確かめが走りきらなかったときの受け皿）: 本人の写真の一覧（結果整合の索引）と
      突き合わせて、印つきなのに公開でない・撮影地が違う・一覧に無いラベルを候補に挙げ、**候補の写真だけ強い読みで読み直してから**外す
      （索引の古い姿で正しい印を外さない。ふだんは候補0件で読みは増えない）。束は兄弟のどれかが公開で同じ撮影地なら残す。付けはしない。
      **外しは最善の努力**: 読みは並べて、1回の GET で 25 枚まで（超えた分は次の GET）。読みが落ちたラベルは外さない（記録だけ・画面は 500 にしない）。
      25 枚より大きい束は、**読む枠が満タンの回だけ**（その GET でほかの候補を読む前）、ラベルの写真＋兄弟を 25 枚まで読み、
      そこに残す根拠が無ければ外す（いつも同じ 25 枚で判断する。満タンでない回は次の GET に回す）（見せない側。束の枚数にサーバーの上限は無い——
      `groupId` は画面が送る値で、同じ値の写真の行を幾つでも作れる。1行の中の複数枚 `extraImages` は 10 枚まで）
    - 再送（`POST /upload/save` の再送で配り済みの写真が来た回・配りの書き込みに相乗り）も同じ決まり: 束なら兄弟を強い読みで並べて
      25 枚まで読み、残す根拠にする。**読むのは要るときだけ**: 再送で、印つきの配り済みラベルに当たり、今の写真では印を残せないとき
      （一度書かずに戻って兄弟を読み、配りをもう一度通す＝trunk の読みが1回増える）。読みは数十ミリ秒で、配りの待ち 2.5 秒の内に収まる。
      再送でない配りでは兄弟を読まない
    - **管理 API（`api/src/trunkLabelPlaceDrop.ts`）は外すだけ**（この決まりを通らない）。束の兄弟がまだ公開でも、その写真のラベルの印を外す
      （見せない側。兄弟を編集・再送したときに付け直る）
    - `POST /upload/save` の再送で書き直した回（公開 → 下書き・絞る・撮影地の変更）も付け直す。写真の差し替え（`replace`）も付け直しの対象
    - 外す: 写真の削除・公開 → 非公開（`revokeLabelQuietly`・24時間以内ならラベルごと取り消す・同じ書き込み）、公開範囲を絞った、
      撮影地を変えた・消した、**管理 API（`api`）の削除と非公開と撮影地の変更**（`api/src/trunkLabelPlaceDrop.ts`・trunk# を rev 条件で置き直す。
      外すだけ）。束のラベルは、誰にでも見える公開の兄弟が同じ撮影地で残っていれば印を残す（絞った兄弟は数えない）
    - 本番にもう在るラベルに印を足す台本: `scripts/backfill-trunk-place-ok.js`（写真は強い読み・競合したら行も写真も読み直す・書いたあとに印を付けた写真を読み直して外すべきなら外す（その確かめの失敗は「確かめの失敗」として別に数える・外す書き込みが競合したら行を読み直して1回やり直す）。`--estimate` で表の大きさから見積もり（Scan しない）、
      引数なしは読むだけ＝何枚に付く／外れるかを出す、`--apply` で書く。判定は同じ `trunkPlace.ts`。流すのは owner の承認のあと）
    - 退会は行ごと消すので印も消える
  - `posts` は古び方の段に使う、**誰にでも見える公開の投稿**の数（束は1件・絞った・下書き・ストーリーは数えない）。**自分の口（`GET /user/trunk`）の
    `posts` は今までどおり**（下書き・ストーリーを除いた投稿。絞った写真も数える＝iOS の古び方・節目と同じ）。**人の写真を全部読まないための控え**で、本人が `GET /user/trunk` を開いたときと、
    投稿してラベルか硬貨を配ったときに書く（消したあとは本人が開くまで古い数のまま）。控えが無い行は項目ごと出さない
  - `inside.badges` は公開プロフィールの `badges` と同じ整え方（`sanitizeBadges`。無ければ `{}`）
  - `inside.card` はサポーター番号を持つ人だけ `{ pro }`（`pro` は今 Pro か）。**番号・始めた年月・月数は出さない**
    （名前と @ は公開プロフィールから描く）
  - `inside.ticket` は置いた写真が今も本人の公開写真のときだけ。Pro でなければ `face` は 0（マルス券）。「発」の居住地は公開プロフィールの `homeLocation`
  - **出さない物**: 硬貨・手持ち・上限・作り直し・受け取りの設定・見せる設定・部品箱・かけら・新しいラベルの印・ラベルの数（数えれば分かるのは貼った枚数だけ）・
    受け取った乗車券（サーバーに無い。端末の中だけ）
  - **404 `notFound`（理由は区別しない）**: 見せない設定・見る人と相手のどちらかがブロックしている・退会した（プロフィールが無い・墓石）・
    トランクの行がまだ無い・`uid` が人の id の形でない。**自分を読んだとき**は見せない設定・ブロックを見ずに同じ形を返す（人からの見え方の確かめ）
  - 読みは GetItem だけ（相手のプロフィール・`trunk#`・ブロックの印2つ・乗車券の写真1枚）。台帳の行・人の写真の一覧は読まない。書かない
  - 道筋は trunk 関数に1つ足しただけ（関数・統合・許可・ロール・テーブル・GSI は増やさない）

**光と天気の知らせ（Pro）** ※2026-10-09 追加・**本番未反映**
`GET /user/light-forecast`——「行きたい場所」の公式スポット（`SPOT-<slug>`）の、今日から7日の
光の時刻（現地の時計）と見込み（朝焼け・夕焼け・夜景 × `high`/`mid`/`low`、天気
`clear`/`partlyCloudy`/`cloudy`/`rain`）。**Pro でなければ 403**、WeatherKit の鍵
（SSM パラメータ `/journey-photo/<stage>/weatherkit/key-id`・`private-key`）が無ければ **503**。
応答の形は `api-user/src/lightForecast.ts` の注記。応答の `attribution`（Apple Weather）は
画面に出すこと（Apple の求め）。前の晩の知らせ（毎日 20:00 日本時間）を受け取るかは
`PUT /user/profile` の `lightAlert`（真偽・既定 `true`）

**外部サービスの代理**
`GET /music/search`（Apple Music）/ `GET /geocode/search`・`GET /geocode/reverse`
（Nominatim。**1秒間隔・30日の控え**——規約なので、別プロジェクトから
Nominatim を直に叩かずここを通すこと）

**絞った公開範囲**
`GET /feed/restricted`

公開範囲を絞った写真（`audience` が `followers`・`closeFriends`）には、未認証の
`GET /photos/{id}/like`・`GET /photos/{id}/comments` が **404** を返す（閲覧者が
分からないため）。ログイン中に見せてよい相手（本人・フォロワー・親しい友達）が読む口:

- コメント … `GET /user/comments/{id}`（応答は未認証の口と同じ `{ items, count }`）
- いいね数 … `GET /user/likes/{id}` の `count`

`GET /user/likes/{id}` の応答（`Cache-Control: private, no-store`）:

```jsonc
{ "liked": true, "count": 4 }  // count は写真を見てよい相手のときだけ
{ "liked": true }              // 見せない相手・下書き・ストーリー・無い写真・数を読めなかった
```

- `liked` … 自分のいいねの印が在るか。**写真が見えなくても返す**（本人が解除の導線を出すのに要る）
- `count` … いいね数（0以上の整数）。**無いときは数を表示しない**（0 と読まない）。
  見せない相手でも 404 にはしない（`liked` を返すため）
- `DELETE /photos/{id}/like` も、見せない相手には数を返さず 404

### 運営が非公開にした写真（`hiddenByAdmin`・2026-12-30）

- 管理者がほかの人の写真に `published: false` を送ると `hiddenByAdmin: true` が付き、`published: true` で消える。
  **もう非公開の写真に `published: false` をもう一度送ると、公開に戻さずに印だけ付く**（前に隠した写真用）
- 印がある間、投稿した人が `PUT /photos/{id}` で公開する・公開範囲を広げる、`POST /upload/save`（ユーザーAPI）で公開として送り直すと
  **403** `{ "error": "運営が非公開にしました。お問い合わせください", "code": "HIDDEN_BY_ADMIN" }`。
  題や説明の直し（非公開のまま）と削除はできる
- 欄が出るのは `GET /user/photos`（本人）と `GET /admin/photos` だけ。任意の欄で、無ければ印なし。
  管理の一覧では、`published: false` で欄が無い写真は、本人の非公開・下書きか、印が無かった頃に運営が隠したもの

### 公開写真のページ（`GET /feed`）

`api-user/src/feed.ts`。`photos.json` と同じ項目の写真を、**新しい順に決まった枚数ずつ**返す。

    GET /feed?limit=30&cursor=<前の応答の nextCursor>

| クエリ | 意味 |
|---|---|
| `limit` | 1〜60。省くと 30、60 を超えたら 60 に丸める。数でない・0 以下は **400** |
| `cursor` | 前の応答の `nextCursor` をそのまま。**中身を読まない・作らない**（不透明な文字列）。壊れた・書き換えた値は **400** |

    200 { "items": Photo[], "nextCursor": string | null }

- `nextCursor` が `null` なら終わり。**`items` が `limit` より少なくても `nextCursor` があれば続きがある**
  （ふるいで落ちる行が続いたとき、1回で読む上限で打ち切って続きを回す）。`items` が空で `nextCursor` だけ返ることもある
- 返すのは公開中の写真だけ（非公開・ストーリー・公開範囲を絞った写真は出ない）。表示名は**いまの名前**
- 失敗は `{ "error": "<日本語の一文>" }`（400: `limit が不正です` / `cursor が不正です`、500: `取得に失敗しました`）
- 索引 `publicFeed-createdAt-index` を読む。**本番にこの索引が無いあいだは 500 になる**（2026-09-16 の診断では本番に無かった）
- カーソルの形は正しくても DynamoDB がキーとして受け付けなかった（`ValidationException`）ときは **400** `cursor が不正です`
- ロールは専用の `PublicFeedRole`（ログ・この索引の Query・users テーブルの GetItem だけ）。共有の `PublicReadRole` には索引の権限を足さない
- 🔴 **本番に出す前に確かめること**（どちらかが欠けると、500 になるか、公開写真が一覧から黙って抜ける）:
  1. 索引 `publicFeed-createdAt-index` が **ACTIVE** であること（作成中・無いあいだは 500）
  2. `scripts/add-public-feed-index.js` の**ドライラン**で「**印が必要な公開写真 0 件**」「**createdAt を持たない公開写真 0 件**」と出ること
     （印 `publicFeed` が無い行・`createdAt` が無い行は索引に載らず、`/feed` に出てこない）

---

## 6. 写真の型

`lib/data/photos.ts` の `Photo`。API が返す JSON もこの形。

```ts
type Photo = {
    id: string;
    src: string;                  // 表紙（≤1600px WebP）
    srcAvif?: string;             // 同 AVIF
    thumbSrc?: string;            // 一覧用 512px WebP
    thumbAvif?: string;           // 同 AVIF
    thumbSm?: string;             // 256px WebP
    thumbSmAvif?: string;         // 同 AVIF
    width?: number; height?: number; aspectRatio?: number;
    dominantColor?: string;       // "#rrggbb"
    blurDataURL?: string;         // data:image/webp;base64,...（20px）

    title?: string | { ja?: string; en?: string };
    alt?: string | { ja?: string; en?: string };
    description?: string | { ja?: string[]; en?: string[] };   // 段落の配列
    category?: string;            // スラッグ（landscape / architecture / nature / …）
    tags?: string[];
    location?: string;
    coords?: { lat: number; lng: number };
    geoApprox?: boolean;          // 地名から引いた「おおよその位置」
    spotId?: string;              // 撮影スポット台帳への参照（人が確認した紐付けだけ）
    inspiredBy?: string;          // 「この写真を見て撮影」の元の写真の ID（ID だけ。今も見られるかは
                                  //  読む側が確かめる・`docs/inspired-by.md`）
    date?: string;                // "YYYY-MM-DD" か壁時計の "YYYY-MM-DDTHH:mm:ss"
    exif?: { camera?: string; lens?: string; aperture?: string; ... };

    extraImages?: PhotoImage[];   // 2枚目以降（表紙は src のまま）
    focalPoint?: { x: number; y: number };
    song?: { title: string; artist?: string; artwork?: string; previewUrl: string; trackUrl?: string };
    songYoutubeUrl?: string;

    published?: boolean;          // **未指定は公開**（`!== false` で判定する）
    featured?: boolean;           // 運営が選んだ「おすすめ」。管理APIだけが書く
    featuredAt?: string;          // おすすめを付けた時刻（ISO）。管理APIが付けた回だけ書き、外すと消す
    audience?: string;            // 空でなければ「絞った写真」
    userId?: string;
    likes?: number; commentCount?: number;
    createdAt?: string; updatedAt?: string;
};
```

⚠️ **`published` は「未指定＝公開」。** `p.published !== false` で判定する
（`=== true` にすると古い行が全部消える）。

⚠️ **派生（`thumbSrc` / `srcAvif` …）は無いことがある。** ビルドが後から埋める
ので、上げた直後は `src` だけ。**読む側は必ず落とし先を持つこと**。

⚠️ **日時は2つの形が混ざる。** `date` は `YYYY-MM-DD` か**ゾーン無しの壁時計**
（EXIF 由来）。`new Date()` に渡すと**閲覧者のタイムゾーンで解釈が変わって
並びが入れ替わる**——文字列のまま比べる（`lib/utils/photoOrder.ts`）。

---

## 7. 写真を上げる（3段）

```ts
// 1) 署名付き URL をもらう
const r1 = await userFetch("/upload/presigned-url", {
    method: "POST",
    body: JSON.stringify({
        fileName: file.name,
        fileType: file.type,     // 画像: image/jpeg | image/png | image/webp
                                 //       | image/avif | image/gif | image/heic | image/heif
                                 // 動画: video/mp4 | video/webm | video/quicktime
                                 //   （この口は動画も通す。用途はストーリー。
                                 //    アバターの presign だけは画像のみ）
        fileSize: file.size,     // **必須**。署名に含まれるので、1バイトでも違うと 403
    }),
});
const { presignedUrl, key, publicUrl, photoId, contentType } = await r1.json();
// ⚠️ この `photoId` は**鍵を組むための採番（uuid v4）で、保存される写真の id ではない**。
//    保存側は `id = uuidv5(key)`（`uploadPolicy.ts` の `idFromUploadKey`）。
//    写真の id が要るなら 3) の応答 `photo.id` を使う。

// 2) S3 へ直接 PUT（**この1本だけ API Gateway を通らない**）
await fetch(presignedUrl, {
    method: "PUT",
    body: file,
    headers: { "Content-Type": contentType },   // 署名した種別と同じものを送る
});

// 3) 行を保存
const r3 = await userFetch("/upload/save", {
    method: "POST",
    body: JSON.stringify({
        key, publicUrl,
        title, description, location, category, tags,
        exif, coords, dominantColor, thumbUrl, blurDataURL,
        published: true,          // false で下書き
        albumId,                  // 共同アルバムへ入れるとき
    }),
});
const { success, photo } = await r3.json();
```

🔴 **署名は `Content-Length` と `Content-Type` まで縛っている。**
申告した長さちょうど・申告した種別でしか PUT できない（`0b7c1c8` / `738bef3`）。
**staging で1枚通してから本番へ**。

🔴 **PUT の前にキーを控える。** 保存に失敗したときに `DELETE /upload/discard`
で実体を捨てないと、**どの行からも辿れない孤児**が S3 に残る
（掃除する経路が無い）。

🔴 **位置情報は上げる前に落とす。** このリポジトリは画面側で EXIF を除去して
いる（`lib/utils/image.ts` / `lib/utils/video.ts`）。**向きの情報（Orientation）
だけは残す**——一緒に消すと縦の写真が横倒しで公開される（`49ab6d2c`）。

🔴 **再送は冪等。** 保存される id は **key から uuid v5 で導く**ので、同じ key で
2回 `save` しても写真は1枚（2回目は保存済みの行を返す）。
**鍵に書いてある UUID をそのまま id にはしない**——鍵が presign されたものか
誰も確かめていないので、それだと写真の id を選び放題になる。

---

## 8. エラーと上限

### エラーの形

```json
{ "error": "アップロード上限（1000枚）に達しています" }
```

**日本語の一文が入っている。** 画面にそのまま出してよい。例外は
**API Gateway が返す 401**（英語の定型）で、そこだけ置き換える。

| 状態 | 意味 |
|---|---|
| 400 | 入力が不正（理由は `error` に日本語で入る） |
| 401 | トークンが無い・期限切れ |
| 403 | 権限が無い |
| 404 | 無い。**他人のものにも 404 を返す**（実在を教えないため） |
| 409 | 既にある／使用中 |
| 500 | サーバー側の失敗 |

### 主な上限（コードから抜いた実値）

| | 値 | 出どころ |
|---|---|---|
| 1人の写真 | **1000枚** | `photoLimit.ts` |
| 1ファイル | **50MB** | `upload.ts` |
| 1投稿の追加画像 | 9枚 | `photoImages.ts` |
| コメント | 1枚に200件・1件500文字 | `comments.ts` |
| コメント（1日） | 1人 100件（自分の写真へは 300件まで）。消しても数は戻らない。429 `dailyLimit`。日の区切りは日本の0時 | `dayUse.ts` |
| 写真・動画を送る口（1日） | 1人 2,000回・合計 5GB（管理者は対象外）。429 `dailyLimit`。行は `dayuse#<uid>` の1人1行 | `dayUse.ts` |
| ストーリー | 24時間に20本 | `stories.ts` |
| ストーリーの文字 | 5つ・1つ200文字 | `storyText.ts` |
| ストーリーの返信 | 200件 | `storyReplies.ts` |
| DM | 会話1つ 200通・約40KB／1人200会話＋受け取るリクエスト50／リクエスト 承認まで3通／1日 新規20人・送信300通／1通 500文字／通報の写し 直近20通 | `dm.ts`・`dmInbox.ts` |
| 通知 | 50件（古いものから押し出す） | `notify.ts` |
| フォロー中の一覧 | 2000人 | `follow.ts` |
| ブロック | 500人 | `block.ts` |
| 親しい友達 | 200人 | `closeFriends.ts` |
| 行きたい場所 | 500件（届いたら新しく足すのを 409 で断る。古い方は落とさない） | `savedSpots.ts` |
| 旅行プラン | 50件・60日・1日20項目 | `tripPlans.ts` |
| 共同アルバム | 1人50個・1つ50人・500枚 | `invite.ts` |
| ハイライト | 20個・1つ100本 | `highlights.ts` |
| 旅のトランク | 手持ち 無料30・Pro150／貼る1200／1日3件／作り直し 月3回／指紋の台帳3000／硬貨99枚／交換はかけら5つ／ピン3・ワッペン2 | `trunk.ts` |
| プロフィールの曲 | 5曲 | `userProfile.ts` |
| 招待リンクの期限 | 30日 | `invite.ts` |

### 踏みやすいところ

- **Lambda の同時実行がアカウント全体で 10。** 予約は1つも取れない。
  重い並列呼び出しをすると**サイト全体が詰まる**
- **`GET /photos` はテーブルを全走査**して、同じ Lambda インスタンス内で
  10秒だけ使い回す。連打しない
- **`/geocode/*` は 1リクエスト/秒**（Nominatim の規約）。実時間で待つので、
  連続で叩くと1回ごとに1秒かかる
- **一覧の書き込みは楽観ロック**（`rev` を条件に Put → 競合したら読み直す）。
  同じ利用者の一覧を並行で書くと1回やり直しが入る

---

## 9. 関連ファイル

| | |
|---|---|
| 口の定義・認証・IAM | `api-user/serverless.yml` / `api/serverless.yml` |
| 実装 | `api-user/src/*.ts` / `api/src/*.ts` |
| 画面側の呼び出し | `lib/utils/api.ts` |
| 認証 | `lib/auth/cognito.ts` / `lib/auth/session.ts` |
| 写真の型 | `lib/data/photos.ts` |
| 並び順 | `lib/utils/photoOrder.ts` |
| 画像URLの正規化 | `lib/utils/seo.ts` の `publicImageUrl` |
| 環境ごとの値の取り出し方 | `CLAUDE.md` の「環境ごとの値の取り出し方」 |
