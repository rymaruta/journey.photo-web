import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * **画面が1つと数えるタグを、保存でも1つにする。** `自然/nature` は
 * `tagKey` で同じタグ（同じ `/tag/*`）なので、2つ送ると写真のタグ欄に
 * 同じタグが並ぶ。
 */

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("../../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: true, isAdminUser: false, isGeneralUser: true, loading: false }),
}));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../../../components/AddToHomeScreenHint", () => ({ default: () => null }));
vi.mock("../../../../lib/auth/cognito", () => {
    const getCurrentSession = vi.fn(async () => null);
    return { getCurrentSession, lookupSession: async () => ({ session: await getCurrentSession(), unreachable: false }) };
});
vi.mock("../../../../lib/utils/shareStore", () => ({
    readSharedResult: vi.fn(async () => ({ ok: true, payload: null })),
    clearSharedPayload: vi.fn(async () => undefined),
}));
vi.mock("../../../../lib/utils/exif", () => ({
    extractExifFromFile: vi.fn(async () => ({})),
    extractCameraExif: vi.fn(async () => ({})),
    reverseGeocode: vi.fn(async () => null),
}));
vi.mock("../../../../lib/utils/image", () => ({
    createThumbnail: vi.fn(async () => null),
    toUploadSafeFile: vi.fn(async (f: File) => f),
    UnstrippableFileError: class extends Error { },
    extractDominantColor: vi.fn(async () => null),
    createBlurPlaceholder: vi.fn(async () => null),
    AVATAR_MAX_PX: 512,
}));
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: mockUserFetch,
    readApiError: async (_r: Response, f: string) => f,
}));

const UploadPage = (await import("../page")).default;

beforeEach(() => {
    mockShowToast.mockReset();
    // 一覧の取得は空、presign と保存は成功させる（見たいのは押した直後の警告）
    mockUserFetch.mockReset().mockImplementation((url: string) => {
        if (url === "/upload/presigned-url") {
            return Promise.resolve({
                ok: true,
                json: async () => ({ presignedUrl: "https://s3.example/put", publicUrl: "https://cdn/x.jpg", key: "uploads/me/x.jpg" }),
            });
        }
        return Promise.resolve({ ok: true, json: async () => [] });
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200 })));
    if (!URL.createObjectURL) {
        Object.defineProperty(URL, "createObjectURL", { value: () => "blob:x", writable: true });
        Object.defineProperty(URL, "revokeObjectURL", { value: () => undefined, writable: true });
    }
});

/** 写真を1枚選び、共通設定の欄を出す */
async function pickOne() {
    const { container } = render(<UploadPage />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(["x"], "a.jpg", { type: "image/jpeg" }));
    await screen.findByText(/全写真に適用/);
}


const tagsField = () => screen.getByPlaceholderText("タグ（カンマ区切り）") as HTMLInputElement;

/** `/upload/save` に送ったタグ */
const savedTags = () => mockUserFetch.mock.calls
    .filter((c) => c[0] === "/upload/save")
    .map((c) => JSON.parse(String((c[1] as RequestInit).body)).tags);

describe("アップロード画面: 同じタグを2つ保存しない", () => {
    // 🔴 チップは `自然` 1つしか出ないのに、保存は `["自然", "nature"]` だった
    it("自然, nature と打っても保存するのは1つ（最初の綴り）", async () => {
        await pickOne();
        await userEvent.type(tagsField(), "自然, nature, 山");
        const btn = await screen.findByRole("button", { name: /投稿する/ });
        await waitFor(() => expect(btn).not.toBeDisabled());
        await userEvent.click(btn);
        await waitFor(() => expect(savedTags()).toHaveLength(1));
        expect(savedTags()[0]).toEqual(["自然", "山"]);
    });
});
