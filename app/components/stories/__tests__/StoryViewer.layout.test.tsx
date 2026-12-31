import React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

/**
 * **写真の上に、名前もボタンも重ねない**（2026-12-27 の板 Story_viewer）。
 * 写真の上にあってよいのは、投稿者が置いた字と投票（作品の一部）だけ
 */
const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    publicFetch: vi.fn(async () => ({ ok: false, json: async () => ({}) })),
    readApiError: async (_r: unknown, f: string) => f,
    sessionErrorMessage: () => null,
}));

import StoryViewer from "../StoryViewer";
import type { StoryGroup } from "@/lib/stories";

const base = {
    src: "https://cdn/x/a.jpg", createdAt: "2026-12-20T10:00:00Z", expiresAt: "2099-12-21T10:00:00Z",
    location: "那智の滝", caption: "朝いちばん", song: { title: "朝の道", artist: "音楽室", previewUrl: "https://audio-ssl.itunes.apple.com/p.m4a" },
};
const view = (own: boolean, extra: Record<string, unknown> = {}) => render(
    <StoryViewer
        groups={[{ userId: own ? "me" : "u1", displayName: "旅子", items: [{ id: "s1", userId: own ? "me" : "u1", ...base, ...extra }, { id: "s2", userId: own ? "me" : "u1", ...base }] }] as unknown as StoryGroup[]}
        initialGroupIndex={0} locale="ja" isAuthenticated ownUserId="me" onSeen={() => undefined} onClose={() => undefined} onDelete={async () => true} />,
);

/** PC の幅（64rem 以上） */
const asDesktop = () => vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("64rem"), media: q, addEventListener: () => undefined, removeEventListener: () => undefined,
}));

beforeEach(() => {
    // happy-dom の画像は最初から complete（大きさ0）で「失敗」と読まれる。まだ読んでいない形にする
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ viewers: [] }) });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("写真の外に出した字とボタン", () => {
    it.each([["他人", false], ["自分", true]])("%sのストーリー: 写真の置き場所には、ボタンも名前も撮影地も入れない", (_n, own) => {
        view(own);
        const media = screen.getByTestId("story-media");
        expect(within(media).queryAllByRole("button")).toHaveLength(0);
        for (const t of ["旅子", "那智の滝", "朝いちばん"]) expect(media).not.toHaveTextContent(t);
        expect(screen.getByTestId("story-head")).toHaveTextContent("旅子");
        expect(screen.getByTestId("story-info")).toHaveTextContent("那智の滝");
        expect(screen.getByTestId("story-info")).toHaveTextContent("朝いちばん");
    });

    it("投稿者が置いた字は、写真の上のまま（作品の一部）", () => {
        view(false, { texts: [{ text: "滝の音が近い", x: 0.5, y: 0.4, size: 0.08, font: "sans", color: "white", bg: "none" }] });
        expect(screen.getByTestId("story-media")).toHaveTextContent("滝の音が近い");
    });

    it("前後へ送る面は写真の上にだけ重ね、上の帯と下の段はその上にある", () => {
        view(false);
        for (const id of ["story-head", "story-info", "story-reply"]) expect(screen.getByTestId(id).className).toMatch(/\bz-[23]0\b/);
    });
});

describe("写真を読めなかったとき", () => {
    it("何が無事かを言い、読み直すボタンと次へ進むボタンを出す", () => {
        view(false);
        fireEvent.error(document.querySelector("img.story-media-in")!);
        expect(screen.getByText("写真を読み込めませんでした")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "次のストーリーを見る" }));
        expect(screen.getByRole("progressbar").getAttribute("aria-label")).toMatch(/^2本中2本目/);
        // 最後の1本では、行き先の無い「次」を出さない
        fireEvent.error(document.querySelector("img.story-media-in")!);
        expect(screen.queryByRole("button", { name: "次のストーリーを見る" })).toBeNull();
    });
});

