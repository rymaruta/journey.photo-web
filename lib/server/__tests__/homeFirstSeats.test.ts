import { describe, it, expect } from "vitest";
import type { Photo } from "@/lib/data/photos";
import { SPOTS } from "@/lib/data/spots";
import { homeSeasonalSpots } from "@/lib/data/spotTopics";
import { homeFirstSeats, HOME_FIRST_SEATS_MAX } from "../homeFirstSeats";

const DEC = new Date("2026-12-16T03:00:00Z");
const slugToId = new Map(SPOTS.map((s) => [s.slug, s.spotId]));

describe("homeFirstSeats（ホームの最初の1枚の席）", () => {
    it("いまの季節の観光スポットを、季節の行（先頭6件）とかぶらずに最大8件出す", () => {
        const r = homeFirstSeats(DEC, []);
        expect(r?.season).toBe("winter");
        expect(r?.seasonJa).toBe("冬");
        expect(r?.spots).toHaveLength(HOME_FIRST_SEATS_MAX);
        const row = homeSeasonalSpots(DEC)!.spots.map((s) => s.slug);
        for (const s of r!.spots) {
            expect(row).not.toContain(s.slug);
            expect(s.src).toBeTruthy();
        }
    });

    it("利用者の公開写真が結ばれた観光スポットは外す（非公開の写真では外さない）", () => {
        const first = homeFirstSeats(DEC, [])!.spots[0].slug;
        const linked = { id: "x1", src: "/u/x1.jpg", spotId: slugToId.get(first), published: true } as Photo;
        expect(homeFirstSeats(DEC, [linked])!.spots.map((s) => s.slug)).not.toContain(first);
        const hidden = { ...linked, id: "x2", published: false } as Photo;
        expect(homeFirstSeats(DEC, [hidden])!.spots[0].slug).toBe(first);
    });

    it("最初の画面の写真の所は skip で外せる。候補が無ければ null", () => {
        const first = homeFirstSeats(DEC, [])!.spots[0].slug;
        expect(homeFirstSeats(DEC, [], { skip: [first] })!.spots.map((s) => s.slug)).not.toContain(first);
        expect(homeFirstSeats(DEC, [], { spots: [] })).toBeNull();
    });
});
