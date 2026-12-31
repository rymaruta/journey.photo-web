import type { Photo } from "../data/photos";
import { compareNewest, sortByNewest } from "./photoOrder";
import { tagKey, slugify } from "./collections";
import { haversineKm } from "./journey";

// 写真ページの回遊導線に使う「関連写真」の選定ロジック。
// ビルド時の photos.json（+ APIの最新一覧）だけで計算でき、API追加は不要。

/** 場所名を緩く正規化して比較する（前後空白・大文字小文字・全角空白を無視） */
function normalizeLocation(loc?: string): string {
    return (loc ?? "").trim().toLowerCase().replace(/\s+/g, "");
}

/** 行政区分の字（「福岡**県**」「神戸**市**」）。名前の区切りとして扱う */
const ADMIN_SUFFIX = /[都道府県市区町村郡]/;

/** 撮影地を語に割る（「,」「、」空白・括弧で区切る。小文字にそろえる） */
function locationTokens(loc?: string): string[] {
    return (loc ?? "").toLowerCase().split(/[,、，()（）\s]+/).filter(Boolean);
}

/**
 * 語 `t` の中に地名 `l` が**名前として**含まれるか（2026-09-30）。
 *
 * 字の包含だけで見ると、「福岡」が「白石市**福岡**八宮」（宮城県の大字）に当たり、
 * 蔵王キツネ村の写真が `/location/福岡` に載っていた（owner の指摘・本番で確認）。
 * 名前の前後が語の端か行政区分の字（都道府県市区町村郡）のときだけ認める:
 *
 *     「東京都」に「東京」       ○（後ろが「都」）
 *     「兵庫県神戸市」に「神戸」 ○（前が「県」・後ろが「市」）
 *     「福岡県福岡市」に「福岡」 ○
 *     「福岡八宮」に「福岡」     ✗（後ろが「八」）
 *     「東京都」に「京都」       ✗（前が「東」）
 */
function nameInToken(t: string, l: string): boolean {
    for (let k = t.indexOf(l); k !== -1; k = t.indexOf(l, k + 1)) {
        const end = k + l.length;
        const before = k === 0 || ADMIN_SUFFIX.test(t[k - 1]);
        const after = end === t.length || ADMIN_SUFFIX.test(t[end]) || ADMIN_SUFFIX.test(l[l.length - 1]);
        if (before && after) return true;
    }
    return false;
}

/**
 * 撮影地 `inner` が、地名 `outer` を**語の並びとして**含むか（向きがある）。
 * `outer` の語が `inner` の語の中に同じ順で現れること（「パリ, フランス」は
 * 「オペラ座, パリ, イル＝ド＝フランス, フランス」に含まれる）。語の中の名前（`nameInToken`）も見る。
 *
 * 2026-12-30: 間に町名・郡・州が挟まってもよく、`outer` の「日本」と郵便番号は見ない。保存する字を
 * 「富士吉田市（山梨県）」に短くしたので、住所のまま保存した「富士吉田市, 山梨県, 403-8601, 日本」と互いに載せる
 */
function locationContains(inner?: string, outer?: string): boolean {
    if (normalizeLocation(inner).length < 2 || normalizeLocation(outer).length < 2) return false;
    const it = locationTokens(inner);
    const all = locationTokens(outer);
    const named = all.filter((o) => !/^(日本|japan|〒?\d{3}-\d{4})$/.test(o));
    const ot = named.length > 0 ? named : all;
    let i = 0;
    return ot.length > 0 && ot.every((o) => {
        while (i < it.length && it[i] !== o && !nameInToken(it[i], o)) i++;
        return i++ < it.length;
    });
}

/**
 * 2つの場所名が「同じ場所」とみなせるか（完全一致 or 一方が他方を**名前として**含む）。
 * 写真ページの回遊のための緩い判定で、向きを見ない。**集約ページには使えない**——そちらは `photoIsInLocation`
 */
export function sameLocation(a?: string, b?: string): boolean {
    const na = normalizeLocation(a);
    const nb = normalizeLocation(b);
    if (na.length < 2 || nb.length < 2) return false;
    return na === nb || locationContains(a, b) || locationContains(b, a);
}

/**
 * その写真は `/location/<見出し>` のページに載るか。条件は「**写真の撮影地が、ページの見出しと同じか、より細かい**」
 * （**向きがある**）:
 *
 *     ページ「フィンランド」        ← 写真「ヘルシンキ, フィンランド」   ○
 *     ページ「ヘルシンキ, フィンランド」← 写真「フィンランド」            ✗
 *
 * 対称の `sameLocation` を使うと、別の場所の写真で枚数を水増しして `MIN_INDEXABLE_LOCATION` を通り抜ける
 */
