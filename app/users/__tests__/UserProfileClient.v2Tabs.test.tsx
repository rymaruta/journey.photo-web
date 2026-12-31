import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";

// **プロフィールの札**（2026-12-31 owner「iOSのデザインに沿って見直して」）。
//
// - 自分の頁は「投稿、人気、本棚」、人の頁は「投稿、人気」。中身の無い札は出さず、1つだけなら行ごと出さない
// - 本棚は本人だけ。人の頁に旅の本、地図、メダルの札は無い
// - 人気は公開写真のうち、いいねの多い12枚まで。数は言わない
// - 写真の格子は3列、すき間 2px、縦長 4:5

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockPublicFetch = vi.hoisted(() => vi.fn());
const mockUserPublicFetch = vi.hoisted(() => vi.fn());
const mockGetCurrentSession = vi.hoisted(() => vi.fn());

vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="dynamic-stub" /> }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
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
import { resetReturnStateForTest } from "../../../lib/utils/returnState";

const photo = (id: string, extra: object = {}) => ({
    id, userId: OWNER, src: `https://cdn/${id}.jpg`, title: id,
    category: "travel", tags: [], date: "2026-01-01", createdAt: "2026-01-01", published: true, ...extra,
});
/** 人気の札が出る枚数（公開13枚以上）にするための、いいねの無い写真 */
const FILL = Array.from({ length: 10 }, (_, i) => photo(`z${i}`));
const MINE = [photo("a", { likes: 1 }), photo("b", { likes: 2 }), photo("c", { likes: 5 }), ...FILL];

beforeEach(() => {
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => MINE });
    mockPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => MINE });
    mockUserPublicFetch.mockReset().mockResolvedValue({
        ok: true, json: async () => ({ userId: OWNER, displayName: "旅人" }),
    });
    mockGetCurrentSession.mockReset().mockResolvedValue(null);
});

const asOwner = () => mockGetCurrentSession.mockResolvedValue({ getIdToken: () => ({ payload: { sub: OWNER } }) });

const names = () => screen.queryAllByRole("tab").map((t) => t.textContent);
const selected = () => screen.getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")?.textContent;
/** 並んでいる写真の id（題と同じ） */
const cells = (el: HTMLElement) => within(el).getAllByRole("link").map((a) => a.getAttribute("href")!.split(/[/=]/).pop());
const show = (list: unknown[]) => {
    mockUserFetch.mockResolvedValue({ ok: true, json: async () => list });
    mockPublicFetch.mockResolvedValue({ ok: true, json: async () => list });
    return render(<UserProfileClient userId={OWNER} />);
};

describe("頭の並び（iOS と同じ）", () => {
    it("自分の頁: 名前の右に「編集」、カバーが無ければ顔は 72", async () => {
        asOwner();
        const { container } = render(<UserProfileClient userId={OWNER} />);
        const edit = await screen.findByRole("link", { name: "プロフィールを編集" });
        expect(edit.textContent).toBe("編集");
        await waitFor(() => expect(container.querySelector("[data-avatar-frame]")?.innerHTML).toContain("72px"));
    });

    it("自分の頁: 右上は保存、設定、「…」。「…」の中に下書き、アーカイブ、旅行プラン、メダル", async () => {
        asOwner();
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("link", { name: "プロフィールを編集" });
        const bar = screen.getByTestId("profile-top-bar");
        expect(within(bar).getByRole("link", { name: "保存と行きたい場所" }).getAttribute("href")).toBe("/saves");
        fireEvent.click(within(bar).getByRole("button"));
        const rows = [...document.querySelectorAll("[role=menu] a, [role=dialog] a")].map((a) => a.getAttribute("href"));
        expect(rows).toEqual(expect.arrayContaining(["/user/drafts", "/user/archive", "/trips", "/user/badges"]));
        // 「あなたの棚」と「投稿する」は置かない（投稿は下の「＋」から）
        expect(screen.queryByTestId("profile-shelf")).toBeNull();
        expect(screen.queryByRole("button", { name: /投稿する$/ })).toBeNull();
    });

    it("人の頁: 保存、設定、編集を出さない", async () => {
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "人気" });
        for (const name of ["保存と行きたい場所", "プロフィールを編集", "設定"]) expect(screen.queryByRole("link", { name })).toBeNull();
    });
});

describe("札の組み合わせ", () => {
    it("自分の頁は 投稿、人気、本棚", async () => {
        asOwner();
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "本棚" });
        await waitFor(() => expect(names()).toEqual(["投稿", "人気", "本棚"]));
        for (const t of screen.getAllByRole("tab")) expect(t.className).toContain("min-h-[56px]");
        fireEvent.click(screen.getByRole("tab", { name: "本棚" }));
        const panel = screen.getByTestId("profile-shelf-panel");
        expect(panel.textContent).toContain("自分だけに見えます");
        expect(within(panel).getByRole("link", { name: "旅行プラン" }).getAttribute("href")).toBe("/trips");
        expect(screen.queryByTestId("profile-grid")).toBeNull();
    });

    it("人の頁は 投稿、人気だけ。本棚、マップ、旅の本、メダルの札は無い", async () => {
        const { container } = render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "人気" });
        expect(names()).toEqual(["投稿", "人気"]);
        expect(screen.queryByTestId("medals-button")).toBeNull();
        expect(container.querySelector("a[href^='/users/trip'], a[href='/map']")).toBeNull();
        expect(container.textContent).not.toMatch(/すべての旅|冊/);
    });

    it("いいねの付いた写真が無い人の頁は、札が1つになるので行ごと出さない。写真はそのまま並ぶ", async () => {
        show([photo("a"), photo("b")]);
        const grid = await screen.findByTestId("profile-grid");
        expect(cells(grid)).toHaveLength(2);
        expect(screen.queryByRole("tablist")).toBeNull();
        expect(screen.queryByRole("tabpanel"), "札が無いのに札の中身だと名乗っている").toBeNull();
    });
});

