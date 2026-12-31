import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import SearchSuggestions, { type SearchSuggestionsProps } from "../SearchSuggestions";
import { addRecentSearch, readRecentSearches } from "@/lib/utils/recentSearches";

const ROWS = [1, 2, 3, 4, 5].map((i) => ({ s: `s${i}`, n: `京都の寺${i}`, e: `Temple ${i}`, g: "京都府" }));
const index = (over: object = {}) => ({ rows: ROWS, pending: false, failed: false, retry: vi.fn(), ...over });
const data = {
    places: [{ pref: "kyoto", label: "京都", labelEn: "Kyoto", count: 120 }],
    seasons: [{ key: "snow" as const, label: "雪景色", labelEn: "Snow scenery", href: "/spots/snow", count: 30 }],
    areas: [["kyoto", 120], ["tokyo", 80]] as const,
};
function setup(over: Partial<SearchSuggestionsProps> = {}) {
    const props = { query: "", en: false, userId: null, data, index: index(), tag: null, onWord: vi.fn(), onSubmit: vi.fn(), onTag: vi.fn(), onClose: vi.fn(), ...over };
    render(<SearchSuggestions {...props} />);
    return props;
}

beforeEach(() => { window.localStorage.clear(); });

describe("検索欄を押した直後（空のとき）", () => {
    it("最近の検索、場所、季節。語を押すと探し、1つずつ消せる", () => {
        addRecentSearch("滝"); addRecentSearch("京都");
        const { onWord } = setup();
        expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["最近の検索", "場所から探す", "季節"]);
        fireEvent.click(screen.getByRole("button", { name: "滝で探す" }));
        expect(onWord).toHaveBeenCalledWith("滝");
        fireEvent.click(screen.getByRole("button", { name: "「滝」を最近の検索から消す" }));
        expect(readRecentSearches()).toEqual(["京都"]);
        fireEvent.click(screen.getByRole("button", { name: "最近の検索をすべて消す" }));
        expect(screen.queryByRole("heading", { name: "最近の検索" })).toBeNull();
        expect(readRecentSearches()).toEqual([]);
    });

    it("消したあとの焦点は次の行の ✕、無くなれば「場所から探す」", () => {
        addRecentSearch("滝"); addRecentSearch("京都");
        setup();
        fireEvent.click(screen.getByRole("button", { name: "「京都」を最近の検索から消す" }));
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "「滝」を最近の検索から消す" }));
        fireEvent.click(screen.getByRole("button", { name: "「滝」を最近の検索から消す" }));
        expect(document.activeElement).toBe(screen.getByRole("heading", { name: "場所から探す" }));
    });

    it("人が決まったら、その人の控えに替わる", () => {
        addRecentSearch("前の人の語"); addRecentSearch("自分の語", "me");
        const base = { query: "", en: false, data, index: index(), tag: null, onWord: vi.fn(), onSubmit: vi.fn(), onTag: vi.fn(), onClose: vi.fn() };
        const { rerender } = render(<SearchSuggestions {...base} userId={undefined} />);
        expect(screen.queryByText("最近の検索")).toBeNull();
        rerender(<SearchSuggestions {...base} userId="me" />);
        expect(screen.getByRole("button", { name: "自分の語で探す" })).toBeTruthy();
        expect(screen.queryByText("前の人の語")).toBeNull();
    });

    it("控えが無ければ、最近の検索の段は出さない。県、47都道府県、海外、季節の頁へ行ける", () => {
        setup();
        expect(screen.queryByText("最近の検索")).toBeNull();
        expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/spots/area/kyoto", "/spots", "/spots/area/overseas", "/spots/snow"]);
    });
});

describe("打っている間", () => {
    it("都道府県、観光スポット4つと「すべて見る」、写真、人", () => {
        const { onSubmit } = setup({ query: "京都" });
        const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
        expect(hrefs).toEqual(["/spots/area/kyoto", "/spots/s1", "/spots/s2", "/spots/s3", "/spots/s4", `/users/search?q=${encodeURIComponent("京都")}`]);
        fireEvent.click(screen.getByRole("button", { name: "すべて見る 5か所" }));
        fireEvent.click(screen.getByRole("button", { name: "「京都」の写真を見る" }));
        expect(onSubmit).toHaveBeenCalledTimes(2);
        expect(document.querySelector("img"), "1文字ごとに写真を取りに行っている").toBeNull();
    });

    it("季節の名前でも当たる。同じ名前のタグがあれば、そのタグの写真へ", () => {
        const { onTag } = setup({ query: "雪", tag: "雪", index: index({ rows: [] }) });
        expect(screen.getAllByRole("link")[0].getAttribute("href")).toBe("/spots/snow");
        fireEvent.click(screen.getByRole("button", { name: /#雪/ }));
        expect(onTag).toHaveBeenCalledWith("雪");
    });

    it("索引を読めなくても、写真と人の行は残し、もう一度読める", () => {
        const failed = index({ rows: null, failed: true });
        setup({ query: "銀山", index: failed });
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(failed.retry).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("button", { name: "「銀山」の写真を見る" })).toBeTruthy();
    });

    it("英語の表示", () => {
        setup({ query: "Temple", en: true });
        expect(screen.getByRole("button", { name: "See all 5" })).toBeTruthy();
        expect(screen.getByRole("button", { name: 'Photos for "Temple"' })).toBeTruthy();
        expect(screen.getByRole("link", { name: 'Find people named "Temple"' })).toBeTruthy();
    });
});
