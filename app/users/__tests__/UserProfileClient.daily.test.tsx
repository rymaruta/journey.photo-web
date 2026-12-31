import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

// 札は 投稿、日常、人気、本棚（2026-12-31 owner）。中身の無い札は出さない。本棚は本人だけ

const mockToast = vi.hoisted(() => vi.fn());
const mockUserFetch = vi.hoisted(() => vi.fn());
const mockPublicFetch = vi.hoisted(() => vi.fn());
const mockUserPublicFetch = vi.hoisted(() => vi.fn());
const mockGetCurrentSession = vi.hoisted(() => vi.fn());

vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="dynamic-stub" /> }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockToast }) }));
// **`lookupSession` も模す。** `userFetch` はこちらでトークンを引く
// （`getCurrentSession` だけ差し替えても入口を支配できない）。
// 同じ答えを包んだ形にして、このファイルが守っている性質は変えない
vi.mock("../../../lib/auth/cognito", () => {
    const getCurrentSession = mockGetCurrentSession;
    return { getCurrentSession, lookupSession: async () => ({ session: await getCurrentSession(), unreachable: false }) };
});
vi.mock("../../../lib/utils/api", async (importActual) => {
    const actual = await importActual<typeof import("../../../lib/utils/api")>();
    return {
        ...actual,
        publicFetch: (...a: unknown[]) => mockPublicFetch(...a),
        userFetch: (...a: unknown[]) => mockUserFetch(...a),
        userPublicFetch: (...a: unknown[]) => mockUserPublicFetch(...a),
    };
});
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../data/photos.json", () => ({ default: [] }));

const OWNER = "66666666-6666-4666-8666-666666666666";

import UserProfileClient from "../UserProfileClient";

const row = (id: string, more = {}) => ({
    id, userId: OWNER, src: `https://cdn/${id}.jpg`, tags: [], createdAt: "2026-01-01", published: true, location: "京都", ...more,
});
const TRIPS = Array.from({ length: 13 }, (_, i) => row(`t${i}`, { likes: i < 4 ? i + 1 : 0 }));
const DAILY = [row("d0", { kind: "daily", location: undefined, likes: 99 }), row("d1", { kind: "daily", location: undefined })];
let trips: unknown[] = TRIPS;
let daily: unknown[] = DAILY;
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

beforeEach(() => {
    trips = TRIPS; daily = DAILY;
    window.sessionStorage.clear();
    mockToast.mockReset();
    mockUserPublicFetch.mockReset().mockResolvedValue(ok({ userId: OWNER, displayName: "旅人" }));
    mockGetCurrentSession.mockReset().mockResolvedValue(null);
    mockPublicFetch.mockReset().mockImplementation(async (url: string) => ok(url.includes("kind=daily") ? daily : trips));
    mockUserFetch.mockReset().mockImplementation(async (url: string) => {
        if (url === "/user/photos?kind=all") return ok([...trips, ...daily]);
        if (url.startsWith("/user/daily/")) return ok({ items: daily, nextCursor: null });
        return ok({});
    });
});
afterEach(() => { window.history.replaceState(null, "", "/"); });

const signIn = (sub: string) => mockGetCurrentSession.mockResolvedValue({ getIdToken: () => ({ payload: { sub } }) });
const tabs = () => screen.queryAllByRole("tab").map((t) => t.textContent);
const shown = () => [...document.querySelectorAll('[data-testid="profile-grid"] > li > a')].map((a) => a.getAttribute("href"));

