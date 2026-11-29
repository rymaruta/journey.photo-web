import { describe, it, expect, beforeEach } from "vitest";
import { appendSiteCss, appliedSiteCssVersion, shouldCheckSiteCss, siteCssVersionOf, SITE_CSS_CHECK_INTERVAL_MS } from "../siteCss";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const build = require("../../../scripts/build-site-css.js") as { withVersionMarker: (css: string) => { css: string; version: string } };

// 2026-11-29 判断: サイトの CSS（名前を変えない `/styles/site.css`）の版をくらべる道具
describe("siteCss", () => {
    beforeEach(() => { document.head.innerHTML = ""; });

    it("作った CSS の版の印を読める（作る側と読む側の形がずれない）", () => {
        const { css, version } = build.withVersionMarker(".a{color:red}");
        expect(siteCssVersionOf(css)).toBe(version);
        expect(siteCssVersionOf(".a{color:red}")).toBeNull();
    });

    it("読み込んである CSS の版を :root の変数から読む", () => {
        expect(appliedSiteCssVersion(document)).toBeNull();
        const style = document.createElement("style");
        style.textContent = `:root{--jp-site-css:"0123456789abcdef"}`;
        document.head.appendChild(style);
        expect(appliedSiteCssVersion(document)).toBe("0123456789abcdef");
    });

    it("確かめるのは、前から60秒たってから（時計が戻ったときは確かめる）", () => {
        expect(shouldCheckSiteCss(0, 5)).toBe(true);
        expect(shouldCheckSiteCss(1000, 1000 + SITE_CSS_CHECK_INTERVAL_MS - 1)).toBe(false);
        expect(shouldCheckSiteCss(1000, 1000 + SITE_CSS_CHECK_INTERVAL_MS)).toBe(true);
        expect(shouldCheckSiteCss(1000, 500)).toBe(true);
    });

    it("新しい版を足す。元の <link> は残し、前に足したものは新しいのが読み終わってから外す", () => {
        const original = document.createElement("link");
        original.rel = "stylesheet";
        original.href = "/styles/site.css";
        document.head.appendChild(original);
        const first = appendSiteCss(document, "1111111111111111");
        const second = appendSiteCss(document, "2222222222222222");
        expect(document.head.contains(first)).toBe(true); // まだ読み終わっていない
        second.dispatchEvent(new Event("load"));
        expect(document.head.contains(first)).toBe(false);
        expect(document.head.contains(original)).toBe(true);
        expect(second.getAttribute("href")).toBe("/styles/site.css?v=2222222222222222");
    });

    it("同じ版は2度足さない", () => {
        const a = appendSiteCss(document, "1111111111111111");
        expect(appendSiteCss(document, "1111111111111111")).toBe(a);
        expect(document.querySelectorAll("link[data-site-css-refresh]")).toHaveLength(1);
    });
});
