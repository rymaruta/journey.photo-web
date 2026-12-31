import { beforeEach, describe, expect, it } from "vitest";
import { addRecentSearch, clearRecentSearches, readRecentSearches, recentSearchKey, removeRecentSearch } from "../recentSearches";

beforeEach(() => { window.localStorage.clear(); });

describe("最近の検索", () => {
    it("新しい語が先頭、5つまで。同じ語（大文字小文字、全角半角、空白）は1つにまとめて先頭へ", () => {
        for (const w of ["京都", "Paris", "滝", "桜", "雪", "海"]) addRecentSearch(w);
        expect(readRecentSearches()).toEqual(["海", "雪", "桜", "滝", "Paris"]);
        expect(addRecentSearch(" ＰＡＲＩＳ ")).toEqual(["ＰＡＲＩＳ", "海", "雪", "桜", "滝"]);
    });

    it("空と、長すぎる語は控えない", () => {
        addRecentSearch("  ");
        addRecentSearch("あ".repeat(61));
        expect(readRecentSearches()).toEqual([]);
    });

    it("人ごとに分ける。1つずつでも、まとめてでも消せる（まとめて消すと控えごと無くなる）", () => {
        addRecentSearch("京都", "u1");
        addRecentSearch("滝", "u1");
        expect(readRecentSearches("u2")).toEqual([]);
        expect(readRecentSearches(null)).toEqual([]);
        expect(removeRecentSearch("京都", "u1")).toEqual(["滝"]);
        clearRecentSearches("u1");
        expect(window.localStorage.getItem(recentSearchKey("u1"))).toBeNull();
    });

    it("壊れた控えは空として読む", () => {
        window.localStorage.setItem(recentSearchKey(), "{\"a\":1}");
        expect(readRecentSearches()).toEqual([]);
    });
});
