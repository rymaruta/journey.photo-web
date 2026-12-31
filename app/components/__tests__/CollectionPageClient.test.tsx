// @vitest-environment jsdom
// ↑ `<picture>` の `<source>` の sizes を読むので、`gridSizes.test.tsx` と同じく jsdom で描く
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import type { Photo } from "../../../lib/data/photos";
import { sortForCollection } from "../../../lib/utils/photoOrder";
import { slimForGrid } from "../../../lib/utils/related";
import { ToastProvider } from "../../../lib/hooks/useToast";
import { COLUMNS_LEAD_SIZES, COLUMNS_SINGLE_SIZES, COLUMNS_SIZES } from "../gridSizes";

vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));

const CollectionPageClient = (await import("../CollectionPageClient")).default;

/** タグ、カテゴリ、カメラの頁の形（2026-12-26 の板 Collections_list） */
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

const ids = () => [...document.querySelectorAll("[data-layout=columns] a[data-photo-id]")].map((a) => a.getAttribute("data-photo-id"));

describe("集約の頁の見出し", () => {
    it("眉（真鍮）→ 明朝の題 → 説明、枚数", () => {
        render(<CollectionPageClient photos={photos} heading="#森 の写真" description="説明" breadcrumb="タグ: 森" type="tag" />);
        const head = screen.getByTestId("collection-heading");
        const eyebrow = head.querySelector("p.eyebrow")!;
        expect(eyebrow.textContent).toBe("タグ");
        expect(eyebrow.className).toContain("text-accent");
        expect(eyebrow.getAttribute("aria-hidden")).toBe("true");
        const h1 = within(head).getByRole("heading", { level: 1 });
        expect(h1.className).toContain("font-serif");
        expect(h1.className).toContain("text-[32px]");
        const count = screen.getByTestId("collection-count");
        expect(count.textContent).toBe("6枚");
        expect(count.className).toContain("text-[13px]");
        // 枚数は題のすぐ下（iOS の CollectionPhotosScreen）。説明はその後ろ
        expect(count.previousElementSibling).toBe(h1);
        expect(count.nextElementSibling!.textContent).toBe("説明");
        // 説明文（検索に載せる文）は残す
        expect(screen.getByText("説明")).toBeTruthy();
    });

    it("種類ごとの眉（日本語の表示は日本語: カメラ、カテゴリ。2026-12-02）", () => {
        const { rerender } = render(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="b" type="camera" />);
        expect(screen.getByTestId("collection-heading").querySelector("p.eyebrow")!.textContent).toBe("カメラ");
        rerender(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="b" type="category" />);
        expect(screen.getByTestId("collection-heading").querySelector("p.eyebrow")!.textContent).toBe("カテゴリ");
    });
});

describe("共有", () => {
    it("右上の共有は、渡された URL の窓を開く。URL が無ければ出さない", () => {
        const { unmount } = render(<ToastProvider><CollectionPageClient photos={photos} heading="#森 の写真" description="説明" breadcrumb="タグ: 森" type="tag" shareUrl="https://example.com/tag/mori" /></ToastProvider>);
        const btn = screen.getByRole("button", { name: "このタグを共有する" });
        expect(btn.className).toContain("w-11");
        fireEvent.click(btn);
        expect(screen.getByRole("dialog", { name: "このタグを共有する" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "リンクをコピーする" })).toBeTruthy();
        unmount();
        render(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="b" />);
        expect(screen.queryByRole("button", { name: /共有/ })).toBeNull();
    });
});

describe("並べ替え（人気・新着・撮影日。既定は人気）", () => {
    it("最初は人気の順（同点は投稿の新しい順）で、チップを押すと並びが変わる", () => {
        render(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="b" />);
        const group = screen.getByTestId("collection-sort");
        const chips = within(group).getAllByRole("button");
        expect(chips.map((c) => c.textContent)).toEqual(["人気", "新着", "撮影日"]);
        expect(chips[0].getAttribute("aria-pressed")).toBe("true");
        // b(9) → e(4, 4/1) → c(4, 3/1) → f(2) → a(1) → d(0)
        expect(ids()).toEqual(["b", "e", "c", "f", "a", "d"]);
        fireEvent.click(chips[1]);
        expect(ids()).toEqual(["d", "a", "e", "c", "f", "b"]);
        fireEvent.click(chips[2]);
        // 撮った日のある写真が先（新しい日から）、無い写真は投稿の新しい順で後ろ
        expect(ids()).toEqual(["c", "a", "d", "e", "f", "b"]);
    });

    it("写真が1枚ならチップを出さない", () => {
        render(<CollectionPageClient photos={[photos[0]]} heading="h" description="d" breadcrumb="b" />);
        expect(screen.queryByTestId("collection-sort")).toBeNull();
    });

    it("一覧に渡す項目に、並べ替えと先頭の1枚の字の材料がある（`slimForGrid`）", () => {
        const slim = slimForGrid(photos[0]) as Photo;
        expect(slim.likes).toBe(1);
        expect(slim.createdAt).toBe("2026-05-01T00:00:00Z");
        expect(slim.date).toBe("2020-01-01");
        expect(slim.displayName).toBe("丸田");
        expect(sortForCollection([slim, slimForGrid(photos[1])], "popular").map((p) => p.id)).toEqual(["b", "a"]);
    });
});

