import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor, act, cleanup } from "@testing-library/react";

/**
 * **旅の一行と本棚**（2026-12-31 owner「iOSのデザインに沿って見直して」）。
 *
 * - 自分の頁: 頭の下の「N県　Nつの国と地域　N km ›」を押すと本棚の札が開く。本棚に旅の本と旅の記録が並ぶ
 * - 人の頁: 国と地域と距離の数だけ。**その人の公開写真だけ**で数え、押せない。旅の本も旅の記録も出さない
 * - **ブロックの関係なら、数も出さない**
 */
/** ビルド時の写真（最初の HTML に入る分） */
const builtPhotos = vi.hoisted(() => [] as unknown[]);
const mockUserFetch = vi.hoisted(() => vi.fn());
const mockPublicFetch = vi.hoisted(() => vi.fn());
const mockUserPublicFetch = vi.hoisted(() => vi.fn());
const mockGetCurrentSession = vi.hoisted(() => vi.fn());

// 本棚と旅の記録は後から読む部品。ここでは中身まで見るので、本物を読む（ストーリーの行は要らない）
vi.mock("next/dynamic", () => ({
    default: (load: () => Promise<{ default: React.ComponentType }>) => {
        if (!/TripBookshelf|TravelRecord|JapanLineMap/.test(String(load))) return function Stub() { return <div data-testid="dynamic-stub" />; };
        const Lazy = React.lazy(load);
        return function Loaded(props: object) { return <React.Suspense fallback={null}><Lazy {...props} /></React.Suspense>; };
    },
}));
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

let mine: unknown[] = PHOTOS;
function respond(blocked: boolean) {
    mockUserFetch.mockReset().mockImplementation(async (path: string) => {
        if (path === "/user/blocks") return { ok: true, json: async () => ({ blockedIds: blocked ? [OWNER] : [] }) };
        return { ok: true, json: async () => (path === "/user/photos?kind=all" ? mine : []) };
    });
}

beforeEach(() => {
    builtPhotos.length = 0;
    mine = PHOTOS;
    respond(false);
    mockUserPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ userId: OWNER, displayName: "旅人" }) });
    mockPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => PHOTOS });
    mockGetCurrentSession.mockReset().mockResolvedValue(null);
});

const line = () => screen.findByTestId("profile-travel-line");
const asOwner = () => mockGetCurrentSession.mockResolvedValue(session(OWNER));

describe("人の頁の旅の一行", () => {
    it("未ログインの人にも出す。公開写真だけで数え、数だけで押せない。県の数も出さない", async () => {
        render(<UserProfileClient userId={OWNER} />);
        // フォロワー限定（アメリカ）は国にも距離にも入らない。パリ → バルセロナの約 830 km だけ
        await waitFor(async () => expect((await line()).textContent).toMatch(/^2つの国と地域8\d\d km$/));
        const el = await line();
        expect(el.tagName).toBe("P");
        expect(el.closest("a, button")).toBeNull();
        expect(screen.queryByTestId("travel-record")).toBeNull();
        expect(screen.queryByTestId("trip-bookshelf")).toBeNull();
    });

    it("ブロックしている人の頁には出さない", async () => {
        respond(true);
        mockGetCurrentSession.mockResolvedValue(session(VIEWER));
        render(<UserProfileClient userId={OWNER} />);
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith("/user/blocks"));
        await waitFor(() => expect(mockPublicFetch).toHaveBeenCalled());
        await act(async () => { await Promise.resolve(); });
        await waitFor(() => expect(screen.queryByTestId("profile-travel-line")).toBeNull());
    });

    it("ビルド時の写真があれば、通信を待たずに出す（あとから足して格子を押し下げない）", () => {
        builtPhotos.push(...PHOTOS);
        mockPublicFetch.mockReturnValue(new Promise(() => {}));
        render(<UserProfileClient userId={OWNER} />);
        expect(screen.getByTestId("profile-travel-line").textContent).toContain("2つの国と地域");
    });
});

