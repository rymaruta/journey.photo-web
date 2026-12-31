import React from "react";
import Link from "next/link";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";

/**
 * **ホームの作り替え**（札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」）。
 *
 * 描いた結果で確かめる:
 *   - ログインの前とあとで出る物（前: 見出しと一言・アプリへの1行・みんなの写真・場所の札・季節・ほかの探し方・格子・写真から探す・登録の札。
 *     あと: タブ「フォロー中」「おすすめ」・フォロー中で開く・PC の柱に自分と投稿とメッセージ）
 *   - タブの既定（フォロー中）と URL の指定の尊重
 *   - 状態（読み込み中の骨組み・圏外の帯と「もう一度読み込む」・新着が少ない）
 *   - 日本地図（県のリンク）は畳んでも HTML に残る。写真のリンクの数は減らない
 */
const authState = vi.hoisted(() => ({ current: { isAuthenticated: false, userId: null as string | null, loading: false } }));
vi.mock("../auth/context", () => ({ useAuth: () => authState.current }));
vi.mock("../i18n/context", () => ({
    useLocale: () => ({ locale: "ja", labels: { category: { all: "すべて", names: {} }, site: { title: "みんなの旅の写真", subtitle: ["旅先の写真を見て、行きたい観光スポットを探せます。"] } } }),
}));
vi.mock("../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../components/FilterBar", () => ({ default: () => <div data-testid="filter-bar" /> }));
vi.mock("../components/GalleryModal", () => ({ default: () => null }));
vi.mock("../components/SearchParamWatcher", () => ({ default: () => null }));
vi.mock("../components/TimelineFeed", () => ({ default: () => <div data-testid="timeline-feed" /> }));
vi.mock("../components/stories/StoriesBar", () => ({ default: () => <div data-testid="stories-bar" /> }));
vi.mock("../components/DiscoverRail", () => ({ default: () => <Link href="/category">カテゴリ</Link> }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../components/HomeMosaic", () => ({
    MOSAIC_PAGE_GRID: "", MOSAIC_PAGE_BIG: "",
    default: (p: { photos: { id: string }[] }) => <ol data-testid="mosaic">{p.photos.map((ph) => <li key={ph.id}><a href={`/photo/${ph.id}`} data-photo-id={ph.id}>{ph.id}</a></li>)}</ol>,
    HomeTile: (p: { photo: { id: string } }) => <a href={`/photo/${p.photo.id}`} data-testid="picks-big" data-photo-id={p.photo.id}>{p.photo.id}</a>,
}));
const followSpy = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../../lib/hooks/useFollow", () => ({
    useFollow: () => (followSpy.calls++, { followers: 41, following: 3, countsKnown: true, isFollowing: false, pending: false, resolved: true, toggle: vi.fn() }),
    fetchFollowingSet: () => Promise.resolve(new Set()),
    subscribeFollowingSet: () => () => {},
}));
const api = vi.hoisted(() => ({ calls: [] as string[], dmFail: false }));
vi.mock("@/lib/utils/api", async (orig) => {
    const real = await orig<typeof import("@/lib/utils/api")>();
    const handle = async (path: string) => {
        api.calls.push(path);
        if (path === "/dm" && api.dmFail) return new Response("{}", { status: 500 });
        const body = path === "/dm"
            ? { unread: 1, items: [{ id: "c1", name: "京都の秋", excerpt: "おすすめのお店は？", unread: 1, state: "accepted" }] }
            : path === "/user/spots" ? { slugs: [] } : {};
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    };
    return { ...real, userFetch: vi.fn(handle), userPublicFetch: vi.fn(handle) };
});

const photosState = vi.hoisted(() => ({ current: { photos: [] as unknown[], loaded: true, failed: false, retry: () => {} } }));
vi.mock("../../lib/hooks/usePhotos", () => ({ usePhotos: () => photosState.current }));

const { resetDmInbox } = await import("../../lib/hooks/useDmInbox");
const GalleryPageClient = (await import("../GalleryPageClient")).default;
const { homePlaceCards } = await import("../../lib/data/homePlaceTiles");

const photo = (n: number) => ({
    id: `p${n}`, src: `https://cdn/p${n}.jpg`, userId: n % 2 ? "u1" : "me", displayName: n % 2 ? "旅人A" : "自分",
    title: `題${n}`, createdAt: `2026-11-${String(10 + n).padStart(2, "0")}T10:00:00Z`, location: "京都",
});
const PHOTOS = Array.from({ length: 12 }, (_, i) => photo(i + 1));
const CARDS = homePlaceCards([["hokkaido", 75], ["kyoto", 93], ["okinawa", 76], ["tokyo", 89], ["nagano", 78], ["ishikawa", 50]]);
const SEASONAL = {
    season: "winter" as const, href: "/spots/season/winter", total: 30,
    spots: [{ slug: "kenrokuen", name: "兼六園", region: "石川県 金沢市", src: "/images/spots/kenrokuen.jpg", alt: "兼六園", credit: { author: "663highland", license: "CC BY 2.5" } }],
};
const MAP = (
    <div data-testid="japan-map">
        <Link href="/spots/area/hokkaido">北海道</Link>
        <Link href="/spots/area/okinawa">沖縄県</Link>
    </div>
);
/** PC の幅にする（jsdom は `matchMedia` を持たない＝スマホの形） */
function setWide(wide: boolean) {
    const mq = { matches: wide, addEventListener: () => {}, removeEventListener: () => {} };
    if (wide) Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: () => mq });
    else delete (window as { matchMedia?: unknown }).matchMedia;
}
const Home = () => <GalleryPageClient seasonalSpots={SEASONAL} entryMap={MAP} placeCards={CARDS} />;

