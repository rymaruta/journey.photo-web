import { describe, it, expect } from "vitest";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nodeFs = require("fs");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nodePath = require("path");

/**
 * **画面に描く画像URLの入口を数える。**
 *
 * `publicImageUrl`（`lib/utils/seo.ts`）は「出すURLをサイトのドメインに
 * 揃える」規則だが、**通し忘れても画面は正しく出る**（どちらのホストでも
 * 同じ写真が返る）ので、抜けても誰も気づかない。実際、og:image・
 * 画像サイトマップ・JSON-LD には通してあったのに、**画面に描く `<img>` は
 * 30枚中11枚が CloudFront の既定ドメインのまま**だった。
 *
 * だから**綴りで「通してあるか」を探すのをやめ、逆にする**——
 * `<img>` / `<source>` / `<video>` に渡す `src`・`srcSet` と `.src =` の
 * 代入を**全部数え上げ**、`publicImageUrl` を通していないものは
 * **下の一覧に理由付きで載っていなければ落とす**。
 * （台帳の型「判定は『禁止』ではなく『許可』へ反転する」。コントラストの
 *   監査と同じ形で、**一覧の項目が実在することも見る**——消えた行が
 *   一覧に残り続けると、次に足された入口をそこが吸収してしまう）
 */

/** コメントを先に落とす（理由を書くほど、綴りで見る判定は自分の説明に当たる） */
export const stripComments = (src: string): string =>
    src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

type Sink = { file: string; expr: string };

/**
 * 開きタグを**最後まで**切り出す。
 *
 * **「最初の `>` まで」では足りない。** `onError={(e) => …}` の `=>` に
 * `>` が入っているので、`src` がその後ろにあるタグを**丸ごと見落とす**
 * （レビューが実演: `<img onError={…} src={p.thumbSrc || p.src}>` を
 *  生に戻しても全部緑だった）。このリポジトリの `<img>` は `onError` を
 * 持つものが多く、**属性を並べ替えるだけで守りが消える**形だった。
 * 波括弧の深さと引用符を見て、外側の `>` で切る。
 */
function tagChunk(src: string, start: number): string {
    let depth = 0, quote = "";
    for (let i = start; i < src.length; i++) {
        const c = src[i];
        if (quote) { if (c === quote && src[i - 1] !== "\\") quote = ""; continue; }
        if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
        if (c === "{") depth++;
        else if (c === "}") depth--;
        else if (c === ">" && depth === 0) return src.slice(start, i + 1);
    }
    return src.slice(start);
}

/** `{` から対応する `}` までの中身（引用符の中の括弧は数えない） */
function braced(src: string, open: number): string | null {
    let depth = 0, quote = "";
    for (let i = open; i < src.length; i++) {
        const c = src[i];
        if (quote) { if (c === quote && src[i - 1] !== "\\") quote = ""; continue; }
        if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
        if (c === "{") depth++;
        else if (c === "}") { depth--; if (depth === 0) return src.slice(open + 1, i); }
    }
    return null;
}

/**
 * そのソースの中で、画像URLが実際にDOMへ渡る場所を全部拾う。
 * `<Image>`（next/image）も数える——大文字のタグだけ外すと、そこが穴になる。
 */
