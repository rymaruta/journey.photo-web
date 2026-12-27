// lib/data/badgeShelf.ts
//
// **名前の横の設定**と**メダルの棚**の、画面に依らない部分（iOS で先に入れたものを Web に足す。
// 2026-10-11 owner の決定）。絵・名前・並びは `badges.ts` を使い回し、ここは
//
// - 自分のプロフィールの**生の値**から設定の初期値を読む（`readNameSide`）
// - 変わった項目だけを `PUT /user/profile` の本文にする（`nameSideChanges`）
// - `GET /user/badges` の進み具合から棚の行を組む（`ownShelf`）／人の棚は持っているものだけ（`othersShelf`）
//
// 2026-10-11 判断: 初期値は `sanitizeProfile`（`lib/utils/profileShape.ts`）を**通さない**。
// あちらは `proMarkStyle` を plate 以外 iris に読み替える（公開の形には "none" が来ないため）ので、
// 印を外している人（"none"）の設定画面が「絞り羽根」で開き、何も触らずに決めても
// 外したはずの印が戻ってしまう。生の応答から、ここで形だけ確かめて読む。

import {
    BADGE_KEYS, BADGE_MAX_TIER, TIER_NAMES, badgeDescription, badgeLabel, isBadgeKey, ownedBadges, sanitizeBadgeMap,
    type BadgeKey, type BadgeMap, type FixedBadgeKey,
} from "./badges";

type Locale = "ja" | "en";

/** 名前の横の Pro の印の形。`none` は印を外している（本人の応答にだけ来る） */
export type NameSideMarkStyle = "iris" | "plate" | "none";

/** 設定で変えられる4項目 */
export type NameSide = {
    displayBadge: BadgeKey | null;
    proMarkStyle: NameSideMarkStyle;
    verifiedMarkOff: boolean;
    /**
     * 初期メンバーの印の本人の設定（2026-10-28）。`true` 付ける・`false` 外す・**`null` は既定**
     * （名前の横に他の印が何も出ていなければ付く）。決めるのは `earlyMarkShown`
     */
    earlyMarkOn: boolean | null;
};

/** 設定の画面が要る、自分のプロフィールの値 */
export type NameSideProfile = NameSide & {
    badges?: BadgeMap;
    /** Pro が今有効か。印の形は Pro の間しか出ないので、Pro でなければ形の選択を出さない */
    pro: boolean;
    /** 公式の資格（本人の応答では外していても true）。公式でない人には「付ける／外す」を出さない */
    verified: boolean;
    displayName?: string;
};

/**
 * `GET /user/profile`（本人の応答）の生の値から、設定の初期値を読む。
 * オブジェクトでなければ null（「取れなかった」。未設定の人と同じ見た目にしない）
 */
export function readNameSide(raw: unknown): NameSideProfile | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const o = raw as Record<string, unknown>;
    const badges = sanitizeBadgeMap(o.badges);
    const style = o.proMarkStyle;
    const name = typeof o.displayName === "string" && o.displayName.trim() ? o.displayName.trim() : undefined;
    return {
        badges,
        // 持っていない鍵は「選んでいない」（サーバーの `badgeFields` と同じ判定）
        displayBadge: isBadgeKey(o.displayBadge) && badges?.[o.displayBadge] ? o.displayBadge : null,
        proMarkStyle: style === "plate" || style === "none" ? style : "iris",
        verifiedMarkOff: o.verifiedMarkOff === true,
        earlyMarkOn: typeof o.earlyMarkOn === "boolean" ? o.earlyMarkOn : null,
        pro: o.pro === true,
        verified: o.verified === true,
        ...(name ? { displayName: name } : {}),
    };
}

/** 初期メンバーの印の資格（初期ユーザー章を持っている）。資格の無い人には「付ける／外す」を出さない */
export function hasEarlyMemberQualification(badges: BadgeMap | undefined): boolean {
    return badges?.earlyUser !== undefined;
}

