import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

// **結果1行の描画を、4,163件のテストが1つも守っていなかった。**
// `{u.displayName || (u.username ? `@${u.username}` : "ユーザー")}` を
// `{"MUTATED"}` に置き換えてもフルスイートが緑だった（実測）。
//
// ここが決めているのは「**@名を持たない人が、表示名だけで見つけて
// もらえるか**」。本番の2人目がまさにその状態（表示名あり・@名なし）。
const rows = vi.hoisted(() => ({ users: [] as unknown[], loading: false, failed: false }));
// **実物を土台にする。** 列挙だけだと、画面が使う別の export
// （`isSearchableQuery`）が undefined になって落ちる
vi.mock("../../../../lib/hooks/useUserSearch", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/hooks/useUserSearch")>()),
    useUserSearch: () => ({ users: rows.users, loading: rows.loading, failed: rows.failed }),
}));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("../../../components/FollowButton", () => ({ FollowAction: () => null }));
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: true, userId: "me", loading: false }) }));

import UserSearchPage from "../UserSearchClient";

beforeEach(() => { rows.users = []; rows.loading = false; rows.failed = false; });

describe("利用者検索の結果1行", () => {
    // **2人目がこの形**（表示名だけ・@名なし）
    it("@名が無くても、表示名で出る", () => {
        rows.users = [{ userId: "u2", displayName: "旅人B" }];
        render(<UserSearchPage />);
        expect(screen.getByText("旅人B"), "表示名だけの人が見つけられない").toBeInTheDocument();
    });

    it("表示名が無ければ @名で出る", () => {
        rows.users = [{ userId: "u3", username: "handle3" }];
        render(<UserSearchPage />);
        expect(screen.getByText("@handle3")).toBeInTheDocument();
    });

    // **どちらも無い人を空行にしない。** 押す対象が無くなる
    it("どちらも無ければ「ユーザー」に落とす", () => {
        rows.users = [{ userId: "u4" }];
        render(<UserSearchPage />);
        expect(screen.getByText("ユーザー")).toBeInTheDocument();
    });

    it("両方あれば、表示名を主に出して @名も添える", () => {
        rows.users = [{ userId: "u5", displayName: "旅人E", username: "handle5" }];
        render(<UserSearchPage />);
        expect(screen.getByText("旅人E")).toBeInTheDocument();
        expect(screen.getByText("@handle5")).toBeInTheDocument();
    });

    it("プロフィールへのリンクになっている", () => {
        rows.users = [{ userId: "u2", displayName: "旅人B" }];
        render(<UserSearchPage />);
        const link = screen.getByRole("link", { name: /旅人B/ });
        expect(link.getAttribute("href")).toContain("u2");
    });
});

// 顔の周りのプロフィールの色の輪（2026-11-29 判断・人のページと同じ `ProfileColorRing`）。
// 以前は「色 → 黒いすき間 → 写真」と、色の無い人にも白 12% の輪で、ストーリーの輪と同じ形だった
describe("利用者検索の顔の色の輪", () => {
    const ringOf = (container: HTMLElement) => container.querySelector<HTMLElement>("[data-profile-color-ring]");

    it("選んだ色の人は、写真の縁に直にその色の 2px の線", () => {
        rows.users = [{ userId: "u6", displayName: "旅人F", themeColor: "#34D399" }];
        const { container } = render(<UserSearchPage />);
        const ring = ringOf(container);
        expect(ring?.getAttribute("data-profile-color-ring")).toBe("#34d399");
        expect(ring?.style.boxShadow).toMatch(/inset 0 0 0 2px (#34d399|rgb\(52, 211, 153\))/);
    });

    it("「なし」・読めない値・黒い地で見えにくい色の人には、輪を描かない（白い輪にも化かさない）", () => {
        rows.users = [
            { userId: "u7", displayName: "なし" },
            { userId: "u8", displayName: "読めない", themeColor: "red" },
            { userId: "u9", displayName: "暗い", themeColor: "#1a1a2e" },
        ];
        const { container } = render(<UserSearchPage />);
        expect(ringOf(container)).toBeNull();
        expect(container.innerHTML).not.toContain("rgba(255,255,255,0.12)");
        expect(container.innerHTML).not.toContain("rgba(255, 255, 255, 0.12)");
    });
});