export function imageSinks(raw: string, file: string): Sink[] {
    const src = stripComments(raw);
    const out: Sink[] = [];
    for (const m of src.matchAll(/<(?:img|source|video|Image)\b/g)) {
        const chunk = tagChunk(src, m.index ?? 0);
        // `src={…}` の中身は**波括弧の対応で切る**。「最初の `}` まで」だと
        // `` {`${CLOUDFRONT_URL}/profiles/${id}`} `` で途中で切れ、逆に
        // 後ろの形（`/>`・改行・次の属性）を要求すると、真偽値の属性
        // （`<Image src={…} fill />`）の前で見落とす
        for (const a of chunk.matchAll(/\b(?:src|srcSet)=\{/g)) {
            const expr = braced(chunk, (a.index ?? 0) + a[0].length - 1);
            if (expr !== null) out.push({ file, expr: expr.trim().replace(/\s+/g, " ") });
        }
        for (const a of chunk.matchAll(/\b(?:src|srcSet)="([^"]*)"/g))
            out.push({ file, expr: `"${a[1]}"` });
    }
    // `img.src = …` の代入。**`===` を拾わない**（`typeof s.src === "string"` が
    // 「代入」に見えていた）
    for (const a of src.matchAll(/\.src\s*=(?!=)\s*([^\n;]+)/g))
        out.push({ file, expr: a[1].trim() });
    // 配信URLを自分で組み立てているところ（アバター・カバー）。
    // 変数に入れてから `<img>` に渡すので、上の3つでは追えない
    for (const a of src.matchAll(/^.*\$\{CLOUDFRONT_URL\}.*$/gm))
        out.push({ file, expr: a[0].trim().replace(/\s+/g, " ") });
    return out;
}

/**
 * `publicImageUrl` を通さなくてよいもの。**[ファイル, 式, 理由]**。
 *
 * 分かれるのは3種類:
 *   (a) **自分の配信ではない**——曲のアートワークや試聴（別のところから来る。
 *       揃えにいくと壊れる。あちらには許可リストという別の守りがある）
 *   (b) **端末の中にしか無い**——`data:` / `blob:`（選んだ直後のプレビュー）
 *   (c) **同じ部品の中で既に通している**——変数に入れてから渡している形。
 *       ここは綴りでは追えないので、**描画で見るテスト**が対になっている
 *       （`app/components/__tests__/imageOrigin.test.tsx`）
 */
const EXEMPT: Array<[string, string, string]> = [
    ["lib/auth/federated.ts", "src",
     "画像ではなく、Apple と Google のサインインの部品（`<script>`）を読む口（`loadScript`・札 journey.photo-ios#730）。"
     + "渡すのは同じファイルの決まった2つの URL（`APPLE_SCRIPT_URL`・`GOOGLE_SCRIPT_URL`）だけで、写真の URL は来ない"],
    ["app/composition/page.tsx", "url", "選んだファイルが開けるかと縦横の比を、先に裏で読んで確かめる。上と同じ blob: URL"],
    ["app/composition/page.tsx", "photo.url", "端末内で選択した画像の blob: URL のみを表示し、サーバーにはアップロードしない"],
    ["app/components/SpotLinkCard.tsx", "spot.cover!.src",
     "写真詳細に出す公式ガイドの代表写真。`SpotGuideClient` と同じ値。"
     + "台帳をクライアントに載せないため、サーバー側（`lib/data/spotLink.ts`）で"
     + "解いた `SpotLink` から受け取る"],
    ["app/components/SpotLinkRow.tsx", "cover.src", "撮影地の頁の観光スポットの行。`SpotLinkCard` と同じ `SpotLink` を受け取る"],
    ["app/components/SpotThumbMark.tsx", "src",
     "観光スポットの一覧の行の丸い印（近くの観光スポット `SpotRows`・2026-11-04）。"
     + "渡されるのは台帳の代表写真か、サイトに同梱した小さい版（`spotRowThumbPath(slug)`＝`/images/spots/thumb/<slug>.jpg`）だけ。"
     + "**利用者が上げた写真ではない**。出してよいかの判断はサーバー側（`lib/data/spotThumbs.ts` の `hasSpotRowThumb`）で済ませてある"],
    ["app/components/SpotRows.tsx", "src",
     "観光スポットの頁の「近く」と県の一覧の行の写真（`SquareThumb`・2026-12-26）。渡すのはサイトに同梱した小さい版"
     + "（`spotRowThumbPath(slug)`）だけで、出してよいかの判断は上の `SpotThumbMark` と同じ `hasSpotRowThumb`"],
    ["app/components/SpotPhoto.tsx", "src",
     "観光スポットの写真の共通の部品（2026-11-10・案A。一覧・`/spots`・海外・ホームの札）。"
     + "どの頁も同じ値（`topicCardCover`＝`spotCoverImage` のサイト内のパスかそのサムネ・2026-10-22）。"
     + "利用者が上げた写真ではない。台帳をクライアントに載せないため"
     + "サーバー側（`lib/data/spotLink.ts` の `spotIndexItemsForArea`・`lib/data/spotIndexPhotos.ts`）で解いた形から受け取る"],
    ["app/components/SpotPhoto.tsx", "srcSet", "上の写真の札用の版（`spotCardSrcSet` がサイト内のパスから作る）"],
    ["app/components/SpotPhoto.tsx", "img.currentSrc || img.src",
     "上の札の写真が水和の前に壊れて見えたときの読み直し（2026-11-10）。いま描いている `<img>` と同じ場所をもう1回読むだけで、新しい URL は作らない"],
    ["lib/map/mapkitLoader.ts", "MAPKIT_SCRIPT_URL",
     "画像ではなく、Apple の地図（MapKit JS）の読み込みの札（`<script>` の src・札 journey.photo-ios#798）。"
     + "Apple の決まった置き場（cdn.apple-mapkit.com）から読むもので、利用者が上げた写真ではない"],
    ["app/components/map/mapPins.ts", "spotRowThumbPath(spot.slug)",
     "地図の観光スポットのピンの写真（2026-12-31）。サイトに置いた小さい版（`/images/spots/thumb/…`）だけで、**利用者が上げた写真ではない**"],
    ["app/saved-spots/map/SavedPinCard.tsx", "pick.src",
     "行きたい場所の地図の下の札（2026-12-31）。渡すのは `SavedSpotsMapClient` で、観光スポットは `spotRowThumbPath`、写真は `publicImageUrl` を通した値だけ"],
    ["app/map/MapListRow.tsx", "src",
     "地図の一覧の行の写真。渡すのは `MapSpotList`（サイトに置いた小さい版 `spotRowThumbPath`）と `MapPhotoList`（`publicImageUrl` を通した値）だけ"],
    ["app/components/CountryFlag.tsx", "img.src", "サイトに同梱した国旗（`public/flags/`）が水和の前に読めなかったときの確かめ。いま描いている場所をもう1回読むだけ"],
    ["app/components/home/PlaceTiles.tsx", "c.src",
     "ホームの「場所から探す」の札（2026-12-02 札 journey.photo-ios#796）の写真。台帳 `lib/data/homePlaceTiles.ts` に書いた"
     + "サイトの中の縮小版（`/images/home-places/<県>.jpg`）。**利用者が上げた写真ではない**"],
    ["app/search/SearchHubs.tsx", "c.src",
     "「探す」の場所と季節の札の写真。台帳（`lib/data/homePlaceTiles.ts`・`lib/data/searchSeasons.ts`）に書いたサイトの中の縮小版"
     + "（`/images/home-places/…`・`/images/search-seasons/…`）。**利用者が上げた写真ではない**"],
    ["app/components/home/HomeHero.tsx", "src",
     "ホームの最初の画面の季節の写真（2026-12-16・デザインの板 頁27）。`homeHero` が台帳の代表写真（`spotCoverImage` の"
     + "サイト内のパス `/images/spots/…`）を選び、ビルド時に props で渡す。足りない画面では同じ写真の Commons の版に替える（`useSharperPhoto`）。利用者が上げた写真ではない"],
    ["lib/hooks/useSharperPhoto.ts", "large",
     "代表写真の大きい版（`spotCoverLarge`＝Wikimedia Commons の横 1280px）を裏で読む。自分の配信ではない"],
    ["app/components/SpotHero.tsx", "x.kind === \"cover\" ? coverSrc : x.src",
     "観光スポットの頁の上の写真の列（2026-12-02・代表写真と作例）。**利用者が上げた写真ではない**。代表写真は運営が台帳"
     + "（`content/spots.json`）に書いたサイト内のパス（`/spots/x.jpg`）で、"
     + "CloudFront の写真URLではないので `publicImageUrl` を通す対象ではない。"
     + "足りない画面では、同じ写真の Commons の版にあとから替える（`useSharperPhoto`・2026-12-28）。"
     + "作例は Wikimedia Commons のサムネイル（upload.wikimedia.org）、Flickr の画像（live.staticflickr.com）、"
     + "サイトに置いた環境省・県の観光協会などの写真（サーバー側で `publicImageUrl` を通したこのサイトの URL）。"
     + "読み込み元がこの3つ（`SAMPLE_IMAGE_ORIGINS`）であることはサーバー側（`lib/data/spotSamples.ts` の `toSpotSample`）で確かめてある。"
     + "こちらで複製しない（元画像の位置情報を配らない）ため、直接読む（`docs/spot-samples-commons.md`）"],
    ["app/swipe/SwipeClient.tsx", "current.src",
     "観光スポットを払う画面（2026-11-11）の写真。`/app/data/swipe.json`（`lib/data/swipeDeck.ts`）の `src`＝"
     + "`spotCoverImage` の値（サイトに置いた `/images/spots/…`）。**利用者が上げた写真ではない**"],
    ["app/swipe/SwipeClient.tsx", "upcoming.src", "同じ画面の次の札（下に重ねる・先に読む）。上と同じ値"],
    ["app/q/DailyQuizClient.tsx", "quiz.photo.url",
     "今日の一問の写真。公式ガイドの代表写真と同じ値（`spotFeed.ts` の `image.url`＝"
     + "サイトの `/images/spots/<slug>.jpg`）。**利用者が上げた写真ではない**ので"
     + "`publicImageUrl` を通す対象ではない。日ごとのファイル（`quizFeed.ts`）から受け取る"],
    ["app/trips/TripLightCard.tsx", "spotRowThumbPath(shown.slug)",
     "旅行プランの光の時刻の札に付ける、観光スポットの小さい写真（サイトの `/images/spots/thumb/…`）。**利用者が上げた写真ではない**"],
    ["app/trips/tripParts.tsx", "src",
     "旅行プランの行の写真（`tripItems.ts` の `itemThumb`＝同じ `/images/spots/thumb/…`）。上と同じ値"],
    // (a) 自分の配信ではない
    ["lib/map/mapBoot.ts", "${v(MAPKIT_SCRIPT_URL)}", "画像ではない。Apple の地図の部品を読む script の場所"],
    ["app/components/SpotHero.tsx", "x.srcSet",
     "上と同じ作例の縮小版（`lib/utils/commonsThumb.ts` が Commons の標準の幅の URL を作る）"],
    ["app/components/MiniPlayer.tsx", "artwork", "曲のアートワーク（`safeSongArtworkUrl` を通した別オリジン）"],
    ["app/components/MusicCard.tsx", "artwork", "曲のアートワーク（MiniPlayer と同じ値）"],
    ["app/components/SongArtwork.tsx", "safe", "曲のアートワーク専用の部品（許可リストを通した値）"],
    ["app/components/ErrorBoundary.tsx", "\"/logo-aperture.png\"", "同梱のロゴ（サイトの中のファイル）"],
    ["app/components/stories/StoriesBar.tsx", "song.previewUrl", "曲の試聴（iTunes の音源）"],
    ["app/user/profile/page.tsx", "song.previewUrl", "曲の試聴（iTunes の音源・プロフィールの一覧）"],

    // (a2) 自分のサイトに置いた固定の資産（写真ではない）
    ["app/components/CountryFlag.tsx", "flagSrc(code)", "国旗の絵（2026-12-23・`public/flags/`）。国の2文字から組み立てたサイト相対パスで、利用者が上げた写真ではない"],
    ["app/components/Footer.tsx", '"/logo-aperture.png"', "フッターとiOSアプリ案内の固定ロゴ。public/配下のサイト相対パスなので配信ドメインの変換は不要"],
    ["app/components/AppInstallCard.tsx", '"/logo-aperture.png"', "iOSアプリのご案内の札の固定ロゴ（2026-11-06・ホーム・記事・フッターに置く）。同じサイト相対パス"],
    ["app/components/AppTopBanner.tsx", '"/icon-192.png?v=aperture"', "iPhone の Safari 以外の頁の上の帯のアプリのアイコン（2026-11-20・札 #666）。public/配下のサイト相対パス"],
    ["app/components/AuthPhotoBand.tsx", "AUTH_MARK_SRC", "ログイン・登録の画面の固定ロゴ（余白を切った印 `/logo-aperture-mark.png`・public/配下のサイト相対パス）"],
    ["app/layout.tsx", '"/logo-aperture.png"', "ヘッダーのロゴ（`public/` に置いた固定の絵。相対パスなので既にサイトのドメイン）"],
    ["app/components/ProfileNameMarks.tsx", "proMarkImage(style, size)", "Pro の印（`public/badges/` に置いた固定の SVG。相対パス）"],
    // `badgeImage` は季節の章で絵の無い年に null を返すので、一度変数に受けてから描く
    ["app/components/ProfileNameMarks.tsx", "src", "名前の横のメダル（`badgeImage`。`public/badges/` に置いた固定の WebP。相対パス）"],
    // メダルの棚と名前の横の設定（2026-10-11）。どれも `badgeImage`（同上）
    ["app/components/MedalShelf.tsx", "src", "メダルの棚の絵（`badgeImage`・同上）"],
    ["app/user/badges/NamePreview.tsx", "src", "名前の横の下見のメダル（`badgeImage`・同上）"],
    ["app/user/badges/NameSideSheet.tsx", "src", "持っているメダルの絵（`badgeImage`・同上）"],
    ["app/user/badges/page.tsx", "currentSrc", "いま名前の横に飾っているメダル（`badgeImage`・同上）"],
    ["app/components/NotificationsBell.tsx", "medalSrc", "メダルの通知の絵（`badgeImage`・同上）"],

    // (b) 端末の中にしか無い
    ["app/components/Thumb.tsx", "photo.blurDataURL", "ぼかしは data: URI"],
    ["app/photo/[id]/PhotoPageClient.tsx", "blurDataURL", "ぼかしは data: URI"],
    ["app/components/stories/StoriesBar.tsx", "draft.previewUrl", "下書きの blob: URL（まだ上げていない）"],
    ["app/components/stories/StoriesBar.tsx", "url", "長さを測るための blob: URL"],
    ["app/user/profile/page.tsx", "avatarPreview", "選んだ直後の data: URL"],
    ["app/user/profile/page.tsx", "coverPreview || currentCoverUrl", "選んだ直後の data: URL か、組み立てるところ（`profileCoverUrl`）で通した値"],
    ["app/user/light/page.tsx", "logo.x1", "Apple Weather の商標。Apple の配る画像をそのまま使う決まり（自分の配信ではない）"],
    ["app/user/light/page.tsx", "`${logo.x1} 1x, ${logo.x2} 2x, ${logo.x3} 3x`", "同上（1x・2x・3x）"],
    ["app/user/upload/page.tsx", "it.preview", "サムネ帯の blob: URL（まだ上げていない・端末の中だけ）"],
    ["app/feedback/page.tsx", "preview", "意見に添える写真の blob: URL（まだ上げていない・端末の中だけ）"],
    // 切り抜きプレビューは `app/components/CropFramePicker.tsx` へ切り出した
    // （アップロードと編集で共用）。**呼ぶ側で使い分ける**——
    // アップロードは端末の blob: URL をそのまま、編集は保存済みの URL を
    // `publicImageUrl` に通してから渡す
    ["app/components/CropFramePicker.tsx", "src", "切り抜きプレビュー（blob: URL も受け取る部品。通すのは呼ぶ側）"],
    ["app/users/ProfileQrSheet.tsx", "src", "QRコードは data: URL"],
    ["lib/utils/image.ts", "url", "圧縮の前に読む `URL.createObjectURL(file)`（端末の中だけ）"],

    // (c) 同じ部品の中で既に通している（描画で見るテストが対）
    ["app/components/Thumb.tsx", "fallback", "`publicImageUrl(photo.thumbSrc || photo.src)` を入れた変数"],
    ["app/components/Thumb.tsx", "avifSet", "`buildSrcSet` が1本ずつ通している"],
    ["app/components/Thumb.tsx", "webpSet", "`buildSrcSet` が1本ずつ通している"],
    ["app/components/UserAvatar.tsx", "url", "組み立てるところで通している"],
    ["app/user/profile/page.tsx", "currentAvatarUrl", "組み立てるところで通している"],
    ["app/components/ProfileCover.tsx", "url", "組み立てるところ（`profileCoverUrl`）で通している"],
    ["lib/hooks/useImagePreloader.ts", "url", "`preloadImage` の入口で通している（`useImagePreloader.origin.test.ts` が `Image` に入った値で見る）"],
];

const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const name of nodeFs.readdirSync(dir)) {
        if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
        const p = nodePath.join(dir, name);
        if (nodeFs.statSync(p).isDirectory()) out.push(...walk(p));
        else if (/\.tsx?$/.test(name)) out.push(p);
    }
    return out;
};

