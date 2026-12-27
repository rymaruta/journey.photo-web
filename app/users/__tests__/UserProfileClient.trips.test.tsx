import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor, act } from "@testing-library/react";

/**
 * **人のページの旅の記録と旅の一冊**。2026-12-27 owner: 頭の下は1行だけにして、中身はタブ「旅」へ
 * （2026-10-21 からは頭に中身ごと出していた）。
 *
 * - 人のページにも「旅の記録」（写真をつないだ線と距離）を出す。**その人の公開写真だけ**で作り、
 *   押せない（撮影地マップは全員の写真なので、本人のページだけが押せる）
 * - 頭の下の1行を押すとタブ「旅」が開き、旅の記録と旅の棚が並ぶ。3日空くまでを1つの旅・2枚から一冊
 * - **ブロックの関係なら、どちらも出さない**
 * - 写真の格子は、スマホ（640px 未満）では端から端まで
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
const openTrips = () => fireEvent.click(screen.getByRole("tab", { name: "旅" }));

describe("人のページの旅の記録", () => {
    it("未ログインの人にも出す・公開写真だけで数える・押せない", async () => {
        await show(null);
        expect(screen.queryByTestId("travel-record"), "旅の記録の中身が頭に残っている").toBeNull();
        openTrips();
        const block = within(screen.getByRole("tabpanel", { name: "旅" })).getByTestId("travel-record");
        expect(block.querySelector("a"), "人のページで撮影地マップへのリンクになっている").toBeNull();
        // 読み上げは1回だけ（2026-10-21）: まとめた1文を読ませ、見た目の字は読ませない。
        // 名前つきの group にして中身も読ませていた頃は、同じ数と字を2回読んだ
        expect(block.getAttribute("aria-label")).toBeNull();
        const spoken = block.querySelector(".sr-only")!;
        expect(spoken.textContent).toContain("公開写真から");
        expect(spoken.textContent).not.toContain("撮影地マップを開く");
        for (const id of ["travel-distance", "travel-countries"]) {
            expect(screen.getByTestId(id).closest('[aria-hidden="true"]'), `${id} をもう一度読む`).not.toBeNull();
        }
        // 線は畳んで始める（束 1 U5）。開いてから数える
        fireEvent.click(screen.getByTestId("travel-route-toggle"));
        // フォロワー限定（アメリカ）は国に入らない
        expect(screen.getByTestId("travel-countries").textContent).toBe("2国と地域フランススペイン");
        // パリ → バルセロナの1区間（ニューヨークへの線は無い）
        expect(screen.getByTestId("travel-route").querySelectorAll("[data-seg]")).toHaveLength(1);
    });

    it("ブロックしている人のページには出さない", async () => {
        respond(true);
        await show(VIEWER);
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith("/user/blocks"));
        await act(async () => { await Promise.resolve(); });
        await waitFor(() => expect(screen.queryByTestId("profile-trips-line")).toBeNull());
        openTrips();
        expect(screen.queryByTestId("travel-record")).toBeNull();
        expect(screen.queryByTestId("trip-shelf"), "作らないだけなのに「まだ旅はありません」と言う").toBeNull();
        expect(screen.getByTestId("profile-trips-blocked").textContent).toBe("ブロックした人の旅は表示していません。");
    });
});

describe("旅の一冊", () => {
    it("頭の下は1行だけ。押すとタブ「旅」が開き、フォーカスもタブへ移る", async () => {
        await show(null);
        const line = screen.getByTestId("profile-trips-line");
        expect(line.textContent).toMatch(/^旅の記録\d+ km2の国と地域旅2冊$/);
        expect(line.getAttribute("aria-label")).toMatch(/^旅の記録、\d+ km、2の国と地域、旅2冊。タブ「旅」を開く$/);
        expect(line.className).toContain("min-h-[44px]");
        fireEvent.click(line);
        const tab = screen.getByRole("tab", { name: "旅" });
        expect(tab.getAttribute("aria-selected")).toBe("true");
        await waitFor(() => expect(document.activeElement).toBe(tab));
        const panel = screen.getByRole("tabpanel", { name: "旅" });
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
        await show(null);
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
        expect(screen.getByTestId("profile-trips-line").textContent).toContain("旅2冊");
    });

    it("旅も記録も無い人は1行を出さない。タブには空の形と「投稿を見る」", async () => {
        mockPublicFetch.mockResolvedValue({ ok: true, json: async () => [PHOTOS[2]] });
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByText("1");
        expect(screen.queryByTestId("profile-trips-line")).toBeNull();
        openTrips();
        const panel = screen.getByRole("tabpanel", { name: "旅" });
        expect(panel.textContent).toContain("まだ旅はありません");
        fireEvent.click(within(panel).getByRole("button", { name: "投稿を見る" }));
        expect(screen.getByRole("tab", { name: "投稿" }).getAttribute("aria-selected")).toBe("true");
    });

    it("写真を読めなかった回に「まだ旅はありません」と言わない", async () => {
        mockPublicFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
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
