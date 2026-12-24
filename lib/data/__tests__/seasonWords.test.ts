import { describe, it, expect } from "vitest";
import rawLedger from "../../../content/spots.json";
import type { Spot } from "../spots";
import { hasSeasonKeyword, spotSights } from "../seasonWords";
import { spotFeedFiles, spotShardFeed } from "../spotFeedShards";

/** アプリの「探す」の札（桜、紅葉、雪景色）が読む、索引の印 `sights`（iOS の札 #807・2026-12-24） */
const ledger = (rawLedger as unknown as Spot[]).filter((s) => s.status === "published");
const spot = (season: string, text: string, country?: string) =>
    ({ spotId: "x", region: { country, prefecture: "京都府" }, seasonalGuide: [{ season, text }] }) as unknown as Spot;
const named = (name: string) => spotSights(ledger.find((s) => s.name === name)!);

describe("spotSights", () => {
    it("季節の案内から読む。別の季節の文、固有名詞、海外は数えない", () => {
        expect(spotSights(spot("spring", "桜が咲きます。"))).toEqual(["sakura"]);
        expect(spotSights(spot("autumn", "紅葉が映えます。"))).toEqual(["koyo"]);
        expect(spotSights(spot("winter", "雪をかぶった門が撮れます。"))).toEqual(["snow"]);
        expect(spotSights(spot("autumn", "桜の葉が色づきます。"))).toEqual([]);
        expect(spotSights(spot("spring", "桜島が見えます。"))).toEqual([]);
        expect(spotSights(spot("autumn", "紅葉が映えます。", "カナダ"))).toEqual([]);
    });

    it("雪を見に行く案内でない文（通行止め、雪が少ない）は雪景色にしない", () => {
        for (const text of ["冬は積雪のために通行止めになります。", "冬でも降雪が少ない傾向の島です。", "地熱が高い部分は冬でも雪が積もることがありません。", "雪割桜が咲きます。"]) {
            expect(spotSights(spot("winter", text)), text).toEqual([]);
        }
        // 注意の一言があっても、景色の案内なら残す
        expect(spotSights(spot("winter", "雪景色が撮れます。足元に注意が必要です。"))).toEqual(["snow"]);
        expect(spotSights(spot("autumn", "昔は秋に紅葉していました。"))).toEqual([]);
    });

    it("実際の台帳: 名所に付き、行けない所に付かない", () => {
        expect(named("大内宿")).toContain("snow");
        expect(named("酸ヶ湯温泉")).toContain("snow");
        expect(named("仁和寺")).toContain("sakura");
        expect(named("永源寺")).toContain("koyo");
        for (const n of ["松見の滝", "網地島", "アトサヌプリ", "室根山", "二上山"]) expect(named(n), n).not.toContain("snow");
        const count = (k: string) => ledger.filter((s) => (spotSights(s) as string[]).includes(k)).length;
        expect(count("sakura")).toBeGreaterThan(150);
        expect(count("koyo")).toBeGreaterThan(150);
        expect(count("snow")).toBeGreaterThan(70);
        // 頁の選び方（日本の行）より多くはならない
        expect(count("snow")).toBeLessThan(ledger.filter((s) => hasSeasonKeyword(s, "winter")).length);
    });

    it("索引の行に載り、無い行は鍵ごと出さない。詳細の区分には入れない（端末の取り直しを起こさない）", () => {
        const feed = spotShardFeed();
        const rows = feed.index.shards.flatMap((s) => s.spots);
        expect(rows.filter((r) => r.sights).length).toBe(ledger.filter((s) => spotSights(s).length).length);
        expect(rows.every((r) => r.sights === undefined || r.sights.length > 0)).toBe(true);
        for (const json of feed.shardJson.values()) expect(json).not.toContain('"sights"');
        expect(spotFeedFiles().length).toBeGreaterThan(0);
    });
});