/**
 * 初期メンバーの印が**この設定なら**名前の横に出るか（設定の画面の下見・保存前の値で見せる）。
 *
 * サーバーの `showsEarlyMark`（`api-user/src/badgeKeys.ts`）と**同じ規則**: 資格があり、本人の設定が
 * あればそれ、無ければ（既定）名前の横に公式・Pro の印・選んだメダルのどれも出ていないとき。
 * 保存した後に名前の横に出すのはサーバーの答え（応答の `earlyMark`）で、ここではない
 */
export function earlyMarkShown(profile: Pick<NameSideProfile, "badges" | "pro" | "verified">, side: NameSide): boolean {
    if (!hasEarlyMemberQualification(profile.badges)) return false;
    if (side.earlyMarkOn !== null) return side.earlyMarkOn;
    const verifiedShown = profile.verified && !side.verifiedMarkOff;
    const proShown = profile.pro && side.proMarkStyle !== "none";
    const badgeShown = side.displayBadge !== null && profile.badges?.[side.displayBadge] !== undefined;
    return !verifiedShown && !proShown && !badgeShown;
}

/**
 * `PUT /user/profile` に送る本文。**変わった項目だけ**（部分更新の口なので、
 * 触っていない項目は送らない——同時に開いている編集画面の保存とぶつけない）。
 *
 * - `displayBadge` を外すときは `null`（サーバーは `null` / `""` で外す）
 * - `verifiedMarkOff` は**公式の人だけ**（真偽で送る。`false` が「付ける」）
 * - `earlyMarkOn` は**初期メンバーの資格がある人だけ**（`null` は既定に戻す）
 * - 何も変わっていなければ空のオブジェクト（呼び出し側は送らない）
 */
export function nameSideChanges(
    initial: NameSide,
    current: NameSide,
    opts: { verified: boolean; early?: boolean },
): Partial<NameSide> {
    const body: Partial<NameSide> = {};
    if (initial.displayBadge !== current.displayBadge) body.displayBadge = current.displayBadge;
    if (initial.proMarkStyle !== current.proMarkStyle) body.proMarkStyle = current.proMarkStyle;
    if (opts.verified && initial.verifiedMarkOff !== current.verifiedMarkOff) body.verifiedMarkOff = current.verifiedMarkOff;
    if (opts.early && initial.earlyMarkOn !== current.earlyMarkOn) body.earlyMarkOn = current.earlyMarkOn;
    return body;
}

// ── 棚 ─────────────────────────────────────────────

/** `GET /user/badges` の進み具合（決まった鍵ごと）。サーバーの `badgeProgress` の形 */
export type BadgeProgressEntry = { count: number; tier: number; next: number | null };
export type BadgeProgressMap = Partial<Record<FixedBadgeKey, BadgeProgressEntry>>;

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** 進み具合を、形の合った行だけにする（知らない鍵・数でない値は落とす） */
export function readBadgeProgress(raw: unknown): BadgeProgressMap {
    const out: BadgeProgressMap = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    for (const key of BADGE_KEYS) {
        const v = (raw as Record<string, unknown>)[key];
        if (!v || typeof v !== "object") continue;
        const { count, tier, next } = v as Record<string, unknown>;
        if (!isCount(count) || !isCount(tier)) continue;
        out[key] = { count, tier, next: isCount(next) ? next : null };
    }
    return out;
}

/**
 * 「あと◯」の単位（「あと270枚で虹」「あと8か所で銀」「あと4冊で銀」）。英語は単数形と複数形。
 * **全部の鍵をここに並べる**（単位の無いものは空と明示）。アプリの `BadgeCatalog.kinds` と同じ値にする。
 * 場所の数は日本語では全部「か所」（都道府県、国と地域、行けた場所も）。英語はアプリと同じく、
 * 都道府県は prefecture、国と地域と行けた場所は数だけ（"2 more to earn"）。
 * 四季は季節の数（サーバーの `countSeasons`。「あと2つの季節で金」）
 */
