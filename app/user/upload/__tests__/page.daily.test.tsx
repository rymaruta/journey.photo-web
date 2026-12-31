import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// 上の「旅 日常」（2026-12-31 owner）。日常は位置を読まず、題、撮影地、分類を送らない

const mockGeocode = vi.hoisted(() => vi.fn(async (..._: unknown[]) => "京都市"));
const mockUserFetch = vi.hoisted(() => vi.fn());
const mockPush = vi.hoisted(() => vi.fn());
const q = vi.hoisted(() => ({ search: "" }));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mockPush, replace: vi.fn() }),
    useSearchParams: () => new URLSearchParams(q.search),
}));
vi.mock("../../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: true, isAdminUser: false, isGeneralUser: true, loading: false, userId: "me" }),
}));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
const mockShowToast = vi.hoisted(() => vi.fn());
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../../../components/AddToHomeScreenHint", () => ({ default: () => null }));
// `userFetch` はこちらでトークンを引く（`getCurrentSession` だけ差し替えても
// 入口を支配できない）。page.quota.test.tsx と同じ形
vi.mock("../../../../lib/auth/cognito", () => {
    const getCurrentSession = vi.fn(async () => null);
    return { getCurrentSession, lookupSession: async () => ({ session: await getCurrentSession(), unreachable: false }) };
});
vi.mock("../../../../lib/utils/shareStore", () => ({
    readSharedResult: vi.fn(async () => ({ ok: true, payload: null })),
    clearSharedPayload: vi.fn(async () => undefined),
}));
vi.mock("../../../../lib/utils/exif", () => ({
    extractExifFromFile: vi.fn(async () => ({ latitude: 35.123456, longitude: 135.123456 })),
    extractCameraExif: vi.fn(async () => ({})),
    reverseGeocode: (...a: unknown[]) => mockGeocode(...a),
}));
vi.mock("../../../../lib/utils/image", () => ({
    createThumbnail: vi.fn(async () => null),
    toUploadSafeFile: vi.fn(async (f: File) => f),
    UnstrippableFileError: class extends Error {},
    extractDominantColor: vi.fn(async () => null),
    createBlurPlaceholder: vi.fn(async () => null),
    AVATAR_MAX_PX: 512,
}));
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    readApiError: async (_r: Response, f: string) => f,
}));

const UploadPage = (await import("../page")).default;
const { extractExifFromFile } = await import("../../../../lib/utils/exif");

/** `/upload/save` に送った本文 */
function savedBody(): Record<string, unknown> | null {
    const call = mockUserFetch.mock.calls.find((c) => c[0] === "/upload/save");
    return call ? JSON.parse((call[1] as { body: string }).body) : null;
}

beforeEach(() => {
    q.search = "";
    mockPush.mockReset();
    mockShowToast.mockReset();
    mockUserFetch.mockReset().mockImplementation((url: string) => {
        if (url === "/user/photos?kind=all") return Promise.resolve({ ok: true, json: async () => [] });
        if (url === "/upload/presigned-url") {
            return Promise.resolve({
                ok: true,
                json: async () => ({ presignedUrl: "https://s3/put", publicUrl: "https://cdn/uploads/me/a.jpg", key: "uploads/me/a.jpg" }),
            });
        }
        return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200 })));
});

/** 写真を選ぶ（公開範囲の欄は写真を選んでから出る） */
async function pickPhoto(container: HTMLElement) {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(["x"], "a.jpg", { type: "image/jpeg" }));
    await screen.findByTestId("upload-audience-note");
}

async function uploadOne(container: HTMLElement) {
    if (!screen.queryByTestId("upload-audience-note")) await pickPhoto(container);
    const publish = await screen.findByRole("button", { name: /投稿する/ }, { timeout: 4000 });
    await waitFor(() => expect(publish).not.toBeDisabled());
    await userEvent.click(publish);
    await waitFor(() => expect(savedBody(), "保存に届いていない").not.toBeNull());
}

const KEYS = ["title", "location", "category", "tags", "coords", "spotId", "spotAuto", "inspiredBy"];

