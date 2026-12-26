// lib/data/overseasCountries.ts（サーバー専用・ビルド時に焼く）
//
// **海外の頁（`/spots/area/overseas`）の国の札**（2026-12-23 owner「国旗もつけたい」）。大陸ごとに、国の代表の写真と国旗を並べる。
// リンクと件数は `overseasView` と同じ `countryLink`（1件だけの国がそのスポットへ直に行くのも同じ）。
// 写真の出典は1か国1件なので、頁の下に1回だけまとめる（`credits`）

import { SPOTS, type Spot } from "./spots";
import { groupByContinent } from "./continents";
import { countryCover } from "./countryCovers";
import { countryLink, countryTopics, type TopicCredit, type TopicLink } from "./spotTopics";

/** 国の札1枚。`src` は代表の写真の小さい版（写真の無い国は無い＝国旗だけの札）、`creditOf` は出典の要る写真に写っている観光スポットの名前 */
export type CountryCard = TopicLink & { flag: string; src?: string; creditOf?: string };

export type OverseasCountries = {
    continents: Array<{ key: string; name: string; nameEn: string; cards: CountryCard[] }>;
    /** 「写真の出典」（札の順） */
    credits: Array<{ key: string; name: string; credit: TopicCredit }>;
};

export function overseasCountries(spots: readonly Spot[] = SPOTS): OverseasCountries {
    const credits: OverseasCountries["credits"] = [];
    const continents = groupByContinent(countryTopics(spots)).map((g) => ({
        key: g.key, name: g.name, nameEn: g.nameEn,
        cards: g.countries.map((c): CountryCard => {
            const hit = countryCover(c.code, c.spots);
            if (hit?.cover.credit) credits.push({ key: c.code, name: `${hit.spot.name}（${c.name}）`, credit: hit.cover.credit });
            return { ...countryLink(c), flag: c.code, ...(hit ? { src: hit.cover.src } : {}), ...(hit?.cover.credit ? { creditOf: hit.spot.name } : {}) };
        }),
    }));
    return { continents, credits };
}
