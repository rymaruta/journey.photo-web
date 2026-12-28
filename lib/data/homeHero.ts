// lib/data/homeHero.ts（サーバー専用・ビルド時に焼く）
//
// **ログインの前のホームの最初の画面**（`app/components/home/HomeHero.tsx`・デザインの板 頁27 の 27b）に渡すデータ。
//
// 2026-12-16 判断（owner「おすすめどおり」・頁27）:
//   - 季節ごとの大きな写真を1枚。押すとその観光スポットの頁へ。写真は台帳の代表写真（サイトに置いた横 960px の版）
//     で、作者とライセンスを写真の下に出す（CC BY・CC BY-SA の条件）
//   - 写真は**季節ごとに人が選んだ候補**から取る（冬は雪、春は桜）。月ごとに入れ替わる `homeSeasonalSpots` の先頭は
//     大きく見せる写真として選ばれていないので使わない。候補が1つも出せないときだけ、それを使う
//   - 数（観光スポット・国と地域・都道府県）は台帳から数える。書き写さない（増えたら次のビルドで変わる）
//
// 台帳（`SPOTS`）はクライアントへ渡さない（`spotLedgerClientImport.test.ts`）。渡すのは下の小さな値だけ

import { SPOTS, type Spot, type SpotSeason } from "./spots";
import { spotCoverImage, spotCoverLarge } from "./spotImages";
import { topicSpots, topicCardCover, countryTopics, homeSeasonalSpots, seasonOfMonth, FEATURES, FEATURE_KEYS, type TopicCredit, type HomeSeasonSpot } from "./spotTopics";
import { prefectureByName } from "./prefectures";
import { ROUTES } from "../routes";

/**
 * 季節ごとの大きな写真の候補（上から順に、出せる最初の1つ）。
 * 選んだ理由: 写真だけで季節が分かり、横長に切っても主役が残るもの（2026-12-16 に写真を見て選んだ）
 */
export const HERO_CANDIDATES: Record<SpotSeason, readonly string[]> = {
    winter: ["jigokudani-yaen", "ginzan-onsen"],
    spring: ["daigo-zakura", "hitachi-seaside-park", "yoshinoyama"],
    summer: ["farm-tomita", "itsukushima-jinja", "tokashikijima"],
    autumn: ["korankei", "hirosaki-park"],
};

export type HomeHeroData = {
    season: SpotSeason;
    /** 写真の観光スポット（押した先） */
    href: string;
    name: string;
    /** 県（国内）か国（海外）。写真の下の「地獄谷野猿公苑（長野県）」の括弧の中 */
    area: string;
    src: string;
    /** 同じ写真の大きい版（Commons の横 1280px）。足りない画面だけ、あとから替える */
    large?: string;
    alt: string;
    credit: TopicCredit | null;
    /** 写真の下の近道（その季節の見どころ・季節の観光スポット・地図） */
    chips: Array<{ label: string; labelEn: string; href: string }>;
};

/** 日本時間の月（1〜12） */
function jstMonth(now: Date): number {
    return new Date(now.getTime() + 9 * 3600 * 1000).getUTCMonth() + 1;
}

const SEASON_LABEL: Record<SpotSeason, { ja: string; en: string }> = {
    spring: { ja: "春の観光スポット", en: "Spring spots" },
    summer: { ja: "夏の観光スポット", en: "Summer spots" },
    autumn: { ja: "秋の観光スポット", en: "Autumn spots" },
    winter: { ja: "冬の観光スポット", en: "Winter spots" },
};

function areaOf(s: Spot): string {
    const jp = !s.region?.country || s.region.country === "日本";
    return (jp ? s.region?.prefecture : s.region?.country) ?? "";
}

function chipsFor(season: SpotSeason): HomeHeroData["chips"] {
    const feature = FEATURE_KEYS.find((f) => FEATURES[f].season === season);
    return [
        ...(feature ? [{ label: FEATURES[feature].noun, labelEn: FEATURES[feature].nounEn, href: ROUTES.SPOT_FEATURE(feature) }] : []),
        { label: SEASON_LABEL[season].ja, labelEn: SEASON_LABEL[season].en, href: ROUTES.SPOT_SEASON(season) },
        { label: "地図から探す", labelEn: "Find on the map", href: ROUTES.MAP },
    ];
}

/**
 * いまの季節の大きな写真。**ビルドの時点の月（日本時間）で決める**（同じ月の反映では HTML は変わらない）。
 * 写真の無い台帳など、何も出せないときは `null`（ホームは前の見出しの形に戻る）
 */
export function homeHero(now: Date, spots: readonly Spot[] = SPOTS): HomeHeroData | null {
    const season = seasonOfMonth(jstMonth(now));
    const shown = new Map(topicSpots(spots).map((s) => [s.slug, s]));
    for (const slug of HERO_CANDIDATES[season]) {
        const s = shown.get(slug);
        const full = s && spotCoverImage(s);
        const cover = s && topicCardCover(s);
        if (!s || !full?.src || !cover) continue;
        return {
            season, href: `/spots/${s.slug}`, name: s.name, area: areaOf(s),
            // 大きく見せるので、サムネ（短い辺 240px）ではなくサイトに置いた横 960px の版
            src: full.src, large: spotCoverLarge(s)?.src, alt: cover.alt, credit: cover.credit, chips: chipsFor(season),
        };
    }
    // 候補が出せない季節は、月ごとの季節の観光スポットの先頭（`homeSeasonalSpots` と同じ顔ぶれ）
    const fallback = homeSeasonalSpots(now, spots, 1)?.spots[0];
    const s = fallback && shown.get(fallback.slug);
    const full = s && spotCoverImage(s);
    if (!fallback || !full?.src) return null;
    return {
        season, href: `/spots/${fallback.slug}`, name: s!.name, area: areaOf(s!),
        src: full.src, large: spotCoverLarge(s!)?.src, alt: fallback.alt, credit: fallback.credit, chips: chipsFor(season),
    };
}

export type HomeStats = { spots: number; countries: number; prefectures: number };

/** ホームの「最初の1枚の席」（組むのはサーバー: `lib/server/homeFirstSeats.ts`。型だけここに置き、クライアントは型だけを読む） */
export type HomeFirstSeats = { season: SpotSeason; seasonJa: string; seasonEn: string; spots: HomeSeasonSpot[] };

/**
 * 最初の画面の数。**行き先の頁が名乗る数と同じ数え方**: 観光スポットは公開している行（`topicSpots`）、
 * 国と地域は国の頁（`countryTopics`）に日本を足した数、都道府県は公開している行のある県の数。
 * 1つでも 0 なら `null`（「0」を出さない）
 */
export function homeStats(spots: readonly Spot[] = SPOTS): HomeStats | null {
    const rows = topicSpots(spots);
    const areas = new Set(rows.filter((s) => s.region?.country === "日本")
        .map((s) => prefectureByName(s.region?.prefecture)?.slug).filter(Boolean)).size;
    const overseas = countryTopics(spots).length;
    const countries = overseas + (areas > 0 ? 1 : 0);
    if (rows.length === 0 || areas === 0 || countries === 0) return null;
    return { spots: rows.length, countries, prefectures: areas };
}