describe("マイページと人のページの札", () => {
    it("本人: 投稿、日常、人気、本棚。投稿に日常は混ざらない", async () => {
        signIn(OWNER);
        render(<UserProfileClient userId={OWNER} />);
        await waitFor(() => expect(tabs()).toEqual(["投稿", "日常", "人気", "本棚"]));
        expect(shown()).toHaveLength(13);
        expect(shown().some((h) => h!.startsWith("/daily"))).toBe(false);
        fireEvent.click(screen.getByRole("tab", { name: "日常" }));
        expect(shown()).toEqual(["/daily?id=d0", "/daily?id=d1"]);
        expect(document.getElementById("profile-panel-daily")!.getAttribute("aria-labelledby")).toBe("profile-tab-daily");
    });
    it("人気は旅のいいねの多い順で、1枚目だけ大きい。日常は99いいねでも入らない", async () => {
        signIn(OWNER);
        render(<UserProfileClient userId={OWNER} />);
        fireEvent.click(await screen.findByRole("tab", { name: "人気" }));
        expect(shown()).toEqual(["/?photo=t3", "/?photo=t2", "/?photo=t1", "/?photo=t0"]);
        // 数は、かざしても読み上げでも出さない
        expect(screen.getByTestId("profile-grid").innerHTML).not.toContain("いいね");
        const big = [...screen.getByTestId("profile-grid").children].filter((c) => c.className.includes("col-span-2"));
        expect(big).toHaveLength(1);
        expect(big[0]).toBe(screen.getByTestId("profile-grid").firstElementChild);
    });
    it("人のページ: 投稿、日常、人気。本棚としおりは出さない。投稿の数は合計", async () => {
        render(<UserProfileClient userId={OWNER} />);
        await waitFor(() => expect(tabs()).toEqual(["投稿", "日常", "人気"]));
        expect(screen.queryByTestId("profile-saves")).toBeNull();
        await waitFor(() => expect(screen.getByTestId("profile-stats").textContent).toContain("15"));
    });
    it("ログインして見る人には、見てよい範囲も入る口で聞く", async () => {
        signIn("someone");
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "日常" });
        expect(mockUserFetch.mock.calls.some(([u]) => String(u).startsWith(`/user/daily/${OWNER}`))).toBe(true);
        expect(mockPublicFetch.mock.calls.some(([u]) => String(u).includes("kind=daily"))).toBe(false);
    });
    it("`#daily` で開いてから投稿の札に替えた人が「戻る」と、投稿のまま", async () => {
        signIn(OWNER);
        window.history.replaceState(null, "", "/#daily");
        const { unmount } = render(<UserProfileClient userId={OWNER} />);
        fireEvent.click(await screen.findByRole("tab", { name: "投稿" }));
        unmount();
        window.dispatchEvent(new PopStateEvent("popstate"));
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "日常" });
        expect(screen.getByRole("tab", { name: "投稿" }).getAttribute("aria-selected")).toBe("true");
    });
    it("日常を読めなかった回に「まだ写真がありません」と言わない", async () => {
        trips = [];
        mockPublicFetch.mockImplementation(async (url: string) => { if (url.includes("kind=daily")) throw new TypeError("Failed to fetch"); return ok([]); });
        render(<UserProfileClient userId={OWNER} />);
        expect(await screen.findByTestId("profile-posts-unavailable")).toBeInTheDocument();
        expect(screen.queryByTestId("profile-posts-empty")).toBeNull();
    });
    it("日常が無ければ札を出さない。古いサーバーが旅を返しても日常に数えない", async () => {
        daily = TRIPS;
        render(<UserProfileClient userId={OWNER} />);
        await waitFor(() => expect(tabs()).toEqual(["投稿", "人気"]));
    });
    it("旅が無く日常だけの人は、投稿に日常が並び、札は分けない", async () => {
        trips = [];
        render(<UserProfileClient userId={OWNER} />);
        await waitFor(() => expect(shown()).toEqual(["/daily?id=d0", "/daily?id=d1"]));
        expect(tabs()).toEqual([]);
    });
    it("旅の記録（国）と本棚は旅だけから作る", async () => {
        signIn(OWNER);
        daily = [row("d9", { kind: "daily", location: "パリ, フランス" })];
        trips = [row("t0")];
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "日常" });
        // 一行の名前には、旅の写真（京都）の県だけ
        await waitFor(() => expect(screen.getByTestId("profile-travel-line").getAttribute("aria-label")).toBe("旅の記録、1県。本棚を開く"));
    });
    it("右上のしおりから保存へ（本人だけ）", async () => {
        signIn(OWNER);
        render(<UserProfileClient userId={OWNER} />);
        const mark = await screen.findByTestId("profile-saves");
        expect(mark.getAttribute("href")).toBe("/saves");
        expect(mark.getAttribute("aria-label")).toBe("保存と行きたい場所");
    });
    it("日常に投稿した直後（#daily）は日常を開く。日常が無ければ投稿へ", async () => {
        signIn(OWNER);
        window.history.replaceState(null, "", "/#daily");
        const { unmount } = render(<UserProfileClient userId={OWNER} />);
        expect((await screen.findByRole("tab", { name: "日常" })).getAttribute("aria-selected")).toBe("true");
        unmount();
        daily = [];
        window.history.replaceState(null, "", "/#daily");
        render(<UserProfileClient userId={OWNER} />);
        await waitFor(() => expect(screen.getByRole("tab", { name: "投稿" }).getAttribute("aria-selected")).toBe("true"));
    });
    it("続きがあれば「さらに表示」で足す", async () => {
        signIn("someone");
        mockUserFetch.mockImplementation(async (url: string) => (url.startsWith("/user/daily/")
            ? ok(url.includes("cursor=c1") ? { items: [DAILY[1]], nextCursor: null } : { items: [DAILY[0]], nextCursor: "c1" }) : ok({})));
        render(<UserProfileClient userId={OWNER} />);
        fireEvent.click(await screen.findByRole("tab", { name: "日常" }));
        fireEvent.click(screen.getByRole("button", { name: "さらに表示" }));
        await waitFor(() => expect(shown()).toEqual(["/daily?id=d0", "/daily?id=d1"]));
        expect(screen.queryByRole("button", { name: "さらに表示" })).toBeNull();
    });
});