describe("PC の右の列", () => {
    it("リアクションは最初から出ていて、誰に送るかを言う", () => {
        asDesktop();
        view(false);
        expect(screen.getByText("旅子 さんに気持ちを送る")).toBeInTheDocument();
        expect(screen.getAllByRole("button", { name: /で反応する$/ })).toHaveLength(6);
    });

    it("反応の一覧は右の列に出る（暗い幕を敷かず、写真は見えたまま）", async () => {
        asDesktop();
        view(true);
        fireEvent.click(screen.getByLabelText("見た人の一覧を開く"));
        await waitFor(() => expect(screen.getAllByText("まだ誰も見ていません")).toHaveLength(2));
        expect(screen.queryByRole("dialog", { name: "ストーリーの反応" }), "窓を重ねている").toBeNull();
        fireEvent.click(screen.getByText("閉じる"));
        expect(screen.queryByTestId("story-insights")).toBeNull();
    });
});

describe("失敗を無言にしない", () => {
    it("「…」からブロックできなかったら、写真の下に理由を出す", async () => {
        mockUserFetch.mockImplementation(async (url: string) => (
            String(url).endsWith("/block") ? { ok: false, status: 500, json: async () => ({}) } : { ok: true, json: async () => ({}) }));
        view(false);
        fireEvent.click(screen.getByLabelText("ストーリーの操作"));
        fireEvent.click(screen.getByRole("menuitem", { name: "旅子 をブロックする" }));
        const alert = await screen.findByRole("alert");
        expect(screen.getByTestId("story-info")).toContainElement(alert);
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalled());
    });
});

describe("背の低い横置きと、フォーカスの戻り先", () => {
    it("横に倒したスマホでも、写真を左、字とボタンを右の列に並べる（積むと写真が親指ほどになる）", () => {
        view(false);
        for (const [id, col] of [["story-media", "side:col-start-1"], ["story-head", "side:col-start-2"]]) {
            expect(screen.getByTestId(id).className).toContain(col);
        }
        expect(screen.getByTestId("story-info").parentElement!.className).toContain("side:col-start-2");
        const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
        expect(css).toMatch(/@custom-variant side \{\s*@media \(min-width: 64rem\), \(min-width: 35rem\) and \(max-height: 30rem\)/);
    });

    it("PC で反応の一覧を閉じたら、押した札へフォーカスが戻る（effect が2度走っても）", async () => {
        asDesktop();
        render(<React.StrictMode><StoryViewer
            groups={[{ userId: "me", displayName: "旅子", items: [{ id: "s1", userId: "me", ...base }] }] as unknown as StoryGroup[]}
            initialGroupIndex={0} locale="ja" isAuthenticated ownUserId="me" onSeen={() => undefined} onClose={() => undefined} /></React.StrictMode>);
        const pill = screen.getByRole("button", { name: "見た人の一覧を開く" });
        pill.focus();
        // ブラウザは隠れた物にフォーカスを当てない（一覧の間、札の列は `lg:hidden`）。happy-dom は当てるので、同じ動きにする
        const focus = pill.focus.bind(pill);
        pill.focus = (o?: FocusOptions) => { if (!pill.closest(".lg\\:hidden")) focus(o); };
        fireEvent.click(pill);
        const list = screen.getByTestId("story-insights");
        fireEvent.click(within(list).getByRole("button", { name: "閉じる" }));
        await waitFor(() => expect(pill).toHaveFocus());
    });

    it("前から止めているときは、写真を押しても「再開する」が消えない", () => {
        view(false);
        fireEvent.keyDown(document, { key: " " });
        expect(screen.getByRole("button", { name: /再開する/ })).toBeInTheDocument();
        fireEvent.pointerDown(document.querySelector('[data-story-zone="right"]')!, { clientX: 10, clientY: 10 });
        expect(screen.getByRole("button", { name: /再開する/ })).toBeInTheDocument();
    });
});