export function photoIsInLocation(photoLocation?: string, pageLabel?: string): boolean {
    const photo = normalizeLocation(photoLocation);
    const page = normalizeLocation(pageLabel);
    if (photo.length < 2 || page.length < 2) return false;
    // 空白の有無で語の割れ方が変わる同じ名前（「東京渋谷」と「東京 渋谷」）は同じ
    return photo === page || locationContains(photoLocation, pageLabel);
}

// 並べ替えは lib/utils/photoOrder.ts に1本化した（ホーム・集約ページと
// 同じ規則にする。逆にすると、一覧で隣にあった写真と「次の写真」が
// 食い違う——撮影日と投稿日は普通ズレるため）。

/** 公開写真だけに絞る（published===false を除外） */
function isPublic(p: Photo): boolean {
    return p.published !== false && !!p.src;
}

/**
 * 同じ投稿者の他の写真（新しい順）。current自身は除く。
 */
export function sameAuthorPhotos(current: Photo, all: Photo[], limit = 8): Photo[] {
    const owner = current.userId;
    if (!owner) return [];
    return all
        .filter((p) => p.id !== current.id && isPublic(p) && p.userId === owner)
        .sort(compareNewest)
        .slice(0, limit);
}

/**
 * 同じ場所の写真（新しい順）。current自身と非公開・ストーリーを除く。
 * **同一投稿者は除かない**（下の実装コメント参照。以前この JSDoc が
 * 「同一投稿者の写真は除く」と逆のことを書いていた）。
 */
export function sameLocationPhotos(
    current: Photo,
    all: Photo[],
    limit = 8,
    exclude?: ReadonlySet<string>,
): Photo[] {
    const loc = current.location;
    if (!loc || normalizeLocation(loc).length < 2) return [];
    return all
        .filter(
            (p) =>
                p.id !== current.id &&
                // **除外は上限で切る前にかける。** あとから間引くと、
                // 同じ場所の写真が9枚あっても「8枚取って重複を落として3枚」
                // のように、出せるはずの写真が出なくなる
                !exclude?.has(p.id) &&
                isPublic(p) &&
                // **同一投稿者を除かない。** 投稿者が実質1人なので、この条件が
                // あると常に偽になり、out/photo/*.html 30枚すべてで
                // 「同じ場所の写真」が1件も出ていなかった（実測 0/30）。
                // SEO のために作った内部リンク面が丸ごと死んでいた。
                sameLocation(p.location, loc),
        )
        .sort(compareNewest)
        .slice(0, limit);
}

/** 「この近くで撮られた写真」の半径（km）。アプリの `NearbyPhotos.defaultRadius` と同じ */
export const NEARBY_RADIUS_KM = 5;

