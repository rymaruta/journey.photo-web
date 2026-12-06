import { describe, it, expect } from "vitest";
import type { Metadata } from "next";
import type { Photo } from "../../lib/data/photos";
import type { Spot } from "../../lib/data/spots";
import { SPOTS } from "../../lib/data/spots";
import { isPublished, visibleSpots } from "../../lib/utils/spotGuide";
import { siteConfig, INDEXABLE_ROBOTS, NOINDEX_FOLLOW_ROBOTS } from "../../lib/utils/seo";
import { loadAllPhotos } from "../../lib/server/photos";
import { spotPageIndexable } from "../../lib/server/spotPagePhotos";
import { spotListIndexable, indexableSpotCount, MIN_INDEXABLE_LIST_SPOTS } from "../../lib/server/spotListIndexable";
import { sitemapGroups } from "../../lib/server/sitemap";
import { ROUTES } from "../../lib/routes";
import * as spotsIndex from "../spots/page";
import * as area from "../spots/area/[area]/page";
import * as country from "../spots/area/[area]/[country]/page";
import * as city from "../spots/city/[pref]/[city]/page";
import * as theme from "../spots/theme/[category]/[place]/page";
import * as season from "../spots/season/[season]/page";
import * as seasonRegion from "../spots/season/[season]/[region]/page";
import * as seasonTheme from "../spots/season/[season]/theme/[category]/page";
import * as momiji from "../spots/momiji/page";
import * as momijiPlace from "../spots/momiji/[place]/page";
import * as sakura from "../spots/sakura/page";
import * as sakuraPlace from "../spots/sakura/[place]/page";
import * as snow from "../spots/snow/page";
import * as snowPlace from "../spots/snow/[place]/page";

/**
 * 🔴 **観光スポットの一覧の頁の質の基準**（2026-12-06 判断・`spotListIndexable`）。
 *
 * 一覧の頁（テーマ、季節、市区町村、国、県、紅葉・桜・雪景色、`/spots`）は、質の基準（`spotPageIndexable`）に届く
 * 観光スポットが3件以上並ぶときだけ検索に載せ、サイトマップ（areas と hubs）に入れる。届かない頁は `noindex, follow` で
 * サイトマップの外（頁は建てて 200）。頁の robots とサイトマップが**同じ集合**になることを、全部の頁の route で見る。
 */

const T = 300_000;

type Route = {
    generateStaticParams?: () => Array<Record<string, string>>;
    generateMetadata: (a: { params: Promise<Record<string, string>> }) => Promise<Metadata>;
};
// 一覧の頁の route（areas と hubs のサイトマップに載る頁）。郷土料理（/food）は観光スポットの一覧ではないので外す
const ROUTES_UNDER_TEST: Array<[string, Route]> = [
    ["/spots", spotsIndex as unknown as Route],
    ["県", area as unknown as Route],
    ["国", country as unknown as Route],
    ["市区町村", city as unknown as Route],
    ["テーマ", theme as unknown as Route],
    ["季節", season as unknown as Route],
    ["季節の地方", seasonRegion as unknown as Route],
    ["季節の種類", seasonTheme as unknown as Route],
    ["紅葉", momiji as unknown as Route],
    ["紅葉の地域", momijiPlace as unknown as Route],
    ["桜", sakura as unknown as Route],
    ["桜の地域", sakuraPlace as unknown as Route],
    ["雪景色", snow as unknown as Route],
    ["雪景色の地域", snowPlace as unknown as Route],
];

/** 全部の一覧の頁の canonical と robots（route の `generateMetadata` そのものを通す） */
async function allListPages(): Promise<Array<{ kind: string; url: string; index: boolean }>> {
    const out: Array<{ kind: string; url: string; index: boolean }> = [];
    for (const [kind, r] of ROUTES_UNDER_TEST) {
        const params = r.generateStaticParams ? r.generateStaticParams() : [{}];
        for (const p of params) {
            const m = await r.generateMetadata({ params: Promise.resolve(p) });
            const robots = m.robots as { index?: boolean };
            // robots は2つの形のどちらか（レイアウトの googlebot の指定を消さない・`indexableRobots.test.ts`）
            expect([INDEXABLE_ROBOTS, NOINDEX_FOLLOW_ROBOTS], `${kind} ${JSON.stringify(p)}`).toContainEqual(robots);
            const url = String(m.alternates?.canonical ?? "");
            expect(url, `${kind} ${JSON.stringify(p)} の canonical`).not.toBe("");
            out.push({ kind, url, index: robots.index !== false });
        }
    }
    return out;
}

const isFood = (u: string) => u.startsWith(`${siteConfig.url}${ROUTES.FOOD("x").replace(/x$/, "")}`);

