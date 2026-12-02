// lib/data/prefectures.ts
//
// **都道府県の表。** `content/spots.json` の `region.prefecture` に書く名前と、
// URL に使うスラッグ（ローマ字）・地方の対応を1か所に持つ。
//
// ## なぜ要るのか
//
// 🔴 `/spots` に全件を並べると、**索引そのものが重くなる**。実測（2026-09-24）で
// 1件あたり 1,809 バイトなので、目標の「各県30件」（約1,410件）まで伸ばすと
// 索引だけで**約2.4MB**。`scripts/deploy-static-site.js` は HTML を
// `no-cache`（毎回たしかめる） で配る（`isHtmlOrTxt`）ので、**訪問のたびに**落ちる。
//
// だから `/spots` は**都道府県の一覧**にし、スポットの一覧は
// `/spots/area/<スラッグ>` に分ける。分けたあとの実測（台帳134件）は
// `out/spots.html` が 58,404 バイト（さらに74.6%減）で、区画のページは
// 38〜47KB。1ページ30件でも約92KB で頭打ちになる。
//
// **目標は県ごとに100件（2026-10-30 owner「理想は県ごとに100」・国内 約4,700件）。**
// 1ページは 38KB ＋ 100×1.8KB ≒ 約220KB。全件を1ページに並べたら約8.5MB で、
// 県で分けたことがそのまま効く。
//
// ## 検索での面積
//
// おまけではなく本題でもある——`CLAUDE.md` の「集約ページを厚くして検索に
// 出せるようにすること」がそのまま当てはまる。「北海道 撮影スポット」のような
// 語で着地できるページが47枚増える。
//
// ⚠️ **名前は台帳の綴りと1字でも違ってはいけない。** 違うと `byPrefecture` が
// 拾えず、そのスポットがどの県のページにも出なくなる。見張りは
// `lib/data/__tests__/spotsLedger.test.ts`（台帳側）と
// `lib/data/__tests__/prefectures.test.ts`（この表そのもの）。

/**
 * 地方の**鍵**（8地方区分・北から南）。台帳と頁の中の鍵、季節やテーマの地方別の頁の URL（`spotTopics.ts` の `REGION_SLUGS`）が読む。
 * **画面で県を地方に分けて並べるときは、これではなく `PREFECTURE_AREAS`（9地方）を使う**（2026-12-02）
 */
export const REGIONS = [
    "北海道", "東北", "関東", "中部", "近畿", "中国", "四国", "九州・沖縄",
] as const;
export type RegionName = (typeof REGIONS)[number];

export type Prefecture = {
    /** 台帳（`content/spots.json`）の `region.prefecture` と**完全に同じ綴り** */
    name: string;
    /** URL に使う。`/spots/area/<slug>` */
    slug: string;
    nameEn: string;
    region: RegionName;
};

/**
 * 47都道府県。**JIS の順（北から南）** で並べる。
 * `slug` はローマ字（長音は伸ばさない綴り——`hyogo`・`oita`・`kochi`）。
 */