describe("アップロード画面: 旅と日常", () => {
    beforeEach(() => { mockGeocode.mockClear(); });

    it("いつも旅から始まり、旅では kind を送らない", async () => {
        const { container } = render(<UploadPage />);
        expect(screen.getByRole("radio", { name: "旅" })).toBeChecked();
        await uploadOne(container);
        expect("kind" in savedBody()!).toBe(false);
        expect(savedBody()!.location).toBe("京都市");
        expect(savedBody()!.coords).toEqual({ lat: 35.12, lng: 135.12 });
    });

    it("日常を選んでから写真を選ぶと、地名を引かず、旅だけの欄を出さない", async () => {
        const { container } = render(<UploadPage />);
        await userEvent.click(screen.getByRole("radio", { name: "日常" }));
        await pickPhoto(container);
        for (const id of ["post-title", "post-location", "post-category", "post-tags"]) expect(document.getElementById(id), id).toBeNull();
        expect(screen.queryByRole("button", { name: /^(詳しい設定|カテゴリ)/ }), "日常にカテゴリの行がある").toBeNull();
        await userEvent.click(screen.getByRole("button", { name: /^公開範囲/ }));
        expect(screen.getByRole("radio", { name: /全体に公開/ })).toBeChecked();
        expect(screen.queryByText(/検索から見つけてもらえます/), "日常は検索に出ない").toBeNull();
        await userEvent.type(screen.getByRole("textbox", { name: /ひとこと/ }), "朝の光");
        expect(screen.getByRole("button", { name: "日常に投稿する" })).toBeInTheDocument();
        await uploadOne(container);
        const body = savedBody()!;
        expect(body.kind).toBe("daily");
        expect(body.description).toBe("朝の光");
        for (const k of KEYS) expect(k in body, k).toBe(false);
        expect(mockGeocode).not.toHaveBeenCalled();
        expect(screen.queryByTestId("upload-no-gps"), "日常で位置の話をしている").toBeNull();
        expect(mockShowToast).toHaveBeenCalledWith("日常に投稿しました", "success", expect.anything(), undefined, undefined, undefined);
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/#daily$/)), { timeout: 3000 });
    });

    it("旅で書いてから日常に替えても、題と撮影地と位置を送らない", async () => {
        const { container } = render(<UploadPage />);
        await pickPhoto(container);
        await userEvent.type(document.getElementById("post-title")!, "秘密の題");
        await waitFor(() => expect((document.getElementById("post-location") as HTMLInputElement).value).toBe("京都市"));
        await userEvent.click(screen.getByRole("radio", { name: "日常" }));
        await uploadOne(container);
        for (const k of KEYS) expect(k in savedBody()!, k).toBe(false);
        expect(JSON.stringify(savedBody())).not.toContain("秘密");
    });

    it("日常で選んだ写真を旅に替えると、そこで初めて地名を引く", async () => {
        const { container } = render(<UploadPage />);
        await userEvent.click(screen.getByRole("radio", { name: "日常" }));
        await pickPhoto(container);
        await waitFor(() => expect(screen.getByRole("button", { name: "日常に投稿する" })).not.toBeDisabled());
        expect(mockGeocode).not.toHaveBeenCalled();
        await userEvent.click(screen.getByRole("radio", { name: "旅" }));
        await waitFor(() => expect((document.getElementById("post-location") as HTMLInputElement).value).toBe("京都市"));
    });

    it("旅に替えて位置を読み直す間は、下書き保存も待つ（位置の無い旅として保存しない）", async () => {
        const { container } = render(<UploadPage />);
        await userEvent.click(screen.getByRole("radio", { name: "日常" }));
        await pickPhoto(container);
        const draft = screen.getByRole("button", { name: /下書き/ });
        await waitFor(() => expect(draft).not.toBeDisabled());
        let done = () => {};
        vi.mocked(extractExifFromFile).mockImplementationOnce(() => new Promise((r) => { done = () => r({ latitude: 35.12, longitude: 135.12 }); }));
        await userEvent.click(screen.getByRole("radio", { name: "旅" }));
        expect(draft).toBeDisabled();
        done();
        await waitFor(() => expect(draft).not.toBeDisabled());
    });
});
