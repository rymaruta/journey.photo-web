import { describe, it, expect } from "vitest";
import type { Photo } from "../../data/photos";
import { weeklyPicks, WEEK_MS } from "../weeklyPicks";

const NOW = Date.parse("2026-12-16T03:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString();

let n = 0;
function photo(over: Partial<Photo> = {}): Photo {
    n += 1;
    return {
        id: `p${n}`, src: `/uploads/p${n}.jpg`, title: `写真${n}`, userId: `u${n}`, location: `場所${n}`,
        createdAt: iso(NOW - 30 * DAY), updatedAt: iso(NOW - 30 * DAY), published: true, ...over,
    } as Photo;
}

describe("weeklyPicks（ホームの今週の5枚）", () => {
    it("この7日に運営が選んだ写真を、新しく選んだ順に出す", () => {
        const a = photo({ featured: true, featuredAt: iso(NOW - 1 * DAY) });
        const b = photo({ featured: true, featuredAt: iso(NOW - 2 * DAY) });
        const c = photo({ featured: true, featuredAt: iso(NOW - 3 * DAY) });
        const r = weeklyPicks([c, photo(), a, b], NOW);
        expect(r?.mode).toBe("hand");
        expect(r?.photos.map((p) => p.id)).toEqual([a.id, b.id, c.id]);
        expect(r?.handCount).toBe(3);
    });

    it("前の週に選んだ印は「今週」に入れない", () => {
        const old = [1, 2, 3].map((i) => photo({ featured: true, featuredAt: iso(NOW - WEEK_MS - i * DAY) }));
        expect(weeklyPicks(old, NOW)).toBeNull();
    });

    it("持ち主が直しただけ（updatedAt が新しい）では「運営が選んだ」にしない。印を付けた時刻（featuredAt）で見る", () => {
        const edited = [1, 2, 3].map((i) => photo({ featured: true, updatedAt: iso(NOW - i * DAY), likes: i }));
        const r = weeklyPicks(edited, NOW);
        expect(r?.mode).toBe("auto");
        expect(r?.handCount).toBe(0);
    });

    it("選ばれていない週は、いいねの多い写真から選ぶ（いいね 0 は選ばない）", () => {
        const ps = [photo({ likes: 2 }), photo({ likes: 9 }), photo({ likes: 5 }), photo({ likes: 0 }), photo()];
        const r = weeklyPicks(ps, NOW);
        expect(r?.mode).toBe("auto");
        expect(r?.photos.map((p) => p.likes)).toEqual([9, 5, 2]);
    });

    it("運営が選んだ枚数が足りないときは、いいねの多い写真で足す（運営の分が先）", () => {
        const hand = photo({ featured: true, featuredAt: iso(NOW - DAY) });
        const r = weeklyPicks([photo({ likes: 3 }), hand, photo({ likes: 7 })], NOW);
        expect(r?.mode).toBe("mixed");
        expect(r?.photos[0].id).toBe(hand.id);
        expect(r?.handCount).toBe(1);
    });

    it("同じ人、同じ場所を重ねない（観光スポットの印、撮影地の頭で見る）", () => {
        const ps = [
            photo({ likes: 10, userId: "same" }),
            photo({ likes: 9, userId: "same" }),
            photo({ likes: 8, location: "高屋神社, 香川" }),
            photo({ likes: 7, location: "高屋神社、観音寺" }),
            photo({ likes: 6, spotId: "s1" }),
            photo({ likes: 5, spotId: "s1" }),
            photo({ likes: 4 }),
        ];
        const r = weeklyPicks(ps, NOW);
        expect(r?.photos.map((p) => p.likes)).toEqual([10, 8, 6, 4]);
    });

    it("5枚まで。非公開は出さない。3枚に満たなければ出さない", () => {
        const many = Array.from({ length: 8 }, (_, i) => photo({ likes: 10 + i }));
        expect(weeklyPicks(many, NOW)?.photos).toHaveLength(5);
        expect(weeklyPicks([photo({ likes: 3, published: false }), photo({ likes: 2 }), photo({ likes: 1 })], NOW)).toBeNull();
        expect(weeklyPicks([], NOW)).toBeNull();
    });

    it("未来の日付の印は今週に入れない", () => {
        const future = [1, 2, 3].map((i) => photo({ featured: true, featuredAt: iso(NOW + i * DAY) }));
        expect(weeklyPicks(future, NOW)).toBeNull();
    });
});
