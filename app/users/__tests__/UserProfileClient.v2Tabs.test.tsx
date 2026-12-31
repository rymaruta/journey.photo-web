import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

// **v2 の下線の札と写真の格子**（板 MyPage・UserProfile）。
//
// - 札は字だけ・選んでいる札は真鍮の字と真鍮の下線（黒地の上なので真鍮）
// - 本人は iOS と同じ4つの実タブ。保存系を押すとページ遷移せず panel が開く
// - 写真の格子は3列・すき間 2px・縦長 4:5（広い画面でも4列にしない）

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
import { TAB_ON, TAB_OFF } from "../../components/tabStyles";
import { resetReturnStateForTest } from "../../../lib/utils/returnState";

const photo = (id: string) => ({
    id, userId: OWNER, src: `https://cdn/${id}.jpg`, title: id,
    category: "travel", tags: [], date: "2026-01-01", createdAt: "2026-01-01", published: true,
});
const MINE = [photo("a"), photo("b"), photo("c")];

beforeEach(() => {
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => MINE });
    mockPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => MINE });
    mockUserPublicFetch.mockReset().mockResolvedValue({
        ok: true, json: async () => ({ userId: OWNER, displayName: "旅人" }),
    });
    mockGetCurrentSession.mockReset().mockResolvedValue(null);
});

const asOwner = () => mockGetCurrentSession.mockResolvedValue({ getIdToken: () => ({ payload: { sub: OWNER } }) });

describe("iOS profile header parity", () => {
    it("uses the compact avatar without cover and an accessible edit link", async () => {
        asOwner();
        const { container } = render(<UserProfileClient userId={OWNER} />);
        const edit = await screen.findByRole("link", { name: "プロフィールを編集" });
        expect(edit.textContent).toBe("編集");
        await waitFor(() => expect(container.querySelector("[data-avatar-frame]")?.innerHTML).toContain("72px"));
    });
});

describe("下線の札（v2）", () => {
    it("本人はiOSと同じ4タブで、保存系を押すと対応するパネルが開く", async () => {
        asOwner();
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("link", { name: "プロフィールを編集" });
        const tablist = screen.getByRole("tablist");
        expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["投稿", "旅の記録", "行きたい場所", "保存"]);
        const want = screen.getByRole("tab", { name: "行きたい場所" });
        expect(tablist.contains(want)).toBe(true);
        expect(want.style.height).toBe("44px");
        fireEvent.click(want);
        expect(want.getAttribute("aria-selected")).toBe("true");
        expect(screen.getByTestId("profile-wishlist-panel").getAttribute("aria-labelledby")).toBe(want.id);
        const saved = screen.getByRole("tab", { name: "保存" });
        fireEvent.click(saved);
        expect(saved.getAttribute("aria-selected")).toBe("true");
        expect(screen.getByTestId("profile-favorites-panel").getAttribute("role")).toBe("tabpanel");
        expect(screen.queryByTestId("profile-wishlist-panel")).toBeNull();
    });

    it("本人のタブを横スワイプしても最後の保存タブで止まる", async () => {
        asOwner();
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("link", { name: "プロフィールを編集" });
        const area = screen.getByTestId("tab-swipe-area");
        for (let i = 0; i < 4; i++) {
            fireEvent.pointerDown(area, { clientX: 220, clientY: 100 });
            fireEvent.pointerUp(area, { clientX: 50, clientY: 110 });
        }
        expect(screen.getByRole("tab", { name: "保存" }).getAttribute("aria-selected")).toBe("true");
    });

    it("人のページは投稿だけなので、札の並びを出さない（旅の棚とマップは本人だけ）", async () => {
        render(<UserProfileClient userId={OWNER} />);
        await screen.findAllByRole("link", { name: /を開く/ });
        expect(screen.queryByRole("tablist")).toBeNull();
        expect(screen.queryByRole("tab")).toBeNull();
        // 指す札が無いのに tabpanel を名乗らない
        expect(screen.queryByRole("tabpanel")).toBeNull();
    });

    it("他人・未ログインには出さない（本人の一覧しか取れない）", async () => {
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("heading", { level: 1 });
        expect(screen.queryByRole("link", { name: "行きたい場所" })).toBeNull();
        expect(screen.queryByRole("link", { name: "保存" })).toBeNull();
    });

    it("選んでいる札は真鍮の字と真鍮の下線、ほかは灰", async () => {
        asOwner();
        render(<UserProfileClient userId={OWNER} />);
        const [posts, trips] = await screen.findAllByRole("tab");
        expect(posts.className).toContain(TAB_ON);
        expect(posts.className).toContain("shadow-[inset_0_-2px_0_var(--color-accent)]");
        expect(trips.textContent).toBe("旅の記録");
        expect(trips.className).toContain(TAB_OFF);
        expect(trips.className).not.toContain("text-accent");
        expect(trips.className).not.toContain("shadow-[");
        expect(posts.style.height).toBe("44px");
    });
});

