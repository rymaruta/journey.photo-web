// @vitest-environment jsdom
// ↑ happy-dom では終わらない（history.back() と popstate の扱いの違いと見られる）。DOM のテストの既定は happy-dom（vitest.config.ts）
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * ホームのタブ（2026-12-02 札 journey.photo-ios#796・owner「ホームの案いいね！」）。
 *
 * - **タブはログインしている人だけ**「フォロー中」「おすすめ」。開いたときはフォロー中（インスタの Web と同じ）。
 *   「新着」はおすすめの中へまとめた
 * - ログインしていない人のホームは写真と場所の札（`GuestHome`・`GalleryPageClient.homeDesign.test.tsx`）
 * - 「フォロー中」は `TimelineFeed`／「おすすめ」は `HomeMosaic`（並べ方は `useGallery`）
 * - **絞り込みとグリッドはトップに出さない**（「さがす」の持ち場）
 */
const authState = vi.hoisted(() => ({ current: { isAuthenticated: true, userId: "me" as string | null, loading: false } }));
vi.mock("../auth/context", () => ({ useAuth: () => authState.current }));
vi.mock("../i18n/context", () => ({
    useLocale: () => ({ locale: "ja", labels: { category: { all: "すべて", names: {} }, site: { title: "Gallery" } } }),
}));
// **`showToast` は固定する。** 描画のたびに新しい関数を返すと、`?photo=` の effect
// （依存に `showToast` が入る）が毎回走り直し、写真を開いた直後の再描画で
// `photoParam` がまだ届いていない隙に「URL から消えた」と誤読して閉じる。
// 本物は `useCallback` で安定している（管理画面のテストで一度踏んだ型）
const mockShowToast = vi.hoisted(() => vi.fn());
vi.mock("../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../components/FilterBar", () => ({ default: () => <div data-testid="filter-bar" /> }));
vi.mock("../components/GalleryModal", () => ({ default: () => null }));
// `?photo=` は本来 SearchParamWatcher が URL から親へ渡す（Next の `useSearchParams` は
// `history.replaceState` / `pushState` に同期して更新される）。ここでは URL の書き込みを
// 包んで**その場で**知らせる。**間隔で読む形（5ms の polling）にしてはいけない**——
// CI の負荷で認証の再描画が polling より先に来ると `photoParam` がまだ `null` で、
// 「URL から `?photo=` が消えた」と誤読して開いた写真を閉じる（run 403 で落ちた）。
// 値を直接注ぐ形も駄目（グリッドから開いた写真の `?photo=` を「消えた」と伝える）
const URL_EVENT = "test:urlchange";
for (const m of ["pushState", "replaceState"] as const) {
    const orig = window.history[m].bind(window.history);
    window.history[m] = ((...a: Parameters<History["pushState"]>) => { orig(...a); window.dispatchEvent(new Event(URL_EVENT)); }) as History["pushState"];
}
vi.mock("../components/SearchParamWatcher", () => ({
    default: function MockWatcher({ onChange }: { onChange: (v: string | null) => void }) {
        const read = () => new URLSearchParams(window.location.search).get("photo");
        const [v, setV] = React.useState(read);
        React.useEffect(() => {
            const sync = () => setV(read());
            window.addEventListener(URL_EVENT, sync); window.addEventListener("popstate", sync);
            return () => { window.removeEventListener(URL_EVENT, sync); window.removeEventListener("popstate", sync); };
        }, []);
        React.useEffect(() => { onChange(v); }, [v, onChange]);
        return null;
    },
}));
vi.mock("../components/TimelineFeed", () => ({ default: () => <div data-testid="timeline-feed" /> }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const gridProps = vi.hoisted(() => ({ ids: null as string[] | null, open: null as ((id: string) => boolean) | null }));
vi.mock("../components/GalleryGrid", () => ({
    default: (p: { photos: Array<{ id: string }>; onOpenPhoto?: (id: string) => boolean }) => {
        gridProps.ids = p.photos.map((x) => x.id); gridProps.open = p.onOpenPhoto ?? null; return <div data-testid="grid" />;
    },
}));
// トップの新着は写真の並び（`HomeMosaic`）。**並びの部品そのものは境界としてモックする**
// （見せ方は `HomeMosaic.test.tsx` の担当。ここで見たいのは「どの写真が
// どの順で並ぶか」）
vi.mock("../components/HomeMosaic", () => ({
    default: (p: { photos: { id: string }[] }) => <>{p.photos.map((ph) => <div key={ph.id} data-card={ph.id} />)}</>,
}));

const PHOTOS = [
    { id: "mine-1", userId: "me", src: "https://cdn/a.jpg", title: "自分1", category: "travel", tags: [], date: "2026-01-03", createdAt: "2026-01-03" },
    { id: "theirs", userId: "u1", src: "https://cdn/b.jpg", title: "他人", category: "travel", tags: [], date: "2026-01-02", createdAt: "2026-01-02" },
    { id: "mine-2", userId: "me", src: "https://cdn/c.jpg", title: "自分2", category: "food", tags: [], date: "2026-01-01", createdAt: "2026-01-01" },
];
const photosState = vi.hoisted(() => ({ photos: [] as unknown[] }));
vi.mock("../../lib/hooks/usePhotos", () => ({ usePhotos: () => ({ photos: photosState.photos, loaded: true, failed: false }) }));

const GalleryPageClient = (await import("../GalleryPageClient")).default;

/**
 * 🔴 **`role="tab"` ＋ `aria-selected`**（2026-09-22 に `aria-pressed` から直した）。
 * 3つとも押し直しても外れない＝必ずどれか1つが選ばれているので、
 * 「押されています／押されていません」は嘘になる。マイページのタブを
 * 同じ理由で直したのと同じ形（PM の指示: 排他の切り替えは `role="tab"`、
 * 入り切りは `role="switch"`。3つ目の表現を作らない）。
 */
const tab = (name: string) => screen.getByRole("tab", { name });
const pressed = (name: string) => tab(name).getAttribute("aria-selected") === "true";
/** トップのカードに並んでいる写真（グリッドではない） */
const cardIds = () => Array.from(document.querySelectorAll("[data-card]")).map((el) => el.getAttribute("data-card"));

beforeEach(() => {
    authState.current = { isAuthenticated: true, userId: "me", loading: false };
    photosState.photos = PHOTOS;
    gridProps.ids = null;
    window.history.replaceState({}, "", "/");
});

describe("ホームのタブ（ログインしている人・フォロー中 / おすすめ・2026-12-02 札 journey.photo-ios#796）", () => {
    it("開いたときはフォロー中（URL にも残る）。タブは2つ", async () => {
        render(<GalleryPageClient />);
        await waitFor(() => expect(pressed("フォロー中")).toBe(true));
        expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["フォロー中", "おすすめ"]);
        expect(screen.getByTestId("timeline-feed")).toBeInTheDocument();
        await waitFor(() => expect(new URLSearchParams(window.location.search).get("scope")).toBe("following"));
    });

    it("選んでいるタブだけが真鍮＋2px の下線（iOS v2・色だけに頼らない）。字の太さはどの札も 15 semibold（束 0b C4）", async () => {
        render(<GalleryPageClient />);
        await waitFor(() => expect(pressed("フォロー中")).toBe(true));
        const cls = (name: string) => tab(name).className.split(/\s+/);
        expect(cls("フォロー中")).toEqual(expect.arrayContaining(["text-accent", "font-semibold", "shadow-[inset_0_-2px_0_var(--color-accent)]"]));
        const off = cls("おすすめ");
        expect(off).not.toContain("text-accent");
        expect(off).toContain("text-text-3");
        expect(off.some((x) => x.startsWith("shadow-"))).toBe(false);
    });

    it("押したタブに留まる（既定へ戻されない）。おすすめは空にしない（全部の写真をおすすめの並びで）", async () => {
        render(<GalleryPageClient />);
        await waitFor(() => expect(pressed("フォロー中")).toBe(true));
        fireEvent.click(tab("おすすめ"));
        await new Promise((r) => setTimeout(r, 30));
        expect(pressed("おすすめ"), "押したのに既定へ戻している").toBe(true);
        expect(cardIds()).toEqual(["mine-1", "theirs", "mine-2"]);
        expect(screen.queryByTestId("timeline-feed")).toBeNull();
    });

    // 🔴 **トップに絞り込みとグリッドは出さない**（「さがす」の持ち場）
    it("トップに絞り込みもグリッドも出さない", async () => {
        render(<GalleryPageClient />);
        await waitFor(() => expect(pressed("フォロー中")).toBe(true));
        fireEvent.click(tab("おすすめ"));
        await waitFor(() => expect(cardIds().length).toBeGreaterThan(0));
        expect(screen.queryByTestId("filter-bar")).toBeNull();
        expect(screen.queryByTestId("grid")).toBeNull();
    });

    it("「さがす」に ?scope=featured が残っても、選んだ並べ替えが効く（おすすめの並びはホームだけ・画面の配線）", async () => {
        photosState.photos = [PHOTOS[0], PHOTOS[1], { ...PHOTOS[2], likes: 9 }];
        window.history.replaceState({}, "", "/search?scope=featured&sort=old");
        render(<GalleryPageClient surface="search" />);
        await waitFor(() => expect(gridProps.ids).not.toBeNull());
        expect(gridProps.ids, "さがすで選んだ並べ替えが効いていない").toEqual(["mine-2", "theirs", "mine-1"]);
    });

    it("「さがす」面では絞り込みとグリッドを出す（タブは出さない）", async () => {
        render(<GalleryPageClient surface="search" />);
        await waitFor(() => expect(screen.getByTestId("grid")).toBeInTheDocument());
        expect(screen.getByTestId("filter-bar")).toBeInTheDocument();
        expect(cardIds()).toEqual([]);
        expect(screen.queryByRole("tablist"), "さがすにタブを出している").toBeNull();
    });

    it("URL がタブを指定していれば、既定で上書きしない", async () => {
        window.history.replaceState({}, "", "/?scope=featured");
        render(<GalleryPageClient />);
        await new Promise((r) => setTimeout(r, 30));
        expect(pressed("おすすめ")).toBe(true);
    });

    // 共有リンク・通知は写真を名指ししている。タブを倒すと、その1枚が
    // そのタブに無い場合に絞りを外す往復（トースト付き）になる
    it("?photo= で来た人はタブを倒さない（おすすめの面のまま）", async () => {
        window.history.replaceState({}, "", "/?photo=theirs");
        render(<GalleryPageClient />);
        await new Promise((r) => setTimeout(r, 30));
        expect(pressed("おすすめ")).toBe(true);
    });

    it("認証の判定中はログインの前の形（タブ無し）。確定してからフォロー中にする", async () => {
        authState.current = { isAuthenticated: false, userId: null, loading: true };
        const { rerender } = render(<GalleryPageClient />);
        expect(screen.queryByRole("tablist"), "判定中にタブを出している").toBeNull();
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        rerender(<GalleryPageClient />);
        await waitFor(() => expect(pressed("フォロー中")).toBe(true));
    });

    // 🔴 レビューが指摘した形（`mine` の頃）。開いている写真があるときは倒さない
    // ——倒すと**開いている写真の下で一覧が入れ替わる**（`setFilters` は `currentIndex` を触らない）
    it("写真を開いている最中に認証が確定しても、タブを倒さない", async () => {
        authState.current = { isAuthenticated: false, userId: null, loading: true };
        const { rerender } = render(<GalleryPageClient surface="search" />);
        act(() => { expect(gridProps.open!("theirs")).toBe(true); });
        expect(new URLSearchParams(window.location.search).get("photo")).toBe("theirs");
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        rerender(<GalleryPageClient surface="search" />);
        await new Promise((r) => setTimeout(r, 30));
        expect(new URLSearchParams(window.location.search).get("scope"),
            "開いている写真の下で一覧を入れ替えている").toBeNull();
        expect(new URLSearchParams(window.location.search).get("photo")).toBe("theirs");
    });

    // フォロー中の面は写真の一覧ではないので、名指しの写真は「おすすめ」の面（すべて）へ外してから開く
    it("「フォロー中」で ?photo= が届いたら、おすすめの面へ外して開く", async () => {
        window.history.replaceState({}, "", "/?scope=following");
        render(<GalleryPageClient />);
        await new Promise((r) => setTimeout(r, 30));
        expect(screen.getByTestId("timeline-feed")).toBeInTheDocument();
        window.history.pushState({}, "", "/?scope=following&photo=theirs");   // 通知からの遷移
        await waitFor(() => expect(pressed("おすすめ")).toBe(true));
        expect(screen.queryByTestId("timeline-feed")).toBeNull();
        expect(new URLSearchParams(window.location.search).get("photo")).toBe("theirs");
    });

    it("ログインしていない人のホームにタブは無い。古い ?scope=following で来たら、みんなの写真へ戻す", async () => {
        authState.current = { isAuthenticated: false, userId: null, loading: false };
        window.history.replaceState({}, "", "/?scope=following");
        render(<GalleryPageClient />);
        expect(screen.queryByRole("tablist")).toBeNull();
        await waitFor(() => expect(cardIds()).toEqual(["mine-1", "theirs", "mine-2"]));
        expect(screen.queryByTestId("timeline-feed")).toBeNull();
    });
});

/**
 * 🔴 **タブの作法（WAI-ARIA の tabs）。** 排他の切り替えは `role="tab"`（`aria-pressed` にしない・PM の線 2026-09-22）
 */
describe("ホームのタブの作法", () => {
    const ready = async () => { render(<GalleryPageClient />); await waitFor(() => expect(pressed("フォロー中")).toBe(true)); };

    it("tablist の中の tab で、選んでいる1つだけ aria-selected", async () => {
        await ready();
        const tabs = screen.getAllByRole("tab");
        expect(tabs).toHaveLength(2);
        expect(tabs.filter((t) => t.getAttribute("aria-selected") === "true")).toHaveLength(1);
        for (const t of tabs) expect(t.hasAttribute("aria-pressed"), "aria-pressed が残っている").toBe(false);
    });

    it("roving tabindex（Tab の止まり先は選んでいるタブだけ）", async () => {
        await ready();
        for (const t of screen.getAllByRole("tab")) {
            expect(t.getAttribute("tabindex")).toBe(t.getAttribute("aria-selected") === "true" ? "0" : "-1");
        }
    });

    it("aria-controls の行き先が実在する（tabpanel）", async () => {
        await ready();
        const id = screen.getAllByRole("tab")[0].getAttribute("aria-controls");
        const panel = document.getElementById(id!);
        expect(panel!.getAttribute("role")).toBe("tabpanel");
        expect(document.getElementById(panel!.getAttribute("aria-labelledby") ?? "")).not.toBeNull();
    });

    it("矢印キーで隣のタブへ動き、端で折り返す", async () => {
        await ready();
        fireEvent.keyDown(tab("フォロー中"), { key: "ArrowLeft" });
        await waitFor(() => expect(pressed("おすすめ"), "左端から末尾へ折り返さない").toBe(true));
        fireEvent.keyDown(tab("おすすめ"), { key: "Home" });
        await waitFor(() => expect(pressed("フォロー中"), "Home で先頭へ行かない").toBe(true));
    });
});