describe("人気の札", () => {
    it("いいねの多い順に12枚まで。いいねの無い写真は入れず、数も言わない", async () => {
        const likes = [3, 9, 1, 14, 2, 8, 5, 7, 11, 4, 6, 10, 12, 13, 0];
        show(likes.map((n, i) => photo(`p${n}`, { likes: n, tags: [String(i)] })));
        fireEvent.click(await screen.findByRole("tab", { name: "人気" }));
        const panel = screen.getByTestId("profile-popular-panel");
        expect(cells(panel)).toEqual([14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((n) => `p${n}`));
        expect(panel.innerHTML, "いいねの数を出している").not.toMatch(/いいね/);
    });

    it("自分の頁でも、非公開と見せる相手を絞った写真は入れない", async () => {
        asOwner();
        show([photo("open", { likes: 1 }), photo("open2", { likes: 3 }), photo("open3", { likes: 2 }), ...FILL, photo("hidden", { likes: 9, published: false }), photo("friends", { likes: 8, audience: "closeFriends" })]);
        await screen.findByRole("tab", { name: "本棚" });
        fireEvent.click(await screen.findByRole("tab", { name: "人気" }));
        expect(cells(screen.getByTestId("profile-popular-panel"))).toEqual(["open2", "open3", "open"]);
    });
});

describe("写真の格子", () => {
    it("3列、縦長 4:5、すき間 2px。スマホは端から端まで。写真の下に枚数やいいねの数を付けない", async () => {
        show([photo("a", { likes: 3, extraImages: [{ src: "x" }, { src: "y" }] })]);
        const grid = await screen.findByTestId("profile-grid");
        expect(grid.className.split(/\s+/)).toEqual(expect.arrayContaining(["grid-cols-3", "gap-0.5", "-mx-4", "lg:mx-0"]));
        expect(grid.querySelector(".aspect-\\[4\\/5\\]")).not.toBeNull();
        expect(grid.textContent).toBe("");
        // 見た目に出さない分は、読み上げの名前で伝える
        expect(within(grid).getByRole("link").getAttribute("aria-label")).toBe("a を開く（いいね 3）（3枚）");
    });
});

// 1か所見て「戻る」と、いつも投稿の札に戻っていた（2026-12-21）
describe("1件見て戻ったときの札", () => {
    /** 端末の「戻る」。リンクを押した移動では `popstate` は来ない */
    const goBack = () => window.dispatchEvent(new PopStateEvent("popstate"));
    const openAndLeave = async (name: string) => {
        const { unmount } = render(<UserProfileClient userId={OWNER} />);
        fireEvent.click(await screen.findByRole("tab", { name }));
        await waitFor(() => expect(selected()).toBe(name));
        unmount();
    };
    beforeEach(() => {
        window.sessionStorage.clear();
        resetReturnStateForTest();
        asOwner();
    });

    it("同じ札に戻す。本人と確かめるまでは骨組みで、投稿の格子を一瞬出さない", async () => {
        await openAndLeave("本棚");
        goBack();
        render(<UserProfileClient userId={OWNER} />);
        expect(screen.queryByTestId("profile-grid")).toBeNull();
        expect(screen.getByTestId("profile-tab-restoring")).toBeInTheDocument();
        expect(await screen.findByTestId("profile-shelf-panel")).toBeInTheDocument();
        expect(selected()).toBe("本棚");
    });

    it("新しく開いたときは投稿の札から", async () => {
        await openAndLeave("本棚");
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "本棚" });
        expect(selected()).toBe("投稿");
    });

    it("戻ったときにログアウトしていたら、本棚を見せず投稿の札を出す", async () => {
        await openAndLeave("本棚");
        mockGetCurrentSession.mockResolvedValue(null);
        goBack();
        render(<UserProfileClient userId={OWNER} />);
        expect(await screen.findByTestId("profile-grid")).toBeInTheDocument();
        expect(selected()).toBe("投稿");
        expect(screen.queryByTestId("profile-shelf-panel")).toBeNull();
    });

    it("別の人のページには持ち越さない", async () => {
        await openAndLeave("人気");
        goBack();
        render(<UserProfileClient userId="77777777-7777-4777-8777-777777777777" />);
        expect(screen.queryByTestId("profile-tab-restoring")).toBeNull();
        expect(screen.queryByTestId("profile-popular-panel")).toBeNull();
    });

    it("人の頁の人気の札にも戻る", async () => {
        mockGetCurrentSession.mockResolvedValue(null);
        await openAndLeave("人気");
        goBack();
        render(<UserProfileClient userId={OWNER} />);
        expect(await screen.findByTestId("profile-popular-panel")).toBeInTheDocument();
        expect(selected()).toBe("人気");
    });

    // 前の版が控えた札（マップ、旅、保存など）は、もう無い
    it.each(["map", "trips", "wishlist", "favorites"])("前の版の控え「%s」は投稿の札にする", async (old) => {
        await openAndLeave("人気");
        for (const k of Object.keys(window.sessionStorage)) {
            window.sessionStorage.setItem(k, window.sessionStorage.getItem(k)!.replaceAll("popular", old));
        }
        resetReturnStateForTest();
        goBack();
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "本棚" });
        expect(await screen.findByTestId("profile-grid")).toBeInTheDocument();
        expect(selected()).toBe("投稿");
    });
});
