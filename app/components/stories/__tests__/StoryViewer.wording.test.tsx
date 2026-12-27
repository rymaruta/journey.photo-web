import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { StoryGroup } from "@/lib/stories";

/**
 * ストーリーの画面の言葉を iOS（`StoryViewerView`・`StoryInsightsView`）にそろえる（2026-11-30 owner
 * 「ストーリーなどの細かい機能ブラッシュアップして」）。
 *
 * - 「・」「·」で区切らない（区切りは「、」か、字の太さ・色・余白）
 * - 操作シートは iOS と同じ名前: 再開・音を消す／音を出す・文字を隠す／文字を出す・〇〇 をブロック・通報する
 * - 返信欄は「返信する」、手応えは「送りました」、見た人・リアクション
 *
 * 画面に出る文（文字・読み上げの名前・入力欄の案内）を値で確かめる。
 */

const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    publicFetch: vi.fn(),
    readApiError: async (_r: unknown, f: string) => f,
    sessionErrorMessage: () => null,
}));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import StoryViewer, { STORY_DELETE_DESCRIPTION, blockLabel, keptDeleteDescription, replyFailedMessage, replyLabel } from "../StoryViewer";

const ME = "me";
const story = (extra: Record<string, unknown> = {}) => ({
    id: "s1", src: "https://cdn/x/a.jpg", userId: "friend", mediaType: "image" as const,
    caption: "海がきれい",
    createdAt: "2026-07-04T10:00:00Z", expiresAt: "2099-07-05T10:00:00Z", ...extra,
});
const theirs = (extra: Record<string, unknown> = {}): StoryGroup[] =>
    [{ userId: "friend", displayName: "旅子", items: [story({ mediaType: "video", src: "https://cdn/x/v.mp4", ...extra })] }];
const mine = (extra: Record<string, unknown> = {}): StoryGroup[] =>
    [{ userId: ME, displayName: "自分", items: [story({ userId: ME, replyCount: 2, ...extra })] }];

const view = (groups: StoryGroup[], locale: "ja" | "en" = "ja", props: Partial<React.ComponentProps<typeof StoryViewer>> = {}) =>
    render(
        <StoryViewer groups={groups} initialGroupIndex={0} locale={locale} isAuthenticated ownUserId={ME}
            onSeen={() => { /* noop */ }} onClose={() => { /* noop */ }} {...props} />,
    );

/** 画面に出る文を全部集める（文字・aria-label・placeholder） */
const shownWords = (root: HTMLElement): string[] => {
    const out = [root.textContent ?? ""];
    root.querySelectorAll("[aria-label], [placeholder]").forEach((el) => {
        const a = el.getAttribute("aria-label");
        const p = el.getAttribute("placeholder");
        if (a) out.push(a);
        if (p) out.push(p);
    });
    return out;
};

/** iOS にそろえる前の言い方。どれも画面に残さない */
const OLD_WORDS = [
    "ミュート", "テキストを非表示", "テキストを表示", "ストーリーを報告", "このユーザーを非表示",
    "メッセージを送る", "送信しました", "送信できませんでした", "閲覧者", "閲覧 ",
    "画像を読み込めません", "ギャラリーに残す", "Hide this user", "Report story", "Send a message", "Keep in gallery",
];

beforeEach(() => {
    mockUserFetch.mockReset().mockImplementation((path: string) =>
        Promise.resolve(String(path).includes("/viewers")
            ? { ok: true, json: async () => ({ viewers: [{ userId: "u1", displayName: "旅子", at: "2026-07-04T12:00:00Z" }] }) }
            : { ok: true, json: async () => ({ items: [], count: 0 }) }));
});

