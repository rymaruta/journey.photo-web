/**
 * deploy-static-site.js
 *
 * Deploys the Next.js static export (out/) to an S3 bucket using AWS SDK v3.
 * Usage: node scripts/deploy-static-site.js --bucket <bucket-name>
 *
 * After upload, invalidates the CloudFront distribution (if CLOUDFRONT_DISTRIBUTION_ID is set).
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const https = require("https");

// .env.local から AWS 認証情報を読み込む
const envLocalPath = path.resolve(__dirname, "../.env.local");
if (fs.existsSync(envLocalPath)) {
    for (const line of fs.readFileSync(envLocalPath, "utf8").split("\n")) {
        const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
        if (m) process.env[m[1]] ??= m[2].replace(/^["']|["']$/g, "");
    }
}
const { S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } = require("@aws-sdk/client-s3");
const { CloudFrontClient, CreateInvalidationCommand } = require("@aws-sdk/client-cloudfront");
const { submitIndexNow } = require("./lib/indexnow.js");
const { lookup: mimeLookup } = require("mime-types");

// Parse --bucket argument（バリデーションは直接実行時のみ。テストからの
// require では判定関数だけを使うため process.exit しない）
const args = process.argv.slice(2);
const bucketIndex = args.indexOf("--bucket");
const bucket = bucketIndex !== -1 ? args[bucketIndex + 1] : undefined;
const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "out");

/**
 * デプロイのたびにエッジから追い出すパスを、実際に上げたファイルから決める。
 *
 * 以前は "/*" だった。写真も同じディストリビューションから配信していて
 * （src の多くが https://journey-photo.com/uploads/...）、しかも
 * max-age=31536000 を付けているのに、push と1日4回の定期ビルドのたびに
 * 全写真をパージしていた。各エッジで最初に見た人が毎回フル解像度の
 * JPEG を取り直すことになり、長いキャッシュ期間が意味を成していなかった。
 *
 * 対象は `isInvalidatable`（**`max-age` で配るもの**＝favicon・アイコン・images/・app/data の JSON
 * のような固定名の資産）。**no-cache で配る HTML・txt・sitemap・photos.json・feed は消さない**
 * （2026-11-06: MinTTL 1 秒の配信で古いのが残るのは最大 1 秒。毎デプロイ 245 パスを消して課金されていた）。
 * /_next/static/ 配下は内容ハッシュ付きなので無効化は要らない。
 *
 * CloudFront のワイルドカードは末尾にしか置けないため、入れ子のページは
 * 「/photo/*」のようにディレクトリ単位へまとめる（課金もパス数単位なので
 * 1ページずつ並べるより安く、上限にも当たらない）。
 */
function invalidationPathsFor(keys) {
    const wildcards = new Set();
    const exact = new Set();

    /** 実パスを足す（拡張子なしのURLでも配信されるので両方消す） */
    const addExact = (k) => {
        if (k === "index.html") {
            exact.add("/"); // ルートは index.html の配信URL
            return;
        }
        exact.add(`/${k}`);
        if (k.endsWith(".html")) exact.add(`/${k.slice(0, -".html".length)}`);
    };

    // 対象を先頭ディレクトリごとにまとめる
    const byDir = new Map();
    for (const key of keys) {
        const k = key.split(path.sep).join("/");
        if (!isInvalidatable(k)) continue;
        const slash = k.indexOf("/");
        if (slash === -1) {
            addExact(k); // 直下のファイルはそのまま
            continue;
        }
        const dir = k.slice(0, slash);
        if (!byDir.has(dir)) byDir.set(dir, []);
        byDir.get(dir).push(k);
    }

    // ページ数の多いディレクトリからワイルドカードに割り当てる。
    // ワイルドカードには実行中の本数に上限があるので、枠は「効く順」に使う。
    // 枠に入らなかったディレクトリは実パスで消す（実パスは1リクエスト3,000本まで）。
    const dirs = [...byDir.entries()].sort((a, b) => b[1].length - a[1].length);
    for (const [dir, files] of dirs) {
        // HTML は拡張子あり・なしの2パスが必要。2ページ以上なら
        // ディレクトリのワイルドカード1本の方が無料枠を節約できる。
        // 画像などの固定名アセットは広く消さず、従来の閾値を維持する。
        const htmlOnly = files.every((key) => key.endsWith(".html"));
        const worthWildcard = (htmlOnly ? files.length >= 2 : files.length > WILDCARD_MIN_FILES)
            && wildcards.size < MAX_WILDCARD_PATHS;
        if (worthWildcard) wildcards.add(`/${dir}/*`);
        else files.forEach(addExact);
    }

    const out = [...wildcards, ...exact].sort();

    // 写真を巻き込んでいないことを必ず確かめる。ここを間違えると、
    // デプロイのたびに全写真がエッジから消えて遅くなる。
    //
    // 以前はこの検査の**後ろ**に「ワイルドカードが多すぎたら "/*" にする」
    // という逃げ道があり、検査を素通りしていた。しかも generateBuildId が
    // コミットごとに変わる＝全HTMLが変わるので、**実際のデプロイでは毎回**
    // その逃げ道に落ちていた（out/ の実データで確認: ワイルドカード12個 > 上限10）。
    // つまり「写真がエッジから消える問題を直した」はずが、直っていなかった。
    // 逃げ道は塞ぐ。多すぎる分は実パスに落とす。
    if (out.some((p) => p === "/*" || p.startsWith("/uploads"))) {
        throw new Error(`[deploy] 無効化パスが /uploads/ を巻き込みます: ${out.join(" ")}`);
    }
    return out;
}

// CloudFront の制限。実行中のワイルドカード無効化は15本まで
// （25本を1リクエストで投げて実際に弾かれた）。直前のデプロイ分がまだ
// 動いていることもあるので、サイトの実際のディレクトリ数(12前後)に対して
// ぎりぎりにならない範囲で余裕を残す。
const MAX_WILDCARD_PATHS = 12;
// これ以下のページ数ならワイルドカードを使わず実パスで消す
const WILDCARD_MIN_FILES = 5;
// 1回の無効化リクエストに入れられるパス数の上限
const MAX_PATHS_PER_REQUEST = 3000;

/**
 * 今回のビルドで中身が変わったファイルだけを返す。
 *
 * 定期ビルド（1日4回）の多くは前回とまったく同じ出力になる。それでも毎回
 * 無効化していたので、無効化のパス数（＝課金単位）を無駄に使い、
 * "/*" だった頃は写真まで巻き添えでエッジから消していた。
 *
 * S3 の ETag は単一パートのアップロードなら中身の MD5。ここで上げている
 * ファイルはどれも小さく単一パートなので、そのまま比較できる。
 */
