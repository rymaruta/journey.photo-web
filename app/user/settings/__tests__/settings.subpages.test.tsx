import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * **設定の下の画面**（2026-11-04・iOS の `SettingsPage`／`BlockedUsersView`／`CloseFriendsView`／
 * `ChangePasswordView`／`LegalLinksView` と同じく、設定の行 → 画面）。
 *
 * どの画面も同じ入れ物（`SettingsShell`）: 明朝 30 の大見出し・「設定」へ戻る・ログインだけ見る門。
 */

const mockReplace = vi.hoisted(() => vi.fn());
const mockUserFetch = vi.hoisted(() => vi.fn<(url: string) => Promise<unknown>>(() => new Promise(() => {})));
const mockAuth = vi.hoisted(() => ({ value: { isAuthenticated: true, loading: false, userId: "me" } as Record<string, unknown> }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: mockReplace }) }));
vi.mock("../../../auth/context", () => ({ useAuth: () => mockAuth.value }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../BlockedUsers", () => ({ default: () => <div data-testid="blocked-body" /> }));
/** 親しい友達は、頁の入れ物ごと `CloseFriends` が描く。中身の読み込みは返さないでおく（`CloseFriends.test.tsx` が見る） */
vi.mock("../../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/utils/api")>()),
    userFetch: mockUserFetch,
}));
vi.mock("../../../../lib/auth/cognito", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/auth/cognito")>()),
    getCurrentEmail: async () => "me@example.com",
}));

const pages = {
    blocked: (await import("../blocked/page")).default,
    closeFriends: (await import("../close-friends/page")).default,
    legal: (await import("../legal/page")).default,
    email: (await import("../email/page")).default,
    password: (await import("../password/page")).default,
};

beforeEach(() => {
    mockReplace.mockReset();
    mockAuth.value = { isAuthenticated: true, loading: false, userId: "me" };
});

describe("設定の下の画面", () => {
    it.each([
        ["blocked", "ブロックした人"],
        ["closeFriends", "親しい友達"],
        ["legal", "利用規約とプライバシーポリシー"],
        ["email", "メールアドレスを変える"],
        ["password", "パスワードを変える"],
    ] as const)("%s: 明朝の題「%s」と、設定に戻るリンク", async (key, title) => {
        const Page = pages[key];
        render(<Page />);
        const h1 = await screen.findByRole("heading", { level: 1, name: title });
        expect(h1.className).toMatch(/font-serif/);
        expect(screen.getByRole("link", { name: "設定に戻る" })).toHaveAttribute("href", "/user/settings");
    });

    it("ブロックした人: iOS と同じ説明を題の下に出し、一覧の部品を描く", async () => {
        render(<pages.blocked />);
        expect(await screen.findByText("ブロックすると、お互いの投稿、ストーリー、お知らせが見えなくなります。")).toBeInTheDocument();
        expect(screen.getByTestId("blocked-body")).toBeInTheDocument();
    });

    it("親しい友達: 自分の id を渡して読みに行く", () => {
        render(<pages.closeFriends />);
        expect(mockUserFetch.mock.calls.map((c) => c[0])).toContain("/users/me/following");
    });

    it("利用規約とプライバシーポリシー: 2つの頁へ、中身の1文つきの行", async () => {
        render(<pages.legal />);
        const terms = await screen.findByRole("link", { name: /^利用規約/ });
        const privacy = screen.getByRole("link", { name: /^プライバシーポリシー/ });
        expect(terms).toHaveAttribute("href", "/terms");
        expect(privacy).toHaveAttribute("href", "/privacy");
        // ほかの設定の行と同じ白。色に別の意味を持たせない
        expect(terms.querySelector(".text-accent")).toBeNull();
        expect(terms.textContent).toContain("投稿できるもの、禁止事項、投稿した写真の権利");
    });

    it("パスワードを変える: 主ボタンは「パスワードを変える」（真鍮の塗りに墨）", async () => {
        render(<pages.password />);
        const btn = await screen.findByRole("button", { name: "パスワードを変える" });
        expect(btn.className).toMatch(/bg-accent-fill/);
        expect(btn.className).toMatch(/text-ink/);
    });

    it.each(Object.keys(pages) as Array<keyof typeof pages>)("%s: 未ログインなら移さず案内を出し、中身を描かない", (key) => {
        mockAuth.value = { isAuthenticated: false, loading: false, userId: null };
        const Page = pages[key];
        render(<Page />);
        expect(mockReplace).not.toHaveBeenCalled();
        expect(screen.getByRole("heading", { level: 2, name: "ログインすると見られます" })).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: "設定に戻る" })).toBeNull();
        expect(document.querySelector("input")).toBeNull();
    });

    it("左の節の一覧は、入っている節に印が付き、押すと設定のその節へ行く", () => {
        render(<pages.blocked />);
        const nav = screen.getByRole("navigation", { name: "設定の節" });
        const on = nav.querySelector("[aria-current]")!;
        expect(on.textContent).toBe("見せる相手");
        expect(on).toHaveAttribute("href", "/user/settings#settings-audience");
    });
});
