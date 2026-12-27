import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

/**
 * **押した結果を読み上げる**（WCAG 4.1.3 状態メッセージ）。
 *
 * 「見つかりませんでした」も「検索できませんでした」も、入力欄に
 * フォーカスがあるまま**結果の領域だけが差し替わる**形なので、
 * live region が無いと読み上げ環境には何も届かない
 * ——曲検索の失敗（`SongSearchError`）と同じ立場。
 *
 * どちらも `searched`（実際に検索した語がある）が要るので、
 * **開いた瞬間に喋り出すことはない**。
 */
const rows = vi.hoisted(() => ({ users: [] as unknown[], loading: false, failed: false, retry: (() => {}) as () => void }));
vi.mock("../../../../lib/hooks/useUserSearch", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/hooks/useUserSearch")>()),
    useUserSearch: () => ({ users: rows.users, loading: rows.loading, failed: rows.failed, retry: rows.retry }),
}));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("../../../components/FollowButton", () => ({ FollowAction: () => null }));
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: true, userId: "me", loading: false }) }));

import UserSearchPage from "../UserSearchClient";

beforeEach(() => { rows.users = []; rows.loading = false; rows.failed = false; rows.retry = vi.fn(); });

const search = (word: string) => {
    render(<UserSearchPage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: word } });
};

describe("利用者検索の結果の読み上げ", () => {
    it("失敗は alert として届く", () => {
        rows.failed = true;
        search("たろう");
        const el = screen.getByRole("alert");
        expect(el, "失敗が読み上げに届かない").toHaveTextContent("検索できませんでした");
    });

    it("0件は status として届く", () => {
        search("たろう");
        const el = screen.getByRole("status");
        expect(el, "0件が読み上げに届かない").toHaveTextContent("見つかりませんでした");
    });

    // **開いた瞬間には喋らない**（まだ何も検索していない）
    it("検索する前は、どちらも出さない", () => {
        render(<UserSearchPage />);
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.queryByRole("status")).toBeNull();
    });

    // 2026-12-21: 失敗の文の下に、その場で聞き直す「もう一度」
    it("失敗のときは「もう一度」を出し、押すと聞き直す", () => {
        rows.failed = true;
        search("たろう");
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(rows.retry).toHaveBeenCalledTimes(1);
    });

    it("0件のときは「もう一度」を出さない", () => {
        search("たろう");
        expect(screen.queryByRole("button", { name: "もう一度読み込む" })).toBeNull();
        // 次の一手は、欄へ戻って打ち直すこと
        fireEvent.click(screen.getByRole("button", { name: "別の名前で探す" }));
        expect(screen.getByRole("searchbox")).toHaveFocus();
    });

    it("案内の文はスマホだけ途中で改行する（PC は1行）", () => {
        render(<UserSearchPage />);
        const hint = screen.getByText(/名前か @ユーザー名 で探せます。/);
        expect(hint.querySelector("br")?.className).toBe("lg:hidden");
    });
});