function changedKeys(localFiles, remoteObjects) {
    const remote = new Map(remoteObjects.map((o) => [o.key, (o.etag ?? "").replace(/"/g, "")]));
    const changed = [];
    for (const file of localFiles) {
        const key = file.split(path.sep).join("/");
        // 無効化の対象だけ（`isInvalidatable`）。/_next/static は内容ハッシュ付きなので
        // 名前が変われば別物になり、無効化は要らない
        if (!isInvalidatable(key)) continue;
        if (remote.get(key) !== fileMd5(file)) changed.push(file);
    }
    return changed;
}

/** out/ の中のファイルの MD5（16進）。書くかどうかの判定と無効化の判定で2回読まないよう控える */
const md5Cache = new Map();
function fileMd5(file) {
    let md5 = md5Cache.get(file);
    if (md5 === undefined) {
        md5 = crypto.createHash("md5").update(fs.readFileSync(path.join(outDir, file))).digest("hex");
        md5Cache.set(file, md5);
    }
    return md5;
}

if (require.main === module) {
    if (!bucket) {
        console.error("Usage: node scripts/deploy-static-site.js --bucket <bucket-name>");
        process.exit(1);
    }
    if (!fs.existsSync(outDir)) {
        console.error(`ERROR: out/ directory not found. Run 'npm run build' first.`);
        process.exit(1);
    }
}

// photos.json を out/ にコピー（Lambda が S3 から読む用）。
// **main() から呼ぶ。** 以前はモジュールのトップレベルにあり、テストが
// このファイルを require しただけで out/app/data/ に書き込んでいた
// （収集・検証より前に走る副作用でもあった）。
function copyPhotosJsonIntoOut() {
    const photosJsonSrc = path.join(root, "app", "data", "photos.json");
    const photosJsonDest = path.join(outDir, "app", "data", "photos.json");
    if (fs.existsSync(photosJsonSrc)) {
        fs.mkdirSync(path.dirname(photosJsonDest), { recursive: true });
        fs.copyFileSync(photosJsonSrc, photosJsonDest);
        console.log(`[deploy] Copied app/data/photos.json → out/app/data/`);
    }
}

/**
 * **アプリのリンクの宣言（AASA）**（2026-11-18・札 rymaruta/journey.photo-ios#545 の段2「Web に来た人をアプリへつなぐ」）。
 * `public/.well-known/apple-app-site-association`。iOS はこれを読んで、journey-photo.com のリンクをアプリで開く。
 *
 * Apple の決まり: `https://<ドメイン>/.well-known/apple-app-site-association` が**リダイレクト無しの 200**、
 * 中身は JSON（`Content-Type: application/json`）。
 *
 * 🔴 **同じ中身を `.html` の鍵にも置く。** 本番の CloudFront の viewer-request（Lambda@Edge
 * `photo-gallery-ogp-viewer-request`・このリポジトリには無い）は「拡張子の無いパス → `.html` を付ける」ので、
 * `/.well-known/apple-app-site-association` は S3 の `.well-known/apple-app-site-association.html` を読みに行く
 * （2026-11-18 に関数の中身を読んで確かめた: `if (!/\.[a-zA-Z0-9]+$/.test(uri)) request.uri = uri + ".html"`）。
 * 関数を変えずに済むよう、その鍵にも同じ JSON を置き、**どちらも `application/json` で上げる**（`contentTypeFor`）。
 * 素の鍵は、関数を直した日のため（そのとき `.html` の写しを消せばよい）
 */
const AASA_KEY = ".well-known/apple-app-site-association";
const AASA_EDGE_KEY = `${AASA_KEY}.html`;

function copyAasaForEdgeRewrite() {
    const src = path.join(outDir, AASA_KEY);
    if (!fs.existsSync(src)) {
        // public/ にあるのに out/ に無い＝ビルドが写していない。黙って出すと 404 のまま気付かない
        throw new Error(`[deploy] out/${AASA_KEY} がありません（public/.well-known/ が書き出されていない）`);
    }
    fs.copyFileSync(src, path.join(outDir, AASA_EDGE_KEY));
    console.log(`[deploy] Copied ${AASA_KEY} → ${AASA_EDGE_KEY}（CloudFront の .html の書き換えのため）`);
}

/** 上げるときの Content-Type。AASA は拡張子が無い（`.html` の写しもある）ので JSON と名指しする */
function contentTypeFor(key) {
    if (key === AASA_KEY || key === AASA_EDGE_KEY) return "application/json";
    return mimeLookup(key) || "application/octet-stream";
}

const region = "ap-northeast-1";

/**
 * **同時に書く数**（2026-11-24・札 journey.photo-ios#718・#638）。
 *
 * 共通の JS（全部の頁が読むチャンク）が変わると、どの頁の HTML・txt にもそのチャンクの名前とビルドIDが入っているので、
 * 約 5.4 万件（頁 約 5,800 × .html・.txt・`__next.*.txt` 約 9 件）が本当に「中身が変わった」になり、全部を書くしかない。
 * 以前は 12 本で、1 秒あたり約 58 件。2026-11-23 の本番（run 45269456903）は 54,093 件を書く途中、14 分 40 秒で
 * ジョブの上限 45 分に当たって止まった（その前に試験・ビルド・スモークで約 29 分）。
 *
 *  - **素材（`_next/static`・images）は 12 本のまま。** 一斉に書いて S3 が 503(SlowDown) を返した最中に CloudFront が
 *    チャンクの 5xx を持つと、Safari が水和できない（`runPool` の注記）。素材は中身が変わった数件しか書かないので遅くない
 *  - **HTML・txt は 64 本。** no-cache で配る（エッジに残るのは最大 1 秒）ので 5xx を長く持たれる心配が無い。
 *    S3 の書き込みの上限は接頭辞ごとに 1 秒 3,500 件で、64 本でも届かない。混んだときの 503 は SDK が待って書き直す（下の `maxAttempts`）
 *  - 接続は使い回し（keepAlive）、口の数（maxSockets）は同時に書く数より多くする。足りないと口の空き待ちで並列が効かない
 */
const ASSET_CONCURRENCY = 12;
const HTML_CONCURRENCY = 64;
const S3_MAX_SOCKETS = 96;

const s3 = new S3Client({
    region,
    // 503(SlowDown)・通信の切れは、SDK が間を空けて書き直す（既定の 3 回では、混んだ時に1件の失敗でデプロイが止まる）
    maxAttempts: 8,
    requestHandler: { httpsAgent: new https.Agent({ keepAlive: true, maxSockets: S3_MAX_SOCKETS }) },
});
const cf = new CloudFrontClient({ region });

/**
 * 画面を切り替える前の「先読み」だけが読むファイル（`<頁>/__next.*.txt`・1頁に 7〜10 個）。**上げない**（2027-01-02・S3 の書き込みの料金）。
 * 公開の頁の `<Link>` は先読みを全部切ってあり（`app/__tests__/linkPrefetch.test.ts`）、切り替えは `<頁>.txt` を読む。
 * 先読みが残るログイン後の画面では 404 になり、Next は先読みをやめて押したときに `<頁>.txt` を読む
 */
function isSegmentPrefetchFile(filePath) {
    return /(^|[\\/])__next\.[^\\/]*\.txt$/.test(filePath);
}

/** Recursively collect all files under a directory, returning relative paths. */
function collectFiles(dir, base = dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            files.push(...collectFiles(full, base));
        } else {
            files.push(path.relative(base, full));
        }
    }
    return files;
}

/**
 * 素材を「画像（`images/` の下）」と「残り」に分ける。画像を先に上げ終えてから残りを上げるため
 * （アプリ向けの JSON の `thumbUrl` が、まだ無い JPEG を指さない）
 */
function splitImagesFirst(files) {
    const images = [];
    const rest = [];
    for (const f of files) (f.split(/[\\/]/)[0] === "images" ? images : rest).push(f);
    return { images, rest };
}

function isHtmlOrTxt(filePath) {
    return filePath.endsWith(".html") || filePath.endsWith(".txt");
}

/** サイトの CSS の置き場（`public/styles/site.css`・`lib/utils/siteCss.ts` の `SITE_CSS_PATH`） */
const SITE_CSS_KEY = "styles/site.css";

// ハッシュ名でないため内容が変わりうるファイル。ブラウザに長期キャッシュさせない。
// （sw.js が immutable だと Service Worker の更新が届かなくなる）
// サイトマップは写真を追加するたびに変わるため、immutable だと検索エンジンに
// 更新が届かなくなる。robots.txt は .txt なので isHtmlOrTxt 側でカバー済み。
const NO_CACHE_KEYS = new Set([
    "sw.js",
    "manifest.webmanifest",
    "app/data/photos.json",
    // 地図の印（`lib/utils/mapPins.ts`）。`/map` の HTML（`no-cache`）と数を揃え、下書きに戻した場所の印を残さない（2026-12-28）
    "app/data/map-pins.json",
    "sitemap.xml",
    "sitemap-images.xml",
    // フィードも写真を追加するたびに変わる。入れないと 1時間 `max-age` で配られる
    // （この一覧は no-cache で配る＝`isRevalidatedEachTime`。2026-11-06 から、これらは無効化しない）
    "feed.xml",
    // サイトの CSS（名前を変えない・2026-11-29 判断・`scripts/build-site-css.js`）。HTML と同じく開くたびに確かめさせる
    SITE_CSS_KEY,
]);

// 2026-11-09: サイトマップは種類別に分けた（`sitemap.xml` は索引、中身は `sitemap-<種類>.xml`・`lib/server/sitemap.ts`）。
// 種類を足しても配るキャッシュの扱いを忘れないよう、名前の形で見る（固定の一覧にすると、足したファイルだけ
// `max-age=3600` で配られ、さらに毎デプロイ CloudFront の無効化の対象になる）
const SITEMAP_KEY = /^sitemap(-[a-z]+)?\.xml$/;

/** 毎回たしかめさせて配るか（`no-cache`・`cacheControlFor`。アップロードの Cache-Control と、無効化の要否が同じ判定を使う） */
function isRevalidatedEachTime(key) {
    return isHtmlOrTxt(key) || NO_CACHE_KEYS.has(key) || SITEMAP_KEY.test(key);
}

/**
 * 差し替えたときに CloudFront から消す必要があるか。
 *
 * - HTML/txt と `NO_CACHE_KEYS` は `no-cache` で配るが、エッジには最大 minTTL の間残る
 * - **固定名の資産**（`favicon.ico`・`icon-*.png`・`images/*`）は `max-age=3600` で
 *   配るので、差し替えても**最大1時間エッジに古いものが残る**。以前はここが
 *   無効化の対象に入っておらず、アイコンを差し替えた直後に `/favicon.ico` を
 *   開いても前の絵が出た（owner が実際に踏んだ）。名前が変わらないものは
 *   消さないと届かない
 * - `/_next/static/**` は内容ハッシュ付き＝名前が変われば別物なので要らない
 */
function isInvalidatable(key) {
    if (key.startsWith("_next/")) return false;
    // **毎回たしかめさせて配るもの（`isRevalidatedEachTime`）は消さない**（2026-11-06・AWS の予算の通知を受けて）。
    // 実測: HTML は `Cache-Control: no-cache, no-store, must-revalidate`（2026-11-11 から `no-cache`）で配り、配信は
    // Managed-CachingOptimized（MinTTL 1 秒）。本番に2回続けて取ると 2 回目は `RefreshHit`（元に確かめ直す）で、
    // **古い HTML が残るのは最大 1 秒**。それなのにデプロイのたびに全ページ（約 245 パス）を消していて、
    // 月 1,000 パスの無料枠を約 4 回で使い切り、あとは 1 パス 0.005 ドル（今月 11/1〜11/6 で 4,167 パス・15.8 ドル）。
    // 消す意味があるのは、`max-age=3600` で配る固定名の資産（favicon・アイコン・images/ ・app/data の JSON など）だけ
    // **サイトの CSS は `no-cache` でも、変わった回だけ消す**（2026-11-29 判断）。全頁が同じ1枚を読むので、エッジに古いのが
    // 残ると全頁の見た目に効く。変わるのは class を足した回だけで、消すのは1パス（月 1,000 パスの無料枠の中）
    if (key === SITE_CSS_KEY) return true;
    if (isRevalidatedEachTime(key)) return false;
    return true;
}

/**
 * 配るときの `Cache-Control`。
 *
 * **HTML・txt・サイトマップ・photos.json・sw.js は `no-cache`（毎回たしかめる・2026-11-11 札 journey.photo-ios#527）。**
 * 以前は `no-cache, no-store, must-revalidate` だった。`no-store` があると Chrome は**戻る・進むの即時表示
 * （bfcache）にページを入れない**（CDP の `Page.backForwardCacheNotUsed` が本番の撮影スポットの頁で
 * `MainResourceHasCacheControlNoStore` と `JsNetworkRequestReceivedCacheControlNoStoreResource` を返した。
 * `no-cache` だけの頁ではこの2つが消える）。さらに毎回まるごと落とし直す（ETag での 304 が使えない）。
 * `no-cache` は「控えてよいが、使う前に必ず配信元にたしかめる」なので、**古い HTML を出さないのは今までと同じ**
 * （ブラウザは毎回 If-None-Match を送り、変わっていなければ 304 で中身を送らない）。
 * CloudFront は `no-store` でも `no-cache` でも最小 TTL（1 秒）だけ持つので、エッジの振る舞い・無効化（しない）・費用は変わらない
 */
function cacheControlFor(key) {
    return isRevalidatedEachTime(key)
        ? "no-cache"
        : key.startsWith("_next/")
            ? "public, max-age=31536000, immutable"
            : "public, max-age=3600";
}

/**
 * S3 に書くときに付ける値（中身以外の全部）。**PutObject に渡す付け方は必ずここで決める。**
 * 書くかどうかの判定（`planUploads`）が、この戻り値をまるごと比べるため。
 * ここ以外で値を足すと、付け方を変えても中身が同じファイルが書き直されず、古い付け方のまま残る。
 */
function putParamsFor(key) {
    return {
        ContentType: contentTypeFor(key),
        // 長いキャッシュを許すのは内容ハッシュ付きのものだけ（_next/static/**）。
        //
        // 以前は「HTML でなければ1年 immutable」だったので、public/ にある
        // 固定名のファイル（favicon.ico・icon-512.png・images/*）まで
        // 1年 immutable で配っていた。差し替えても、既に取得した人の
        // ブラウザは再検証すらしないので新しいものが永久に届かない
        // （ホーム画面に追加した PWA のアイコンが変わらない）。
        // しかも無効化の対象からも外していたので、直す手段が無かった。
        CacheControl: cacheControlFor(key),
    };
}

/** 付け方の指紋（`putParamsFor` の戻り値を、項目名の順にそろえて文字にしたもの） */
function putParamsFingerprint(params) {
    return JSON.stringify(Object.keys(params).sort().map((k) => [k, params[k]]));
}

async function uploadFile(filePath) {
    const fullPath = path.join(outDir, filePath);
    const key = filePath.split(path.sep).join("/"); // S3 uses forward slashes
    const body = fs.readFileSync(fullPath);
    await s3.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ...putParamsFor(key),
    }));
}

