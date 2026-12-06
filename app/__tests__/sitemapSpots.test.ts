import { describe, it, expect, vi } from "vitest";
import { allSitemapEntries as sitemap } from "../../lib/server/sitemap";
import { siteConfig } from "../../lib/utils/seo";
import { prefectureByName } from "../../lib/data/prefectures";
import type { Spot } from "../../lib/data/spots";

/**
 * 🔴 **運営未確認の下書き（`review`）をサイトマップに載せない。**
 *
 * 2026-09-24 の台帳は 1,417件が全部「確認済み」を名乗っていて、サイトマップ
 * 1,522本の 96% が誰も確かめていない AI の文章になるところだった。
 * 検索に載せるのは**人が確かめた行だけ**——個別ページも、県の一覧も、索引も。
 *
 * `sitemapIndexPages.test.ts` は実際の `photos.json` で「空回り」を見張って
 * いるので、台帳の差し替えはこのファイルに分ける（`vi.mock` はファイル全体に効く）。
 */
const ledger = vi.hoisted(() => ({ spots: [] as unknown[] }));
vi.mock("../../lib/data/spots", () => ({ get SPOTS() { return ledger.spots; } }));

/** 建てる条件を満たす1件。`status` と確認者だけを変えて使う */
function spot(slug: string, prefecture: string, over: Partial<Spot> = {}): Spot {
    return {
        spotId: `sp_${slug.padEnd(12, "0").slice(0, 12)}`,
        slug,
        name: slug,
        summary: "あ".repeat(40),
        region: { country: "日本", prefecture },
        coords: { lat: 35, lng: 135 },
        highlights: ["見どころ"],
        officialWebsiteUrl: "https://example.example/",
        status: "review",
        draftedAt: "2026-09-24",
        createdAt: "2026-09-24T00:00:00.000Z",
        updatedAt: "2026-09-24T00:00:00.000Z",
        ...over,
    };
}

/**
 * 代表写真と長い詳しい概要（質の基準に届かない頁はサイトマップに載らないので、公開の行は基準に届かせる。
 * 写真1枚＋固有の文 500 字・`spotPageIndexable`・2026-12-05）
 */
const cover = (slug: string): Pick<Spot, "coverImage" | "description"> => ({
    coverImage: { src: `/images/spots/${slug}.jpg`, alt: slug, credit: "運営", license: "owner", checkedAt: "2026-09-25", verifiedPlace: true },
    description: "い".repeat(500),
});
const published = { status: "published" as const, verifiedBy: "運営", verifiedAt: "2026-09-25" };
const verified = { ...published, ...cover("verified") };

describe("サイトマップ: 観光スポットは人が確かめた行だけ", () => {
    it("下書きの個別ページ・下書きしか無い県・確認1件の県は載らない", async () => {
        ledger.spots = [
            spot("kagawa-a", "香川県"),
            spot("kagawa-b", "香川県"),
            spot("kagawa-c", "香川県"),
            spot("hokkaido-a", "北海道", verified),
            spot("hokkaido-b", "北海道", verified),
            spot("hokkaido-c", "北海道", verified),
            spot("aomori-a", "青森県", verified),
            spot("aomori-b", "青森県", verified),
            spot("tokyo-a", "東京都", verified),
            spot("tokyo-b", "東京都"),
        ];
        const urls = new Set((await sitemap()).map((e) => e.url));
        const base = siteConfig.url;

        const spotUrls = [...urls].filter((u) => u.startsWith(`${base}/spots/`) && !u.includes("/spots/area/"));
        expect(spotUrls.sort()).toEqual([
            `${base}/spots/aomori-a`, `${base}/spots/aomori-b`,
            `${base}/spots/hokkaido-a`, `${base}/spots/hokkaido-b`, `${base}/spots/hokkaido-c`, `${base}/spots/tokyo-a`,
        ]);

        const area = (name: string) => `${base}/spots/area/${prefectureByName(name)?.slug}`;
        // 2026-12-06 判断: 県の一覧は、質の基準に届く観光スポットが3件以上の県だけ（`spotListIndexable`）
        expect(urls.has(area("北海道")), "確認3件の県は載る").toBe(true);
        expect(urls.has(area("青森県")), "確認2件の県が載っている（3件に届かない）").toBe(false);
        expect(urls.has(area("香川県")), "下書き3件だけの県が載っている").toBe(false);
        expect(urls.has(area("東京都")), "確認1件（＋下書き1件）の県が載っている").toBe(false);
        // 索引は確認済みが3件以上あるので載る
        expect(urls.has(`${base}/spots`)).toBe(true);
    });

    it("全件が下書きなら、/spots も県の一覧も個別ページも1本も載らない", async () => {
        ledger.spots = [spot("a", "香川県"), spot("b", "香川県"), spot("c", "北海道")];
        const urls = [...new Set((await sitemap()).map((e) => e.url))];
        const isSpots = (u: string) => {
            const path = new URL(u).pathname;
            return path === "/spots" || path.startsWith("/spots/");
        };
        expect(urls.filter(isSpots)).toEqual([]);
    });
});

