import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";
import { ja } from "@/app/i18n/labels";

/**
 * いいねした写真の頁の見出しの型と状態（2026-11-04・札 #478・iOS `FavoritesView`）。
 * 眉「いいね N枚」（2026-12-02 から日本語）→ 明朝の題 → 一行 → 先頭が大きな1枚。読み込み中は灰の骨格、失敗は失敗の形。
 */
const photos = [
    { id: "a", src: "https://cdn.example.com/uploads/a.jpg", title: { ja: "写真A" }, tags: [] },
    { id: "b", src: "https://cdn.example.com/uploads/b.jpg", title: { ja: "写真B" }, tags: [] },
] as unknown as Photo[];
const local = vi.hoisted(() => ({ ids: [] as string[] }));
const likes = vi.hoisted(() => ({ photoIds: [] as string[], pending: false, failed: false, retry: vi.fn() }));
vi.mock("../../../lib/hooks/useFavorites", () => ({ useFavorites: () => ({ favorites: local.ids, isFavorite: () => false, toggle: vi.fn() }) }));
vi.mock("../../../lib/hooks/useMyServerLikes", () => ({ useMyServerLikes: () => likes }));
const photosState = vi.hoisted(() => ({ loaded: true, failed: false, retry: vi.fn() }));
vi.mock("../../../lib/hooks/usePhotos", () => ({ usePhotos: () => ({ photos, ...photosState }) }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: ja }) }));
vi.mock("../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: true, loading: false }) }));

const FavoritesPage = (await import("../page")).default;

beforeEach(() => {
    local.ids = []; likes.photoIds = []; likes.pending = false; likes.failed = false; likes.retry.mockReset();
    photosState.loaded = true; photosState.failed = false; photosState.retry.mockReset();
});

describe("いいねした写真: 見出しの型", () => {
    it("眉に枚数・明朝の題・iOS と同じ一行", () => {
        local.ids = ["a", "b"];
        render(<FavoritesPage />);
        expect(screen.getByText("いいね 2枚")).toBeTruthy();
        const h1 = screen.getByRole("heading", { level: 1, name: "いいねした写真" });
        expect(h1.className).toContain("font-serif");
        expect(screen.getByText(/ハートを押した写真。作者に届き/)).toBeTruthy();
        expect(screen.getByText(/しおりで保存した写真はマイページの「保存」に/)).toBeTruthy();
    });

    it("聞いている間は枚数を言わない（眉は数なし）。灰の骨格を出す", () => {
        likes.pending = true;
        render(<FavoritesPage />);
        expect(screen.getByText("いいね")).toBeTruthy();
        expect(screen.getByRole("status").textContent).toContain("読み込み中");
    });

    it("0件の一手は「写真を見に行く」", () => {
        render(<FavoritesPage />);
        expect(screen.getByText("まだいいねした写真がありません")).toBeTruthy();
        expect(screen.getByRole("link", { name: "写真を見に行く" }).getAttribute("href")).toBe("/");
    });

    it("写真が0枚で聞けなかったときは、失敗の形（0件と言わない）", () => {
        likes.failed = true;
        render(<FavoritesPage />);
        expect(screen.getByRole("alert").textContent).toContain("読み込めませんでした");
        expect(screen.queryByText("まだいいねした写真がありません")).toBeNull();
    });
});

// いいねの一覧が持っているのは ID だけ。写真の一覧が届いていないのに「まだありません」と言うと、
// ビルドのあとに投稿された写真だけをいいねした人には、いいねが消えたように見える
describe("いいねした写真: 写真の一覧が届かないとき", () => {
    it("まだ届いていないうちは「まだありません」と言わない", () => {
        likes.photoIds = ["new"];
        photosState.loaded = false;
        render(<FavoritesPage />);
        expect(screen.queryByText("まだいいねした写真がありません"), "届く前に言い切っている").toBeNull();
        expect(screen.getByRole("status").textContent).toContain("読み込み中");
    });

    it("取れなかったら失敗の形にして、「もう一度」で写真の一覧を読み直す", () => {
        likes.photoIds = ["new"];
        photosState.loaded = false;
        photosState.failed = true;
        render(<FavoritesPage />);
        expect(screen.getByRole("alert").textContent).toContain("読み込めませんでした");
        expect(screen.queryByText("まだいいねした写真がありません")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(photosState.retry).toHaveBeenCalledTimes(1);
        expect(likes.retry, "読めている方まで読み直している").not.toHaveBeenCalled();
    });

    it("手元に写真があれば出したうえで、足りないかもしれないことを伝える", () => {
        likes.photoIds = ["a", "new"];
        photosState.loaded = false;
        photosState.failed = true;
        render(<FavoritesPage />);
        expect(screen.getByText("写真A")).toBeTruthy();
        // 写真は出ているので、赤い失敗ではなく上の帯で言う
        expect(screen.getByTestId("offline-band").textContent).toContain("いいねした写真を読み込めませんでした");
        expect(screen.getByTestId("offline-band").textContent).toContain("出ていない写真があるかもしれません");
    });
});