/**
 * どのファイルを S3 に書き、どれを飛ばすか（2026-11-18・S3 の書き込みの料金）。
 *
 * **以前は毎回、全部のファイル（2026-11-12 の本番で 10,683 + 42,961 件）を無条件に PutObject していた。**
 * S3 の11月の料金はほぼ全部が書き込みの回数（APN1-Requests-Tier1）で、日ごとの額は Deploy Site の回数に
 * 比例していた（1回 約 5.4 万件 × 0.0047 ドル/1000 ≒ 0.25 ドル）。中身が何も変わっていない回でも同じだった。
 * さらにバケットは版の管理（versioning）が有効なので、書き直すたびに古い版が残り、置き場も増えていた。
 *
 * **飛ばすのは、次の3つが全部そろうときだけ:**
 *   1. S3 に同じキーがある
 *   2. その ETag がローカルの MD5 と同じ（PutObject で上げた・SSE-S3 の物は ETag＝中身の MD5。
 *      `changedKeys` と同じ前提。マルチパートの ETag は `-` 付きで MD5 と一致しないので、必ず書く側に倒れる）
 *   3. **前回このスクリプトが書いたときの付け方（`putParamsFor` の指紋）が今と同じ**
 *
 * 3 の選び方: 付け方は ListObjectsV2 では返らない（HeadObject を全件に打つと 5 万件の読み取りと数分かかる）。
 * 「付け方の版」を人が上げる形は、上げ忘れると Content-Type・Cache-Control の直しが**黙って届かない**ので選ばない。
 * そこで、デプロイの最後に**キーごとの付け方の指紋を S3 の控え（`DEPLOY_STATE_KEY`）に書き**、次の回はそれと比べる。
 * `putParamsFor` を変えれば指紋が変わるので、変わったキーだけが**自動で**書き直される。
 * 控えが無い・読めない・壊れているときは、全部を書く（安全側）。
 * 逃げ道として、`DEPLOY_FULL_UPLOAD=1`（Deploy Site の手動実行の `fullUpload`）で全部を書き直せる。
 */
function planUploads(files, { remoteEtags, lastFingerprints, md5Of, force = false, sameContent = () => false }) {
    const upload = [];
    const skip = [];
    for (const file of files) {
        const key = file.split(path.sep).join("/");
        const remote = remoteEtags.get(key);
        const same = !force
            && remote !== undefined
            && (remote === md5Of(file) || sameContent(key, file))
            && lastFingerprints.get(key) === putParamsFingerprint(putParamsFor(key));
        (same ? skip : upload).push(file);
    }
    return { upload, skip };
}

/**
 * 頁の中身の指紋。**JS と CSS の名前とビルドIDの違いは数えない**（2027-01-02・S3 の書き込みの料金）。
 *
 * 写真が1枚増えると、全頁が読む JS（`lib/routes.ts` の写真の ID の一覧）の名前が変わり、見た目も中身も同じ 2.4 万件を
 * 書き直していた（2026-12 の投稿と削除のあとの反映 13 回のうち 10 回）。前の JS は `ASSET_GRACE_MS`（30 日）残るので、
 * 前の名前を指したままの頁は、そのまま動く（ビルドIDも前のままなので、新しい頁へ移るときは丸ごと読み直す＝混ざらない）。
 *
 * 🔴 `dataChunks`（写真の題や撮影地が入った JS・`photoDataChunks`）の名前だけは数える。数えないと、写真を JS から読む頁
 * （`/users`・`/map` など）が、消した写真の入った前の JS を指したまま残る
 */
function pageContentHash(text, buildId, dataChunks = new Set()) {
    const body = (buildId ? text.replaceAll(buildId, "").replaceAll(buildId.slice(0, 24), "") : text)
        .replace(/_next\/static\/[\w~./-]+/g, (m) => dataChunks.has(path.posix.basename(m)) ? m : "");
    return crypto.createHash("sha256").update(body).digest("base64url").slice(0, 16);
}

/** 写真のデータ（画像の URL）が入った JS と、そこへたどれる JS の名前 */
function photoDataChunks(jsFiles, photos) {
    const srcs = photos.map((p) => p.src).filter(Boolean);
    const found = new Set(jsFiles.filter(({ text }) => srcs.some((src) => text.includes(src))).map(({ name }) => name));
    for (let before = -1; before !== found.size;) {
        before = found.size;
        for (const { name, text } of jsFiles) if (!found.has(name) && [...found].some((n) => text.includes(n))) found.add(name);
    }
    return found;
}

function readPhotoDataChunks() {
    const dir = path.join(outDir, "_next", "static", "chunks");
    const js = collectFiles(dir).filter((f) => f.endsWith(".js"))
        .map((f) => ({ name: path.basename(f), text: fs.readFileSync(path.join(dir, f), "utf8") }));
    return photoDataChunks(js, JSON.parse(fs.readFileSync(path.join(outDir, "app", "data", "photos.json"), "utf8")));
}

/** 前の JS を指したままにしてよい日数。JS が消える 30 日より十分前に、全部を書き直す */
const KEEP_OLD_PAGES_MS = 14 * 24 * 60 * 60 * 1000;

/** `out/_next/static/<ビルドID>/` の名前。見つからなければ null（名前の違いも「変わった」に数えるだけ） */
function outBuildId() {
    const dir = path.join(outDir, "_next", "static");
    return fs.readdirSync(dir).find((d) => fs.existsSync(path.join(dir, d, "_buildManifest.js"))) ?? null;
}