describe("写真の並び（切り抜かず、字は写真の下）", () => {
    const cols = () => screen.getByTestId("photo-columns");

    it("大きさの分かる写真はその比の枠、分からない写真は 4:3 の中に全体を収める", () => {
        const list = [P({ id: "w", title: "横", width: 3000, height: 2000, likes: 9 }), P({ id: "t", title: "縦", width: 2000, height: 3000, likes: 8 }), P({ id: "u", title: "不明", likes: 7 })];
        render(<CollectionPageClient photos={list} heading="h" description="d" breadcrumb="b" />);
        const frame = (id: string) => cols().querySelector(`a[data-photo-id="${id}"] > span`) as HTMLElement;
        expect(frame("w").style.aspectRatio).toMatch(/^1\.5\b/);
        expect(frame("t").style.aspectRatio).toMatch(/^0\.6667\b/);
        expect(frame("u").style.aspectRatio).toMatch(/^1\.3333\b/);
        expect(frame("u").querySelector("picture img, img:not([aria-hidden])")!.className).toContain("object-contain!");
        expect(frame("w").querySelector("picture img, img:not([aria-hidden])")!.className).not.toContain("object-contain");
    });

    it("写真の上に字を重ねない。題、カテゴリは写真の下、投稿者といいねは先頭の1枚だけ", () => {
        render(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="b" />);
        const links = [...cols().querySelectorAll("a[data-photo-id]")];
        for (const a of links) expect(a.firstElementChild!.textContent, "写真の枠の中に字がある").toBe("");
        expect(screen.getByTestId("lead-caption").textContent).toBe("夕方の街旅人A9");
        expect(cols().querySelector('a[data-photo-id="a"]')!.textContent).toBe("朝の湖風景");
    });

    it("読み上げの名前に、題、カテゴリ、投稿者、いいねの数が入る", () => {
        render(<CollectionPageClient photos={[photos[0]]} heading="h" description="d" breadcrumb="b" />);
        expect(within(cols()).getByRole("link").getAttribute("aria-label")).toBe("朝の湖 風景 丸田 いいね 1件");
    });

    it("先頭の1枚はスマホで端から端。先に読むのは3枚", () => {
        render(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="b" />);
        expect(cols().querySelector("[data-tile=lead]")!.className).toContain("col-span-2");
        expect(cols().querySelector("[data-tile=lead] a > span")!.className).toContain("-mx-4");
        const imgs = [...cols().querySelectorAll("a[data-photo-id]")]
            .map((a) => a.querySelector("picture img, img:not([aria-hidden])")!.getAttribute("loading"));
        expect(imgs.map((l) => l === "eager")).toEqual([true, true, true, false, false, false]);
    });

    it("幅に合う `sizes` を出す（先頭、残り、1枚だけの頁）", () => {
        const sizesOf = (sel: string) => cols().querySelector(`${sel} img`)?.getAttribute("sizes") ?? cols().querySelector(`${sel} source`)?.getAttribute("sizes");
        const { unmount } = render(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="b" />);
        expect(sizesOf("[data-tile=lead]")).toBe(COLUMNS_LEAD_SIZES);
        expect(sizesOf("[data-tile=cell]")).toBe(COLUMNS_SIZES);
        unmount();
        render(<CollectionPageClient photos={[photos[0]]} heading="h" description="d" breadcrumb="b" />);
        expect(sizesOf("[data-tile=lead]")).toBe(COLUMNS_SINGLE_SIZES);
    });
});

describe("パンくず", () => {
    const crumbs = () => {
        const nav = screen.getByRole("navigation");
        return [...nav.querySelectorAll("a, [aria-current]")].map((e) => [e.textContent, e.getAttribute("href")]);
    };
    it("カテゴリとカメラは一覧の頁をはさむ。タグは一覧の頁が無いので自分の名前を字で出す", () => {
        const { rerender } = render(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="カテゴリ: 風景" type="category" />);
        expect(crumbs()).toEqual([["ホーム", "/"], ["カテゴリの一覧", "/category"]]);
        rerender(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="タグ: 海" type="tag" />);
        expect(crumbs()).toEqual([["ホーム", "/"], ["タグ: 海", null]]);
    });
});

describe("相互リンクは押せるチップ", () => {
    it("チップの型（`chipStyles`）で、行き先と件数を出す", () => {
        render(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="b" type="tag"
            related={[{ label: "海", count: 3, path: "/tag/umi" }]} />);
        const link = within(screen.getByTestId("collection-related")).getByRole("link");
        expect(link.getAttribute("href")).toBe("/tag/umi");
        expect(link.textContent).toBe("#海3");
        expect(link.className).toContain("bg-chip");
        expect(link.style.minHeight).toBe("36px");
        expect(screen.getByRole("heading", { level: 2, name: "関連タグ" }).className).toContain("font-serif");
    });
});
