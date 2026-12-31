import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// 日常の写真の編集（2026-12-31 owner）。書くのはひとことと撮影日だけ

const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("../../../../lib/utils/api", async () => {
    const actual = await vi.importActual<typeof import("../../../../lib/utils/api")>("../../../../lib/utils/api");
    return { ...actual, userFetch: mockUserFetch };
});
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
    useSearchParams: () => new URLSearchParams("id=p1"),
}));
vi.mock("../../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: true, isAdminUser: false, isGeneralUser: true, loading: false }),
}));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const EditPage = (await import("../page")).default;

const base = { id: "p1", src: "https://cdn/p1.jpg", title: "夕焼け", published: true };

function mount(extra: Record<string, unknown>) {
    mockUserFetch.mockReset().mockImplementation((url: string) => {
        if (url === "/user/photos?kind=all") return Promise.resolve({ ok: true, json: async () => [{ ...base, ...extra }] });
        return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
    });
    render(<EditPage />);
}

async function savedBody() {
    fireEvent.click(await screen.findByRole("button", { name: "保存する" }));
    await waitFor(() => expect(mockUserFetch.mock.calls.some((c) => c[0] === "/photos/p1")).toBe(true));
    const call = mockUserFetch.mock.calls.find((c) => c[0] === "/photos/p1")!;
    return JSON.parse(String((call[1] as { body: string }).body)) as Record<string, unknown>;
}

describe("/user/edit: 日常の写真", () => {
    it("題、場所、カテゴリ、タグ、地図の位置を出さず、ひとことだけを送る", async () => {
        mount({ kind: "daily", title: undefined, description: "朝の光" });
        const words = await screen.findByLabelText("ひとこと");
        for (const id of ["edit-title", "edit-location", "edit-category", "edit-tags", "edit-map-position"]) {
            expect(document.getElementById(id), id).toBeNull();
        }
        fireEvent.change(words, { target: { value: "夕方の光" } });
        expect(await savedBody()).toEqual({ published: true, description: "夕方の光" });
    });
    it("旅の写真の欄は今までどおり", async () => {
        mount({});
        await screen.findByDisplayValue("夕焼け");
        // スマホではカテゴリを「詳しい設定」に畳んである
        fireEvent.click(screen.getByRole("button", { name: /^詳しい設定/ }));
        for (const id of ["edit-title", "edit-location", "edit-category", "edit-tags", "edit-map-position"]) {
            expect(document.getElementById(id), id).not.toBeNull();
        }
    });
});