/** S3 の一覧（`listS3Objects`）から「キー → ETag（引用符なし）」 */
function remoteEtagMap(remoteObjects) {
    return new Map(remoteObjects.map((o) => [o.key, (o.etag ?? "").replace(/"/g, "")]));
}

/**
 * デプロイの控え（S3 に置く）。中身は `{ version, fingerprints: {キー: 付け方の指紋}, staleSince: {キー: 時刻(ms)}, writes: { month, count }, content: {キー: 頁の中身の指紋}, keptSince: 時刻(ms), sha }` を gzip したもの。
 * - `content`: 投稿や削除のあとの反映で、中身の同じ頁を飛ばすのに使う（`pageContentHash`）。`keptSince` はその飛ばしを始めた時刻
 * - `sha`: 最後まで終わった反映のコミット。違うコミットの回では頁を飛ばさない（コードの直しを届かせる）
 * - `writes`: 今月このバケットに書いた数（`costGuard`）
 * - `fingerprints`: `planUploads` の 3 に使う
 * - `staleSince`: ビルドから外れた素材を**いつ外れたか**で猶予する（`classifyStaleObjects`）。
 *   書き直さないファイルは LastModified が古いままになるので、LastModified では「外れてからの日数」を測れない
 * 配信元から見えても困らない（公開しているファイルの名前と付け方だけ）。ビルドに無いが消さない（`SERVER_OWNED_KEYS`）
 */
const DEPLOY_STATE_KEY = "_deploy/state.json.gz";
const DEPLOY_STATE_VERSION = 1;

function encodeDeployState({ fingerprints, staleSince, writes, content = new Map(), keptSince, sha }) {
    return zlib.gzipSync(JSON.stringify({
        version: DEPLOY_STATE_VERSION,
        fingerprints: Object.fromEntries(fingerprints),
        staleSince: Object.fromEntries(staleSince),
        writes,
        content: Object.fromEntries(content),
        keptSince,
        sha,
    }));
}

/** 無いもの・版の違うものは空の控え（＝全部を書く・外れた素材は今から猶予）に倒す */
function decodeDeployState(buf) {
    const empty = { fingerprints: new Map(), staleSince: new Map(), writes: undefined, content: new Map(), keptSince: undefined, sha: undefined };
    if (!buf) return empty;
    try {
        const raw = JSON.parse(zlib.gunzipSync(buf).toString("utf8"));
        if (raw?.version !== DEPLOY_STATE_VERSION) return empty;
        return {
            fingerprints: new Map(Object.entries(raw.fingerprints ?? {})),
            staleSince: new Map(Object.entries(raw.staleSince ?? {}).filter(([, v]) => Number.isFinite(v))),
            writes: raw.writes,
            content: new Map(Object.entries(raw.content ?? {})),
            keptSince: raw.keptSince,
            sha: raw.sha,
        };
    } catch {
        return empty;
    }
}

/**
 * **S3 の書き込みの料金の止め金**（2027-01-02・owner「月30ドルを絶対に超えないようにして」）。
 *
 * 2026-12 の請求 48.86 ドルのうち 29.01 ドル（税別）が S3 の書き込みで、ほぼ全部がこの台本（161回・608万件）だった。
 * それ以外は月 約17ドル（税込）なので、ここを抑えれば 30 ドルに収まる。
 *  - 今月このバケットに書いた数が上限を超える回は、**書き始める前に**止める（サイトは前の版のまま動く）
 *  - AWS の今月の実績（`AWS_MONTH_SPEND`・Budgets の値で、数時間〜1日遅れる）が上限を超えているときも止める
 *  - 写真の削除や退会のあとの反映（repository_dispatch）は、消したものが残らないよう上限を広く取る
 *  - 書く数が少ない回は料金に響かないので、いつでも通す
 */
const USD_PER_WRITE = 0.0047 / 1000 * 1.1;
const SMALL_DEPLOY_WRITES = 1_000;
const WRITE_LIMITS = {
    prod: { code: 600_000, cleanup: 900_000 },
    other: { code: 200_000, cleanup: 300_000 },
};
const SPEND_LIMITS = { code: 25, cleanup: 28 };

/** 今月（UTC・AWS の請求の区切り）に書いた数。月が替わったら 0 から */
function monthWrites(writes, month) {
    return writes?.month === month && Number.isFinite(writes.count) ? writes.count : 0;
}

/** 止めるなら理由、進んでよければ null。`spend` は読めなければ NaN（書いた数だけで決める） */
function costGuard({ planned, written, spend, isProd, isCleanup, allowOver = false }) {
    if (allowOver || planned <= SMALL_DEPLOY_WRITES) return null;
    const kind = isCleanup ? "cleanup" : "code";
    const limit = WRITE_LIMITS[isProd ? "prod" : "other"][kind];
    const over = written + planned > limit
        ? `今月の S3 の書き込みが上限を超えます（済み ${written} 件 + 今回 ${planned} 件 > ${limit} 件）。`
        : spend + planned * USD_PER_WRITE > SPEND_LIMITS[kind]
            ? `AWS の今月の料金が上限を超えます（実績 ${spend} ドル + 今回 約${(planned * USD_PER_WRITE).toFixed(2)} ドル > ${SPEND_LIMITS[kind]} ドル）。`
            : null;
    return over && `[deploy] 料金の止め金: ${over}\n`
        + "  新しい頁は書いていません。サイトは前の版のまま動いています。\n"
        + "  owner の了解があれば、Deploy Site の手動実行で allowOverBudget を選ぶと反映できます。";
}

async function readDeployState() {
    try {
        const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: DEPLOY_STATE_KEY }));
        return decodeDeployState(Buffer.from(await res.Body.transformToByteArray()));
    } catch (e) {
        // 今月の書いた数が分からないまま進むと、止め金が外れる。無いとき（初回）だけ空で始める
        if (e?.name !== "NoSuchKey" && process.env.DEPLOY_ALLOW_OVER_BUDGET !== "1") {
            throw new Error(`[deploy] 控え（${DEPLOY_STATE_KEY}）を読めませんでした（${e?.name ?? e}）。何も書かずに止めます。もう一度実行してください。`);
        }
        return decodeDeployState(null);
    }
}

/** 控えを書く。失敗してもデプロイは止めない（次の回が多めに書くだけ・外れた素材を長めに残すだけで、壊れはしない） */
async function writeDeployState(state) {
    try {
        await s3.send(new PutObjectCommand({
            Bucket: bucket,
            Key: DEPLOY_STATE_KEY,
            Body: encodeDeployState(state),
            ContentType: "application/gzip",
            CacheControl: "no-store",
        }));
    } catch (e) {
        console.warn(`[deploy] 控え（${DEPLOY_STATE_KEY}）を書けませんでした（${e?.name ?? e}）。次の回は全部を書きます。`);
    }
}

async function listS3Objects() {
    const objects = [];
    let continuationToken;
    do {
        const res = await s3.send(new ListObjectsV2Command({
            Bucket: bucket,
            ContinuationToken: continuationToken,
        }));
        for (const obj of res.Contents ?? []) {
            // ETag は単一パートのアップロードなら中身の MD5。
            // 「今回のビルドで実際に変わったファイル」を見分けるのに使う。
            if (obj.Key) objects.push({ key: obj.Key, lastModified: obj.LastModified, etag: obj.ETag });
        }
        continuationToken = res.NextContinuationToken;
    } while (continuationToken);
    return objects;
}

// 旧アセットの削除猶予期間。
// キャッシュされた古い HTML（ブラウザ・アプリ内ブラウザ・CDNエッジ）は
// 旧ハッシュ名の JS/CSS を参照し続けるため、即削除するとその HTML を持つ
// 端末で JS が 404 になり「表示はされるが一切タップできない」状態になる。
// HTML は no-cache なので即削除してよいが、アセットは猶予期間だけ残す。
const ASSET_GRACE_MS = 30 * 24 * 60 * 60 * 1000; // 30日（コスト僅少・安全側に倒す）

/**
 * ビルドに無くなったら**猶予なしで消す**キーか。
 *
 * - HTML/txt（no-cache 配信・古いページが古いアセットを参照するだけ）
 * - **アプリ向けの撮影スポットの本文**（`app/data/spots/<slug>.json`・2026-09-27）。
 *   下書きに戻した場所の本文が30日配られ続けると、Web のページは消えたのに
 *   アプリ（圏外の控えの索引から取りに行く）だけ確かめていない文を出す。
 *   参照する古い HTML は無いので、猶予を置く理由が無い
 * - **今日の一問**（`app/data/quiz/<日付>.json`・2026-09-30）。同じ理由——下書きに戻した
 *   場所の名前と写真を、過ぎた日のファイルが30日配り続けない。読むのは「今日」だけ
 * - **数を増やした撮影スポットの置き場**（`app/data/spot-feed/`・2026-10-07）。割り直して
 *   無くなった区分に、下書きに戻した行の文と写真を残さない。アプリは索引の `shards` に
 *   載った区分しか読まない
 */
function deletesImmediately(key) {
    return isHtmlOrTxt(key) || key.startsWith("app/data/spots/") || key.startsWith("app/data/quiz/")
        || key.startsWith("app/data/spot-feed/");
}

// 削除対象の判定（純関数・テスト対象）。
// - 今回のビルドに含まれるキーは絶対に削除しない
// - ビルドに無い HTML/txt・スポットの本文は即削除（`deletesImmediately`）
// - ビルドに無いアセットは猶予期間内なら保持（古い HTML を持つ端末の 404 防止）
/**
 * **サーバーが書く置き場のファイル**（ビルドには無いが消さない）。
 * - `app/data/spot-wants.json`: みんなの「行きたい」の数（`api-user` の `aggregateSpotWants` が毎日書く・2026-11-11）。
 *   ビルドに無いので、デプロイの掃除に「古いアセット」と読まれて消えると、次の集計まで頁の数が消える
 */
const SERVER_OWNED_KEYS = new Set(["app/data/spot-wants.json", DEPLOY_STATE_KEY]);

/**
 * `staleSince`（キー → ビルドから外れたと最初に見た時刻）を渡すと、猶予は**外れた時から**数える（2026-11-18）。
 *
 * 中身が同じファイルを書き直さなくなった（`planUploads`）ので、LastModified は「最後に中身が変わった時」になった。
 * LastModified で数えると、40日変わらずに使われていた素材が今日ビルドから外れたとき、**猶予なしで消える**
 * （古い HTML を持つ端末で 404）。控えに記録の無いものは「今外れた」とみなす（長めに残す側に倒す）。
 * 渡さないときは従来どおり LastModified で数える。
 * 戻り値の `staleSince` は、次の回に控えへ書く分（残したものだけ）。
 */
function classifyStaleObjects(localKeys, remoteObjects, now, graceMs, staleSince) {
    const localSet = new Set(localKeys.map(k => k.split(path.sep).join("/")));
    const toDelete = [];
    const nextStaleSince = new Map();
    let kept = 0;
    for (const obj of remoteObjects) {
        if (localSet.has(obj.key)) continue;
        if (SERVER_OWNED_KEYS.has(obj.key)) { kept++; continue; }
        const immediate = deletesImmediately(obj.key);
        const modified = obj.lastModified ? obj.lastModified.getTime() : -Infinity;
        const since = staleSince ? Math.max(modified, staleSince.get(obj.key) ?? now) : modified;
        const age = now - since;
        if (immediate || age > graceMs) {
            toDelete.push(obj.key);
        } else {
            kept++;
            if (staleSince) nextStaleSince.set(obj.key, staleSince.get(obj.key) ?? now);
        }
    }
    return { toDelete, kept, staleSince: nextStaleSince };
}

/**
 * 一度のデプロイで消してよいページ（`.html`）の割合。
 *
 * **消す量に歯止めが無かった。** sync 側には「既存より半分以下になる
 * 書き込みは事故とみなす」ガード（SHRINK_LIMIT）があるのに、deploy 側は
 * out/ に無い HTML を**猶予期間なしで全部消す**だけだった。踏み方は2つ:
 *
 *  1. 手元で `npm run build` すると、DynamoDB に繋がらなくても sync は
 *     0 を返す（IS_CI でないため）。古い photos.json のままビルドが通り、
 *     そのまま web:deploy:prod を打つと、スナップショット以降に増えた
 *     写真の `photo/<id>.html` が全部消える
 *  2. next build が途中で失敗しても out/ は残る（→ prepare-static-build.js
 *     で消すようにした）
 *
 * どちらも「out/ が本番より貧しい」形なので、**割合で止める**のが一番効く。
 *
 * **閾値は 0.25。** 0.5 にしていたときは効き方が逆だった:
 *  - 止めたい「古い photos.json」は、スナップショット以降に40枚以上
 *    増えていないと 50% に届かない（1人100枚上限のこのサイトでは
 *    事実上到達不能）。10枚の取りこぼしは素通りしていた
 *  - 逆に**退会の掃除は必ず落ちる**。今の本番は1人が30枚全部を持って
 *    いるので、その人が退会すると 88% 削除になる。掃除が失敗すると
 *    退会したユーザーの写真ページが CDN に残り続ける——**失敗の方が悪い**
 *
 * なので削除起点の掃除（退会・写真削除の repository_dispatch）では
 * ワークフローが ALLOW_BULK_DELETE=1 を渡す。手元やブランチ push からの
 * デプロイでは、削除はほぼ 0 のはずなので 0.25 でも十分に緩い。
 */
const BULK_DELETE_RATIO = 0.25;
/**
 * **この件数未満なら**割合を見ない（小さなサイトで普通の削除を止めない）。
 *
 * 以前このコメントは「これ以下の件数なら」と書いていたが、実装は
 * `htmlToDelete.length < min` なので**ちょうど5件のときは割合判定に入る**。
 * 実装の方を正とする——この関数は「消しすぎ」を止める安全装置なので、
 * 迷ったら見に行く側に倒すのが筋（緩める変更は、止めたかった事故を通す）。
 */
const BULK_DELETE_MIN = 5;

/**
 * 消しすぎていないか。止めるべきなら理由の文字列、問題なければ null。
 * HTML だけを見る（アセットは 30日の猶予があり、消えても表示は壊れない）。
 */
function bulkDeleteGuard(toDelete, remoteObjects, { ratio = BULK_DELETE_RATIO, min = BULK_DELETE_MIN } = {}) {
    // **`.html` だけ数える（RSC の `.txt` を混ぜない）。**
    // 1ページにつき html 1 + txt 8 が出るので、比率そのものは変わらないが、
    // Next が RSC の出力名を変える更新では **1,000件超の .txt が一斉に
    // stale になり必ず発火する**——しかもメッセージは「photos.json が古い」
    // なので、正しい原因に辿り着けない。ページ数で数える。
    const isPage = (k) => k.endsWith(".html");
    const htmlToDelete = toDelete.filter(isPage);
    const remoteHtml = remoteObjects.filter((o) => isPage(o.key)).length;
    if (htmlToDelete.length < min || remoteHtml === 0) return null;
    if (htmlToDelete.length <= remoteHtml * ratio) return null;
    return `[deploy] 中止: 公開中の HTML ${remoteHtml} 件のうち ${htmlToDelete.length} 件を消そうとしています`
        + `（上限 ${Math.round(ratio * 100)}%）。\n`
        + `  out/ が本番より貧しい可能性があります。よくある原因:\n`
        + `    - DynamoDB に繋がらないまま古い app/data/photos.json でビルドした\n`
        + `    - next build が失敗して、前回の out/ が残っている\n`
        + `    - Next の RSC 出力名が変わる更新（この場合は正常。逃げ道を使ってよい）\n`
        + `  意図した削除なら ALLOW_BULK_DELETE=1 を付けて再実行してください。`;
}

/**
 * `staleSince`（Map）を渡すと猶予を「外れた時から」数え、**その Map を次の回に控えへ書く中身に置き換える**
 * （`classifyStaleObjects`）
 */
async function deleteStaleKeys(localKeys, remoteObjects, staleSince, { pagesOnly = false } = {}) {
    const all = classifyStaleObjects(localKeys, remoteObjects, Date.now(), ASSET_GRACE_MS, staleSince);
    const { kept, staleSince: next } = all;
    const toDelete = pagesOnly ? all.toDelete.filter(deletesImmediately) : all.toDelete;
    const guard = process.env.ALLOW_BULK_DELETE === "1" ? null : bulkDeleteGuard(toDelete, remoteObjects);
    if (guard) throw new Error(guard);
    if (staleSince) {
        staleSince.clear();
        for (const [k, v] of next) staleSince.set(k, v);
    }
    if (kept > 0) console.log(`[deploy] Keeping ${kept} stale asset(s) within ${ASSET_GRACE_MS / 86400000}-day grace period.`);
    if (toDelete.length === 0) return [];
    // DeleteObjects accepts up to 1000 keys at a time
    for (let i = 0; i < toDelete.length; i += 1000) {
        const batch = toDelete.slice(i, i + 1000).map(Key => ({ Key }));
        await s3.send(new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: batch },
        }));
        console.log(`[deploy] Deleted ${batch.length} stale object(s).`);
    }
    return toDelete;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 段ごとの時間と、1 秒あたりの件数をログに出す（反映の前後を数字で比べるため・2026-11-24） */
