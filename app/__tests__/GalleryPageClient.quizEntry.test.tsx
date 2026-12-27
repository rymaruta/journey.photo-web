import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

// **「さがす」の今日の一問の札**（`QuizCard`）と、ホームの下の行（スワイプ・今週のお題）・はじめての投稿の印。
// 2026-12-02（札 journey.photo-ios#796）: ホームの上段の札（`HomeTopCards`）をやめ、スワイプと今週のお題はホームの下のほうの行
// （`HomeMoreRows`）へ、観光スポットの札は場所の札へ移した（並びの検査は `GalleryPageClient.homeDesign.test.tsx`）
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

import ToastProvider from "../components/ToastProvider";
const GalleryPageClient = (await import("../GalleryPageClient")).default;

beforeEach(async () => {
    authState.current = { isAuthenticated: false, userId: null, loading: false };
    window.history.replaceState({}, "", "/");
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ userIds: [] }) });
    photosState.current = [];
    // 今日の一問のファイル（`/app/data/quiz/<日>.json`）は無い日にする（外へ取りに行かない）
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    const { resetFollowingCache } = await import("../../lib/hooks/useFollow");
    resetFollowingCache();
});

describe("「さがす」の今日の一問の札（2026-11-12・ホームの札から移した）", () => {
    it("何も探していない間、さがすの先頭に出る。行き先は /q・先読みしない", async () => {
        render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
        const entry = await screen.findByTestId("search-quiz-entry");
        expect(entry.querySelector(".eyebrow")!.className).toContain("text-accent");
        expect(entry.getAttribute("href")).toBe("/q");
        expect(entry.textContent).toContain("この写真はどこ？");
        expect(entry.textContent).toContain("今日の一問");
        // 取れない日は写真なし。灰色の枠を残さない（PC の 3:2 の空き地）
        await waitFor(() => expect(entry.querySelector(".aspect-\\[3\\/2\\], .lg\\:aspect-\\[3\\/2\\]")).toBeNull());
    });
});

describe("今日の一問の札の写真と出典（その日のファイルが取れたとき）", () => {
    it("写真を左に置き、作者とライセンスを出す。答えた日は「答えました」", async () => {
        const { todayIn } = await import("@/lib/utils/sunTimes");
        const ymd = todayIn("Asia/Tokyo")!;
        const quiz = {
            date: ymd,
            photo: { url: "https://upload.wikimedia.org/a.jpg", author: "Taro", license: "CC BY 4.0", pageUrl: "https://commons.wikimedia.org/x" },
            choices: ["a", "b", "c", "d"].map((id) => ({ spotId: id, slug: id, name: id, region: { prefecture: "東京都" } })),
            answer: "a",
        };
        vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => quiz })));
        window.localStorage.setItem(`journey-photo:quiz:${ymd}`, "a");
        try {
            render(<ToastProvider><GalleryPageClient surface="search" /></ToastProvider>);
            const entry = await screen.findByTestId("search-quiz-entry");
            await waitFor(() => expect(entry.querySelector("img")?.getAttribute("src")).toBe("https://upload.wikimedia.org/a.jpg"));
            // 並べ替えは幅だけで。写真も出典も1つ（2枚読まない）
            expect(entry.querySelectorAll("img")).toHaveLength(1);
            expect(entry.textContent).toContain("写真: Taro / CC BY 4.0");
            // 出典は1行で、**真ん中を省く**（作者を切り、ライセンス名は切らない）
            const credit = screen.getByTestId("top-card-credit");
            expect(credit.firstElementChild!.className).toContain("truncate");
            expect(credit.lastElementChild!.textContent).toBe(" / CC BY 4.0");
            expect(credit.lastElementChild!.className).toContain("flex-shrink-0");
            expect(entry.textContent).toContain("答えました");
        } finally {
            window.localStorage.removeItem(`journey-photo:quiz:${ymd}`);
        }
    });
});

describe("ホームの写真のはじめての投稿の印", () => {
    it("持ち主の公開の 1 枚目が 72 時間以内なら、その写真に印が出る", async () => {
        photosState.current = [
            { id: "first", src: "https://cdn/f.jpg", userId: "newbie", tags: [], createdAt: new Date(Date.now() - 3_600_000).toISOString(), date: "2026-11-11" },
            { id: "old", src: "https://cdn/o.jpg", userId: "regular", tags: [], createdAt: "2026-01-01T00:00:00.000Z", date: "2026-01-01" },
        ];
        render(<ToastProvider><GalleryPageClient /></ToastProvider>);
        await waitFor(() => expect(document.querySelector('[data-photo-id="first"] [data-testid="home-first-post"]')).not.toBeNull());
        expect(document.querySelector('[data-photo-id="old"] [data-testid="home-first-post"]')).toBeNull();
    });
});

describe("ホームの下の行のスワイプ（2026-11-11 の札から 2026-12-02 に行へ）", () => {
    it("行き先は /swipe・未ログインは「ログインなしで始められます」・一度始めた端末は「続きから選ぶ」", async () => {
        const { unmount } = render(<ToastProvider><GalleryPageClient /></ToastProvider>);
        const row = await screen.findByTestId("home-swipe-row");
        expect(row.getAttribute("href")).toBe("/swipe");
        await waitFor(() => expect(row.textContent).toContain("ログインなしで始められます"));
        unmount();
        window.localStorage.setItem("jp-swipe-started", "1");
        try {
            render(<ToastProvider><GalleryPageClient /></ToastProvider>);
            await waitFor(() => expect(screen.getByTestId("home-swipe-row").textContent).toContain("続きから選ぶ"));
        } finally {
            window.localStorage.removeItem("jp-swipe-started");
        }
    });

    it("今週のお題の行は、お題のタグの写真が8枚あれば、その写真（さがす）へ", async () => {
        const { weeklyThemeFor } = await import("@/lib/utils/weeklyTheme");
        const theme = weeklyThemeFor();
        photosState.current = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, src: `/t${i}.jpg`, tags: [theme.tag], createdAt: "2026-12-01T00:00:00Z" }));
        render(<ToastProvider><GalleryPageClient /></ToastProvider>);
        const row = await screen.findByTestId("home-theme-row");
        await waitFor(() => expect(row.getAttribute("href")).toBe(`/search?tags=${encodeURIComponent(theme.tag)}`));
        expect(row.textContent).toContain(`今週のお題「${theme.title.ja}」`);
    });
});
