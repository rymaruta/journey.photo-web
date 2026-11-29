import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Spot } from "../../lib/data/spots";
import type { Photo } from "../../lib/data/photos";

/**
 * 🔴 **写真が0枚の観光スポットの頁は検索に出さない**（2026-11-29 判断・札 journey.photo-ios#701 の案1・owner 承認）。
 *
 * - 写真0枚: `noindex, follow` で、`sitemap-spots.xml` に載らない（頁は建てる）
 * - 写真1枚以上（代表写真・作例・結ばれた利用者の公開写真のどれか）: index で、サイトマップに載る
 * - 写真が入れば次のビルドで戻る（手で戻す印は無い）。題・説明は写真の有無で変えない（案2「4週間変えない」）
 *
 * 台帳と写真を差し替えて、頁の `generateMetadata` とサイトマップを同じ入力で見る。
 */
const ledger = vi.hoisted(() => ({ spots: [] as unknown[] }));
vi.mock("../../lib/data/spots", () => ({ get SPOTS() { return ledger.spots; } }));
const store = vi.hoisted(() => ({ photos: [] as unknown[] }));
vi.mock("../../lib/server/photos", async (orig) => ({
    ...(await orig<typeof import("../../lib/server/photos")>()),
    loadAllPhotos: async () => store.photos,
}));

import { generateMetadata as spotMetadata } from "../spots/[slug]/page";
import { sitemapGroups } from "../../lib/server/sitemap";
import { spotPageHasPhotos, spotPageHasEditorialPhotos } from "../../lib/server/spotPagePhotos";
import { resetSpotAutoLinkCache } from "../../lib/server/spotAutoLinks";
import { INDEXABLE_ROBOTS, NOINDEX_FOLLOW_ROBOTS, siteConfig } from "../../lib/utils/seo";

function spot(slug: string, over: Partial<Spot> = {}): Spot {
    return {
        spotId: `sp_${slug.padEnd(12, "0").slice(0, 12)}`,
        slug,
        name: slug,
        summary: "あ".repeat(40),
        region: { country: "日本", prefecture: "香川県" },
        coords: { lat: 34, lng: 134 },
        highlights: ["見どころ"],
        officialWebsiteUrl: "https://example.example/",
        status: "published",
        verifiedBy: "運営",
        verifiedAt: "2026-09-25",
        createdAt: "2026-09-25T00:00:00.000Z",
        updatedAt: "2026-09-25T00:00:00.000Z",
        ...over,
    };
}

const withCover = (slug: string): Partial<Spot> => ({
    coverImage: { src: `/images/spots/${slug}.jpg`, alt: slug, credit: "運営", license: "owner", checkedAt: "2026-09-25", verifiedPlace: true },
});

const userPhoto = (id: string, spotId: string, over: Record<string, unknown> = {}) => ({
    id, src: `https://journey-photo.com/uploads/u1/${id}.jpg`, published: true, spotId,
    createdAt: "2026-05-01T00:00:00Z", date: "2026-05-01", ...over,
});

const meta = async (slug: string) => spotMetadata({ params: Promise.resolve({ slug }) });
const robotsOf = async (slug: string) => (await meta(slug)).robots;
const sitemapSpotUrls = async () => (await sitemapGroups()).spots.map((e) => e.url);
const url = (slug: string) => `${siteConfig.url}/spots/${slug}`;

beforeEach(() => {
    ledger.spots = [];
    store.photos = [];
    resetSpotAutoLinkCache();
});

