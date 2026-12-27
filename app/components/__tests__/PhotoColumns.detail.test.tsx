import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Photo } from "../../../lib/data/photos";
import PhotoColumns from "../PhotoColumns";

const fav = vi.hoisted(() => ({ ids: ["b"] }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("../../../lib/hooks/useFavorites", () => ({ useFavorites: () => ({ favorites: fav.ids, isFavorite: (id: string) => fav.ids.includes(id), toggle: vi.fn() }) }));
vi.mock("../../../lib/hooks/useLocalFavoritesShown", () => ({ useLocalFavoritesShown: () => true }));

/** **保存した写真、いいねした写真の並び**（`detail`・板 Saved_photos）。字は全部写真の下。写真の上には何も重ねない */
const photos = [
    { id: "a", src: "https://cdn/a.jpg", title: "灯りのともる温泉", category: "landscape", location: "山形県 尾花沢市", displayName: "みなと", likes: 128, extraImages: [{ src: "https://cdn/a2.jpg" }], width: 1600, height: 1200 },
    { id: "b", src: "https://cdn/b.jpg", title: "湖畔の町", location: "オーストリア", displayName: "旅の記録帖", likes: 36, width: 900, height: 1600 },
    { id: "c", src: "https://cdn/c.jpg", title: "川", displayName: "はる", likes: 0, width: 1600, height: 1200 },
] as unknown as Photo[];

describe("字を全部出す並び", () => {
    it("どの写真にも、題、分類と撮影地、撮った人と枚数、いいねの数を出す", () => {
        render(<PhotoColumns photos={photos} locale="ja" detail />);
        const links = screen.getAllByRole("link");
        expect(links.map((l) => l.getAttribute("aria-label"))).toEqual([
            "灯りのともる温泉、風景、山形県 尾花沢市、みなと、2枚の投稿、いいね 128件",
            "湖畔の町、オーストリア、旅の記録帖、いいね 36件、いいね済み",
            // 0件の数は言わない
            "川、はる",
        ]);
        expect(links[0].textContent).toBe("灯りのともる温泉風景　山形県 尾花沢市みなと　2枚の投稿128");
        expect(links[2].textContent).toBe("川はる");
    });

    it("写真の枠の中には、写真のほかに何も置かない", () => {
        render(<PhotoColumns photos={photos} locale="ja" detail />);
        for (const l of screen.getAllByRole("link")) {
            const frame = l.firstElementChild!;
            expect(frame.textContent).toBe("");
            // （写真の代わりに出る絵の svg は数えない。印の svg には `data-slot` が付く）
            expect(frame.querySelector("svg[data-slot=icon]")).toBeNull();
        }
    });

    it("タグの頁など（`detail` なし）では、撮影地と2枚目からの撮った人を足さない", () => {
        render(<PhotoColumns photos={photos} locale="ja" />);
        expect(screen.queryByText(/尾花沢市/)).toBeNull();
        expect(screen.queryByText("旅の記録帖")).toBeNull();
    });
});
