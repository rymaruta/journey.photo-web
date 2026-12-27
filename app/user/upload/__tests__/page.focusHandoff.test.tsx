import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";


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

/**
 * **押したボタンが消える・押せなくなったとき、フォーカスを `<body>` に落とさない。**
 * キーボードや読み上げの人は、先頭から Tab で探し直すことになる。
 */

async function pick(n: number) {
    const { container } = render(<UploadPage />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, Array.from({ length: n }, (_, i) => new File([String(i)], `p${i}.jpg`, { type: "image/jpeg" })));
    await screen.findByText(/選んだ写真すべてに付きます/);
    return container;
}

const active = () => document.activeElement as HTMLElement | null;

describe("アップロード画面: フォーカスの行き先", () => {
    /** 外すボタンは1か所なので、残りがあるあいだフォーカスは同じボタンに残り、となりの写真が出る */
    it.each([[1, "1枚目"], [2, "2枚目"], [3, "2枚目"]])("3枚の%i枚目を外すと、ボタンに残ったまま %s が出る", async (n, shown) => {
        await pick(3);
        await userEvent.click(screen.getByRole("button", { name: `${n}枚目を選ぶ` }));
        const btn = screen.getByRole("button", { name: "この写真を外す" });
        await userEvent.click(btn);
        await waitFor(() => expect(screen.queryByRole("button", { name: "3枚目を選ぶ" })).toBeNull());
        expect(active()).toBe(btn);
        expect(screen.getByText(`2枚中 ${shown}`), "先頭へ戻っている").toBeInTheDocument();
    });

    // 画面がフォーカスを渡す先なので、枠は `:focus-visible` で出す。
    // `focus-within` だと指やマウスで外した人にも強調の枠が残る
    it("写真を選ぶ入口の枠は、指で外した人には出ない作り（focus-within を使わない）", async () => {
        const container = await pick(1);
        const holderOf = () => (container.querySelector("#files-input") as HTMLElement).closest("label")!;
        expect(holderOf().className).toMatch(/has-\[:focus-visible\]:(ring|outline)/);
        expect(holderOf().className).not.toContain("focus-within");
        await userEvent.click(screen.getByRole("button", { name: "この写真を外す" }));
        await waitFor(() => expect(screen.queryByText(/選んだ写真すべてに付きます/)).toBeNull());
        expect(holderOf().className).toMatch(/has-\[:focus-visible\]:(ring|outline)/);
        expect(holderOf().className).not.toContain("focus-within");
    });

    it("最後の1枚を外すと、写真を選ぶ入口へ移る", async () => {
        await pick(1);
        await userEvent.click(screen.getByRole("button", { name: "この写真を外す" }));
        await waitFor(() => expect(screen.queryByText(/選んだ写真すべてに付きます/)).toBeNull());
        expect(active()?.id).toBe("files-input");
    });

    it("「投稿する」を押すと「やめる」へ、止め終えたら「投稿する」へ戻る", async () => {
        // S3 への PUT を止めたままにして、上げている最中の画面を作る
        vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => new Promise((_res, rej) => {
            init?.signal?.addEventListener("abort", () => rej(new DOMException("cancelled", "AbortError")));
        })));
        await pick(1);
        const post = await screen.findByRole("button", { name: /投稿する/ });
        await waitFor(() => expect(post).not.toBeDisabled());
        await userEvent.click(post);
        const stop = await screen.findByRole("button", { name: "やめる" });
        await waitFor(() => expect(active()).toBe(stop));
        await userEvent.click(stop);
        await waitFor(() => expect(screen.queryByRole("button", { name: /^(やめる|止めています…)$/ })).toBeNull());
        await waitFor(() => expect(active()?.textContent).toMatch(/投稿する/));
    });

    // **生きた要素にあるフォーカスは引き戻さない。** 上げている間に別の
    // ボタンへ移った人を、止め終えたときに「投稿する」へ連れ戻さない
    it("上げている間に別のボタンへ移っていたら、止め終えても動かさない", async () => {
        vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => new Promise((_res, rej) => {
            init?.signal?.addEventListener("abort", () => rej(new DOMException("cancelled", "AbortError")));
        })));
        await pick(1);
        const post = await screen.findByRole("button", { name: /投稿する/ });
        await waitFor(() => expect(post).not.toBeDisabled());
        await userEvent.click(post);
        const stop = await screen.findByRole("button", { name: "やめる" });
        const close = screen.getByRole("button", { name: "1枚目を選ぶ" });
        close.focus();
        fireEvent.click(stop);
        await waitFor(() => expect(screen.queryByRole("button", { name: /^(やめる|止めています…)$/ })).toBeNull());
        expect(active()).toBe(close);
    });

    it("押しっぱなしの Enter（繰り返し）では「やめる」が働かない", async () => {
        vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
        await pick(1);
        const post = await screen.findByRole("button", { name: /投稿する/ });
        await waitFor(() => expect(post).not.toBeDisabled());
        await userEvent.click(post);
        const stop = await screen.findByRole("button", { name: "やめる" });
        const repeat = new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true });
        stop.dispatchEvent(repeat);
        expect(repeat.defaultPrevented).toBe(true);
        const first = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
        stop.dispatchEvent(first);
        expect(first.defaultPrevented).toBe(false);
    });
});
