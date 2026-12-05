import { describe, it, expect } from "vitest";
import type { Spot } from "../../lib/data/spots";
import { SPOTS } from "../../lib/data/spots";
import { publishableSpots } from "../../lib/utils/spotGuide";
import { loadAllPhotos } from "../../lib/server/photos";
import {
    SPOT_INDEX_RULE,
    spotPageEditorialPhotoCount,
    spotPageIndexable,
    spotPageOwnTextLength,
} from "../../lib/server/spotPagePhotos";
import { sitemapGroups } from "../../lib/server/sitemap";
import { GET as imageSitemap } from "../sitemap-images.xml/route";

/**
 * 🔴 **観光スポットの頁の質の基準**（2026-12-05 判断・`spotPageIndexable`）。
 *
 * Search Console（2026-12-06 の書き出し）で「検出 - インデックス未登録」が 2,774 件。写真が Commons の1〜2枚で
 * 固有の文が短い頁を、サイトマップと検索の登録から外す。頁は建て、リンクも辿らせる。
 * ここは実際の台帳と作例で、閾値の境目と、頁・サイトマップ・画像サイトマップが同じ判定を通ることを見る。
 * （台帳を差し替えて頁の robots を見る試験は `spotNoPhotoNoindex.test.ts`）
 */
const T = 60_000;

/**
 * 固有の文がちょうど `chars` 字の写し（写真はそのまま。代表写真と作例は spotId から決まる）。
 * 概要と見どころは公開の条件なので残し（概要は詳しい概要があれば数えない）、詳しい概要で字数を合わせる
 */
const withText = (s: Spot, chars: number): Spot => {
    const rest = { ...s, seasonalGuide: undefined, timeOfDayGuide: undefined, compositionTips: undefined, description: undefined };
    const hl = (s.highlights ?? []).reduce((n, t) => n + [...t.trim()].length, 0);
    return { ...rest, description: "あ".repeat(Math.max(1, chars - hl)) };
};

describe("固有の文の字数（spotPageOwnTextLength）", () => {
    const base = publishableSpots(SPOTS)[0];

    it("詳しい概要があれば概要は数えない（頭がほぼ同じ文なので二重に数えない）。無ければ概要を数える", () => {
        const s = { ...withText(base, 0), highlights: undefined };
        expect(spotPageOwnTextLength({ ...s, description: "あ".repeat(10), summary: "い".repeat(5) })).toBe(10);
        expect(spotPageOwnTextLength({ ...s, description: undefined, summary: "い".repeat(5) })).toBe(5);
    });

    it("見どころ・季節・時間帯・構図のヒントを足し、出典の要る注意（safetyNotes）と前後の空白は数えない", () => {
        const s: Spot = {
            ...withText(base, 0),
            description: "あ".repeat(3),
            highlights: ["  ab  "],
            seasonalGuide: [{ season: "spring", text: "桜" }],
            timeOfDayGuide: [{ time: "morning", text: "朝日" }],
            compositionTips: ["広角"],
            safetyNotes: ["ここは数えない"],
        };
        expect(spotPageOwnTextLength(s)).toBe(3 + 2 + 1 + 2 + 2);
    });
});

describe("質の基準の境目（実際の台帳の写真で）", () => {
    const spots = publishableSpots(SPOTS);
    const many = spots.find((s) => spotPageEditorialPhotoCount(s) >= SPOT_INDEX_RULE.minPhotos)!;
    const few = spots.find((s) => {
        const n = spotPageEditorialPhotoCount(s);
        return n > 0 && n < SPOT_INDEX_RULE.minPhotos;
    })!;
    const none = spots.find((s) => spotPageEditorialPhotoCount(s) === 0)!;

    it("台帳に3つの形がそろっていて、字数の写しが狙いどおり（この試験が空回りしない）", () => {
        expect(spotPageOwnTextLength(withText(many, SPOT_INDEX_RULE.minText))).toBe(SPOT_INDEX_RULE.minText);
        expect(spotPageEditorialPhotoCount(withText(many, 1))).toBe(spotPageEditorialPhotoCount(many));
        expect(many, "写真3枚以上の公開スポットが無い").toBeTruthy();
        expect(few, "写真1〜2枚の公開スポットが無い").toBeTruthy();
        expect(none, "写真0枚の公開スポットが無い").toBeTruthy();
    });

    it("🔴 写真3枚以上: 固有の文 250 字から載せる（249 字は載せない）", () => {
        expect(spotPageIndexable(withText(many, SPOT_INDEX_RULE.minText - 1), [])).toBe(false);
        expect(spotPageIndexable(withText(many, SPOT_INDEX_RULE.minText), [])).toBe(true);
    });

    it("🔴 写真1〜2枚: 250 字では載せず、500 字から載せる", () => {
        expect(spotPageIndexable(withText(few, SPOT_INDEX_RULE.minText), [])).toBe(false);
        expect(spotPageIndexable(withText(few, SPOT_INDEX_RULE.longText - 1), [])).toBe(false);
        expect(spotPageIndexable(withText(few, SPOT_INDEX_RULE.longText), [])).toBe(true);
    });

    it("写真0枚: 文が長くても載せない", () => {
        expect(spotPageIndexable(withText(none, 3000), [])).toBe(false);
    });
});

describe("頁・サイトマップ・画像サイトマップが同じ判定を通る", () => {
    it("🔴 sitemap-spots と sitemap-images の観光スポットの頁は、どちらも基準に届く頁だけで、同じ集合", { timeout: T }, async () => {
        const photos = (await loadAllPhotos()).filter((p) => p.published !== false);
        const bySlug = new Map(publishableSpots(SPOTS).map((s) => [s.slug, s]));
        const slugOf = (u: string) => new URL(u).pathname.replace(/^\/spots\//, "");
        const detail = (u: string) => /^\/spots\/[^/]+$/.test(new URL(u).pathname) && bySlug.has(slugOf(u));

        const listed = (await sitemapGroups()).spots.map((e) => e.url).filter(detail);
        expect(listed.length, "サイトマップに観光スポットの頁が無い").toBeGreaterThan(100);
        for (const u of listed) expect(spotPageIndexable(bySlug.get(slugOf(u))!, photos), u).toBe(true);

        const xml = await (await imageSitemap()).text();
        const imaged = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter(detail);
        expect(imaged.length).toBeGreaterThan(100);
        for (const u of imaged) expect(spotPageIndexable(bySlug.get(slugOf(u))!, photos), u).toBe(true);
        // 画像サイトマップは画像のある頁だけ。基準に届く頁は写真が1枚以上あるので、両方は同じ集合になる
        expect(new Set(imaged)).toEqual(new Set(listed));

        // 外れる頁もある（基準が空回りしていない）
        const out = [...bySlug.values()].filter((s) => !spotPageIndexable(s, photos));
        expect(out.length).toBeGreaterThan(100);
    });
});
