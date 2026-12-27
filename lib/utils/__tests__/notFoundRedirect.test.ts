import { describe, it, expect, afterEach } from "vitest";
import {
    resolveNotFoundRedirect, notFoundRedirectScript, NOT_FOUND_REDIRECT_ATTR, NOT_FOUND_REDIRECT_CSS,
    NOT_FOUND_REDIRECT_FALLBACK_MS, NOT_FOUND_SECTION_ATTR, NOT_FOUND_SECTIONS, notFoundSection, SHOW_WHEN_REDIRECTING_ATTR, HIDE_WHEN_REDIRECTING_ATTR,
} from "../notFoundRedirect";

describe("resolveNotFoundRedirect", () => {
    it("/photo/<id> はモーダル表示URLへ", () => {
        expect(resolveNotFoundRedirect("/photo/abc-123")).toBe("/?photo=abc-123");
    });

    it(".html 付き・末尾スラッシュ付きも解決できる", () => {
        expect(resolveNotFoundRedirect("/photo/abc.html")).toBe("/?photo=abc");
        expect(resolveNotFoundRedirect("/photo/abc/")).toBe("/?photo=abc");
    });

    it("/users/<id> はクエリ版プロフィールへ", () => {
        expect(resolveNotFoundRedirect("/users/uid-1")).toBe("/users?id=uid-1");
        expect(resolveNotFoundRedirect("/users/uid-1.html")).toBe("/users?id=uid-1");
    });

    it("id は URL エンコードされる", () => {
        expect(resolveNotFoundRedirect("/photo/a b")).toBe(`/?photo=${encodeURIComponent("a b")}`);
    });

    it("その他のパスは null（通常の404表示）", () => {
        expect(resolveNotFoundRedirect("/unknown")).toBeNull();
        expect(resolveNotFoundRedirect("/photo/")).toBeNull();
        expect(resolveNotFoundRedirect("/users/")).toBeNull();
        expect(resolveNotFoundRedirect("/photo/a/b")).toBeNull();
        expect(resolveNotFoundRedirect("/")).toBeNull();
    });
});

// 写真を編集して新しいタグや撮影地を付けると、その写真のページにはリンクが
// 出るのに、次のビルド（最大6時間後）までリンク先が存在せずハード404になる。
// 静的エクスポート + dynamicParams=false なのでリダイレクトの層が無い。
describe("resolveNotFoundRedirect: 集約ページの救済", () => {
    it("タグは「さがす」のタグ絞り込みへ", () => {
        expect(resolveNotFoundRedirect("/tag/winter")).toBe("/search?tags=winter");
    });

    it("カテゴリは「さがす」のカテゴリ絞り込みへ", () => {
        expect(resolveNotFoundRedirect("/category/landscape")).toBe("/search?category=landscape");
    });

    it("撮影地は専用フィルタが無いのでフリーワード検索へ", () => {
        expect(resolveNotFoundRedirect("/location/paris")).toBe("/search?q=paris");
    });

    it("日本語スラッグはデコードしてから絞り込み値にする", () => {
        expect(resolveNotFoundRedirect("/tag/%E9%9B%AA")).toBe("/search?tags=%E9%9B%AA");
        expect(resolveNotFoundRedirect("/location/%E6%9D%B1%E4%BA%AC")).toBe("/search?q=%E6%9D%B1%E4%BA%AC");
    });

    it(".html 付き・末尾スラッシュ付きでも救済する", () => {
        expect(resolveNotFoundRedirect("/tag/winter.html")).toBe("/search?tags=winter");
        expect(resolveNotFoundRedirect("/category/landscape/")).toBe("/search?category=landscape");
    });

    it("入れ子や見覚えのないパスは救済しない", () => {
        expect(resolveNotFoundRedirect("/tag/a/b")).toBeNull();
        expect(resolveNotFoundRedirect("/whatever")).toBeNull();
    });
});

