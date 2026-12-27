import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { StoryGroup } from "@/lib/stories";

/**
 * 「…」の中身は共通の MoreMenu（役割は menuitem）に替えた（2026-12-27）。最終版モック09 の「ストーリーコントロール」（⑦）と
 * 「プライバシー・報告オプション」（⑧）。
 *
 * **右上は「…」と「✕」の2つだけ。** 一時停止・ミュート・テキストの表示・
 * 削除・〇〇 をブロック・報告は、その「…」の1つの入口にまとめる
 * （以前は最大4つのアイコンが並び、投稿者が右上に置いた文字や投票と
 * 重なっていた）。
 *
 * 押しても何も起きない項目は出さない——音の無い写真に「ミュート」、
 * 文字の無い写真に「文字を隠す」、自分のストーリーに
 * 「〇〇 をブロック」は置かない。
 */

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    publicFetch: vi.fn(),
    readApiError: async (_r: unknown, f: string) => f,
    sessionErrorMessage: () => null,
}));
// 報告のダイアログは写真ページと同じ部品。トーストの入れ物はここでは持たない
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));

import StoryViewer from "../StoryViewer";

const ME = "me";
const story = (extra: Record<string, unknown> = {}) => ({
    id: "s1", src: "https://cdn/x/a.jpg", userId: "friend", mediaType: "image" as const,
    createdAt: "2026-07-04T10:00:00Z", expiresAt: "2099-07-05T10:00:00Z", ...extra,
});
const theirs = (extra: Record<string, unknown> = {}): StoryGroup[] =>
    [{ userId: "friend", displayName: "友人", items: [story(extra)] }];
const mine = (extra: Record<string, unknown> = {}): StoryGroup[] =>
    [{ userId: ME, displayName: "自分", items: [story({ userId: ME, ...extra })] }];

const view = (groups: StoryGroup[], props: Partial<React.ComponentProps<typeof StoryViewer>> = {}) => {
    const onClose = vi.fn();
    const r = render(
        <StoryViewer groups={groups} initialGroupIndex={0} locale="ja" isAuthenticated ownUserId={ME}
            onSeen={() => { /* noop */ }} onClose={onClose} {...props} />,
    );
    return { ...r, onClose };
};
const openMenu = async () => userEvent.click(await screen.findByLabelText("ストーリーの操作"));

afterEach(() => { vi.unstubAllGlobals(); });
beforeEach(() => {
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({}) });
    mockShowToast.mockReset();
});

describe("右上の並び（モック②）", () => {
    it("「…」と「✕」の2つだけ", async () => {
        view(theirs());
        const cluster = (await screen.findByLabelText("閉じる")).parentElement!;
        const labels = [...cluster.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
        expect(labels).toEqual(["ストーリーの操作", "閉じる"]);
    });
});

describe("操作シート（モック⑦⑧）", () => {
    it("他人のストーリー: 一時停止・〇〇 をブロック・報告が並ぶ", async () => {
        view(theirs());
        await openMenu();
        for (const name of ["一時停止する", /をブロックする$/, "通報する"]) {
            expect(screen.getByRole("menuitem", { name }), `${name} が無い`).toBeInTheDocument();
        }
    });

    it("自分のストーリーには「〇〇 をブロック」も「報告」も出ない", async () => {
        view(mine(), { onDelete: vi.fn() });
        await openMenu();
        expect(screen.queryByRole("menuitem", { name: /をブロックする$/ })).toBeNull();
        expect(screen.queryByRole("menuitem", { name: "通報する" })).toBeNull();
        expect(screen.getByRole("menuitem", { name: "ストーリーを削除する" })).toBeInTheDocument();
    });

    // 押してから断られる形にしない（このリポジトリの決まり）
    it("未ログインには「〇〇 をブロック」も「報告」も出ない", async () => {
        view(theirs(), { isAuthenticated: false, ownUserId: null });
        await openMenu();
        expect(screen.queryByRole("menuitem", { name: /をブロックする$/ })).toBeNull();
        expect(screen.queryByRole("menuitem", { name: "通報する" })).toBeNull();
        expect(screen.getByRole("menuitem", { name: "一時停止する" })).toBeInTheDocument();
    });

    it("スマホのシートは「閉じる」で閉じる", async () => {
        vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
        view(theirs());
        await openMenu();
        await userEvent.click(screen.getByText("閉じる"));
        await waitFor(() => expect(screen.queryByRole("menuitem", { name: "一時停止する" })).toBeNull());
    });
});

describe("文字を隠す（モック⑦）", () => {
    const withText = () => theirs({
        texts: [{ id: "t1", text: "この景色の前では、", x: 0.5, y: 0.4, size: 1, font: "sans", color: "white", bg: "none" }],
    });

    it("押すと写真の上の文字が消え、もう一度で戻る", async () => {
        view(withText());
        expect(await screen.findByText("この景色の前では、")).toBeInTheDocument();
        await openMenu();
        await userEvent.click(screen.getByRole("menuitem", { name: "文字を隠す" }));
        await waitFor(() => expect(screen.queryByText("この景色の前では、")).toBeNull());
        await openMenu();
        await userEvent.click(screen.getByRole("menuitem", { name: "文字を出す" }));
        expect(await screen.findByText("この景色の前では、")).toBeInTheDocument();
    });

    it("キャプションだけの投稿でも効く", async () => {
        view(theirs({ caption: "夕暮れの港" }));
        expect(await screen.findByText("夕暮れの港")).toBeInTheDocument();
        await openMenu();
        await userEvent.click(screen.getByRole("menuitem", { name: "文字を隠す" }));
        await waitFor(() => expect(screen.queryByText("夕暮れの港")).toBeNull());
    });

    it("文字の無い写真には項目ごと出ない", async () => {
        view(theirs());
        await openMenu();
        expect(screen.queryByRole("menuitem", { name: /文字を/ })).toBeNull();
    });
});

describe("〇〇 をブロック（モック⑧）", () => {
    it("ブロックして、効いたらこの画面を閉じる", async () => {
        const { onClose } = view(theirs());
        await openMenu();
        await userEvent.click(screen.getByRole("menuitem", { name: /をブロックする$/ }));
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith("/users/friend/block", { method: "POST" }));
        await waitFor(() => expect(onClose, "非表示にした相手のストーリーが目の前に残る").toHaveBeenCalled());
    });

    // 失敗を成功に見せない（押したのにまた出てくる、の二度目の落胆を作らない）
    it("断られたら閉じない", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        const { onClose } = view(theirs());
        await openMenu();
        await userEvent.click(screen.getByRole("menuitem", { name: /をブロックする$/ }));
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalled());
        await new Promise((r) => setTimeout(r, 20));
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe("通報する（モック⑧）", () => {
    it("写真ページと同じ報告のダイアログを、そのストーリーの id で開く", async () => {
        view(theirs());
        await openMenu();
        await userEvent.click(screen.getByRole("menuitem", { name: "通報する" }));
        // 理由の一覧（`REPORT_REASON_LABELS`）が出る
        expect(await screen.findByText("広告、勧誘、スパム")).toBeInTheDocument();
        await userEvent.click(screen.getByText("広告、勧誘、スパム"));
        await userEvent.click(screen.getByRole("button", { name: "通報する" }));
        await waitFor(() => expect(
            mockUserFetch.mock.calls.some((c) => String(c[0]) === "/photos/s1/report"),
            "そのストーリーの id で報告していない",
        ).toBe(true));
    });
});