const PLACE_UNIT = { ja: "か所", en: ["place", "places"] } as const;
/** 日本語は「か所」、英語は数だけ */
const PLACE_COUNT_ONLY_EN = { ja: "か所", en: ["", ""] } as const;
const PHOTO_UNIT = { ja: "枚", en: ["photo", "photos"] } as const;
const NO_UNIT = { ja: "", en: ["", ""] } as const;
export const UNITS: Record<FixedBadgeKey, { ja: string; en: readonly [string, string] }> = {
    first: PHOTO_UNIT, photos: PHOTO_UNIT, spots: PLACE_UNIT,
    books: { ja: "冊", en: ["book", "books"] },
    wish: PLACE_COUNT_ONLY_EN,
    morning: PHOTO_UNIT, evening: PHOTO_UNIT, night: PHOTO_UNIT,
    seasons: { ja: "つの季節", en: ["season", "seasons"] },
    months: { ja: "か月", en: ["month", "months"] },
    place: PLACE_UNIT,
    prefectures: { ja: "か所", en: ["prefecture", "prefectures"] },
    countries: PLACE_COUNT_ONLY_EN,
    ends: PLACE_UNIT,
    mountain: PLACE_UNIT, coast: PLACE_UNIT, water: PLACE_UNIT, island: PLACE_UNIT, castle: PLACE_UNIT, shrine: PLACE_UNIT,
    earlyUser: NO_UNIT, supporter: NO_UNIT,
    supporterYear: { ja: "か月", en: ["month", "months"] },
};

/**
 * 棚の1枚の下に出す進み具合。持っていて上がない → 「達成」、持っていて上がある → 「あと8か所で銀」
 * （次の段の名前を言う・2026-12-22）、まだ → 「あと5枚で銅」。続けた年は金属の段でないので「で次」のまま
 */
export function progressText(key: FixedBadgeKey, p: BadgeProgressEntry | undefined, owned: boolean, locale: Locale): string {
    const en = locale === "en";
    // 進み具合が読めなかった（応答に無い）ときは何も出さない——「達成」と言い切らない
    if (!p) return "";
    if (p.next === null) return owned ? (en ? "Complete" : "達成") : "";
    const left = p.next - p.count;
    // 数え直しの前後で線に届いている（次に開いたとき段が上がる）
    if (left <= 0) return en ? "Next tier soon" : "まもなく次の段";
    const unit = UNITS[key];
    const word = unit.en[left === 1 ? 0 : 1];
    const unitEn = word ? ` ${word}` : "";
    const metal = BADGE_MAX_TIER[key] === 4 ? TIER_NAMES[p.tier + 1] : undefined;
    if (owned) return en ? `${left} more${unitEn} ${metal ? `for ${metal.en}` : "to next"}` : `あと${left}${unit.ja}で${metal?.ja ?? "次"}`;
    // まだのものは、手に入る段をこちらに書く（名前に「（銅）」と付けると、持っているように読める）
    return en ? `${left} more${unitEn} ${metal ? `for ${metal.en}` : "to earn"}` : `あと${left}${unit.ja}${metal ? `で${metal.ja}` : ""}`;
}

export type ShelfItem = {
    key: BadgeKey;
    /** 絵に使う段（まだのものは1段目の絵を灰色で） */
    tier: number;
    owned: boolean;
    label: string;
    sub: string;
    /** その段を取った日（ISO）。人の棚だけ添える（自分の棚は「あと◯で次」を出す） */
    at?: string;
};

/**
 * 自分の棚。持っているもの、まだのもの（数えるメダルだけ）の順。それぞれの中は表の順。
 *
 * 2026-10-11 判断: まだのものに Pro のメダル（サポーター章・続けた年・季節の章）と
 * 初期ユーザーは並べない。**Web では何も売らない**（`badges.ts` の注記）ので、灰色で並べても
 * 手に入れる道を示せない。初期ユーザーは登録の日付で決まり、あとから取れない
 */
