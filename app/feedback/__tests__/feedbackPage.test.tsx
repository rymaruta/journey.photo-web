import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * 意見を送る頁（札 #546）。人ごとの書きかけ・設定から来たときの戻り先・
 * 「写真だけ送れなかった」あとに直して送ると新しい1件になること、を見る。
 */

const auth = vi.hoisted(() => ({ isAuthenticated: true, userId: "u1" as string | null, loading: false }));
vi.mock("../../auth/context", () => ({ useAuth: () => auth }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));

const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../lib/utils/api")>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    userPublicFetch: (...a: unknown[]) => mockUserFetch(...a),
}));

// 写真の関所は jsdom で画像を読めないので、そのまま返す
vi.mock("../../../lib/utils/image", () => ({ toUploadSafeFile: async (f: File) => f }));

import FeedbackPage from "../page";
import { feedbackDraftKey, forgetFeedbackDrafts } from "../../../lib/feedback";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:preview");
    URL.revokeObjectURL = vi.fn();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/feedback");
    auth.isAuthenticated = true;
    auth.userId = "u1";
    auth.loading = false;
    mockUserFetch.mockReset().mockResolvedValue(json(200, { ok: true, id: "x" }));
});

describe("書きかけは人ごと", () => {
    it("自分の書きかけだけを戻し、別の人の書きかけは出さない", async () => {
        window.localStorage.setItem(feedbackDraftKey("u1"), "わたしの書きかけ");
        window.localStorage.setItem(feedbackDraftKey("u2"), "前の人の書きかけ");
        render(<FeedbackPage />);
        expect(await screen.findByDisplayValue("わたしの書きかけ")).toBeTruthy();
        expect(screen.queryByDisplayValue("前の人の書きかけ")).toBeNull();
    });

    it("ログインの確かめ中に書いた文字は、確かめが済んでも書きかけで上書きしない", async () => {
        auth.loading = true;
        auth.isAuthenticated = false;
        auth.userId = null;
        window.localStorage.setItem(feedbackDraftKey("u1"), "前に残した書きかけ");
        const { rerender } = render(<FeedbackPage />);
        await userEvent.type(await screen.findByTestId("feedback-text"), "いま書いた");
        auth.loading = false;
        auth.isAuthenticated = true;
        auth.userId = "u1";
        rerender(<FeedbackPage />);
        await waitFor(() => expect((screen.getByTestId("feedback-text") as HTMLTextAreaElement).value).toBe("いま書いた"));
    });

    it("ログアウト・退会で全部消す（forgetFeedbackDrafts）", () => {
        window.localStorage.setItem(feedbackDraftKey("u1"), "a");
        window.localStorage.setItem(feedbackDraftKey(null), "b");
        window.localStorage.setItem("jp_other", "keep");
        forgetFeedbackDrafts();
        expect(window.localStorage.getItem(feedbackDraftKey("u1"))).toBeNull();
        expect(window.localStorage.getItem(feedbackDraftKey(null))).toBeNull();
        expect(window.localStorage.getItem("jp_other")).toBe("keep");
    });
});

describe("戻り先", () => {
    it("設定から来たら設定へ戻す", async () => {
        window.history.replaceState(null, "", "/feedback?from=settings");
        render(<FeedbackPage />);
        const back = await screen.findByRole("link", { name: "設定に戻る" });
        expect(back.getAttribute("href")).toBe("/user/settings");
    });
    it("ほかはトップへ", async () => {
        render(<FeedbackPage />);
        expect((await screen.findByRole("link", { name: "ホームに戻る" })).getAttribute("href")).toBe("/");
    });
});

