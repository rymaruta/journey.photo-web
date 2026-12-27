import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";

/** 何も打っていないときに投稿者を並べる（2026-12-25 owner「/users/search の行き止まり解消」） */
const found = vi.hoisted(() => ({ users: [] as unknown[] }));
vi.mock("../../../../lib/hooks/useUserSearch", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/hooks/useUserSearch")>()),
    useUserSearch: () => ({ users: found.users, loading: false, failed: false, retry: () => {} }),
}));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("../../../components/FollowButton", () => ({ FollowAction: () => <button>フォロー</button> }));
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, userId: null, loading: false }) }));
import UserSearchClient from "../UserSearchClient";

const a = { userId: "a", displayName: "旅人A", username: "tabi_a", photoCount: 40, lastPostedAt: "2026-12-01T00:00:00Z" };
const b = { userId: "b", displayName: "旅人B", photoCount: 1, lastPostedAt: "2026-12-19T16:00:00Z" };
const draw = () => render(<UserSearchClient contributors={[a, b]} recent={[b, a]} />);
beforeEach(() => { found.users = []; });

describe("ユーザーを探す頁の投稿者", () => {
    it("写真の多い順の一覧と、最近の投稿者が、開いたときに出る", () => {
        draw();
        const all = within(screen.getByRole("region", { name: "写真を載せている人" })).getAllByRole("listitem");
        expect(all.map((li) => li.textContent)).toEqual([expect.stringContaining("旅人A@tabi_a写真 40枚フォロー"), expect.stringContaining("旅人B写真 1枚フォロー")]);
        const recent = within(screen.getByRole("region", { name: "最近の投稿者" })).getAllByRole("link");
        expect(recent.map((l) => l.getAttribute("href"))).toEqual([expect.stringContaining("b"), expect.stringContaining("a")]);
        // 日付は日本の時刻（協定世界時では 19 日）
        expect(recent[0].textContent).toContain("12月20日");
    });
    it("打ち始めて結果が出ている間は出さない。見つからなければ、また出す", () => {
        found.users = [{ userId: "z", displayName: "旅人Z" }];
        const { unmount } = draw();
        fireEvent.change(screen.getByRole("searchbox"), { target: { value: "旅人Z" } });
        expect(screen.queryByTestId("user-search-contributors")).toBeNull();
        unmount();
        found.users = [];
        draw();
        fireEvent.change(screen.getByRole("searchbox"), { target: { value: "居ない人" } });
        expect(screen.getByRole("status").textContent).toContain("「居ない人」に合う人は\n見つかりませんでした");
        expect(screen.getByTestId("user-search-contributors")).toBeTruthy();
    });
    it("投稿者が1人も居なければ、案内の文だけ", () => {
        render(<UserSearchClient />);
        expect(screen.queryByTestId("user-search-contributors")).toBeNull();
        expect(screen.getByText(/名前か @ユーザー名 で探せます/)).toBeTruthy();
    });
});