describe("写真0枚の観光スポットの頁は noindex で、サイトマップに無い（札 #701）", () => {
    it("写真0枚の頁は noindex, follow・サイトマップに無い。写真のある頁は index・サイトマップに有る", async () => {
        ledger.spots = [spot("nophoto"), spot("hascover", withCover("hascover"))];

        expect(await robotsOf("nophoto"), "写真0枚の頁が検索に出る").toEqual(NOINDEX_FOLLOW_ROBOTS);
        expect(await robotsOf("hascover"), "写真のある頁が検索から消えた").toEqual(INDEXABLE_ROBOTS);

        const urls = await sitemapSpotUrls();
        expect(urls, "写真0枚の頁がサイトマップに有る").not.toContain(url("nophoto"));
        expect(urls, "写真のある頁がサイトマップから消えた").toContain(url("hascover"));
    });

    it("代表写真が無くても、スポットに結ばれた利用者の公開写真が1枚あれば index・サイトマップに有る（写真が入れば戻る）", async () => {
        const s = spot("userphoto");
        ledger.spots = [s];
        expect(await robotsOf("userphoto")).toEqual(NOINDEX_FOLLOW_ROBOTS);
        expect(await sitemapSpotUrls()).not.toContain(url("userphoto"));

        // 写真が入った次のビルド
        store.photos = [userPhoto("a", s.spotId)];
        resetSpotAutoLinkCache();
        expect(await robotsOf("userphoto"), "写真が入っても noindex のまま").toEqual(INDEXABLE_ROBOTS);
        expect(await sitemapSpotUrls(), "写真が入ってもサイトマップに戻らない").toContain(url("userphoto"));
    });

    it("非公開の写真・別のスポットの写真は数えない", async () => {
        const s = spot("private");
        ledger.spots = [s];
        store.photos = [
            userPhoto("p", s.spotId, { published: false }),
            userPhoto("o", "sp_other000000"),
        ];
        expect(await robotsOf("private")).toEqual(NOINDEX_FOLLOW_ROBOTS);
        expect(await sitemapSpotUrls()).not.toContain(url("private"));
    });

    it("題と説明は写真の有無で変えない（noindex にしても同じ文のまま・案2）", async () => {
        ledger.spots = [spot("nophoto")];
        const m = await meta("nophoto");
        expect(m.title).toEqual({ absolute: "nophotoの観光スポット情報（香川県）" });
        expect(typeof m.description).toBe("string");
        expect(m.alternates?.canonical, "canonical が消えた").toBe(url("nophoto"));
    });

    it("下書きの扱いは今までどおり（写真があっても公開前は noindex）", async () => {
        ledger.spots = [spot("drafted", { ...withCover("drafted"), status: "review", verifiedBy: undefined, verifiedAt: undefined, draftedAt: "2026-09-24" })];
        // 下書きは建てない設定（`BUILD_DRAFT_SPOTS = false`）なので、頁が無い扱いの noindex
        expect((await robotsOf("drafted")) as { index?: boolean }).toMatchObject({ index: false, follow: true });
        expect(await sitemapSpotUrls()).not.toContain(url("drafted"));
    });
});

describe("spotPageHasPhotos（頁とサイトマップが通る1つの判定）", () => {
    it("代表写真・結ばれた公開写真のどれかがあれば true。どれも無ければ false", () => {
        const s = spot("judge");
        expect(spotPageHasPhotos(s, [])).toBe(false);
        expect(spotPageHasPhotos(spot("judge", withCover("judge")), [])).toBe(true);
        expect(spotPageHasPhotos(s, [userPhoto("x", s.spotId) as unknown as Photo])).toBe(true);
        expect(spotPageHasPhotos(s, [userPhoto("y", s.spotId, { published: false }) as unknown as Photo])).toBe(false);
    });

    it("spotPageHasEditorialPhotos は利用者の写真を数えない（アプリの索引の `pagePhotos`・2026-11-29）", () => {
        const s = spot("judge");
        expect(spotPageHasEditorialPhotos(s)).toBe(false);
        expect(spotPageHasEditorialPhotos(spot("judge", withCover("judge")))).toBe(true);
        // 利用者の写真だけの頁: 頁は写真あり、印は無し（アプリが自分で数える）
        expect(spotPageHasPhotos(s, [userPhoto("x", s.spotId) as unknown as Photo])).toBe(true);
        expect(spotPageHasEditorialPhotos(s)).toBe(false);
    });
});
