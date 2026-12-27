import { describe, expect, it } from "vitest";
import type { Photo } from "@/lib/data/photos";
import { coverPhotos } from "../covers";

const photo = (id: string, exif: Record<string, unknown>, extra: Partial<Photo> = {}): Photo => ({
    id, src: `https://example.com/${id}.jpg`, title: id, description: "", tags: [], category: "", createdAt: `2026-01-${id.padStart(2, "0")}`,
    visibility: "public", exif: { camera: "SONY ILCE-7M3", ...exif }, ...extra,
} as unknown as Photo);

describe("教科書の章の写真（coverPhotos）", () => {
    const base = [
        photo("1", { aperture: "f/1.8" }),
        photo("2", { exposure: "1/2" }),
        photo("3", { focalLength: "200mm" }),
        ...Array.from({ length: 12 }, (_, i) => photo(String(i + 10), { aperture: "f/5.6", exposure: "1/125", focalLength: "50mm" })),
    ];

    it("章の話に合う写真を選ぶ（入門はF値の小さい写真、動きは遅いシャッター）", () => {
        const c = coverPhotos(base);
        expect(c["camera-basics"]?.id).toBe("1");
        expect(c.motion?.id).toBe("2");
    });

    it("同じ写真を2つの記事で使わない", () => {
        const ids = Object.values(coverPhotos(base)).flatMap((p) => (p ? [p.id] : []));
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("紅葉と雪の特集は、その写真が無ければ写真なし。あればそれを使う", () => {
        const none = coverPhotos(base);
        expect(none["autumn-leaves"]).toBeUndefined();
        expect(none["snow-scenery"]).toBeUndefined();
        const some = coverPhotos([...base, photo("30", {}, { title: "京都の紅葉" }), photo("31", {}, { tags: ["Snow"] })]);
        expect(some["autumn-leaves"]?.id).toBe("30");
        expect(some["snow-scenery"]?.id).toBe("31");
    });
});
