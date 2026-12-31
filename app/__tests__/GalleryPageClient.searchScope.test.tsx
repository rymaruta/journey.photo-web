import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { readRecentSearches } from "@/lib/utils/recentSearches";

/**
 * 「さがす」の並び（2026-10-31 束 1 S1・S2・S9・iOS の `SearchView`）:
 * 検索欄 → 対象のチップ（すべて・写真・人・タグ・撮影地）→［何も探していない間］発見の面／［探している間］チップ → 結果
 */
const auth = vi.hoisted(() => ({ current: { isAuthenticated: false, userId: null as string | null, loading: false } }));
vi.mock("../auth/context", () => ({ useAuth: () => auth.current }));
vi.mock("../i18n/context", () => ({
    useLocale: () => ({ locale: "ja", labels: { category: { all: "すべて", names: {} }, site: { title: "Gallery" }, search: { placeholder: "写真を検索" }, sort: { label: "並べ替え", options: { new: "新しい順", old: "古い順", popular: "人気順" } } } }),
}));
vi.mock("../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
const grid = vi.hoisted(() => ({ ids: [] as string[] }));
vi.mock("../components/GalleryGrid", () => ({
    default: ({ photos }: { photos: { id: string }[] }) => {
        grid.ids = photos.map((p) => p.id); return <div data-testid="grid" />;
    },
}));
vi.mock("../components/GalleryModal", () => ({ default: () => null }));
vi.mock("../components/SearchParamWatcher", () => ({ default: () => null }));
vi.mock("../search/SpotSearchResults", () => ({ default: () => <div data-testid="spot-results" /> }));
vi.mock("../search/DiscoverSections", () => ({ default: () => <div data-testid="discover" /> }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const PHOTOS = [
    { id: "p1", src: "https://cdn/a.jpg", title: "あ", category: "travel", tags: ["fuji"], location: "東京", date: "2026-01-01", createdAt: "2026-01-01" },
    { id: "p2", src: "https://cdn/b.jpg", title: "い", category: "food", date: "2026-01-02", createdAt: "2026-01-02" },
    { id: "p3", src: "https://cdn/c.jpg", title: "う", category: "food", tags: ["night"], location: "京都", date: "2026-01-03", createdAt: "2026-01-03" },
];
vi.mock("../../lib/hooks/usePhotos", () => ({ usePhotos: () => ({ photos: PHOTOS, loaded: true }) }));
vi.mock("../data/photos.json", () => ({ default: [] }));

const GalleryPageClient = (await import("../GalleryPageClient")).default;

/** 対象のチップは、検索欄を押すと出る（何も探していない頭には、段へ飛ぶチップが並ぶ） */
const openSearch = () => fireEvent.click(screen.getByRole("searchbox"));

// 絞り込みは URL に載る（`useGallery`）。前の試験の選択を持ち越さない
beforeEach(() => { auth.current = { isAuthenticated: false, userId: null, loading: false }; window.history.replaceState({}, "", "/search"); });

describe("さがすの対象のチップ（S1）", () => {
    it("検索欄を押すと、下に すべて・写真・人・タグ・撮影地。「すべて」を選んで始まり、「人」は人を探す頁へ", () => {
        render(<GalleryPageClient surface="search" />);
        expect(screen.queryByTestId("search-scope"), "何も探していない頭に対象のチップがある").toBeNull();
        openSearch();
        const scope = screen.getByTestId("search-scope");
        expect([...scope.children].map((c) => c.textContent)).toEqual(["すべて", "写真", "人", "タグ", "撮影地"]);
        expect(screen.getByRole("button", { name: "すべて" }).getAttribute("aria-pressed")).toBe("true");
        expect(screen.getByRole("link", { name: "人" }).getAttribute("href")).toBe("/users/search");
        const field = screen.getByRole("searchbox");
        expect(field.compareDocumentPosition(scope) & Node.DOCUMENT_POSITION_FOLLOWING, "検索欄が先").toBeTruthy();
    });

    it("何も探していない間は発見の面を出し、カテゴリ・タグのチップは出さない（S2・iOS の `isDiscovering`）", () => {
        render(<GalleryPageClient surface="search" />);
        expect(screen.getByTestId("discover")).toBeTruthy();
        expect(screen.queryByTestId("search-category-chips")).toBeNull();
        expect(screen.queryByTestId("filter-tag-chips")).toBeNull();
    });

    it("「タグ」を選ぶと発見の面を閉じ、タグのチップとタグのある写真だけ", () => {
        render(<GalleryPageClient surface="search" />);
        openSearch();
        fireEvent.click(screen.getByRole("button", { name: "タグ" }));
        expect(screen.queryByTestId("discover")).toBeNull();
        expect(screen.getByTestId("filter-tag-chips")).toBeTruthy();
        // カテゴリは「人」以外で出す（iOS と同じ）
        expect(screen.getByTestId("search-category-chips")).toBeTruthy();
        expect(grid.ids.sort()).toEqual(["p1", "p3"]);
    });

    // 2026-10-31 束 1 の確かめの直し: 見えないまま効く絞り込みを残さない
    it("🔴 カテゴリを選んでから「タグ」「撮影地」へ切り替えても、カテゴリのチップは残る（外せる）", () => {
        render(<GalleryPageClient surface="search" />);
        openSearch();
        fireEvent.click(screen.getByRole("button", { name: "写真" }));
        fireEvent.click(screen.getByRole("button", { name: "food" }));
        for (const sc of ["タグ", "撮影地"]) {
            fireEvent.click(screen.getByRole("button", { name: sc }));
            const chips = screen.getByTestId("search-category-chips");
            expect(chips.querySelector('[aria-pressed="true"]')?.textContent, `${sc} でカテゴリが見えない`).toBe("food");
        }
    });

    it("🔴 タグを選んでから「撮影地」へ切り替えると、選んだタグを外す（タグの段が消えるので）", () => {
        render(<GalleryPageClient surface="search" />);
        openSearch();
        fireEvent.click(screen.getByRole("button", { name: "タグ" }));
        fireEvent.click(screen.getByRole("switch", { name: /fuji/ }));
        expect(grid.ids).toEqual(["p1"]);
        fireEvent.click(screen.getByRole("button", { name: "撮影地" }));
        expect(screen.queryByTestId("filter-tag-chips")).toBeNull();
        expect(grid.ids.sort(), "見えないタグで絞られたまま").toEqual(["p1", "p3"]);
    });

    it("「撮影地」は撮影地のある写真だけ・観光スポットの結果も出す。「写真」は観光スポットの結果を出さない", () => {
        render(<GalleryPageClient surface="search" />);
        openSearch();
        fireEvent.click(screen.getByRole("button", { name: "撮影地" }));
        expect(grid.ids.sort()).toEqual(["p1", "p3"]);
        expect(screen.getByTestId("spot-results")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "写真" }));
        expect(screen.queryByTestId("spot-results")).toBeNull();
        expect(screen.getByTestId("search-category-chips")).toBeTruthy();
    });

    it("結果の見出し: 「みんなの写真」の横に枚数、右に並べ替えの置き場。枚数は見出しの文に入れない", () => {
        render(<GalleryPageClient surface="search" />);
        const head = screen.getByTestId("search-results-head");
        expect(head.querySelector("h2")!.textContent).toBe("みんなの写真");
        expect(head.querySelector("h2 + p")!.textContent).toBe("3枚");
        expect(head.querySelector("#search-sort-slot")!.textContent, "並べ替えが入っていない").toContain("新しい順");
    });
});

describe("段の名前（2026-12-26 の板 Search_results）", () => {
    it("「すべて」が2つ並んでも、何の「すべて」かが読み上げで分かる。タグの段は「タグを外す」で一度に外せる", () => {
        window.history.replaceState({}, "", "/search?tags=fuji");
        render(<GalleryPageClient surface="search" />);
        const inScope = screen.getByRole("group", { name: "対象" });
        const inCategory = screen.getByRole("group", { name: "カテゴリ" });
        for (const g of [inScope, inCategory]) expect([...g.querySelectorAll("button")].map((b) => b.textContent)).toContain("すべて");
        expect(screen.getByRole("group", { name: "タグ" }).contains(screen.getByRole("switch", { name: /fuji/ }))).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "タグを外す" }));
        expect(screen.queryByRole("button", { name: "タグを外す" })).toBeNull();
        expect(grid.ids).toHaveLength(3);
    });
});

