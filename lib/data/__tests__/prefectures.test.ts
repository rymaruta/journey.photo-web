import { describe, it, expect } from "vitest";
import {
    PREFECTURES, REGIONS, OVERSEAS_SLUG,
    prefectureBySlug, prefectureByName, PREFECTURE_AREAS, areaOf, groupByArea, isSoloArea,
} from "../prefectures";

/**
 * **`/spots/area/<slug>` の行き先を決めている表を見る。**
 *
 * ここが1字でも崩れると、その県のスポットは**どのページにも出ないまま
 * 静かに消える**（`spotAreas` が台帳の `region.prefecture` を
 * `prefectureByName` で引くため）。台帳側の見張りは `spotsLedger.test.ts`。
 */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

describe("都道府県の表（lib/data/prefectures.ts）", () => {
    it("47件ちょうどある", () => {
        expect(PREFECTURES.length).toBe(47);
    });

    it("名前もスラッグも重複していない", () => {
        const names = PREFECTURES.map((p) => p.name);
        const slugs = PREFECTURES.map((p) => p.slug);
        expect(new Set(names).size, "同じ都道府県名が2回ある").toBe(names.length);
        expect(new Set(slugs).size, "同じスラッグが2回ある").toBe(slugs.length);
    });

    it("スラッグは URL に出せる綴りで、海外の置き場とぶつからない", () => {
        const bad = PREFECTURES.filter((p) => !SLUG_RE.test(p.slug)).map((p) => p.slug);
        expect(bad, "URL に出せない綴り").toEqual([]);
        expect(PREFECTURES.map((p) => p.slug)).not.toContain(OVERSEAS_SLUG);
    });

    it("名前は「都道府県」で終わっている（綴りの揺れを止める）", () => {
        const bad = PREFECTURES
            .filter((p) => !/(都|道|府|県)$/.test(p.name))
            .map((p) => p.name);
        expect(bad, "都道府県の接尾辞が無い").toEqual([]);
    });

    it("英語名を全部持っている", () => {
        const bad = PREFECTURES.filter((p) => !p.nameEn.trim()).map((p) => p.name);
        expect(bad, "英語名が空").toEqual([]);
    });

    /** **8つの地方が全部使われている。** 空の地方があるなら、それは書き漏れ */
    it("地方は8つで、どれにも県が入っている", () => {
        expect(REGIONS.length).toBe(8);
        const empty = REGIONS.filter((r) => !PREFECTURES.some((p) => p.region === r));
        expect(empty, "県が1つも入っていない地方がある").toEqual([]);
    });

    it("スラッグからも名前からも引ける", () => {
        for (const p of PREFECTURES) {
            expect(prefectureBySlug(p.slug)?.name, `${p.slug} が引けない`).toBe(p.name);
            expect(prefectureByName(p.name)?.slug, `${p.name} が引けない`).toBe(p.slug);
        }
        expect(prefectureBySlug("nowhere")).toBeNull();
        expect(prefectureByName(undefined)).toBeNull();
    });
});

/**
 * **画面の地方（9地方）**（2026-12-02 判断・札 journey.photo-ios#797・アプリの `PrefectureAreas.all` と同じ）。
 * 8地方の鍵（`REGIONS`）は URL の鍵なので変えない
 */
describe("画面の地方（PREFECTURE_AREAS）", () => {
    it("🔴 9地方で、名前と英語名はアプリの `PrefectureAreas` と同じ", () => {
        expect(PREFECTURE_AREAS.map((a) => a.name)).toEqual(["北海道", "東北", "関東", "中部", "近畿", "中国", "四国", "九州", "沖縄"]);
        expect(PREFECTURE_AREAS.map((a) => a.nameEn)).toEqual(["Hokkaido", "Tohoku", "Kanto", "Chubu", "Kinki", "Chugoku", "Shikoku", "Kyushu", "Okinawa"]);
        // 県の数はアプリの range（0..<1, 1..<7, 7..<14, 14..<23, 23..<30, 30..<35, 35..<39, 39..<46, 46..<47）と同じ
        expect(PREFECTURE_AREAS.map((a) => a.slugs.length)).toEqual([1, 6, 7, 9, 7, 5, 4, 7, 1]);
    });

    it("47県がどれか1つの地方に1回だけ入る", () => {
        const all = PREFECTURE_AREAS.flatMap((a) => a.slugs);
        expect(all).toHaveLength(47);
        expect(new Set(all).size).toBe(47);
        for (const p of PREFECTURES) expect(areaOf(p.slug), p.slug).not.toBeNull();
        expect(areaOf(OVERSEAS_SLUG)).toBeNull();
    });

    it("🔴 中部だけ北陸、甲信越、東海の小見出し。三重は近畿、沖縄は九州と別", () => {
        const chubu = PREFECTURE_AREAS.find((a) => a.name === "中部")!;
        expect(chubu.subareas.map((s) => [s.name, s.nameEn, [...s.slugs]])).toEqual([
            ["北陸", "Hokuriku", ["toyama", "ishikawa", "fukui"]],
            ["甲信越", "Koshinetsu", ["niigata", "nagano", "yamanashi"]],
            ["東海", "Tokai", ["gifu", "shizuoka", "aichi"]],
        ]);
        expect(PREFECTURE_AREAS.filter((a) => a.subareas.length > 0).map((a) => a.name)).toEqual(["中部"]);
        expect(areaOf("mie")?.name).toBe("近畿");
        expect(areaOf("okinawa")?.name).toBe("沖縄");
        expect(areaOf("kagoshima")?.name).toBe("九州");
        expect(PREFECTURE_AREAS.filter(isSoloArea).map((a) => a.name)).toEqual(["北海道", "沖縄"]);
    });

    it("8地方の鍵（URL）は変えない", () => {
        expect(REGIONS).toEqual(["北海道", "東北", "関東", "中部", "近畿", "中国", "四国", "九州・沖縄"]);
        expect(prefectureBySlug("okinawa")?.region).toBe("九州・沖縄");
    });

    it("groupByArea: 空の地方と空の小見出しは作らず、表の順に並べる。県でないものは入れない", () => {
        const items = ["okinawa", "aichi", "toyama", "overseas", "hokkaido", "mie", "nagano"].map((slug) => ({ slug }));
        const groups = groupByArea(items, (i) => i.slug);
        expect(groups.map((g) => g.area.name)).toEqual(["北海道", "中部", "近畿", "沖縄"]);
        const chubu = groups[1];
        expect(chubu.parts.map((p) => [p.subarea?.name, p.items.map((i) => i.slug)])).toEqual([
            ["北陸", ["toyama"]], ["甲信越", ["nagano"]], ["東海", ["aichi"]],
        ]);
        expect(groups[0].parts).toEqual([{ subarea: null, items: [{ slug: "hokkaido" }] }]);
        expect(groupByArea([], (i: { slug: string }) => i.slug)).toEqual([]);
    });
});