/**
 * **`lib/` も走査する。** 最初は `app/` だけ見ていて、
 * `lib/hooks/useImagePreloader.ts` の `img.src = src`（先読み）を
 * 取りこぼした——画面に出す側だけ揃えた結果、**同じ写真を2つのURLで
 * 落とす**状態を作っていた（レビューが実測）。入口は部品の外にもある。
 */
const ROOTS = ["app", "lib"];

const allSinks = (): Sink[] => {
    const out: Sink[] = [];
    for (const f of ROOTS.flatMap((r) => walk(nodePath.join(process.cwd(), r)))) {
        const rel = nodePath.relative(process.cwd(), f).split(nodePath.sep).join("/");
        out.push(...imageSinks(nodeFs.readFileSync(f, "utf8"), rel));
    }
    return out;
};

describe("画面に描く画像URLは、サイトのドメインに揃える", () => {
    const exempt = new Set(EXEMPT.map(([f, e]) => `${f}::${e}`));

    it("`publicImageUrl` を通していない入口は、一覧に載っているものだけ", () => {
        const stray = allSinks()
            .filter((s) => !s.expr.includes("publicImageUrl"))
            .filter((s) => !exempt.has(`${s.file}::${s.expr}`))
            .map((s) => `${s.file}  ${s.expr}`);
        expect(stray, "画像URLを生のまま描いている場所がある（通すか、理由を付けて一覧へ）").toEqual([]);
    });

    // **一覧が古くなったら落とす。** 消えた行を一覧に残しておくと、
    // あとから同じ式で足された入口をそこが黙って吸収する
    it("一覧の項目は全部いま実在する", () => {
        const present = new Set(allSinks().map((s) => `${s.file}::${s.expr}`));
        const gone = EXEMPT.filter(([f, e]) => !present.has(`${f}::${e}`)).map(([f, e]) => `${f}  ${e}`);
        expect(gone, "一覧に、もう無い場所が残っている").toEqual([]);
    });

    it("理由が書いてある", () => {
        expect(EXEMPT.filter(([, , why]) => why.trim().length < 5)).toEqual([]);
    });

    // 判定そのものが効くか。0件の状態では、壊れた検出器と正しい検出器が
    // 同じ答えを返す（台帳の型・コントラスト監査が同じ自己確認を持っている）
    describe("判定の自己確認", () => {
        it("生のまま渡している形を見つける", () => {
            const bad = `<img src={photo.thumbSrc || photo.src} alt="" />`;
            expect(imageSinks(bad, "x.tsx").map((s) => s.expr)).toEqual(["photo.thumbSrc || photo.src"]);
        });

        it("通してある形は挙げない", () => {
            const good = `<img src={publicImageUrl(photo.src)} alt="" />`;
            expect(imageSinks(good, "x.tsx").filter((s) => !s.expr.includes("publicImageUrl"))).toEqual([]);
        });

        it("`<source srcset>` と `img.src =` の代入も数える", () => {
            const src = `<source type="image/avif" srcSet={p.srcAvif} />\nconst img = new Image();\nimg.src = next.src;`;
            expect(imageSinks(src, "x.tsx").map((s) => s.expr).sort()).toEqual(["next.src", "p.srcAvif"]);
        });

        it("コメントの中の `<img src={x}>` では発火しない", () => {
            const commented = `{/* 以前は <img src={photo.src} /> と書いていた */}\n// <img src={photo.src} />\n<img src={publicImageUrl(photo.src)} alt="" />`;
            expect(imageSinks(commented, "x.tsx").filter((s) => !s.expr.includes("publicImageUrl"))).toEqual([]);
        });

        it("配信URLの組み立ても数える（変数に入れてから渡す形）", () => {
            const build = 'const u = CLOUDFRONT_URL ? `${CLOUDFRONT_URL}/profiles/${id}` : "";';
            expect(imageSinks(build, "x.tsx").map((s) => s.expr)).toEqual([build]);
            const wrapped = 'const u = publicImageUrl(`${CLOUDFRONT_URL}/profiles/${id}`);';
            expect(imageSinks(wrapped, "x.tsx").filter((s) => !s.expr.includes("publicImageUrl"))).toEqual([]);
        });

        // **`=>` の `>` でタグを切らない。** ここが「最初の `>` まで」だった間、
        // `onError` を先に書いた `<img>` が**丸ごと見落とされていた**
        // （このリポジトリの `<img>` はほとんどが `onError` を持つ）
        it("`onError={(e) => …}` の後ろにある src も数える", () => {
            const src = `<img\n  onError={(e) => { e.currentTarget.style.opacity = "0"; }}\n  src={p.thumbSrc || p.src}\n/>`;
            expect(imageSinks(src, "x.tsx").map((s) => s.expr)).toEqual(["p.thumbSrc || p.src"]);
        });

        it("next/image の `<Image>` も数える", () => {
            const src = `<Image src={photo.thumbSrc ?? photo.src} fill />`;
            expect(imageSinks(src, "x.tsx").map((s) => s.expr)).toEqual(["photo.thumbSrc ?? photo.src"]);
        });

        // `typeof s.src === "string"` を「代入」と読んでいた（`lib/` を
        // 走査対象に足した日に、実在しない入口として1件出た）
        it("`.src ===` の比較は代入と読まない", () => {
            const src = `if (typeof s.src === "string" && s.src) return s.src;`;
            expect(imageSinks(src, "x.tsx")).toEqual([]);
        });

        // 中身は**波括弧の対応**で切る（「最初の `}`」だと途中で切れる）
        it("入れ子の波括弧・テンプレートリテラルでも、式を最後まで取る", () => {
            const nested = `<img src={makeUrl({ id: 1 })} alt="" />`;
            expect(imageSinks(nested, "x.tsx").map((s) => s.expr)).toEqual(["makeUrl({ id: 1 })"]);
            const tpl = "<img src={`${CLOUDFRONT_URL}/profiles/${id}`} alt=\"\" />";
            expect(imageSinks(tpl, "x.tsx").map((s) => s.expr)).toContain("`${CLOUDFRONT_URL}/profiles/${id}`");
        });

        it("`https://` の `//` をコメントと読み違えない", () => {
            const withUrl = `const u = "https://example.com/a.jpg";\n<img src={u} alt="" />`;
            expect(imageSinks(withUrl, "x.tsx").map((s) => s.expr)).toEqual(["u"]);
        });
    });
});

