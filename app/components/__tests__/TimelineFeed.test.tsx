import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";

/**
 * `TimelineFeed` — ホームの「フォロー中」（ログインしている人の既定のタブ・札 journey.photo-ios#796・2026-12-02）。
 *
 * 見ているのは:
 *   - フォローしている人の写真が**1枚ずつ**投稿の新しい順に並び、写真を開かずにいいね・コメント・送る・行きたいが押せること
 *   - **いいね済みかは `GET /user/likes` の1回だけ**で、写真ごとに聞きに行かないこと
 *   - 1枚目の下の行きたい場所の棚（0件なら出さない）
 *   - 状態（読み込み中の骨組み・失敗・フォローが0人・新着が少ない）
 * 中身の決め方は `lib/utils/__tests__/timeline.test.ts`。
 */
const authState = vi.hoisted(() => ({ current: { isAuthenticated: true, userId: "me", loading: false } }));
vi.mock("../../auth/context", () => ({ useAuth: () => authState.current }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

type PhotosState = { photos: unknown[]; loading: boolean; loaded: boolean; failed: boolean; retry?: () => void };
const photosState = vi.hoisted(() => ({ current: { photos: [], loading: false, loaded: true, failed: false } as PhotosState }));
vi.mock("../../../lib/hooks/usePhotos", () => ({ usePhotos: () => photosState.current }));

const follow = vi.hoisted(() => ({
    fetch: vi.fn<() => Promise<Set<string>>>(),
    listeners: new Set<() => void>(),
}));
vi.mock("../../../lib/hooks/useFollow", () => ({
    fetchFollowingSet: () => follow.fetch(),
    subscribeFollowingSet: (fn: () => void) => { follow.listeners.add(fn); return () => follow.listeners.delete(fn); },
    useFollow: () => ({ isFollowing: false, pending: false, resolved: true, toggle: vi.fn(), followers: 0, following: 0, countsKnown: true }),
}));

/** API に飛んだ道を全部覚える（いいねの状態を写真ごとに聞きに行っていないかを見る） */
const api = vi.hoisted(() => ({ calls: [] as string[], likes: [] as string[], spots: [] as string[] }));
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
vi.mock("@/lib/utils/api", async (orig) => {
    const real = await orig<typeof import("@/lib/utils/api")>();
    const handle = async (path: string) => {
        api.calls.push(path);
        if (path === "/user/likes") return ok({ photoIds: api.likes });
        if (path === "/user/spots") return ok({ slugs: api.spots });
        return ok({});
    };
    return { ...real, userFetch: vi.fn(handle), userPublicFetch: vi.fn(handle) };
});

const TimelineFeed = (await import("../TimelineFeed")).default;
const Feed = () => <TimelineFeed locale="ja" />;

const PHOTOS = [
    { id: "a-new", src: "https://cdn/a-new.jpg", userId: "A", displayName: "Aさん", title: "新しい方", createdAt: "2026-09-10T10:00:00Z", date: "2019-01-01", location: "京都", likes: 4 },
    { id: "a-old", src: "https://cdn/a-old.jpg", userId: "A", displayName: "Aさん", title: "古い方", createdAt: "2026-09-01T10:00:00Z", date: "2026-09-09", location: "パリ", likes: 1 },
    { id: "b1", src: "https://cdn/b1.jpg", userId: "B", displayName: "Bさん", title: "Bの写真", createdAt: "2026-09-05T10:00:00Z", likes: 9 },
    { id: "me1", src: "https://cdn/me1.jpg", userId: "me", displayName: "自分", title: "自分の写真", createdAt: "2026-09-12T10:00:00Z" },
];

/** フォロー中の投稿（「ここまで」のあとに続けるおすすめは数えない） */
const postIds = () => Array.from(document.querySelectorAll("[data-testid='feed-post']"))
    .filter((el) => !el.closest("[data-testid='feed-recommended']")).map((el) => el.getAttribute("data-photo-id"));
const postOf = (id: string) => document.querySelector<HTMLElement>(`[data-testid='following-feed'] > [data-testid='feed-post'][data-photo-id='${id}']`)!;

beforeEach(() => {
    authState.current = { isAuthenticated: true, userId: "me", loading: false };
    photosState.current = { photos: PHOTOS, loading: false, loaded: true, failed: false };
    follow.fetch.mockReset();
    follow.listeners.clear();
    api.calls.length = 0;
    api.likes = [];
    api.spots = [];
    sessionStorage.clear();
});

describe("TimelineFeed（フォロー中を1枚ずつ）", () => {
    it("フォローしている人の写真だけが、1枚ずつ投稿の新しい順に並ぶ（自分のは混ざらない）", async () => {
        follow.fetch.mockResolvedValue(new Set(["A"]));
        render(<Feed />);
        await waitFor(() => expect(postIds()).toEqual(["a-new", "a-old"]));
        const first = within(postOf("a-new"));
        expect(first.getByText("京都")).toBeTruthy();
        expect(first.getByText("いいね 4件")).toBeTruthy();
        // 写真は写真の頁へ（開かずに押せる操作は写真の下）
        expect(first.getAllByRole("link").some((a) => /a-new/.test(a.getAttribute("href") ?? ""))).toBe(true);
        expect(screen.queryByText("自分の写真")).toBeNull();
    });

    it("写真の下に、いいね・コメント・送る・行きたい（撮影地のある写真だけ）", async () => {
        follow.fetch.mockResolvedValue(new Set(["A", "B"]));
        render(<Feed />);
        await waitFor(() => expect(postIds()).toEqual(["a-new", "b1", "a-old"]));
        const a = within(postOf("a-new"));
        expect(a.getByTestId("feed-like")).toBeTruthy();
        expect(a.getByTestId("feed-comment").getAttribute("href")).toMatch(/a-new/);
        expect(a.getByTestId("feed-send").getAttribute("aria-label")).toBe("写真へのリンクを送る");
        await waitFor(() => expect(a.getByTestId("feed-wish").getAttribute("aria-label")).toBe("行きたい（京都）"));
        // 撮影地の無い写真には旗を出さない（行きたい場所に入れる先が無い）
        expect(within(postOf("b1")).queryByTestId("feed-wish")).toBeNull();
        // 他人の写真の画像を手にできる道は置かない（保存・ダウンロード）
        expect(document.querySelector("[download]")).toBeNull();
        expect(screen.queryByRole("button", { name: /保存|ダウンロード/ })).toBeNull();
    });

    // 🔴 **写真ごとに聞きに行かない**（`GET /user/likes` を1回で引いて配る）
    it("いいね済みかは GET /user/likes の1回だけで決め、写真ごとに聞かない", async () => {
        api.likes = ["b1"];
        follow.fetch.mockResolvedValue(new Set(["A", "B"]));
        render(<Feed />);
        await waitFor(() => expect(postIds()).toHaveLength(3));
        await waitFor(() => expect(within(postOf("b1")).getByTestId("feed-like").getAttribute("aria-pressed")).toBe("true"));
        expect(within(postOf("a-new")).getByTestId("feed-like").getAttribute("aria-pressed")).toBe("false");
        expect(api.calls.filter((p) => p === "/user/likes")).toHaveLength(1);
        expect(api.calls.filter((p) => /^\/user\/likes\/./.test(p)), "写真ごとにいいねの状態を聞いている").toEqual([]);
        expect(api.calls.filter((p) => /^\/photos\/.+\/like$/.test(p)), "写真ごとにいいねの数を聞いている").toEqual([]);
        // 行きたい場所も1回だけ（旗が写真ごとに引かない）
        expect(api.calls.filter((p) => p === "/user/spots")).toHaveLength(1);
    });

    it("その場でいいねを付けられる（付けたら数が増える）", async () => {
        follow.fetch.mockResolvedValue(new Set(["A"]));
        render(<Feed />);
        await waitFor(() => expect(postIds()).toEqual(["a-new", "a-old"]));
        const post = within(postOf("a-new"));
        await waitFor(() => expect(post.getByTestId("feed-like")).not.toBeDisabled());
        fireEvent.click(post.getByTestId("feed-like"));
        await waitFor(() => expect(post.getByTestId("feed-like").getAttribute("aria-pressed")).toBe("true"));
        expect(post.getByText("いいね 5件")).toBeTruthy();
    });

    it("1枚目の写真の下に行きたい場所の棚。0件なら棚を出さない", async () => {
        follow.fetch.mockResolvedValue(new Set(["A"]));
        const { unmount } = render(<Feed />);
        await waitFor(() => expect(postIds()).toEqual(["a-new", "a-old"]));
        await waitFor(() => expect(api.calls).toContain("/user/spots"));
        expect(screen.queryByTestId("home-wants")).toBeNull();
        unmount();

        api.spots = ["京都"];
        render(<Feed />);
        const shelf = await screen.findByTestId("home-wants");
        // 1枚目の投稿のすぐ後ろ
        expect(postOf("a-new").nextElementSibling).toBe(shelf);
        expect(within(shelf).getByRole("link", { name: /すべて/ }).getAttribute("href")).toBe("/saved-spots");
        expect(within(shelf).getAllByText("京都").length).toBeGreaterThan(0);
    });

    it("読み込み中は投稿の形の骨組み（高さを先に取る）。0人とも言わない", () => {
        follow.fetch.mockReturnValue(new Promise(() => {}));
        render(<Feed />);
        const bones = screen.getByTestId("feed-loading");
        expect(bones.getAttribute("aria-busy")).toBe("true");
        // 写真の箱は比で高さを持つ（中身が来ても下が飛ばない）
        expect(bones.querySelector("[style*='aspect-ratio']")).not.toBeNull();
        expect(screen.queryByTestId("following-zero")).toBeNull();
    });

    it("フォローが0人なら空にせず、おすすめの人（新しい写真つき）と写真を出す（写真の一覧を待たない）", async () => {
        follow.fetch.mockResolvedValue(new Set());
        render(<Feed />);
        expect(await screen.findByRole("heading", { name: "まず、写真の好きな人を" })).toBeTruthy();
        const people = screen.getByTestId("suggested-people");
        // 公開の写真の多い人の順（自分は出さない）
        const rows = Array.from(people.children);
        expect(rows).toHaveLength(2);
        expect(rows[0].textContent).toContain("Aさん");
        expect(rows[0].textContent).toContain("最近 京都");
        expect(rows[1].textContent).toContain("Bさん");
        // 写真は新しい順
        expect(Array.from(rows[0].querySelectorAll("a[data-photo-id]")).map((a) => a.getAttribute("data-photo-id"))).toEqual(["a-new", "a-old"]);
        const followButton = within(rows[0] as HTMLElement).getByRole("button", { name: "Aさんをフォローする" });
        expect(followButton.textContent).toBe("フォロー");
        expect(followButton.className).toContain("bg-primary");
        expect(followButton.style.minWidth).toBe("96px");
        expect(screen.queryByTestId("suggested-see-feed")).toBeNull();
        expect(within(people).getByText("写真 2枚")).toBeTruthy();
        expect(screen.getByRole("heading", { name: "おすすめの写真" })).toBeTruthy();
    });

    it("おすすめの人をフォローしても一覧は片付けず、「フォロー中の写真を見る」で替わる", async () => {
        const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
        follow.fetch.mockResolvedValueOnce(new Set()).mockResolvedValue(new Set(["A"]));
        render(<Feed />);
        await screen.findByTestId("suggested-people");
        act(() => { follow.listeners.forEach((fn) => fn()); });
        const see = await screen.findByRole("button", { name: "フォロー中の写真を見る" });
        // フォローした人も残る（続けて選べる・押し間違いを戻せる）
        expect(screen.getByTestId("suggested-people").textContent).toContain("Aさん");
        fireEvent.click(see);
        expect(postIds()).toEqual(["a-new", "a-old"]);
        expect(screen.queryByTestId("following-zero")).toBeNull();
        scrollTo.mockRestore();
    });

    it("おすすめの人が1人もいなければ、ユーザーを探すへつなぐ", async () => {
        photosState.current = { photos: [], loading: false, loaded: true, failed: false };
        follow.fetch.mockResolvedValue(new Set());
        render(<Feed />);
        expect((await screen.findByRole("link", { name: "ユーザーを探す" })).getAttribute("href")).toBe("/users/search");
    });

    it("新着が少ないときは「ここまで」と言って、おすすめの写真へ続ける", async () => {
        follow.fetch.mockResolvedValue(new Set(["B"]));
        render(<Feed />);
        await waitFor(() => expect(postIds()[0]).toBe("b1"));
        expect(screen.getByTestId("feed-end").textContent).toBe("新しい写真は、ここまでです");
        const more = screen.getByTestId("feed-recommended");
        // おすすめにはフォロー中の人と自分の写真を混ぜない
        const ids = Array.from(more.querySelectorAll("[data-testid='feed-post']")).map((e) => e.getAttribute("data-photo-id"));
        expect(ids).toEqual(expect.arrayContaining(["a-new", "a-old"]));
        expect(ids).not.toContain("b1");
        expect(ids).not.toContain("me1");
    });

    it("一覧の取得に失敗したら、そう言って取り直せる", async () => {
        follow.fetch.mockRejectedValueOnce(new Error("500")).mockResolvedValueOnce(new Set(["A"]));
        render(<Feed />);
        expect(await screen.findByText(/フォロー中の人を\s*読み込めませんでした/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        await waitFor(() => expect(postIds()).toEqual(["a-new", "a-old"]));
    });

    it("写真の一覧がまだなら「まだありません」と言い切らない。落ちた回は取り直せる", async () => {
        photosState.current = { photos: [], loading: true, loaded: false, failed: false };
        follow.fetch.mockResolvedValue(new Set(["A"]));
        const { unmount } = render(<Feed />);
        await waitFor(() => expect(follow.fetch).toHaveBeenCalled());
        expect(screen.getByTestId("feed-loading")).toBeTruthy();
        expect(screen.queryByTestId("following-empty")).toBeNull();
        unmount();

        const retry = vi.fn();
        photosState.current = { photos: [], loading: false, loaded: false, failed: true, retry };
        render(<Feed />);
        expect(await screen.findByText(/フォロー中の人の写真を\s*読み込めませんでした/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(retry).toHaveBeenCalledTimes(1);
    });

    it("フォロー先が1枚も上げていなければ、空の知らせ", async () => {
        follow.fetch.mockResolvedValue(new Set(["C"]));
        render(<Feed />);
        expect(await screen.findByRole("heading", { name: /フォロー中の人の写真は\s*まだありません/ })).toBeTruthy();
        expect(screen.getByRole("link", { name: "写真や人を探す" }).getAttribute("href")).toBe("/search");
    });

    it("共有のフォロー一覧が変わったら取り直す。取り直しの途中で「0人」が復活しない", async () => {
        follow.fetch.mockResolvedValueOnce(new Set(["A", "B"])).mockReturnValueOnce(new Promise(() => {}));
        render(<Feed />);
        await waitFor(() => expect(postIds()).toEqual(["a-new", "b1", "a-old"]));
        act(() => { follow.listeners.forEach((fn) => fn()); });
        await waitFor(() => expect(screen.getByTestId("feed-loading")).toBeTruthy());
        expect(screen.queryByTestId("following-zero")).toBeNull();
    });

    it("いいね済みなら件数は1以上（控えの数が 0 でも「いいね 0件」と出さない）", async () => {
        api.likes = ["c0"];
        photosState.current = { photos: [{ id: "c0", src: "https://cdn/c0.jpg", userId: "A", displayName: "Aさん", createdAt: "2026-09-10T10:00:00Z", likes: 0 }], loading: false, loaded: true, failed: false };
        follow.fetch.mockResolvedValue(new Set(["A"]));
        render(<Feed />);
        await waitFor(() => expect(within(postOf("c0")).getByTestId("feed-like").getAttribute("aria-pressed")).toBe("true"));
        expect(within(postOf("c0")).getByText("いいね 1件")).toBeTruthy();
    });

    it("「さらに表示」で広げた数は、戻ったとき（組み直し）にも残す", async () => {
        photosState.current = {
            photos: Array.from({ length: 45 }, (_, i) => ({ id: `m${i}`, src: `https://cdn/m${i}.jpg`, userId: "A", displayName: "Aさん", createdAt: new Date(Date.UTC(2026, 8, 1, 0, 0, 0) + i * 60_000).toISOString() })),
            loading: false, loaded: true, failed: false,
        };
        follow.fetch.mockResolvedValue(new Set(["A"]));
        const { unmount } = render(<Feed />);
        await waitFor(() => expect(postIds()).toHaveLength(20));
        fireEvent.click(screen.getByTestId("feed-more"));
        await waitFor(() => expect(postIds()).toHaveLength(40));
        unmount();
        render(<Feed />);
        await waitFor(() => expect(postIds()).toHaveLength(40));
    });

    it("おすすめの人に同じ表示名が並んでも、@ の名前で見分けられる（同じ人は1人）", async () => {
        photosState.current = {
            photos: [
                { id: "x1", src: "https://cdn/x1.jpg", userId: "X", displayName: "旅人", uploaderUsername: "tabi_x", createdAt: "2026-09-10T10:00:00Z" },
                { id: "x2", src: "https://cdn/x2.jpg", userId: "X", displayName: "旅人", uploaderUsername: "tabi_x", createdAt: "2026-09-09T10:00:00Z" },
                { id: "y1", src: "https://cdn/y1.jpg", userId: "Y", displayName: "旅人", uploaderUsername: "tabi_y", createdAt: "2026-09-08T10:00:00Z" },
            ],
            loading: false, loaded: true, failed: false,
        };
        follow.fetch.mockResolvedValue(new Set());
        render(<Feed />);
        const people = await screen.findByTestId("suggested-people");
        const rows = Array.from(people.children).map((li) => li.textContent ?? "");
        expect(rows).toHaveLength(2);
        expect(rows[0]).toContain("@tabi_x");
        expect(rows[1]).toContain("@tabi_y");
    });

    it("ログインしていなければ何も描かず、一覧も取りに行かない（ログインの前のホームにこのタブは無い）", () => {
        authState.current = { isAuthenticated: false, userId: "", loading: false };
        const { container } = render(<Feed />);
        expect(container.textContent).toBe("");
        expect(follow.fetch).not.toHaveBeenCalled();
    });
});
