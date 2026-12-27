import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";

// **静的な頁の無い写真を格子からその場で開くと、窓がすぐ閉じていた**（本番でも再現・2026-12-02）。
// 開いた直後は ?photo= の値がまだ届かず（`SearchParamWatcher` は描いたあとに知らせる）、そのあいだに
// 効果の依存（一覧・絞り込み・読み込みの状態）が変わると、`if (!photoParam) close()` が窓を閉じていた。
// 閉じるのは ?photo= が値から null に変わったとき（戻る・外から消された）だけにした。
// 写しの元は `GalleryPageClient.shortLink.test.tsx`（同じ mock の組み）。

const mockShowToast = vi.hoisted(() => vi.fn());
const searchParams = vi.hoisted(() => ({ current: "", short: "" }));
const auth = vi.hoisted(() => ({ current: { isAuthenticated: false, userId: null as string | null, loading: false } }));

vi.mock("../auth/context", () => ({ useAuth: () => auth.current }));
vi.mock("../../lib/hooks/useFollow", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    fetchFollowingSet: async () => new Set<string>(),
}));
vi.mock("../i18n/context", () => ({
    useLocale: () => ({ locale: "ja", labels: { category: { all: "すべて", names: {} }, site: { title: "Gallery" } } }),
}));
vi.mock("../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
// 絞り込みを「触る」ためのボタンだけ持つ。値を変えなくても `setFilters` は
// 新しいオブジェクトを作るので、URL の同期がもう一度走る。
//
// **これを押す回は `surface="search"` で描く。** 絞り込みの欄は「さがす」の
// 持ち場になった（トップは1列のカード）。見ている性質は面に依らない
// ——`?photo=` の効果は両方の面で同じものが走る
vi.mock("../components/FilterBar", () => ({
    default: ({ onChange }: { onChange: (v: Record<string, never>) => void }) => (
        <button type="button" onClick={() => onChange({})}>絞り込みを触る</button>
    ),
}));
vi.mock("../components/GalleryGrid", () => ({
    default: ({ photos, onOpenPhoto }: { photos: Array<{ id: string }>; onOpenPhoto?: (id: string) => boolean }) => (
        <div>{photos.map((p) => <button key={p.id} type="button" onClick={() => onOpenPhoto?.(p.id)}>{`開く ${p.id}`}</button>)}</div>
    ),
}));
vi.mock("../components/GalleryModal", () => ({
    default: ({ photos, currentIndex, onNext, onClose }: { photos: Array<{ id: string }>; currentIndex: number; onNext: () => void; onClose: () => void }) => (
        <div data-testid="modal" data-current={photos[currentIndex]?.id}>
            <button type="button" onClick={onNext}>次の写真</button>
            <button type="button" onClick={onClose}>閉じる</button>
        </div>
    ),
}));
vi.mock("../search/DiscoverSections", () => ({ default: () => null }));
// `?photo=` は本来 SearchParamWatcher が親へ渡す。ここではその値を直接注ぐ。
// **本物と同じく「値が変わったら知らせる」形にする**（`[value, onChange]`）。
// deps を `[onChange]` だけにしていたとき、`onChange` が安定な参照なので
// 再描画しても知らせが飛ばず、「戻る」を模せなかった。
// 名前を大文字で始めるのは、中でフックを使う（React のコンポーネント）ため
vi.mock("../components/SearchParamWatcher", () => ({
    default: function MockSearchParamWatcher({ name, onChange }: { name: string; onChange: (v: string | null) => void }) {
        // **名前で分ける**（`?photo=` と `?p=` は別の項目）
        const value = (name === "p" ? searchParams.short : searchParams.current) || null;
        React.useEffect(() => { onChange(value); }, [value, onChange]);
        return null;
    },
}));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const PHOTOS = [
    { id: "p1", src: "https://cdn/a.jpg", title: "あ", category: "travel", tags: [], date: "2026-01-01", createdAt: "2026-01-01" },
    { id: "p2", src: "https://cdn/b.jpg", title: "い", category: "food", tags: [], date: "2026-01-02", createdAt: "2026-01-02" },
    { id: "a0e0e987-4686-437a-a5fd-b6eaa2debd84", src: "https://cdn/c.jpg", title: "う", category: "travel", tags: [], date: "2026-01-03", createdAt: "2026-01-03" },
];
/** API の一覧が届く前かどうか。届く前は静的JSON（＝ここでは PHOTOS）だけ */
const photosState = vi.hoisted(() => ({ extra: [] as Array<Record<string, unknown>>, loaded: true, failed: false }));
vi.mock("../../lib/hooks/usePhotos", () => ({
    usePhotos: () => ({ photos: [...PHOTOS, ...photosState.extra], loaded: photosState.loaded, failed: photosState.failed }),
}));

const GalleryPageClient = (await import("../GalleryPageClient")).default;

beforeEach(() => {
    mockShowToast.mockReset();
    searchParams.current = "";
    searchParams.short = "";
    auth.current = { isAuthenticated: false, userId: null, loading: false };
    photosState.extra = [];
    photosState.loaded = true;
    photosState.failed = false;
    window.history.replaceState({}, "", "/search");
});

describe("格子からその場で開いた窓が、すぐ閉じない", () => {
    it("開いたあと、?photo= を読む前に絞り込みが変わっても、窓は開いたまま", async () => {
        render(<GalleryPageClient surface="search" />);
        fireEvent.click(screen.getByText("開く p1"));
        expect(screen.getByTestId("modal").getAttribute("data-current")).toBe("p1");
        // 開いた直後は、?photo= の値がまだ届いていない（photoParam は null のまま）。
        // そこで効果の依存が変わる（絞り込みを触る）と、前は close() が呼ばれて窓が閉じていた
        fireEvent.click(screen.getByText("絞り込みを触る"));
        await new Promise((r) => setTimeout(r, 0));
        expect(screen.queryByTestId("modal")?.getAttribute("data-current")).toBe("p1");
    });

    it("?photo= が値から null に変わったら（戻る）、窓を閉じる", async () => {
        searchParams.current = "p1";
        const { rerender } = render(<GalleryPageClient surface="search" />);
        await waitFor(() => expect(screen.getByTestId("modal").getAttribute("data-current")).toBe("p1"));
        searchParams.current = "";
        rerender(<GalleryPageClient surface="search" />);
        await waitFor(() => expect(screen.queryByTestId("modal")).toBeNull());
    });
});

describe("共有リンク（?photo=）で開いた写真から、次の写真へ送れる", () => {
    const current = () => screen.queryByTestId("modal")?.getAttribute("data-current");
    const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    it("送ったあと URL が変わっても、最初の写真へ戻らない。閉じても開き直さない", async () => {
        window.history.replaceState({}, "", "/search?photo=p2");
        searchParams.current = "p2";
        render(<GalleryPageClient surface="search" />);
        await waitFor(() => expect(current()).toBe("p2"));
        // 並びは撮影日の新しい順（う、い、あ）
        fireEvent.click(screen.getByText("次の写真"));
        await settle();
        expect(current()).toBe("p1");
        fireEvent.click(screen.getByText("絞り込みを触る"));
        await settle();
        expect(current()).toBe("p1");
        fireEvent.click(screen.getByText("閉じる"));
        await settle();
        fireEvent.click(screen.getByText("絞り込みを触る"));
        await settle();
        expect(current()).toBeUndefined();
    });

    it("開いているあいだに新しい写真が一覧の頭へ届いても、見ている写真は変わらない", async () => {
        searchParams.current = "p2";
        const { rerender } = render(<GalleryPageClient surface="search" />);
        await waitFor(() => expect(current()).toBe("p2"));
        fireEvent.click(screen.getByText("次の写真"));
        await settle();
        photosState.extra = [{ id: "new", src: "https://cdn/n.jpg", title: "新", category: "travel", tags: [], date: "2026-02-01", createdAt: "2026-02-01" }];
        rerender(<GalleryPageClient surface="search" />);
        await settle();
        expect(current()).toBe("p1");
    });
});