describe("spotListIndexable（一覧の頁の robots とサイトマップが通る1つの判定）", () => {
    // 台帳から、質の基準に届く公開の観光スポットと、届かない公開の観光スポットを取る（利用者の写真なしで数える）
    const published = visibleSpots(SPOTS).filter(isPublished);
    const good = published.filter((s) => spotPageIndexable(s, []));
    const thin = published.filter((s) => !spotPageIndexable(s, []));

    it("台帳に、届く行と届かない行が両方ある（見張りが空回りしない）", () => {
        expect(good.length).toBeGreaterThanOrEqual(MIN_INDEXABLE_LIST_SPOTS + 1);
        expect(thin.length).toBeGreaterThanOrEqual(MIN_INDEXABLE_LIST_SPOTS + 1);
        expect(MIN_INDEXABLE_LIST_SPOTS).toBe(3);
    });

    it("境目: 届く観光スポットが2件なら載せない、3件なら載せる（届かない行は何件あっても数えない）", () => {
        const two = [...good.slice(0, 2), ...thin.slice(0, 10)];
        const three = [...good.slice(0, 3), ...thin.slice(0, 10)];
        expect(indexableSpotCount(two, [])).toBe(2);
        expect(spotListIndexable(two, [])).toBe(false);
        expect(indexableSpotCount(three, [])).toBe(3);
        expect(spotListIndexable(three, [])).toBe(true);
        expect(spotListIndexable(thin.slice(0, 50), [])).toBe(false);
    });

    it("下書き（公開前）の行は、質が足りていても数えない（スポットの頁の robots と同じ条件）", () => {
        const drafts = good.slice(0, 3).map((s) => ({ ...s, status: "review" }) as Spot);
        expect(spotListIndexable(drafts, [])).toBe(false);
        expect(spotListIndexable([...good.slice(0, 2), drafts[2]], [])).toBe(false);
    });

    it("届かない行に利用者の公開写真が結ばれると数える（基準に届けば次のビルドで戻る）", () => {
        const members = [...good.slice(0, 2), thin[0]];
        expect(spotListIndexable(members, [])).toBe(false);
        const photo = {
            id: "zz-list", src: "https://journey-photo.com/uploads/u1/zz-list.jpg", published: true, spotId: thin[0].spotId,
            createdAt: "2026-05-01T00:00:00Z", date: "2026-05-01",
        } as unknown as Photo;
        expect(spotListIndexable(members, [photo])).toBe(true);
        // 非公開の写真は数えない
        expect(spotListIndexable(members, [{ ...photo, published: false } as Photo])).toBe(false);
    });
});

describe("一覧の頁: robots とサイトマップが同じ集合（台帳と写真の本物で全頁を見る）", () => {
    it("index の頁 ＝ サイトマップ（areas と hubs、郷土料理を除く）の URL。noindex の頁も建っている（200）", async () => {
        const pages = await allListPages();
        const g = await sitemapGroups();
        const listed = [...g.areas, ...g.hubs].map((e) => e.url).filter((u) => !isFood(u));
        const indexed = pages.filter((p) => p.index).map((p) => p.url);

        expect(new Set(listed).size, "サイトマップに同じ URL が2回ある").toBe(listed.length);
        // noindex なのにサイトマップに在る頁
        const listedSet = new Set(listed);
        const noindexListed = pages.filter((p) => !p.index && listedSet.has(p.url)).map((p) => p.url);
        expect(noindexListed, "noindex なのにサイトマップに在る").toEqual([]);
        // index なのにサイトマップに無い頁
        expect(indexed.filter((u) => !listedSet.has(u)), "index なのにサイトマップに無い").toEqual([]);
        // サイトマップの URL は、どれも建っている一覧の頁
        const built = new Set(pages.map((p) => p.url));
        expect(listed.filter((u) => !built.has(u)), "サイトマップにあるのに建っていない").toEqual([]);

        // 外れる頁が実際にある（質の基準が効いている）。外れた頁も generateStaticParams に残る＝建てて 200 を返す
        const dropped = pages.filter((p) => !p.index);
        expect(dropped.length).toBeGreaterThan(0);
        expect(indexed.length).toBeGreaterThan(0);
    }, T);

    it("route の robots は spotListIndexable の答えそのもの（頁に並ぶ観光スポットで数え直す）", async () => {
        const photos = await loadAllPhotos();
        const { themeTopics, themeView } = await import("../../lib/data/spotTopics");
        let index = 0;
        let noindex = 0;
        for (const t of themeTopics()) {
            const view = themeView(t.categorySlug, t.place.slug)!;
            const m = await theme.generateMetadata({ params: Promise.resolve({ category: t.categorySlug, place: t.place.slug }) });
            const want = spotListIndexable(view.members, photos);
            expect((m.robots as { index?: boolean }).index !== false, view.path).toBe(want);
            if (want) index++;
            else noindex++;
        }
        expect(index).toBeGreaterThan(0);
        expect(noindex).toBeGreaterThan(0);
    }, T);
});
