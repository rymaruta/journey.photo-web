// @vitest-environment jsdom
// ↑ happy-dom は読み込まない写真を最初から「壊れている」と返し、`Thumb` が代わりの印に替わる
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import GalleryGrid from "../GalleryGrid";
import { SEARCH_ROWS } from "../gridSizes";
import type { Photo } from "@/lib/data/photos";

// 一覧の写真の札（「探す」と、観光スポットの「みんなの写真」・2026-12-26 の板 Search）。写真の上には何も重ねず、題も人も枚数も写真の下に置く
const photo = (extra: Partial<Photo> = {}): Photo => ({
    id: "p1", src: "https://journey-photo.com/uploads/p1.jpg", title: "角島大橋", category: "landscape", tags: [],
    displayName: "はる", createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString(), likes: 12, published: true, ...extra,
} as unknown as Photo);
const show = (p: Photo, onOpenPhoto?: (id: string) => boolean) =>
    render(<GalleryGrid photos={[p]} locale="ja" categoryDisplayMap={{ landscape: "風景" }} rows={SEARCH_ROWS} onOpenPhoto={onOpenPhoto} />);

describe("一覧の写真の札", () => {
    it("🔴 写真を切らない。枠は写真の形。大きさの分からない写真は 4:3 の枠に全体を収める", () => {
        const shape = (extra: Partial<Photo>) => {
            const { unmount } = show(photo(extra));
            const got = [Number(screen.getByTestId("tile-photo").style.aspectRatio.split("/")[0]), screen.getByRole("img").className.includes("object-contain!")];
            unmount();
            return got;
        };
        expect(shape({ width: 3000, height: 4000 })).toEqual([0.75, false]);
        expect(shape({ width: 6000, height: 1000 })).toEqual([3, true]);
        expect(shape({})).toEqual([1.3333, true]);
    });

    it("🔴 写真の上に字も印も重ねない。題、人、日付、分類、いいねは写真の外", () => {
        show(photo());
        const link = screen.getByRole("link");
        const box = screen.getByTestId("tile-photo");
        expect(box.textContent, "写真の上に字がある").toBe("");
        expect(box.querySelector("svg"), "写真の上に印がある").toBeNull();
        expect(box.className.split(/\s+/)).toContain("rounded-xl");
        for (const t of ["角島大橋", "はる", "3日前", "風景", "いいね 12件"]) expect(link.textContent).toContain(t);
    });

    it("いいね0は数も印も出さない。何枚もある投稿は「5枚の投稿」と字で言う", () => {
        const img = { src: "https://journey-photo.com/uploads/x.jpg" };
        show(photo({ likes: 0, extraImages: [img, img, img, img] } as unknown as Partial<Photo>));
        expect(screen.queryByTestId("tile-likes")).toBeNull();
        expect(screen.getByRole("link").textContent).toContain("5枚の投稿");
    });

    it("題が写真の説明に入っていれば、二度読ませない", () => {
        show(photo());
        const img = screen.getByRole("img");
        expect(img.getAttribute("alt")).toContain("角島大橋");
        expect(screen.getByText("角島大橋").getAttribute("aria-hidden")).toBe("true");
    });

    it("押すとその場で開き、新しいタブで開く操作は邪魔しない", () => {
        const open = vi.fn(() => true);
        show(photo({ id: "11111111-2222-3333-4444-555555555555" }), open);
        const link = screen.getByRole("link");
        expect(link.getAttribute("href"), "静的ページの無い新着の形で試していない").toMatch(/^\/\?photo=/);
        fireEvent.click(link, { metaKey: true });
        expect(open).not.toHaveBeenCalled();
        fireEvent.click(link);
        expect(open).toHaveBeenCalledTimes(1);
    });
});