describe("写真だけ送れなかったあと", () => {
    it("本文は届いた扱いで欄を空にし、直して送るものは新しい id になる", async () => {
        const sent: { id: string; text: string }[] = [];
        mockUserFetch.mockImplementation(async (_path: string, init: RequestInit) => {
            sent.push(JSON.parse(String(init.body)) as { id: string; text: string });
            // 写真の署名を返さない＝写真は送れなかった
            return json(200, { ok: true, id: "x" });
        });
        const { container } = render(<FeedbackPage />);
        const box = await screen.findByTestId("feedback-text");
        // 欄の名前は「ご意見」（2026-12-21 に「ひとこと」から。プロフィールのひとことと紛れない）
        expect(screen.getByRole("textbox", { name: "ご意見" })).toBe(box);
        await userEvent.type(box, "1回目");
        const input = container.querySelector('input[type="file"]') as HTMLInputElement;
        await userEvent.upload(input, new File(["x"], "a.jpg", { type: "image/jpeg" }));
        await screen.findByText("写真を1枚添えました");
        await userEvent.click(screen.getByTestId("feedback-send"));
        expect(await screen.findByText(/ご意見は届きました。写真は送れませんでした。\s写真も送るときは/)).toBeTruthy();
        expect((screen.getByTestId("feedback-text") as HTMLTextAreaElement).value).toBe("");
        await userEvent.type(screen.getByTestId("feedback-text"), "2回目");
        await userEvent.click(screen.getByTestId("feedback-send"));
        await waitFor(() => expect(sent).toHaveLength(2));
        expect(sent[1].text).toBe("2回目");
        expect(sent[0].id).not.toBe(sent[1].id);
    });
});

describe("送れない訳と、失敗の出る所（板 Static 16〜19）", () => {
    it("何も書いていない間は訳を言い、押しても送らない", async () => {
        render(<FeedbackPage />);
        const send = await screen.findByRole("button", { name: "送信する" });
        expect(send).toHaveAccessibleDescription("何か書くと送れます");
        await userEvent.click(send);
        expect(mockUserFetch).not.toHaveBeenCalled();
        await userEvent.type(screen.getByTestId("feedback-text"), "a");
        expect(send).not.toHaveAttribute("aria-disabled");
    });

    it("添えた写真を小さく見せ、「外す」で元の行に戻る。大きすぎる写真は写真の行の下で言う", async () => {
        const { container } = render(<FeedbackPage />);
        const input = container.querySelector('input[type="file"]') as HTMLInputElement;
        await userEvent.upload(input, new File(["x"], "a.jpg", { type: "image/jpeg" }));
        expect(await screen.findByRole("img", { name: "添えた写真" })).toHaveAttribute("src", "blob:preview");
        await userEvent.click(screen.getByRole("button", { name: "外す" }));
        const big = new File(["x"], "b.jpg", { type: "image/jpeg" });
        Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
        await userEvent.upload(input, big);
        expect((await screen.findByTestId("feedback-photo-error")).textContent).toBe("写真が大きすぎます（最大10MB）。\n別の写真を選んでください。");
        expect(screen.queryByTestId("feedback-error")).toBeNull();
    });

    it("返事が欲しいを入れて送ると、その印が届く。届いた後は見出しと「もう1つ送る」", async () => {
        render(<FeedbackPage />);
        await userEvent.type(await screen.findByTestId("feedback-text"), "よい");
        await userEvent.click(screen.getByRole("switch", { name: "返事が欲しい" }));
        await userEvent.click(screen.getByTestId("feedback-send"));
        expect(await screen.findByRole("heading", { name: "届きました" })).toBeTruthy();
        // 「送る」は消えるので、居場所は知らせへ移る
        expect(screen.getByTestId("feedback-done")).toHaveFocus();
        expect(JSON.parse(String(mockUserFetch.mock.calls[0][1].body)).wantsReply).toBe(true);
        await userEvent.click(screen.getByRole("button", { name: "もう1つ送る" }));
        expect((screen.getByTestId("feedback-text") as HTMLTextAreaElement).value).toBe("");
    });

    it("ログイン前の人には返事の行を出さず、ログインが要らないことを言う", async () => {
        auth.isAuthenticated = false;
        auth.userId = null;
        render(<FeedbackPage />);
        expect(await screen.findByText(/ログインは要りません。/)).toBeTruthy();
        expect(screen.queryByRole("switch")).toBeNull();
    });
});
