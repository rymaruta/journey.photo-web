import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

/**
 * **共有シートの「N 枚を取り込みました」は、受け付けた枚数で言う。**
 * 共有された数で言っていたので、GIF などを断った回に「3 枚を取り込みました」と
 * 「1枚を選べませんでした」が並び、画面には2枚しか無かった。
 */

const mockReadSharedPayload = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    useSearchParams: () => new URLSearchParams("from=share"),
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
    readSharedResult: async () => ({ ok: true, payload: await mockReadSharedPayload() }),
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

const UploadPage = (await import("../page")).default;

const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });
const gif = (name: string) => new File(["x"], name, { type: "image/gif" });
const successes = () => { const t = screen.queryByTestId("upload-arrival")?.textContent; return t ? [t] : []; };

beforeEach(() => {
    mockShowToast.mockReset();
    if (!URL.createObjectURL) {
        Object.defineProperty(URL, "createObjectURL", { value: () => "blob:x", writable: true });
        Object.defineProperty(URL, "revokeObjectURL", { value: () => undefined, writable: true });
    }
});

describe("アップロード画面: 共有シートの取り込み枚数", () => {
    it("3つ共有されて GIF を1つ断ったら「2枚取り込みました」", async () => {
        mockReadSharedPayload.mockResolvedValue({ files: [jpg("a.jpg"), gif("b.gif"), jpg("c.jpg")], title: "", text: "", t: Date.now() });
        render(<UploadPage />);
        await screen.findByText(/1枚を選べませんでした/);
        await waitFor(() => expect(successes()).toEqual(["共有された写真を2枚取り込みました。"]));
    });

    it("1つも受け付けなかったら、取り込みの文は出さない（スキップの文だけ）", async () => {
        mockReadSharedPayload.mockResolvedValue({ files: [gif("b.gif")], title: "", text: "", t: Date.now() });
        render(<UploadPage />);
        await screen.findByText(/1枚を選べませんでした/);
        // 取り込みの流れが終わるまで待ってから、出ていないことを見る
        await new Promise((r) => setTimeout(r, 50));
        expect(successes()).toEqual([]);
    });

    it("全部受け付けたら、その数で言う", async () => {
        mockReadSharedPayload.mockResolvedValue({ files: [jpg("a.jpg"), jpg("c.jpg")], title: "", text: "", t: Date.now() });
        render(<UploadPage />);
        await waitFor(() => expect(successes()).toEqual(["共有された写真を2枚取り込みました。"]));
    });
});
