import { TIER_NAMES, type BadgeKey, type FixedBadgeKey } from "../../../lib/data/badges";
import { UNITS, type BadgeProgressEntry } from "../../../lib/data/badgeShelf";

/**
 * メダルが何を数えているか、どうすればもらえるかの文（iOS の `BadgeGuide.swift` の写し）。
 * **段の線（10枚、30枚…）はここに書かない。** サーバーの `next` だけを使う（線を2か所に持つとずれる）
 */
type Text = { ja: string; en: string };
const T = (ja: string, en: string): Text => ({ ja, en });
const photos = (n: number) => (n === 1 ? "1 photo" : `${n} photos`);

/** 数えているもの（「日の入り前の1時間に撮った写真　128枚」の前半）と、次の段の条件 */
const GUIDE: Partial<Record<FixedBadgeKey, { counted: Text; condition: (n: number) => Text }>> = {
    photos: { counted: T("載せた写真", "Photos posted"), condition: (n) => T(`写真を${n}枚載せる`, `Post ${photos(n)}`) },
    spots: { counted: T("写真を撮った観光スポット", "Travel spots photographed"), condition: (n) => T(`観光スポット${n}か所で撮る`, `Photograph ${n} travel spots`) },
    books: { counted: T("まとめた旅の一冊", "Travel books made"), condition: (n) => T(`旅を${n}冊にまとめる`, `Make ${n} travel books`) },
    wish: { counted: T("行きたい場所のうち、撮った所", "Wishlist spots photographed"), condition: (n) => T(`行きたい場所を${n}か所で撮る`, `Photograph ${n} wishlist spots`) },
    morning: { counted: T("日の出の前後1時間に撮った写真", "Photos within an hour of sunrise"), condition: (n) => T(`日の出の前後1時間に${n}枚撮る`, `Take ${photos(n)} within an hour of sunrise`) },
    evening: { counted: T("日の入り前の1時間に撮った写真", "Photos in the hour before sunset"), condition: (n) => T(`日の入り前の1時間に${n}枚撮る`, `Take ${photos(n)} in the hour before sunset`) },
    night: { counted: T("日の入りのあとに撮った写真", "Photos after sunset"), condition: (n) => T(`日の入りのあとに${n}枚撮る`, `Take ${photos(n)} after sunset`) },
    seasons: {
        counted: T("年ごとに撮った季節", "Seasons photographed each year"),
        // 線は 2、3、4、12（4つそろった年が3年で12。サーバーの `countSeasons`）
        condition: (n) => (n > 4 ? T("春夏秋冬を撮った年が3年になる", "Photograph all four seasons in 3 years") : T(`同じ年に${n}つの季節で撮る`, `Take photos in ${n} seasons of one year`)),
    },
    months: { counted: T("同じ年に撮った月", "Months photographed in one year"), condition: (n) => T(`同じ年に${n}か月で撮る`, `Take photos in ${n} months of one year`) },
    place: {
        counted: T("春夏秋冬を撮った観光スポット", "Spots photographed in all four seasons"),
        condition: (n) => (n === 1 ? T("同じ観光スポットを春夏秋冬に撮る", "Photograph one spot in all four seasons") : T(`観光スポット${n}か所を春夏秋冬に撮る`, `Photograph ${n} spots in all four seasons`)),
    },
    prefectures: { counted: T("写真の撮影地の都道府県", "Prefectures from photo locations"), condition: (n) => T(`${n}の都道府県で撮る`, `Take photos in ${n} prefectures`) },
    countries: { counted: T("写真を撮った国と地域", "Countries photographed"), condition: (n) => T(`${n}の国と地域で撮る`, `Take photos in ${n} countries`) },
    ends: {
        counted: T("宗谷岬、納沙布岬、佐多岬、神崎鼻", "Soya, Nosappu, Sata and Kozakibana"),
        condition: (n) => (n === 1 ? T("宗谷岬、納沙布岬、佐多岬、神崎鼻のどれかで撮る", "Photograph one of Soya, Nosappu, Sata or Kozakibana")
            : T(`宗谷岬、納沙布岬、佐多岬、神崎鼻のうち${n}か所で撮る`, `Photograph ${n} of Soya, Nosappu, Sata and Kozakibana`)),
    },
    mountain: { counted: T("写真を撮った山", "Mountains photographed"), condition: (n) => T(`山を${n}か所で撮る`, `Photograph ${n} mountains`) },
    coast: { counted: T("写真を撮った海岸、岬、灯台", "Coasts, capes and lighthouses photographed"), condition: (n) => T(`海岸や岬、灯台を${n}か所で撮る`, `Photograph ${n} coasts, capes or lighthouses`) },
    water: { counted: T("写真を撮った滝、湖、渓谷", "Falls, lakes and gorges photographed"), condition: (n) => T(`滝や湖、渓谷を${n}か所で撮る`, `Photograph ${n} falls, lakes or gorges`) },
    island: { counted: T("写真を撮った島", "Islands photographed"), condition: (n) => T(`島を${n}か所で撮る`, `Photograph ${n} islands`) },
    castle: { counted: T("写真を撮った城と城跡", "Castles photographed"), condition: (n) => T(`城や城跡を${n}か所で撮る`, `Photograph ${n} castles`) },
    shrine: { counted: T("写真を撮った寺と神社", "Temples and shrines photographed"), condition: (n) => T(`寺や神社を${n}か所で撮る`, `Photograph ${n} temples or shrines`) },
};
const guideOf = (key: BadgeKey) => GUIDE[key as FixedBadgeKey];

/** 今の数（「128枚」「2か所」「3つ」） */
function amount(key: FixedBadgeKey, n: number, locale: "ja" | "en"): string {
    // 棚の「あと2」に単位を付けないものも、文の中では何の数か分かるようにする
    if (key === "wish") return locale === "en" ? (n === 1 ? "1 spot" : `${n} spots`) : `${n}か所`;
    // 季節は「つ」で数える（「10つ」とは言わない）
    if (key === "seasons") return locale === "en" ? `${n}` : n < 10 ? `${n}つ` : `${n}`;
    const word = UNITS[key].en[n === 1 ? 0 : 1];
    return locale === "en" ? `${n}${word ? ` ${word}` : ""}` : `${n}${UNITS[key].ja}`;
}

/** まだ持っていないメダルのもらい方。進み具合が読めていなければ、数を言わずに何のメダルかだけ */
export function howTo(key: BadgeKey, p: BadgeProgressEntry | undefined, locale: "ja" | "en"): string {
    const en = locale === "en";
    if (key === "first") return en ? "Post your first photo to earn this medal." : "写真を1枚載せると、メダルがもらえます。";
    const guide = guideOf(key);
    if (!guide) return "";
    if (!p || p.next === null) return en ? `This medal counts: ${guide.counted.en}.` : `${guide.counted.ja}を数えるメダルです。`;
    const metal = TIER_NAMES[p.tier + 1]?.[locale] ?? "";
    const now = amount(key as FixedBadgeKey, p.count, locale);
    return en
        ? `${guide.condition(p.next).en} for a ${metal.toLowerCase()} medal.\nYou have ${now}.`
        : `${guide.condition(p.next).ja}と、${metal}のメダル。\nいまは${now}です。`;
}

/** 「載せた写真」「100枚」。数えないものと、数が分からないときは null */
export function countLine(key: BadgeKey, p: BadgeProgressEntry | undefined, locale: "ja" | "en"): [string, string] | null {
    const guide = guideOf(key);
    return guide && p ? [guide.counted[locale], amount(key as FixedBadgeKey, p.count, locale)] : null;
}
