import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor, act } from "@testing-library/react";

/**
 * **旅の記録と旅の一冊**（2026-12-31 owner「本棚は自分しか見えないようにね」「マップが他人見れるのいらないな」）。
 *
 * - 人のページに出すのは、頭の下の1行の**その人の公開写真だけで数えた距離と国の数**。押せない。旅の冊数も言わない
 * - 本人は1行を押すとタブ「本棚」が開き、旅の記録と旅の棚が並ぶ。3日空くまでを1つの旅・2枚から一冊
 * - **ブロックの関係なら、数も出さない**
 */
/** ビルド時の写真（最初の HTML に入る分） */
const builtPhotos = vi.hoisted(() => [] as unknown[]);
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
vi.mock("../../data/photos.json", () => ({ default: builtPhotos }));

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
    builtPhotos.length = 0;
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
const openTrips = () => fireEvent.click(screen.getByRole("tab", { name: "本棚" }));

describe("人のページの旅の記録", () => {
    it.each([["未ログイン", null], ["ほかの人", VIEWER]])("%s には距離と国の数だけ（押せない・旅の棚もマップも無い）", async (_, viewer) => {
        await show(viewer);
        const line = screen.getByTestId("profile-trips-line");
        // フォロワー限定（アメリカ）は数に入らない
        expect(line.textContent).toMatch(/^旅の記録\d+ km2の国と地域$/);
        expect(line.tagName).toBe("P");
        fireEvent.click(line);
        for (const id of ["travel-record", "trip-shelf", "profile-trips-panel"]) expect(screen.queryByTestId(id), id).toBeNull();
        expect(screen.queryByRole("tab")).toBeNull();
        expect(document.querySelector('a[href^="/users/trip"]')).toBeNull();
        expect(document.body.textContent).not.toMatch(/の旅|マップ/);
    });

    it("ブロックしている人のページには出さない", async () => {
        respond(true);
        await show(VIEWER);
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith("/user/blocks"));
        await act(async () => { await Promise.resolve(); });
        await waitFor(() => expect(screen.queryByTestId("profile-trips-line")).toBeNull());
    });
});

describe("本人のページの旅の一冊", () => {
    it("頭の下は1行だけ。押すとタブ「本棚」が開き、フォーカスもタブへ移る", async () => {
        await show(OWNER);
        // 本人の数は自分の写真すべて（フォロワー限定も入る）
        const line = screen.getByTestId("profile-trips-line");
        expect(line.textContent).toMatch(/^旅の記録[\d,]+ km3の国と地域旅2冊$/);
        expect(line.getAttribute("aria-label")).toMatch(/^旅の記録、[\d,]+ km、3の国と地域、旅2冊。タブ「本棚」を開く$/);
        expect(line.className).toContain("min-h-[44px]");
        fireEvent.click(line);
        const tab = screen.getByRole("tab", { name: "本棚" });
        expect(tab.getAttribute("aria-selected")).toBe("true");
        await waitFor(() => expect(document.activeElement).toBe(tab));
        const panel = screen.getByRole("tabpanel", { name: "本棚" });
        expect(panel.id).toBe(tab.getAttribute("aria-controls"));
        const shelf = within(panel).getByTestId("trip-shelf");
        // 新しい一冊が大きな表紙の札、2冊目からは行
        expect(within(shelf).getByTestId("trip-shelf-cover").textContent).toContain("東京の旅");
        const rows = within(shelf).getAllByTestId("trip-shelf-row");
        expect(rows).toHaveLength(1);
        // 題は短い形（「パリ, フランス」→「パリ」）・数字の1行
        expect(rows[0].textContent).toContain("パリの旅");
        expect(rows[0].textContent).toContain("2024.10.11〜10.122日間2枚");
        expect(rows[0].getAttribute("href")).toBe(`/users/trip?id=${OWNER}&p=paris`);
    });

    // タブが見える高さにあるときは動かさない。画面の下の方か、上の帯の裏にあるときだけ送る
    it.each([[300, 0], [700, 1], [-200, 1]])("1行を押したとき、タブが上から %ipx にあれば送るのは %i 回", async (top, times) => {
        await show(OWNER);
        const bar = screen.getByRole("tablist").parentElement!;
        const scroll = vi.fn();
        bar.scrollIntoView = scroll;
        bar.getBoundingClientRect = () => ({ top }) as DOMRect;
        vi.stubGlobal("innerHeight", 800);
        try {
            fireEvent.click(screen.getByTestId("profile-trips-line"));
            await waitFor(() => expect(document.activeElement?.id).toBe("profile-tab-trips"));
            expect(scroll).toHaveBeenCalledTimes(times);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("ビルド時の写真があれば、通信を待たずに1行を出す（あとから足して格子を押し下げない）", () => {
        builtPhotos.push(...PHOTOS);
        mockPublicFetch.mockReturnValue(new Promise(() => {}));
        render(<UserProfileClient userId={OWNER} />);
        expect(screen.getByTestId("profile-trips-line").textContent).toMatch(/^旅の記録\d+ km2の国と地域$/);
    });

    it("旅も記録も無ければ1行を出さない。タブには空の形と「写真を投稿する」", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => [PHOTOS[2]] });
        mockGetCurrentSession.mockResolvedValue(session(OWNER));
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByText("1");
        expect(screen.queryByTestId("profile-trips-line")).toBeNull();
        openTrips();
        const panel = screen.getByRole("tabpanel", { name: "本棚" });
        expect(panel.textContent).toContain("まだ旅はありません");
        expect(within(panel).getByRole("link", { name: "写真を投稿する" })).toBeInTheDocument();
    });

    it("写真を読めなかった回に「まだ旅はありません」と言わない", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        mockGetCurrentSession.mockResolvedValue(session(OWNER));
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByTestId("profile-load-error");
        openTrips();
        expect(screen.getByTestId("profile-trips-unavailable")).toBeInTheDocument();
        expect(screen.queryByTestId("trip-shelf")).toBeNull();
    });
});

describe("写真の格子", () => {
    it("3列の正方形・すき間 4px。スマホも左右の余白を残す（端から端までは敷かない）", async () => {
        await show(null);
        const grid = screen.getAllByTestId("profile-grid")[0];
        expect(grid.className.split(/\s+/)).toEqual(expect.arrayContaining(["grid-cols-3", "gap-1"]));
        expect(grid.className).not.toContain("-mx-");
        expect(grid.querySelector(".aspect-square")).not.toBeNull();
    });
});