beforeEach(() => {
    authState.current = { isAuthenticated: false, userId: null, loading: false };
    photosState.current = { photos: PHOTOS, loaded: true, failed: false, retry: vi.fn() };
    api.calls.length = 0;
    followSpy.calls = 0;
    resetDmInbox();
    setWide(false);
    window.history.replaceState(null, "", "/");
});

describe("ログインしていない人のホーム", () => {
    it("見出し（h1 は変えない）と一言、その下にアプリへの1行。「新規登録」は上の帯と登録の札だけに置く（2026-12-26）", () => {
        render(<Home />);
        const h1 = screen.getByRole("heading", { level: 1 });
        expect(h1.textContent).toBe("みんなの旅の写真");
        expect(h1.closest(".sr-only")).toBeNull();
        expect(screen.getByText("旅先の写真を見て、行きたい観光スポットを探せます。")).toBeTruthy();
        expect(screen.queryByTestId("home-cta-signup")).toBeNull();
        expect(screen.getByTestId("home-cta").textContent).toContain("iPhone のアプリでも見られます");
        const app = screen.getByTestId("home-cta-app");
        expect(app.textContent).toBe("アプリで開く");
        expect(app.className).toContain("min-h-[44px]");
        // 見出しは HTML に1つだけ
        expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    });

    it("上から: アプリへの1行 → みんなの写真（5枚）→ 季節 → 登録の札 → 場所の札 → ほかの探し方 → ほかの新しい写真", () => {
        render(<Home />);
        const order = ["home-cta", "home-latest", "home-season-spots", "signup-benefits", "home-places", "home-more-rows", "home-more-photos"]
            .map((id) => screen.getByTestId(id));
        for (let i = 1; i < order.length; i++) {
            expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING, `${i} 番目の順`).toBeTruthy();
        }
        expect(within(screen.getByTestId("home-latest")).getAllByRole("listitem")).toHaveLength(5);
        // タブは無い（ログインしている人だけ）
        expect(screen.queryByRole("tablist")).toBeNull();
        // 上段の札とアプリの札は無くなった
        expect(screen.queryByTestId("home-top-cards")).toBeNull();
        expect(screen.queryByTestId("app-install-card")).toBeNull();
    });

    it("場所の札は6県。押すと県の観光スポットの一覧（1回）、「すべての県」は観光スポットの頁", () => {
        render(<Home />);
        const places = screen.getByTestId("home-places");
        const tiles = within(places).getAllByTestId("home-place-tile");
        expect(tiles.map((t) => t.getAttribute("href"))).toEqual([
            "/spots/area/hokkaido", "/spots/area/kyoto", "/spots/area/okinawa", "/spots/area/tokyo", "/spots/area/nagano", "/spots/area/ishikawa",
        ]);
        expect(tiles[0].getAttribute("aria-label")).toBe("北海道 観光スポット 75か所");
        // 画像はサイトの中の縮小版（Wikimedia へ直にリンクしない）
        for (const t of tiles) expect(t.querySelector("img")!.getAttribute("src")).toMatch(/^\/images\/home-places\/[a-z]+\.jpg$/);
        expect(within(places).getByRole("link", { name: /すべての県/ }).getAttribute("href")).toBe("/spots");
        // 作者とライセンスを出す（CC BY の条件）
        const credits = within(places).getByTestId("home-places-credits");
        expect(credits.textContent).toContain("Captain76");
        expect(credits.textContent).toContain("CC BY-SA 3.0");
    });

    it("登録するとできること（4つと、新規登録する、ログインする。写真の頁の札・ほかのお願いと同じ言葉）", () => {
        render(<Home />);
        const card = screen.getByTestId("signup-benefits");
        expect(within(card).getByRole("heading").textContent).toBe("登録するとできること");
        expect(within(card).getAllByRole("listitem")).toHaveLength(4);
        expect(within(card).getByRole("link", { name: "新規登録する" }).getAttribute("href")).toMatch(/^\/signup/);
        expect(within(card).getByRole("link", { name: "ログインする" }).getAttribute("href")).toMatch(/^\/login/);
    });

    it("写真のリンクは全部 HTML に出す（ひと回りの5枚＋格子の残り＝全部）", () => {
        render(<Home />);
        const ids = new Set(Array.from(document.querySelectorAll("a[data-photo-id]")).map((a) => a.getAttribute("data-photo-id")));
        expect(ids.size).toBe(PHOTOS.length);
        expect(within(screen.getByTestId("home-photo-grid")).getAllByRole("link")).toHaveLength(PHOTOS.length - 5);
    });

    it("日本地図は下の行に畳むが、県のリンクは HTML に残る。スワイプとお題も1行", () => {
        render(<Home />);
        const details = screen.getByTestId("home-map-details") as HTMLDetailsElement;
        expect(details.open).toBe(false);
        expect(within(details).getByRole("link", { name: "北海道", hidden: true }).getAttribute("href")).toBe("/spots/area/hokkaido");
        expect(within(details).getByText("日本地図から探す")).toBeTruthy();
        expect(screen.getByTestId("home-swipe-row").getAttribute("href")).toBe("/swipe");
        expect(screen.getByTestId("home-swipe-row").textContent).toContain("スワイプで探す");
        // 中黒で区切らない
        expect(screen.getByTestId("home-more-rows").textContent).not.toMatch(/[・·]/);
    });

    it("県の頁から地図へ戻って来た（`#pref=`）ときは地図を開いて出す", () => {
        window.history.replaceState(null, "", "/#pref=hokkaido");
        render(<Home />);
        expect((screen.getByTestId("home-map-details") as HTMLDetailsElement).open).toBe(true);
    });

    it("PC も右の柱を持たず1列（2026-12-26）。同じ節を2度描かず、集約ページへの入口は幅によらず出す", () => {
        const { container } = render(<Home />);
        expect(container.querySelector("aside")).toBeNull();
        expect(screen.getAllByTestId("home-places")).toHaveLength(1);
        expect(screen.getAllByTestId("home-season-spots")).toHaveLength(1);
        // 集約ページへの入口はホームから消さない（検索の入口）
        expect(screen.getByRole("link", { name: "カテゴリ" })).toBeTruthy();
    });

    it("?scope=featured で来ても「新着 みんなの写真」は新しい順（見出しと並びをずらさない）", async () => {
        photosState.current = { photos: [{ ...PHOTOS[0], likes: 99 }, ...PHOTOS.slice(1)], loaded: true, failed: false, retry: vi.fn() };
        window.history.replaceState(null, "", "/?scope=featured");
        render(<Home />);
        const ids = () => within(screen.getByTestId("home-latest")).getAllByRole("link").map((a) => a.getAttribute("data-photo-id"));
        await waitFor(() => expect(ids()[0], "おすすめの順（いいねの多い順）のまま").toBe("p12"));
        expect(ids()).not.toContain("p1");
        expect(ids()).toEqual(["p12", "p11", "p10", "p9", "p8"]);
    });

    it("古い共有リンクの ?scope=following で来ても、みんなの写真を出す", async () => {
        window.history.replaceState(null, "", "/?scope=following");
        render(<Home />);
        await waitFor(() => expect(within(screen.getByTestId("home-latest")).getAllByRole("listitem")).toHaveLength(5));
    });
});

