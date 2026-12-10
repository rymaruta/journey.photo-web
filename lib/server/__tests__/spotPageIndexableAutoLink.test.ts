import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Photo } from "../../data/photos";
import type { Spot } from "../../data/spots";

/**
 * 観光スポットの頁の質の基準（`spotPageIndexable`）のうち、**利用者の写真が自動の結びだけで付く**場合（2026-12-10）。
 *
 * 写真の結びは「本人が選んだ `spotId`、無ければ自動の結び」（`effectiveSpotId`）。自動の結びを見なくなると、
 * 作例も文も足りない頁は、自動で結ばれた写真があっても検索から外れる。自動の結びの表（`autoLinksFor`）は
 * 台帳の照合で作るので、ここでは表を差し替えて、判定がその表を読むことだけを見る
 */
const table = vi.hoisted(() => ({ current: {} as Record<string, string> }));
vi.mock("../spotAutoLinks", () => ({ autoLinksFor: () => table.current }));

const { spotPageIndexable, spotPageEditorialPhotoCount, spotPageOwnTextLength } = await import("../spotPagePhotos");

/** 作例も文も無い観光スポット（台帳に無い spotId と slug なので、代表写真も作例も引けない） */
const SPOT = { spotId: "sp_autolink_test", slug: "autolink-test", name: "自動の結びの試験" } as unknown as Spot;
const photo = (over: Partial<Photo> = {}) => ({ id: "p-auto", src: "https://cdn/p.jpg", ...over }) as Photo;

beforeEach(() => { table.current = {}; });

describe("spotPageIndexable: 自動の結びだけで付いた写真", () => {
    it("前提: この観光スポットは作例も文も無く、写真が無ければ載せない", () => {
        expect(spotPageEditorialPhotoCount(SPOT)).toBe(0);
        expect(spotPageOwnTextLength(SPOT)).toBe(0);
        expect(spotPageIndexable(SPOT, [photo()])).toBe(false);
    });

    it("公開の写真が自動の結びだけで1枚付けば載せる（本人が選んだ spotId は無い）", () => {
        table.current = { "p-auto": SPOT.spotId };
        expect(spotPageIndexable(SPOT, [photo()])).toBe(true);
    });

    it("同じ条件でも、下書きの写真だけなら載せない", () => {
        table.current = { "p-auto": SPOT.spotId };
        expect(spotPageIndexable(SPOT, [photo({ published: false })])).toBe(false);
    });

    it("本人が選んだ spotId は自動の結びより先に見る（別の観光スポットを選んでいれば付かない）", () => {
        table.current = { "p-auto": SPOT.spotId };
        expect(spotPageIndexable(SPOT, [photo({ spotId: "sp_other" })])).toBe(false);
        table.current = {};
        expect(spotPageIndexable(SPOT, [photo({ spotId: SPOT.spotId })])).toBe(true);
    });
});