/** 正確な座標（地名から引いたおおよその座標ではない）を持っているか */
function exactCoords(p: Photo): { lat: number; lng: number } | null {
    const c = p.coords;
    if (!c || p.geoApprox || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return null;
    return c;
}

/**
 * **この近くで撮られた写真**（アプリの `NearbyPhotos.around`）。
 * **座標の無い写真・おおよその座標（`geoApprox`）の写真は、中心にも候補にもしない**
 * ——地名から引いた街の中心どうしは「近い」と言えない。近い順、同じ距離なら新しい順
 */
export function nearbyPhotos(current: Photo, all: Photo[], limit = 8, radiusKm = NEARBY_RADIUS_KM): Photo[] {
    const center = exactCoords(current);
    if (!center) return [];
    const scored: { p: Photo; km: number }[] = [];
    for (const p of all) {
        if (p.id === current.id || !isPublic(p)) continue;
        const c = exactCoords(p);
        if (!c) continue;
        const km = haversineKm(center, c);
        if (km <= radiusKm) scored.push({ p, km });
    }
    return scored
        .sort((a, b) => a.km - b.km || compareNewest(a.p, b.p))
        .slice(0, limit)
        .map((s) => s.p);
}

/**
 * 一覧の並び（新しい順）における前後の写真。
 * ホームの既定ソートと同じ「新しい順」で隣接するものを返す。
 * 端はループしない（先頭のprev/末尾のnextはnull）。
 */
export function adjacentPhotos(
    current: Photo,
    all: Photo[],
): { prev: Photo | null; next: Photo | null } {
    const ordered = all.filter(isPublic).sort(compareNewest);
    const idx = ordered.findIndex((p) => p.id === current.id);
    if (idx === -1) return { prev: null, next: null };
    return {
        prev: idx > 0 ? ordered[idx - 1] : null,
        next: idx < ordered.length - 1 ? ordered[idx + 1] : null,
    };
}

/**
 * 写真ページの回遊セクション（同じ投稿者 / 同じ場所）。**場所側は、投稿者側に出したものを除く**
 * （同じ画面に上下で並ぶので、同じサムネイルが2度出る）。
 * 静的生成とクライアントの両方がこれを使う——片方だけ直すと、水和の前後で中身が変わる
 */
export function relatedSections(
    current: Photo,
    all: Photo[],
    limit = 8,
): { author: Photo[]; location: Photo[] } {
    const author = sameAuthorPhotos(current, all, limit);
    const shown = new Set(author.map((p) => p.id));
    return { author, location: sameLocationPhotos(current, all, limit, shown) };
}


/**
 * 集約ページの「ほかにこんな写真も」（**そのページに出ていない、近い写真**）。1〜2枚のページを行き止まりにしない。
 * **「索引に載せてよい」の根拠にはしない**（そのページ固有の中身ではない）。
 * 近さは共有するタグとカテゴリで測る。撮影地は足さない（同じ場所の写真が二重に出る）。並びは決定的にする
 */
export function relatedCollectionPhotos(
    shown: Photo[],
    all: Photo[],
    limit = 6,
): Photo[] {
    if (shown.length === 0) return [];
    const here = new Set(shown.map((p) => p.id));
    const tags = new Set<string>();
    const cats = new Set<string>();
    for (const p of shown) {
        for (const t of p.tags ?? []) if (typeof t === "string" && t.trim()) tags.add(tagKey(t));
        const c = typeof p.category === "string" ? p.category.trim() : "";
        if (c) cats.add(slugify(c, "category"));
    }
    if (tags.size === 0 && cats.size === 0) return [];

    const scored: Array<{ p: Photo; score: number }> = [];
    for (const p of all) {
        if (here.has(p.id) || p.published === false) continue;
        let score = 0;
        for (const t of p.tags ?? []) {
            if (typeof t === "string" && t.trim() && tags.has(tagKey(t))) score += 1;
        }
        const c = typeof p.category === "string" ? p.category.trim() : "";
        if (c && cats.has(slugify(c, "category"))) score += 2;
        if (score > 0) scored.push({ p, score });
    }
    // **同点の決着まで書く**——`slice` の前に順序が決まっていないと、載る写真が `all` の並び順で変わる
    return sortByNewest(
        scored.sort((a, b) => b.score - a.score || compareNewest(a.p, b.p))
            .slice(0, limit).map((x) => x.p),
    );
}

/**
 * 回遊リンクに要る項目だけに絞る（props は全写真ページの HTML に埋め込まれる）。
 * **消す側ではなく残す側を並べる**——「要らないものを消す」形だと、新しい項目が増えた日に黙って載る
 */
const THUMB_FIELDS = ["src", "thumbSrc", "thumbSm", "thumbAvif", "thumbSmAvif", "thumbMdAvif", "blurDataURL"] as const;
/**
 * 回遊リンク（関連写真の帯・近くの写真・前後）が読む項目。
 * `alt` / `location` は画像の alt（`photoAltText`）のため（2026-10-22）。落としていた間は、題の無い写真の
 * alt が全部「写真」になっていた（本番の写真ページで4枚・GSC の画像検索に名前が乗らない）
 */
const LINK_FIELDS = ["id", "title", "dominantColor", "alt", "location"] as const;
/**
 * グリッド（`GalleryGrid`）が追加で読むもの。
 *   `focalPoint` … 切り抜きの中心
 *   `category`   … hover で出す分類名
 *   `alt` / `location` … `photoAltText` が読む（題＋撮影地で alt を組む）
 */
const GRID_FIELDS = ["focalPoint", "category", "alt", "location",
    // **1投稿に複数枚の「1/N」。** 落とすと集約ページと関連写真の帯でだけ
    // 枚数が出ない（画面は正しく出るので気づけない——`Thumb` の props を
    // 絞りすぎて水和後にサムネが消えた `24f9df2c` と同じ形）。
    // **これは一覧が読む項目**なので `GRID_FIELDS` 側に置く
    "extraImages",
    // **集約の頁の並べ替えと先頭の1枚の字**（2026-10-31 束 2・iOS の板 12）。
    //   `likes` … 「人気」の並べ替えと、先頭の1枚の右下のいいねの数
    //   `createdAt` / `date` … 「新着」「撮影日」の並べ替え（EXIF は重いので載せない＝`date` の無い写真は撮影日の末尾）
    //   `displayName` … 先頭の1枚の「@撮った人」
    "likes", "createdAt", "date", "displayName",
    // **写真の縦横の比**（`PhotoColumns` の枠と、`Thumb` の派生の選び方）。落とすと、大きさの分かる写真まで
    // 「分からない写真」の 4:3 の枠に黒い余白つきで収まる
    "width", "height", "aspectRatio"] as const;

function pick(p: Photo, keys: readonly string[]): Photo {
    const out: Record<string, unknown> = {};
    for (const k of keys) {
        const v = (p as unknown as Record<string, unknown>)[k];
        if (v !== undefined) out[k] = v;
    }
    return out as unknown as Photo;
}

export function slimForLinks(p: Photo): Photo {
    return pick(p, [...LINK_FIELDS, ...THUMB_FIELDS]);
}

/**
 * 名前の横や上に**写真だけ**を出す札と行（撮影地の索引、近くの撮影地）に要る項目。題や撮影地は札の側が字で持つ。
 * 56 の行は 256 の派生だけでよい（`row`）。50 行並ぶ頁の HTML が、使わない URL で重くならない
 */
export function slimForCover(p: Photo, row = false): Photo {
    if (!p.thumbSrc) return pick(p, ["id", ...THUMB_FIELDS]);
    return pick(p, row ? ["id", "thumbSrc", "thumbSm", "thumbSmAvif"] : ["id", "thumbSrc", "thumbSm", "thumbAvif", "thumbSmAvif", "width", "height"]);
}

/**
 * 集約ページのグリッドに要る項目だけに絞る。
 *
 * 集約ページ（`/tag/*` `/location/*` `/category/*` `/camera/*` ＝約86ページ）も
 * 写真オブジェクトを丸ごと props に渡していた。実測:
 *
 *     /category/landscape  67.7KB → gzip 15.0KB
 *       description 19回 / exif 15回 / tags 16回 / userId 16回
 *
 * グリッドが読むのは `id` / `title` / `dominantColor` / `focalPoint` /
 * `category` と、`photoAltText` の `alt` / `location`、それに `Thumb` の6項目。
 * **JSON-LD は絞る前の `matched` から作る**ので影響しない。
 */
export function slimForGrid(p: Photo): Photo {
    return pick(p, [...LINK_FIELDS, ...THUMB_FIELDS, ...GRID_FIELDS]);
}

/**
 * **その場で拡大する画面（`GalleryModal`）が追加で読む項目。**
 * 🔴 落ちても例外にならず、説明文や撮影情報が**黙って空のまま**出る。`viewerFields.test.ts` が
 * `GalleryModal` のソースと突き合わせて見張る
 */
const VIEWER_FIELDS = [
    "description",      // 本文
    "exif",             // 撮影情報
    "userId", "displayName", "photographer", "uploaderUsername",  // 撮った人
    "license",          // 利用条件
    "song",             // BGM
    "commentCount",     // コメント件数
    "likes",            // いいねの初期値（`usePhotoLikes` に渡る）
    "width", "height",  // スマホで写真の高さを縦横比から決める（`phoneImageHeight`・2026-11-15）
    "coords", "geoApprox",  // 地図リンクと、その位置が推定かどうか
    // **人が入れた地図リンク**（`getPreferredMapLink` が読む）。🔴 ビューアのソースには綴りが出てこないので、
    // 見張りは描いたものを突き合わせる `GalleryModal/__tests__/slimParity.test.tsx`
    "mapLinks",
    "srcAvif",          // 原寸の AVIF
] as const;

/**
 * その場で拡大する画面に渡す写真（グリッドのぶん ＋ ビューアのぶん）。
 * **グリッドとビューアで配列を分けない**——`currentIndex` の指す先が食い違いうる
 */
export function slimForViewer(p: Photo): Photo {
    return pick(p, [...LINK_FIELDS, ...THUMB_FIELDS, ...GRID_FIELDS, ...VIEWER_FIELDS]);
}

/** 見張り（`viewerFields.test.ts`）が突き合わせる、ビューアに渡る項目の全体 */
export const VIEWER_KEPT_FIELDS: readonly string[] = [
    ...LINK_FIELDS, ...THUMB_FIELDS, ...GRID_FIELDS, ...VIEWER_FIELDS,
];

/** 写真ページに焼き込む回遊リンクの材料（**絞ったもの**） */
export type InitialRelated = {
    author: Photo[];
    location: Photo[];
    prev: Photo | null;
    next: Photo | null;
    /** この近くで撮られた写真（`nearbyPhotos`） */
    nearby: Photo[];
};

/**
 * 写真ページに渡す回遊リンクを組み立てる。**絞る処理を呼び出し側に置かない**
 * ——サーバーコンポーネントの中の `map(slimForLinks)` を消しても、テストから気づけない
 */
export function initialRelatedFor(current: Photo, all: Photo[], limit = 8): InitialRelated {
    const sections = relatedSections(current, all, limit);
    const adjacent = adjacentPhotos(current, all);
    return {
        author: sections.author.map(slimForLinks),
        location: sections.location.map(slimForLinks),
        prev: adjacent.prev ? slimForLinks(adjacent.prev) : null,
        next: adjacent.next ? slimForLinks(adjacent.next) : null,
        nearby: nearbyPhotos(current, all, limit).map(slimForLinks),
    };
}
