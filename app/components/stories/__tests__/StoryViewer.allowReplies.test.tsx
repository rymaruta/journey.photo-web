import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { StoryGroup } from "@/lib/stories";

/**
 * 投稿者が「返信を許可」を切ったストーリー。
 *
 * **押せない入口を出さない。** 断るのはサーバー（`postStoryReply` が 403）で、
 * ここは帯ごと出さないだけ——画面だけで隠すと直接叩く経路が素通りになるし、
 * 逆にサーバーだけだと「送ったのに弾かれる」が毎回起きる。
 *
 * **無い＝受ける。** この列が生まれる前の投稿が黙って返信を失わないこと
 * まで見る（そこを逆にすると、既にあるストーリー全部の帯が消える）。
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

const groups = (allowReplies?: boolean): StoryGroup[] => [{
    userId: "friend",
    displayName: "友人",
    items: [{
        id: "s1", src: "https://cdn/x/a.jpg", userId: "friend",
        createdAt: "2026-07-04T10:00:00Z", expiresAt: "2099-07-05T10:00:00Z",
        ...(allowReplies === undefined ? {} : { allowReplies }),
    }],
}];

const view = (allowReplies?: boolean) => {
    const r = render(
        <StoryViewer
            groups={groups(allowReplies)}
            initialGroupIndex={0}
            locale="ja"
            isAuthenticated
            ownUserId="me"
            onSeen={() => { /* noop */ }}
            onClose={() => { /* noop */ }}
        />,
    );
    // jsdom は画像を読まないので、読み終わりを模さないと開いた直後で凍る
    const el = document.querySelector("img.story-media-in, video.story-media-in");
    if (el) fireEvent.load(el);
    return r;
};

beforeEach(() => {
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({}) });
});

describe("StoryViewer: 返信を許可", () => {
    it("切ってあるストーリーには返信の帯を出さない", () => {
        view(false);
        expect(screen.queryByLabelText(/さんに返信$/), "入力欄が出ている").toBeNull();
        expect(screen.queryByLabelText("いいねを送る"), "♡ が出ている").toBeNull();
    });

    it("`allowReplies` を持たない投稿は今までどおり返信できる", () => {
        view(undefined);
        expect(screen.getByLabelText(/さんに返信$/)).toBeTruthy();
        expect(screen.getByLabelText("いいねを送る")).toBeTruthy();
    });

    it("true を明示した投稿も返信できる", () => {
        view(true);
        expect(screen.getByLabelText(/さんに返信$/)).toBeTruthy();
    });

    /**
     * **画面の下に、何も受けない帯を作らない**（2026-12-27 の板で、押す面は画面いっぱいになった。
     * 返信の欄や撮影地は面の上に重ねるので、前のように下を 88px 空けない）
     */
    it.each([[false], [true]])("押す面は画面の上から下まで（返信を受ける=%s）", (allow) => {
        view(allow);
        const zones = document.querySelectorAll<HTMLElement>("[data-story-zone]");
        expect(zones.length, "押す面を見つけられない（形が変わった？）").toBe(2);
        for (const z of zones) {
            expect(z.className, "上下に何も受けない帯が残っている").toContain("inset-y-0");
            expect(z.className).toContain("z-10");
        }
    });

    it("返信の欄は押す面より上にある（欄を押して次へ送られない）", () => {
        view(true);
        expect(screen.getByTestId("story-reply").className).toContain("z-20");
    });
});