function stepTimer(now = () => Date.now()) {
    const start = now();
    return {
        report(count) {
            const sec = Math.max(0, now() - start) / 1000;
            const rate = sec > 0 ? Math.round(count / sec) : count;
            return `${count} 件を ${sec.toFixed(1)} 秒（${rate} 件/秒）`;
        },
    };
}

// 同時実行数を絞ってタスクを処理する。S3 への一斉 PutObject は 503(SlowDown) を誘発し、
// その最中に CloudFront が取得した 5xx がエッジにキャッシュされると「一部チャンクだけ
// 503 → Safari が実行拒否 → 水和不全」を招く。バーストを避けるため上限付きで流す。
async function runPool(items, worker, concurrency = 12) {
    let i = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (i < items.length) {
            const idx = i++;
            await worker(items[idx]);
        }
    });
    await Promise.all(runners);
}

// 本番URLへのフォールバックは置かない（CLAUDE.md）。未設定なら配信チェックを
// 飛ばす——飛ぶのはログと **5xx 検知時の1回だけの再インバリデーション**
// （キャッシュされた 5xx の洗い流し）。デプロイ自体は完了する。
// deploy.yml は config ジョブの siteUrl を必ず渡している。手元から流す場合は
// CLAUDE.md の手順どおり SITE_URL も渡すこと。
const SITE_URL = (process.env.SITE_URL || "").replace(/\/$/, "");

/**
 * トップページの OGP 画像が実際に取れるかを見る（アドバイザリ）。
 *
 * **ここは一度「存在しないファイル」で長く壊れていた**——
 * `/images/og-image.jpg` はリポジトリにもビルド成果物にも無いのに、
 * 16ページが OGP 画像として出しており、トップを SNS に貼っても画像が
 * 出なかった。誰も見ていない場所だったので気づけなかった。
 *
 * 今は「一番新しい公開写真」をビルド時に焼き込む形なので、**利用者が
 * その写真を削除すると次のサイトビルドまで壊れたまま**になる（削除は
 * S3 の実体も消す。定期ビルドは止めてある）。デプロイのたびに1本
 * HEAD を投げておけば、少なくとも次のデプロイで気づける。
 *
 * 配信チェックと同じ扱いで**デプロイは止めない**（CI ランナーの IP が
 * WAF に弾かれることがあり、それでデプロイを失敗させたくない）。
 */
async function verifyOgImage(opts = {}) {
    // `html` / `fetchImpl` はテストからの差し替え口（本番の呼び出しは
    // 引数なし＝ディスクと実 fetch）
    const doFetch = opts.fetchImpl || fetch;
    let html = opts.html;
    if (html === undefined) {
        if (!SITE_URL) return "skipped";   // 配信チェックと同じ理由（未設定なら飛ばす）
        const indexHtml = path.join(outDir, "index.html");
        if (!fs.existsSync(indexHtml)) return "skipped";
        html = fs.readFileSync(indexHtml, "utf8");
    }
    const m = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
    if (!m) {
        console.warn("[deploy] advisory: トップページに og:image がありません（SNS に貼っても画像が出ません）。");
        return "missing";
    }
    const url = m[1];
    // **相対 URL は「取れない」に倒す。** `fetch` は相対を投げるので、
    // 下の catch が「通信に失敗しました」と言う——**このチェックが存在する
    // 理由そのもの（`/images/og-image.jpg` を指したまま放置されていた）が、
    // 一番わかりにくいログで出る**。最後の砦として先に弾く
    try {
        new URL(url);
    } catch {
        console.warn(`[deploy] advisory: og:image が絶対URLではありません — ${url}`);
        console.warn("[deploy] advisory: OGP 画像は絶対URLでないと SNS から取得できません。");
        return "broken";
    }
    try {
        // HEAD が塞がれている配信もあるので、405/501 のときだけ GET で見直す
        // **必ず打ち切る。** タイムアウトが無いと、応答を返さないホスト
        // （CI ランナーが WAF に握られる場面＝この関数が想定している状況
        // そのもの）で **Node の既定 300 秒**待つ。実測で 300.9 秒。
        // デプロイの最後なので成功しているのにジョブが5分伸びる——Actions の
        // 枠は逼迫している（2026-08 に 1,804/2,000 分）ので実費になる。
        const withTimeout = () => ({ redirect: "follow", signal: AbortSignal.timeout(5000) });
        let res = await doFetch(url, { method: "HEAD", ...withTimeout() });
        if (res.status === 405 || res.status === 501) {
            res = await doFetch(url, withTimeout());
        }
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if (res.status === 200 && ct.startsWith("image/")) {
            console.log(`[deploy] (advisory) og:image OK — ${url}`);
            return "ok";
        }
        console.warn(`[deploy] advisory: og:image が取れません（status=${res.status} ct=${ct || "-"}） — ${url}`);
        console.warn("[deploy] advisory: 元の写真が削除された可能性があります。サイトを再ビルドすると新しい写真に入れ替わります。");
        return "broken";
    } catch (e) {
        console.warn(`[deploy] advisory: og:image の確認に失敗しました（${e.message.split("\n")[0]}） — ${url}`);
        return "error";
    }
}

/**
 * デプロイ後の配信チェック（アドバイザリ＝参考ログのみ・デプロイは止めない）。
 *
 * 配信ドメイン経由で JS/CSS チャンクを取得し、200 かつスクリプト/スタイルの
 * Content-Type かを確認する。ただし GitHub Actions ランナーの IP は CloudFront/WAF に
 * レート/評価で一時的に 403(HTML) ブロックされることがあり、実ユーザーの健全性を
 * 正しく測れない（全アセットが一律 403 になる＝サイト障害ではなくランナー IP ブロック）。
 * そのためここでは**検知してログするだけ**でデプロイは失敗させない。
 * 実際の保護は「アップロード同時実行の制限＋CloudFront インバリデーション＋
 * デプロイ前の Chromium/WebKit スモーク＋クライアントの自己修復ウォッチドッグ」で担う。
 * 5xx が主因のときだけ 1 回だけ再インバリデーションして 5xx を洗い流す（それでも失敗はしない）。
 */
