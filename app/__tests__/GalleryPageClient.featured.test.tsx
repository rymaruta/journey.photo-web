import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ja } from "../i18n/labels";

/**
 * **運営が選んだ「おすすめ」**（owner の要望）。
 *
 * ログインしている人のホームの「おすすめ」のタブの頭に出す（2026-12-02 札 journey.photo-ios#796 から、タブは
 * フォロー中／おすすめの2つ。ログインの前のホームにタブは無い）。
 * 見ている性質は変わらない——`PHOTOS` を渡しているか、絞り込み中に
 * 出していないか。まとめ方そのものは `lib/utils/__tests__/featured.test.ts`。
 * 純関数だけ見ていると、画面が呼んでいない変異が素通りする。
 */
vi.mock("../auth/context", () => ({ useAuth: () => ({ isAuthenticated: true, userId: "me", loading: false }) }));
vi.mock("../components/TimelineFeed", () => ({ default: () => null }));
vi.mock("../components/stories/StoriesBar", () => ({ default: () => null }));
vi.mock("../components/home/MemberRail", () => ({ default: () => null }));
vi.mock("../i18n/context", () => ({
    useLocale: () => ({ locale: "ja", labels: { ...ja, site: { title: "Gallery" } } }),
}));
vi.mock("../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../components/GalleryModal", () => ({ default: () => null }));
vi.mock("../components/SearchParamWatcher", () => ({ default: () => null }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
// グリッドは中身を見ない（カードの作りは `GalleryGrid` 自身のテストが見る）
vi.mock("../components/GalleryGrid", () => ({ default: () => null }));

const PHOTOS = [
    { id: "f1", src: "https://cdn/a.jpg", title: "あ", category: "建物", featured: true, tags: [], createdAt: "2026-01-01" },
    { id: "f2", src: "https://cdn/b.jpg", title: "い", category: "landscape", featured: true, tags: [], createdAt: "2026-01-02" },
    { id: "n1", src: "https://cdn/c.jpg", title: "う", category: "landscape", tags: [], createdAt: "2026-01-03" },
];
const photosRef = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("../../lib/hooks/usePhotos", () => ({ usePhotos: () => ({ photos: photosRef.list, loaded: true }) }));

const GalleryPageClient = (await import("../GalleryPageClient")).default;

/** 「おすすめ」タブを開く（ログインしている人の既定は「フォロー中」） */
function openFeatured() {
    fireEvent.click(screen.getByRole("tab", { name: "おすすめ" }));
}

beforeEach(() => { photosRef.list = PHOTOS; window.history.replaceState({}, "", "/"); });

describe("トップの「おすすめ」", () => {
    it("印の付いた写真を、カテゴリごとに出す", () => {
        render(<GalleryPageClient />);
        openFeatured();
        expect(screen.getAllByTestId("featured-group")).toHaveLength(2);
        expect(screen.getAllByText("運営が選んだ写真")).toHaveLength(2);
        // 分類の名前を見出しにする（タブ「おすすめ」のすぐ下に同じ言葉を重ねない・2026-12-26）。別名（建物）も表を通した名前で出る
        expect(screen.getByRole("heading", { name: "建築" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "風景" })).toBeInTheDocument();
    });

    /** おすすめは数枚なので、もっと見たい人の行き先が無いと行き止まりになる */
    it("そのカテゴリの全部へ行ける", () => {
        render(<GalleryPageClient />);
        openFeatured();
        const all = screen.getAllByRole("link", { name: "すべて見る" });
        expect(all.length, "行き先が無い").toBeGreaterThan(0);
        expect(all.map((a) => a.getAttribute("href")).join(" ")).toContain("/category/");
    });

    it("「おすすめ」の並びは、選ばれた写真を先に、残りはいいねの多い順（画面まで配線されている）", () => {
        // f1・f2 は選ばれた写真、n1 は選ばれていない。新着の順（n1, f2, f1）とは違う
        photosRef.list = PHOTOS;
        render(<GalleryPageClient />);
        openFeatured();
        // 上の「運営が選んだ写真」の段にも同じ写真が出るので、下の並びだけを見る
        const ids = [...document.querySelectorAll("a[data-photo-id]")].filter((a) => !a.closest("[data-testid=featured-group]")).map((a) => a.getAttribute("data-photo-id"));
        expect(ids).toEqual(["f2", "f1", "n1"]);
    });

    /** 空の見出しだけが残る形は「準備中」と同じ */
    it("1枚も選ばれていなければ、カテゴリの段は出さず、全部の写真の並びだけ出す（iOS と同じ）", () => {
        photosRef.list = PHOTOS.map((p) => ({ ...p, featured: false }));
        render(<GalleryPageClient />);
        openFeatured();
        expect(screen.queryByTestId("featured-group"), "空の節が残っている").toBeNull();
        // **行き止まりにしない**——以前は「まだおすすめは選ばれていません。」だけだった
        expect(screen.queryByText("まだおすすめは選ばれていません。")).toBeNull();
        expect(document.querySelectorAll("a[data-photo-id]").length, "写真の並びが出ていない").toBeGreaterThan(0);
    });

    /**
     * 🔴 **絞り込み中は出さない。** 絞った結果の上に、絞りと関係ない写真が
     * 並ぶと何を見ているか分からなくなる
     */
    it("絞り込み中は出さない", () => {
        window.history.replaceState({}, "", "/?q=%E3%81%82");
        render(<GalleryPageClient />);
        openFeatured();
        expect(screen.queryByTestId("featured-group"), "絞り込みの上に無関係な写真が並ぶ").toBeNull();
    });

    it("カテゴリで絞っているときも出さない", () => {
        window.history.replaceState({}, "", "/?category=landscape");
        render(<GalleryPageClient />);
        openFeatured();
        expect(screen.queryByTestId("featured-group")).toBeNull();
    });
});
