import { describe, it, expect } from "vitest";
import { monthsIn, peakSeasonsOf, seasonOfPeakMonth } from "../spotPeakMonths";
import { SPOTS, type Spot, type SpotSeason } from "../spots";
import { seasonTopics, homeSeasonalSpots, featureTopics, topicSpots } from "../spotTopics";

/** 季節の分け方を、見頃の月から機械で決める（2026-12-25 owner・冬の一覧に8月の阿波おどりが出ていた） */

const spot = (over: Partial<Spot>) => ({ category: "公園", summary: "", coords: { lat: 35, lng: 135 }, ...over }) as Spot;
const g = (season: SpotSeason, text: string) => ({ season, text });
const seasons = (s: Spot, best: { subject: string; text: string }[] = []) => [...peakSeasonsOf(s, best)].sort();

describe("文から月を読む", () => {
    it.each([
        ["例年3月下旬〜4月上旬", [3, 4]], ["10月下旬～11月上旬の約1週間", [10, 11]], ["12月から翌年3月まで", [1, 2, 3, 12]],
        ["５〜９月は高山植物", [5, 6, 7, 8, 9]], ["毎年5月の中ごろから10月の下旬ごろまで", [5, 6, 7, 8, 9, 10]],
        ["11月の祭りの3日間", [11]], ["5月11日に始まり、10月15日まで、夜の川で行われます", [5, 6, 7, 8, 9, 10]], ["年末から4月初めごろ", [1, 2, 3, 4, 12]],
        ["旧暦8月8日から3日間", []], ["9月ごろまでに沈む", []], ["まる1か月続く", []], ["2024年に開業", []],
    ] as const)("%s", (text, want) => {
        expect([...monthsIn(text)].sort((a, b) => a - b)).toEqual([...want]);
    });
    it("南半球は季節を逆に読む", () => {
        expect(seasonOfPeakMonth(10, false)).toBe("autumn");
        expect(seasonOfPeakMonth(10, true)).toBe("spring");
    });
});

describe("見頃の月から季節を決める", () => {
    it("祭りは、開かれる月の季節だけ。ほかの季節の案内があっても入れない", () => {
        const s = spot({ category: "祭り", summary: "8月に開かれます。", seasonalGuide: [g("summer", "毎年8月の数日間だけです。"), g("winter", "会館の公演日程を確認してください。")] });
        expect(seasons(s)).toEqual(["summer"]);
    });
    it("書いてある月が季節と重ならなければ外す。1か月でも重なれば残す", () => {
        expect(seasons(spot({ seasonalGuide: [g("winter", "8月に花火が上がります。")] }))).toEqual([]);
        expect(seasons(spot({ seasonalGuide: [g("winter", "11月末から1月まで灯ります。")] }))).toEqual(["winter"]);
        expect(seasons(spot({ seasonalGuide: [g("winter", "空気が澄みます。")] }))).toEqual(["winter"]);
    });
    it("文がその季節を名乗っていれば残す（「8月中旬ごろから冬にかけて」）", () => {
        expect(seasons(spot({ seasonalGuide: [g("winter", "8月中旬ごろから冬にかけて、温室でラベンダーを見られます。")] }))).toEqual(["winter"]);
    });
    it("行けないことだけを言う案内は外す。景色も書いてあれば残す", () => {
        expect(seasons(spot({ seasonalGuide: [g("winter", "冬季は遊歩道が通行止めになります。")] }))).toEqual([]);
        expect(seasons(spot({ seasonalGuide: [g("winter", "冬には樹氷が見られ、道路は閉鎖されます。")] }))).toEqual(["winter"]);
    });
    it("公式の見頃は、案内が無くても足す。紅葉の「12月上旬まで」は冬に数えない", () => {
        expect(seasons(spot({}), [{ subject: "桜", text: "例年3月下旬から4月上旬が見頃" }, { subject: "紅葉", text: "例年11月下旬から12月上旬が見頃" }])).toEqual(["autumn", "spring"]);
    });
});

describe("本物の台帳", () => {
    const by = new Map(SPOTS.map((s) => [s.slug, s]));
    it("🔴 阿波おどりは夏だけ。冬の頁にもホームの冬の棚にも出ない", () => {
        const on = seasonTopics().filter((t) => t.area === null && t.spots.some((s) => s.slug === "awa-odori")).map((t) => t.season);
        expect(on).toEqual(["summer"]);
        const shelf = homeSeasonalSpots(new Date("2026-12-25T00:00:00Z"), undefined, Number.MAX_SAFE_INTEGER)!;
        expect(shelf.season).toBe("winter");
        expect(shelf.spots.map((s) => s.slug)).not.toContain("awa-odori");
    });
    it("祭りは、どれも季節が決まる。続く期間が長い祭りは、かかる季節の全部に入る", () => {
        for (const s of topicSpots().filter((x) => x.category === "祭り")) expect(peakSeasonsOf(s).size, s.slug).toBeGreaterThan(0);
        const of = (slug: string) => [...peakSeasonsOf(by.get(slug)!)].sort();
        expect(of("nagaragawa-ukai")).toEqual(["autumn", "spring", "summer"]);   // 5月11日〜10月15日
        expect(of("takachiho-yokagura")).toEqual(["autumn", "winter"]);          // 11月中ごろ〜2月初め
    });
    it("雪景色の頁に、雪で行けないだけの所を出さない", () => {
        const snow = featureTopics("snow")[0].spots.map((s) => s.slug);
        expect(by.has("murone-san")).toBe(true);
        expect(snow).not.toContain("murone-san");
    });
    it("外しすぎていない（季節の案内のほとんどは残る）", () => {
        let all = 0, kept = 0;
        for (const s of topicSpots()) for (const x of s.seasonalGuide ?? []) { all++; if (peakSeasonsOf(s).has(x.season)) kept++; }
        expect(kept / all).toBeGreaterThan(0.98);
    });
});