// 行きたい場所から1か所見て「戻る」と、いつも投稿の札に戻っていた（2026-12-21）
describe("1件見て戻ったときの札", () => {
    /** 端末の「戻る」。リンクを押した移動では `popstate` は来ない */
    const goBack = () => window.dispatchEvent(new PopStateEvent("popstate"));
    const openWishlistAndLeave = async () => {
        const { unmount } = render(<UserProfileClient userId={OWNER} />);
        fireEvent.click(await screen.findByRole("tab", { name: "行きたい場所" }));
        await screen.findByTestId("profile-wishlist-panel");
        unmount();
    };
    beforeEach(() => {
        window.sessionStorage.clear();
        resetReturnStateForTest();
        asOwner();
    });

    it("同じ札に戻す。本人と確かめるまでは骨組みで、投稿の格子を一瞬出さない", async () => {
        await openWishlistAndLeave();
        goBack();
        render(<UserProfileClient userId={OWNER} />);
        expect(screen.queryByTestId("profile-grid")).toBeNull();
        expect(await screen.findByTestId("profile-wishlist-panel")).toBeInTheDocument();
        expect(screen.getByRole("tab", { name: "行きたい場所" }).getAttribute("aria-selected")).toBe("true");
    });

    it("新しく開いたときは投稿の札から", async () => {
        await openWishlistAndLeave();
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "行きたい場所" });
        expect(screen.getByRole("tab", { name: "投稿" }).getAttribute("aria-selected")).toBe("true");
        expect(screen.queryByTestId("profile-wishlist-panel")).toBeNull();
    });

    it("戻ったときにログアウトしていたら、空のままにせず投稿の札を出す", async () => {
        await openWishlistAndLeave();
        mockGetCurrentSession.mockResolvedValue(null);
        goBack();
        render(<UserProfileClient userId={OWNER} />);
        expect(await screen.findByTestId("profile-grid")).toBeInTheDocument();
        expect(screen.queryByTestId("profile-wishlist-panel")).toBeNull();
    });

    it("別の人のページには持ち越さない", async () => {
        await openWishlistAndLeave();
        goBack();
        render(<UserProfileClient userId="77777777-7777-4777-8777-777777777777" />);
        expect(document.getElementById("profile-panel-posts")).not.toBeNull();
        expect(screen.queryByTestId("profile-tab-restoring")).toBeNull();
    });
});

describe("写真の格子（v2）", () => {
    // 2026-10-31 束 1 W3: PC の幅の決まり（1024 以上 4 列・1440 以上 5 列）。字・隙間・4:5 は電話と同じ
    it("3列・すき間 2px・縦長 4:5、PC は 4 列（1024〜）・5 列（1440〜）", async () => {
        render(<UserProfileClient userId={OWNER} />);
        const panel = document.getElementById("profile-panel-posts")!;
        await screen.findByRole("heading", { level: 1 });
        const grid = panel.querySelector(".grid") as HTMLElement;
        expect(grid.className).toContain("grid-cols-3");
        expect(grid.className).toContain("gap-[2px]");
        expect(grid.className).toContain("lg:grid-cols-4");
        expect(grid.className).toContain("min-[1440px]:grid-cols-5");
        const tile = grid.firstElementChild as HTMLElement;
        expect(tile.style.paddingTop, "4:5 になっていない").toBe("125%");
    });
});
