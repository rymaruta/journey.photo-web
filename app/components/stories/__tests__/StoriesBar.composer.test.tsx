import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// 作る画面の並び（2026-12-27 の板 10・11・14・15）。スマホは公開設定から始まり、PC は公開設定をいつも右の列に出す。
// 字とボタンは写真の外（`StoriesBar.textStyle.test.tsx` の「写真に何も重ねない」）

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());
const authState = vi.hoisted(() => ({ current: { isAuthenticated: true, userId: "me" as string | null } }));

vi.mock("../../../auth/context", () => ({ useAuth: () => authState.current }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    publicFetch: vi.fn(),
    readApiError: async (res: Response, fallback: string) => {
        try {
            const d = await res.json() as { error?: string };
            return d.error ?? fallback;
        } catch { return fallback; }
    },
}));

// 画像の縮小は canvas を使うので jsdom では通らない。
// ここで見るのは並びなので素通しにする。
vi.mock("@/lib/utils/image", () => ({
    toUploadSafeFile: async (f: File) => f,
    UnstrippableFileError: class extends Error {},
}));

import StoriesBar from "../StoriesBar";

const KEY = "uploads/me/story.jpg";
const PUBLIC_URL = `https://cdn.example.com/${KEY}`;

/** presign と S3 の PUT を成功させる既定の応答（保存の結果は呼び出し側で差し替える） */
function api() {
    return (url: string) => {
        if (url === "/stories") {
            // 一覧の取得（GET）は空で返す
            return Promise.resolve({ ok: true, json: async () => [] });
        }
        if (url === "/upload/presigned-url") {
            return Promise.resolve({
                ok: true,
                json: async () => ({ presignedUrl: "https://s3.example/put", publicUrl: PUBLIC_URL, key: KEY }),
            });
        }
        if (url === "/user/profile") return Promise.resolve({ ok: true, json: async () => ({}) });
        return Promise.resolve({ ok: true, json: async () => ({}) });
    };
}

beforeEach(() => {
    mockShowToast.mockReset();
    mockUserFetch.mockReset().mockImplementation(api());
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200 })));
    if (!URL.createObjectURL) {
        Object.defineProperty(URL, "createObjectURL", { value: () => "blob:x", writable: true });
        Object.defineProperty(URL, "revokeObjectURL", { value: () => undefined, writable: true });
    }
});


afterEach(() => { vi.unstubAllGlobals(); });

const wide = () => vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("64rem"), media: q, addEventListener: () => undefined, removeEventListener: () => undefined,
}));

async function openDraft() {
    const { container } = render(<StoriesBar />);
    await screen.findByText("ストーリーに載せる");
    await userEvent.upload(container.querySelector('input[type="file"]') as HTMLInputElement,
        new File(["x"], "story.jpg", { type: "image/jpeg" }));
    return screen.findByRole("dialog", { name: "新しいストーリー" });
}
const tools = () => within(screen.getByRole("tablist", { name: "編集ツール" })).getAllByRole("tab");

describe("作る画面の並び", () => {
    it("スマホは道具が5つで、公開設定から始まる", async () => {
        await openDraft();
        expect(tools().map((t) => t.textContent)).toEqual(["Aa文字", "撮影地", "曲", "スタンプ", "公開設定"]);
        expect(screen.getByRole("tab", { name: "公開設定" })).toHaveAttribute("aria-selected", "true");
        expect(screen.getAllByRole("switch").map((s) => s.getAttribute("aria-label")))
            .toEqual(["返信を受け取る", "24時間後も自分用に残す", "撮影地を表示する"]);
    });

    it("スマホは「載せる」を下の帯に1つだけ置き、左上は閉じる印。設定には何が変わるかの1行が付く", async () => {
        await openDraft();
        expect(within(screen.getByTestId("story-share-bar")).getByRole("button", { name: "載せる" })).toBeEnabled();
        expect(screen.getAllByRole("button", { name: "載せる" })).toHaveLength(1);
        expect(screen.getByRole("button", { name: "閉じる" }).textContent).toBe("");
        expect(screen.getByRole("switch", { name: "返信を受け取る" })).toHaveAccessibleDescription("オフにすると、見る人に返信欄と ♡ が表示されません");
        expect(screen.getByRole("switch", { name: "24時間後も自分用に残す" })).toHaveAccessibleDescription("ハイライトに追加できます");
    });

    it("PC の「載せる」は上の帯のまま（下の帯は出さない）", async () => {
        wide();
        await openDraft();
        expect(screen.queryByTestId("story-share-bar")).toBeNull();
        expect(screen.getAllByRole("button", { name: "載せる" })).toHaveLength(1);
    });

    it("PC は道具が4つで文字から始まり、公開設定はどの道具でも見えている", async () => {
        wide();
        await openDraft();
        expect(tools().map((t) => t.textContent)).toEqual(["Aa文字", "撮影地", "曲", "スタンプ"]);
        expect(screen.getByRole("textbox", { name: "文字" })).toBeInTheDocument();
        await userEvent.click(screen.getByRole("tab", { name: "曲" }));
        expect(screen.getByRole("heading", { name: "公開設定" })).toBeInTheDocument();
        expect(screen.getByRole("switch", { name: "24時間後も自分用に残す" })).toBeInTheDocument();
        expect(screen.getAllByText("フォロワーだけに表示、24時間で消えます")).toHaveLength(1);
    });

    it("投稿している間は、やめる道と「開いたまま」の案内だけにする。やめても失敗とは言わない", async () => {
        let aborted = false;
        mockUserFetch.mockImplementation((url: string, init?: { signal?: AbortSignal }) => url === "/upload/presigned-url"
            ? new Promise((_, no) => init?.signal?.addEventListener("abort", () => { aborted = true; no(init.signal!.reason); }))
            : api()(url));
        await openDraft();
        await userEvent.click(screen.getByRole("button", { name: "載せる" }));
        expect(await screen.findByText("投稿しています。この画面を開いたままにしてください。")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "載せる" })).toHaveAttribute("aria-disabled", "true");
        expect(screen.queryByRole("tablist", { name: "編集ツール" })).toBeNull();
        await userEvent.click(screen.getByRole("button", { name: "投稿をやめる" }));
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("投稿をやめました", "info"));
        expect(aborted).toBe(true);
        expect(screen.queryByText("投稿できませんでした"), "自分でやめたのに失敗と言う").toBeNull();
    });
});
