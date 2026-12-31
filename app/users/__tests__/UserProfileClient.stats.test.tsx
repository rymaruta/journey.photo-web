import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

/**
 * **数の3列**。投稿は `UserProfileClient`、フォロワーとフォロー中は `FollowButton` が描くので、
 * 片方だけ直すと同じ行の中で数字の大きさが割れる。
 */
const mockUserFetch = vi.hoisted(() => vi.fn());
const mockPublicFetch = vi.hoisted(() => vi.fn());
const mockUserPublicFetch = vi.hoisted(() => vi.fn());
const mockGetCurrentSession = vi.hoisted(() => vi.fn());

vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="dynamic-stub" /> }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../../lib/auth/cognito", () => {
    const getCurrentSession = mockGetCurrentSession;
    return { getCurrentSession, lookupSession: async () => ({ session: await getCurrentSession(), unreachable: false }) };
});
vi.mock("../../../lib/utils/api", async (importActual) => {
    const actual = await importActual<typeof import("../../../lib/utils/api")>();
    return {
        ...actual,
        publicFetch: (...a: unknown[]) => mockPublicFetch(...a),
        userFetch: (...a: unknown[]) => mockUserFetch(...a),
        userPublicFetch: (...a: unknown[]) => mockUserPublicFetch(...a),
    };
});
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../data/photos.json", () => ({ default: [] }));

import UserProfileClient from "../UserProfileClient";

const OWNER = "44444444-4444-4444-8444-444444444444";
const session = (sub: string) => ({ getIdToken: () => ({ payload: { sub } }) });

const GEO = [
    { id: "tokyo", userId: OWNER, src: "https://cdn/t.jpg", title: "東京", category: "travel", tags: [],
        date: "2024-11-01", createdAt: "2026-01-01T00:00:00.000Z", published: true, coords: { lat: 35.68, lng: 139.77 },
        location: "東京, 日本" },
    { id: "osaka", userId: OWNER, src: "https://cdn/o.jpg", title: "大阪", category: "travel", tags: [],
        date: "2024-11-02", createdAt: "2026-01-02T00:00:00.000Z", published: true, coords: { lat: 34.69, lng: 135.50 },
        location: "大阪" },
];

beforeEach(() => {
    // 本人のときは自分の一覧（`userFetch`）から、他人のときは公開一覧
    // （`publicFetch`）から写真が来る。距離はどちらの経路でも出る
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => GEO });
    mockUserPublicFetch.mockReset().mockResolvedValue({
        ok: true, json: async () => ({ userId: OWNER, displayName: "旅人" }),
    });
    mockPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => GEO });
    mockGetCurrentSession.mockReset().mockResolvedValue(null);
});

async function show(viewer: string | null) {
    if (viewer) mockGetCurrentSession.mockResolvedValue(session(viewer));
    render(<UserProfileClient userId={OWNER} />);
    // 写真が届いたことを数字の行で待つ（「…」のあいだは数えていない）
    await screen.findByText("2");
}

// **線の引き方もモックに合わせた。** 数字の行は「下に1本」だけで上には無い。
// 元に戻す変異が、字の大きさのテストでは素通りする
describe("線の引き方", () => {
    it("スマホの数字の行の上に線を引かない（PC は左の列の区切りだけ）", async () => {
        await show(OWNER);
        const row = screen.getByTestId("profile-stats");
        expect(row.className, "上にも線が戻っている").not.toMatch(/(^| )border-(y|t)/);
    });
});

describe("数字の行の字の大きさ", () => {
    /** ラベルと、その直前の数字の字の大きさのクラス */
    const sizesOf = (label: string) => {
        const lab = within(screen.getByTestId("profile-stats")).getByText(label);
        const size = (e: Element | null) => e?.className.split(/\s+/).find((c) => /^text-(xs|sm|base|lg|xl)$/.test(c));
        return { label: size(lab), number: size(lab.previousElementSibling) };
    };

    // **2つのファイルが同じ数字を持たないように `statCellStyle.ts` から読む。**
    // 片方だけ直すと、同じ行の中で「182」と「386」の大きさが違って見える
    it("投稿とフォロワーが同じ大きさ（別のファイルが描いている）", async () => {
        await show(OWNER);

        const posts = sizesOf("投稿");
        const followers = sizesOf("フォロワー");
        expect(followers, "同じ行なのに字の大きさが割れている").toEqual(posts);
        expect(posts).toEqual({ label: "text-xs", number: "text-lg" });
    });
});
