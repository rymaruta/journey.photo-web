import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const mockUserFetch = vi.fn();

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: true, loading: false, userId: "me" }),
}));
vi.mock("../../../i18n/context", () => ({
    useLocale: () => ({ locale: "ja" }),
}));
vi.mock("../../../../lib/hooks/useToast", () => ({
    useToast: () => ({ showToast: vi.fn() }),
}));
vi.mock("../../../../lib/utils/api", async () => {
    const actual = await vi.importActual<typeof import("../../../../lib/utils/api")>("../../../../lib/utils/api");
    return {
        ...actual,
        userFetch: (...args: unknown[]) => (args[0] === "/user/profile"
            ? mockUserFetch(...args)
            : Promise.resolve({ ok: false, json: async () => null })),
    };
});

const ProfilePage = (await import("../page")).default;
const { getOwnName, setOwnName } = await import("../../../../lib/utils/ownName");

const ok = (data: unknown) => ({ ok: true, json: async () => data });
/** プロフィールの編集の顔に出ている頭文字 */
const avatarInitial = () => screen.getByRole("button", { name: "プロフィール写真を変更" })
    .querySelector("[data-face-initial]")?.getAttribute("data-face-initial") ?? null;

beforeEach(() => {
    mockUserFetch.mockReset();
    setOwnName(null);
});

/**
 * 🔴 プロフィールの編集の顔も、顔写真が無ければ名前の頭文字（2026-12-01 確かめ役の指摘で、ここだけ人型のままだった）。
 * 読んだ名前は、ほかの所の自分の顔（ストーリーの列）にも渡す（`ownName`）
 */
describe("プロフィール編集: 顔写真の無い人の顔", () => {
    it("保存してある表示名の頭文字を出す（頭の @ は飛ばす）", async () => {
        mockUserFetch.mockResolvedValueOnce(ok({ userId: "me", displayName: "@hana", username: "hana_trip" }));
        render(<ProfilePage />);
        await waitFor(() => expect(avatarInitial()).toBe("H"));
        await waitFor(() => expect(getOwnName()).toEqual({ userId: "me", displayName: "@hana", username: "hana_trip" }));
    });

    it("表示名が無ければ @ユーザー名から", async () => {
        mockUserFetch.mockResolvedValueOnce(ok({ userId: "me", username: "sora" }));
        render(<ProfilePage />);
        await waitFor(() => expect(avatarInitial()).toBe("S"));
    });

    it("名前が無ければ今の人型のまま", async () => {
        mockUserFetch.mockResolvedValueOnce(ok({ userId: "me" }));
        render(<ProfilePage />);
        await screen.findByRole("button", { name: "プロフィール写真を変更" });
        await waitFor(() => expect(getOwnName()?.userId).toBe("me"));
        expect(avatarInitial()).toBeNull();
    });
});