export const PREFECTURES: Prefecture[] = [
    { name: "北海道", slug: "hokkaido", nameEn: "Hokkaido", region: "北海道" },
    { name: "青森県", slug: "aomori", nameEn: "Aomori", region: "東北" },
    { name: "岩手県", slug: "iwate", nameEn: "Iwate", region: "東北" },
    { name: "宮城県", slug: "miyagi", nameEn: "Miyagi", region: "東北" },
    { name: "秋田県", slug: "akita", nameEn: "Akita", region: "東北" },
    { name: "山形県", slug: "yamagata", nameEn: "Yamagata", region: "東北" },
    { name: "福島県", slug: "fukushima", nameEn: "Fukushima", region: "東北" },
    { name: "茨城県", slug: "ibaraki", nameEn: "Ibaraki", region: "関東" },
    { name: "栃木県", slug: "tochigi", nameEn: "Tochigi", region: "関東" },
    { name: "群馬県", slug: "gunma", nameEn: "Gunma", region: "関東" },
    { name: "埼玉県", slug: "saitama", nameEn: "Saitama", region: "関東" },
    { name: "千葉県", slug: "chiba", nameEn: "Chiba", region: "関東" },
    { name: "東京都", slug: "tokyo", nameEn: "Tokyo", region: "関東" },
    { name: "神奈川県", slug: "kanagawa", nameEn: "Kanagawa", region: "関東" },
    { name: "新潟県", slug: "niigata", nameEn: "Niigata", region: "中部" },
    { name: "富山県", slug: "toyama", nameEn: "Toyama", region: "中部" },
    { name: "石川県", slug: "ishikawa", nameEn: "Ishikawa", region: "中部" },
    { name: "福井県", slug: "fukui", nameEn: "Fukui", region: "中部" },
    { name: "山梨県", slug: "yamanashi", nameEn: "Yamanashi", region: "中部" },
    { name: "長野県", slug: "nagano", nameEn: "Nagano", region: "中部" },
    { name: "岐阜県", slug: "gifu", nameEn: "Gifu", region: "中部" },
    { name: "静岡県", slug: "shizuoka", nameEn: "Shizuoka", region: "中部" },
    { name: "愛知県", slug: "aichi", nameEn: "Aichi", region: "中部" },
    { name: "三重県", slug: "mie", nameEn: "Mie", region: "近畿" },
    { name: "滋賀県", slug: "shiga", nameEn: "Shiga", region: "近畿" },
    { name: "京都府", slug: "kyoto", nameEn: "Kyoto", region: "近畿" },
    { name: "大阪府", slug: "osaka", nameEn: "Osaka", region: "近畿" },
    { name: "兵庫県", slug: "hyogo", nameEn: "Hyogo", region: "近畿" },
    { name: "奈良県", slug: "nara", nameEn: "Nara", region: "近畿" },
    { name: "和歌山県", slug: "wakayama", nameEn: "Wakayama", region: "近畿" },
    { name: "鳥取県", slug: "tottori", nameEn: "Tottori", region: "中国" },
    { name: "島根県", slug: "shimane", nameEn: "Shimane", region: "中国" },
    { name: "岡山県", slug: "okayama", nameEn: "Okayama", region: "中国" },
    { name: "広島県", slug: "hiroshima", nameEn: "Hiroshima", region: "中国" },
    { name: "山口県", slug: "yamaguchi", nameEn: "Yamaguchi", region: "中国" },
    { name: "徳島県", slug: "tokushima", nameEn: "Tokushima", region: "四国" },
    { name: "香川県", slug: "kagawa", nameEn: "Kagawa", region: "四国" },
    { name: "愛媛県", slug: "ehime", nameEn: "Ehime", region: "四国" },
    { name: "高知県", slug: "kochi", nameEn: "Kochi", region: "四国" },
    { name: "福岡県", slug: "fukuoka", nameEn: "Fukuoka", region: "九州・沖縄" },
    { name: "佐賀県", slug: "saga", nameEn: "Saga", region: "九州・沖縄" },
    { name: "長崎県", slug: "nagasaki", nameEn: "Nagasaki", region: "九州・沖縄" },
    { name: "熊本県", slug: "kumamoto", nameEn: "Kumamoto", region: "九州・沖縄" },
    { name: "大分県", slug: "oita", nameEn: "Oita", region: "九州・沖縄" },
    { name: "宮崎県", slug: "miyazaki", nameEn: "Miyazaki", region: "九州・沖縄" },
    { name: "鹿児島県", slug: "kagoshima", nameEn: "Kagoshima", region: "九州・沖縄" },
    { name: "沖縄県", slug: "okinawa", nameEn: "Okinawa", region: "九州・沖縄" },
];

/**
 * **海外のスポットの置き場。**
 *
 * 国ごとに分けるほどの数が無い（2026-09-24 時点で4件）。増えたら国で割る。
 * ここを都道府県と同じ `area` の下に置くのは、URL の形を1つに保つため。
 */
export const OVERSEAS_SLUG = "overseas";
export const OVERSEAS_NAME = "海外";
export const OVERSEAS_NAME_EN = "Outside Japan";

const BY_SLUG = new Map(PREFECTURES.map((p) => [p.slug, p]));
const BY_NAME = new Map(PREFECTURES.map((p) => [p.name, p]));

export function prefectureBySlug(slug: string): Prefecture | null {
    return BY_SLUG.get(slug) ?? null;
}

export function prefectureByName(name: string | undefined | null): Prefecture | null {
    return name ? (BY_NAME.get(name) ?? null) : null;
}

// ---------------------------------------------------------------------------
// 画面の地方（9地方）

/** 画面の地方の名前。8地方区分の「九州・沖縄」から沖縄を分けた9つ */
export type AreaName = "北海道" | "東北" | "関東" | "中部" | "近畿" | "中国" | "四国" | "九州" | "沖縄";

/** 中部の中の小見出し */
export type Subarea = { name: string; nameEn: string; slugs: readonly string[] };

export type PrefectureArea = {
    name: AreaName;
    nameEn: string;
    /** 地方の県（スラッグ・画面に並べる順） */
    slugs: readonly string[];
    /** 小見出し（中部だけ）。空なら県を北から並べる */
    subareas: readonly Subarea[];
};

