// lib/utils/collections.ts
// タグ / 場所 / カテゴリの集約（ランディング）ページ用の純関数ユーティリティ。
// fs や JSX を持たないため、サーバー・クライアント・テストのどこからでも読める。

import type { Photo } from "../data/photos";
import { dedupeCameraName } from "./cameraName";
import { sortByNewest } from "./photoOrder";
import { photoIsInLocation } from "./related";
import { stripLoneSurrogates } from "./text";

/**
 * 集約ページの種類。
 * **数えるときは必ずここの関数を通すこと**（撮影地は `photosInCollection` の緩い一致で束ねるので、素朴に数えると誤る）
 */
export type CollectionType = "tag" | "location" | "category" | "camera";

/** カテゴリの日本語表記を英語キーへ寄せる表（同じ内容を2つの URL に分けない。表記ゆれもここで吸収する） */
export const CATEGORY_ALIASES: Record<string, string> = {
    "風景": "landscape",
    "自然": "nature",
    "建築": "architecture",
    "建物": "architecture",
    "街": "street",
    // **決まった選択肢（`CATEGORY_CHOICES`）に載せた語は、ここにも要る**（載せないと別ページへ割れる）。
    // 代表の表示名は先に書いた方なので、選択肢に出す語を先に置く
    "人物": "people",
    "動物": "animal",
    "食べ物": "food",
    "ご飯": "food",
    "写真": "photography",
    "イラスト": "illustration",
    "デザイン": "design",
};

/**
 * **タグの決まった選択肢の別名表**（日本語 → 既にデータに在る英語スラッグ。同じページに寄せるため）。
 * カテゴリの表とは分ける——`winter` はカテゴリではない。
 *
 * ⚠️ **`TAG_CHOICES` と1対1で、それ以上には増やさない**（際限なく増える表は静かに古くなる）。
 * `tagChoices.test.ts` が両方向を見張る
 */
export const TAG_ALIASES: Record<string, string> = {
    "春": "spring", "夏": "summer", "秋": "autumn", "冬": "winter",
    "雪": "snow", "雨": "rain", "朝": "morning", "夜": "night", "夕焼け": "sunset",
    "海": "sea", "山": "mountain", "湖": "lake", "川": "river",
    "森": "forest", "空": "sky", "花": "flowers", "桜": "cherry", "紅葉": "autumn-leaves",
    "神社": "shrine", "公園": "park",
};

/**
 * カテゴリの表示名（スラッグ → 日本語）。複数の日本語が寄っていれば**表の先頭**（建築／建物 → 建築）。
 * 写真の生の値で決めない——並び順で見出しが変わる。`app/i18n/labels.ts` との一致はテストが縛る
 */
export function categoryDisplayName(slug: string): string | undefined {
    return Object.entries(CATEGORY_ALIASES).find(([, alias]) => alias === slug)?.[0];
}

/**
 * 保存されている生のカテゴリ値 → 画面に出す名前。`names` はスラッグで引く表なので、別名（「建物」）も
 * スラッグに寄せてから引く。表に無い値は生のまま返す
 */
export function categoryLabel(raw: string | undefined, names: Record<string, string>): string {
    const v = (raw ?? "").trim();
    if (!v) return "";
    return names[slugify(v, "category")] ?? v;
}

/**
 * スラッグの長さ（バイト）の上限。**スラッグはファイル名になる**（上限 255 バイト）ので、超えた値を誰か1人が
 * 保存しただけで `next build` が ENAMETOOLONG で落ち、サイト全体が更新できなくなる。
 * 切った結果が別の値とぶつかってページが混ざる方が、はるかにまし。表示に使う値は切らない
 */
const MAX_SLUG_BYTES = 200;

/** UTF-8 のバイト数（`Buffer` も `TextEncoder` も使わない。この関数は画面からも読む） */
function utf8Len(codePoint: number): number {
    if (codePoint < 0x80) return 1;
    if (codePoint < 0x800) return 2;
    if (codePoint < 0x10000) return 3;
    return 4;
}

/** バイト数で切る。**文字の途中では切らない**（孤立サロゲートを作らない） */
function clampSlugBytes(s: string): string {
    let out = "";
    let bytes = 0;
    for (const ch of s) {
        bytes += utf8Len(ch.codePointAt(0)!);
        // 切った先が区切りだと `旅行-` のような尻尾が残る
        if (bytes > MAX_SLUG_BYTES) return out.replace(/-+$/, "");
        out += ch;
    }
    return s;
}