export function ownShelf(badges: BadgeMap | undefined, progress: BadgeProgressMap, locale: Locale): ShelfItem[] {
    const owned = ownedBadges(badges);
    const tiers = new Map(owned.map((b) => [b.key, b.tier]));
    const keys: BadgeKey[] = [
        ...BADGE_KEYS.filter((k) => tiers.has(k) || COUNTED.has(k)),
        // 季節の章（年ごとの鍵）は持っているものだけ
        ...owned.map((b) => b.key).filter((k) => !(BADGE_KEYS as readonly string[]).includes(k)),
    ];
    return [...keys.filter((k) => tiers.has(k)), ...keys.filter((k) => !tiers.has(k))].map((key) => {
        const tier = tiers.get(key);
        const has = tier !== undefined;
        return {
            key, tier: tier ?? 1, owned: has,
            // 段の無い 0 で引くと、名前だけになる
            label: badgeLabel(key, tier ?? 0, locale),
            // 進み具合の在るもの（数えるメダル・続けた年）は「あと◯で銀」、1段だけの章は中身の説明
            sub: hasProgress(key) ? progressText(key, progress[key], has, locale) : badgeDescription(key, tier ?? 1, locale),
        };
    });
}

/** 人の棚。**持っているものだけ**（公開プロフィールの `badges`）。下には中身の説明 */
export function othersShelf(badges: BadgeMap | undefined, locale: Locale): ShelfItem[] {
    return ownedBadges(badges).map(({ key, tier, at }) => ({
        key, tier, owned: true,
        label: badgeLabel(key, tier, locale),
        sub: badgeDescription(key, tier, locale),
        at,
    }));
}

/** 数えるメダル（サーバーの `COUNTED_BADGE_KEYS`）。まだのものを棚に並べてよいのはこれだけ */
const COUNTED = new Set<string>(BADGE_KEYS.filter((k) => k !== "earlyUser" && k !== "supporter" && k !== "supporterYear"));

/** 棚の3つの棚板（2026-12-22 owner）。ここに無い鍵の季節の章（Pro）は「光と季節」に置く */
const SHELF_SECTIONS: readonly { id: string; ja: string; en: string; keys: readonly FixedBadgeKey[] }[] = [
    { id: "trips", ja: "投稿と旅", en: "Posts and trips", keys: ["first", "photos", "spots", "books", "wish", "earlyUser", "supporter", "supporterYear"] },
    { id: "light", ja: "光と季節", en: "Light and seasons", keys: ["morning", "evening", "night", "seasons", "months", "place"] },
    { id: "places", ja: "行った場所", en: "Places", keys: ["prefectures", "countries", "ends", "mountain", "coast", "water", "island", "castle", "shrine"] },
];

/** 棚板ごとの、何で数えるか（自分の棚だけに出す）。「行けた場所」の数え方は `api-user/src/badges.ts` */
const SHELF_HINTS: Record<string, { ja: string; en: string }> = {
    trips: { ja: "投稿した数、旅の冊数、観光スポットの数。\n行けた場所は、行きたい場所に入れた所で撮った数です。", en: "Posts, travel books and travel spots.\nWish fulfilled counts places on your wishlist that you photographed." },
    light: { ja: "撮った時刻と、撮った季節。", en: "The time of day and the seasons you photographed." },
    places: { ja: "撮った場所の数。同じ場所は1回だけ数えます。", en: "Places you photographed. Each place counts once." },
};

export type ShelfSection = { id: string; title: string; hint: string; items: ShelfItem[] };

/** 棚の行を3つに分ける。空の棚板は出さない（人の棚は持っているものだけなので空になりうる） */
export function shelfSections(items: readonly ShelfItem[], locale: Locale): ShelfSection[] {
    const sectionOf = (key: BadgeKey) => SHELF_SECTIONS.find((s) => (s.keys as readonly string[]).includes(key))?.id ?? "light";
    return SHELF_SECTIONS
        .map((s) => ({ id: s.id, title: s[locale], hint: SHELF_HINTS[s.id][locale], items: items.filter((i) => sectionOf(i.key) === s.id) }))
        .filter((s) => s.items.length > 0);
}

function hasProgress(key: BadgeKey): key is FixedBadgeKey {
    return COUNTED.has(key) || key === "supporterYear";
}
