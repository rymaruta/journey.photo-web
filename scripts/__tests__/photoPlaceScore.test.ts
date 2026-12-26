import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { indexByName, pickSamples, sameName, scoreOne, type LedgerSpot, type Sample } from "../lib/photo-place-score";

/** 写真から撮影地を探す AI の当たり具合を測る道具（`measure-photo-place.ts`）の、選び方と当たりの決め方 */
const read = (n: string) => JSON.parse(readFileSync(join(process.cwd(), "content", n), "utf8"));
const spot = (name: string, over: Partial<LedgerSpot> = {}): LedgerSpot =>
    ({ spotId: name, name, status: "published", category: "寺社", region: { country: "日本" }, coords: { lat: 35, lng: 135 }, ...over });
const c = (name: string, nameEn = "") => ({ name, nameEn });

describe("試す写真の選び方", () => {
    const spots = read("spots.json") as LedgerSpot[];
    const samples = read("spot-samples.json") as Record<string, { samples: Sample[] }>;
    const covers = new Set((Object.values(read("spot-images.json")) as { file?: string }[]).map((v) => v.file ?? ""));
    const picks = pickSamples(spots, samples, read("spot-fame.json"), covers);

    it("80枚が、国内と海外、有名と無名、建物と自然と街並みの12の組に散る", () => {
        expect(picks).toHaveLength(80);
        const n = new Map<string, number>();
        for (const p of picks) { const k = `${p.where}/${p.fame}/${p.kind}`; n.set(k, (n.get(k) ?? 0) + 1); }
        expect(n.size).toBe(12);
        expect(Math.min(...n.values())).toBeGreaterThanOrEqual(3);
    });
    it("代表写真を使わず、1か所から1枚だけで、取り先がある", () => {
        expect(picks.filter((p) => covers.has(p.file))).toEqual([]);
        expect(new Set(picks.map((p) => p.spotId)).size).toBe(80);
        for (const p of picks) {
            expect(samples[p.spotId].samples.find((s) => s.file === p.file)?.thumbUrl).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
        }
    });
});

describe("当たりの決め方", () => {
    it("書き方の違いと、広い名前と細かい名前は同じ。短い地名を含むだけの物は違う", () => {
        expect(sameName("東大寺", "東大寺 大仏殿")).toBe(false); // 3字は短いので当たりにしない（きびしい側）
        expect(sameName("伏見稲荷大社", "伏見稲荷大社 千本鳥居")).toBe(true);
        expect(sameName("Kinkaku-ji", "KINKAKUJI")).toBe(true);
        expect(sameName("京都", "京都御所")).toBe(false);
        expect(sameName("", "")).toBe(false);
    });
    it("当たり、後ろで当たり、空、近い所、間違いを分ける", () => {
        const truth = spot("慈照寺", { nameEn: "Ginkaku-ji", aliases: ["銀閣寺"] });
        const by = indexByName([truth, spot("法然院", { coords: { lat: 35.005, lng: 135.002 } }), spot("清水寺", { coords: { lat: 36, lng: 135 } })]);
        expect(scoreOne([c("銀閣寺")], truth, by)).toEqual({ verdict: "first", inLedger: false });
        expect(scoreOne([c("どこか", "Ginkakuji")], truth, by).verdict).toBe("first");
        expect(scoreOne([c("清水寺"), c("銀閣寺")], truth, by).verdict).toBe("listed");
        expect(scoreOne([], truth, by).verdict).toBe("empty");
        expect(scoreOne([c("法然院")], truth, by)).toEqual({ verdict: "near", inLedger: true });
        expect(scoreOne([c("清水寺")], truth, by)).toEqual({ verdict: "wrong", inLedger: true });
        expect(scoreOne([c("ありそうな寺")], truth, by)).toEqual({ verdict: "wrong", inLedger: false });
    });
});

describe("測る道具の決まり", () => {
    const src = readFileSync(join(process.cwd(), "scripts/measure-photo-place.ts"), "utf8");
    it("既定では AI も画像も呼ばず、表と置き場の道具を持たない。候補の名前を記録に出さない", () => {
        expect(src.indexOf('includes("--apply")')).toBeLessThan(src.indexOf("new BedrockRuntimeClient"));
        expect(src).not.toMatch(/client-dynamodb|lib-dynamodb|client-s3|\.\/dynamodb/);
        for (const line of src.split("\n").filter((l) => /console\./.test(l))) expect(line).not.toMatch(/\bgot\b|truth|nameEn|replyText/);
    });
});