/**
 * 値を URL スラッグへ正規化する（小文字化・trim・空白をハイフンに）。
 * 日本語はそのまま（URLでは percent-encoded）。**長さで切る**（下の理由）。
 */
export function slugify(value: string, type?: CollectionType): string {
    const base = normalizeForSearch(value);
    if (/^\.+$/.test(base)) return "";
    // **タグにも同じ別名表を当てる。** 同じ主題が別の言語で付いて2ページに割れると、どちらも枚数が届かず noindex になる
    if ((type === "category" || type === "tag") && Object.hasOwn(CATEGORY_ALIASES, base)) return CATEGORY_ALIASES[base];
    // **タグだけの表**（決まった選択肢のぶん）。カテゴリには当てない
    // ——`winter` はカテゴリではないので、`/category/winter` を作らない
    if (type === "tag" && Object.hasOwn(TAG_ALIASES, base)) return TAG_ALIASES[base];
    const cut = clampSlugBytes(base);
    // **切った結果が `.` だけになることもある。** 上の判定は切る前の値を
    // 見ているので、`"...(250個)x"` は全ドットではない → 通過 → 切ると
    // 全部ドットになる。同じ守りを切ったあとにもう一度当てる。
    return /^\.+$/.test(cut) ? "" : cut;
}

/**
 * 文字の正規化だけ（**長さで切らない**）。`slugify` の土台と、比べるだけの経路が使う。
 * `slugify` を比較に使うと、題＋説明＋撮影地をつないだ長い文字列の後ろが切れて必ず0件になる
 */
