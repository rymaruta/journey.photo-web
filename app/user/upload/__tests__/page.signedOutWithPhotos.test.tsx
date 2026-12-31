import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

// **取り込んだ写真ごと画面が入れ替わっていた。**
// `useMemberGate` は未ログインを見ると `router.replace("/login?next=…")` を
// 呼ぶ。取り込みは1枚 1.1秒かかっているうえ、共有シートから来た人は
// 元のアプリに戻って選び直すことになる。ログインが切れた側はどのみち
// 上げられないが、**捨ててよい理由にはならない**。

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());
const mockReplace = vi.hoisted(() => vi.fn());
const mockReadSharedPayload = vi.hoisted(() => vi.fn());
// **`no-group` を作れるようにする。** `isGeneralUser: auth.isAuthenticated`
// と書いていたので、この画面のテストでは**ログイン済みで権限が無い状態を
// 一度も作れなかった**——トーストの条件を `gate !== "ok"` に戻しても
// 14ファイル81件が全部緑（レビューが変異で実証）。
// 「ログインしているのに切れたと言う」型は、この campaign で**4回**出ている
const auth = vi.hoisted(() => ({ isAuthenticated: true, inGroup: true }));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), replace: mockReplace }),
    useSearchParams: () => new URLSearchParams("from=share"),
}));
vi.mock("../../../auth/context", () => ({
    useAuth: () => ({
        isAuthenticated: auth.isAuthenticated, isAdminUser: false,
        isGeneralUser: auth.isAuthenticated && auth.inGroup, loading: false,
    }),
}));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../../../components/AddToHomeScreenHint", () => ({ default: () => null }));
vi.mock("../../../../lib/auth/cognito", () => ({
    getCurrentSession: vi.fn(async () => null),
    lookupSession: vi.fn(async () => ({ session: null, unreachable: false })),
}));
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
    UnstrippableFileError: class extends Error {},
    extractDominantColor: vi.fn(async () => null),
    createBlurPlaceholder: vi.fn(async () => null),
    AVATAR_MAX_PX: 512,
}));
vi.mock("../../../../lib/utils/api", async () => {
    const actual = await vi.importActual<typeof import("../../../../lib/utils/api")>("../../../../lib/utils/api");
    return { ...actual, userFetch: mockUserFetch };
});

const UploadPage = (await import("../page")).default;

beforeEach(() => {
    auth.isAuthenticated = true;
    auth.inGroup = true;
    mockShowToast.mockReset(); mockReplace.mockReset();
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => [] });
    mockReadSharedPayload.mockResolvedValue({
        files: [new File(["x"], "shared.jpg", { type: "image/jpeg" })], title: "", text: "", t: Date.now(),
    });
    if (!URL.createObjectURL) {
        Object.defineProperty(URL, "createObjectURL", { value: () => "blob:x", writable: true });
        Object.defineProperty(URL, "revokeObjectURL", { value: () => undefined, writable: true });
    }
});

/** 頁の中の帯（数秒で消えるトーストにしない） */
const band = () => screen.queryByTestId("upload-signed-out");

describe("取り込んだ写真があるときにログインが切れたら", () => {
    it("ログイン画面へ送り返さず、写真も画面も残す", async () => {
        const { rerender } = render(<UploadPage />);
        await screen.findByRole("button", { name: /投稿する/ });

        auth.isAuthenticated = false;
        rerender(<UploadPage />);

        await waitFor(() => expect(band()?.textContent).toContain("ログインが切れました"));
        expect(band()).toHaveAttribute("role", "alert");
        // 戻り先を付けない——投稿の頁が2つ開くと、同じ書きかけが向こうにも戻る
        expect(screen.getByRole("link", { name: /別のタブでログインする/ })).toHaveAttribute("href", "/login");
        expect(mockReplace, "取り込んだ写真ごと画面を入れ替えている").not.toHaveBeenCalled();
        // スピナーに落とさない（見えないまま止まるのは、選び直すのと同じこと）
        expect(screen.getByRole("button", { name: /投稿する/ })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "写真を投稿" })).toBeInTheDocument();
    });

    // 押した人をいきなりログインの頁へ送らず、何のためかを先に見せる
    it("写真が1枚も無ければ、ログインが要ることを見せる（勝手に送らない）", async () => {
        mockReadSharedPayload.mockResolvedValue(null);
        auth.isAuthenticated = false;
        render(<UploadPage />);
        expect(await screen.findByTestId("upload-guest")).toBeInTheDocument();
        expect(mockReplace).not.toHaveBeenCalled();
        expect(band(), "写真が無いのに「残っています」と言っている").toBeNull();
        expect(document.querySelector("#files-input"), "会員画面を出している").toBeNull();
    });

    // **ログインはしているが権限が無い人**に「ログインが切れました」と言わない。
    // `/user/edit` が同じテストを持ち、そのコメントに「この campaign で
    // 3回出ている」と書いてある——その後 `/user/albums` で4回目をやった。
    // **この画面はテストの作りのせいで、その状態を一度も作れていなかった**
    it("権限が無いだけの人には、ログインの話をしない", async () => {
        const { rerender } = render(<UploadPage />);
        await screen.findByRole("button", { name: /投稿する/ });
        auth.inGroup = false;
        rerender(<UploadPage />);

        await waitFor(() => expect(screen.queryByRole("button", { name: /投稿する/ })).toBeNull());
        expect(band(), "権限の話とログインの話を混ぜている").toBeNull();
    });

    // **上げ終わったぶんは守らない。** `items` は成功しても `done` として
    // 残るので（1件でも失敗すると遷移しない）、件数で見ると
    // 「もう上がっている写真」について「まだ上げられません」と嘘をつく
    it("上げ終わっていれば、留めずにログインの案内を出す", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200 })));
        mockUserFetch.mockImplementation((url: string) => {
            if (url === "/upload/presigned-url") {
                return Promise.resolve({ ok: true, json: async () => ({ presignedUrl: "https://s3/put", publicUrl: "https://cdn/x.jpg", key: "k" }) });
            }
            if (url === "/user/photos?kind=all") return Promise.resolve({ ok: true, json: async () => [] });
            return Promise.resolve({ ok: true, json: async () => ({ id: "p1" }) });
        });
        const { rerender } = render(<UploadPage />);
        const publish = await screen.findByRole("button", { name: /投稿する/ });
        await waitFor(() => expect(publish).not.toBeDisabled());
        fireEvent.click(publish);
        await waitFor(() => expect(mockShowToast.mock.calls.some((c) => String(c[0]).includes("投稿しました"))).toBe(true));

        auth.isAuthenticated = false;
        rerender(<UploadPage />);
        expect(await screen.findByTestId("upload-guest")).toBeInTheDocument();
        expect(band(), "上がっている写真について「もう一度投稿する」と言っている").toBeNull();
    });
});
