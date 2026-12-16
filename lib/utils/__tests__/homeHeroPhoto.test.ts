import { describe, it, expect } from "vitest";
import type { Photo } from "../../data/photos";
import { homeHeroPhoto, takenMonth, seasonOfMonthNumber, heroAuthorName } from "../homeHeroPhoto";
import { weeklyPicks, picksWithoutHero } from "../weeklyPicks";
import { seasonOfMonth } from "../../data/spotTopics";

const NOW = Date.parse("2026-12-16T03:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString();

let n = 0;
function photo(over: Partial<Photo> = {}): Photo {
    n += 1;
    return {
        id: `h${n}`, src: `/uploads/h${n}.jpg`, srcAvif: `/uploads/h${n}.avif`, title: `写真${n}`, userId: `u${n}`, location: `場所${n}`,
        width: 3000, height: 2000, date: "2025-01-10",
        createdAt: iso(NOW - 30 * DAY), updatedAt: iso(NOW - 30 * DAY), published: true, ...over,
    } as Photo;
}

describe("homeHeroPhoto（最初の画面の大きな写真）", () => {
    it("今週、運営が選んだ写真があれば、季節に関係なくいちばん新しく選んだ1枚", () => {
        const summer = photo({ featured: true, featuredAt: iso(NOW - DAY), date: "2025-08-01" });
        const older = photo({ featured: true, featuredAt: iso(NOW - 3 * DAY) });
        const liked = photo({ likes: 50 });
        expect(homeHeroPhoto([older, liked, summer], NOW, "winter")).toEqual({ photo: summer, reason: "hand" });
    });

    it("選ばれていなければ、いまの季節に撮った写真のうち、いいねの多い1枚", () => {
        const winterA = photo({ likes: 3, date: "2024-12-24" });
        const winterB = photo({ likes: 8, exif: { dateTimeOriginal: "2025:02:01 09:00:00" }, date: undefined });
        const summer = photo({ likes: 40, date: "2025-07-01" });
        const r = homeHeroPhoto([winterA, summer, winterB], NOW, "winter");
        expect(r).toEqual({ photo: winterB, reason: "season" });
    });

    it("季節に合う写真が無ければ null（観光スポットの写真に戻る）。撮った日の無い写真は季節が分からないので使わない", () => {
        expect(homeHeroPhoto([photo({ date: "2025-07-01", likes: 9 }), photo({ date: undefined })], NOW, "winter")).toBeNull();
        expect(homeHeroPhoto([], NOW, "winter")).toBeNull();
        expect(homeHeroPhoto(null, NOW, "winter")).toBeNull();
    });

    it("非公開、注意の印、詳細の版が無い、小さい写真は使わない", () => {
        const ps = [
            photo({ published: false, likes: 9 }),
            photo({ sensitive: true, likes: 9 }),
            photo({ srcAvif: undefined, likes: 9 }),
            photo({ width: 800, height: 600, likes: 9 }),
        ];
        expect(homeHeroPhoto(ps, NOW, "winter")).toBeNull();
        // 大きさの分からない写真は使ってよい（小さいと分かったものだけ外す）
        const unknown = photo({ width: undefined, height: undefined });
        expect(homeHeroPhoto([...ps, unknown], NOW, "winter")?.photo.id).toBe(unknown.id);
    });

    it("季節の区切りは台帳の seasonOfMonth と同じ", () => {
        for (let m = 1; m <= 12; m++) expect(seasonOfMonthNumber(m), `${m}`).toBe(seasonOfMonth(m));
        expect(takenMonth(photo({ date: "2025-03-01" }))).toBe(3);
        expect(takenMonth(photo({ date: "なし", exif: undefined }))).toBe(0);
    });

    it("名前は表示名、無ければ「旅人」", () => {
        expect(heroAuthorName(photo({ displayName: "ka_trip" }), false)).toBe("ka_trip");
        expect(heroAuthorName(photo({ displayName: "", uploaderDisplayName: "別名" }), false)).toBe("別名");
        expect(heroAuthorName(photo({ displayName: " " }), false)).toBe("旅人");
    });
});

describe("picksWithoutHero（大きな写真を今週の5枚から外す）", () => {
    const five = () => [1, 2, 3, 4, 5].map((i) => photo({ featured: true, featuredAt: iso(NOW - i * DAY) }));

    it("大きな写真が入っていれば外し、見出しの枚数は外す前のまま", () => {
        const ps = five();
        const picks = weeklyPicks(ps, NOW);
        const r = picksWithoutHero(picks, ps[0].id);
        expect(r?.photos.map((p) => p.id)).toEqual(ps.slice(1).map((p) => p.id));
        expect(r?.heroIncluded).toBe(true);
        expect(r?.total).toBe(5);
        expect(r?.mode).toBe("hand");
    });

    it("入っていなければそのまま。外して3枚に満たなければ節ごと出さない", () => {
        const ps = five();
        const picks = weeklyPicks(ps, NOW);
        expect(picksWithoutHero(picks, "other")).toMatchObject({ heroIncluded: false, total: 5 });
        const three = weeklyPicks(ps.slice(0, 3), NOW);
        expect(picksWithoutHero(three, ps[0].id)).toBeNull();
        expect(picksWithoutHero(null, ps[0].id)).toBeNull();
    });
});
