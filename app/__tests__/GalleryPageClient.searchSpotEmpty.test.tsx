import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

// **「さがす」で観光スポットは見つかったのに、写真が0件だと大きな空の札と「フィルターをリセット」が出ていた。**
// リセットは語も消すので、押すと見つかった観光スポットまで消えた（2026-12-21・最高の案「新しい案」8）。
// 索引を読んでいる間は「0件」と言わない。観光スポットが当たったら1行の文にし、語は消さない。

const mockUserFetch = vi.hoisted(() => vi.fn());

const authState = vi.hoisted(() => ({
    current: { isAuthenticated: true, userId: "me" as string | null, loading: false },
}));
vi.mock("../auth/context", () => ({ useAuth: () => authState.current }));
vi.mock("../i18n/context", () => ({
    useLocale: () => ({ locale: "ja", labels: { category: { all: "すべて", names: {} }, site: { title: "Gallery" } } }),
}));
vi.mock("../../lib/utils/api", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    userFetch: (...args: unknown[]) => mockUserFetch(...args),
    publicFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    userPublicFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
}));
vi.mock("../components/FilterBar", () => ({ default: () => null }));
// 既定文言に落ちたことが見えるよう、本物に近い形で出す
vi.mock("../components/GalleryGrid", () => ({
    default: ({ photos }: { photos: unknown[] }) =>
        photos.length === 0 ? <div>該当する写真がありません。</div> : <div>grid</div>,
}));
vi.mock("../components/GalleryModal", () => ({ default: () => null }));
vi.mock("../components/SearchParamWatcher", () => ({ default: () => null }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

// 既定は**1枚も無い環境**（新しい環境・公開が全部消えた）。
// テストごとに差し替えられるよう、authState と同じ形にする
const photosState = vi.hoisted(() => ({ current: [] as unknown[] }));
vi.mock("../../lib/hooks/usePhotos", () => ({
    usePhotos: () => ({ loaded: true, photos: photosState.current }),
}));
vi.mock("../data/photos.json", () => ({ default: [] }));
// 観光スポットの索引（節と空の札の両方が同じ hook を使う）
const spotIndex = vi.hoisted(() => ({ current: { rows: null as unknown[] | null, pending: false } }));
vi.mock("../../lib/hooks/useSpotSearchIndex", () => ({
    useSpotSearchIndex: (q: string) => (q ? spotIndex.current : { rows: null, pending: false }),
    loadSpotSearchIndex: async () => spotIndex.current.rows,
}));

import ToastProvider from "../components/ToastProvider";
const GalleryPageClient = (await import("../GalleryPageClient")).default;

beforeEach(async () => {
    authState.current = { isAuthenticated: false, userId: null, loading: false };
    window.history.replaceState({}, "", "/");
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ userIds: [] }) });
    photosState.current = [{
        id: "p1", userId: "u1", src: "https://cdn/p1.jpg",
        title: { ja: "写真", en: "Photo" }, category: "street", tags: [],
        date: "2026-01-01", createdAt: "2026-01-01", published: true,
    }];
    spotIndex.current = { rows: null, pending: false };
    const { resetFollowingCache } = await import("../../lib/hooks/useFollow");
    resetFollowingCache();
});

describe("さがすで写真が0件、観光スポットは当たったとき", () => {
    const ROWS = [{ s: "ginzan-onsen", n: "銀山温泉", r: "ぎんざんおんせん", g: "山形県" }];

    it("観光スポットが当たったら、大きな空の札とリセットは出さず1行の文。語は残す", async () => {
        spotIndex.current = { rows: ROWS, pending: false };
        window.history.replaceState({}, "", "/?q=" + encodeURIComponent("銀山温泉"));
        render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
        await waitFor(() => expect(screen.getByTestId("gallery-no-photo-spot-hit")).toBeInTheDocument());
        expect(screen.getByTestId("gallery-no-photo-spot-hit").textContent).toContain("「銀山温泉」の写真は、まだ投稿がありません。");
        expect(screen.queryByText("条件に一致する写真がありません。")).toBeNull();
        expect(screen.queryByRole("button", { name: "フィルターをリセット" })).toBeNull();
        // 語のほかに絞っていなければ「絞り込みを外す」も出さない
        expect(screen.queryByRole("button", { name: "絞り込みを外す" })).toBeNull();
        expect(screen.getByTestId("search-spot-results")).toBeInTheDocument();
    });

    it("索引を読んでいる間は、0件の札を出さない（あとから上に節が出て跳ねない）", async () => {
        spotIndex.current = { rows: null, pending: true };
        window.history.replaceState({}, "", "/?q=" + encodeURIComponent("銀山温泉"));
        render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
        await waitFor(() => expect(screen.getByTestId("search-results-head")).toBeInTheDocument());
        expect(screen.queryByText("条件に一致する写真がありません。")).toBeNull();
        expect(screen.queryByTestId("gallery-no-photo-spot-hit")).toBeNull();
    });

    it("観光スポットにも当たらなければ、今までどおりの空の札", async () => {
        spotIndex.current = { rows: ROWS, pending: false };
        window.history.replaceState({}, "", "/?q=" + encodeURIComponent("見つからない語"));
        render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
        await waitFor(() => expect(screen.getByText("条件に一致する写真がありません。")).toBeInTheDocument());
    });
});