describe("ログインの前のホームの状態", () => {
    it("読み込み中は写真のひと回りの骨組み（高さを先に取る）", () => {
        photosState.current = { photos: [], loaded: false, failed: false, retry: vi.fn() };
        render(<Home />);
        const sk = screen.getByTestId("home-mosaic-skeleton");
        // 大きい1枚と、2枚の段が2つ（どれも 4:3）と、字の線（写真が来た瞬間に下の物が動かないように、同じ並びで）
        expect([...sk.querySelectorAll<HTMLElement>("[style*=aspect-ratio]")].filter((e) => /^4 ?\/ ?3$/.test(e.style.aspectRatio))).toHaveLength(5);
        expect(sk.children).toHaveLength(3);
    });

    it("圏外（一覧が取れない）ときは帯を出し、前に見た写真はそのまま。「もう一度読み込む」で取り直す", () => {
        const retry = vi.fn();
        photosState.current = { photos: PHOTOS, loaded: false, failed: true, retry };
        render(<Home />);
        const band = screen.getByTestId("home-offline");
        expect(band.textContent).toContain("前に見た写真だけを出しています");
        fireEvent.click(within(band).getByRole("button", { name: "もう一度読み込む" }));
        expect(retry).toHaveBeenCalledTimes(1);
        expect(within(screen.getByTestId("home-latest")).getAllByRole("listitem")).toHaveLength(5);
    });

    it("控えも無く取れなかったら、三角と「もう一度読み込む」", () => {
        const retry = vi.fn();
        photosState.current = { photos: [], loaded: false, failed: true, retry };
        render(<Home />);
        fireEvent.click(within(screen.getByTestId("home-error")).getByRole("button", { name: "もう一度読み込む" }));
        expect(retry).toHaveBeenCalled();
    });

    it("新着が少ないときは「今はこの N 枚です」と言い、格子は出さない", () => {
        photosState.current = { photos: PHOTOS.slice(0, 2), loaded: true, failed: false, retry: vi.fn() };
        render(<Home />);
        expect(screen.getByTestId("home-few").querySelector("p")!.textContent).toBe("新しい写真は、今はこの2枚です。観光スポットの写真も見られます。");
        // 文で勧めている先へ、その場で行けるようにする
        expect(within(screen.getByTestId("home-few")).getByRole("link", { name: "撮影地を地図で探す" }).getAttribute("href")).toBe("/map");
        expect(screen.queryByTestId("home-more-photos")).toBeNull();
    });
});