describe("サイトマップ: 県の一覧と /spots の lastmod は中身の更新日（2026-11-09）", () => {
    it("県の一覧は、その県の頁が並べる行の updatedAt の最大。/spots は全体の最大。ビルドの日時は入らない", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2031-01-02T03:04:05.000Z"));
        try {
            ledger.spots = [
                spot("hokkaido-a", "北海道", { ...verified, updatedAt: "2026-10-01T00:00:00.000Z" }),
                spot("hokkaido-b", "北海道", { ...verified, updatedAt: "2026-11-02T00:00:00.000Z" }),
                spot("aomori-a", "青森県", { ...verified, updatedAt: "2026-09-30T00:00:00.000Z" }),
                spot("aomori-b", "青森県", { ...verified, updatedAt: "2026-09-29T00:00:00.000Z" }),
                // 県の一覧は3件以上で載る（2026-12-06・`spotListIndexable`）。最大を変えない古い行を足す
                spot("hokkaido-c", "北海道", { ...verified, updatedAt: "2026-01-01T00:00:00.000Z" }),
                spot("aomori-c", "青森県", { ...verified, updatedAt: "2026-01-01T00:00:00.000Z" }),
            ];
            const entries = await sitemap();
            const base = siteConfig.url;
            const lm = (path: string) => entries.find((e) => e.url === `${base}${path}`)?.lastModified;
            const area = (name: string) => `/spots/area/${prefectureByName(name)?.slug}`;
            expect(lm(area("北海道"))).toBe("2026-11-02T00:00:00.000Z");
            expect(lm(area("青森県"))).toBe("2026-09-30T00:00:00.000Z");
            expect(lm("/spots")).toBe("2026-11-02T00:00:00.000Z");
            // 個別ページはそのスポットの更新日
            expect(new Date(lm("/spots/aomori-b") as string | Date).toISOString()).toBe("2026-09-29T00:00:00.000Z");
        } finally {
            vi.useRealTimers();
        }
    });

    it("更新日の無い行ばかりの県は、lastmod を書かない（ビルドの日時で埋めない）", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2031-01-02T03:04:05.000Z"));
        try {
            ledger.spots = [
                spot("hokkaido-a", "北海道", { ...verified, updatedAt: undefined }),
                spot("hokkaido-b", "北海道", { ...verified, updatedAt: undefined }),
                spot("hokkaido-c", "北海道", { ...verified, updatedAt: undefined }),
            ];
            const entries = await sitemap();
            const spotsRows = entries.filter((x) => x.url.includes("/spots"));
            expect(spotsRows.length, "対象の行が無い（見張りが空回りしている）").toBeGreaterThan(3);
            for (const e of spotsRows) expect(e.lastModified, e.url).toBeUndefined();
        } finally {
            vi.useRealTimers();
        }
    });
});