async function verifyAssets(assetKeys, cfDistId) {
    if (!SITE_URL) {
        console.warn("[deploy] advisory: SITE_URL が未設定のため配信チェックを飛ばします（デプロイ自体は完了）。");
        return;
    }
    const targets = assetKeys
        .map((k) => k.split(path.sep).join("/"))
        .filter((k) => /\.(js|css)$/.test(k));
    // **一度も見ていない＝失敗ではない。** ここで falsy を返すと、ページが
    // 落ちた回の診断が「アセットも落ちている」に化ける（見てもいないのに）
    if (targets.length === 0) return true;

    // **並列で見る。** 直列だと 1件あたり最大 2回×1.5秒 の待ちが積み上がり、
    // 403 が続く回は**1回のデプロイで最大4.5分**を「参考ログ」のためだけに使う。
    // 同じファイルの runPool をそのまま使う（アップロードと同じ仕掛け）。
    async function scan() {
        const bad = [];
        let has5xx = false;
        await runPool(targets, async (key) => {
            const url = `${SITE_URL}/${key}`;
            let ok = false;
            let info = "";
            for (let attempt = 0; attempt < 2 && !ok; attempt++) {
                try {
                    const res = await fetch(url, { redirect: "follow" });
                    const ct = (res.headers.get("content-type") || "").toLowerCase();
                    const scriptish = ct.includes("javascript") || ct.includes("text/css");
                    if (res.status === 200 && scriptish) { ok = true; break; }
                    if (res.status >= 500) has5xx = true;
                    info = `status=${res.status} ct=${ct || "-"}`;
                } catch (e) {
                    info = e.message.split("\n")[0];
                }
                if (!ok) await sleep(1500);
            }
            if (!ok) bad.push(`${key} (${info})`);
        }, 8);
        // 並列にすると順序が入れ替わるので、ログの読みやすさのために揃える
        bad.sort();
        return { bad, has5xx };
    }

    console.log(`[deploy] (advisory) checking ${targets.length} JS/CSS asset(s) via ${SITE_URL} ...`);
    let { bad, has5xx } = await scan();

    // 5xx（本当の可用性障害）が見えたときだけ、キャッシュされた 5xx を洗い流す再インバリデーション。
    if (bad.length && has5xx && cfDistId) {
        console.warn(`[deploy] advisory: ${bad.length} asset(s) returned 5xx — re-invalidating once to flush cached errors.`);
        try {
            // 失敗したアセットだけを消す。"/*" だと写真まで巻き添えでエッジから
            // 消える（このスクリプトが避けているはずのこと）。
            const rehealPaths = [...new Set(bad.map((b) => `/${b.split(" ")[0]}`))];
            await cf.send(new CreateInvalidationCommand({
                DistributionId: cfDistId,
                InvalidationBatch: {
                    CallerReference: `reheal-${Date.now()}`,
                    Paths: { Quantity: rehealPaths.length, Items: rehealPaths },
                },
            }));
        } catch (e) {
            console.warn("[deploy] advisory: re-invalidation failed:", e.message);
        }
        ({ bad, has5xx } = await scan());
    }

    if (bad.length === 0) {
        console.log("[deploy] advisory check: all sampled assets 200 + script/style MIME.");
        return true;
    }
    const reachable = runnerLooksReachable(bad.length, targets.length);
    // 一律 403(HTML) はほぼ確実にランナー IP の一時ブロック。デプロイは止めない。
    console.warn(
        `[deploy] advisory: ${bad.length}/${targets.length} asset(s) not 200 from THIS runner ` +
        `(CI ランナー IP は WAF/エッジに一時的に 403 されることがある — サイト障害とは限らず、デプロイは失敗させません):`,
        bad.slice(0, 8),
    );
    return reachable;
}

/**
 * **このランナーから配信ドメインに届いているか**（純関数）。
 *
 * ページの失敗を「エッジの書き換えが外れた」と読んでよいのは、**同じ
 * ランナーが他のものは取れている**ときだけ。WAF に握られた回は全部が
 * 403 になるので、そこで書き換えを疑っても誤報にしかならない。
 *
 * 🔴 **「1件も落ちていないこと」にしない。** `_next/static/**` の
 * 1件が一時的に 403 になった回に `false` を返すと、**本当に書き換えが
 * 外れていても「アセットも落ちている＝IP ブロック」**と読んで、いちばん
 * 強い警告が消える（レビューが名指しした形）。過半が取れていれば届いている。
 *
 * 1件も見ていないとき（JS/CSS が0件）は **`true`**——「見ていない」を
 * 「落ちた」と同じ扱いにしない。
 */
function runnerLooksReachable(badCount, total) {
    if (!total) return true;
    return badCount * 2 < total;
}

/**
 * 🔴 **ページも見る。アセットだけでは、このサイトで一番外れたら困る設定を
 * 一度も通らない。**
 *
 * 上の `verifyAssets` が取りに行くのは `_next/static/**.js` と `.css`
 * ——**拡張子の付いたキーそのもの**なので、
 *
 *   - `/photo/<id>` → `photo/<id>.html` の**エッジの書き換え**（既定ビヘイビアの
 *     viewer-request。`diagnose-aws.js` の `edgeFunctionNote` が
 *     「このサイトで一番外れたら困る設定」「コードはこのリポジトリに無い」と
 *     書いているもの）
 *   - **百分率エンコードされた日本語のパス**（`/location/%E3%83%91%E3%83%AA`。
 *     撮影地ページ14枚は**全部が非ASCII**で、5枚はサイトマップに載っている）
 *
 * のどちらも一度も通らない。外れると**トップ以外の全ページが 404** になるのに、
 * デプロイは「成功」と出る。実際 `out/` に拡張子なしのファイルは0件で、
 * オリジンは S3 の REST + OAC なので、書き換えが無ければ素の 403 → 404.html。
 *
 * **止めない**（上と同じ理由——CI ランナーの IP は一時的に 403 されうる）。
 * ただし**アセットが全部 200 なのにページだけ落ちている**ときは IP ブロックでは
 * 説明が付かないので、そこだけは名指しで警告する。
 */
function pageCheckTargets(htmlKeys) {
    const keys = htmlKeys.map((k) => k.split(path.sep).join("/")).filter((k) => k.endsWith(".html"));
    /** `photo/abc.html` → `/photo/abc`（各区切りを1つずつエンコードする） */
    const toUrlPath = (key) => {
        const parts = key.replace(/\.html$/, "").split("/");
        if (parts.length === 1 && parts[0] === "index") return "/";
        return "/" + parts.map(encodeURIComponent).join("/");
    };
    const hasNonAscii = (k) => /[^\x00-\x7F]/.test(k);
    const picks = [];
    const add = (key) => {
        if (!key) return;
        const url = toUrlPath(key);
        if (!picks.some((p) => p.url === url)) picks.push({ key, url });
    };
    // 1. トップ（書き換えが要らない唯一のページ＝比べるための基準）
    add(keys.find((k) => k === "index.html"));
    // 2. 拡張子なしの入れ子（書き換えを通す）。写真ページが無ければ他の入れ子で代用
    add(keys.find((k) => k.startsWith("photo/") && !hasNonAscii(k))
        ?? keys.find((k) => k.includes("/") && !hasNonAscii(k) && !k.endsWith("index.html")));
    // 3. 非ASCII のパス（エンコードを通す）。撮影地を優先する
    add(keys.find((k) => k.startsWith("location/") && hasNonAscii(k))
        ?? keys.find((k) => hasNonAscii(k) && !k.endsWith("index.html")));
    return picks;
}

async function verifyPages(htmlKeys, runnerReachable) {
    if (!SITE_URL) return;   // 配信チェックと同じ理由（未設定なら飛ばす）
    const targets = pageCheckTargets(htmlKeys);
    if (targets.length === 0) return;
    console.log(`[deploy] (advisory) checking ${targets.length} page(s) via ${SITE_URL} ...`);
    const bad = [];
    for (const t of targets) {
        let info = "";
        let ok = false;
        // **アセット側と同じ2回＋1.5秒。** 直前に無効化して `sleep(5000)` した
        // ばかりなので、一瞬の 5xx/403 を「書き換えが外れた」と読むと誤報になる
        for (let attempt = 0; attempt < 2 && !ok; attempt++) {
            try {
                // **タイムアウトを付ける。** 付けないと Node の既定は 300秒で、
                // ランナーが握られた回（このコードが想定している状況そのもの）に
                // 3件 × 2回 × 300秒 ＝ 最大30分ジョブが伸びる。Actions の枠は実費。
                // 同じファイルの `verifyOgImage` が同じ理由で同じ値を使っている
                const res = await fetch(`${SITE_URL}${t.url}`, { redirect: "follow", signal: AbortSignal.timeout(5000) });
                const ct = (res.headers.get("content-type") || "").toLowerCase();
                ok = res.status === 200 && ct.includes("text/html");
                info = `status=${res.status} ct=${ct || "-"}`;
            } catch (e) {
                info = String(e && e.message ? e.message : e).split("\n")[0];
            }
            if (!ok) await sleep(1500);
        }
        if (!ok) bad.push(`${t.url} (${info})`);
    }
    if (bad.length === 0) {
        console.log("[deploy] advisory check: all sampled pages 200 + text/html.");
        return;
    }
    if (runnerReachable) {
        // アセットが全部 200 なのにページだけ落ちる＝ランナー IP のブロックでは
        // 説明が付かない。いちばん疑わしいのはエッジの書き換え
        console.warn(
            `[deploy] 🔴 advisory: assets are 200 but ${bad.length}/${targets.length} page(s) are not — ` +
            `既定ビヘイビアの viewer-request（/foo → /foo.html の書き換え）が外れている可能性があります。` +
            `\n           確かめ方: Actions の \`Diagnose CDN\` / \`maintenance\` の diagnose（edgeFunctionNote）。`,
            bad,
        );
        return;
    }
    console.warn(`[deploy] advisory: ${bad.length}/${targets.length} page(s) not 200 from THIS runner ` +
        `(アセットの過半も落ちているので、ランナー IP の一時ブロックの可能性が高い):`, bad);
}

