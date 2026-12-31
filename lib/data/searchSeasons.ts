// lib/data/searchSeasons.ts（サーバー専用・ビルド時に焼く）
//
// **「探す」の「季節で探す」の札**（雪景色、桜、紅葉）。行き先は季節の見どころの頁（`/spots/snow` ほか）。
// 並びは次に見頃が来る順（iOS の `PlaceTilePicker`）: 冬は雪、桜、紅葉。春は桜、紅葉、雪。夏と秋は紅葉、雪、桜。
//
// 写真はサイトの中の縮小版（`public/images/search-seasons/`・480×360・位置情報なし）。雪景色と桜は iOS の札と同じ写真。
// 紅葉は、iOS と同じ神護寺だと同じ画面の「京都」の札（`homePlaceTiles.ts`）と重なるので、きみまち阪にした。
// 台帳はクライアントへ渡さない（渡すのは名前、件数、写真、出典だけ）

import { ROUTES } from "../routes";
import { featureTopics, seasonOfMonth, type FeatureKey, type TopicCredit } from "./spotTopics";

export type SearchSeasonCard = {
    key: FeatureKey;
    label: string;
    labelEn: string;
    href: string;
    /** 写っている観光スポット（出典の行に出す） */
    spot: string;
    src: string;
    credit: TopicCredit;
    count: number;
};

const TILES: Record<FeatureKey, Omit<SearchSeasonCard, "count">> = {
    snow: {
        key: "snow", label: "雪景色", labelEn: "Snow scenery", href: ROUTES.SPOT_SNOW(), spot: "小樽運河", src: "/images/search-seasons/snow.jpg",
        credit: { author: "bryan...", license: "CC BY-SA 2.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0",
            sourceUrl: "https://commons.wikimedia.org/wiki/File:Otaru_Canal,_Otaru,_Hokkaido,_Japan,_%E5%B0%8F%E6%A8%BD%E9%81%8B%E6%B2%B3,_%E5%B0%8F%E6%A8%BD,_%E5%8C%97%E6%B5%B7%E9%81%93,_%E6%97%A5%E6%9C%AC,_%E3%81%8A%E3%81%9F%E3%82%8B%E3%81%86%E3%82%93%E3%81%8C,_%E3%81%8A%E3%81%9F%E3%82%8B%E3%81%97,_%E3%81%BB%E3%81%A3%E3%81%8B%E3%81%84%E3%81%A9%E3%81%86,_%E3%81%AB%E3%81%A3%E3%81%BD%E3%82%93,_%E3%81%AB%E3%81%BB%E3%82%93_(16143124084).jpg" },
    },
    sakura: {
        key: "sakura", label: "桜", labelEn: "Cherry blossoms", href: ROUTES.SPOT_SAKURA(), spot: "又兵衛桜", src: "/images/search-seasons/sakura.jpg",
        credit: { author: "coniferconifer", license: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0",
            sourceUrl: "https://commons.wikimedia.org/wiki/File:Matabei-zakura_(33934707101).jpg" },
    },
    momiji: {
        key: "momiji", label: "紅葉", labelEn: "Autumn foliage", href: ROUTES.SPOT_MOMIJI(), spot: "きみまち阪公園", src: "/images/search-seasons/momiji.jpg",
        credit: { author: "掬茶", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
            sourceUrl: "https://commons.wikimedia.org/wiki/File:Autumn_leaves_of_Kimimachizaka_in_October_2022d.jpg" },
    },
};

/** 月（1〜12）→ 札の並び */
export function searchSeasonOrder(month: number): FeatureKey[] {
    const season = seasonOfMonth(month);
    if (season === "winter") return ["snow", "sakura", "momiji"];
    if (season === "spring") return ["sakura", "momiji", "snow"];
    return ["momiji", "snow", "sakura"];
}

/** 札（0件の季節は出さない）。月は日本時間で、ビルドのときに決める */
export function searchSeasonCards(now: Date): SearchSeasonCard[] {
    const month = new Date(now.getTime() + 9 * 3600 * 1000).getUTCMonth() + 1;
    return searchSeasonOrder(month)
        .map((k) => ({ ...TILES[k], count: featureTopics(k).find((t) => t.place === null)?.spots.length ?? 0 }))
        .filter((c) => c.count > 0);
}