describe("自分の頁の本棚", () => {
    const openShelf = async () => {
        asOwner();
        render(<UserProfileClient userId={OWNER} />);
        fireEvent.click(await screen.findByRole("tab", { name: "本棚" }));
        return screen.findByTestId("profile-shelf-panel");
    };

    it("旅の一行は自分の写真すべてで数える。押すと本棚の札が開き、フォーカスも札へ移る", async () => {
        asOwner();
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "本棚" });
        const el = await line();
        expect(el.tagName).toBe("BUTTON");
        expect(el.getAttribute("aria-label")).toMatch(/^旅の記録、1県、3つの国と地域、12,\d{3} km。本棚を開く$/);
        expect(el.className).toContain("min-h-[44px]");
        // 行った県が真鍮の小さい日本地図
        expect([...(await within(el).findByTestId("japan-line-map")).querySelectorAll("[data-visited]")].map((p) => p.getAttribute("data-visited"))).toEqual(["tokyo"]);
        fireEvent.click(el);
        const tab = screen.getByRole("tab", { name: "本棚" });
        expect(tab.getAttribute("aria-selected")).toBe("true");
        await waitFor(() => expect(document.activeElement).toBe(tab));
        expect(screen.getByRole("tabpanel").id).toBe(tab.getAttribute("aria-controls"));
    });

    // 札が見える高さにあるときは動かさない。画面の下の方か、上の帯の裏にあるときだけ送る
    it.each([[300, 0], [700, 1], [-200, 1]])("旅の一行を押したとき、札が上から %ipx にあれば送るのは %i 回", async (top, times) => {
        asOwner();
        render(<UserProfileClient userId={OWNER} />);
        await screen.findByRole("tab", { name: "本棚" });
        const bar = screen.getByRole("tablist");
        const scroll = vi.fn();
        bar.scrollIntoView = scroll;
        bar.getBoundingClientRect = () => ({ top }) as DOMRect;
        vi.stubGlobal("innerHeight", 800);
        try {
            fireEvent.click(await line());
            await waitFor(() => expect(document.activeElement?.id).toBe("profile-tab-shelf"));
            expect(scroll).toHaveBeenCalledTimes(times);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("旅を年ごとの棚に立て、押すとその旅の一冊が開く。下に旅の記録と撮影地マップへの道", async () => {
        const panel = await openShelf();
        const shelf = await within(panel).findByTestId("trip-bookshelf");
        const books = within(shelf).getAllByTestId("shelf-book");
        expect(books.map((b) => b.getAttribute("aria-label"))).toEqual(["旅、東京、2026年4月、2枚", "旅、フランス、2024年10月、2枚"]);
        expect(books[1].getAttribute("href")).toBe(`/users/trip?id=${OWNER}&p=paris`);
        const record = await within(panel).findByTestId("travel-record");
        expect([...record.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/map"]);
        // 線は初めから見える。2区間（自分の頁は絞った写真のニューヨークも入る）
        expect(within(record).getByTestId("travel-route").querySelectorAll("[data-seg]")).toHaveLength(2);
    });

    it("日常の写真を足しても、棚の冊数も国も変わらない", async () => {
        const count = async () => { const p = await openShelf(); const r = await within(p).findByTestId("travel-record"); return [(await within(p).findByTestId("trip-bookshelf")).querySelectorAll("a").length, r.textContent]; };
        const before = await count();
        cleanup();
        mine = [...PHOTOS, ...["2023-01-01", "2023-01-02"].map((date, i) => ({ ...base, id: `d${i}`, kind: "daily", src: `https://cdn/d${i}.jpg`, date, location: "リスボン, ポルトガル", coords: { lat: 38.7, lng: -9.1 } }))];
        expect(await count()).toEqual(before);
        expect(before[0]).toBeGreaterThan(0);
    });

    it("手元の写真で棚を立てられるなら待たせず、旅の記録の数は自分の一覧が届くまで言わない", async () => {
        builtPhotos.push(...PHOTOS);
        const answer = mockUserFetch.getMockImplementation()!;
        mockUserFetch.mockImplementation((path: string) => (path === "/user/photos?kind=all" ? new Promise(() => {}) : answer(path)));
        const panel = await openShelf();
        expect(await within(panel).findByTestId("trip-bookshelf")).toBeInTheDocument();
        expect(within(panel).queryByTestId("profile-shelf-loading")).toBeNull();
        await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
        expect(within(panel).queryByTestId("travel-record")).toBeNull();
    });

    it("旅が無いときは空の棚と、写真を投稿する道", async () => {
        mine = [PHOTOS[2]];
        const panel = await openShelf();
        expect(await within(panel).findByText("まだ旅はありません")).toBeInTheDocument();
        expect((await line()).textContent).toContain("1県");
        expect(within(panel).getByRole("link", { name: "写真を投稿する" }).getAttribute("href")).toBe("/user/upload");
        expect(screen.queryByTestId("shelf-book")).toBeNull();
    });

    it("写真を読めなかった回に「まだ旅はありません」と言わない", async () => {
        mockUserFetch.mockReset().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        mockPublicFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        const panel = await openShelf();
        expect(await within(panel).findByTestId("profile-shelf-unavailable")).toBeInTheDocument();
        expect(screen.queryByTestId("trip-bookshelf")).toBeNull();
    });
});

describe("自分の頁の旅の一行: 読み込み中、失敗、0枚", () => {
    const res = (ok: boolean, body: unknown) => ({ ok, status: ok ? 200 : 500, json: async () => body });
    /** `/user/photos` だけ差し替える */
    const ownPhotos = (reply: () => unknown) => mockUserFetch.mockReset().mockImplementation(async (path: string) => (path === "/user/photos?kind=all" ? reply() : res(true, [])));
    const renderOwner = () => { asOwner(); render(<UserProfileClient userId={OWNER} />); };

    it("自分の一覧が届くまでは骨組み。ビルド時の公開分だけの数を先に言わない", async () => {
        builtPhotos.push(...PHOTOS.slice(0, 2));
        let arrive: (v: unknown) => void = () => {};
        ownPhotos(() => new Promise((r) => { arrive = r; }));
        renderOwner();
        await waitFor(async () => expect((await line()).textContent).toBe("旅の記録、読み込み中"));
        await act(async () => { arrive(res(true, PHOTOS)); });
        await waitFor(async () => expect((await line()).textContent).toMatch(/^1県3つの国と地域/));
    });

    it("読めなければそう言う。「もう一度」の間も行とフォーカスを残し、読めたら数にする", async () => {
        ownPhotos(() => res(false, {}));
        renderOwner();
        await waitFor(async () => expect((await line()).textContent).toContain("読み込めませんでした"));
        const retry = within(await line()).getByRole("button", { name: "もう一度" });
        let arrive: (v: unknown) => void = () => {};
        ownPhotos(() => new Promise((r) => { arrive = r; }));
        retry.focus();
        fireEvent.click(retry);
        await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("true"));
        expect(document.activeElement).toBe(retry);
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith("/user/photos?kind=all", expect.anything()));
        await act(async () => { arrive(res(true, PHOTOS)); });
        await waitFor(async () => expect((await line()).textContent).toMatch(/^1県/));
    });

    it("通信が切れて、ビルド時の公開分だけが残った回も、その数を自分の数として言わない", async () => {
        builtPhotos.push(...PHOTOS.slice(0, 2));
        ownPhotos(() => { throw new TypeError("offline"); });
        renderOwner();
        await waitFor(async () => expect((await line()).textContent).toContain("読み込めませんでした"));
    });

    it("写真は読めて0枚なら、プロフィールの取得が落ちていても0枚の文", async () => {
        mockUserPublicFetch.mockResolvedValue(res(false, {}));
        ownPhotos(() => res(true, []));
        renderOwner();
        await waitFor(async () => expect((await line()).textContent).toBe("投稿すると、行った県に色がつきます"));
    });

    it("人の頁では、読み込み中も失敗も行を出さない", async () => {
        mockPublicFetch.mockResolvedValue(res(false, {}));
        render(<UserProfileClient userId={OWNER} />);
        expect(screen.queryByTestId("profile-travel-line")).toBeNull();
        await screen.findByTestId("profile-posts-unavailable");
        expect(screen.queryByTestId("profile-travel-line")).toBeNull();
    });
});
