// @vitest-environment jsdom
// ↑ `<picture>` の `<source>` の sizes を読むので、`gridSizes.test.tsx` と同じく jsdom で描く
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Photo } from "../../../lib/data/photos";
import { sortForCollection } from "../../../lib/utils/photoOrder";
import GalleryGrid from "../GalleryGrid";
import { EDITORIAL_HERO_SIZES, EDITORIAL_PAIR_SIZES } from "../gridSizes";

vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));

/** **`GalleryGrid` の `editorial`**（保存した写真とお気に入り）。タグなどの頁は 2026-12-26 に `PhotoColumns` へ移った */
const P = (o: Partial<Photo>): Photo => ({
    src: "https://cdn/x.jpg", thumbSrc: "https://cdn/x-512.webp", thumbSm: "https://cdn/x-256.webp", ...o,
} as Photo);

const photos: Photo[] = [
    P({ id: "a", title: "朝の湖", location: "山中湖, 山梨", likes: 1, createdAt: "2026-05-01T00:00:00Z", date: "2020-01-01", displayName: "丸田", category: "landscape" }),
    P({ id: "b", title: "夕方の街", location: "パリ", likes: 9, createdAt: "2026-01-01T00:00:00Z", displayName: "旅人A" }),
    P({ id: "c", title: "雪", likes: 4, createdAt: "2026-03-01T00:00:00Z", date: "2024-12-24" }),
    P({ id: "d", title: "森", likes: 0, createdAt: "2026-06-01T00:00:00Z" }),
    P({ id: "e", title: "海", likes: 4, createdAt: "2026-04-01T00:00:00Z" }),
    P({ id: "f", title: "橋", likes: 2, createdAt: "2026-02-01T00:00:00Z" }),
];

const Grid = ({ list, sort = "popular" }: { list: Photo[]; sort?: "popular" | "new" }) => (
    <GalleryGrid photos={sortForCollection(list, sort)} locale="ja" layout="editorial" sizes={EDITORIAL_PAIR_SIZES} heroSizes={EDITORIAL_HERO_SIZES} priorityCount={3} />
);

describe("写真の並び（iOS の `PhotoGrid`: 大きく1枚 → 2枚 → 2枚）", () => {
    it("大きい1枚は2列ぶん・2枚の段は正方形。隙間 10・角 18", () => {
        render(<Grid list={photos} />);
        const grid = document.querySelector("[data-layout=editorial]") as HTMLElement;
        expect(grid.style.gap).toBe("10px");
        expect(grid.className).toContain("md:grid-cols-4");
        const tiles = [...grid.querySelectorAll("[data-tile]")].map((t) => t.getAttribute("data-tile"));
        expect(tiles).toEqual(["hero", "pair", "pair", "pair", "pair", "hero"]);
        const first = grid.querySelector("[data-tile=hero]")!;
        expect(first.className).toContain("col-span-2");
        expect(first.className).toContain("md:row-span-2");
        const link = first.querySelector("a")!;
        expect(link.className).toContain("aspect-[16/10]");
        expect(link.style.borderRadius).toBe("18px");
        expect(grid.querySelector("[data-tile=pair] a")!.className).toContain("aspect-square");
    });

    it("大きい1枚と2枚の段で sizes を分ける", () => {
        render(<Grid list={photos} />);
        const grid = document.querySelector("[data-layout=editorial]") as HTMLElement;
        const sizesOf = (sel: string) => grid.querySelector(`${sel} img`)?.getAttribute("sizes")
            ?? grid.querySelector(`${sel} source`)?.getAttribute("sizes");
        expect(sizesOf("[data-tile=hero]")).toBe(EDITORIAL_HERO_SIZES);
        expect(sizesOf("[data-tile=pair]")).toBe(EDITORIAL_PAIR_SIZES);
    });

    it("先頭の1枚に撮影地（明朝）・@撮った人・いいねを重ねる（iOS の `LeadCaption`）", () => {
        render(<Grid list={photos} />);
        const lead = screen.getAllByTestId("lead-caption");
        expect(lead).toHaveLength(1);
        // 人気の先頭は b（パリ・旅人A・9）
        expect(lead[0].textContent).toContain("パリ");
        expect(lead[0].textContent).toContain("@旅人A");
        expect(lead[0].textContent).toContain("9");
        expect(lead[0].querySelector("p.font-serif")!.textContent).toBe("パリ");
    });

    it("2枚目以降は分類の眉と題（写真の上なので白）", () => {
        render(<Grid list={photos} sort="new" />);
        // 新着の2枚目が a（分類 landscape → 風景）
        const tile = document.querySelector('[data-layout=editorial] a[data-photo-id="a"]')!;
        expect(tile.querySelector("p.eyebrow")!.textContent).toBe("風景");
        expect(tile.querySelector("p.eyebrow")!.className).toContain("text-white/75");
        expect(tile.textContent).toContain("朝の湖");
    });
});

describe("大きい1枚の高さ（束 2 の確かめ）", () => {
    /**
     * PC（768px 以上）で `aspect-auto h-full` にしていた頃は、隣に2枚の段が無い並び（1枚・2枚・最後に大きい1枚が残る）で
     * 高さがほぼ 0 になった。**どの並びでも、大きい1枚は自分で正方形の高さを持つ**（2×2＋隙間で正方形）
     */
    it.each([1, 2, 4, 6])("写真 %i 枚: 大きい1枚はスマホ 16:10・PC 正方形で、高さを隣に任せない", (n) => {
        render(<Grid list={photos.slice(0, n)} />);
        const heroes = document.querySelectorAll("[data-layout=editorial] [data-tile=hero] a");
        expect(heroes.length).toBeGreaterThan(0);
        for (const a of heroes) {
            expect(a.className).toContain("aspect-[16/10]");
            expect(a.className).toContain("md:aspect-square");
            expect(a.className).not.toContain("md:aspect-auto");
            expect(a.className).not.toContain("md:h-full");
        }
    });

    it("先に読むのは3枚（大きい1枚＋最初の2枚の段・ホームと同じ）", () => {
        render(<Grid list={photos} />);
        const imgs = [...document.querySelectorAll("[data-layout=editorial] a[data-photo-id]")]
            .map((a) => a.querySelector("picture img, img:not([aria-hidden])")!.getAttribute("loading"));
        expect(imgs.slice(0, 3)).toEqual(["eager", "eager", "eager"]);
        expect(imgs.slice(3).every((l) => l === "lazy")).toBe(true);
    });
});