export function normalizeForSearch(value: string): string {
    return (value ?? "").toString().trim().toLowerCase()
        .replace(/\s+/g, "-")
        // **URL のパスに置けない文字を落とす**（`F/2.8`・`#旅` はごく普通の入力）。`/` `\` は書き出しのファイル名と
        // S3 のキーが食い違って永久に 404、`?` `#` は区切り、`%` は二重エンコードの入口
        .replace(/[/\\?#%]+/g, "-")
        // 制御文字も落とす（`\u0000` は書き出しの `mkdir` を落とす。`\s` には当たらない）
        .replace(/[\u0000-\u001F\u007F-\u009F]+/g, "-")
        // 孤立サロゲートも落とす。**リンクを組む側だけで掃除しない**——ページの実体の URL と食い違う
        .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (m) => (m.length === 2 ? m : ""))
        .replace(/-{2,}/g, "-")
        .replace(/^-+|-+$/g, "");
}

/**
 * タグの同一性を見るキー。表示は生のまま、**比べるときだけ**スラッグに寄せる（404 の救済が `?tags=<スラッグ>` に
 * 振り替えるので、生の値とスラッグが同じ画面に並ぶ）。
 * `slugify` が空を返す値（`###`）は生の小文字に落とす——空のまま比べると別々のタグが一致する
 */
export function tagKey(value: string | undefined): string {
    const raw = (value ?? "").toString().trim().toLowerCase();
    return slugify(raw, "tag") || raw;
}

/**
 * 検索エンジンに載せてよい最小の写真枚数（タグ・カテゴリ・機材）。これより薄いページを大量に載せると、
 * サイト全体の評価が下がる。**撮影地だけは別の線**（`MIN_INDEXABLE_LOCATION`）
 */
export const MIN_INDEXABLE_COUNT = 3;

/**
 * **撮影地だけは2枚から載せる。** 固有名詞で、その写真はこのサイトにしか無い＝具体語で上位を狙える唯一のページ。
 *
 * **1枚からにはしない**——その写真の個別ページと中身が同じになり、自分の2ページを競わせる。
 * 「ほかにこんな写真も」は枚数に数えない（そのページ固有の中身ではない）
 */
export const MIN_INDEXABLE_LOCATION = 2;

/** そのページを検索エンジンに載せてよいか */
export function isIndexableCollection(count: number, type: CollectionType): boolean {
    return count >= (type === "location" ? MIN_INDEXABLE_LOCATION : MIN_INDEXABLE_COUNT);
}

/**
 * 統合前の旧スラッグのうち、実際に写真が使っているもの。静的書き出しではリダイレクトが張れず、
 * 消すとハード404になるので、旧URLもページとして残して canonical で寄せる
 */
export function legacyCategorySlugs(photos: Photo[]): string[] {
    return legacyAliasSlugs(photos, (p) => [p.category]);
}

/** タグ側の旧スラッグ（`/tag/風景` を残す。理由はカテゴリと同じ） */
export function legacyTagSlugs(photos: Photo[]): string[] {
    return legacyAliasSlugs(photos, (p) => p.tags ?? []);
}

/** 別名表で統合された「統合前の名前」のうち、実際に写真が使っているもの */
function legacyAliasSlugs(photos: Photo[], pick: (p: Photo) => readonly unknown[]): string[] {
    const out = new Set<string>();
    for (const p of photos) {
        if (!isPublished(p)) continue;
        for (const v of pick(p)) {
            // **`slugify` が別名表を引くときと同じ正規化で引く**（`#風景` のような値を旧URLから漏らさない）
            const raw = normalizeForSearch(typeof v === "string" ? v : "");
            // 別名表に載っていて、かつ統合後の名前と違うものだけが「旧URL」
            const canonical = CATEGORY_ALIASES[raw];
            if (canonical && canonical !== raw) out.add(raw);
        }
    }
    return [...out];
}

/** ルートパラメータ（既にデコード済みのことが多いが念のため）を安全にデコードして正規化 */
function normalizeParam(slug: string, type?: CollectionType): string {
    return slugify(decodeURIComponentSafe(slug ?? ""), type);
}

/** 写真から、指定タイプの生の値（表示ラベル候補）を取り出す */
function valuesFor(p: Photo, type: CollectionType): string[] {
    if (type === "tag") {
        return (p.tags ?? []).map((t) => (t ?? "").toString().trim()).filter(Boolean);
    }
    if (type === "location") {
        return p.location ? [p.location.toString().trim()].filter(Boolean) : [];
    }
    if (type === "camera") {
        // **`dedupeCameraName` を必ず通す**——保存済みの値の二重のメーカー名で、同じ機種が2つに割れる
        const camera = dedupeCameraName(p.exif?.camera);
        return camera ? [camera] : [];
    }
    // category
    return p.category ? [p.category.toString().trim()].filter(Boolean) : [];
}

const isPublished = (p: Photo) => p.published !== false;

/** その撮影地に含まれる公開写真 */
const photosAt = (photos: Photo[], label: string) => photos.filter((p) => isPublished(p) && photoIsInLocation(p.location, label));

/**
 * 代表の表記を決める共通の規則: **いちばん多く使われた生表記 → 同数なら文字順**（`ownValues.ts` と同形）。
 * 一覧のチップと、飛んだ先の見出しは同じ字でなければならないので、規則はここ1つに置く。
 * 「最初に当たった表記」にすると、写真を1枚投稿しただけで H1 が変わる
 */
function pickRepresentative(votes: Map<string, number>): string | undefined {
    if (votes.size === 0) return undefined;
    // 🔴 言葉（"ja"）を必ず書く（下の `collectEntries` の並びも）。省くと書き出し（英語の設定）と日本語のブラウザで順が変わり、
    // 同数のときに題の字や「探す」の撮影地の顔ぶれが食い違って、水和が失敗する（2026-12-23）
    return [...votes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"))[0][0];
}

/** 集約エントリのラベル（カテゴリだけは日本語の表示名を優先する） */
function entryLabel(type: CollectionType, slug: string, votes: Map<string, number>): string {
    return (type === "category" && categoryDisplayName(slug)) || pickRepresentative(votes) || slug;
}

export type CollectionEntry = { slug: string; label: string; count: number };

/**
 * 全写真から、指定タイプの一意な集約エントリ（slug / 代表ラベル / 件数）を集める。
 * 同一写真内での重複はカウントしない。件数降順・slug 昇順で安定ソート。
 */
export function collectEntries(photos: Photo[], type: CollectionType): CollectionEntry[] {
    const bySlug = new Map<string, { votes: Map<string, number>; count: number }>();
    for (const p of photos) {
        if (!isPublished(p)) continue;
        const seen = new Set<string>();
        for (const v of valuesFor(p, type)) {
            const slug = slugify(v, type);
            if (!slug) continue;
            const cur = bySlug.get(slug) ?? { votes: new Map<string, number>(), count: 0 };
            // **表記の票は、畳む前に必ず数える。** `seen` の後ろに置くと、
            // 1枚の中で2通り書いた片方の票だけが入る（`ownValues.ts` が
            // 同じ場所で踏んで直した形）
            cur.votes.set(v, (cur.votes.get(v) ?? 0) + 1);
            // 件数は写真1枚につき1回だけ
            if (!seen.has(slug)) {
                seen.add(slug);
                cur.count++;
            }
            bySlug.set(slug, cur);
        }
    }
    return [...bySlug.entries()]
        .map(([slug, { votes, count }]) => {
            const label = entryLabel(type, slug, votes);
            // 撮影地の件数は `photosInCollection` と**同じ関数**で数える（`photoIsInLocation`）。
            // 1件ずつの加算だと、見出しの「（N枚）」・並ぶ枚数・noindex の判定が食い違う
            return { slug, label, count: type === "location" ? photosAt(photos, label).length : count };
        })
        .sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug, "ja"));
}

