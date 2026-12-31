import { prefectureInText, shortPref } from "./photoPrefecture";
import { countryIn, COUNTRY_TABLE } from "./visitedCountries";
import { prefectureByName } from "../data/prefectures";
import { shortPlace } from "./editorialLayout";
import type { Trip } from "./tripBook";

/**
 * 本棚の背（iOS の `TripBookshelf`）の寸法と字。**数はアプリと同じ**:
 * 厚みは写真の枚数（40〜54）、高さは日数（1日 5 ずつ、5日まで）で決まる
 */

/** 背の幅（60枚で一番厚い） */
export function spineWidth(photos: number): number {
    return Math.round(40 + (Math.min(Math.max(photos, 0), 60) / 60) * 14);
}

/** 背の高さ（日帰り 200、5日以上 220） */
export function spineHeight(days: number): number {
    return 195 + Math.min(Math.max(days, 1), 5) * 5;
}

/** いちばん多い物（同じ数なら先に出た方） */
function mostCommon(names: ReadonlyArray<string | null>): string | null {
    const counts = new Map<string, number>();
    for (const n of names) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
    let best: string | null = null;
    for (const [n, c] of counts) if (best === null || c > counts.get(best)!) best = n;
    return best;
}

/** 背の題。県（短い形）→ 国（日本以外）→ 場所の名前。どれも無ければ「旅」。英語の画面では県と国も英語で */
export function spineName(trip: Pick<Trip, "photos" | "place">, isJa = true): string {
    const texts = [...trip.photos.map((p) => p.location ?? ""), trip.place];
    const pref = mostCommon(trip.photos.map((p) => prefectureInText(p.location)));
    if (pref) return isJa ? shortPref(pref) : prefectureByName(pref)?.nameEn ?? shortPref(pref);
    const country = mostCommon(texts.map((t) => { const c = countryIn(t); return c === "日本" ? null : c; }));
    if (country && isJa) return country;
    if (country) return COUNTRY_TABLE.find((c) => c.ja === country)!.en.replace(/\b[a-z]/g, (c) => c.toUpperCase());
    return shortPlace(trip.place) || trip.place || (isJa ? "旅" : "Trip");
}

/** 背に入る6字まで。長ければ5字と「…」 */
export function spineTitle(name: string): string {
    const chars = [...name.trim()];
    return chars.length > 6 ? `${chars.slice(0, 5).join("")}…` : chars.join("");
}

const KANJI_MONTHS = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];
export function kanjiMonth(month: number): string {
    return `${KANJI_MONTHS[month - 1]}月`;
}

/** その月の地の色（写真が届くまでの背。iOS の `monthColors` を少し沈めた物と同じ並び） */
export const MONTH_COLORS = ["#261E47", "#6D2E5B", "#8E354A", "#71605E", "#187438", "#20706E", "#0D5661", "#005CAF", "#736327", "#9C4F31", "#D0104C", "#77428D"];

/** 旅の始まりの年と月 */
export function tripYearMonth(trip: Pick<Trip, "start">): { year: number; month: number } {
    const d = new Date(trip.start * 86_400_000);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

export type ShelfYear = { year: number; trips: Trip[] };

/** 年ごとの段。新しい年から、年の中は始まりの新しい順 */
export function shelfYears(trips: ReadonlyArray<Trip>): ShelfYear[] {
    const byYear = new Map<number, Trip[]>();
    for (const t of trips) {
        const { year } = tripYearMonth(t);
        byYear.set(year, [...(byYear.get(year) ?? []), t]);
    }
    return [...byYear].sort((a, b) => b[0] - a[0])
        .map(([year, list]) => ({ year, trips: list.sort((a, b) => b.start - a.start || (a.id < b.id ? -1 : 1)) }));
}