describe("ログインしている人のホーム", () => {
    beforeEach(() => { authState.current = { isAuthenticated: true, userId: "me", loading: false }; });

    it("ストーリーの輪 → タブ「フォロー中」「おすすめ」。開いたときはフォロー中", async () => {
        render(<Home />);
        await waitFor(() => expect(screen.getByRole("tab", { name: "フォロー中" }).getAttribute("aria-selected")).toBe("true"));
        expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["フォロー中", "おすすめ"]);
        expect(screen.getByTestId("timeline-feed")).toBeTruthy();
        const stories = screen.getByTestId("stories-bar");
        expect(stories.compareDocumentPosition(screen.getByRole("tablist")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        // 見出しは読み上げだけ（上のバーと輪が頭）
        expect(screen.getByRole("heading", { level: 1 }).closest(".sr-only")).not.toBeNull();
        // ログインの前の形は出さない
        expect(screen.queryByTestId("home-cta")).toBeNull();
        expect(screen.queryByTestId("signup-benefits")).toBeNull();
    });

    it("おすすめには写真のひと回り、季節、場所の札、残りの写真", async () => {
        render(<Home />);
        fireEvent.click(await screen.findByRole("tab", { name: "おすすめ" }));
        const panel = screen.getByRole("tabpanel");
        expect(within(panel).getByTestId("home-season-spots").compareDocumentPosition(within(panel).getByTestId("home-places")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(within(panel).getAllByTestId("mosaic")).toHaveLength(1);
        // 残りは詰めた格子（見出しつき・新しい順ではないので「新しい写真」とは言わない）
        const rest = within(panel).getByTestId("home-rest-photos");
        expect(within(rest).getByRole("heading", { level: 2 }).textContent).toBe("ほかの写真");
        expect(within(rest).getAllByRole("link")).toHaveLength(PHOTOS.length - 5);
        expect(screen.queryByTestId("timeline-feed")).toBeNull();
    });

    it("URL がタブを指定していれば既定で上書きしない（?scope=featured）", async () => {
        window.history.replaceState(null, "", "/?scope=featured");
        render(<Home />);
        await waitFor(() => expect(screen.getByRole("tab", { name: "おすすめ" }).getAttribute("aria-selected")).toBe("true"));
    });

    it("判定中はログインの前の形（静的な HTML と同じ）。確定してからフォロー中にする", async () => {
        authState.current = { isAuthenticated: false, userId: null, loading: true };
        const { rerender } = render(<Home />);
        expect(screen.queryByRole("tablist")).toBeNull();
        expect(screen.getByTestId("home-guest")).toBeTruthy();
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        rerender(<Home />);
        await waitFor(() => expect(screen.getByRole("tab", { name: "フォロー中" }).getAttribute("aria-selected")).toBe("true"));
    });

    it("矢印キーで隣のタブへ動く（roving tabindex）", async () => {
        render(<Home />);
        const following = await screen.findByRole("tab", { name: "フォロー中" });
        await waitFor(() => expect(following.getAttribute("tabindex")).toBe("0"));
        fireEvent.keyDown(following, { key: "ArrowRight" });
        await waitFor(() => expect(screen.getByRole("tab", { name: "おすすめ" }).getAttribute("aria-selected")).toBe("true"));
    });

    // 🔴 確かめ役（2026-12-02）: スマホでも見えない柱を組んで、フォローの数（`GET /users/{自分}/follow`）と行きたい場所を引いていた
    it("スマホでは PC の柱を組まない（フォローの数も行きたい場所の札も引かない）", async () => {
        render(<Home />);
        await waitFor(() => expect(screen.getByRole("tab", { name: "フォロー中" }).getAttribute("aria-selected")).toBe("true"));
        expect(screen.queryByTestId("member-rail")).toBeNull();
        expect(screen.queryByTestId("home-rail")).toBeNull();
        expect(followSpy.calls, "スマホでフォローの数を引いている").toBe(0);
    });

    it("PC の右の柱: 自分・メッセージ（未読の点）・行きたい場所", async () => {
        setWide(true);
        render(<Home />);
        const rail = await screen.findByTestId("member-rail");
        expect(within(rail).getByTestId("member-rail-me").textContent).toContain("写真 6枚、フォロワー 41人");
        // 投稿は上の帯の「投稿する」1つ（同じ行き先のボタンを同じ画面に2つ置かない・2026-12-26）
        expect(rail.querySelector('a[href="/user/upload"]')).toBeNull();
        const messages = within(rail).getByTestId("member-rail-messages");
        await waitFor(() => expect(within(messages).getByText("京都の秋")).toBeTruthy());
        expect(within(messages).getByText("未読")).toBeTruthy();
        // 受信箱は1回だけ引く
        expect(api.calls.filter((p) => p === "/dm")).toHaveLength(1);
    });

    it("メッセージが読めなかったら、その場に「もう一度読み込む」。押すと引き直す", async () => {
        setWide(true);
        api.dmFail = true;
        try {
            render(<Home />);
            const err = await screen.findByTestId("member-rail-messages-error");
            expect(err.textContent).toContain("メッセージを読み込めませんでした届いた会話は消えていません。");
            api.dmFail = false;
            fireEvent.click(within(err).getByRole("button", { name: "もう一度読み込む" }));
            await waitFor(() => expect(within(screen.getByTestId("member-rail-messages")).getByText("京都の秋")).toBeTruthy());
            expect(api.calls.filter((p) => p === "/dm")).toHaveLength(2);
        } finally { api.dmFail = false; }
    });
});

describe("ログインを確かめている間（静的な HTML と同じ）", () => {
    beforeEach(() => { authState.current = { isAuthenticated: false, userId: null, loading: true }; });

    it("ログインの前のホームは HTML に残す（h1・写真・地図のリンク）が、ログインしていそうな端末では隠す印を付け、骨組みを並べる", () => {
        render(<Home />);
        const guest = screen.getByTestId("home-guest");
        expect(guest.closest("[data-hide-when-signed-in]")).not.toBeNull();
        expect(screen.getByTestId("home-auth-pending").hasAttribute("data-show-when-signed-in")).toBe(true);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("みんなの旅の写真");
        expect(document.querySelectorAll("a[data-photo-id]").length).toBe(PHOTOS.length);
        expect(within(screen.getByTestId("home-map-details")).getByRole("link", { name: "北海道", hidden: true })).toBeTruthy();
        expect(screen.queryByRole("tablist")).toBeNull();
    });

    it("確かめ終わってログインしていなければ、隠す印を外す", async () => {
        document.documentElement.setAttribute("data-signed-in-hint", "");
        const { rerender } = render(<Home />);
        authState.current = { isAuthenticated: false, userId: null, loading: false };
        rerender(<Home />);
        await waitFor(() => expect(document.documentElement.hasAttribute("data-signed-in-hint")).toBe(false));
        expect(screen.queryByTestId("home-auth-pending")).toBeNull();
        expect(screen.getByTestId("home-guest").closest("[data-hide-when-signed-in]")).toBeNull();
    });
});

describe("ログインの前のホームの最初の画面（季節の写真・2026-12-16 デザインの板 頁27）", () => {
    const HERO = {
        season: "winter" as const, href: "/spots/jigokudani-yaen", name: "地獄谷野猿公苑", area: "長野県",
        src: "/images/spots/jigokudani-yaen.jpg", alt: "地獄谷野猿公苑",
        credit: { author: "Yosemite", license: "CC BY-SA 3.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/" },
        chips: [
            { label: "雪景色", labelEn: "Snow scenery", href: "/spots/snow" },
            { label: "冬の観光スポット", labelEn: "Winter spots", href: "/spots/season/winter" },
            { label: "地図から探す", labelEn: "Find on the map", href: "/map" },
        ],
    };
    const STATS = { spots: 7250, countries: 63, prefectures: 47 };
    const HeroHome = (p: { stats?: typeof STATS | null }) => (
        <GalleryPageClient seasonalSpots={SEASONAL} entryMap={MAP} placeCards={CARDS} hero={HERO} stats={p.stats === undefined ? STATS : p.stats} />
    );

    // happy-dom は読んでいない画像も「読み終わったが大きさ 0」（＝失敗）と答える。ブラウザと同じ「まだ読んでいない」に揃える
    // （失敗したときの動きは `HomeHero.fallback.test.tsx`）
    beforeEach(() => { vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false); });
    afterEach(() => { vi.restoreAllMocks(); });

    it("h1 の文は変えず、写真には何も重ねない（明るい写真でも字が読める）。看板の一言は明朝の段落（見出しではない）", () => {
        render(<HeroHome />);
        const hero = screen.getByTestId("home-hero");
        const h1 = screen.getByRole("heading", { level: 1 });
        expect(h1.textContent).toBe("みんなの旅の写真");
        expect(hero.contains(h1)).toBe(true);
        expect(document.querySelectorAll("h1")).toHaveLength(1);
        for (const link of within(hero).getAllByTestId("home-hero-photo")) {
            expect(link.textContent, "写真の上に字がある").toBe("");
            expect(link.contains(h1)).toBe(false);
        }
        // 一言は labels に無い（このモック）ときは出さない。サイトの看板（副文）は出す
        expect(within(hero).getByText("旅先の写真を見て、行きたい観光スポットを探せます。").id).toBe("site-subtitle");
    });

    it("写真と名前は観光スポットの頁へ。読み上げとキーボードは名前のリンクだけ（同じリンクを2度読ませない）", () => {
        render(<HeroHome />);
        const photoLink = screen.getByTestId("home-hero-photo");
        expect(photoLink.getAttribute("href")).toBe("/spots/jigokudani-yaen");
        expect(photoLink.getAttribute("aria-hidden")).toBe("true");
        expect(photoLink.getAttribute("tabindex")).toBe("-1");
        const img = photoLink.querySelector("img")!;
        expect(img.getAttribute("src")).toBe("/images/spots/jigokudani-yaen.jpg");
        expect(img.getAttribute("fetchpriority")).toBe("high");
        const caption = screen.getByTestId("home-hero-caption");
        expect(within(caption).getByRole("link", { name: "地獄谷野猿公苑（長野県）" }).getAttribute("href")).toBe("/spots/jigokudani-yaen");
        expect(caption.textContent).toContain("（長野県）");
        // 出典（作者とライセンス）
        expect(caption.textContent).toContain("Yosemite");
        expect(within(caption).getByRole("link", { name: "CC BY-SA 3.0" })).toBeTruthy();
    });

    it("検索は「探す」へ、近道のチップは見た目 36・当たり 44 で3つ", () => {
        render(<HeroHome />);
        expect(screen.getByTestId("home-hero-search").getAttribute("href")).toBe("/search");
        const chips = within(screen.getByTestId("home-hero-chips")).getAllByRole("link");
        expect(chips.map((c) => c.getAttribute("href"))).toEqual(["/spots/snow", "/spots/season/winter", "/map"]);
        for (const c of chips) {
            expect(c.style.minHeight).toBe("36px");
            expect(c.className).toContain("before:-inset-y-[4px]");
        }
    });

    it("数は写真の下に、区切り記号なしで3つ。数えられなかったら行ごと出さない", () => {
        const { unmount } = render(<HeroHome />);
        const stats = screen.getByTestId("home-stats");
        // 読み上げは「観光スポット 7,250」の順（dt → dd）。見た目は数が上（flex-col-reverse）
        expect(stats.textContent).toBe("観光スポット7,250国と地域63都道府県47");
        unmount();
        render(<HeroHome stats={null} />);
        expect(screen.queryByTestId("home-stats")).toBeNull();
    });

    it("並びは 写真 → 数 → 新規登録 → みんなの写真。写真がいちばん大きな絵なので、下の写真の並びは先に読まない", () => {
        render(<HeroHome />);
        const order = ["home-hero", "home-stats", "home-cta", "home-latest"].map((id) => screen.getByTestId(id));
        for (let i = 1; i < order.length; i++) {
            expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING, `${i}`).toBeTruthy();
        }
    });

    describe("利用者の写真を大きく出す（2026-12-16 ひゃんさん「ドカンとユーザの写真」）", () => {
        const BUILT = Date.parse("2026-12-16T00:00:00Z");
        const big = (n: number, over: Record<string, unknown> = {}) => ({
            ...photo(n), userId: `u${n}`, location: `場所${n}, 県`, srcAvif: `https://cdn/p${n}.avif`, width: 3000, height: 2000, date: "2025-01-05", ...over,
        });
        const UserHero = () => <GalleryPageClient seasonalSpots={SEASONAL} entryMap={MAP} placeCards={CARDS} hero={HERO} stats={STATS} builtAt={BUILT} />;

        it("季節に合う写真があれば、それを大きく出し、写真の頁へつなぐ。撮影地と撮った人の名前を出し、保存の道は作らない", () => {
            photosState.current = { photos: [...PHOTOS, big(20, { likes: 5, displayName: "ka_trip", focalPoint: { x: 0.3, y: 0.6 } })], loaded: true, failed: false, retry: vi.fn() };
            render(<UserHero />);
            const link = screen.getByTestId("home-hero-photo");
            expect(link.getAttribute("data-kind")).toBe("user");
            expect(link.getAttribute("href")).toBe("/?photo=p20");
            const img = link.querySelector("img")!;
            expect(img.getAttribute("src")).toMatch(/\/p20\.jpg$/);
            expect(link.querySelector("source")!.getAttribute("type")).toBe("image/avif");
            expect(link.querySelector("source")!.getAttribute("srcset")).toMatch(/\/p20\.avif$/);
            expect(img.getAttribute("draggable")).toBe("false");
            // 比のままの枠に全体を見せる（切らない）
            expect(img.className).toContain("object-contain");
            expect(parseFloat(link.style.aspectRatio)).toBeCloseTo(1.5);
            const caption = screen.getByTestId("home-hero-caption");
            expect(within(caption).getByRole("link", { name: "場所20" }).getAttribute("href")).toBe("/?photo=p20");
            expect(screen.getByTestId("home-hero-author").textContent).toBe("写真: ka_trip");
            // 観光スポットの出典は出さない（この写真のものではない）。季節の近道は残す
            expect(caption.textContent).not.toContain("Yosemite");
            expect(within(screen.getByTestId("home-hero-chips")).getAllByRole("link")).toHaveLength(3);
            // 下の新着には同じ写真を出さない
            const mosaicIds = within(screen.getByTestId("mosaic")).getAllByRole("link").map((a) => a.getAttribute("data-photo-id"));
            expect(mosaicIds).not.toContain("p20");
        });

        it("季節に合う写真が無ければ、観光スポットの写真のまま", () => {
            photosState.current = { photos: [...PHOTOS, big(20, { likes: 5, date: "2025-08-01" })], loaded: true, failed: false, retry: vi.fn() };
            render(<UserHero />);
            expect(screen.getByTestId("home-hero-photo").getAttribute("data-kind")).toBe("spot");
            expect(screen.getByTestId("home-hero-photo").getAttribute("href")).toBe("/spots/jigokudani-yaen");
        });

        it("最初に描いたときの写真から変えない（あとで届いた写真で入れ替えない）", () => {
            photosState.current = { photos: [...PHOTOS, big(20, { likes: 5 })], loaded: true, failed: false, retry: vi.fn() };
            const { rerender } = render(<UserHero />);
            photosState.current = { photos: [...PHOTOS, big(20, { likes: 5 }), big(21, { likes: 50 })], loaded: true, failed: false, retry: vi.fn() };
            rerender(<UserHero />);
            expect(screen.getByTestId("home-hero-photo").getAttribute("href")).toBe("/?photo=p20");
        });

        it("写真が少なくても、大きく出した写真は下の新着に出さない", () => {
            photosState.current = { photos: [big(20, { likes: 5 }), ...PHOTOS.slice(0, 3)], loaded: true, failed: false, retry: vi.fn() };
            render(<UserHero />);
            expect(screen.getByTestId("home-hero-photo").getAttribute("href")).toBe("/?photo=p20");
            const mosaicIds = within(screen.getByTestId("mosaic")).getAllByRole("link").map((a) => a.getAttribute("data-photo-id"));
            expect(mosaicIds).not.toContain("p20");
            expect(mosaicIds).toHaveLength(3);
        });

        it("今週の厳選の1枚を大きく出したときは、下の今週の5枚から外し、そのことを書く", () => {
            const recent = (days: number) => new Date(BUILT - days * 86400000).toISOString();
            const ps = [...PHOTOS.map((p, i) => ({ ...p, userId: `x${i}`, location: `別${i}` })), ...[20, 21, 22, 23, 24].map((n, i) => big(n, { featured: true, featuredAt: recent(i + 1) }))];
            photosState.current = { photos: ps, loaded: true, failed: false, retry: vi.fn() };
            render(<UserHero />);
            expect(screen.getByTestId("home-hero-photo").getAttribute("href")).toBe("/?photo=p20");
            const sec = screen.getByTestId("home-picks");
            expect(within(sec).getByRole("heading", { level: 2 }).textContent).toBe("今週の5枚");
            expect(screen.getByTestId("home-picks-caption").textContent).toBe("運営が選びました。いちばん上の大きな写真も、そのうちの1枚です。");
            expect(within(sec).getByTestId("picks-big").getAttribute("data-photo-id")).toBe("p21");
            expect(within(screen.getByTestId("home-picks-row")).getAllByRole("link")).toHaveLength(3);
        });
    });

    describe("管理者の設定で、固定かランダム（2026-12-16 ひゃんさん「選択かランダムにできるのがいい」）", () => {
        const BUILT = Date.parse("2026-12-16T00:00:00Z");
        const big = (n: number, over: Record<string, unknown> = {}) => ({
            ...photo(n), userId: "owner", location: `場所${n}, 県`, srcAvif: `https://cdn/p${n}.avif`, width: 3000, height: 2000, date: "2025-08-05", ...over,
        });
        const Set_ = ({ setting }: { setting: React.ComponentProps<typeof GalleryPageClient>["heroSetting"] }) =>
            <GalleryPageClient seasonalSpots={SEASONAL} entryMap={MAP} placeCards={CARDS} hero={HERO} heroSetting={setting} stats={STATS} builtAt={BUILT} />;

        it("固定: 選んだ1枚を、季節に関係なく大きく出す。最初に読む写真として急いで読む", () => {
            photosState.current = { photos: [...PHOTOS, big(20), big(21, { likes: 9 })], loaded: true, failed: false, retry: vi.fn() };
            render(<Set_ setting={{ mode: "fixed", photoId: "p20" }} />);
            const links = screen.getAllByTestId("home-hero-photo");
            expect(links).toHaveLength(1);
            expect(links[0].getAttribute("href")).toBe("/?photo=p20");
            expect(links[0].querySelector("img")!.getAttribute("fetchpriority")).toBe("high");
            expect(screen.getByTestId("home-hero").querySelector("[data-hero-n]")).toBeNull();
        });

        it("ランダム: 範囲の写真を候補として全部入れ、開いた人ごとに1枚を見せる。見せない写真は読まない", () => {
            photosState.current = { photos: [...PHOTOS, big(20, { likes: 3 }), big(21, { likes: 9 }), big(22, { userId: "someone", likes: 50 })], loaded: true, failed: false, retry: vi.fn() };
            render(<Set_ setting={{ mode: "random", scope: "mine", ownerId: "owner" }} />);
            const hero = screen.getByTestId("home-hero");
            expect(hero.querySelector("[data-hero-n]")!.getAttribute("data-hero-n")).toBe("2");
            const links = screen.getAllByTestId("home-hero-photo");
            expect(links.map((l) => l.getAttribute("href"))).toEqual(["/?photo=p21", "/?photo=p20"]);
            expect(links.map((l) => l.closest("figure")!.getAttribute("data-hero-i"))).toEqual(["0", "1"]);
            for (const l of links) {
                expect(l.querySelector("img")!.getAttribute("loading")).toBe("lazy");
                expect(l.querySelector("img")!.hasAttribute("fetchpriority")).toBe(false);
            }
            // 写真と、その下の場所と名前は、同じ番号の1つの組（別々に隠れない）
            expect(screen.getAllByTestId("home-hero-caption").map((c) => c.closest("figure")!.getAttribute("data-hero-i"))).toEqual(["0", "1"]);
            // 候補はどれも下の新着に出さない
            const mosaicIds = within(screen.getByTestId("mosaic")).getAllByRole("link").map((a) => a.getAttribute("data-photo-id"));
            expect(mosaicIds).not.toContain("p20");
            expect(mosaicIds).not.toContain("p21");
        });
    });

    it("圏外の帯は、大きな写真より上に出す（スクロールしなくても「もう一度読み込む」が見える）", () => {
        photosState.current = { photos: PHOTOS, loaded: false, failed: true, retry: vi.fn() };
        render(<HeroHome />);
        const band = screen.getByTestId("home-offline");
        expect(band.compareDocumentPosition(screen.getByTestId("home-hero")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(screen.getAllByTestId("home-offline")).toHaveLength(1);
    });

    it("写真が無いとき（hero が null）は前の見出しの形のまま", () => {
        render(<Home />);
        expect(screen.queryByTestId("home-hero")).toBeNull();
        expect(screen.getByRole("heading", { level: 1 }).closest("[data-testid=home-hero]")).toBeNull();
        expect(screen.getByTestId("home-cta")).toBeTruthy();
    });
});

describe("今週の5枚（2026-12-16・デザインの板 頁27 の 27c）", () => {
    const BUILT = Date.parse("2026-12-16T00:00:00Z");
    const recent = (days: number) => new Date(BUILT - days * 86400000).toISOString();
    const Picks = () => <GalleryPageClient seasonalSpots={SEASONAL} entryMap={MAP} placeCards={CARDS} builtAt={BUILT} />;
    const withPeople = (ps: ReturnType<typeof photo>[]) => ps.map((p, i) => ({ ...p, userId: `u${i}`, location: `場所${i}` }));

    it("運営が今週選んだ写真を、大きく1枚と小さな枠で出し、下の新着からは外す", () => {
        const ps = withPeople(PHOTOS).map((p, i) => (i >= 7 ? { ...p, featured: true, featuredAt: recent(12 - i) } : p));
        photosState.current = { photos: ps, loaded: true, failed: false, retry: vi.fn() };
        render(<Picks />);
        const sec = screen.getByTestId("home-picks");
        expect(sec.getAttribute("data-mode")).toBe("hand");
        expect(within(sec).getByRole("heading", { level: 2 }).textContent).toBe("今週の5枚");
        expect(screen.getByTestId("home-picks-caption").textContent).toBe("運営が選びました。");
        expect(within(sec).getByTestId("picks-big").getAttribute("data-photo-id")).toBe("p12");
        expect(within(screen.getByTestId("home-picks-row")).getAllByRole("link")).toHaveLength(4);
        const mosaicIds = within(screen.getByTestId("mosaic")).getAllByRole("link").map((a) => a.getAttribute("data-photo-id"));
        for (const id of ["p8", "p9", "p10", "p11", "p12"]) expect(mosaicIds).not.toContain(id);
        expect(mosaicIds[0]).toBe("p7");
        // 並びは 今週の5枚 → みんなの写真
        expect(sec.compareDocumentPosition(screen.getByTestId("home-latest")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("選ばれていない週は「みんなに人気の」と言い、運営が選んだとは言わない", () => {
        const ps = withPeople(PHOTOS).map((p, i) => ({ ...p, likes: 20 - i }));
        photosState.current = { photos: ps, loaded: true, failed: false, retry: vi.fn() };
        render(<Picks />);
        const sec = screen.getByTestId("home-picks");
        expect(sec.getAttribute("data-mode")).toBe("auto");
        expect(within(sec).getByRole("heading", { level: 2 }).textContent).toBe("みんなに人気の5枚");
        expect(screen.queryByTestId("home-picks-caption")).toBeNull();
        expect(sec.textContent).not.toContain("今週");
    });

    it("最初に描いたときの5枚から変えない（あとで届いたいいねの数で入れ替えない）", () => {
        const ps = withPeople(PHOTOS).map((p, i) => ({ ...p, likes: 20 - i }));
        photosState.current = { photos: ps, loaded: true, failed: false, retry: vi.fn() };
        const { rerender } = render(<Picks />);
        const before = within(screen.getByTestId("home-picks")).getByTestId("picks-big").getAttribute("data-photo-id");
        photosState.current = { photos: ps.map((p, i) => ({ ...p, likes: i + 1 })), loaded: true, failed: false, retry: vi.fn() };
        rerender(<Picks />);
        expect(within(screen.getByTestId("home-picks")).getByTestId("picks-big").getAttribute("data-photo-id")).toBe(before);
    });

    it("選べる写真が3枚に満たなければ節ごと出さない（いいね 0 の写真だけの今は出ない）", () => {
        render(<Picks />);
        expect(screen.queryByTestId("home-picks")).toBeNull();
        expect(within(screen.getByTestId("mosaic")).getAllByRole("link")[0].getAttribute("data-photo-id")).toBe("p12");
    });
});

describe("最初の1枚の席（2026-12-16・デザインの板 頁27 の 27c）", () => {
    const SEATS = {
        season: "winter" as const, seasonJa: "冬", seasonEn: "Winter",
        spots: [
            { slug: "myoko-san", name: "妙高山", region: "新潟県 妙高市", src: "/images/spots/thumb/myoko-san.jpg", alt: "妙高山", credit: { author: "Someone", license: "CC BY-SA 4.0" } },
            { slug: "iwaki-san", name: "岩木山", region: "青森県 弘前市", src: "/images/spots/thumb/iwaki-san.jpg", alt: "岩木山", credit: null },
        ],
    };
    const Seats = (p: { seats?: typeof SEATS | null }) => (
        <GalleryPageClient seasonalSpots={SEASONAL} entryMap={MAP} placeCards={CARDS} firstSeats={p.seats === undefined ? SEATS : p.seats} />
    );

    it("季節と「最初の1枚を投稿する」を、観光スポットごとに出す（投稿の画面はその観光スポットを選んだ形）", () => {
        render(<Seats />);
        const sec = screen.getByTestId("home-first-seats");
        expect(within(sec).getByRole("heading", { level: 2 }).textContent).toBe("あなたの1枚が、最初の写真に");
        expect(sec.textContent).toContain("まだ誰も写真を投稿していない、冬に向く観光スポットです。");
        const items = within(screen.getByTestId("home-first-seats-list")).getAllByRole("listitem");
        expect(items).toHaveLength(2);
        expect(within(items[0]).getByRole("link", { name: "妙高山 新潟県" }).getAttribute("href")).toBe("/spots/myoko-san");
        expect(items[0].textContent).toContain("新潟県");
        expect(items[0].textContent).not.toContain("妙高市");
        const post = within(items[0]).getByTestId("home-first-seat-post");
        expect(post.getAttribute("href")).toBe("/user/upload?spot=myoko-san");
        expect(post.textContent).toBe("最初の1枚を投稿する");
        expect(post.style.minHeight).toBe("44px");
        // 出典は写真があるときだけ
        const credits = screen.getByTestId("home-first-seat-credits").textContent!;
        expect(credits).toContain("妙高山");
        expect(credits).toContain("Someone");
        expect(credits).toContain("CC BY-SA 4.0");
        expect(credits).not.toContain("岩木山");
        // 見る物（新着、場所、季節）が先、投稿のお願いは後ろ（2026-12-26 の板の並び）
        expect(screen.getByTestId("home-latest").compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("🔴 「最初の1枚を投稿する」を押した回数を first_photo_tap（home）で数える。観光スポットの名前は送らない", () => {
        const gtag = vi.fn();
        (window as unknown as { gtag?: unknown }).gtag = gtag;
        try {
            render(<Seats />);
            const items = within(screen.getByTestId("home-first-seats-list")).getAllByRole("listitem");
            const sent = () => gtag.mock.calls.filter((c) => c[1] === "first_photo_tap").map((c) => c[2]);
            fireEvent.click(within(items[0]).getByRole("link", { name: "妙高山 新潟県" }));
            expect(sent()).toEqual([]);
            fireEvent.click(within(items[0]).getByTestId("home-first-seat-post"));
            expect(sent()).toEqual([{ placement: "home", landing_type: expect.any(String) }]);
        } finally {
            delete (window as unknown as { gtag?: unknown }).gtag;
        }
    });

    it("席が無ければ節ごと出さない", () => {
        render(<Seats seats={null} />);
        expect(screen.queryByTestId("home-first-seats")).toBeNull();
    });
});
