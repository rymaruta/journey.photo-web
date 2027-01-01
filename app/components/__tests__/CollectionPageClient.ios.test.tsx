// @vitest-environment jsdom
// ↑ `<picture>` の `<source>` の sizes を読むので、`gridSizes.test.tsx` と同じく jsdom で描く
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import type { Photo } from "../../../lib/data/photos";
import { sortForCollection } from "../../../lib/utils/photoOrder";
import { slimForGrid } from "../../../lib/utils/related";

vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));

const CollectionPageClient = (await import("../CollectionPageClient")).default;

/**
 * **集約の頁（タグ・カテゴリ・機材）を iOS の `CollectionPhotosScreen`（板 12）にそろえた形**（2026-10-31 束 2）。
 * どれも直しを戻すと落ちる: 眉・明朝 32 の題・枚数の行・並べ替えのチップ（既定は人気）・
 * 切らずに高さをそろえた段・押せるチップの相互リンク。
 */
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

const ids = () => [...document.querySelectorAll("[data-layout=rows] a[data-photo-id]")].map((a) => a.getAttribute("data-photo-id"));

describe("集約の頁の見出し（iOS の板 12）", () => {
    it("眉（真鍮）→ 明朝 32 の題 → 13 の枚数の行", () => {
        render(<CollectionPageClient photos={photos} heading="#森 の写真" description="説明" breadcrumb="タグ: 森" type="tag" />);
        const head = screen.getByTestId("collection-heading");
        const eyebrow = head.querySelector("p.eyebrow")!;
        expect(eyebrow.textContent).toBe("タグ");
        expect(eyebrow.className).toContain("text-accent");
        expect(eyebrow.getAttribute("aria-hidden")).toBe("true");
        const h1 = within(head).getByRole("heading", { level: 1 });
        expect(h1.className).toContain("font-serif");
        expect(h1.style.fontSize).toBe("32px");
        const count = screen.getByTestId("collection-count");
        expect(count.textContent).toBe("6枚");
        expect(count.style.fontSize).toBe("13px");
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

    it("一覧に渡す項目に、並べ替えと写真の比の材料がある（`slimForGrid`）", () => {
        const slim = slimForGrid({ ...photos[0], width: 300, height: 400, aspectRatio: 0.75 }) as Photo;
        expect(slim.likes).toBe(1);
        expect(slim.createdAt).toBe("2026-05-01T00:00:00Z");
        expect(slim.date).toBe("2020-01-01");
        expect(slim).toMatchObject({ width: 300, height: 400, aspectRatio: 0.75 });
        expect(sortForCollection([slim, slimForGrid(photos[1])], "popular").map((p) => p.id)).toEqual(["b", "a"]);
    });
});

describe("写真の並び（切らずに高さをそろえた段）", () => {
    it("🔴 写真の比のまま並べ、写真の上に字を重ねない", () => {
        const some = [{ ...photos[0], width: 300, height: 400 }, { ...photos[1], width: 400, height: 300 }];
        render(<CollectionPageClient photos={some} heading="h" description="d" breadcrumb="b" />);
        const links = [...document.querySelectorAll<HTMLElement>("[data-layout=rows] a[data-photo-id]")];
        // 人気の順（b → a）
        expect(links.map((a) => a.querySelector<HTMLElement>("[data-photo-zoom-source]")!.parentElement!.style.aspectRatio.replace(" / 1", ""))).toEqual(["1.3333", "0.75"]);
        for (const a of links) expect(a.textContent).toBe("");
    });

    it("先に読むのは3枚（ホームと同じ）", () => {
        render(<CollectionPageClient photos={photos} heading="h" description="d" breadcrumb="b" />);
        const imgs = [...document.querySelectorAll("[data-layout=rows] a[data-photo-id]")]
            .map((a) => a.querySelector("picture img, img:not([aria-hidden])")!.getAttribute("loading"));
        expect(imgs.slice(0, 3)).toEqual(["eager", "eager", "eager"]);
        expect(imgs.slice(3).every((l) => l === "lazy")).toBe(true);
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
        expect(link.style.minHeight).toBe("34px");
        expect(screen.getByRole("heading", { level: 2, name: "関連タグ" }).className).toContain("font-serif");
    });
});
