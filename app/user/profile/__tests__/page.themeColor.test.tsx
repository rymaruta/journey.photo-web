import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// 2026-11-29 判断（owner「プロフィールの色は、虹色のとこだけ残してデフォルト色消そう」）:
// 見本の8色の丸は外し、虹の丸（パレット）と「なし」だけにした（iOS の `ThemeColorField` と同じ形）。
// 前に見本から選んだ色（例 #34d399）を持つ人も、虹の丸がその色で選ばれた形で出て、触らなければ送らない。

const mockShowToast = vi.fn();
const mockUserFetch = vi.fn();

vi.mock("next/navigation", () => ({
    usePathname: () => "/user/profile", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: true, loading: false }),
}));
vi.mock("../../../i18n/context", () => ({
    useLocale: () => ({ locale: "ja" }),
}));
vi.mock("../../../../lib/hooks/useToast", () => ({
    useToast: () => ({ showToast: mockShowToast }),
}));
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: (...args: unknown[]) => (args[0] === "/user/photos" ? Promise.resolve({ ok: false, json: async () => null }) : mockUserFetch(...args)),
}));
vi.mock("../../../../lib/utils/image", () => ({
    toUploadSafeFile: async (f: File) => f,
    UnstrippableFileError: class extends Error {},
    AVATAR_MAX_PX: 512,
    COVER_MAX_PX: 1280,
}));

const ProfilePage = (await import("../page")).default;

const ok = (data: unknown) => ({ ok: true, json: async () => data });

/** 2026-11-28 までの見本の8色。この色で保存してある人がいる */
const FORMER_PRESETS = ["#38bdf8", "#34d399", "#f472b6", "#a78bfa", "#fb7185", "#fbbf24", "#f97316", "#22d3ee"];

async function openWith(themeColor?: string) {
    mockUserFetch
        .mockResolvedValueOnce(ok({ userId: "u1", username: "tabibito", displayName: "旅人", ...(themeColor === undefined ? {} : { themeColor }) }))
        .mockResolvedValueOnce(ok({}));
    render(<ProfilePage />);
    await screen.findByDisplayValue("旅人");
    const group = screen.getByRole("group", { name: "プロフィールの色" });
    const picker = within(group).getByLabelText("プロフィールの色を選ぶ") as HTMLInputElement;
    const none = within(group).getByRole("button", { name: "なし" });
    return { group, picker, none };
}

function puts() {
    return mockUserFetch.mock.calls.filter((c) => c[1]?.method === "PUT");
}

async function save() {
    await userEvent.click(await screen.findByRole("button", { name: /保存/ }));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalled());
}

beforeEach(() => {
    mockShowToast.mockReset();
    mockUserFetch.mockReset();
});

describe("プロフィールの色: 虹の丸と「なし」だけ", () => {
    it("見本の色の丸は無い（虹の丸のパレットと「なし」だけ）", async () => {
        const { group } = await openWith("");
        expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["なし"]);
        expect(group.querySelectorAll('input[type="color"]')).toHaveLength(1);
        for (const c of FORMER_PRESETS) {
            expect(within(group).queryByRole("button", { name: c }), `見本の丸 ${c} が残っている`).toBeNull();
        }
    });

    it("色が無い人は「なし」が選ばれていて、パレットは空色から開く", async () => {
        const { picker, none } = await openWith(undefined);
        expect(none).toHaveAttribute("aria-pressed", "true");
        expect(picker.value).toBe("#38bdf8");
        expect(screen.getByTestId("profile-theme-color-swatch").style.background, "虹で出ていない").toContain("conic-gradient");
    });

    it.each(FORMER_PRESETS)("前の見本の色 %s の人は、虹の丸がその色で選ばれた形（消えない・変わらない）", async (c) => {
        const { picker, none } = await openWith(c);
        expect(none).toHaveAttribute("aria-pressed", "false");
        expect(picker.value).toBe(c);
        const swatch = screen.getByTestId("profile-theme-color-swatch");
        expect(swatch.style.background).not.toContain("conic-gradient");
        expect(swatch.className, "選んだ印が真鍮の輪でない（iOS とそろえる）").toContain("ring-accent");
    });

    it("前の見本の色の人が何も触らずに保存しても、色は送らない", async () => {
        await openWith("#34d399");
        await save();
        expect(puts()).toHaveLength(0);
    });

    it("虹の丸で選んだ色を小文字で送る", async () => {
        const { picker, none } = await openWith("#34d399");
        fireEvent.change(picker, { target: { value: "#C0FFEE" } });
        expect(none).toHaveAttribute("aria-pressed", "false");
        await save();
        expect(JSON.parse(puts()[0][1].body as string)).toEqual({ themeColor: "#c0ffee" });
    });

    it.each(["#1a1a2e", "#c9a66b"])("輪に出ない色 %s のときは、色の欄の下に一言を出す（選べるまま・保存もできる）", async (c) => {
        const { picker } = await openWith("#34d399");
        expect(screen.queryByTestId("profile-theme-color-ring-hidden")).toBeNull();
        fireEvent.change(picker, { target: { value: c } });
        expect(screen.getByTestId("profile-theme-color-ring-hidden").textContent).toBe("この色は顔の周りの輪には出ません。このままでも保存できます");
        await save();
        expect(JSON.parse(puts()[0][1].body as string)).toEqual({ themeColor: c });
    });

    it("ふつうの色と「なし」には一言を出さない", async () => {
        const { picker, none } = await openWith("#1a1a2e");
        expect(screen.getByTestId("profile-theme-color-ring-hidden")).toBeInTheDocument();
        fireEvent.change(picker, { target: { value: "#38bdf8" } });
        expect(screen.queryByTestId("profile-theme-color-ring-hidden")).toBeNull();
        await userEvent.click(none);
        expect(screen.queryByTestId("profile-theme-color-ring-hidden")).toBeNull();
    });

    it("「なし」で空にして送る（＝色を消す）", async () => {
        const { none } = await openWith("#a78bfa");
        await userEvent.click(none);
        expect(none).toHaveAttribute("aria-pressed", "true");
        await save();
        expect(JSON.parse(puts()[0][1].body as string)).toEqual({ themeColor: "" });
    });
});
