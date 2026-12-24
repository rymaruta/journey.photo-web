// lib/data/seasonWords.ts
//
// 季節の案内の文から「桜」「紅葉」「雪」を読む決まり。頁（`spotTopics.ts`）と、アプリの索引の印
// （`spotFeedShards.ts` の `sights`）が使う。`spotTopics.ts` は `spotFeedShards.ts` を読むので、
// 両方から読めるようにここへ分けた（2026-12-24）。

import type { Spot, SpotSeason } from "./spots";

/**
 * 季節の案内の文に出てくる、検索でよく打たれる語（導入文で件数を数える）。
 * **頁の題を語だけにしない**——秋の頁の全部が紅葉の案内ではない。題では「紅葉の名所N か所も」と一部の数で言う（`seasonTitle`・2026-11-18）
 */
export const SEASON_KEYWORD: Partial<Record<SpotSeason, string>> = { spring: "桜", autumn: "紅葉", winter: "雪" };
// 夏は置かない（多いのは「緑」「青」で、季節らしさを言う語にならない・2026-10-11 台帳で数えた）

/**
 * 語を含んでいても、季節の語ではない固有名詞（地名・山名・別の花）。**判定の前に取り除く**（2026-11-07）。
 * 例: 「桜島」「若桜（鉄道・町）」「桜井」「大雪山」「芝桜」（桜の木ではなく別の花）。台帳の実データで見つけた分だけ。
 * 紅葉は固有名詞に紛れる形が見つかっていないので置かない
 */
export const NOT_SEASON_WORD: Partial<Record<SpotSeason, RegExp>> = {
    spring: /桜島|桜井|若桜|桜川|桜町|桜木町|桜田|芝桜/g,
    winter: /大雪山|雪ノ下|雪谷/g,
};

/** その季節の案内に、その季節の語（`SEASON_KEYWORD`）がある行か。**その季節の項目だけを見る** */
export function hasSeasonKeyword(s: Spot, season: SpotSeason): boolean {
    const kw = SEASON_KEYWORD[season];
    const strip = NOT_SEASON_WORD[season];
    return Boolean(kw) && (s.seasonalGuide ?? []).some((g) => g?.season === season && Boolean(g.text && (strip ? g.text.replace(strip, "") : g.text).includes(kw!)));
}

/** アプリの見どころの印（iOS の `SpotSight`）。季節の並び */
export type SpotSight = "sakura" | "koyo" | "snow";
const SIGHTS: readonly (readonly [SpotSight, SpotSeason])[] = [["sakura", "spring"], ["koyo", "autumn"], ["snow", "winter"]];

/**
 * 語はあっても、それを見に行く案内ではない文（「積雪で通行止め」「降雪が少ない」「雪割桜」）。
 * 頁の選び方（`hasSeasonKeyword`）は変えない——検索の比較の取り決め。**アプリの札にだけ効かせる**
 */
const NOT_SIGHT: Partial<Record<SpotSight, RegExp>> = {
    koyo: /紅葉していました/,
    snow: /通行止|通行制限|通行状況|閉鎖|休館|休業|近づけません|アイゼン|注意が必要|経験が(前提|要)|少ない傾向|根雪に|積もることがありません|ブルーシート|排雪|雪割桜|雪吊りが施|雪吊りや|守るため|推定されて|伝承が|詠んだ|観測が/,
};
/** 上の語があっても、景色の案内なら残す */
const SCENERY = /雪景色|雪をかぶ|雪に包|雪に覆|雪に埋もれた一軒宿|雪原|雪の季節になり/;

/** 日本の観光スポットの見どころの印（桜、紅葉、雪景色）。海外は頁と同じく付けない。無ければ空 */
export function spotSights(s: Spot): SpotSight[] {
    const country = s.region?.country?.trim();
    if (country && country !== "日本") return [];
    return SIGHTS.filter(([sight, season]) => {
        if (!hasSeasonKeyword(s, season)) return false;
        const text = (s.seasonalGuide ?? []).filter((g) => g?.season === season).map((g) => g.text ?? "").join("");
        return !NOT_SIGHT[sight]?.test(text) || (sight === "snow" && SCENERY.test(text));
    }).map(([sight]) => sight);
}
