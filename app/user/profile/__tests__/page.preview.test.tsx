import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";

// **ほかの人からの見え方の見本**（iOS の `ProfileEditPreview`）。打っている内容が、保存する前にそのまま出る

vi.hoisted(() => { process.env.NEXT_PUBLIC_CLOUDFRONT_URL = "https://cdn.example"; });
vi.mock("next/navigation", () => ({ usePathname: () => "/user/profile", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: true, loading: false }) }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("../../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/utils/api")>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
}));

const ProfilePage = (await import("../page")).default;
const STORED = {
    userId: "u1", username: "tabibito", displayName: "旅人", bio: "こんにちは", homeLocation: "東京", themeColor: "#34d399",
    songs: [{ title: "朝の歌", artist: "うたう人", previewUrl: "https://audio.example/a.m4a" }],
};
const open = async (stored: object = STORED) => {
    mockUserFetch.mockResolvedValue({ ok: true, json: async () => stored });
    render(<ProfilePage />);
    return screen.findByTestId("profile-preview");
};

beforeEach(() => { mockUserFetch.mockReset(); });

describe("プロフィールの編集: ほかの人からの見え方", () => {
    it("名前、@ユーザー名、居住地、自己紹介、1曲目、顔の色の輪を出す", async () => {
        const card = await open();
        expect(within(card).getByRole("heading", { level: 2, name: "ほかの人からの見え方" })).toBeInTheDocument();
        for (const text of ["旅人", "@tabibito", "東京", "こんにちは", "朝の歌", "うたう人"]) expect(card).toHaveTextContent(text);
        expect(card.querySelector('[data-profile-color-ring="#34d399"]')).not.toBeNull();
    });

    it("打つと、保存しなくてもすぐ見本に出る。通信は増えない", async () => {
        const card = await open();
        const calls = mockUserFetch.mock.calls.length;
        fireEvent.change(screen.getByLabelText("表示名"), { target: { value: "霧の人" } });
        fireEvent.change(screen.getByLabelText("居住地"), { target: { value: "松本" } });
        fireEvent.change(screen.getByLabelText("自己紹介"), { target: { value: "山を歩きます" } });
        for (const text of ["霧の人", "松本", "山を歩きます"]) expect(card).toHaveTextContent(text);
        expect(card).not.toHaveTextContent("旅人");
        fireEvent.click(screen.getByRole("button", { name: "なし" }));
        expect(card.querySelector("[data-profile-color-ring]")).toBeNull();
        expect(mockUserFetch.mock.calls.length).toBe(calls);
    });

    it("カバーが読めない人には帯を出さず、まだ無いと言葉で伝える。見本の中に押す物は無い", async () => {
        const card = await open();
        fireEvent.error(within(card).getByAltText("今のカバー写真"));
        expect(screen.queryByTestId("profile-preview-cover")).toBeNull();
        expect(screen.getByText("カバー写真はまだありません")).toBeInTheDocument();
        expect(card.querySelector("button, a")).toBeNull();
    });

    it("空の自己紹介と曲は、行ごと出さない", async () => {
        await open({ userId: "u1", username: "tabibito" });
        expect(screen.queryByTestId("profile-preview-bio")).toBeNull();
        expect(screen.queryByTestId("profile-preview-song")).toBeNull();
        expect(screen.getByTestId("profile-preview-name")).toHaveTextContent("ユーザー");
    });
});
