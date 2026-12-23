import { describe, it, expect } from "vitest";
import rawLedger from "../../../content/spots.json";
import rawFame from "../../../content/spot-fame.json";
import rawNotes from "../../../scripts/spot-batch/state/spot-fame-notes.json";
import type { Spot } from "../spots";
import { buildSpotShardFeed, spotShardFeed } from "../spotFeedShards";
import { buildFame, countryScale, isTown, TOWN_MAX } from "../../../scripts/spot-fame.mjs";

/** 知られ具合の印（`content/spot-fame.json`・`scripts/spot-fame.mjs`・2026-12-23）。アプリの「AI に聞く」の並びが読む */

const ledger = rawLedger as unknown as Spot[];
const fame: Record<string, number> = rawFame;
const published = ledger.filter((s) => s.status === "published");

function of(slug: string): number {
    const spot = published.find((s) => s.slug === slug);
    if (!spot) throw new Error(`公開行に無い: ${slug}`);
    return fame[spot.spotId] ?? 0;
}

const row = (over: Partial<Spot>): Spot => ({
    spotId: "sp_a", slug: "a", name: "名所", status: "published", category: "建築", summary: "塔です。", region: { country: "フランス" }, ...over,
} as Spot);

describe("content/spot-fame.json", () => {
    it("公開済みの行だけ・1〜9 の整数だけ（0 は書かない）", () => {
        const ids = new Set(published.map((s) => s.spotId));
        expect(Object.keys(fame).filter((id) => !ids.has(id)), "docs/spot-batch-runbook.md 17 章のとおり作り直す").toEqual([]);
        expect(Object.values(fame).filter((v) => !Number.isInteger(v) || v < 1 || v > 9)).toEqual([]);
        expect(Object.keys(fame).length).toBeGreaterThan(7000);
    });

    it("直しの表は、公開行を指し、名前が台帳と合い、理由がある", () => {
        const byId = new Map(ledger.map((s) => [s.spotId, s.name]));
        for (const [id, note] of Object.entries(rawNotes.spots as Record<string, { name: string; reason: string; kind?: string }>)) {
            expect(byId.get(id), id).toBe(note.name);
            expect(note.reason.length, note.name).toBeGreaterThan(3);
            if (note.kind === "drop") expect(fame[id], note.name).toBeUndefined();
        }
    });

    it("代表の並び", () => {
        expect(of("louvre")).toBeGreaterThan(of("musee-marmottan-monet"));
        expect(of("louvre")).toBeGreaterThan(of("louvre-lens"));
        for (const slug of ["louvre", "eiffel-tower", "colosseum", "himeji-castle", "kiyomizudera", "mont-saint-michel"]) {
            expect(of(slug), slug).toBeGreaterThanOrEqual(8);
        }
        // 同じ「清水寺」でも、播州の清水寺は低い
        const other = published.find((s) => s.name === "播州 清水寺（加東市）")!;
        expect(fame[other.spotId] ?? 0).toBeLessThanOrEqual(3);
        expect(of("uozu-shinkirou"), "番号が蜃気楼という現象の記事").toBe(0);
        // 数だけなら 223 で全体の1位の町
        const valparaiso = published.find((s) => s.name === "バルパライソ")!;
        expect(fame[valparaiso.spotId]).toBeLessThanOrEqual(TOWN_MAX);
    });
});

describe("段の決め方", () => {
    it("自治体は抑える。遺跡が主役の村や、所在地に市町村が並ぶ山は自治体に数えない", () => {
        expect(isTown(row({ name: "サルラ", category: "町並み", summary: "フランス南西部の町です。中世の家が残ります。" }))).toBe(true);
        expect(isTown(row({ name: "椎葉村", category: "町並み", summary: "宮崎県の山あいにあります。" }))).toBe(true);
        expect(isTown(row({ name: "ルンビニ", category: "遺跡", summary: "釈迦の生まれたとされる村で、聖地です。" }))).toBe(false);
        expect(isTown(row({ name: "駒ヶ岳", category: "山岳", summary: "森町、七飯町、鹿部町にまたがる山で、火山です。" }))).toBe(false);
        const town = row({ spotId: "sp_t", category: "町並み", summary: "フランスの町です。" });
        const out = buildFame([row({}), town], { sp_a: ["Q1", 90], sp_t: ["Q2", 90] }, {});
        expect(out.sp_a).toBeGreaterThan(out.sp_t);
    });

    it("直しの表: 外す・数を替える・手で付ける。数が無い行と小さい行は書かない", () => {
        const spots = ["d", "r", "f", "n", "s", "x"].map((k) => row({ spotId: k, status: k === "x" ? "review" : "published" } as Partial<Spot>));
        expect(buildFame(spots, { d: ["Q1", 79], r: ["Q2", 1], s: ["Q3", 2], x: ["Q4", 200] }, {
            d: { kind: "drop" }, r: { wikipedias: 200 }, f: { kind: "fixed", fame: 5 },
        })).toEqual({ r: 9, f: 5 });
    });

    it("国の水準: 上位1割の数が小さい国ほど上げる（2倍まで）。行の少ない国はそろえない", () => {
        const many = (country: string, value: number) => Array.from({ length: 20 }, () => ({ country, value }));
        const scale = countryScale([...many("低", 5), ...many("高", 200), { country: "少", value: 1 }]);
        expect([scale.get("低"), scale.get("高"), scale.get("少")]).toEqual([2, 0.9, 1]);
    });
});

describe("索引（spot-feed/index.json）", () => {
    it("印のある行にだけ fame が載り、詳細の区分には載らない", () => {
        const feed = spotShardFeed();
        const rows = feed.index.shards.flatMap((s) => s.spots);
        expect(Object.fromEntries(rows.filter((r) => "fame" in r).map((r) => [r.spotId, r.fame]))).toEqual(fame);
        expect([...feed.shardJson.values()].some((j) => j.includes('"fame"')), "詳細に入れると指紋が変わり、全端末が取り直す").toBe(false);
    });

    it("印の無い行は鍵ごと出さない", () => {
        const bare = published.find((s) => !(s.spotId in fame))!;
        const rows = buildSpotShardFeed([bare], {}).index.shards.flatMap((s) => s.spots);
        expect(rows.map((r) => r.spotId)).toEqual([bare.spotId]);
        expect("fame" in rows[0]).toBe(false);
    });
});