describe("ストーリーの言葉: 他人のストーリー", () => {
    it("操作シートは iOS と同じ名前で並ぶ", async () => {
        view(theirs());
        await userEvent.click(await screen.findByLabelText("ストーリーの操作"));
        // ボタンは「〜する」で終える（2026-12-27 の言葉の表）
        const labels = screen.getAllByRole("menuitem").map((b) => b.textContent?.trim()).filter(Boolean);
        expect(labels).toEqual(expect.arrayContaining(["一時停止する", "旅子 をブロックする", "通報する"]));
        // 音の入り切りと文字の出し入れ（動画の既定は音なし＝「音を出す」）
        expect(screen.getByRole("menuitem", { name: /^音を(出す|消す)$/ })).toBeInTheDocument();
        expect(screen.getByRole("menuitem", { name: "文字を隠す" })).toBeInTheDocument();
    });

    it("止めたあとは「再開する」（「再生」と言わない）", async () => {
        view(theirs());
        await userEvent.click(await screen.findByLabelText("ストーリーの操作"));
        await userEvent.click(screen.getByRole("menuitem", { name: "一時停止する" }));
        expect(screen.getByRole("button", { name: /^再開する/ })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /再生/ })).toBeNull();
        // 進行バーの読み上げも「、」で続ける
        expect(screen.getByRole("progressbar").getAttribute("aria-label")).toBe("1本中1本目、止まっています");
    });

    it("返信欄は「返信する」、読み上げは「〇〇 さんに返信」", async () => {
        view(theirs());
        const input = await screen.findByLabelText("旅子 さんに返信");
        expect(input.getAttribute("placeholder")).toBe("返信する");
    });

    it("返信を送ったら「送りました」", async () => {
        view(theirs());
        await userEvent.click(await screen.findByLabelText("いいねを送る"));
        expect(await screen.findByText("送りました")).toBeInTheDocument();
    });

    it("返信を送れなかったら「返信を送れませんでした」と「もう一度送る」。打った文は残る", async () => {
        const posts: unknown[] = [];
        let fail = true;
        mockUserFetch.mockImplementation((path: string, init?: { method?: string; body?: string }) => {
            if (init?.method === "POST" && String(path).endsWith("/replies")) {
                posts.push(JSON.parse(init.body ?? "{}"));
                return Promise.resolve(fail ? { ok: false, status: 500, json: async () => ({}) } : { ok: true, json: async () => ({}) });
            }
            return Promise.resolve({ ok: true, json: async () => ({ items: [] }) });
        });
        view(theirs());
        const input = await screen.findByLabelText("旅子 さんに返信");
        await userEvent.type(input, "すてき");
        await userEvent.click(screen.getByLabelText("送信する"));
        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent("返信を送れませんでした");
        // 理由と「もう一度送る」は隣に並ぶ（押せる字は真鍮。赤は失敗の印だけ）
        const retry = screen.getByRole("button", { name: "もう一度送る" });
        expect(retry).toHaveClass("text-accent");
        // 欄のすぐ上に置く（欄より前に並ぶ）
        expect(alert.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect((input as HTMLInputElement).value).toBe("すてき");
        // もう一度送ると、同じ中身を送る。送れたら文が消えて「送りました」
        fail = false;
        await userEvent.click(retry);
        expect(await screen.findByText("送りました")).toBeInTheDocument();
        expect(posts).toEqual([{ text: "すてき" }, { text: "すてき" }]);
    });

    it("絵文字が送れなかったときも、もう一度送るで同じ絵文字を送る", async () => {
        const posts: unknown[] = [];
        mockUserFetch.mockImplementation((path: string, init?: { method?: string; body?: string }) => {
            if (init?.method === "POST" && String(path).endsWith("/replies")) posts.push(JSON.parse(init.body ?? "{}"));
            return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
        });
        view(theirs());
        await userEvent.click(await screen.findByLabelText("いいねを送る"));
        await userEvent.click(await screen.findByRole("button", { name: "もう一度送る" }));
        await screen.findByText("返信を送れませんでした");
        expect(posts).toHaveLength(2);
        expect(posts[1]).toEqual(posts[0]);
    });

    it("画面に「・」も古い言い方も出ない", async () => {
        view(theirs());
        await userEvent.click(await screen.findByLabelText("ストーリーの操作"));
        const words = shownWords(screen.getByRole("dialog", { name: "ストーリー" }));
        for (const w of words) {
            expect(w, `「・」で区切っている: ${w}`).not.toMatch(/[・·]/);
            for (const old of OLD_WORDS) expect(w, `古い言い方「${old}」が残っている`).not.toContain(old);
        }
    });

    it("英語も iOS と同じ（Block 〇〇・Report・Reply）", async () => {
        view(theirs(), "en");
        expect((await screen.findByLabelText("Reply to 旅子")).getAttribute("placeholder")).toBe("Reply");
        await userEvent.click(screen.getByLabelText("Story options"));
        for (const name of ["Block 旅子", "Report", "Hide text"]) {
            expect(screen.getByRole("menuitem", { name }), `${name} が無い`).toBeInTheDocument();
        }
        const words = shownWords(screen.getByRole("dialog", { name: "Stories" }));
        for (const w of words) expect(w, `「·」で区切っている: ${w}`).not.toMatch(/[・·]/);
    });
});