/**
 * **画面の地方の表**（2026-12-02 判断・札 journey.photo-ios#797 の owner 決定・アプリの `PrefectureAreas.all` と同じ）。
 * 観光スポットの一覧（`/spots`）、ホームの「観光スポットを県から探す」、今日の頁の県のリンク、ホームの日本地図が読む。
 *
 * - 地方は9つ: 北海道、東北、関東、中部、近畿、中国、四国、九州、沖縄。8地方区分の「九州・沖縄」から沖縄を分けた形
 * - 中部（9県）は小見出しで3つに分ける: 北陸（富山、石川、福井）、甲信越（新潟、長野、山梨）、東海（岐阜、静岡、愛知）。
 *   旅行では北陸、甲信越、東海で考える人が多い。三重県は8地方区分どおり近畿のまま
 * - 北海道と沖縄は1県だけの地方（`isSoloArea`）。画面は見出しを置かず、横長の札1枚にする（アプリの `isSolo`）
 *
 * 以前の Web は8地方の鍵（`REGIONS`）をそのまま画面に出し、`/spots` では北海道と東北を1つの節にまとめていた
 * （アプリと分け方が割れていた）。**URL と頁の鍵は変えない**: 地方別の頁（`/spots/season/.../kyushu-okinawa` など）は `REGIONS` のまま
 */
export const PREFECTURE_AREAS: readonly PrefectureArea[] = (() => {
    const of = (name: AreaName) => PREFECTURES.filter((p) =>
        name === "沖縄" ? p.slug === "okinawa" : name === "九州" ? p.region === "九州・沖縄" && p.slug !== "okinawa" : p.region === name,
    ).map((p) => p.slug);
    const chubu: Subarea[] = [
        { name: "北陸", nameEn: "Hokuriku", slugs: ["toyama", "ishikawa", "fukui"] },
        { name: "甲信越", nameEn: "Koshinetsu", slugs: ["niigata", "nagano", "yamanashi"] },
        { name: "東海", nameEn: "Tokai", slugs: ["gifu", "shizuoka", "aichi"] },
    ];
    const area = (name: AreaName, nameEn: string, subareas: Subarea[] = []): PrefectureArea => ({
        name, nameEn, subareas, slugs: subareas.length > 0 ? subareas.flatMap((s) => s.slugs) : of(name),
    });
    return [
        area("北海道", "Hokkaido"),
        area("東北", "Tohoku"),
        area("関東", "Kanto"),
        area("中部", "Chubu", chubu),
        area("近畿", "Kinki"),
        area("中国", "Chugoku"),
        area("四国", "Shikoku"),
        area("九州", "Kyushu"),
        area("沖縄", "Okinawa"),
    ];
})();

const AREA_OF = new Map<string, PrefectureArea>(PREFECTURE_AREAS.flatMap((a) => a.slugs.map((slug) => [slug, a] as const)));

/** 県（スラッグ）の画面の地方。日本の県でなければ null */
export function areaOf(slug: string): PrefectureArea | null {
    return AREA_OF.get(slug) ?? null;
}

/** 1県だけの地方（北海道、沖縄） */
export function isSoloArea(area: PrefectureArea): boolean {
    return area.slugs.length === 1;
}

/** 地方の中のひとまとまり。`subarea` は中部の小見出し（無ければ null） */
export type AreaPart<T> = { subarea: Subarea | null; items: T[] };
export type AreaGroup<T> = { area: PrefectureArea; parts: AreaPart<T>[] };

/**
 * 県の並び（県・件数の札など）を画面の地方に分ける。**空の地方と空の小見出しは作らない**。
 * 並びは地方の表の順（北から、中部は小見出しの順）。県でないもの（`slugOf` が null・海外）は入れない
 */
export function groupByArea<T>(items: readonly T[], slugOf: (item: T) => string | null | undefined): AreaGroup<T>[] {
    const bySlug = new Map<string, T[]>();
    for (const item of items) {
        const slug = slugOf(item);
        if (!slug || !AREA_OF.has(slug)) continue;
        bySlug.set(slug, [...(bySlug.get(slug) ?? []), item]);
    }
    const pick = (slugs: readonly string[]) => slugs.flatMap((slug) => bySlug.get(slug) ?? []);
    const out: AreaGroup<T>[] = [];
    for (const area of PREFECTURE_AREAS) {
        const parts: AreaPart<T>[] = (area.subareas.length > 0
            ? area.subareas.map((sub) => ({ subarea: sub, items: pick(sub.slugs) }))
            : [{ subarea: null, items: pick(area.slugs) }]
        ).filter((part) => part.items.length > 0);
        if (parts.length > 0) out.push({ area, parts });
    }
    return out;
}

/**
 * 画面に並ぶ順（`groupByArea` を平らにした順）。県でないもの（海外など）は最後に、もとの順のまま置く。
 * 構造化データ（`spotAreaItemList`）を画面と同じ順にするのに使う
 */
export function inAreaOrder<T>(items: readonly T[], slugOf: (item: T) => string | null | undefined): T[] {
    const ordered = groupByArea(items, slugOf).flatMap((g) => g.parts.flatMap((p) => p.items));
    const rest = items.filter((item) => { const slug = slugOf(item); return !slug || !AREA_OF.has(slug); });
    return [...ordered, ...rest];
}