/**
 * 配ってはいけないものが出力に混ざっていないか、上げる前に見る。
 *
 * このサイトは「EXIF を落とし、座標は約1kmに丸めて公開する」前提で作られている。
 * ところが一度、EXIF を落とす**前**の原本のURL（srcOriginal）が photos.json 経由で
 * 全ページのHTMLに埋まっていた。同期スクリプトと読み出し側の両方で落とすように
 * したが、どちらかが将来また素通ししたときに気づける場所が無い。
 *
 * ここは「S3 に上げる直前」＝最後に止められる場所。見つけたら止める。
 * 設定ミスは「本番に出す」ではなく「デプロイが落ちる」に倒す。
 */
const FORBIDDEN_IN_OUTPUT = [
    // EXIF を落とす前の原本（GPS が入ったまま）
    "srcOriginal",
    "uploads/originals",
    // 内部文書のID。写真以外が同じテーブルに同居しているので、
    // 出ているなら公開データの絞り込みが漏れている
    "notifs#",
    "comments#",
    "followstats#",
];

/**
 * **「どこかに出てくる」では見ない。JSON の中の位置まで見る。**
 *
 * 素の `includes` だと、**利用者が書いた文章がそのまま引っかかる**。
 * タイトルや説明はページに焼かれるので、「コメント欄 comments# の使い方」
 * と書いた写真が1枚あるだけで、S3 へ上げる直前にここが例外を投げ、
 * **デプロイが丸ごと中止**される（実ビルドで確認: `index.txt`・
 * 各集約ページの HTML と RSC の `.txt` に出て、5ファイル以上で当たった）。
 * 新しい写真も、削除・非公開の反映も出せなくなる。
 *
 * 一方、本物の漏れは必ず JSON の**キー**か**文字列の先頭**として出る。
 * 実ビルドで確かめた出方は2通り（生の JSON と、RSC の中の escape 済み）:
 *
 *     "published":true          … photos.json / 埋め込み JSON
 *     \"published\":true         … RSC の .txt / HTML の中
 *
 * なので、
 *   - `srcOriginal` … キーの位置（引用符で囲まれ、直後が `:`）
 *   - `notifs#` ほか … **ID そのもの**（引用符 → 接頭辞 → ID → 引用符）
 * だけを見る。利用者の文章は、途中に出ても（引用符が前に来ない）、
 * 先頭に出ても（ID の形で閉じない）当たらない。
 *
 * **`uploads/originals` はそのまま部分一致で見る。** これは原本の URL の
 * 一部で、GPS の入った実体そのものを指す——形が変わって漏れても拾いたい
 * ので、ここだけは広く取る（利用者が散文でこの並びを書くことは無い）。
 */
const KEY_SHAPED = new Set(["srcOriginal"]);
const BROAD = new Set(["uploads/originals"]);

/**
 * 引用符の出方。実ビルドで確かめた3通り:
 *
 *     "srcOriginal":            … photos.json / 埋め込み JSON
 *     \"srcOriginal\":           … RSC の .txt と HTML の中
 *     &quot;srcOriginal&quot;:   … HTML のテキストノード・属性（React が逃がす）
 *
 * 3つ目を落としていた（レビューで実ビルドの出力から見つかった）。
 * 網を狭めた側は、狭めた分がそのまま見逃しになる。
 */
const QUOTE = '(?:(?:\\\\)?"|&quot;)';

/**
 * 内部文書のIDの本体。`comments#<写真ID>` のように**必ず ID が続いて閉じる**。
 *
 * 直前の引用符だけを見ていたときは、**キャプションが禁止語で始まると
 * 止まっていた**（`"location":"notifs# の話"` は値の先頭なので引用符が来る）。
 * ID の形（英数字とハイフン）と閉じ引用符まで見れば、日本語の文章とは分かれる。
 */
const ID_BODY = '[A-Za-z0-9_-]{1,80}';

function forbiddenPattern(needle) {
    if (BROAD.has(needle)) return null;                     // 部分一致のまま
    const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return KEY_SHAPED.has(needle)
        ? new RegExp(`${QUOTE}${esc}${QUOTE}\\s*:`)              // キーの位置
        : new RegExp(`${QUOTE}${esc}${ID_BODY}${QUOTE}`);      // ID そのもの
}

/**
 * 検査する対象か。
 *
 * **`.js` も見る。** 台帳はこれを「誤検知で全デプロイが止まる危険」として
 * 見送っていたが、**実測で否定できた**——本物の判定ロジック
 * （`forbiddenPattern`）を実ビルドの **45チャンクに当てて一致0件**。
 * 判定は「キーの位置（`"srcOriginal":`）」か「ID の形
 * （`"notifs#<英数字>"`）」しか見ないので、минified の JS や日本語の
 * 文章には当たらない。
 *
 * **見る理由**: クライアントは `app/data/photos.json` を丸ごと import する
 * 経路を持つ（`usePhotos`）。同期スクリプトのふるいが将来また素通りしたら、
 * **原本のURL（GPS 入り）がチャンクに載る**——HTML だけ見ていると
 * そこは素通りする。`.map` は配らないので対象外。
 */
function shouldScan(key) {
    // **`.map` を除く条件は書かない。** `a.js.map` は `.js` で終わらないので
    // `endsWith(".js")` の時点で外れる——書くと**一度も効かない条件**になる
    // （変異で当てても落ちず、等価だと分かった）。
    return isHtmlOrTxt(key) || key === "app/data/photos.json" || key.endsWith(".js");
}

function assertNoForbiddenContent(files) {
    const hits = [];
    for (const file of files) {
        const key = file.split(path.sep).join("/");
        if (!shouldScan(key)) continue;
        const text = fs.readFileSync(path.join(outDir, file), "utf8");
        for (const needle of FORBIDDEN_IN_OUTPUT) {
            const re = forbiddenPattern(needle);
            const found = re ? re.test(text) : text.includes(needle);
            if (found) hits.push(`${key}: ${needle}`);
        }
    }
    if (hits.length > 0) {
        throw new Error(
            "[deploy] 出力に公開してはいけない値が入っています。デプロイを中止します:\n  " +
            hits.slice(0, 20).join("\n  ") +
            (hits.length > 20 ? `\n  ...ほか ${hits.length - 20} 件` : ""),
        );
    }
}


/**
 * 無効化すべきキーを決める。
 *
 * 「中身が変わったもの」だけでは足りない。**消したものも入れる**——
 * 消しただけではエッジに残った古い実体が返り続ける。今は HTML を
 * no-store で配っているから表面化していないだけで、キャッシュ設定を
 * 変えた瞬間に「消したページが出続ける」に化ける。削除は写真を消した
 * ときの掃除経路そのものなので、ここが効かないと消した内容が
 * 公開されたままになる。
 */
function invalidationTargets(localFiles, beforeUpload, deletedKeys) {
    return [...changedKeys(localFiles, beforeUpload), ...(deletedKeys ?? [])];
}

/**
 * 上げ先と robots.txt が食い違っていたら止める。
 *
 * ここは**両方向**の取り違えを見る:
 *   - 本番バケットに「全面拒否」を上げる → サイトが検索から消える
 *   - staging バケットに「許可」を上げる  → 同じ内容が2つのURLで拾われる
 *
 * どちらも NEXT_PUBLIC_ENV_NAME の注入忘れで起きる。`npm run web:deploy:prod`
 * は**ビルドせずアップロードだけ**するので、環境変数の無いビルド成果物が
 * そのまま本番へ行く経路が実在した。CI の必須チェックだけでは塞げない。
 */
function assertRobotsMatchesTarget(bucketName, robotsText) {
    const isProdTarget = String(bucketName ?? "").startsWith("prod-");
    // Next.js の robots.txt は "User-Agent: *" と "Disallow: /" だけを出す
    const blocksEverything = /^\s*Disallow:\s*\/\s*$/mi.test(robotsText ?? "");
    if (isProdTarget && blocksEverything) {
        throw new Error(
            "[deploy] 本番バケットに『全面拒否』の robots.txt を上げようとしています。\n" +
            "  NEXT_PUBLIC_ENV_NAME=prod を付けてビルドし直してください。",
        );
    }
    if (!isProdTarget && !blocksEverything) {
        throw new Error(
            `[deploy] ${bucketName} に『クロール許可』の robots.txt を上げようとしています。\n` +
            "  本番以外は全面拒否で配信します。NEXT_PUBLIC_ENV_NAME を確認してください。",
        );
    }
}

