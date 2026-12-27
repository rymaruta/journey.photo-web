import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { StoryGroup } from "@/lib/stories";

/**
 * アーカイブのために足した2つ:
 *   - `initialItemIndex`: 押した1枚から開く（先頭からしか始められないと、
 *     30枚目を見るのに29回送る）
 *   - 「アーカイブに自動保存」の投稿にも「残す」を出す（2026-11-11。前は実体を共有して
 *     写真を消すとアーカイブごと消えるので出さなかった。今はサーバーが画像を写して切り離す）
 */

const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    publicFetch: vi.fn(),
    userPublicFetch: vi.fn(async () => ({ ok: true, json: async () => ({ followers: 0, following: 0 }) })),
    readApiError: async (_res: unknown, fallback: string) => fallback,
    sessionErrorMessage: () => null,
}));

import StoryViewer from "../StoryViewer";

const own = (extra: Record<string, unknown> = {}): StoryGroup[] => [{
    userId: "me",
    displayName: "自分",
    items: [
        { id: "s1", src: "https://cdn/x/a.jpg", userId: "me", createdAt: "2026-07-04T10:00:00Z", expiresAt: "2099-07-05T10:00:00Z", ...extra },
        { id: "s2", src: "https://cdn/x/b.jpg", userId: "me", createdAt: "2026-07-04T11:00:00Z", expiresAt: "2099-07-05T11:00:00Z", ...extra },
        { id: "s3", src: "https://cdn/x/c.jpg", userId: "me", createdAt: "2026-07-04T12:00:00Z", expiresAt: "2099-07-05T12:00:00Z", ...extra },
    ],
}];

const view = (groups: StoryGroup[], initialItemIndex?: number) => {
    const r = render(
        <StoryViewer
            groups={groups}
            initialGroupIndex={0}
            initialItemIndex={initialItemIndex}
            locale="ja"
            isAuthenticated
            ownUserId="me"
            onSeen={() => { /* noop */ }}
            onClose={() => { /* noop */ }}
        />,
    );
    const el = document.querySelector("img.story-media-in, video.story-media-in");
    if (el) fireEvent.load(el);
    return r;
};
const shownSrc = () => document.querySelector("img.story-media-in, video.story-media-in")?.getAttribute("src") ?? "";

beforeEach(() => {
    // 閲覧者の取得など。中身は見ない
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ viewers: [], count: 0 }) });
});

describe("StoryViewer: initialItemIndex", () => {
    it("省略時は先頭から", () => {
        view(own());
        expect(shownSrc()).toContain("a.jpg");
    });

    it("指定した1枚から開く", () => {
        view(own(), 2);
        expect(shownSrc()).toContain("c.jpg");
    });
});

describe("StoryViewer: アーカイブ（archivedAt あり）では閲覧者を引かず、ボタンも出さない", () => {
    // サーバーは期限切れに必ず 0 人を返す。押しても何も無いボタンと、
    // 1枚ごとに1本増える往復を置かない
    it("archivedAt が在れば /viewers を取りにいかず、ボタンも無い", async () => {
        view(own({ archive: true, archivedAt: "2026-07-05T10:00:00Z" }));
        await new Promise((r) => setTimeout(r, 20));
        expect(mockUserFetch.mock.calls.some((c) => String(c[0]).includes("/viewers")), "閲覧者を取りにいっている").toBe(false);
        expect(screen.queryByLabelText("見た人の一覧を開く"), "0人のボタンを出している").toBeNull();
    });

    it("生きている自分のストーリーでは今までどおり取りにいく", async () => {
        view(own());
        await new Promise((r) => setTimeout(r, 20));
        expect(mockUserFetch.mock.calls.some((c) => String(c[0]).includes("/viewers"))).toBe(true);
        expect(screen.getByLabelText("見た人の一覧を開く")).toBeTruthy();
    });
});

describe("StoryViewer: アーカイブ（ハイライトから開いた他人のストーリー）では閲覧を記録しない", () => {
    const theirs = (extra: Record<string, unknown> = {}): StoryGroup[] => [{
        userId: "them",
        displayName: "相手",
        items: [{ id: "t1", src: "https://cdn/x/t.jpg", userId: "them", createdAt: "2026-07-04T10:00:00Z", expiresAt: "2099-07-05T10:00:00Z", ...extra }],
    }];
    const viewPosts = () => mockUserFetch.mock.calls.filter((c) => String(c[0]).endsWith("/view"));

    // 期限の切れたストーリーはサーバーが 404 で記録を断る。1枚ごとに断られるだけの往復を増やさない
    it("archivedAt が在れば /view を送らない", async () => {
        view(theirs({ archive: true, archivedAt: "2026-07-05T10:00:00Z", allowReplies: false }));
        await new Promise((r) => setTimeout(r, 20));
        expect(viewPosts(), "期限切れの閲覧を記録しにいっている").toHaveLength(0);
    });

    it("生きている他人のストーリーでは今までどおり送る", async () => {
        view(theirs());
        await new Promise((r) => setTimeout(r, 20));
        expect(viewPosts()).toHaveLength(1);
    });
});

describe("StoryViewer: 「アーカイブに自動保存」の投稿にも「残す」を出す（2026-11-11）", () => {
    // 前は出さなかった（共有した実体を写真の削除がアーカイブごと消すため・サーバーも 409）。
    // 今はサーバーが画像を写して切り離す（`api-user/src/storyKeptMedia.ts`）
    it("印のある自分の写真にも出る", () => {
        view(own({ archive: true }));
        expect(screen.getByRole("button", { name: "写真として残す" }), "自分用に残すストーリーを写真にできない").toBeTruthy();
    });

    it("印の無い自分の写真には今までどおり出る", () => {
        view(own());
        expect(screen.getByRole("button", { name: "写真として残す" })).toBeTruthy();
    });
});