/**
 * その集約ページに載る公開写真。**新しい順に並べて返す**（並べ方を入力の配列に任せない）。
 *
 * **撮影地だけは包含で見る（`photoIsInLocation`）**——「パリ」「パリ, フランス」のように入れ子の書き方が混ざる。
 * **向きがある**: 広い方の写真を狭いページに載せない
 */
export function photosInCollection(photos: Photo[], type: CollectionType, slug: string): Photo[] {
    const target = normalizeParam(slug, type);
    if (!target) return [];
    if (type === "location") {
        return sortByNewest(photosAt(photos, labelForSlug(photos, "location", slug)));
    }
    return sortByNewest(photos.filter((p) => isPublished(p) && valuesFor(p, type).some((v) => slugify(v, type) === target)));
}

/** slug に対応する代表表示ラベル（`pickRepresentative` の規則）。無ければデコードした slug。 */
export function labelForSlug(photos: Photo[], type: CollectionType, slug: string): string {
    const target = normalizeParam(slug, type);
    // **日本語の表示名を当てるのはカテゴリだけ。タグには当てない。** `/category/architecture` が既に「建築の写真」を
    // 名乗っているので、同じ名前のページが2つできる（`collections.test.ts` が守っている）
    if (type === "category") {
        const name = categoryDisplayName(target);
        if (name) return name;
    }
    // **数えるのは公開写真だけ**——並んでいる写真のどれにも無い字が見出しになりうる
    const votes = new Map<string, number>();
    for (const p of photos) {
        if (!isPublished(p)) continue;
        for (const v of valuesFor(p, type)) {
            if (slugify(v, type) !== target) continue;
            votes.set(v, (votes.get(v) ?? 0) + 1);
        }
    }
    return pickRepresentative(votes) || decodeURIComponentSafe(slug);
}

const TYPE_PATH: Record<CollectionType, string> = { tag: "tag", location: "location", category: "category", camera: "camera" };

/** 集約ページの相対 URL（/tag/<encoded slug> 等） */
export function collectionPath(type: CollectionType, slug: string): string {
    // slug は「素の値」でも「エンコード済み」でも来る。一度デコードしてから1回だけエンコードする
    // （二重にすると、存在しない URL を canonical に出す）
    return `/${TYPE_PATH[type]}/${encodeURIComponent(stripLoneSurrogates(decodeURIComponentSafe(slug ?? "")))}`;
}

/** そのページの**正規URL**（旧スラッグなら統合後を指す）。canonical と JSON-LD の両方がこれを使う */
export function canonicalCollectionPath(type: CollectionType, slug: string): string {
    // タグも別名表で統合するので、旧スラッグの canonical は統合後へ向ける
    const canonicalSlug = type === "category" || type === "tag" ? slugify(decodeURIComponentSafe(slug), type) : slug;
    return collectionPath(type, canonicalSlug);
}

/**
 * **その種別を全部並べた索引ページ**の相対 URL（`/category` `/location` `/camera`）。
 * トップから `/category/*` などへの道はこれだけ（柱の行き先の `/search` は robots.txt で拒否している）。
 *
 * `/tag` は作っていない。作るならサイトマップ（`lib/server/sitemap.ts`）と `isIndexableCollectionIndex` も一緒に
 */