async function main() {
    console.log(`\n[deploy] Uploading ${outDir} → s3://${bucket}/`);

    copyPhotosJsonIntoOut();
    copyAasaForEdgeRewrite();
    const allFiles = collectFiles(outDir).filter((f) => !isSegmentPrefetchFile(f));
    // robots.txt は必ずある（app/robots.ts が静的に出す）。無い＝ビルドが
    // 途中で終わっているので、それも止める。
    const robotsPath = path.join(outDir, "robots.txt");
    if (!fs.existsSync(robotsPath)) {
        throw new Error("[deploy] out/robots.txt がありません。ビルドが完了していない可能性があります。");
    }
    assertRobotsMatchesTarget(bucket, fs.readFileSync(robotsPath, "utf8"));
    assertNoForbiddenContent(allFiles);
    const assets = allFiles.filter(f => !isHtmlOrTxt(f));
    const htmlFiles = allFiles.filter(f => isHtmlOrTxt(f));

    // アップロード前の状態を控えておく。「実際に中身が変わったファイル」だけを
    // 無効化するために使う（定期ビルドの多くは出力が前回と同じ）。
    const beforeUpload = await listS3Objects();
    // 中身も付け方も前回と同じファイルは書かない（`planUploads`。2026-11-18・S3 の書き込みの料金）
    const deployState = await readDeployState();
    const forceFull = process.env.DEPLOY_FULL_UPLOAD === "1";
    if (forceFull) console.log("[deploy] DEPLOY_FULL_UPLOAD=1: 中身が同じファイルも全部書き直します。");
    const isCleanup = process.env.DEPLOY_CLEANUP === "1";
    const buildId = outBuildId();
    const dataChunks = readPhotoDataChunks();
    const content = new Map(htmlFiles.map((f) => [f.split(path.sep).join("/"), pageContentHash(fs.readFileSync(path.join(outDir, f), "utf8"), buildId, dataChunks)]));
    // コードの反映では全部を新しくする。投稿や削除のあとの反映だけ、中身の同じ頁を前のまま残す。
    // 待っていたコードの反映が、あとから来た削除の反映に置き換わることがある（`concurrency`）ので、コミットも見る
    const sha = process.env.GITHUB_SHA;
    const keptSince = deployState.keptSince ?? Date.now();
    const mayKeep = isCleanup && !!sha && deployState.sha === sha && Date.now() - keptSince < KEEP_OLD_PAGES_MS;
    const planOpts = {
        sameContent: (key) => mayKeep && content.has(key) && deployState.content.get(key) === content.get(key),
        remoteEtags: remoteEtagMap(beforeUpload),
        lastFingerprints: deployState.fingerprints,
        md5Of: fileMd5,
        force: forceFull,
    };
    const assetPlan = planUploads(assets, planOpts);
    const htmlPlan = planUploads(htmlFiles, planOpts);

    // 料金の止め金。数は書き始める前に控える（途中で落ちた回も数に入れる）
    const month = new Date().toISOString().slice(0, 7);
    const planned = assetPlan.upload.length + htmlPlan.upload.length;
    const writtenBefore = monthWrites(deployState.writes, month);
    const stop = costGuard({
        planned,
        written: writtenBefore,
        spend: Number.parseFloat(process.env.AWS_MONTH_SPEND ?? ""),
        isProd: process.env.ENV_NAME === "prod",
        isCleanup,
        allowOver: process.env.DEPLOY_ALLOW_OVER_BUDGET === "1",
    });
    if (stop) {
        // 消えた写真や退会した人の頁は、止める回でも消す（消すのは無料）
        const removed = await deleteStaleKeys(allFiles, beforeUpload, undefined, { pagesOnly: true });
        throw new Error(`${stop}\n  消えた頁の削除（${removed.length} 件）だけ済ませました。`);
    }
    const writes = { month, count: writtenBefore + planned };
    console.log(`[deploy] 今月の S3 の書き込み: ${writtenBefore} 件 + 今回 ${planned} 件（約 ${(planned * USD_PER_WRITE).toFixed(2)} ドル）`);
    // これから書く頁の指紋は先に外す（途中で落ちた回のあと、半端に新しくなった頁を「同じ」と読まない）
    const before = new Map(deployState.content);
    for (const f of htmlPlan.upload) before.delete(f.split(path.sep).join("/"));
    await writeDeployState({ ...deployState, writes, content: before });

    // Step 1: Upload new hashed assets first (JS/CSS/images), no --delete yet.
    //         Old assets stay so in-flight requests to current HTML still work.
    //         同時実行を絞って S3 503(SlowDown) を避ける（→ CloudFront に 5xx がキャッシュされ
    //         「一部チャンクだけ 503 で Safari が水和できない」事故を防ぐ）。
    //         **画像（`images/`）を先に上げ終えてから、残り（それを指す `*.json` など）を上げる。**
    //         アプリ向けの JSON の `thumbUrl` が、まだ上がっていない JPEG を指す隙間を作らない（2026-10-08）
    console.log(`[deploy] Step 1/3: uploading ${assetPlan.upload.length} asset(s)（skip ${assetPlan.skip.length}：中身も付け方も同じ）...`);
    const { images: imageAssets, rest: otherAssets } = splitImagesFirst(assetPlan.upload);
    const assetTimer = stepTimer();
    await runPool(imageAssets, uploadFile, ASSET_CONCURRENCY);
    await runPool(otherAssets, uploadFile, ASSET_CONCURRENCY);
    console.log(`[deploy] Step 1/3 done: ${assetTimer.report(assetPlan.upload.length)}（同時 ${ASSET_CONCURRENCY}）`);

    // Step 2: Swap HTML — users now receive HTML pointing at the new assets.
    //         素材（Step 1）を全部上げ終えてから始めるので、どの HTML を先に
    //         置いても指す先は揃っている＝**1件ずつ順に書く理由は無い**。
    //         以前は1件ずつで、撮影スポットのページが増えた 2026-09-27 に
    //         S3 の段が13分を超え、ジョブの30分の上限で打ち切られた
    //         （本番は途中まで入れ替わった状態で止まった）。素材と同じ並びで書く。
    console.log(`[deploy] Step 2/3: uploading ${htmlPlan.upload.length} HTML/txt file(s)（skip ${htmlPlan.skip.length}：中身も付け方も同じ）...`);
    const htmlTimer = stepTimer();
    await runPool(htmlPlan.upload, uploadFile, HTML_CONCURRENCY);
    console.log(`[deploy] Step 2/3 done: ${htmlTimer.report(htmlPlan.upload.length)}（同時 ${HTML_CONCURRENCY}）`);

    // Step 3: Remove stale objects (assets get a grace period; see deleteStaleKeys).
    console.log("[deploy] Step 3/3: removing stale S3 objects...");
    const remoteObjects = await listS3Objects();
    const deletedKeys = await deleteStaleKeys(allFiles, remoteObjects, deployState.staleSince);

    // 次の回のための控え。今回のビルドの全部のキーの付け方（書いたものも飛ばしたものも、いまは今の付け方で S3 にある）
    const written = assetPlan.upload.length + htmlPlan.upload.length;
    await writeDeployState({
        fingerprints: new Map(allFiles.map((f) => {
            const key = f.split(path.sep).join("/");
            return [key, putParamsFingerprint(putParamsFor(key))];
        })),
        staleSince: deployState.staleSince,
        writes,
        content,
        keptSince: mayKeep ? keptSince : undefined,
        sha,
    });
    console.log(`[deploy] S3 への書き込み: ${written} 件（skip ${allFiles.length - written} 件・削除 ${deletedKeys.length} 件）`);

    console.log("\n[deploy] S3 sync complete.");

    // CloudFront invalidation
    const cfDistId = process.env.CLOUDFRONT_DISTRIBUTION_ID;
    if (cfDistId) {
        const changed = invalidationTargets(allFiles, beforeUpload, deletedKeys);
        const invalidationPaths = invalidationPathsFor(changed);
        if (invalidationPaths.length === 0) {
            console.log("[deploy] 中身の変わったページはありません。CloudFront の無効化はしません。");
        } else {
            console.log(`[deploy] ${changed.length} file(s) changed. Invalidating CloudFront distribution ${cfDistId}...`);
            // 1リクエストあたりのパス数には上限がある。超える分は分けて投げる
            for (let i = 0; i < invalidationPaths.length; i += MAX_PATHS_PER_REQUEST) {
                const chunk = invalidationPaths.slice(i, i + MAX_PATHS_PER_REQUEST);
                await cf.send(new CreateInvalidationCommand({
                    DistributionId: cfDistId,
                    InvalidationBatch: {
                        CallerReference: `${Date.now()}-${i}`,
                        Paths: { Quantity: chunk.length, Items: chunk },
                    },
                }));
            }
            console.log(`[deploy] CloudFront invalidation created (${invalidationPaths.length} paths): ${invalidationPaths.join(" ")}`);
            await sleep(5000); // 反映の初期待ち（この後の検証は参考ログのみ）
        }
    } else {
        console.log("[deploy] CLOUDFRONT_DISTRIBUTION_ID not set — skipping invalidation.");
    }

    // Step 4: 配信の健全性を参考チェック（アドバイザリ）。CI ランナー IP は WAF/エッジに
    //         一時的に 403 されうるため、ここではログするだけでデプロイは止めない
    //         （5xx が見えたときのみ一度だけ再インバリデーション）。
    const runnerReachable = await verifyAssets(assets, cfDistId);
    // **ページも見る。** アセットだけではエッジの書き換えも日本語のパスも
    // 一度も通らない（`verifyPages` の説明）
    await verifyPages(htmlFiles, runnerReachable);
    // トップの OGP 画像は「一番新しい公開写真」なので、その写真が消えると
    // 次のビルドまで壊れたままになる（削除は S3 の実体も消す）
    await verifyOgImage();
    // IndexNow（Bing などへ、直近2日に更新された URL を知らせる）。本番だけ・失敗してもデプロイは止めない
    await submitIndexNow({ siteUrl: SITE_URL, outDir });

    console.log("\n[deploy] Done.\n");
}

// テストから判定ロジックを検証できるようにエクスポート
module.exports = {
    verifyOgImage, splitImagesFirst,
    assertNoForbiddenContent, assertRobotsMatchesTarget, invalidationTargets,
    FORBIDDEN_IN_OUTPUT, forbiddenPattern, shouldScan, classifyStaleObjects, deletesImmediately, isHtmlOrTxt, isRevalidatedEachTime,
    isSegmentPrefetchFile, pageContentHash, photoDataChunks, KEEP_OLD_PAGES_MS, costGuard, monthWrites, WRITE_LIMITS, SPEND_LIMITS, USD_PER_WRITE, SMALL_DEPLOY_WRITES,
    planUploads, putParamsFor, putParamsFingerprint, remoteEtagMap, encodeDeployState, decodeDeployState, DEPLOY_STATE_KEY, ASSET_GRACE_MS, invalidationPathsFor, changedKeys, isInvalidatable, cacheControlFor,
    bulkDeleteGuard, BULK_DELETE_RATIO, BULK_DELETE_MIN, deleteStaleKeys,
    contentTypeFor, AASA_KEY, AASA_EDGE_KEY,
    pageCheckTargets, runnerLooksReachable,
    stepTimer, ASSET_CONCURRENCY, HTML_CONCURRENCY, S3_MAX_SOCKETS, s3 };

if (require.main === module) main().catch(err => {
    console.error("[deploy] ERROR:", err.message ?? err);
    process.exit(1);
});