describe("ストーリーの言葉: 自分のストーリー", () => {
    it("見た人とリアクションの入口・タブの名前", async () => {
        view(mine(), "ja", { onDelete: vi.fn() });
        const viewers = await screen.findByLabelText("見た人の一覧を開く");
        await waitFor(() => expect(viewers.textContent).toBe("見た人1人"));
        expect(screen.getByLabelText(/^リアクションと返信 \d+件の一覧を開く$/).textContent).toBe("リアクションと返信2");
        await userEvent.click(viewers);
        const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
        expect(tabs).toEqual(["見た人1", "リアクションと返信2"]);
        expect(screen.getByRole("tablist").getAttribute("aria-label")).toBe("ストーリーの反応");
    });

    it("残すボタンの読み上げは「写真として残す」", async () => {
        view(mine(), "ja", { onDelete: vi.fn() });
        expect(await screen.findByRole("button", { name: "写真として残す" })).toBeInTheDocument();
    });

    it("削除の確認は、見た人とリアクションの記録が消えて文字の返信はメッセージに残ると書く", async () => {
        view(mine(), "ja", { onDelete: vi.fn() });
        await userEvent.click(await screen.findByLabelText("ストーリーの操作"));
        await userEvent.click(screen.getByRole("menuitem", { name: "ストーリーを削除する" }));
        expect(await screen.findByText("見た人とリアクションの記録が消えます。文字の返信はメッセージに残ります。元に戻せません。")).toBeInTheDocument();
    });

    it("画面に「・」も古い言い方も出ない", async () => {
        view(mine(), "ja", { onDelete: vi.fn() });
        await userEvent.click(await screen.findByLabelText("見た人の一覧を開く"));
        await screen.findByText("旅子");
        const words = shownWords(screen.getByRole("dialog", { name: "ストーリー" }));
        for (const w of words) {
            expect(w, `「・」で区切っている: ${w}`).not.toMatch(/[・·]/);
            for (const old of OLD_WORDS) expect(w, `古い言い方「${old}」が残っている`).not.toContain(old);
        }
    });
});

describe("ストーリーの言葉: 文を作る関数", () => {
    it("削除の確認の文（日本語と英語）", () => {
        expect(STORY_DELETE_DESCRIPTION.ja).toBe("見た人とリアクションの記録が消えます。文字の返信はメッセージに残ります。元に戻せません。");
        expect(STORY_DELETE_DESCRIPTION.en).toBe("Your viewers and reactions will be deleted. Text replies stay in Messages. This can't be undone.");
    });

    it("返信を送れなかったときの文（日本語と英語）", () => {
        expect(replyFailedMessage("ja")).toBe("返信を送れませんでした");
        expect(replyFailedMessage("en")).toBe("Couldn't send your reply");
    });

    it("ブロックの名前。名前が無ければ「この人をブロックする」", () => {
        expect(blockLabel("ja", "旅子")).toBe("旅子 をブロックする");
        expect(blockLabel("ja", " ")).toBe("この人をブロックする");
        expect(blockLabel("en", "Tabiko")).toBe("Block Tabiko");
        expect(blockLabel("en", undefined)).toBe("Block this person");
    });

    it("返信欄の読み上げの名前", () => {
        expect(replyLabel("ja", "旅子")).toBe("旅子 さんに返信");
        expect(replyLabel("ja", "")).toBe("このストーリーに返信");
        expect(replyLabel("en", "Tabiko")).toBe("Reply to Tabiko");
    });

    it("写真のいいねとコメントは「、」で並べる", () => {
        expect(keptDeleteDescription("ja", { likes: 3, comments: 2 })).toContain("いいね 3、コメント 2 も消えます");
        expect(keptDeleteDescription("ja", { likes: 3, comments: 2 })).not.toMatch(/[・·]/);
    });
});