export function collectionIndexPath(type: CollectionType): string {
    return `/${TYPE_PATH[type]}`;
}

/**
 * 索引ページを検索に載せるか。見るのは写真の枚数ではなく**並ぶエントリの件数**
 * ——1〜2件しか無い索引は、その個別ページと中身がほぼ同じになる
 */
export function isIndexableCollectionIndex(entryCount: number): boolean {
    return entryCount >= MIN_INDEXABLE_COUNT;
}

const KIND_JA: Record<CollectionType, string> = { tag: "タグ", location: "撮影地", category: "カテゴリ", camera: "カメラ" };

/** 索引ページの見出し・メタ文言。`collectionCopy` と同じ組み方に揃える */
export function collectionIndexCopy(type: CollectionType, count: number): CollectionCopy {
    const heading =
        type === "location" ? "撮影地から写真を探す"
            : type === "camera" ? "カメラから写真を探す"
                : type === "category" ? "カテゴリから写真を探す"
                    : "タグから写真を探す";
    const title = `${heading}${count ? `（${count}件）` : ""}`;
    const description =
        type === "location"
            ? `このサイトに写真がある撮影地${count ? `${count}か所` : ""}の一覧です。地名から、その場所で撮られた旅の写真をまとめて見られます。`
            : type === "camera"
                ? `このサイトに作例があるカメラ${count ? `${count}機種` : ""}の一覧です。機種名から、そのカメラで撮られた写真と撮影設定を見られます。`
                : type === "category"
                    ? `このサイトの写真のカテゴリ${count ? `${count}件` : ""}の一覧です。風景、街、食べ物などの分類から旅の写真をたどれます。`
                    : `このサイトで使われているタグ${count ? `${count}件` : ""}の一覧です。`;
    return { title, description, heading, breadcrumb: `${KIND_JA[type]}の一覧` };
}

export type CollectionCopy = { title: string; description: string; heading: string; breadcrumb: string };

/** ランディングページの見出し・メタ文言（日本語主体・ページ固有の導入文つき） */
export function collectionCopy(type: CollectionType, label: string, count: number): CollectionCopy {
    const heading =
        type === "location" || type === "category" ? `${label}の写真`
            : type === "camera" ? `${label} で撮った写真`
                : `#${label} の写真`;
    // 見出しと同じ組み方にする。種別を出し分けないと、`/tag/風景` と `/category/風景` の `<title>` が同じになる。
    // サイト名は app/layout.tsx の `template` が付ける
    const title = `${heading}${count ? `（${count}枚）` : ""}`;
    const description =
        type === "camera"
            // 機材名で検索する人に向けた文。作例・設定（絞り・シャッター速度・ISO）が
            // このページの中身なので、それを名指しする
            ? `${label} で撮影した旅の写真${count ? `${count}枚` : ""}を掲載。絞り、シャッター速度、ISO、レンズなどの撮影設定と撮影地つきで、実際の作例をまとめています。${label} の作例をお探しの方へ。`
            : type === "location"
            ? `${label}で撮影した旅の写真${count ? `${count}枚` : ""}を掲載。現地で切り取った風景やスナップを、撮った場所とカメラが分かる形で紹介します。${label}への旅の参考にどうぞ。`
            : type === "category"
                ? `${label}カテゴリの旅写真${count ? `${count}枚` : ""}を掲載。国内外の旅先で撮影した${label}の作品を、撮った場所やカメラと合わせて見られます。`
                : `「${label}」に関する旅の写真${count ? `${count}枚` : ""}を掲載。${label}のタグが付いた作品を、撮った場所とカメラが分かる形でまとめています。`;
    return { title, description, heading, breadcrumb: `${KIND_JA[type]}: ${label}` };
}

/**
 * 同タイプの他の集約エントリ（現在の slug を除く・件数順）。
 * ランディングページ同士の相互リンク（孤立防止・回遊）に使う。
 */
export function relatedEntries(photos: Photo[], type: CollectionType, slug: string, limit = 12): CollectionEntry[] {
    const current = slugify(decodeURIComponentSafe(slug), type);
    return collectEntries(photos, type)
        .filter((e) => e.slug !== current)
        .slice(0, limit);
}

function decodeURIComponentSafe(s: string): string {
    try {
        return decodeURIComponent(s);
    } catch {
        return s;
    }
}