describe("検索欄を押してからの候補", () => {
    it("空の間は下の面を隠して候補を出し、キャンセルで元へ戻る（面は作り直さない）", async () => {
        render(<GalleryPageClient surface="search" />);
        const under = screen.getByTestId("search-under");
        expect(under.hidden).toBe(false);
        openSearch();
        expect(under.hidden).toBe(true);
        expect(await screen.findByTestId("search-suggestions")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        expect(screen.queryByTestId("search-suggestions")).toBeNull();
        expect(under.hidden).toBe(false);
        expect(screen.getByTestId("discover")).toBeTruthy();
    });

    it("確定キーで候補を閉じ、語を最近の検索に控える", async () => {
        window.localStorage.clear();
        render(<GalleryPageClient surface="search" />);
        openSearch();
        const field = screen.getByRole("searchbox");
        fireEvent.change(field, { target: { value: "東京" } });
        fireEvent.keyDown(field, { key: "Enter" });
        expect(screen.queryByTestId("search-suggestions")).toBeNull();
        expect(grid.ids).toEqual(["p1"]);
        expect(readRecentSearches(null)).toEqual(["東京"]);
    });
});

describe("候補を閉じる", () => {
    const under = () => screen.getByTestId("search-under");
    const open = async () => { render(<GalleryPageClient surface="search" />); openSearch(); await screen.findByTestId("search-suggestions"); };

    it("Tab で検索欄を通り抜けても、頁の中身は隠れない。候補の外へ焦点が出たら閉じる", async () => {
        render(<><GalleryPageClient surface="search" /><a href="/x">外</a></>);
        act(() => { screen.getByRole("searchbox").focus(); });
        expect(under().hidden).toBe(false);
        openSearch();
        await screen.findByTestId("search-suggestions");
        // 候補の中の移動では閉じない
        act(() => { screen.getByRole("link", { name: "47都道府県" }).focus(); });
        expect(under().hidden).toBe(true);
        act(() => { screen.getByRole("link", { name: "外" }).focus(); });
        expect(screen.queryByTestId("search-suggestions")).toBeNull();
        expect(under().hidden).toBe(false);
    });

    it("指やマウスで外を押したときは、押し終わってから閉じる（押そうとした物が動かない）", async () => {
        render(<><GalleryPageClient surface="search" /><button type="button">外</button></>);
        openSearch();
        await screen.findByTestId("search-suggestions");
        const out = screen.getByRole("button", { name: "外" });
        fireEvent.pointerDown(out);
        act(() => { out.focus(); });
        expect(screen.queryByTestId("search-suggestions")).not.toBeNull();
        fireEvent.click(out);
        expect(screen.queryByTestId("search-suggestions")).toBeNull();
    });

    it("カテゴリを選んだまま候補を開き、別のカテゴリを押すと、候補を閉じて結果を見せる", async () => {
        window.history.replaceState({}, "", "/search?category=food");
        await open();
        expect(under().hidden).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "travel" }));
        expect(under().hidden).toBe(false);
        expect(grid.ids).toEqual(["p1"]);
    });

    it("候補を開くきっかけの字も、300ms 後に絞り込みへ届く", async () => {
        render(<GalleryPageClient surface="search" />);
        fireEvent.change(screen.getByRole("searchbox"), { target: { value: "京都" } });
        await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
        expect(grid.ids).toEqual(["p3"]);
    });

    it("押した物ごと消えるので、焦点は結果の見出しへ。何も探していなければ頁の題へ", async () => {
        window.localStorage.setItem("recent-searches:guest", JSON.stringify(["東京"]));
        await open();
        act(() => { screen.getByRole("button", { name: "キャンセル" }).focus(); });
        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        expect(document.activeElement).toBe(document.getElementById("site-title"));
        openSearch();
        const word = await screen.findByRole("button", { name: "東京で探す" });
        act(() => { word.focus(); });
        fireEvent.click(word);
        expect(document.activeElement).toBe(document.getElementById("search-photos"));
        expect(under().hidden).toBe(false);
    });

    it("ログインを確かめている間は最近の検索を出さず、送った語は決まった人の側へ控える", async () => {
        window.localStorage.clear();
        window.localStorage.setItem("recent-searches:guest", JSON.stringify(["ほかの人の語"]));
        window.localStorage.setItem("recent-searches:me", JSON.stringify(["自分の語"]));
        auth.current = { isAuthenticated: false, userId: null, loading: true };
        const { rerender } = render(<GalleryPageClient surface="search" />);
        openSearch();
        await screen.findByTestId("search-suggestions");
        expect(screen.queryByText("最近の検索")).toBeNull();
        const field = screen.getByRole("searchbox");
        fireEvent.change(field, { target: { value: "東京" } });
        fireEvent.keyDown(field, { key: "Enter" });
        auth.current = { isAuthenticated: true, userId: "me", loading: false };
        rerender(<GalleryPageClient surface="search" />);
        expect(readRecentSearches("me")).toEqual(["東京", "自分の語"]);
        expect(readRecentSearches(null)).toEqual(["ほかの人の語"]);
    });
});

describe("対象「人」は打った語を運ぶ", () => {
    it("語があれば /users/search?q=<語>", () => {
        window.history.replaceState({}, "", "/search?q=" + encodeURIComponent("たろう"));
        render(<GalleryPageClient surface="search" />);
        expect(screen.getByRole("link", { name: "人" }).getAttribute("href")).toBe(`/users/search?q=${encodeURIComponent("たろう")}`);
    });
});
