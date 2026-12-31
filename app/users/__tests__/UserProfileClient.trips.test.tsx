import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor, act } from "@testing-library/react";

/**
 * **旅の記録と旅の一冊**（2026-12-31 owner「本棚は自分しか見えないようにね」「マップが他人見れるのいらないな」）。
 *
 * - 人のページに出すのは**その人の公開写真だけで数えた距離と国の数**。国の名前・線・リンク・旅の棚は無い
 * - 本人のページには「旅の一冊」の札と、旅の棚。3日空くまでを1つの旅・2枚から一冊
 * - **ブロックの関係なら、数も出さない**
 * - 写真の格子は、スマホ（640px 未満）では端から端まで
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
const VIEWER = "55555555-5555-4555-8555-555555555555";
const session = (sub: string) => ({ getIdToken: () => ({ payload: { sub } }) });
const base = { userId: OWNER, category: "travel", tags: [], published: true };

/** パリ → バルセロナ（2日・約 830km）と、離れた日の東京・大阪（2日）。フォロワー限定は数えない */
const PHOTOS = [
    { ...base, id: "paris", src: "https://cdn/p.jpg", date: "2024-10-11", location: "パリ, フランス", coords: { lat: 48.86, lng: 2.35 }, createdAt: "2025-01-01T00:00:00Z" },
    { ...base, id: "bcn", src: "https://cdn/b.jpg", date: "2024-10-12", location: "バルセロナ, スペイン", coords: { lat: 41.39, lng: 2.17 }, createdAt: "2025-01-02T00:00:00Z" },
    { ...base, id: "tokyo", src: "https://cdn/t.jpg", date: "2026-04-29", location: "東京", createdAt: "2026-05-01T00:00:00Z" },
    { ...base, id: "osaka", src: "https://cdn/o.jpg", date: "2026-04-30", location: "東京", createdAt: "2026-05-02T00:00:00Z" },
    // 公開の口は絞った写真を返さないが、来ても数えない（見る人で数が変わらない）
    { ...base, id: "secret", src: "https://cdn/s.jpg", date: "2024-10-12", location: "ニューヨーク, アメリカ", coords: { lat: 40.71, lng: -74.0 }, audience: "followers" },
];

function respond(blocked: boolean) {
    mockUserFetch.mockReset().mockImplementation(async (path: string) => {
        if (path === "/user/blocks") return { ok: true, json: async () => ({ blockedIds: blocked ? [OWNER] : [] }) };
        if (path === "/user/photos?kind=all") return { ok: true, json: async () => PHOTOS };
        return { ok: true, json: async () => [] };
    });
}

beforeEach(() => {
    respond(false);
    mockUserPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ userId: OWNER, displayName: "旅人" }) });
    mockPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => PHOTOS });
    mockGetCurrentSession.mockReset().mockResolvedValue(null);
});

async function show(viewer: string | null) {
    if (viewer) mockGetCurrentSession.mockResolvedValue(session(viewer));
    render(<UserProfileClient userId={OWNER} />);
    await screen.findByText("5"); // 写真が届いた（投稿 5）
}

describe("人のページの旅の記録", () => {
    it.each([["未ログイン", null], ["ほかの人", VIEWER]])("%s には数だけ出す（国の名前・年・線・リンクは無い）", async (_, viewer) => {
        await show(viewer);
        const block = await screen.findByTestId("travel-record");
        expect(block.querySelector("a, button")).toBeNull();
        expect(block.querySelector(".sr-only")!.textContent)
            .toMatch(/^旅の記録（公開写真から）。旅した距離 \d+ キロメートル、.+。訪れた国と地域 2$/);
        // フォロワー限定（アメリカ）は数に入らない
        expect(screen.getByTestId("travel-countries").textContent).toBe("2国と地域");
        expect(block.textContent).not.toMatch(/フランス|スペイン|年から/);
    });

    it.each([["未ログイン", null], ["ほかの人", VIEWER]])("%s には旅の一冊・旅の棚・マップを出さない", async (_, viewer) => {
        await show(viewer);
        await screen.findByTestId("travel-record");
        expect(screen.queryByTestId("profile-trips")).toBeNull();
        expect(screen.queryByTestId("trip-shelf")).toBeNull();
        expect(screen.queryByRole("tab")).toBeNull();
        expect(document.querySelector('a[href^="/users/trip"]')).toBeNull();
        expect(document.body.textContent).not.toMatch(/の旅|マップ/);
    });

    it("ブロックしている人のページには出さない", async () => {
        respond(true);
        await show(VIEWER);
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith("/user/blocks"));
        await act(async () => { await Promise.resolve(); });
        await waitFor(() => expect(screen.queryByTestId("travel-record")).toBeNull());
    });
});

describe("本人のページの旅の一冊", () => {
    it("見出しに一番新しい一冊の札と「すべての旅 2冊」・押すと旅の棚", async () => {
        await show(OWNER);
        const line = await screen.findByTestId("profile-trips");
        const card = within(line).getByTestId("profile-trip");
        expect(card.getAttribute("href")).toBe(`/users/trip?id=${OWNER}&p=tokyo`);
        expect(card.textContent).toContain("東京の旅");
        expect(card.textContent).toContain("2日間2枚");
        expect(card.querySelector(".font-serif")!.textContent, "題は明朝 18").toBe("東京の旅");
        expect(line.querySelector("h2")!.textContent).toBe("旅");
        fireEvent.click(within(line).getByTestId("profile-trips-all"));
        const panel = screen.getByRole("tabpanel", { name: "本棚" });
        const shelf = within(panel).getByTestId("trip-shelf");
        // 新しい一冊が大きな表紙の札、2冊目からは行
        expect(within(shelf).getByTestId("trip-shelf-cover").textContent).toContain("東京の旅");
        const rows = within(shelf).getAllByTestId("trip-shelf-row");
        expect(rows).toHaveLength(1);
        // 題は短い形（「パリ, フランス」→「パリ」）・数字の1行
        expect(rows[0].textContent).toContain("パリの旅");
        expect(rows[0].textContent).toContain("2024.10.11 — 10.122日間2枚");
        expect(rows[0].getAttribute("href")).toBe(`/users/trip?id=${OWNER}&p=paris`);
    });

    it("一冊も無ければ旅の行を出さない", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => [PHOTOS[0], PHOTOS[2]] });
        mockGetCurrentSession.mockResolvedValue(session(OWNER));
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByText("2");
        expect(screen.queryByTestId("profile-trips")).toBeNull();
    });
});

describe("写真の格子", () => {
    it("スマホでは端から端まで（外枠の左右を打ち消す）・PC は今まで", async () => {
        await show(null);
        const grid = screen.getByTestId("profile-grid");
        expect(grid.className).toContain("-mx-4");
        expect(grid.className).toContain("sm:mx-0");
    });
});