// 2026-12-21: 描く前に振り替えるスクリプト（404 の殻が本文より前に置く）。規則は関数と同じ表から作るので、
// どのパスでも行き先が関数と同じになること、移るときだけ骨組みの印を付けることを、動かして確かめる
describe("notFoundRedirectScript", () => {
    /** スクリプトを、偽の location と時計で走らせる。移った先（無ければ null）と、掛けた時計を返す */
    function run(pathname: string) {
        let replaced: string | null = null;
        const timers: Array<() => void> = [];
        const fakeLocation = { pathname, replace: (url: string) => { replaced = url; } };
        const fakeSetTimeout = (fn: () => void) => { timers.push(fn); return 0; };
        new Function("location", "setTimeout", notFoundRedirectScript())(fakeLocation, fakeSetTimeout);
        return { replaced: replaced as string | null, timers };
    }

    afterEach(() => {
        document.documentElement.removeAttribute(NOT_FOUND_REDIRECT_ATTR);
        document.documentElement.removeAttribute(NOT_FOUND_SECTION_ATTR);
    });

    const PATHS = [
        "/photo/abc-123", "/photo/abc.html", "/photo/abc/", "/photo/a%20b", "/photo/a b",
        "/users/uid-1", "/users/uid-1.html",
        "/tag/winter", "/tag/%E9%9B%AA", "/tag/%E9%9B", "/tag/a/b",
        "/camera/Sony%20A7", "/category/landscape/", "/location/%E6%9D%B1%E4%BA%AC",
        "/unknown", "/photo/", "/users/", "/", "/whatever", "/spots/kyoto",
    ];

    it.each(PATHS)("%s の行き先が resolveNotFoundRedirect と同じ", (path) => {
        expect(run(path).replaced).toBe(resolveNotFoundRedirect(path));
    });

    it("移る形のパスだけ <html> に印を付ける（印がある間は 404 の文を隠して骨組みを出す）", () => {
        run("/unknown");
        expect(document.documentElement.hasAttribute(NOT_FOUND_REDIRECT_ATTR)).toBe(false);
        run("/photo/new-1");
        expect(document.documentElement.hasAttribute(NOT_FOUND_REDIRECT_ATTR)).toBe(true);
    });

    it("移れずにこの頁に残ったら、時計で印を外して 404 の文に戻す", () => {
        const { timers } = run("/users/new-user");
        expect(NOT_FOUND_REDIRECT_FALLBACK_MS).toBeGreaterThan(0);
        expect(timers).toHaveLength(1);
        timers[0]();
        expect(document.documentElement.hasAttribute(NOT_FOUND_REDIRECT_ATTR)).toBe(false);
    });

    it.each([
        ["/spots/zzz", "spots"], ["/spots/area/zzz", "spots"], ["/spots/season/x.html", "spots"], ["/food/zzz", "spots"],
        ["/learn/zzz", "learn"], ["/today/zzz", "today"], ["/photo/a/b", "search"], ["/users/u1", "search"], ["/tag/x", "search"],
        ["/category/x", "category"], ["/location/x", "location"], ["/camera/x", "camera"],
        ["/help/zzz", "home"], ["/spotsx/a", "home"], ["/", "home"],
    ])("%s は %s の 404（スクリプトも関数と同じ印を付ける）", (path, section) => {
        expect(notFoundSection(path)).toBe(section);
        run(path);
        expect(document.documentElement.getAttribute(NOT_FOUND_SECTION_ATTR) ?? "home").toBe(section);
    });

    it("CSS: どの場所でも、その場所の印を持たない道は隠す（印が無ければホームの道だけ）", () => {
        expect(NOT_FOUND_REDIRECT_CSS).toContain(`html:not([${NOT_FOUND_SECTION_ATTR}])`);
        for (const { key } of NOT_FOUND_SECTIONS) expect(NOT_FOUND_REDIRECT_CSS).toContain(`html[${NOT_FOUND_SECTION_ATTR}="${key}"]`);
    });

    it("スクリプトは </script> で抜けられない形（< を含む規則も逃がす）", () => {
        expect(notFoundRedirectScript()).not.toMatch(/<\/script/i);
    });

    it("CSS: 印が無ければ骨組みは出さず、印がある間だけ 404 の文を隠して骨組みを出す", () => {
        expect(NOT_FOUND_REDIRECT_CSS).toContain(`[${SHOW_WHEN_REDIRECTING_ATTR}]{display:none}`);
        expect(NOT_FOUND_REDIRECT_CSS).toContain(`html[${NOT_FOUND_REDIRECT_ATTR}] [${SHOW_WHEN_REDIRECTING_ATTR}]{display:block}`);
        expect(NOT_FOUND_REDIRECT_CSS).toContain(`html[${NOT_FOUND_REDIRECT_ATTR}] [${HIDE_WHEN_REDIRECTING_ATTR}]{display:none!important}`);
    });
});