/**
 * **作例の画像の読み込み元は許可リストのどれか**（2026-10-04・Flickr を足した日）。
 * 作例は `publicImageUrl` を通さない別オリジンの画像（上の EXEMPT の (a)）なので、
 * 代わりに「どこから読むか」を確定ファイルの全部で見る。
 */
describe("作例の画像の読み込み元（upload.wikimedia.org・live.staticflickr.com・このサイト）", () => {
    it("許可リストは3つだけ・確定ファイルの表示する1枚は全部そのどれか", async () => {
        const { SAMPLE_IMAGE_ORIGINS, SPOT_SAMPLES, toSpotSample } = await import("@/lib/data/spotSamples");
        const { siteConfig } = await import("@/lib/utils/seo");
        expect([...SAMPLE_IMAGE_ORIGINS]).toEqual(["https://upload.wikimedia.org", "https://live.staticflickr.com", new URL(siteConfig.url).origin]);
        // 1枚ずつ expect を呼ぶと作例の枚数（2026-10-08 に約 1 万枚）に比例して遅くなるので、
        // 外れたものを集めてから1回で比べる（見る範囲は同じ・全部）
        const allowed = new Set<string>(SAMPLE_IMAGE_ORIGINS);
        const outside: string[] = [];
        let n = 0;
        for (const { samples } of Object.values(SPOT_SAMPLES)) {
            for (const r of samples) {
                const s = toSpotSample(r);
                if (!s) continue;
                if (!allowed.has(new URL(s.src).origin)) outside.push(s.src);
                n++;
            }
        }
        expect(outside).toEqual([]);
        expect(n).toBeGreaterThan(0);
    }, 30_000);

    it("許可リストの外の画像は表示の形にならない（Flickr の旧ドメイン・ほかのサイト）", async () => {
        const { toSpotSample } = await import("@/lib/data/spotSamples");
        const flickr = {
            title: "T", source: { name: "Flickr" as const, url: "https://www.flickr.com/photos/u/123/" },
            thumbUrl: "https://live.staticflickr.com/65535/123_abcdef_b.jpg", width: 1024, height: 683,
            author: "A", license: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0/", pickedBy: "x",
        };
        expect(toSpotSample(flickr)).toBeTruthy();
        for (const thumbUrl of ["https://farm1.staticflickr.com/1/123_abcdef_b.jpg", "https://example.com/123_abcdef_b.jpg"]) {
            expect(toSpotSample({ ...flickr, thumbUrl }), thumbUrl).toBeUndefined();
        }
    });
});
