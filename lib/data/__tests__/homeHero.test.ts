import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { homeHero, homeStats, HERO_CANDIDATES } from "../homeHero";
import { topicSpots, countryTopics } from "../spotTopics";
import { SPOTS } from "../spots";

/**
 * ホームの最初の画面の季節の写真と数（2026-12-16・デザインの板 頁27・owner「おすすめどおり」）。
 * 台帳の実物で確かめる（候補の観光スポットが非公開になったり、写真が外れたりしたら気づけるように）
 */
const at = (month: number) => new Date(Date.UTC(2026, month - 1, 15, 3));

describe("homeHero（季節の大きな写真）", () => {
    it.each([[1, "winter"], [4, "spring"], [7, "summer"], [10, "autumn"], [12, "winter"]] as const)(
        "%i月は %s の候補の1枚目が出る（台帳で公開中・写真あり）", (month, season) => {
            const h = homeHero(at(month));
            expect(h).not.toBeNull();
            expect(h!.season).toBe(season);
            // 季節ごとに人が選んだ候補の先頭（出せなくなったら2番目に下がる。それも気づきたいので先頭で縛る）
            expect(h!.href).toBe(`/spots/${HERO_CANDIDATES[season][0]}`);
            // 大きく見せるのでサムネではなく横 960px の版。ファイルがサイトに在る
            expect(h!.src).not.toContain("/thumb/");
            expect(existsSync(path.join(process.cwd(), "public", h!.src))).toBe(true);
            // CC BY・CC BY-SA の条件（作者とライセンス）を出せる
            expect(h!.credit?.author).toBeTruthy();
            expect(h!.credit?.license).toBeTruthy();
            expect(h!.area).toMatch(/[都道府県]$/);
        });

    it("候補はどれも公開中の観光スポット（下書きや消えた行を名指ししない）", () => {
        const shown = new Set(topicSpots(SPOTS).map((s) => s.slug));
        for (const [season, slugs] of Object.entries(HERO_CANDIDATES)) {
            for (const slug of slugs) expect(shown.has(slug), `${season}: ${slug}`).toBe(true);
        }
    });

    it("近道は、その季節の見どころ（あれば）・季節の観光スポット・地図。言葉に中黒を使わない", () => {
        expect(homeHero(at(1))!.chips.map((c) => c.href)).toEqual(["/spots/snow", "/spots/season/winter", "/map"]);
        expect(homeHero(at(4))!.chips.map((c) => c.label)).toEqual(["桜", "春の観光スポット", "地図から探す"]);
        // 夏は見どころの頁が無い
        expect(homeHero(at(7))!.chips.map((c) => c.href)).toEqual(["/spots/season/summer", "/map"]);
        for (const m of [1, 4, 7, 10]) for (const c of homeHero(at(m))!.chips) expect(c.label).not.toMatch(/[・·]/);
    });

    it("候補が1つも出せないときは、その月の季節の観光スポットに下がる。それも無ければ null", () => {
        const pool = topicSpots(SPOTS).filter((s) => !Object.values(HERO_CANDIDATES).flat().includes(s.slug));
        const h = homeHero(at(1), pool);
        expect(h).not.toBeNull();
        expect(Object.values(HERO_CANDIDATES).flat()).not.toContain(h!.href.replace("/spots/", ""));
        expect(homeHero(at(1), [])).toBeNull();
    });
});

describe("homeStats（最初の画面の数）", () => {
    it("台帳から数える: 観光スポットは公開中の数、国と地域は海外の国＋日本、都道府県は47", () => {
        const s = homeStats()!;
        expect(s.spots).toBe(topicSpots(SPOTS).length);
        expect(s.countries).toBe(countryTopics(SPOTS).length + 1);
        expect(s.prefectures).toBe(47);
    });

    it("数えられないときは null（画面に「0」を出さない）", () => {
        expect(homeStats([])).toBeNull();
    });
});
