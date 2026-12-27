import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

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
const spotIndex = vi.hoisted(() => ({ current: { rows: null as unknown[] | null, pending: false, failed: false, retry: () => {} } }));
vi.mock("../../lib/hooks/useSpotSearchIndex", () => ({
    useSpotSearchIndex: (q: string) => (q ? spotIndex.current : { rows: null, pending: false, failed: false, retry: () => {} }),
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
    spotIndex.current = { rows: null, pending: false, failed: false, retry: vi.fn() };
    const { resetFollowingCache } = await import("../../lib/hooks/useFollow");
    resetFollowingCache();
});

describe("さがすで写真が0件、観光スポットは当たったとき", () => {
    const ROWS = [{ s: "ginzan-onsen", n: "銀山温泉", r: "ぎんざんおんせん", g: "山形県" }];

    it("観光スポットが当たったら、大きな空の札とリセットは出さず1行の文。語は残す", async () => {
        spotIndex.current = { rows: ROWS, pending: false, failed: false, retry: vi.fn() };
        window.history.replaceState({}, "", "/?q=" + encodeURIComponent("銀山温泉"));
        render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
        await waitFor(() => expect(screen.getByTestId("gallery-no-photo-spot-hit")).toBeInTheDocument());
        expect(screen.getByTestId("gallery-no-photo-spot-hit").textContent).toContain("「銀山温泉」の写真は、まだ投稿がありません。");
        expect(screen.queryByText("条件に合う写真がありません")).toBeNull();
        expect(screen.queryByRole("button", { name: "フィルターをリセット" })).toBeNull();
        // 語のほかに絞っていなければ「絞り込みを外す」も出さない
        expect(screen.queryByRole("button", { name: "絞り込みを外す" })).toBeNull();
        expect(screen.getByTestId("search-spot-results")).toBeInTheDocument();
        // 次の一手は上の区画へ。押すと見出しへ焦点が移る
        screen.getByRole("button", { name: "上の観光スポットを見る" }).click();
        expect(document.activeElement).toBe(screen.getByRole("heading", { name: "観光スポット" }));
    });

    it("索引を読んでいる間は、0件の札を出さない（あとから上に節が出て跳ねない）", async () => {
        spotIndex.current = { rows: null, pending: true, failed: false, retry: vi.fn() };
        window.history.replaceState({}, "", "/?q=" + encodeURIComponent("銀山温泉"));
        render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
        await waitFor(() => expect(screen.getByTestId("search-results-head")).toBeInTheDocument());
        expect(screen.queryByText("条件に合う写真がありません")).toBeNull();
        expect(screen.queryByTestId("gallery-no-photo-spot-hit")).toBeNull();
    });

    it("観光スポットにも当たらなければ、今までどおりの空の札", async () => {
        spotIndex.current = { rows: ROWS, pending: false, failed: false, retry: vi.fn() };
        window.history.replaceState({}, "", "/?q=" + encodeURIComponent("見つからない語"));
        render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
        await waitFor(() => expect(screen.getByText("条件に合う写真がありません")).toBeInTheDocument());
        // 絞っていないので「絞り込み」とは言わない。押すと言葉だけ消える
        fireEvent.click(screen.getByRole("button", { name: "検索を消す" }));
        await waitFor(() => expect(new URLSearchParams(window.location.search).get("q")).toBeNull());
    });

    it("カテゴリでも絞っているときは「絞り込みを外す」。言葉は残し、カテゴリだけ戻す", async () => {
        spotIndex.current = { rows: ROWS, pending: false, failed: false, retry: vi.fn() };
        window.history.replaceState({}, "", "/?category=street&q=" + encodeURIComponent("銀山温泉"));
        render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
        await screen.findByTestId("gallery-no-photo-spot-hit");
        fireEvent.click(screen.getByRole("button", { name: "絞り込みを外す" }));
        await waitFor(() => expect(new URLSearchParams(window.location.search).get("category")).toBeNull());
        expect(new URLSearchParams(window.location.search).get("q")).toBe("銀山温泉");
    });

    it("言葉も絞りもあって何も当たらなければ、押すと何が外れるかをボタンの字で言う", async () => {
        spotIndex.current = { rows: ROWS, pending: false, failed: false, retry: vi.fn() };
        window.history.replaceState({}, "", "/?category=street&q=" + encodeURIComponent("見つからない語"));
        render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
        fireEvent.click(await screen.findByRole("button", { name: "言葉と絞り込みを外す" }));
        await waitFor(() => expect(window.location.search).toBe(""));
    });

    it("観光スポットを読めず写真も0件なら、写真は「まだ投稿がありません」とだけ言い、上の観光スポットへは送らない", async () => {
        spotIndex.current = { rows: null, pending: false, failed: true, retry: vi.fn() };
        window.history.replaceState({}, "", "/?q=" + encodeURIComponent("銀山温泉"));
        render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
        const err = await screen.findByTestId("search-spot-error");
        expect(err.textContent, "写真が無いのに「写真の結果は見られます」と言っている").not.toContain("写真の結果は");
        expect(screen.getByTestId("gallery-no-photo-spot-hit").textContent).toBe("「銀山温泉」の写真は、まだ投稿がありません。");
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(spotIndex.current.retry).toHaveBeenCalledTimes(1);
    });
});
